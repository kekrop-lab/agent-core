#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/check-status-transitions.cjs — see #233
# (the status graph in the checker itself and the mechanical checker that
# reads a Task's resource_label_events against it). Same shape
# and spirit as tests/mine-severity.test.sh: deliberately at the repository
# ROOT, outside every vendored layer (core/, tooling/, stack/*) — consumers
# vendor the checker, never this repository's test of it; nothing here is
# added to .claude/instructions.yml and the drift manifest does not grow.
# Runs against the WORKING TREE copy of tooling/check-status-transitions.cjs,
# not a vendored one. Self-contained: no token, no network, no GitLab API
# call — every fixture below is a small, hand-built resource_label_events
# document, not a live fetch.
#
# Usage: sh tests/check-status-transitions.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
#
# Docs facts (docs/tooling) checked here:
#   TLS-5 - check-status-transitions.cjs audits a Task's label events against the status graph
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/check-status-transitions.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: checker script not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-status-transitions-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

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

# run_case <name> <fixture-json> <expected-exit-code> <expected-stdout-grep-pattern>
# Feeds the fixture as a file argument, checks the exit code and that stdout
# contains the expected pattern (a substring/regex, matched with grep -F for
# a plain literal or -E when the 4th arg starts with "RE:").
run_case() {
  CASE_NAME="$1"
  CASE_JSON="$2"
  CASE_EXPECT_RC="$3"
  CASE_EXPECT_PATTERN="$4"

  CASE_FILE="$WORK_DIR/$CASE_NAME.json"
  printf '%s' "$CASE_JSON" > "$CASE_FILE"

  CASE_RC=0
  CASE_OUT="$(node "$SCRIPT" "$CASE_FILE" 2>/dev/null)" || CASE_RC=$?

  assert_eq "$CASE_NAME: exit code" "$CASE_EXPECT_RC" "$CASE_RC"

  case "$CASE_EXPECT_PATTERN" in
    RE:*)
      PATTERN="${CASE_EXPECT_PATTERN#RE:}"
      if ! printf '%s\n' "$CASE_OUT" | grep -qE "$PATTERN"; then
        FAIL_COUNT=$((FAIL_COUNT + 1))
        FAILURES="$FAILURES
FAIL [$CASE_NAME: output pattern]: expected to match [$PATTERN], got:
$(printf '%s\n' "$CASE_OUT" | sed 's/^/    | /')"
      fi
      ;;
    *)
      if ! printf '%s\n' "$CASE_OUT" | grep -qF "$CASE_EXPECT_PATTERN"; then
        FAIL_COUNT=$((FAIL_COUNT + 1))
        FAILURES="$FAILURES
FAIL [$CASE_NAME: output pattern]: expected to contain [$CASE_EXPECT_PATTERN], got:
$(printf '%s\n' "$CASE_OUT" | sed 's/^/    | /')"
      fi
      ;;
  esac
}

# =====================================================================
# Clean, real-shaped route: backlog -> ready -> impl -> review -> closed,
# with the coupled handoff::done removal riding each status advance, and
# closing (status removed, nothing added) in the final action — modeled on
# this repository's own recently closed Task #227.
# =====================================================================
run_case "clean-real-route" '[
  {"id":1,"created_at":"2026-08-22T11:01:01.366Z","action":"add","label":{"name":"status::backlog"}},
  {"id":2,"created_at":"2026-08-22T11:07:08.105Z","action":"add","label":{"name":"status::ready"}},
  {"id":3,"created_at":"2026-08-22T11:07:08.105Z","action":"remove","label":{"name":"status::backlog"}},
  {"id":4,"created_at":"2026-08-22T11:26:03.894Z","action":"add","label":{"name":"status::impl"}},
  {"id":5,"created_at":"2026-08-22T11:26:03.894Z","action":"remove","label":{"name":"status::ready"}},
  {"id":6,"created_at":"2026-08-22T11:31:07.581Z","action":"add","label":{"name":"handoff::done"}},
  {"id":7,"created_at":"2026-08-22T11:31:32.623Z","action":"add","label":{"name":"status::review"}},
  {"id":8,"created_at":"2026-08-22T11:31:32.623Z","action":"remove","label":{"name":"handoff::done"}},
  {"id":9,"created_at":"2026-08-22T11:31:32.623Z","action":"remove","label":{"name":"status::impl"}},
  {"id":10,"created_at":"2026-08-22T11:33:32.288Z","action":"add","label":{"name":"handoff::done"}},
  {"id":11,"created_at":"2026-08-22T11:36:05.899Z","action":"remove","label":{"name":"status::review"}}
]' 0 "OK: no illegal status::* transitions"

