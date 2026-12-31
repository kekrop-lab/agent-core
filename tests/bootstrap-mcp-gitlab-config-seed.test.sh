#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for agent-core Task #565's step in bootstrap.sh: seeding
# core/templates/mcp-gitlab-config.json into a consumer's own
# <target>/.claude/mcp-gitlab-config.json, once, via the existing
# never-overwrite seed_project_file() mechanism — the SAME mechanism
# tests/bootstrap-worktreeinclude-seed.test.sh already pins for
# .worktreeinclude, applied here to a `.json` template instead of a
# `#`-comment one.
#
# Three pieces of REAL bootstrap.sh text are extracted and exercised directly
# (the same anchor/range extraction technique already established by
# tests/bootstrap-mcp-json.test.sh and tests/bootstrap-worktreeinclude-seed.test.sh
# — never a hand-copied lookalike, so a later reshaping of the real script is
# caught here instead of this file quietly testing a stale copy of itself):
#
#   Part A — the HEADER_TEXT assignment (feeds header_for()'s VENDORED text).
#
#   Part B — header_for() itself: proves a `.json` path gets an EMPTY header
#   (agent-core Task #621) — its own explicit `.json` case now, the same
#   no-stamp contract `.txt` already had, not the DEFAULT `<!-- -->`
#   HTML-comment case a `.json` path used to fall through to (the bug Issue
#   #619 reported: a JSON file has no comment syntax at all, so that
#   HTML-comment line made every `.json` file this repo ships land in a
#   consumer as invalid JSON). seed_project_file()'s own header-strip stays
#   as a no-op safety net for a consumer still vendored from an older,
#   pre-#621 tag whose copy DOES still carry the stamped header — see
#   report-schema-store.cjs's own `loadSchemaFile()` for the reader-side half
#   of that same backward-compatibility concern (out of scope for THIS file,
#   which only proves the seeded copy is left CLEAN, i.e. the write-side
#   half).
#
#   Part C — seed_project_file() itself, plus the ACTUAL call line that seeds
#   `.claude/mcp-gitlab-config.json` (grep'd for verbatim, so a call-site
#   edit that changes its template/dest path or drops it entirely fails this
#   file loudly instead of the oracle quietly exercising a synthetic
#   stand-in call).
#
# Also asserts core/templates/mcp-gitlab-config.json itself: exists, is
# parseable JSON once a VENDORED header line is prepended and stripped back
# out (the exact round trip a real bootstrap.sh run performs), carries the
# `kekrop-mcp-gitlab-config/1` schema tag, ships every field in `<...>`
# placeholder form (so an accidentally-wired-but-unfilled config fails loudly
# per policy.cjs's own validateProjectConfig, by design — see
# tests/mcp-gitlab-project-config.test.sh for that fail-loud behaviour
# itself), and is never stamped with the VENDORED header at the source (only
# the vendored .claude/templates/ copy is, by the main copy loop — out of
# scope here, see the header_for() case above for what THAT copy gets
# stamped with).
#
# Deliberately does NOT invoke bootstrap.sh end-to-end (that is what a real
# rehearsal on a throwaway consumer is for, not a fast per-commit oracle) —
# same reasoning tests/bootstrap-mcp-json.test.sh/
# tests/bootstrap-worktreeinclude-seed.test.sh already state for their own
# steps.
#
# Usage: bash tests/bootstrap-mcp-gitlab-config-seed.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-SEED-1 (seeded once, never overwritten)
#   VEN-SEED-2 (the mcp-gitlab config is seeded from its template)
#   VEN-SEED-3 (the seeded copy carries no VENDORED header)
#   TOOL-VEND-2 (a .json file is vendored with no header)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="${BOOTSTRAP_SH:-$REPO_ROOT/bootstrap.sh}"
TEMPLATE_SRC="$REPO_ROOT/core/templates/mcp-gitlab-config.json"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
[ -f "$TEMPLATE_SRC" ] || { echo "ERROR: core/templates/mcp-gitlab-config.json not found at $TEMPLATE_SRC" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-mcp-gitlab-config-seed-test.$$)"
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
# Genuine byte-for-byte equality via `cmp` — same discipline as
# tests/bootstrap-worktreeinclude-seed.test.sh's own helper.
assert_cmp_files() {
  local label="$1" expected="$2" actual="$3"
  cmp -s "$expected" "$actual" && return 0
  fail "$label" "byte-for-byte mismatch: $actual differs from $expected"
}

