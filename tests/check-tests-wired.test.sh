#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for scripts/check-tests-wired.cjs — see #328 (a test
# file added without a CI job is silently dead — nothing checks that every
# tests/*.test.sh actually runs) and #333 (the Task that replaced every
# inference-based model — shell scanning, then a declared manifest, then a
# cross-checked manifest — with execution evidence: see that script's own
# header for the full history and tests/lib/mark-ran.sh for the other half
# of this model). Same shape and spirit as its siblings in this directory:
# deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — scripts/check-tests-wired.cjs itself is
# project-specific and never vendored either (see its own header for why it
# lives in scripts/, not tooling/), so there is no consumer to keep this
# oracle separate from in the first place; nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow.
#
# #333 REPLACEMENT ROUND — REWRITTEN FOR THE EXECUTION-EVIDENCE MODEL. Every
# case below drives the REAL script end-to-end via --tests-dir/--markers-dir,
# against synthetic fixtures built fresh per case under a scratch WORK_DIR —
# never the real tests/ directory or the real tests/.markers/ (the
# check-tests-wired CI job is the one that runs the real script against the
# real tree, after every real test job has published its own markers
# artifact; this oracle only proves the tool's own set-comparison logic).
# The previous revision of this file table-drove the SUPERSEDED
# declared-manifest model (manifest entries, invocation cross-checks, glob
# patterns, YAML comment-stripping edge cases, heredoc/backslash-
# continuation shapes) — none of that is a question this tool asks any
# more: it reads two directory listings and reports the symmetric
# difference, nothing else. What replaces it is the three cases the Task's
# own scope names directly: a file with a matching marker (wired), a file
# with no marker (unwired), and a marker for a file no longer on disk
# (stale_marker) — plus the entirely-absent-markers-directory case, since
# that is the real, honest starting state of a fresh checkout under this
# model and must never crash.
#
# Usage: sh tests/check-tests-wired.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
#
# Docs facts (docs/tooling) checked here:
#   SCR-8 - check-tests-wired.cjs proves every tests/*.test.sh ran in CI
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/scripts/check-tests-wired.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: guard script not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-tests-wired-test.$$)"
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

# run_case <name> <test-files (space-separated basenames)>
#          <marker-files (space-separated basenames, '' for none)>
#          <omit-markers-dir ('yes' to never create it at all, '' otherwise)>
#          <expected-exit-code> <expected-output-pattern>
# Builds a fresh CASE_DIR/{tests/,markers/} fixture pair, runs the real
# script against it via --tests-dir/--markers-dir, and checks exit code and
# that stdout+stderr contains the expected pattern (grep -F for a plain
# literal, grep -E when the pattern is prefixed "RE:").
run_case() {
  CASE_NAME="$1"
  CASE_TEST_FILES="$2"
  CASE_MARKER_FILES="$3"
  CASE_OMIT_MARKERS_DIR="$4"
  CASE_EXPECT_RC="$5"
  CASE_EXPECT_PATTERN="$6"

  CASE_DIR="$WORK_DIR/$CASE_NAME"
  mkdir -p "$CASE_DIR/tests"

  for CASE_TF in $CASE_TEST_FILES; do
    : > "$CASE_DIR/tests/$CASE_TF"
  done

  CASE_MARKERS_DIR="$CASE_DIR/markers"
  if [ "$CASE_OMIT_MARKERS_DIR" != "yes" ]; then
    mkdir -p "$CASE_MARKERS_DIR"
    for CASE_MF in $CASE_MARKER_FILES; do
      : > "$CASE_MARKERS_DIR/$CASE_MF"
    done
  fi

  CASE_RC=0
  CASE_OUT="$(node "$SCRIPT" --tests-dir "$CASE_DIR/tests" --markers-dir "$CASE_MARKERS_DIR" 2>&1)" || CASE_RC=$?

  assert_eq "$CASE_NAME: exit code" "$CASE_EXPECT_RC" "$CASE_RC"

  case "$CASE_EXPECT_PATTERN" in
    RE:*)
      CASE_PAT="${CASE_EXPECT_PATTERN#RE:}"
      if ! printf '%s\n' "$CASE_OUT" | grep -qE "$CASE_PAT"; then
        FAIL_COUNT=$((FAIL_COUNT + 1))
        FAILURES="$FAILURES
FAIL [$CASE_NAME: output pattern]: expected to match [$CASE_PAT], got:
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
# Case 1 — a test file with a matching marker is wired: clean OK, correct
# counts.
# =====================================================================
run_case "marker-present-passes" "a.test.sh" "a.test.sh" "" 0 \
  "RE:^OK: 1 tests/\*\.test\.sh file\(s\) each have a matching execution marker, 1 marker\(s\) found, none stale"

