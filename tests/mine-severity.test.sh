#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/mine-severity.cjs — see #218 (the canonical
# four-level scale and the accepted thread-tag shapes in REP-MINE-5,
# core/skills/reviewer/SKILL.md "Threads" and core/skills/qa/SKILL.md "Findings") and #219
# (the matcher this file is the proof of work for). Mining is a mechanical
# tool now, not agentic reading — this oracle is what lets it stay that way.
#
# Same shape and spirit as tests/closing-keyword-guard.test.sh and
# tests/hook-tokenizers.test.sh: deliberately at the repository ROOT, outside
# every vendored layer (core/, tooling/, stack/*) — consumers vendor the
# matcher, never this repository's test of it; nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Runs
# against the WORKING TREE copy of tooling/mine-severity.cjs, not a vendored
# one. Self-contained: no token, no network, no GitLab API call.
#
# Usage: sh tests/mine-severity.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, what was fed, expected vs. actual) and exits non-zero.
#
# Docs facts (docs/tooling) checked here:
#   TLS-11 - mine-severity.cjs buckets MR review threads by their leading severity tag
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/mine-severity.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: matcher script not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mine-severity-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <fed> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_FED="$2"
  A_EXPECT="$3"
  A_ACTUAL="$4"

  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]: fed:
$(printf '%s\n' "$A_FED" | sed 's/^/    | /')
  expected [$A_EXPECT], got [$A_ACTUAL]"
}

# run_classify_case <name> <body> <expected: blocker|critical|major|minor|none>
run_classify_case() {
  CASE_NAME="$1"
  CASE_BODY="$2"
  CASE_EXPECT="$3"

  CASE_OUTPUT="$(printf '%s' "$CASE_BODY" | node "$SCRIPT" --classify)"

  assert_eq "classify: $CASE_NAME" "$CASE_BODY" "$CASE_EXPECT" "$CASE_OUTPUT"
}

# =====================================================================
# --classify — all four levels, both shapes
# =====================================================================

run_classify_case "canonical-blocker"  "**[Severity: Blocker]**
* Pattern Violated: ..."  blocker
run_classify_case "canonical-critical" "**[Severity: Critical]**
* Pattern Violated: ..." critical
run_classify_case "canonical-major"    "**[Severity: Major]**
* Pattern Violated: ..."    major
run_classify_case "canonical-minor"    "**[Severity: Minor]**
* Pattern Violated: ..."    minor

run_classify_case "bare-blocker"  "**[Blocker]** Location: X.y()" blocker
run_classify_case "bare-critical" "**[Critical]** Location: X.y()" critical
run_classify_case "bare-major"    "**[Major]** Location: X.y()" major
run_classify_case "bare-minor"    "**[Minor]** Location: X.y()" minor

# --- no bold wrapper is also accepted (the "**" is optional, not required)
run_classify_case "canonical-no-bold" "[Severity: Major] plain, unwrapped" major
run_classify_case "bare-no-bold"      "[Blocker] plain, unwrapped" blocker

# --- [bug] prefix (QA's binding), both shapes
run_classify_case "bug-prefix-canonical" "**[bug][Severity: Major]** Location: X.y()" major
run_classify_case "bug-prefix-bare"      "**[bug][Minor]** Location: X.y()" minor

# --- mixed case, and whitespace tolerated around the colon
run_classify_case "mixed-case-word"    "**[Severity: MAJOR]**"    major
run_classify_case "mixed-case-bare"    "**[bLoCkEr]**"            blocker
run_classify_case "colon-no-space"     "**[Severity:Critical]**"  critical
run_classify_case "colon-extra-space"  "**[Severity :   Minor]**" minor

# --- case-insensitivity across the WHOLE tag (#219 rework r1, thread 13124):
# not just the level word — the literal "Severity"/"bug" keywords too.
run_classify_case "upper-severity-keyword" "**[SEVERITY: Major]**" major
run_classify_case "upper-bug-keyword"      "**[BUG][Minor]**"      minor
run_classify_case "mixed-case-keyword"     "[severity: Blocker]"   blocker

# --- rejection cases: MUST be none
run_classify_case "mid-prose-only" "No tag up front. It mentions [Severity: Major] only in passing, later in the body." none
run_classify_case "untagged"       "Just a plain reply with no tag at all." none
run_classify_case "empty-body"     "" none

# =====================================================================
# End-to-end: a small discussions document, both per-thread output and
# --counts
# =====================================================================

DISC_JSON="$WORK_DIR/discussions.json"
cat > "$DISC_JSON" <<'JSON'
[
  {"id":"d1","notes":[{"created_at":"2026-08-01T10:00:00.000Z","author":{"username":"kekrop-reviewer"},"body":"**[Severity: Major]**\n* Pattern Violated: ..."}]},
  {"id":"d2","notes":[{"created_at":"2026-08-01T10:05:00.000Z","author":{"username":"kekrop-reviewer"},"body":"**[Blocker]**\n* Pattern Violated: ..."}]},
  {"id":"d3","notes":[{"created_at":"2026-08-01T10:10:00.000Z","author":{"username":"kekrop-qa"},"body":"**[bug][Severity: Minor]** Location: X.y()"}]},
  {"id":"d4","notes":[{"created_at":"2026-08-01T10:15:00.000Z","author":{"username":"kekrop-coder"},"body":"Just a reply, no tag."}]}
]
JSON