# =====================================================================
# Legal back-edge: review -> impl (rework), same shape as this
# repository's own #219 rework cycle.
# =====================================================================
run_case "legal-back-edge-review-to-impl" '[
  {"id":1,"created_at":"2026-08-20T17:43:20.860Z","action":"add","label":{"name":"status::ready"}},
  {"id":2,"created_at":"2026-08-20T17:58:59.362Z","action":"add","label":{"name":"status::impl"}},
  {"id":3,"created_at":"2026-08-20T17:58:59.362Z","action":"remove","label":{"name":"status::ready"}},
  {"id":4,"created_at":"2026-08-20T18:04:19.531Z","action":"add","label":{"name":"status::review"}},
  {"id":5,"created_at":"2026-08-20T18:04:19.531Z","action":"remove","label":{"name":"status::impl"}},
  {"id":6,"created_at":"2026-08-20T18:10:56.218Z","action":"add","label":{"name":"status::impl"}},
  {"id":7,"created_at":"2026-08-20T18:10:56.218Z","action":"remove","label":{"name":"status::review"}}
]' 0 "OK: no illegal status::* transitions"

# =====================================================================
# Illegal transition: backlog -> review directly, skipping every stage
# in between.
# =====================================================================
run_case "illegal-backlog-to-review" '[
  {"id":1,"created_at":"2026-08-01T10:00:00.000Z","action":"add","label":{"name":"status::backlog"}},
  {"id":2,"created_at":"2026-08-01T10:05:00.000Z","action":"add","label":{"name":"status::review"}},
  {"id":3,"created_at":"2026-08-01T10:05:00.000Z","action":"remove","label":{"name":"status::backlog"}}
]' 1 "RE:^FOUND: illegal_transition\	2\	2026-08-01T10:05:00\.000Z\	status::backlog -> status::review not in this script's ALLOWED_TRANSITIONS table"

# =====================================================================
# Park then resume to the CORRECT parked-from stage: legal.
# =====================================================================
run_case "park-and-resume-correct" '[
  {"id":1,"created_at":"2026-08-01T10:00:00.000Z","action":"add","label":{"name":"status::impl"}},
  {"id":2,"created_at":"2026-08-01T11:00:00.000Z","action":"add","label":{"name":"status::awaiting-answer"}},
  {"id":3,"created_at":"2026-08-01T11:00:00.000Z","action":"remove","label":{"name":"status::impl"}},
  {"id":4,"created_at":"2026-08-01T12:00:00.000Z","action":"add","label":{"name":"status::impl"}},
  {"id":5,"created_at":"2026-08-01T12:00:00.000Z","action":"remove","label":{"name":"status::awaiting-answer"}}
]' 0 "OK: no illegal status::* transitions"

# =====================================================================
# Park then resume to the WRONG stage: illegal — must return to exactly
# the stage it was parked from, never an arbitrary one.
# =====================================================================
run_case "park-and-resume-wrong" '[
  {"id":1,"created_at":"2026-08-01T10:00:00.000Z","action":"add","label":{"name":"status::impl"}},
  {"id":2,"created_at":"2026-08-01T11:00:00.000Z","action":"add","label":{"name":"status::awaiting-answer"}},
  {"id":3,"created_at":"2026-08-01T11:00:00.000Z","action":"remove","label":{"name":"status::impl"}},
  {"id":4,"created_at":"2026-08-01T12:00:00.000Z","action":"add","label":{"name":"status::review"}},
  {"id":5,"created_at":"2026-08-01T12:00:00.000Z","action":"remove","label":{"name":"status::awaiting-answer"}}
]' 1 "RE:^FOUND: illegal_transition\	4\	.*resume from status::awaiting-answer expected status::impl"

# =====================================================================
# Overlap: a second status::* label added without the first ever being
# removed — the Task briefly carries two at once.
# =====================================================================
run_case "overlap-two-status-at-once" '[
  {"id":1,"created_at":"2026-08-01T10:00:00.000Z","action":"add","label":{"name":"status::backlog"}},
  {"id":2,"created_at":"2026-08-01T11:00:00.000Z","action":"add","label":{"name":"status::planning"}}
]' 1 "RE:^FOUND: overlap\	\	2026-08-01T11:00:00\.000Z\	Task carried 2 status::\* labels at once"

# =====================================================================
# handoff::done removed alone, no status::* event in the same action —
# the coupled mechanic (core/workflow.md §3) broken.
# =====================================================================
run_case "handoff-without-advance" '[
  {"id":1,"created_at":"2026-08-01T10:00:00.000Z","action":"add","label":{"name":"status::impl"}},
  {"id":2,"created_at":"2026-08-01T11:00:00.000Z","action":"add","label":{"name":"handoff::done"}},
  {"id":3,"created_at":"2026-08-01T12:00:00.000Z","action":"remove","label":{"name":"handoff::done"}}
]' 1 "RE:^FOUND: handoff_without_advance\	3\	2026-08-01T12:00:00\.000Z"

# =====================================================================
# handoff::done removed together with a status::* REMOVE only (no add) —
# the legitimate closing shape, NOT a violation: the coupled mechanic is
# honoured by the status remove itself (the terminal step), even though
# no new status is added. This is also the general shape agent-core Task
# #559's own decision leans on — see the dedicated, explicitly-named case
# right below for that Task's own chosen answer specifically.
# =====================================================================
run_case "handoff-removed-on-close-not-flagged" '[
  {"id":1,"created_at":"2026-08-01T10:00:00.000Z","action":"add","label":{"name":"status::review"}},
  {"id":2,"created_at":"2026-08-01T11:00:00.000Z","action":"add","label":{"name":"handoff::done"}},
  {"id":3,"created_at":"2026-08-01T12:00:00.000Z","action":"remove","label":{"name":"handoff::done"}},
  {"id":4,"created_at":"2026-08-01T12:00:00.000Z","action":"remove","label":{"name":"status::review"}}
]' 0 "OK: no illegal status::* transitions"

