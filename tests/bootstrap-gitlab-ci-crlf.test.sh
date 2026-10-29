#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for Task #399: wire_gitlab_ci()'s own blank-line-
# collapsing awk pass, the THIRD independent instance of the Windows-gawk
# CRLF-stripping defect #398 fixed the first two instances of
# (strip_managed_block(), the shared marker-stripping helper, and
# wire_gitattributes()'s own collapsing awk).
#
# THE DEFECT (measured, #398/#399): the gawk shipped with Git for Windows
# opens files in text-translation mode by default, so $0 for a foreign
# CRLF-terminated line has ALREADY had its trailing CR stripped before any
# script logic ever sees it. Any awk pass that preserves foreign lines by
# printing $0 therefore silently rewrites CRLF to LF on that platform, and
# only there — alpine:3.20 (busybox awk) and real gawk elsewhere are
# unaffected. strip_managed_block() carries the fix (-v BINMODE=3) and is
# used by ci_strip_managed_block() to remove the agent-core managed block
# from a consumer's .gitlab-ci.yml — but wire_gitlab_ci() re-collapses that
# stripped remainder's own trailing blank lines through a SECOND, entirely
# independent awk invocation of its own, which strip_managed_block()'s fix
# does not reach at all (it never calls strip_managed_block() itself).
#
# THE ORACLE DISCIPLINE (#398's own lesson, reapplied here): `grep -Fxq`
# proves a foreign line's TEXT still exists somewhere in the file — it does
# not prove byte-exact line endings, and would NOT have caught this defect
# at all (a CRLF line silently rewritten to LF matches a text-only grep just
# as happily as the original). Every case below that starts from a file
# carrying CRLF-encoded foreign content asserts genuine byte-for-byte
# equality via `cmp` — never a text-presence check.
#
# Two pieces of REAL bootstrap.sh text are extracted and exercised directly
# (the same anchor/line-range extraction technique already established by
# tests/bootstrap-target-resolution.test.sh and
# tests/bootstrap-gitattributes-block.test.sh — never a hand-copied
# lookalike, so a later reshaping of the real script is caught here instead
# of this file quietly testing a stale copy of itself):
#
#   Part A — CI_BEGIN/CI_END (the marker text) plus strip_managed_block()
#   and ci_strip_managed_block() — the generic marker-stripping helper and
#   its .gitlab-ci.yml-specific wrapper.
#
#   Part B — CI_PROJECT_HOOKS (declared empty here — no CI fragment layer is
#   exercised by this file, deliberately: the defect and its fix live
#   entirely in the blank-line-collapsing pass over the consumer's own
#   remainder, never in fragment splicing) plus detect_ci_stage(),
#   ci_content_without_project_hooks(), seed_ci_project_hooks() and
#   wire_gitlab_ci() itself (the generate/insert/update step).
#
# CI_FRAGMENT_LAYERS/CI_FRAGMENT_PATHS are declared empty by this file
# itself (never extracted from bootstrap.sh — they are populated by
# discover_ci_fragments(), a preflight step out of scope here): with no
# fragment to splice, wire_gitlab_ci()'s own fragment-splicing loop body
# never runs, so no git/$SOURCE_REPO/$TAG-tree read is needed to exercise
# the collapsing-awk defect this file targets.
#
# Deliberately does NOT invoke bootstrap.sh end-to-end (that would need a
# real --source tag clone) — same reasoning tests/bootstrap-mcp-json.test.sh
# already states for its own step: a real rehearsal on a throwaway consumer
# is what end-to-end coverage is for, not a fast per-commit oracle.
#
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-WIRE-2 (marker matching tolerates a CRLF-stored .gitlab-ci.yml, consumer jobs survive byte-for-byte)
# Usage: bash tests/bootstrap-gitlab-ci-crlf.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="${BOOTSTRAP_SH:-$REPO_ROOT/bootstrap.sh}"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-gitlab-ci-crlf-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

assert_eq() {
  local label="$1" expected="$2" got="$3"
  [ "$got" = "$expected" ] && return 0
  fail "$label" "expected \"$expected\", got \"$got\""
}

assert_contains() {
  local label="$1" needle="$2" haystack="$3"
  case "$haystack" in
    *"$needle"*) return 0 ;;
  esac
  fail "$label" "expected output to contain \"$needle\" — got: $haystack"
}

