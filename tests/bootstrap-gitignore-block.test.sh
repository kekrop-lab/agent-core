#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for Task #616's step in bootstrap.sh (Issue #615 half
# 1): seeding and maintaining a marker-delimited agent-core managed block
# inside a consumer's own .gitignore — the same insert-or-update-in-place
# discipline wire_gitattributes() (Task #398) already established for
# .gitattributes, reused here via the shared strip_managed_block() helper
# rather than a second/third mechanism.
#
# The property that matters more than the block's own content: a consumer's
# own .gitignore entries — above the block, below it, or both at once — must
# survive BYTE-FOR-BYTE. Three pieces of REAL bootstrap.sh text are extracted
# and exercised directly (the same anchor/line-range extraction technique
# tests/bootstrap-gitattributes-block.test.sh already established — never a
# hand-copied lookalike, so a later reshaping of the real script is caught
# here instead of this file quietly testing a stale copy of itself):
#
#   Part A — GITIGNORE_BEGIN/GITIGNORE_END (the marker text) plus
#   strip_managed_block(), the generic marker-stripping helper .gitattributes'
#   own wiring already reuses instead of reinventing.
#
#   Part B — wire_gitignore() itself (the generate/insert/update step).
#
#   Part C (added rework round 1, MR !661) — preflight_gitignore(), the
#   half-deleted-block hard stop mirrored from preflight_gitattributes()/
#   preflight_tooling(): without it, strip_managed_block() would treat
#   everything after a lone begin marker as "inside the block" and silently
#   discard it, defeating the very byte-for-byte guarantee this file exists
#   to prove. run_wire() below always runs it before wire_gitignore(), in the
#   same order the real script does.
#
# Covers the four cases the Task named explicitly — consumer with no
# .gitignore at all (block created); consumer with a hand-maintained
# .gitignore (its content survives byte-for-byte, above and below); a second
# bootstrap run (exactly one block, content refreshed in place); the seeded
# `.claude/worktrees/` pattern actually ignoring a real
# `.claude/worktrees/<name>/` path via `git check-ignore`, not merely being
# present as text in the file — plus the Reviewer's own rework-round-1
# finding (MR !661): a half-deleted block (begin marker, no end marker) must
# be refused outright, with nothing written at all. Extended by Task #637
# (Issue #635) for the SECOND seeded line, `.claude/version-check-cache.json`
# — the version-check.cjs SessionStart hook's own per-checkout lookup
# cache — asserted present (case 1) and genuinely ignored (case 4), the same
# two ways `.claude/worktrees/` already is; and by Task #637 rework round 1
# for a THIRD line, `.claude/.version-check-cache.json.*.tmp` — that same
# hook's own leftover atomic-write temp file — asserted the same two ways.
#
# Deliberately does NOT invoke bootstrap.sh end-to-end (that would need a
# real --source tag clone) — same reasoning tests/bootstrap-mcp-json.test.sh
# and tests/bootstrap-gitattributes-block.test.sh already state for their own
# steps: a real rehearsal on a throwaway consumer is what end-to-end coverage
# is for, not a fast per-commit oracle. Case 4 below still needs a real `git`
# repository (git check-ignore has no other way to be exercised); it builds
# one from scratch in $WORK_DIR, entirely throwaway, no network.
#
#
# Docs facts (docs/vendoring/) this file checks, named by ID:
#   VEN-WIRE-7 (the block entries, each really ignoring its path)
#   VEN-WIRE-8 (consumer content survives byte-for-byte around the block)
# Usage: bash tests/bootstrap-gitignore-block.test.sh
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-gitignore-block-test.$$)"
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
assert_cmp_files() {
  local label="$1" expected="$2" actual="$3"
  cmp -s "$expected" "$actual" && return 0
  fail "$label" "byte-for-byte mismatch: $actual differs from $expected (line endings/position/order — not just text)"
}

GITIGNORE_BEGIN_TEXT='# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>'
GITIGNORE_END_TEXT='# <<< agent-core managed block (bootstrap.sh) <<<'

