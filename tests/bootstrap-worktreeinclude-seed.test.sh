#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for Task #400's step in bootstrap.sh: seeding
# core/templates/.worktreeinclude into a consumer's own root
# <target>/.worktreeinclude, once, via the existing never-overwrite
# seed_project_file() mechanism — NOT a managed block (that is #398's
# .gitattributes mechanism; a different thing by design, see
# fact VEN-SEED-7).
#
# Three pieces of REAL bootstrap.sh text are extracted and exercised directly
# (the same anchor/range extraction technique already established by
# tests/bootstrap-gitattributes-block.test.sh and tests/bootstrap-mcp-json.test.sh
# — never a hand-copied lookalike, so a later reshaping of the real script is
# caught here instead of this file quietly testing a stale copy of itself):
#
#   Part A — the HEADER_TEXT assignment (feeds header_for()'s VENDORED text).
#
#   Part B — header_for() itself: proves a `.worktreeinclude` path gets the
#   `# `-comment header, never the `<!-- -->` HTML-comment default — the
#   defect this Task's own header_for() case guards against (a worktree-copy
#   reader that only skips `#`-prefixed/blank lines would otherwise treat an
#   HTML-comment header line as a literal path entry to copy).
#
#   Part C — seed_project_file() itself, plus the ACTUAL call line that seeds
#   `.worktreeinclude` (grep'd for verbatim, so a call-site edit that changes
#   its template/dest path or drops it entirely fails this file loudly
#   instead of the oracle quietly exercising a synthetic stand-in call).
#
# Also asserts core/templates/.worktreeinclude itself: exists, carries the
# `.claude/secrets/` warning verbatim (the Task's explicit boundary — never
# put `.claude/secrets/` INTO the template, and the warning AGAINST doing so
# must survive into it), and is never stamped with the VENDORED header at the
# repository source (only the vendored .claude/templates/ copy is, by the
# main copy loop — out of scope here, see the header_for() case above for
# what THAT copy gets stamped with).
#
# Deliberately does NOT invoke bootstrap.sh end-to-end (that is what a real
# rehearsal on a throwaway consumer is for, not a fast per-commit oracle) —
# same reasoning tests/bootstrap-mcp-json.test.sh already states for its own
# step.
#
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-SEED-1 (cases 2, 3: an existing destination is left byte-for-byte alone)
#   VEN-SEED-3 (case 1: the VENDORED header is dropped from the seeded copy)
# Usage: bash tests/bootstrap-worktreeinclude-seed.test.sh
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
TEMPLATE_SRC="$REPO_ROOT/core/templates/.worktreeinclude"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
[ -f "$TEMPLATE_SRC" ] || { echo "ERROR: core/templates/.worktreeinclude not found at $TEMPLATE_SRC" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-worktreeinclude-seed-test.$$)"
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

assert_not_contains() {
  local label="$1" needle="$2" haystack="$3"
  case "$haystack" in
    *"$needle"*) fail "$label" "expected output NOT to contain \"$needle\" — got: $haystack" ;;
  esac
}

# assert_cmp_files <label> <expected-file> <actual-file>
# Genuine byte-for-byte equality via `cmp` — position, order and every byte
# (line endings included) must match, not merely "the same text somewhere".
# Confirmed binary-safe on this project's own Windows Git-Bash toolchain
# (tests/bootstrap-gitattributes-block.test.sh's own header explains why
# grep/sed/awk are NOT used for this here).
assert_cmp_files() {
  local label="$1" expected="$2" actual="$3"
  cmp -s "$expected" "$actual" && return 0
  fail "$label" "byte-for-byte mismatch: $actual differs from $expected"
}

# === Fixture check — core/templates/.worktreeinclude itself ================
# The Task's own boundary: never put .claude/secrets/ INTO the template, but
# the warning AGAINST doing so (the reason a role resolves its own PAT via
# git instead) must survive into it, verbatim.
assert_contains "template: carries the .claude/secrets/ warning" \
  ".claude/secrets/" "$(cat "$TEMPLATE_SRC")"
assert_not_contains "template: never seeds a literal secrets path as a real entry" \
  $'\n.claude/secrets' "$(cat "$TEMPLATE_SRC")"
assert_contains "template: lists .claude/agent_config.md as its default entry" \
  ".claude/agent_config.md" "$(cat "$TEMPLATE_SRC")"
assert_not_contains "template: never carries the VENDORED header at the source (only the vendored copy does)" \
  "VENDORED from agent-core@" "$(cat "$TEMPLATE_SRC")"

