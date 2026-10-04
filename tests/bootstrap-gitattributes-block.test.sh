#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for Task #398's step in bootstrap.sh: seeding and
# maintaining a marker-delimited agent-core managed block inside a consumer's
# own .gitattributes — the same insert-or-update-in-place discipline
# wire_gitlab_ci() already established for .gitlab-ci.yml, reused here via
# the shared strip_managed_block() helper rather than a second mechanism.
#
# The property that matters more than the block's own content: a consumer's
# own .gitattributes rules — above the block, below it, or both at once —
# must survive BYTE-FOR-BYTE. Every case below that starts from a file
# carrying foreign content asserts the foreign lines are still present
# afterward, verbatim, not merely "still somewhere in the file".
#
# Two pieces of REAL bootstrap.sh text are extracted and exercised directly
# (the same anchor/line-range extraction technique already established by
# tests/bootstrap-target-resolution.test.sh and tests/bootstrap-mcp-json.test.sh
# — never a hand-copied lookalike, so a later reshaping of the real script is
# caught here instead of this file quietly testing a stale copy of itself):
#
#   Part A — GITATTR_BEGIN/GITATTR_END (the marker text) plus
#   strip_managed_block(), the generic marker-stripping helper this file's
#   own .gitlab-ci.yml wiring (ci_strip_managed_block()) is now a thin
#   wrapper over.
#
#   Part B — target_has_bat_files() (per-target detection: a `*.bat text
#   eol=crlf` line is added only where the target tree actually contains a
#   `.bat` file, `.git` excluded) plus wire_gitattributes() itself (the
#   generate/insert/update step).
#
# Covers the four states the Task named explicitly: no file at all; file
# present without the block; file present with a stale block that needs
# updating; file present with the block AND foreign rules both above and
# below it — plus the *.bat-line per-target measurement, `.git`-directory
# exclusion for that measurement, and idempotent re-run byte-identity.
#
# Rework (MR !437, review round 1): a `grep -Fxq` presence check proves a
# foreign line's TEXT still exists somewhere in the file — it does not prove
# position, order, or byte-exact line endings, and it demonstrably would NOT
# have caught the CRLF-stripping defect this same round fixed in
# strip_managed_block()/wire_gitattributes() (a Windows Git-Bash gawk PC-port
# foreign CRLF line silently rewritten to LF passes `grep -Fxq` unchanged,
# since this platform's own grep/sed/awk trio all strip a trailing CR on
# READ, confirmed empirically while building this file — see
# foreign_prefix_bytes()/assert_cmp_files() below, which never uses any of
# the three for byte-exact work). Cases 2 and 4 now assert genuine
# byte-for-byte equality of everything outside the regenerated block via
# `cmp`, and four more states are added: a foreign file with no trailing
# newline; a CRLF-encoded foreign file (Case 2 below — the one that actually
# bit); a duplicated/nested marker pair; and a marker string appearing only
# as a substring inside an ordinary (non-managed) rule line.
#
# Deliberately does NOT invoke bootstrap.sh end-to-end (that would need a
# real --source tag clone) — same reasoning tests/bootstrap-mcp-json.test.sh
# already states for its own step: a real rehearsal on a throwaway consumer
# is what end-to-end coverage is for, not a fast per-commit oracle.
#
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-WIRE-6 (the block content and the per-target *.bat line)
#   VEN-WIRE-8 (consumer content survives byte-for-byte, CRLF included)
# Usage: bash tests/bootstrap-gitattributes-block.test.sh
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-gitattributes-block-test.$$)"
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

# assert_file_contains_line <label> <file> <exact-line>
# Byte-for-byte survival check: the given line must appear, VERBATIM, as one
# whole line of the file — not merely as a substring somewhere in it.
assert_file_contains_line() {
  local label="$1" file="$2" line="$3"
  grep -Fxq -- "$line" "$file" && return 0
  fail "$label" "expected file $file to contain the exact line: $line"
}