# begin_marker_line <file>
# The 1-based line number of GITIGNORE_BEGIN_TEXT in <file>, or empty if
# absent. `-x` requires the WHOLE line to equal GITIGNORE_BEGIN_TEXT.
begin_marker_line() {
  grep -n -x -F -- "$GITIGNORE_BEGIN_TEXT" "$1" | head -1 | cut -d: -f1
}

# foreign_prefix_bytes <file> <outfile>
# Byte-exact copy of everything in <file> BEFORE the regenerated block,
# stopping one line short of GITIGNORE_BEGIN_TEXT — wire_gitignore() always
# inserts exactly one blank separator line directly before the block when the
# remainder is non-empty (its own unconditional `echo ""` after the collapsed
# remainder), so "begin line minus 2" is the last line of genuine foreign
# content.
foreign_prefix_bytes() {
  local file="$1" outfile="$2" begin_line
  begin_line="$(begin_marker_line "$file")"
  if [ -z "$begin_line" ] || [ "$begin_line" -le 2 ]; then
    : > "$outfile"
  else
    head -n "$((begin_line - 2))" "$file" > "$outfile"
  fi
}

# === Part A — GITIGNORE_BEGIN/GITIGNORE_END + strip_managed_block() ========
MARKERS_START='GITIGNORE_BEGIN="# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>"'
MARKERS_START_LINE="$(grep -n -F -x "$MARKERS_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$MARKERS_START_LINE" ] || {
  echo "ERROR: could not locate the GITIGNORE_BEGIN definition in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