# assert_cmp_files <label> <expected-file> <actual-file>
# Genuine byte-for-byte equality via `cmp` — position, order and every byte
# (line endings included) must match, not merely "the same text somewhere".
# `cmp` (GNU coreutils) was confirmed binary-safe on this project's own
# Windows Git-Bash toolchain (unlike grep/sed/awk here, per #398's own
# header comment on the sibling .gitattributes oracle), so this is the one
# comparison in this file actually capable of catching a corrupted line
# ending.
assert_cmp_files() {
  local label="$1" expected="$2" actual="$3"
  cmp -s "$expected" "$actual" && return 0
  fail "$label" "byte-for-byte mismatch: $actual differs from $expected (line endings/position/order — not just text)"
}

CI_BEGIN_TEXT='# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>'
CI_END_TEXT='# <<< agent-core managed block (bootstrap.sh) <<<'

# begin_marker_line <file>
# The 1-based line number of CI_BEGIN_TEXT in <file>, or empty if absent.
begin_marker_line() {
  grep -n -x -F -- "$CI_BEGIN_TEXT" "$1" | head -1 | cut -d: -f1
}

# foreign_prefix_bytes <file> <outfile>
# Byte-exact copy of everything in <file> BEFORE the regenerated block,
# stopping one line short of CI_BEGIN_TEXT — wire_gitlab_ci() always inserts
# exactly one blank separator line directly before the block when the
# remainder is non-empty (its own unconditional `echo ""` after the
# collapsed remainder), so "begin line minus 2" is the last line of genuine
# foreign content. Reads only through `head` (binary-safe); never through
# ci_strip_managed_block()/awk itself, or sed, so this oracle cannot share
# their CRLF-stripping defect and silently pass a corrupted result as
# correct.
foreign_prefix_bytes() {
  local file="$1" outfile="$2" begin_line
  begin_line="$(begin_marker_line "$file")"
  if [ -z "$begin_line" ] || [ "$begin_line" -le 2 ]; then
    : > "$outfile"
  else
    head -n "$((begin_line - 2))" "$file" > "$outfile"
  fi
}

# === Part A — CI_BEGIN/CI_END + strip_managed_block() + ci_strip_managed_block() ===
MARKERS_START='CI_BEGIN="# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>"'
MARKERS_START_LINE="$(grep -n -F -x "$MARKERS_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$MARKERS_START_LINE" ] || {
  echo "ERROR: could not locate the CI_BEGIN definition in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