# =====================================================================
# agent-core Task #559's own chosen answer, pinned explicitly: the
# Reviewer's approving handoff::done is accepted BY THE CLOSE itself — no
# review -> review self-loop, no uncoupled removal, just status::review
# added (the Reviewer round opening) then a close action removing
# handoff::done and status::review TOGETHER, with nothing added. Zero
# findings, in particular no handoff_without_advance, is the measured claim
# that this coupling needs no exception anywhere in this checker (its own
# header already states a status REMOVE alone counts as the coupled
# mechanic honoured).
# =====================================================================
run_case "terminal-handoff-accepted-at-close-agent-core-559" '[
  {"id":1,"created_at":"2026-09-01T10:00:00.000Z","action":"add","label":{"name":"status::impl"}},
  {"id":2,"created_at":"2026-09-01T11:00:00.000Z","action":"add","label":{"name":"handoff::done"}},
  {"id":3,"created_at":"2026-09-01T12:00:00.000Z","action":"add","label":{"name":"status::review"}},
  {"id":4,"created_at":"2026-09-01T12:00:00.000Z","action":"remove","label":{"name":"handoff::done"}},
  {"id":5,"created_at":"2026-09-01T12:00:00.000Z","action":"remove","label":{"name":"status::impl"}},
  {"id":6,"created_at":"2026-09-01T15:00:00.000Z","action":"add","label":{"name":"handoff::done"}},
  {"id":7,"created_at":"2026-09-01T16:00:00.000Z","action":"remove","label":{"name":"handoff::done"}},
  {"id":8,"created_at":"2026-09-01T16:00:00.000Z","action":"remove","label":{"name":"status::review"}}
]' 0 "OK: no illegal status::* transitions"

# =====================================================================
# handoff::answered removed alone, no status::* event in the same action —
# the SAME coupled-mechanic violation as handoff::done, deliberately (#341,
# core/workflow.md §3's own decision record above this script's checks).
# =====================================================================
run_case "handoff-answered-without-advance" '[
  {"id":1,"created_at":"2026-08-01T10:00:00.000Z","action":"add","label":{"name":"status::awaiting-answer"}},
  {"id":2,"created_at":"2026-08-01T11:00:00.000Z","action":"add","label":{"name":"handoff::answered"}},
  {"id":3,"created_at":"2026-08-01T12:00:00.000Z","action":"remove","label":{"name":"handoff::answered"}}
]' 1 "RE:^FOUND: handoff_without_advance\	3\	2026-08-01T12:00:00\.000Z\	handoff::answered removed"

# =====================================================================
# handoff::answered removed together with the resume-from-park status move
# (status-transition.cjs's own coupling, #341) — legitimate, NOT a
# violation.
# =====================================================================
run_case "handoff-answered-removed-on-resume-not-flagged" '[
  {"id":1,"created_at":"2026-08-01T10:00:00.000Z","action":"add","label":{"name":"status::impl"}},
  {"id":2,"created_at":"2026-08-01T11:00:00.000Z","action":"add","label":{"name":"status::awaiting-answer"}},
  {"id":3,"created_at":"2026-08-01T11:00:00.000Z","action":"remove","label":{"name":"status::impl"}},
  {"id":4,"created_at":"2026-08-01T11:30:00.000Z","action":"add","label":{"name":"handoff::answered"}},
  {"id":5,"created_at":"2026-08-01T12:00:00.000Z","action":"add","label":{"name":"status::impl"}},
  {"id":6,"created_at":"2026-08-01T12:00:00.000Z","action":"remove","label":{"name":"status::awaiting-answer"}},
  {"id":7,"created_at":"2026-08-01T12:00:00.000Z","action":"remove","label":{"name":"handoff::answered"}}
]' 0 "OK: no illegal status::* transitions"

# =====================================================================
# Unclassifiable: a deleted/renamed label leaves label:null behind
# (field-notes.md §1) — reported, never silently skipped, and the run
# still exits non-zero (a genuine blind spot is not "clean").
# =====================================================================
run_case "unclassifiable-null-label" '[
  {"id":1,"created_at":"2026-08-01T10:00:00.000Z","action":"add","label":{"name":"status::impl"}},
  {"id":2,"created_at":"2026-08-01T11:00:00.000Z","action":"remove","label":null}
]' 1 "RE:^FOUND: unclassifiable\	2\	2026-08-01T11:00:00\.000Z\	action=remove"

# =====================================================================
# Empty history: zero events is a clean run (nothing to report), not an
# error.
# =====================================================================
run_case "empty-history" '[]' 0 "OK: no illegal status::* transitions"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all check-status-transitions.cjs table-driven cases passed"