STRIP_START_LINE="$(awk 'NR > 1 && $0 == "strip_managed_block() {" { print NR; exit }' "$BOOTSTRAP_SH")"
[ -n "$STRIP_START_LINE" ] || {
  echo "ERROR: could not locate strip_managed_block() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
STRIP_END_LINE="$(awk -v start="$STRIP_START_LINE" 'NR > start && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
[ -n "$STRIP_END_LINE" ] || {
  echo "ERROR: could not locate the end of strip_managed_block() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PART_A_FILE="$WORK_DIR/part-a.sh"
{
  sed -n "${MARKERS_START_LINE}p" "$BOOTSTRAP_SH"
  awk -v b="$MARKERS_START_LINE" 'NR == b + 1 { print }' "$BOOTSTRAP_SH"
  sed -n "${STRIP_START_LINE},${STRIP_END_LINE}p" "$BOOTSTRAP_SH"
} > "$PART_A_FILE"
grep -q '^strip_managed_block() {$' "$PART_A_FILE" || {
  echo "ERROR: extracted Part A does not define strip_managed_block() — extraction is desynced" >&2
  cat "$PART_A_FILE" >&2
  exit 1
}
grep -q '^GITIGNORE_BEGIN=' "$PART_A_FILE" || {
  echo "ERROR: extracted Part A does not define GITIGNORE_BEGIN — extraction is desynced" >&2
  cat "$PART_A_FILE" >&2
  exit 1
}

# === Part B — wire_gitignore() itself =======================================
WIRE_START='wire_gitignore() {'
WIRE_START_LINE="$(grep -n -F -x "$WIRE_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$WIRE_START_LINE" ] || {
  echo "ERROR: could not locate wire_gitignore() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
WIRE_END_LINE="$(awk -v start="$WIRE_START_LINE" 'NR > start && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
[ -n "$WIRE_END_LINE" ] || {
  echo "ERROR: could not locate the end of wire_gitignore() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PART_B_FILE="$WORK_DIR/part-b.sh"
sed -n "${WIRE_START_LINE},${WIRE_END_LINE}p" "$BOOTSTRAP_SH" > "$PART_B_FILE"
grep -q '^wire_gitignore() {$' "$PART_B_FILE" || {
  echo "ERROR: extracted Part B does not define wire_gitignore() — extraction is desynced" >&2
  cat "$PART_B_FILE" >&2
  exit 1
}

# === Part C — preflight_gitignore() (Task #616 rework round 1, MR !661) ====
# The same "refuse to guess" half-deleted-block hard stop preflight_tooling()
# and preflight_gitattributes() already carry, mirrored for .gitignore: a
# begin marker with no matching end marker must refuse before wire_gitignore()
# ever runs, since strip_managed_block() would otherwise treat everything
# after the lone begin marker as "inside the block" and silently discard it.
PREFLIGHT_START='preflight_gitignore() {'
PREFLIGHT_START_LINE="$(grep -n -F -x "$PREFLIGHT_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$PREFLIGHT_START_LINE" ] || {
  echo "ERROR: could not locate preflight_gitignore() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PREFLIGHT_END_LINE="$(awk -v start="$PREFLIGHT_START_LINE" 'NR > start && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
[ -n "$PREFLIGHT_END_LINE" ] || {
  echo "ERROR: could not locate the end of preflight_gitignore() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PART_C_FILE="$WORK_DIR/part-c.sh"
sed -n "${PREFLIGHT_START_LINE},${PREFLIGHT_END_LINE}p" "$BOOTSTRAP_SH" > "$PART_C_FILE"
grep -q '^preflight_gitignore() {$' "$PART_C_FILE" || {
  echo "ERROR: extracted Part C does not define preflight_gitignore() — extraction is desynced" >&2
  cat "$PART_C_FILE" >&2
  exit 1
}

# run_wire <target-dir> <tag>
# Runs the REAL extracted strip_managed_block()/preflight_gitignore()/
# wire_gitignore() against <target-dir>/.gitignore, in the SAME order the
# real bootstrap.sh runs them (preflight before wire) — so a half-deleted
# block is refused before anything is written, exactly like a real run.
# Prints stdout+stderr; exit status is left in $LAST_WIRE_EXIT_FILE (a file,
# not a shell variable — this function's own stdout is captured via $(...)
# at every call site, a subshell boundary a plain variable assignment inside
# it would not survive).
LAST_WIRE_EXIT_FILE="$WORK_DIR/last-wire-exit"
run_wire() {
  local target="$1" tag="$2" out rc
  out="$(TARGET="$target" TAG="$tag" bash -c '
    set -eu
    . "'"$PART_A_FILE"'"
    . "'"$PART_C_FILE"'"
    . "'"$PART_B_FILE"'"
    preflight_gitignore
    wire_gitignore
  ' 2>&1)" && rc=0 || rc=$?
  printf '%s' "$rc" > "$LAST_WIRE_EXIT_FILE"
  printf '%s' "$out"
}
last_wire_exit() { cat "$LAST_WIRE_EXIT_FILE"; }

EXPECTED_TAG="v9.9.9-test"

# --- Case 1: no .gitignore at all — created, containing only the block ----
T1="$WORK_DIR/t1-no-file"
mkdir -p "$T1"
OUT1="$(run_wire "$T1" "$EXPECTED_TAG")"
assert_eq "no file: exits 0" "0" "$(last_wire_exit)"
assert_contains "no file: reports the block was written" "written to .gitignore" "$OUT1"
[ -f "$T1/.gitignore" ] || fail "no file: .gitignore must exist afterward" "file missing"
assert_file_contains_line "no file: begin marker present" "$T1/.gitignore" \
  "$GITIGNORE_BEGIN_TEXT"
assert_file_contains_line "no file: end marker present" "$T1/.gitignore" \
  "$GITIGNORE_END_TEXT"
assert_file_contains_line "no file: .claude/worktrees/ line present" "$T1/.gitignore" \
  ".claude/worktrees/"
assert_file_contains_line "no file: .claude/version-check-cache.json line present" "$T1/.gitignore" \
  ".claude/version-check-cache.json"
assert_file_contains_line "no file: .claude/.version-check-cache.json.*.tmp line present" "$T1/.gitignore" \
  ".claude/.version-check-cache.json.*.tmp"
assert_file_contains_line "no file: temp_md/ line present" "$T1/.gitignore" \
  "temp_md/"
assert_file_contains_line "no file: secrets directory line present" "$T1/.gitignore" \
  ".claude/secrets/"
assert_file_contains_line "no file: agent_config.md line present" "$T1/.gitignore" \
  ".claude/agent_config.md"
assert_contains "no file: tag substituted into the regenerated-by comment" \
  "agent-core@$EXPECTED_TAG" "$(cat "$T1/.gitignore")"

# --- Case 2: consumer with a hand-maintained .gitignore — an ALREADY
# hand-seeded stale block, plus the consumer's own foreign entries both
# ABOVE and BELOW it — survives byte-for-byte, on both sides, in order,
# neither reordered nor reinterpreted; only the managed block itself is
# regenerated. -------------------------------------------------------------
T2="$WORK_DIR/t2-hand-maintained"
mkdir -p "$T2"
FOREIGN_ABOVE_2='node_modules/'
FOREIGN_BELOW_2='*.local.env'
cat > "$T2/.gitignore" <<EOF
$FOREIGN_ABOVE_2
# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>
old-stale-block-content-must-not-survive
# <<< agent-core managed block (bootstrap.sh) <<<
$FOREIGN_BELOW_2
EOF
OUT2="$(run_wire "$T2" "$EXPECTED_TAG")"
assert_eq "hand-maintained: exits 0" "0" "$(last_wire_exit)"
assert_contains "hand-maintained: reports written (changed)" "written to .gitignore" "$OUT2"
assert_not_contains "hand-maintained: stale block content is gone" \
  "old-stale-block-content-must-not-survive" "$(cat "$T2/.gitignore")"
assert_file_contains_line "hand-maintained: foreign line above the block survives" "$T2/.gitignore" \
  "$FOREIGN_ABOVE_2"
assert_file_contains_line "hand-maintained: foreign line below the block survives" "$T2/.gitignore" \
  "$FOREIGN_BELOW_2"
# strip_managed_block() strips only the marker-delimited block itself — every
# other line, whether the consumer wrote it before or after that block, is
# folded into ONE remainder and re-emitted together, in original relative
# order, directly ahead of the freshly regenerated block (the identical
# property tests/bootstrap-gitattributes-block.test.sh's own "block+foreign
# both sides" case already establishes for wire_gitattributes()). Both
# foreign lines must therefore land together, byte-for-byte, still in order.
foreign_prefix_bytes "$T2/.gitignore" "$WORK_DIR/t2-after-foreign.raw"
printf '%s\n%s\n' "$FOREIGN_ABOVE_2" "$FOREIGN_BELOW_2" > "$WORK_DIR/t2-expected-foreign.raw"
assert_cmp_files "hand-maintained: both foreign lines survive byte-for-byte, in order" \
  "$WORK_DIR/t2-expected-foreign.raw" "$WORK_DIR/t2-after-foreign.raw"
AFTER_BLOCK_TAIL="$(awk -v e="$GITIGNORE_END_TEXT" 'f{print} $0==e{f=1}' "$T2/.gitignore")"
assert_eq "hand-maintained: nothing foreign is left dangling after the regenerated block" "" "$AFTER_BLOCK_TAIL"

# --- Case 3: second bootstrap run — exactly one block, refreshed in place -
T3="$WORK_DIR/t3-second-run"
mkdir -p "$T3"
STALE_TAG="v0.0.1-stale"
run_wire "$T3" "$STALE_TAG" >/dev/null
CONTENT_AFTER_RUN1="$(cat "$T3/.gitignore")"
assert_contains "second run: first run carries the stale tag" "agent-core@$STALE_TAG" "$CONTENT_AFTER_RUN1"
OUT3="$(run_wire "$T3" "$EXPECTED_TAG")"
assert_eq "second run: exits 0" "0" "$(last_wire_exit)"
assert_contains "second run: reports written (changed)" "written to .gitignore" "$OUT3"
assert_not_contains "second run: stale tag no longer present" "$STALE_TAG" "$(cat "$T3/.gitignore")"
assert_contains "second run: fresh tag present" "agent-core@$EXPECTED_TAG" "$(cat "$T3/.gitignore")"
BEGIN_COUNT_3="$(grep -c -x -F -- "$GITIGNORE_BEGIN_TEXT" "$T3/.gitignore")"
END_COUNT_3="$(grep -c -x -F -- "$GITIGNORE_END_TEXT" "$T3/.gitignore")"
assert_eq "second run: exactly one begin marker remains" "1" "$BEGIN_COUNT_3"
assert_eq "second run: exactly one end marker remains" "1" "$END_COUNT_3"
# A third, identical run must be a true no-op — reported as unchanged and the
# file must stay byte-identical.
CONTENT_AFTER_RUN2="$(cat "$T3/.gitignore")"
OUT3B="$(run_wire "$T3" "$EXPECTED_TAG")"
assert_contains "second run: an immediately-following identical run reports unchanged" \
  "already up to date (unchanged)" "$OUT3B"
if [ "$(cat "$T3/.gitignore")" != "$CONTENT_AFTER_RUN2" ]; then
  fail "second run: file must stay byte-identical across a no-op re-run" "content changed"
fi

# --- Case 4: the seeded pattern actually ignores a real
# .claude/worktrees/<name>/ path via `git check-ignore` — not merely present
# as text in the file. Needs a real git repository; entirely throwaway,
# built from scratch here, no network. -------------------------------------
if command -v git >/dev/null 2>&1; then
  T4="$WORK_DIR/t4-check-ignore"
  mkdir -p "$T4"
  git init --quiet "$T4"
  git -C "$T4" config user.email "test@example.invalid"
  git -C "$T4" config user.name "test"
  run_wire "$T4" "$EXPECTED_TAG" >/dev/null
  mkdir -p "$T4/.claude/worktrees/agent-abc123"
  : > "$T4/.claude/worktrees/agent-abc123/marker.txt"
  if git -C "$T4" check-ignore -q ".claude/worktrees/agent-abc123/marker.txt"; then
    : # ignored, as expected
  else
    fail "check-ignore: a file under .claude/worktrees/<name>/ must be ignored" \
      "git check-ignore did not report .claude/worktrees/agent-abc123/marker.txt as ignored"
  fi
  if git -C "$T4" check-ignore -q ".claude/worktrees"; then
    : # the directory itself, as expected
  else
    fail "check-ignore: .claude/worktrees itself must be ignored" \
      "git check-ignore did not report .claude/worktrees as ignored"
  fi
  # The three never-commit paths (Task #685): a real file under each must be
  # genuinely ignored, not merely listed as text.
  mkdir -p "$T4/temp_md" "$T4/.claude/secrets/gitlab"
  : > "$T4/temp_md/scratch.md"
  : > "$T4/.claude/secrets/gitlab/coder.pat"
  : > "$T4/.claude/agent_config.md"
  for p in temp_md/scratch.md .claude/secrets/gitlab/coder.pat .claude/agent_config.md; do
    if git -C "$T4" check-ignore -q "$p"; then
      : # ignored, as expected
    else
      fail "check-ignore: $p must be ignored" "git check-ignore did not report $p as ignored"
    fi
  done
  mkdir -p "$T4/.claude"
  : > "$T4/.claude/version-check-cache.json"
  if git -C "$T4" check-ignore -q ".claude/version-check-cache.json"; then
    : # ignored, as expected (Task #637)
  else
    fail "check-ignore: .claude/version-check-cache.json must be ignored" \
      "git check-ignore did not report .claude/version-check-cache.json as ignored"
  fi
  : > "$T4/.claude/.version-check-cache.json.12345.tmp"
  if git -C "$T4" check-ignore -q ".claude/.version-check-cache.json.12345.tmp"; then
    : # ignored, as expected (Task #637 rework round 1)
  else
    fail "check-ignore: a leftover .version-check-cache.json.<pid>.tmp file must be ignored" \
      "git check-ignore did not report .claude/.version-check-cache.json.12345.tmp as ignored"
  fi
else
  echo "SKIP: case 4 (git check-ignore) — no git on PATH" >&2
fi

# --- Case 5 (rework round 1, MR !661 — the Reviewer's own Major finding):
# a HALF-DELETED block — the begin marker present, the end marker missing
# (a stray hand edit or a bad merge) — must be refused OUTRIGHT by
# preflight_gitignore(), before wire_gitignore() ever runs, with NOTHING
# written: strip_managed_block() has no way to tell "the block runs to the
# end of the file" apart from "the end marker was simply deleted", so
# proceeding would silently eat every line after the stray begin marker. ---
T5="$WORK_DIR/t5-half-deleted-block"
mkdir -p "$T5"
FOREIGN_BEFORE_5='*.bak'
FOREIGN_TRAPPED_5='this-line-must-survive-untouched'
cat > "$T5/.gitignore" <<EOF
$FOREIGN_BEFORE_5
# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>
$FOREIGN_TRAPPED_5
EOF
ORIGINAL_T5="$(cat "$T5/.gitignore")"
OUT5="$(run_wire "$T5" "$EXPECTED_TAG")"
assert_eq "half-deleted block: exits non-zero (hard refusal)" "1" "$(last_wire_exit)"
assert_contains "half-deleted block: names the begin-marker-without-end-marker condition" \
  "begin marker but no end marker" "$OUT5"
assert_eq "half-deleted block: nothing is written — file stays byte-identical" \
  "$ORIGINAL_T5" "$(cat "$T5/.gitignore")"
assert_contains "half-deleted block: the trapped line was never silently discarded" \
  "$FOREIGN_TRAPPED_5" "$(cat "$T5/.gitignore")"

# --- Case 6 (Task #685): update-in-place on a target that already carries the
# OLD three-entry block (as written by an earlier agent-core tag) plus foreign
# lines — the three new entries must appear inside the one refreshed block,
# the old entries stay, the foreign lines survive, and exactly one marker pair
# remains. ---------------------------------------------------------------
T6="$WORK_DIR/t6-old-block-update"
mkdir -p "$T6"
cat > "$T6/.gitignore" <<EOF
node_modules/
$GITIGNORE_BEGIN_TEXT
# Regenerated by agent-core's bootstrap.sh on every sync of the \`tooling\`
# layer (currently agent-core@v2.10.0).
.claude/worktrees/
.claude/version-check-cache.json
.claude/.version-check-cache.json.*.tmp
$GITIGNORE_END_TEXT
*.local.env
EOF
OUT6="$(run_wire "$T6" "$EXPECTED_TAG")"
assert_eq "old block update: exits 0" "0" "$(last_wire_exit)"
assert_contains "old block update: reports written (changed)" "written to .gitignore" "$OUT6"
for entry in "temp_md/" ".claude/secrets/" ".claude/agent_config.md" \
             ".claude/worktrees/" ".claude/version-check-cache.json"; do
  assert_file_contains_line "old block update: $entry present" "$T6/.gitignore" "$entry"
done
assert_file_contains_line "old block update: foreign line above survives" "$T6/.gitignore" "node_modules/"
assert_file_contains_line "old block update: foreign line below survives" "$T6/.gitignore" "*.local.env"
assert_eq "old block update: exactly one begin marker" "1" \
  "$(grep -c -x -F -- "$GITIGNORE_BEGIN_TEXT" "$T6/.gitignore")"
# The three new entries must sit INSIDE the managed block, not leak outside it.
INSIDE6="$(awk -v b="$GITIGNORE_BEGIN_TEXT" -v e="$GITIGNORE_END_TEXT" '$0==b{f=1;next} $0==e{f=0} f' "$T6/.gitignore")"
assert_contains "old block update: temp_md/ inside the block" "temp_md/" "$INSIDE6"
assert_contains "old block update: secrets inside the block" ".claude/secrets/" "$INSIDE6"
assert_contains "old block update: agent_config.md inside the block" ".claude/agent_config.md" "$INSIDE6"
# A further identical run is a true no-op.
OUT6B="$(run_wire "$T6" "$EXPECTED_TAG")"
assert_contains "old block update: next identical run reports unchanged" \
  "already up to date (unchanged)" "$OUT6B"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all bootstrap-gitignore-block.test.sh table-driven cases passed (no file created / hand-maintained .gitignore content survives byte-for-byte above and below the block / second run refreshes the block in place, exactly one marker pair, a further identical run reports unchanged / seeded .claude/worktrees/ pattern actually ignores a real .claude/worktrees/<name>/ path via git check-ignore / the three never-commit paths (temp_md/, the secrets directory, agent_config.md) are seeded on a fresh target, genuinely ignored per git check-ignore, and added inside the block when an old three-entry block is updated in place / half-deleted block — begin marker, no end marker — is refused outright by preflight_gitignore(), nothing written)"
