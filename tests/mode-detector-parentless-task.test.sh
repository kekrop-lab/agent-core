#!/bin/sh
# ---------------------------------------------------------------------------
# Test oracle for #572: the mode detector in the Architect core
# (core/skills/architect/SKILL.md; the four gate command files are pointers to
# it since #717) must classify a work item into Issue mode / Task
# mode / HALT purely from its LABELS (`issue::*` / `status::*`) — a parent
# must never be part of that decision. Task #383 made a Task's parent
# optional (shipped v2.0.10); the detector's "Task mode" bullet in both files
# kept requiring one anyway ("a `status::*` label and a parent -> Task
# mode"), so a parentless Task (the shape `workflow.md` §7 mandates for
# follow-ups and externally-found bugs) fell through both positive branches
# into the "neither" HALT arm.
#
# This is prose, not code — there is no `.cjs` detector function to import,
# so this oracle MINES the actual "Task mode" bullet text out of each shipped
# command file (never a hand-copied duplicate of the rule) and SIMULATES the
# detector it describes: it does not merely grep for a fixed string, it
# parses whether the mined bullet's own clause mentions "parent" and builds a
# tiny classifier from that fact, then feeds it the four label/parent
# combinations the "Done when" list on #572 names, including the one
# currently broken (a parentless Task at status::ready). This fails red
# against the pre-#572 text (the parentless-Task case classifies as HALT
# instead of Task mode) and green once the parent clause is removed from the
# bullet in the core.
#
# Deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — consumers vendor the command files, never this
# repository's test of their own internal consistency; nothing here is added
# to .claude/instructions.yml and the drift manifest does not grow. Runs
# against the WORKING TREE copy of core/skills/architect/SKILL.md. Self-contained: no token, no network, no GitLab
# API call.
#
# Usage: sh tests/mode-detector-parentless-task.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (file, scenario, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
CORE_MD="$REPO_ROOT/core/skills/architect/SKILL.md"

[ -f "$CORE_MD" ] || { echo "ERROR: file not found at $CORE_MD" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"

  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]:
  expected [$A_EXPECT]
  got      [$A_ACTUAL]"
}

# mine_and_classify <md-file> <hasIssueLabel> <hasStatusLabel> <hasParent>
# Mines the "Task mode" bullet out of <md-file> (the line matching
# `status::\*` ... Task mode), parses whether ITS OWN clause between the
# label and the arrow mentions "parent" (case-insensitive) — that fact alone
# is what makes Task-mode detection require a parent or not — and simulates
# the resulting classifier against the given label/parent combination.
# Prints one of: "Issue mode" / "Task mode" / "HALT-neither" / "HALT-both".
mine_and_classify() {
  node -e '
    const fs = require("fs");
    const [mdFile, hasIssue, hasStatus, hasParent] = process.argv.slice(1);
    const text = fs.readFileSync(mdFile, "utf8");
    const lines = text.split(/\r?\n/);

    const taskModeLine = lines.find((l) => /status::\*.*Task mode/.test(l));
    if (!taskModeLine) {
      process.stderr.write("ERROR: no Task-mode bullet found in " + mdFile + "\n");
      process.exit(2);
    }
    // The clause from the `status::*` label to the arrow ("→") that follows it
    // is the whole rule this bullet states for Task mode — mine whether IT
    // mentions a parent, never a hand-copied assumption of the answer.
    const statusIdx = taskModeLine.indexOf("status::*");
    const arrowIdx = taskModeLine.indexOf("→", statusIdx);
    const clause = arrowIdx >= 0 ? taskModeLine.slice(statusIdx, arrowIdx) : taskModeLine.slice(statusIdx);
    const requiresParent = /parent/i.test(clause);

    const hasIssueLabel = hasIssue === "1";
    const hasStatusLabel = hasStatus === "1";
    const hasParentBool = hasParent === "1";

    const issueMode = hasIssueLabel;
    const taskMode = hasStatusLabel && (requiresParent ? hasParentBool : true);

    let result;
    if (issueMode && taskMode) result = "HALT-both";
    else if (issueMode) result = "Issue mode";
    else if (taskMode) result = "Task mode";
    else result = "HALT-neither";

    process.stdout.write(result);
  ' "$1" "$2" "$3" "$4"
}

for MDFILE in "$CORE_MD"; do
  NAME="$(basename "$MDFILE")"

  # The exact shape #572 reports broken: a standalone (parentless) Task
  # already at status::ready — issue::* absent, status::* present, no
  # parent. Must classify as Task mode, never HALT.
  RESULT="$(mine_and_classify "$MDFILE" 0 1 0)"
  assert_eq "$NAME: parentless Task (status::* only, no parent)" "Task mode" "$RESULT"

  # Regression guard: a parented Task must still detect as Task mode.
  RESULT="$(mine_and_classify "$MDFILE" 0 1 1)"
  assert_eq "$NAME: parented Task (status::* + parent)" "Task mode" "$RESULT"

  # Regression guard: an Issue (issue::* only) must still detect as Issue mode,
  # with or without a parent (an Issue never takes one, but the classifier
  # must not lean on that fact either).
  RESULT="$(mine_and_classify "$MDFILE" 1 0 0)"
  assert_eq "$NAME: Issue (issue::* only)" "Issue mode" "$RESULT"

  # Regression guard: neither label present is still a HALT.
  RESULT="$(mine_and_classify "$MDFILE" 0 0 0)"
  assert_eq "$NAME: neither label" "HALT-neither" "$RESULT"

  # Regression guard: both labels present is still a HALT.
  RESULT="$(mine_and_classify "$MDFILE" 1 1 0)"
  assert_eq "$NAME: both labels" "HALT-both" "$RESULT"
done

# One detector, one place: the four gate command files are pointers to the core and
# must not carry a second copy of the rule (two copies are how the parent clause
# survived in one file the last time it was fixed).
for CMD in dispatch turnkey close release-turnkey; do
  if grep -q -F "Task mode" "$REPO_ROOT/core/commands/$CMD.md"; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [$CMD.md]: carries its own Task-mode detector; it must point at the core instead"
  fi
done

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: the Architect core detects a parentless status::ready Task as Task mode, never HALT (5 scenario(s), plus no second detector in the 4 gate command files)"