CI_STRIP_START='ci_strip_managed_block() {'
CI_STRIP_START_LINE="$(grep -n -F -x "$CI_STRIP_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$CI_STRIP_START_LINE" ] || {
  echo "ERROR: could not locate ci_strip_managed_block() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PART_A_END_LINE="$(awk -v start="$CI_STRIP_START_LINE" 'NR > start && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
[ -n "$PART_A_END_LINE" ] || {
  echo "ERROR: could not locate the end of ci_strip_managed_block() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PART_A_FILE="$WORK_DIR/part-a.sh"
sed -n "${MARKERS_START_LINE},${PART_A_END_LINE}p" "$BOOTSTRAP_SH" > "$PART_A_FILE"
grep -q '^strip_managed_block() {$' "$PART_A_FILE" || {
  echo "ERROR: extracted Part A does not define strip_managed_block() — extraction is desynced" >&2
  cat "$PART_A_FILE" >&2
  exit 1
}
grep -q '^ci_strip_managed_block() {$' "$PART_A_FILE" || {
  echo "ERROR: extracted Part A does not define ci_strip_managed_block() — extraction is desynced" >&2
  cat "$PART_A_FILE" >&2
  exit 1
}

# === Part B — detect_ci_stage() + ci_content_without_project_hooks() +
# seed_ci_project_hooks() + wire_gitlab_ci() =================================
extract_fn() {
  local anchor="$1" outfile="$2" start_line end_line
  start_line="$(grep -n -F -x "$anchor" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
  [ -n "$start_line" ] || {
    echo "ERROR: could not locate '$anchor' in $BOOTSTRAP_SH — has it been reshaped?" >&2
    exit 1
  }
  end_line="$(awk -v start="$start_line" 'NR > start && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
  [ -n "$end_line" ] || {
    echo "ERROR: could not locate the end of '$anchor' in $BOOTSTRAP_SH — has it been reshaped?" >&2
    exit 1
  }
  sed -n "${start_line},${end_line}p" "$BOOTSTRAP_SH" >> "$outfile"
  printf '\n' >> "$outfile"
}

PART_B_FILE="$WORK_DIR/part-b.sh"
: > "$PART_B_FILE"
extract_fn 'ci_declared_stages() {' "$PART_B_FILE"
extract_fn 'detect_ci_stage() {' "$PART_B_FILE"
extract_fn 'ci_content_without_project_hooks() {' "$PART_B_FILE"
extract_fn 'plan_ci_stages() {' "$PART_B_FILE"
extract_fn 'seed_ci_project_hooks() {' "$PART_B_FILE"
extract_fn 'wire_gitlab_ci() {' "$PART_B_FILE"
grep -q '^wire_gitlab_ci() {$' "$PART_B_FILE" || {
  echo "ERROR: extracted Part B does not define wire_gitlab_ci() — extraction is desynced" >&2
  cat "$PART_B_FILE" >&2
  exit 1
}

# run_wire <target-dir> <tag>
# Runs the REAL extracted strip_managed_block()/ci_strip_managed_block()/
# detect_ci_stage()/ci_content_without_project_hooks()/
# seed_ci_project_hooks()/wire_gitlab_ci() against
# <target-dir>/.gitlab-ci.yml. CI_PROJECT_HOOKS/CI_FRAGMENT_LAYERS/
# CI_FRAGMENT_PATHS are declared empty by THIS harness (never extracted —
# see the header comment on why that is deliberate). Prints stdout+stderr;
# exit status is left in $LAST_WIRE_EXIT_FILE (a file, not a shell variable
# — this function's own stdout is captured via $(...) at every call site, a
# subshell boundary a plain variable assignment inside it would not
# survive).
LAST_WIRE_EXIT_FILE="$WORK_DIR/last-wire-exit"
run_wire() {
  local target="$1" tag="$2" out rc
  out="$(TARGET="$target" TAG="$tag" bash -c '
    set -eu
    . "'"$PART_A_FILE"'"
    . "'"$PART_B_FILE"'"
    CI_PROJECT_HOOKS=()
    CI_FRAGMENT_LAYERS=()
    CI_FRAGMENT_PATHS=()
    wire_gitlab_ci
  ' 2>&1)" && rc=0 || rc=$?
  printf '%s' "$rc" > "$LAST_WIRE_EXIT_FILE"
  printf '%s' "$out"
}
last_wire_exit() { cat "$LAST_WIRE_EXIT_FILE"; }

EXPECTED_TAG="v9.9.9-test"

# --- Case 1: no file at all — created, containing only the block ----------
T1="$WORK_DIR/t1-no-file"
mkdir -p "$T1"
OUT1="$(run_wire "$T1" "$EXPECTED_TAG")"
assert_eq "no file: exits 0" "0" "$(last_wire_exit)"
assert_contains "no file: reports the jobs were written" "written to .gitlab-ci.yml" "$OUT1"
[ -f "$T1/.gitlab-ci.yml" ] || fail "no file: .gitlab-ci.yml must exist afterward" "file missing"
grep -Fxq -- "$CI_BEGIN_TEXT" "$T1/.gitlab-ci.yml" || fail "no file: begin marker present" "missing"
grep -Fxq -- "$CI_END_TEXT" "$T1/.gitlab-ci.yml" || fail "no file: end marker present" "missing"

# --- Case 2 (THE ORACLE CASE, Task #399): file present WITHOUT the block,
# a foreign job written with CRLF — must survive the run BYTE-FOR-BYTE. This
# is the exact defect: strip_managed_block() has nothing to strip here (no
# managed block exists yet), so ci_strip_managed_block() hands the whole
# CRLF file straight to wire_gitlab_ci()'s OWN collapsing awk unmodified —
# the one this Task fixes. Compared via `cmp`, never `grep -Fxq` (a presence
# check cannot catch a CRLF->LF rewrite at all: the text survives either
# way). --------------------------------------------------------------------
T2="$WORK_DIR/t2-foreign-crlf"
mkdir -p "$T2"
printf 'my-job:\r\n  stage: test\r\n  script:\r\n    - echo "hi"\r\n' > "$T2/.gitlab-ci.yml"
cp "$T2/.gitlab-ci.yml" "$WORK_DIR/t2-before.raw"
OUT2="$(run_wire "$T2" "$EXPECTED_TAG")"
assert_eq "foreign CRLF job: exits 0" "0" "$(last_wire_exit)"
assert_contains "foreign CRLF job: reports written (changed)" "written to .gitlab-ci.yml" "$OUT2"
foreign_prefix_bytes "$T2/.gitlab-ci.yml" "$WORK_DIR/t2-after-foreign.raw"
assert_cmp_files "foreign CRLF job: survives byte-for-byte (line endings included)" \
  "$WORK_DIR/t2-before.raw" "$WORK_DIR/t2-after-foreign.raw"
grep -Fxq -- "$CI_BEGIN_TEXT" "$T2/.gitlab-ci.yml" || fail "foreign CRLF job: begin marker now present" "missing"

# --- Case 3: file present WITH the block AND CRLF-encoded foreign jobs both
# above AND below it — both survive byte-for-byte, reassembled adjacently in
# their original order (no blank line originally separated either side from
# the stale block, so no blank-line-collapse normalization is in play here —
# see foreign_prefix_bytes()'s own "begin line minus 2" contract). ----------
T3="$WORK_DIR/t3-block-plus-foreign-both-sides"
mkdir -p "$T3"
FOREIGN_ABOVE_3='foreign-job-above:\r
  stage: test\r
  script:\r
    - echo "above"\r'
FOREIGN_BELOW_3='foreign-job-below:\r
  stage: test\r
  script:\r
    - echo "below"\r'
{
  printf '%s\r\n' "foreign-job-above:"
  printf '  stage: test\r\n'
  printf '  script:\r\n'
  printf '    - echo "above"\r\n'
  printf '%s\r\n' "$CI_BEGIN_TEXT"
  printf 'instructions-drift:\r\n  stage: test\r\n  script:\r\n    - echo stale\r\n'
  printf '%s\r\n' "$CI_END_TEXT"
  printf '%s\r\n' "foreign-job-below:"
  printf '  stage: test\r\n'
  printf '  script:\r\n'
  printf '    - echo "below"\r\n'
} > "$T3/.gitlab-ci.yml"
printf '%b\n' "$FOREIGN_ABOVE_3" > "$WORK_DIR/t3-expected-foreign.raw"
printf '%b\n' "$FOREIGN_BELOW_3" >> "$WORK_DIR/t3-expected-foreign.raw"
OUT3="$(run_wire "$T3" "$EXPECTED_TAG")"
assert_eq "block+foreign both sides: exits 0" "0" "$(last_wire_exit)"
assert_contains "block+foreign both sides: reports written (changed)" "written to .gitlab-ci.yml" "$OUT3"
foreign_prefix_bytes "$T3/.gitlab-ci.yml" "$WORK_DIR/t3-after-foreign.raw"
assert_cmp_files "block+foreign both sides: both CRLF foreign jobs survive byte-for-byte, in order" \
  "$WORK_DIR/t3-expected-foreign.raw" "$WORK_DIR/t3-after-foreign.raw"

# --- Case 4: idempotent re-run — identical target, second call reports
# "already up to date (unchanged)" and the file stays byte-identical --------
T4="$WORK_DIR/t4-idempotent"
mkdir -p "$T4"
run_wire "$T4" "$EXPECTED_TAG" >/dev/null
CONTENT_AFTER_RUN1="$(cat "$T4/.gitlab-ci.yml")"
OUT4="$(run_wire "$T4" "$EXPECTED_TAG")"
assert_contains "idempotent: second identical run reports unchanged" "already up to date (unchanged)" "$OUT4"
if [ "$(cat "$T4/.gitlab-ci.yml")" != "$CONTENT_AFTER_RUN1" ]; then
  fail "idempotent: file must stay byte-identical across a no-op re-run" "content changed between run 1 and run 2"
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all bootstrap-gitlab-ci-crlf.test.sh table-driven cases passed (no file created / foreign CRLF job survives wire_gitlab_ci()'s own collapsing awk byte-for-byte / block+foreign-both-sides CRLF byte-for-byte on both sides / idempotent re-run byte-identical)"