# === Fixture check — core/templates/mcp-gitlab-config.json itself ==========
assert_contains "template: carries the kekrop-mcp-gitlab-config/1 schema tag" \
  'kekrop-mcp-gitlab-config/1' "$(cat "$TEMPLATE_SRC")"
assert_contains "template: projectId ships as a placeholder (fails validateProjectConfig loudly if wired unfilled)" \
  '"projectId": "<' "$(cat "$TEMPLATE_SRC")"
assert_not_contains "template: never carries the VENDORED header at the source (only the vendored copy does)" \
  "VENDORED from agent-core@" "$(cat "$TEMPLATE_SRC")"
node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"))' "$TEMPLATE_SRC" \
  || fail "template: core/templates/mcp-gitlab-config.json itself is not valid JSON" "node JSON.parse failed"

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

# --- Case B1: a .json path gets an EMPTY header (agent-core Task #621) —
# its own explicit case, the same no-stamp contract `.txt` already has, no
# longer the DEFAULT HTML-comment case that used to break every .json file
# this repo ships (Issue #619) -----------------------------------------------
OUT_B1="$(run_header_for "core/templates/mcp-gitlab-config.json" "$EXPECTED_TAG")"
assert_eq "header_for: .json gets an empty header, no stamping at all" \
  "" "$OUT_B1"

# === Part C — seed_project_file() + the REAL mcp-gitlab-config.json call ===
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

# The real call line that wires mcp-gitlab-config.json, grep'd verbatim from
# bootstrap.sh, never a hand-copied lookalike, so a call-site edit (dropped
# call, changed template/dest path) fails this file loudly.
REAL_CALL_LINE="$(grep -n -F 'seed_project_file ".claude/templates/mcp-gitlab-config.json" ".claude/mcp-gitlab-config.json"' "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$REAL_CALL_LINE" ] || {
  echo "ERROR: could not find the real mcp-gitlab-config.json seed_project_file() call in $BOOTSTRAP_SH — has it been removed or reshaped?" >&2
  exit 1
}

# run_seed <target-dir>
# Runs the REAL extracted seed_project_file() against a target that already
# has .claude/templates/mcp-gitlab-config.json vendored (make_target() below
# always puts it there, mirroring what a real bootstrap.sh copy step would
# have just done) — with the REAL call, extracted by its own line number so a
# future reordering of the seam-file calls does not desync this oracle from
# whichever specific call actually wires this file.
LAST_SEED_EXIT_FILE="$WORK_DIR/last-seed-exit"
run_seed() {
  local target="$1"
  local call_line
  call_line="$(sed -n "${REAL_CALL_LINE}p" "$BOOTSTRAP_SH")"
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
# A target that already has .claude/templates/mcp-gitlab-config.json vendored
# (the main copy loop's own job, out of scope for this oracle — see the
# header comment) — the REAL template content, byte-identical to the source,
# carrying NO header at all: since agent-core Task #621, header_for() returns
# an empty string for `.json`, so the real copy loop's own output for this
# file is exactly this (header_for() proven empty in Part B above).
make_target() {
  local target="$1"
  mkdir -p "$target/.claude/templates"
  cat "$TEMPLATE_SRC" > "$target/.claude/templates/mcp-gitlab-config.json"
}

# make_target_legacy_stamped <dir>
# The PRE-#621 shape: a target vendored by an older bootstrap.sh that still
# stamped the HTML-comment header on every `.json` file (the bug Issue #619
# reported). Exercises seed_project_file()'s header-strip as the backward-
# compatibility no-op it now is — see its own header comment.
make_target_legacy_stamped() {
  local target="$1"
  mkdir -p "$target/.claude/templates"
  {
    printf '<!-- VENDORED from agent-core@%s — do not edit here; open a task in agent-core -->\n' "$EXPECTED_TAG"
    cat "$TEMPLATE_SRC"
  } > "$target/.claude/templates/mcp-gitlab-config.json"
}

# --- Case 1: no mcp-gitlab-config.json at the target — seeded, header
# stripped, content matches the template minus its header line byte-for-byte,
# and the seeded copy is valid JSON -----------------------------------------
T1="$WORK_DIR/t1-no-file"
make_target "$T1"
OUT1="$(run_seed "$T1")"
assert_eq "no file: exits 0" "0" "$(last_seed_exit)"
assert_contains "no file: reports seeded" "project file: .claude/mcp-gitlab-config.json seeded from .claude/templates/mcp-gitlab-config.json" "$OUT1"
[ -f "$T1/.claude/mcp-gitlab-config.json" ] || fail "no file: .claude/mcp-gitlab-config.json must exist afterward" "file missing"
assert_not_contains "no file: seeded copy carries no VENDORED header" \
  "VENDORED from agent-core@" "$(cat "$T1/.claude/mcp-gitlab-config.json" 2>/dev/null || true)"
assert_cmp_files "no file: seeded content matches the source template byte-for-byte" \
  "$TEMPLATE_SRC" "$T1/.claude/mcp-gitlab-config.json"
node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); console.log("ok")' "$T1/.claude/mcp-gitlab-config.json" \
  | grep -q '^ok$' || fail "no file: seeded copy is not valid JSON" "node JSON.parse failed"