# assert_cmp_files <label> <expected-file> <actual-file>
# Genuine byte-for-byte equality via `cmp` — position, order and every byte
# (line endings included) must match, not merely "the same text somewhere".
# `cmp` (GNU coreutils) was confirmed binary-safe on this project's own
# Windows Git-Bash toolchain (unlike grep/sed/awk here — see the header
# comment above), so this is the one comparison in this file actually
# capable of catching a corrupted line ending.
assert_cmp_files() {
  local label="$1" expected="$2" actual="$3"
  cmp -s "$expected" "$actual" && return 0
  fail "$label" "byte-for-byte mismatch: $actual differs from $expected (line endings/position/order — not just text)"
}

GITATTR_BEGIN_TEXT='# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>'
GITATTR_END_TEXT='# <<< agent-core managed block (bootstrap.sh) <<<'

# begin_marker_line <file>
# The 1-based line number of GITATTR_BEGIN_TEXT in <file>, or empty if
# absent. `-x` requires the WHOLE line to equal GITATTR_BEGIN_TEXT — a line
# that merely MENTIONS the marker text as a substring (Case 7 below) must
# never be mistaken for it. `grep -n` is used ONLY to locate this number —
# never to read back the matched line's own bytes (this platform's grep
# silently strips a trailing CR even from a line it merely reports the
# number of; the numeric prefix before the first `:` is unaffected, since
# GITATTR_BEGIN_TEXT itself never carries a CR — it is plain-LF text this
# script always writes fresh via `echo`).
begin_marker_line() {
  grep -n -x -F -- "$GITATTR_BEGIN_TEXT" "$1" | head -1 | cut -d: -f1
}

# foreign_prefix_bytes <file> <outfile>
# Byte-exact copy of everything in <file> BEFORE the regenerated block,
# stopping one line short of GITATTR_BEGIN_TEXT — wire_gitattributes()
# always inserts exactly one blank separator line directly before the block
# when the remainder is non-empty (its own unconditional `echo ""` after the
# collapsed remainder), so "begin line minus 2" is the last line of genuine
# foreign content. Reads only through `head` (confirmed binary-safe above);
# never through strip_managed_block()/awk itself, or sed, so this oracle
# cannot share their CRLF-stripping defect and silently pass a corrupted
# result as correct.
foreign_prefix_bytes() {
  local file="$1" outfile="$2" begin_line
  begin_line="$(begin_marker_line "$file")"
  if [ -z "$begin_line" ] || [ "$begin_line" -le 2 ]; then
    : > "$outfile"
  else
    head -n "$((begin_line - 2))" "$file" > "$outfile"
  fi
}

# === Part A — GITATTR_BEGIN/GITATTR_END + strip_managed_block() ============
MARKERS_START='GITATTR_BEGIN="# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>"'
MARKERS_START_LINE="$(grep -n -F -x "$MARKERS_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$MARKERS_START_LINE" ] || {
  echo "ERROR: could not locate the GITATTR_BEGIN definition in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