EXPECTED_LINES="$(printf '%s\t%s\t%s\t%s\n%s\t%s\t%s\t%s\n%s\t%s\t%s\t%s\n%s\t%s\t%s\t%s' \
  d1 "2026-08-01T10:00:00.000Z" kekrop-reviewer major \
  d2 "2026-08-01T10:05:00.000Z" kekrop-reviewer blocker \
  d3 "2026-08-01T10:10:00.000Z" kekrop-qa minor \
  d4 "2026-08-01T10:15:00.000Z" kekrop-coder none)"

ACTUAL_LINES="$(node "$SCRIPT" "$DISC_JSON")"
assert_eq "e2e: per-thread output" "$DISC_JSON" "$EXPECTED_LINES" "$ACTUAL_LINES"

# Same document, via stdin instead of a file argument.
ACTUAL_LINES_STDIN="$(node "$SCRIPT" < "$DISC_JSON")"
assert_eq "e2e: per-thread output via stdin" "$DISC_JSON (stdin)" "$EXPECTED_LINES" "$ACTUAL_LINES_STDIN"

EXPECTED_COUNTS='{"blocker":1,"critical":0,"major":1,"minor":1,"none":1}'
ACTUAL_COUNTS="$(node "$SCRIPT" --counts "$DISC_JSON")"
assert_eq "e2e: --counts" "$DISC_JSON" "$EXPECTED_COUNTS" "$ACTUAL_COUNTS"

# =====================================================================
# End-to-end: the mcp-gitlab mr_thread_list tool shape (#287) — same four
# threads, same expected output, fed through the SECOND accepted input
# shape (an object carrying a top-level "threads" array, auto-detected —
# no flag) rather than GitLab's own bare-array shape above. Proves the
# adapter (fromMcpThreadListShape()) reaches the exact same classification
# result the raw path does, off the tool's own field names (createdAt,
# author as a plain string, not author.username).
# =====================================================================

MR_THREAD_LIST_JSON="$WORK_DIR/mr-thread-list.json"
cat > "$MR_THREAD_LIST_JSON" <<'JSON'
{
  "mrIid": 312,
  "threads": [
    {"id":"d1","notes":[{"author":"kekrop-reviewer","createdAt":"2026-08-01T10:00:00.000Z","body":"**[Severity: Major]**\n* Pattern Violated: ...","resolvable":true,"resolved":false,"position":null}]},
    {"id":"d2","notes":[{"author":"kekrop-reviewer","createdAt":"2026-08-01T10:05:00.000Z","body":"**[Blocker]**\n* Pattern Violated: ...","resolvable":true,"resolved":false,"position":{"newPath":"a.js","newLine":10}}]},
    {"id":"d3","notes":[{"author":"kekrop-qa","createdAt":"2026-08-01T10:10:00.000Z","body":"**[bug][Severity: Minor]** Location: X.y()","resolvable":true,"resolved":true,"position":null}]},
    {"id":"d4","notes":[{"author":"kekrop-coder","createdAt":"2026-08-01T10:15:00.000Z","body":"Just a reply, no tag.","resolvable":false,"resolved":false,"position":null}]}
  ]
}
JSON

ACTUAL_LINES_MCP="$(node "$SCRIPT" "$MR_THREAD_LIST_JSON")"
assert_eq "e2e: mr_thread_list shape, per-thread output" "$MR_THREAD_LIST_JSON" "$EXPECTED_LINES" "$ACTUAL_LINES_MCP"

ACTUAL_COUNTS_MCP="$(node "$SCRIPT" --counts "$MR_THREAD_LIST_JSON")"
assert_eq "e2e: mr_thread_list shape, --counts" "$MR_THREAD_LIST_JSON" "$EXPECTED_COUNTS" "$ACTUAL_COUNTS_MCP"

# Neither accepted shape (a bare object with no "threads" array) is refused
# up front, same as invalid JSON — never silently treated as zero threads.
NEITHER_SHAPE_JSON="$WORK_DIR/neither-shape.json"
printf '%s' '{"foo":"bar"}' > "$NEITHER_SHAPE_JSON"
set +e
NEITHER_SHAPE_OUTPUT="$(node "$SCRIPT" "$NEITHER_SHAPE_JSON" 2>&1)"
NEITHER_SHAPE_STATUS=$?
set -e
assert_eq "neither-shape: exits non-zero" "$NEITHER_SHAPE_JSON" "1" "$NEITHER_SHAPE_STATUS"
case "$NEITHER_SHAPE_OUTPUT" in
  *"neither a JSON array of discussions"*) : ;;
  *) fail "neither-shape: names the reason" "expected an error naming both rejected shapes, got: $NEITHER_SHAPE_OUTPUT" ;;
esac

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all mine-severity.cjs table-driven cases passed"