# === Part A — HEADER_TEXT assignment ========================================
HEADER_TEXT_LINE_TEXT='HEADER_TEXT="VENDORED from agent-core@$TAG — do not edit here; open a task in agent-core"'
HEADER_TEXT_LINE_NO="$(grep -n -F -x "$HEADER_TEXT_LINE_TEXT" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$HEADER_TEXT_LINE_NO" ] || {
  echo "ERROR: could not locate the HEADER_TEXT assignment in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PART_A_FILE="$WORK_DIR/part-a.sh"
sed -n "${HEADER_TEXT_LINE_NO}p" "$BOOTSTRAP_SH" > "$PART_A_FILE"

# === Part B — header_for() ==================================================
HEADER_FOR_START='header_for() {'
HEADER_FOR_START_LINE="$(grep -n -F -x "$HEADER_FOR_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$HEADER_FOR_START_LINE" ] || {
  echo "ERROR: could not locate header_for() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
HEADER_FOR_END_LINE="$(awk -v start="$HEADER_FOR_START_LINE" 'NR > start && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
[ -n "$HEADER_FOR_END_LINE" ] || {
  echo "ERROR: could not locate the end of header_for() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PART_B_FILE="$WORK_DIR/part-b.sh"
sed -n "${HEADER_FOR_START_LINE},${HEADER_FOR_END_LINE}p" "$BOOTSTRAP_SH" > "$PART_B_FILE"
grep -q '^header_for() {$' "$PART_B_FILE" || {
  echo "ERROR: extracted Part B does not define header_for() — extraction is desynced" >&2
  cat "$PART_B_FILE" >&2
  exit 1
}
grep -q '\*\.worktreeinclude)' "$PART_B_FILE" || {
  echo "ERROR: extracted header_for() carries no *.worktreeinclude case — has the Task #400 case been removed?" >&2
  exit 1
}

run_header_for() {
  local path="$1" tag="$2"
  TAG="$tag" bash -c '
    set -eu
    . "'"$PART_A_FILE"'"
    . "'"$PART_B_FILE"'"
    header_for "$1"
  ' _ "$path"
}

EXPECTED_TAG="v9.9.9-test"

# --- Case B1: a .worktreeinclude path gets the "# " comment form, not the
# HTML-comment default -------------------------------------------------------
OUT_B1="$(run_header_for "core/templates/.worktreeinclude" "$EXPECTED_TAG")"
assert_eq "header_for: .worktreeinclude gets a '#'-comment header" \
  "# VENDORED from agent-core@$EXPECTED_TAG — do not edit here; open a task in agent-core" "$OUT_B1"
assert_not_contains "header_for: .worktreeinclude header never uses HTML-comment syntax" \
  "<!--" "$OUT_B1"

# --- Case B2: an unrelated extension still falls through to the HTML-comment
# default, unchanged — this Task must not have widened the new case beyond
# its own extension ----------------------------------------------------------
OUT_B2="$(run_header_for "core/some-other-file.md" "$EXPECTED_TAG")"
assert_contains "header_for: an unrelated .md path is untouched by the new case" \
  "<!-- VENDORED from agent-core@$EXPECTED_TAG" "$OUT_B2"

# === Part C — seed_project_file() + the REAL .worktreeinclude call line ====
SEED_FN_START='seed_project_file() {'
SEED_FN_START_LINE="$(grep -n -F -x "$SEED_FN_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$SEED_FN_START_LINE" ] || {
  echo "ERROR: could not locate seed_project_file() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
SEED_FN_END_LINE="$(awk -v start="$SEED_FN_START_LINE" 'NR > start && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
[ -n "$SEED_FN_END_LINE" ] || {
  echo "ERROR: could not locate the end of seed_project_file() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PART_C_FILE="$WORK_DIR/part-c.sh"
sed -n "${SEED_FN_START_LINE},${SEED_FN_END_LINE}p" "$BOOTSTRAP_SH" > "$PART_C_FILE"
grep -q '^seed_project_file() {$' "$PART_C_FILE" || {
  echo "ERROR: extracted Part C does not define seed_project_file() — extraction is desynced" >&2
  cat "$PART_C_FILE" >&2
  exit 1
}
grep -q '# VENDORED from agent-core@' "$PART_C_FILE" || {
  echo "ERROR: seed_project_file()'s header-strip no longer recognizes the '#'-comment VENDORED form — has the strip regex been narrowed back to HTML-comment only?" >&2
  exit 1
}

# The real call line that wires .worktreeinclude — grep'd verbatim from
# bootstrap.sh, never a hand-copied lookalike, so a call-site edit (dropped
# call, changed template/dest path) fails this file loudly.
REAL_CALL_LINE="$(grep -n -F 'seed_project_file ".claude/templates/.worktreeinclude" ".worktreeinclude"' "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$REAL_CALL_LINE" ] || {
  echo "ERROR: could not find the real .worktreeinclude seed_project_file() call in $BOOTSTRAP_SH — has it been removed or reshaped?" >&2
  exit 1
}

# run_seed <target-dir>
# Runs the REAL extracted seed_project_file() against a target that already
# has .claude/templates/.worktreeinclude vendored (make_target() below always
# puts it there, mirroring what a real bootstrap.sh copy step would have just
# done) — with the REAL .worktreeinclude call, extracted by its own line
# number so a future reordering of the seam-file calls does not desync this
# oracle from whichever specific call actually wires .worktreeinclude.
LAST_SEED_EXIT_FILE="$WORK_DIR/last-seed-exit"
run_seed() {
  local target="$1"
  local call_line
  call_line="$(sed -n "${REAL_CALL_LINE}p" "$BOOTSTRAP_SH")"
  # The real call may continue onto the next line (a line-continuing
  # backslash) — pull one extra line unconditionally when the first ends in
  # `\`, the same shape every seed_project_file() call in bootstrap.sh uses.
  case "$call_line" in
    *'\')
      call_line="$call_line
$(sed -n "$((REAL_CALL_LINE + 1))p" "$BOOTSTRAP_SH")"
      ;;
  esac
  local out rc
  out="$(TARGET="$target" bash -c '
    set -eu
    . "'"$PART_C_FILE"'"
    journaled() { shift; "$@"; } # bootstrap.sh wraps the call to record the write; not under test here
    '"$call_line"'
  ' 2>&1)" && rc=0 || rc=$?
  printf '%s' "$rc" > "$LAST_SEED_EXIT_FILE"
  printf '%s' "$out"
}
last_seed_exit() { cat "$LAST_SEED_EXIT_FILE"; }

# make_target <dir>
# A target that already has .claude/templates/.worktreeinclude vendored (the
# main copy loop's own job, out of scope for this oracle — see the header
# comment) — the REAL template content, stamped with the '#'-comment VENDORED
# header the same way the real copy loop would (header_for() proven above).
make_target() {
  local target="$1"
  mkdir -p "$target/.claude/templates"
  {
    printf '# VENDORED from agent-core@%s — do not edit here; open a task in agent-core\n' "$EXPECTED_TAG"
    cat "$TEMPLATE_SRC"
  } > "$target/.claude/templates/.worktreeinclude"
}

# --- Case 1: no .worktreeinclude at the target — seeded, header stripped,
# content matches the template minus its header line, byte-for-byte --------
T1="$WORK_DIR/t1-no-file"
make_target "$T1"
OUT1="$(run_seed "$T1")"
assert_eq "no file: exits 0" "0" "$(last_seed_exit)"
assert_contains "no file: reports seeded" "project file: .worktreeinclude seeded from .claude/templates/.worktreeinclude" "$OUT1"
[ -f "$T1/.worktreeinclude" ] || fail "no file: .worktreeinclude must exist afterward" "file missing"
assert_not_contains "no file: seeded copy carries no VENDORED header" \
  "VENDORED from agent-core@" "$(cat "$T1/.worktreeinclude" 2>/dev/null || true)"
assert_cmp_files "no file: seeded content matches the source template byte-for-byte" \
  "$TEMPLATE_SRC" "$T1/.worktreeinclude"

# --- Case 2: .worktreeinclude already present, with UNRELATED content — left
# entirely alone, byte-for-byte, no error -----------------------------------
T2="$WORK_DIR/t2-file-present"
make_target "$T2"
printf 'some-other-project-file.txt\n' > "$T2/.worktreeinclude"
BEFORE_T2="$(cat "$T2/.worktreeinclude")"
OUT2="$(run_seed "$T2")"
assert_eq "file present: exits 0" "0" "$(last_seed_exit)"
assert_contains "file present: reports already exists / left untouched" \
  "project file: .worktreeinclude already exists — left untouched" "$OUT2"
assert_eq "file present: content is byte-for-byte unchanged" "$BEFORE_T2" "$(cat "$T2/.worktreeinclude")"

# --- Case 3: consumer DELIBERATELY removed our .claude/agent_config.md line
# (an empty file) — still left entirely alone, never re-seeded with our
# default line ---------------------------------------------------------------
T3="$WORK_DIR/t3-deliberately-emptied"
make_target "$T3"
: > "$T3/.worktreeinclude"
OUT3="$(run_seed "$T3")"
assert_eq "deliberately emptied: exits 0" "0" "$(last_seed_exit)"
assert_contains "deliberately emptied: reports already exists / left untouched" \
  "project file: .worktreeinclude already exists — left untouched" "$OUT3"
assert_eq "deliberately emptied: file stays empty, never re-seeded" "" "$(cat "$T3/.worktreeinclude")"

# --- Case 4: no template vendored at all (e.g. a pinned tag predating this
# Task, or the tooling layer not selected) — silent no-op, not an error, no
# .worktreeinclude written ---------------------------------------------------
T4="$WORK_DIR/t4-no-template"
mkdir -p "$T4"
OUT4="$(run_seed "$T4")"
assert_eq "no template: exits 0" "0" "$(last_seed_exit)"
assert_eq "no template: produces no output" "" "$OUT4"
if [ -e "$T4/.worktreeinclude" ]; then
  fail "no template: .worktreeinclude must not be created" "file exists"
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all bootstrap-worktreeinclude-seed.test.sh table-driven cases passed (core/templates/.worktreeinclude carries the .claude/secrets/ warning and the .claude/agent_config.md default entry, never a VENDORED header at the source + header_for() stamps a '#'-comment header for .worktreeinclude, never HTML-comment, while an unrelated extension is unaffected + seed_project_file()'s header-strip recognizes the '#'-comment form + the REAL .worktreeinclude call: no file present -> seeded byte-for-byte / file present with unrelated content -> left untouched / consumer deliberately emptied the file -> left untouched, never re-seeded / no template vendored -> silent no-op)"