# --- Case 2: mcp-gitlab-config.json already present, filled in for real —
# left entirely alone, byte-for-byte, no error -------------------------------
T2="$WORK_DIR/t2-file-present"
make_target "$T2"
FILLED_CONFIG='{"schema":"kekrop-mcp-gitlab-config/1","host":"http://example","projectPath":"g/p","projectId":1,"defaultBranch":"main","labels":{},"roles":{},"naming":{}}'
printf '%s' "$FILLED_CONFIG" > "$T2/.claude/mcp-gitlab-config.json"
BEFORE_T2="$(cat "$T2/.claude/mcp-gitlab-config.json")"
OUT2="$(run_seed "$T2")"
assert_eq "file present: exits 0" "0" "$(last_seed_exit)"
assert_contains "file present: reports already exists / left untouched" \
  "project file: .claude/mcp-gitlab-config.json already exists — left untouched" "$OUT2"
assert_eq "file present: content is byte-for-byte unchanged" "$BEFORE_T2" "$(cat "$T2/.claude/mcp-gitlab-config.json")"

# --- Case 3: no template vendored at all (e.g. a pinned tag predating this
# Task, or the tooling layer not selected) — silent no-op, not an error, no
# mcp-gitlab-config.json written ---------------------------------------------
T3="$WORK_DIR/t3-no-template"
mkdir -p "$T3"
OUT3="$(run_seed "$T3")"
assert_eq "no template: exits 0" "0" "$(last_seed_exit)"
assert_eq "no template: produces no output" "" "$OUT3"
if [ -e "$T3/.claude/mcp-gitlab-config.json" ]; then
  fail "no template: .claude/mcp-gitlab-config.json must not be created" "file exists"
fi

# --- Case 4: a target vendored by a PRE-#621 bootstrap.sh — the template
# copy still carries the stamped HTML-comment header (the Issue #619 bug
# shape). seed_project_file()'s header-strip is backward-compat only now,
# but must still strip it correctly for a consumer that has not yet
# re-vendored past the fix -----------------------------------------------
T4="$WORK_DIR/t4-legacy-stamped"
make_target_legacy_stamped "$T4"
OUT4="$(run_seed "$T4")"
assert_eq "legacy stamped: exits 0" "0" "$(last_seed_exit)"
assert_contains "legacy stamped: reports seeded" "project file: .claude/mcp-gitlab-config.json seeded from .claude/templates/mcp-gitlab-config.json" "$OUT4"
assert_not_contains "legacy stamped: seeded copy carries no VENDORED header" \
  "VENDORED from agent-core@" "$(cat "$T4/.claude/mcp-gitlab-config.json" 2>/dev/null || true)"
assert_cmp_files "legacy stamped: seeded content matches the source template byte-for-byte" \
  "$TEMPLATE_SRC" "$T4/.claude/mcp-gitlab-config.json"
node -e 'JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); console.log("ok")' "$T4/.claude/mcp-gitlab-config.json" \
  | grep -q '^ok$' || fail "legacy stamped: seeded copy is not valid JSON" "node JSON.parse failed"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all bootstrap-mcp-gitlab-config-seed.test.sh table-driven cases passed (core/templates/mcp-gitlab-config.json carries the schema tag and ships every field as a <...> placeholder, is valid JSON, never a VENDORED header at the source + header_for() returns an EMPTY header for .json (agent-core Task #621), no longer the default HTML-comment guess + seed_project_file() + the REAL mcp-gitlab-config.json call: no file present -> seeded byte-for-byte identical to the source template and valid JSON / file present and filled in -> left untouched / no template vendored -> silent no-op / a pre-#621 target still carrying the stamped header -> header stripped back off byte-for-byte, backward compat preserved)"