# =====================================================================
# Case 2 — a test file with NO marker at all is reported unwired — the
# Task's own named case: nothing proves this file ran.
# =====================================================================
run_case "marker-absent-reported-unwired" "a.test.sh b.test.sh" "a.test.sh" "" 1 \
  "FOUND: unwired	tests/b.test.sh"

# =====================================================================
# Case 3 — a marker for a file no longer on disk is reported stale_marker —
# the Task's own named third case: a renamed/deleted test's leftover marker,
# or a naming defect in tests/lib/mark-ran.sh, must never pass silently.
# =====================================================================
run_case "marker-for-missing-file-reported-stale" "a.test.sh" "a.test.sh ghost.test.sh" "" 1 \
  "FOUND: stale_marker	tests/ghost.test.sh"

# =====================================================================
# Case 4 — both directions can fire in the same run: an unwired real file
# and a stale marker are independent findings, both reported.
# =====================================================================
run_case "unwired-and-stale-both-reported" "a.test.sh b.test.sh" "a.test.sh ghost.test.sh" "" 1 \
  "FOUND: unwired	tests/b.test.sh"
run_case "unwired-and-stale-both-reported-2" "a.test.sh b.test.sh" "a.test.sh ghost.test.sh" "" 1 \
  "FOUND: stale_marker	tests/ghost.test.sh"

# =====================================================================
# Case 5 — a realistic mixed tree, every real file matched by its own
# marker, passes clean with the right totals.
# =====================================================================
run_case "mixed-clean-tree" "a.test.sh b.test.sh c.test.sh" "a.test.sh b.test.sh c.test.sh" "" 0 \
  "RE:^OK: 3 tests/\*\.test\.sh file\(s\) each have a matching execution marker, 3 marker\(s\) found, none stale"

# =====================================================================
# Case 6 — the markers directory does not exist AT ALL (the honest starting
# state of a fresh checkout, or a local run before the suite has ever been
# run by hand under this model): every real test file is reported unwired,
# and the tool does not crash on the missing directory.
# =====================================================================
run_case "missing-markers-dir-all-unwired" "a.test.sh b.test.sh" "" "yes" 1 \
  "FOUND: unwired	tests/a.test.sh"
run_case "missing-markers-dir-all-unwired-2" "a.test.sh b.test.sh" "" "yes" 1 \
  "FOUND: unwired	tests/b.test.sh"

# =====================================================================
# Case 7 — an empty tests/ directory with an empty (but present) markers
# directory is clean: zero files, zero findings, exit 0.
# =====================================================================
run_case "empty-tree-passes" "" "" "" 0 \
  "RE:^OK: 0 tests/\*\.test\.sh file\(s\) each have a matching execution marker, 0 marker\(s\) found, none stale"

# =====================================================================
# Case 8 — a marker directory entry that does NOT end in .test.sh (e.g. a
# stray non-test file someone dropped there by hand) is simply not counted
# either way — this tool only ever compares .test.sh-suffixed names on both
# sides.
# =====================================================================
run_case "non-test-suffixed-marker-entry-ignored" "a.test.sh" "a.test.sh notes.txt" "" 0 \
  "RE:^OK: 1 tests/\*\.test\.sh file\(s\) each have a matching execution marker, 1 marker\(s\) found, none stale"

# =====================================================================
# Cases 9-11 (Task #945) — the test selection. A group the selection
# skipped leaves <name>.test.sh.skipped for each of its tests: accounted for
# and reported, but a test with neither marker stays unwired, and a skipped
# marker for a missing test is stale like any other.
# =====================================================================
run_case "skipped-marker-accounts-for-a-test" "a.test.sh b.test.sh" "a.test.sh b.test.sh.skipped" "" 0 \
  "RE:^OK: 2 tests/\*\.test\.sh file\(s\) each have a matching execution marker, 1 marker\(s\) found, none stale, 1 skipped by the test selection"
run_case "no-marker-and-no-skipped-marker-still-unwired" "a.test.sh b.test.sh c.test.sh" "a.test.sh b.test.sh.skipped" "" 1 \
  "FOUND: unwired	tests/c.test.sh"
run_case "skipped-marker-for-missing-file-reported-stale" "a.test.sh" "a.test.sh ghost.test.sh.skipped" "" 1 \
  "FOUND: stale_marker	tests/ghost.test.sh"

# =====================================================================
# Summary
# =====================================================================
if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: all check-tests-wired.cjs table-driven cases passed (marker-present + marker-absent + marker-for-missing-file + unwired-and-stale-both + mixed-clean-tree + missing-markers-dir + empty-tree + non-test-suffixed-marker-entry-ignored + skipped-marker accounted/unwired/stale)"
  exit 0
fi

echo "FAILED: $FAIL_COUNT case(s):" >&2
printf '%s\n' "$FAILURES" >&2
exit 1