STRIP_END_LINE="$(awk -v start="$MARKERS_START_LINE" 'NR > start && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
[ -n "$STRIP_END_LINE" ] || {
  echo "ERROR: could not locate the end of strip_managed_block() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PART_A_FILE="$WORK_DIR/part-a.sh"
sed -n "${MARKERS_START_LINE},${STRIP_END_LINE}p" "$BOOTSTRAP_SH" > "$PART_A_FILE"
grep -q '^strip_managed_block() {$' "$PART_A_FILE" || {
  echo "ERROR: extracted Part A does not define strip_managed_block() — extraction is desynced" >&2
  cat "$PART_A_FILE" >&2
  exit 1
}

# === Part B — target_has_bat_files() + wire_gitattributes() ================
WIRE_HELPER_START='target_has_bat_files() {'
WIRE_HELPER_START_LINE="$(grep -n -F -x "$WIRE_HELPER_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$WIRE_HELPER_START_LINE" ] || {
  echo "ERROR: could not locate target_has_bat_files() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
WIRE_START='wire_gitattributes() {'
WIRE_START_LINE="$(grep -n -F -x "$WIRE_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$WIRE_START_LINE" ] || {
  echo "ERROR: could not locate wire_gitattributes() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
WIRE_END_LINE="$(awk -v start="$WIRE_START_LINE" 'NR > start && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
[ -n "$WIRE_END_LINE" ] || {
  echo "ERROR: could not locate the end of wire_gitattributes() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PART_B_FILE="$WORK_DIR/part-b.sh"
sed -n "${WIRE_HELPER_START_LINE},${WIRE_END_LINE}p" "$BOOTSTRAP_SH" > "$PART_B_FILE"
grep -q '^wire_gitattributes() {$' "$PART_B_FILE" || {
  echo "ERROR: extracted Part B does not define wire_gitattributes() — extraction is desynced" >&2
  cat "$PART_B_FILE" >&2
  exit 1
}

# run_wire <target-dir> <tag>
# Runs the REAL extracted strip_managed_block()/target_has_bat_files()/
# wire_gitattributes() against <target-dir>/.gitattributes. Prints
# stdout+stderr; exit status is left in $LAST_WIRE_EXIT_FILE (a file, not a
# shell variable — this function's own stdout is captured via $(...) at every
# call site, a subshell boundary a plain variable assignment inside it would
# not survive).
LAST_WIRE_EXIT_FILE="$WORK_DIR/last-wire-exit"
run_wire() {
  local target="$1" tag="$2" out rc
  out="$(TARGET="$target" TAG="$tag" bash -c '
    set -eu
    . "'"$PART_A_FILE"'"
    . "'"$PART_B_FILE"'"
    wire_gitattributes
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
assert_contains "no file: reports the block was written" "written to .gitattributes" "$OUT1"
[ -f "$T1/.gitattributes" ] || fail "no file: .gitattributes must exist afterward" "file missing"
assert_file_contains_line "no file: begin marker present" "$T1/.gitattributes" \
  "# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>"
assert_file_contains_line "no file: end marker present" "$T1/.gitattributes" \
  "# <<< agent-core managed block (bootstrap.sh) <<<"
assert_file_contains_line "no file: * text=auto eol=lf line present" "$T1/.gitattributes" \
  "* text=auto eol=lf"
assert_file_contains_line "no file: *.sh text eol=lf line present" "$T1/.gitattributes" \
  "*.sh text eol=lf"
assert_not_contains "no file: no *.bat line when target has no .bat files" \
  "*.bat text eol=crlf" "$(cat "$T1/.gitattributes")"
assert_contains "no file: tag substituted into the regenerated-by comment" \
  "agent-core@$EXPECTED_TAG" "$(cat "$T1/.gitattributes")"

# --- Case 2: file present WITHOUT the block, CRLF-ENCODED foreign content —
# the exact state that actually corrupted (review round 1): a foreign
# CRLF-terminated line surviving byte-for-byte, not merely as text. --------
T2="$WORK_DIR/t2-no-block-crlf"
mkdir -p "$T2"
printf '*.png binary\r\n*.jar filter=lfs diff=lfs merge=lfs -text\r\n' > "$T2/.gitattributes"
cp "$T2/.gitattributes" "$WORK_DIR/t2-before.raw"
OUT2="$(run_wire "$T2" "$EXPECTED_TAG")"
assert_eq "no block, CRLF: exits 0" "0" "$(last_wire_exit)"
assert_contains "no block, CRLF: reports written (changed)" "written to .gitattributes" "$OUT2"
foreign_prefix_bytes "$T2/.gitattributes" "$WORK_DIR/t2-after-foreign.raw"
assert_cmp_files "no block, CRLF: foreign CRLF content survives byte-for-byte (line endings included)" \
  "$WORK_DIR/t2-before.raw" "$WORK_DIR/t2-after-foreign.raw"
assert_file_contains_line "no block, CRLF: begin marker now present" "$T2/.gitattributes" \
  "$GITATTR_BEGIN_TEXT"

# --- Case 3: file present WITH a stale block — updated in place -----------
T3="$WORK_DIR/t3-stale-block"
mkdir -p "$T3"
cat > "$T3/.gitattributes" <<'EOF'
# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>
# Regenerated by agent-core's bootstrap.sh on every sync of the `tooling`
# layer (currently agent-core@v0.0.1-stale). Anything written INSIDE this
# block is lost on the next sync — keep your own rules outside it.
* text=auto
# <<< agent-core managed block (bootstrap.sh) <<<
EOF
OUT3="$(run_wire "$T3" "$EXPECTED_TAG")"
assert_eq "stale block: exits 0" "0" "$(last_wire_exit)"
assert_contains "stale block: reports written (changed)" "written to .gitattributes" "$OUT3"
assert_not_contains "stale block: old tag no longer present" "v0.0.1-stale" "$(cat "$T3/.gitattributes")"
assert_contains "stale block: new tag present" "agent-core@$EXPECTED_TAG" "$(cat "$T3/.gitattributes")"
assert_file_contains_line "stale block: current * text=auto eol=lf line present" "$T3/.gitattributes" \
  "* text=auto eol=lf"
assert_file_contains_line "stale block: current *.sh text eol=lf line present" "$T3/.gitattributes" \
  "*.sh text eol=lf"

# --- Case 4: file present WITH the block AND CRLF-encoded foreign rules
# both above AND below it — the two foreign lines survive byte-for-byte,
# reassembled adjacently in their original order (no blank line originally
# separated either side from the stale block, so no blank-line-collapse
# normalization is in play here — see foreign_prefix_bytes()'s own
# "begin line minus 2" contract) -----------------------------------------
T4="$WORK_DIR/t4-block-plus-foreign-both-sides"
mkdir -p "$T4"
FOREIGN_ABOVE_4='*.psd filter=lfs diff=lfs merge=lfs -text'
FOREIGN_BELOW_4='docs/generated/** linguist-generated=true'
printf '%s\r\n# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>\r\n# Regenerated by agent-core'"'"'s bootstrap.sh on every sync of the `tooling`\r\n# layer (currently agent-core@v0.0.1-stale). Anything written INSIDE this\r\n# block is lost on the next sync — keep your own rules outside it.\r\n* text=auto\r\n# <<< agent-core managed block (bootstrap.sh) <<<\r\n%s\r\n' \
  "$FOREIGN_ABOVE_4" "$FOREIGN_BELOW_4" > "$T4/.gitattributes"
ORIGINAL_T4="$(cat "$T4/.gitattributes")"
printf '%s\r\n%s\r\n' "$FOREIGN_ABOVE_4" "$FOREIGN_BELOW_4" > "$WORK_DIR/t4-expected-foreign.raw"
OUT4="$(run_wire "$T4" "$EXPECTED_TAG")"
assert_eq "block+foreign both sides: exits 0" "0" "$(last_wire_exit)"
assert_contains "block+foreign both sides: reports written (changed)" "written to .gitattributes" "$OUT4"
foreign_prefix_bytes "$T4/.gitattributes" "$WORK_DIR/t4-after-foreign.raw"
assert_cmp_files "block+foreign both sides: both CRLF foreign lines survive byte-for-byte, in order" \
  "$WORK_DIR/t4-expected-foreign.raw" "$WORK_DIR/t4-after-foreign.raw"
assert_contains "block+foreign both sides: stale tag replaced" "agent-core@$EXPECTED_TAG" "$(cat "$T4/.gitattributes")"
assert_not_contains "block+foreign both sides: old tag gone" "v0.0.1-stale" "$(cat "$T4/.gitattributes")"
if [ "$(cat "$T4/.gitattributes")" = "$ORIGINAL_T4" ]; then
  fail "block+foreign both sides: block content must actually be refreshed" "file unchanged from the deliberately stale original"
fi

# --- Case 5: foreign file with NO TRAILING NEWLINE — the last byte of the
# last foreign line must not be lost or garbled. wire_gitattributes() always
# ADDS exactly one trailing newline of its own (its awk uses `print`, which
# always appends its own record separator) — that single, well-understood
# addition is the only difference the expected snapshot allows for. --------
T5NL="$WORK_DIR/t5-no-trailing-newline"
mkdir -p "$T5NL"
FOREIGN_NO_NL='*.docx diff=word'
printf '%s' "$FOREIGN_NO_NL" > "$T5NL/.gitattributes"
printf '%s\n' "$FOREIGN_NO_NL" > "$WORK_DIR/t5nl-expected-foreign.raw"
OUT5NL="$(run_wire "$T5NL" "$EXPECTED_TAG")"
assert_eq "no trailing newline: exits 0" "0" "$(last_wire_exit)"
assert_contains "no trailing newline: reports written (changed)" "written to .gitattributes" "$OUT5NL"
foreign_prefix_bytes "$T5NL/.gitattributes" "$WORK_DIR/t5nl-after-foreign.raw"
assert_cmp_files "no trailing newline: foreign line survives byte-for-byte (plus exactly one added newline)" \
  "$WORK_DIR/t5nl-expected-foreign.raw" "$WORK_DIR/t5nl-after-foreign.raw"

# --- Case 6: a DUPLICATED/nested marker pair — two complete begin/end blocks
# in the same file (a hand-corrupted or doubly-synced state). Every managed
# region must be stripped regardless of how many pairs exist (the skip flag
# toggles independently on each begin/end it meets), genuine foreign content
# between/around them survives byte-for-byte, and exactly one marker pair
# remains afterward — never two, never a leftover fragment of either stale
# block's own content. --------------------------------------------------------
T6DUP="$WORK_DIR/t6-duplicated-marker-pair"
mkdir -p "$T6DUP"
FOREIGN_TOP_6='*.top1 -diff'
FOREIGN_MID_6='*.mid1 -diff'
FOREIGN_BOTTOM_6='*.bottom1 -diff'
cat > "$T6DUP/.gitattributes" <<EOF
$FOREIGN_TOP_6
# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>
old-block-1-content-must-not-survive
# <<< agent-core managed block (bootstrap.sh) <<<
$FOREIGN_MID_6
# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>
old-block-2-content-must-not-survive
# <<< agent-core managed block (bootstrap.sh) <<<
$FOREIGN_BOTTOM_6
EOF
printf '%s\n%s\n%s\n' "$FOREIGN_TOP_6" "$FOREIGN_MID_6" "$FOREIGN_BOTTOM_6" > "$WORK_DIR/t6dup-expected-foreign.raw"
OUT6DUP="$(run_wire "$T6DUP" "$EXPECTED_TAG")"
assert_eq "duplicated marker pair: exits 0" "0" "$(last_wire_exit)"
foreign_prefix_bytes "$T6DUP/.gitattributes" "$WORK_DIR/t6dup-after-foreign.raw"
assert_cmp_files "duplicated marker pair: all three foreign lines survive byte-for-byte, in order" \
  "$WORK_DIR/t6dup-expected-foreign.raw" "$WORK_DIR/t6dup-after-foreign.raw"
assert_not_contains "duplicated marker pair: first stale block content gone" \
  "old-block-1-content-must-not-survive" "$(cat "$T6DUP/.gitattributes")"
assert_not_contains "duplicated marker pair: second stale block content gone" \
  "old-block-2-content-must-not-survive" "$(cat "$T6DUP/.gitattributes")"
BEGIN_COUNT_6DUP="$(grep -c -x -F -- "$GITATTR_BEGIN_TEXT" "$T6DUP/.gitattributes")"
END_COUNT_6DUP="$(grep -c -x -F -- "$GITATTR_END_TEXT" "$T6DUP/.gitattributes")"
assert_eq "duplicated marker pair: exactly one begin marker remains" "1" "$BEGIN_COUNT_6DUP"
assert_eq "duplicated marker pair: exactly one end marker remains" "1" "$END_COUNT_6DUP"

# --- Case 7: the marker string appearing only as a SUBSTRING inside an
# ordinary (non-managed) rule line — an exact-line match is required to
# enter skip mode, so a line that merely MENTIONS the marker text must be
# treated as plain foreign content, never mistaken for a real begin/end
# marker (no false-positive skip toggling, nothing swallowed). -------------
T7SUB="$WORK_DIR/t7-marker-substring"
mkdir -p "$T7SUB"
FOREIGN_LOOKALIKE_7="# see: ${GITATTR_BEGIN_TEXT} (mentioned in a comment, not the real marker)"
FOREIGN_BEFORE_7='*.before7 -diff'
FOREIGN_AFTER_7='*.after7 -diff'
printf '%s\n%s\n%s\n' "$FOREIGN_BEFORE_7" "$FOREIGN_LOOKALIKE_7" "$FOREIGN_AFTER_7" > "$T7SUB/.gitattributes"
cp "$T7SUB/.gitattributes" "$WORK_DIR/t7sub-expected-foreign.raw"
OUT7SUB="$(run_wire "$T7SUB" "$EXPECTED_TAG")"
assert_eq "marker substring: exits 0" "0" "$(last_wire_exit)"
assert_contains "marker substring: reports written (changed)" "written to .gitattributes" "$OUT7SUB"
foreign_prefix_bytes "$T7SUB/.gitattributes" "$WORK_DIR/t7sub-after-foreign.raw"
assert_cmp_files "marker substring: the lookalike line and its neighbors all survive byte-for-byte, untouched" \
  "$WORK_DIR/t7sub-expected-foreign.raw" "$WORK_DIR/t7sub-after-foreign.raw"

# --- Case 8: *.bat detection — a target that DOES carry a .bat file gets the
# extra line; a .bat sitting only inside .git/ (not checked out) must not
# count. ----------------------------------------------------------------------
T8="$WORK_DIR/t8-has-bat"
mkdir -p "$T8/scripts" "$T8/.git"
: > "$T8/scripts/build.BAT"
: > "$T8/.git/history-only.bat"
OUT8="$(run_wire "$T8" "$EXPECTED_TAG")"
assert_eq "bat detection: exits 0" "0" "$(last_wire_exit)"
assert_file_contains_line "bat detection: *.bat line added when a real .bat file exists" \
  "$T8/.gitattributes" "*.bat text eol=crlf"

T8NB="$WORK_DIR/t8-no-bat"
mkdir -p "$T8NB"
OUT8NB="$(run_wire "$T8NB" "$EXPECTED_TAG")"
assert_eq "no bat: exits 0" "0" "$(last_wire_exit)"
assert_not_contains "no bat: *.bat line absent when target has no .bat files" \
  "*.bat text eol=crlf" "$(cat "$T8NB/.gitattributes")"

# --- Case 9: idempotent re-run — identical target, second call reports
# "already up to date (unchanged)" and the file stays byte-identical --------
T9="$WORK_DIR/t9-idempotent"
mkdir -p "$T9"
run_wire "$T9" "$EXPECTED_TAG" >/dev/null
CONTENT_AFTER_RUN1="$(cat "$T9/.gitattributes")"
OUT9="$(run_wire "$T9" "$EXPECTED_TAG")"
assert_contains "idempotent: second identical run reports unchanged" "already up to date (unchanged)" "$OUT9"
if [ "$(cat "$T9/.gitattributes")" != "$CONTENT_AFTER_RUN1" ]; then
  fail "idempotent: file must stay byte-identical across a no-op re-run" "content changed between run 1 and run 2"
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all bootstrap-gitattributes-block.test.sh table-driven cases passed (no file created / no-block CRLF-encoded file gets the block appended with foreign content byte-for-byte / stale block updated in place / block+foreign-both-sides CRLF byte-for-byte on both sides / no-trailing-newline foreign content byte-for-byte / duplicated marker pair fully stripped down to one, foreign content between and around byte-for-byte / marker substring inside an ordinary line never mistaken for the real marker / *.bat line added only when a real .bat file exists, .git-only .bat excluded / idempotent re-run byte-identical)"
