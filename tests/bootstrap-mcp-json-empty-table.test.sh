#!/usr/bin/env bash
# ci-proven: real-bootstrap
# ---------------------------------------------------------------------------
# End-to-end oracle for Task #787: bootstrap.sh's step 6 (.mcp.json) must SKIP
# with an explanation, and let the run finish with exit 0, when the target's
# .claude/project_params.md section 1 table has NO rows at all (docs/mcp
# MCP-REG-8). Before the fix the coordinate extraction ran `grep | tail | sed`
# under `set -euo pipefail`; grep finding no row returned 1, the assignment
# aborted the whole script, and bootstrap.sh died with exit 1 and no message.
#
# Drives the REAL bootstrap.sh against a scratch consumer and a scratch clone
# of this repository (same technique as tests/vendoring-bootstrap.test.sh).
# Lives at the repo root, outside every vendored layer. CI job:
# the tests-core-coreutils CI job. Needs bash, git, node.
#
# Docs facts checked here (docs/mcp):
#   MCP-REG-8 — the step skips with an explanation when no coordinates are available
#
# Usage: bash tests/bootstrap-mcp-json-empty-table.test.sh
# Exit: 0 and a single OK line on a clean run; otherwise every failed case
# is listed and the exit is non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="${BOOTSTRAP_SH:-$REPO_ROOT/bootstrap.sh}"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-mcp-json-empty-table-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }

SRC="$WORK_DIR/src"
git clone -q --no-hardlinks "$REPO_ROOT" "$SRC" 2>/dev/null

# run_case <name> <project_params.md body> -> OUT, RC, TARGET
run_case() {
  local name="$1" body="$2"
  TARGET="$WORK_DIR/$name"
  mkdir -p "$TARGET/.claude"
  # Pre-seeded: step 5 never overwrites an existing project-owned file, so
  # step 6 reads exactly this content.
  printf '%s\n' "$body" > "$TARGET/.claude/project_params.md"
  RC=0
  OUT="$(bash "$BOOTSTRAP_SH" --target "$TARGET" --source "$SRC" --tag HEAD 2>&1)" || RC=$?
}

SKIP_MSG='.mcp.json: SKIPPED — no determinable GitLab host/project id'

# --- Case 1: section 1 table with a header and separator but no rows ---------
run_case empty-table '# Project params

## 1. Tracker coordinates

| Parameter | Value |
|---|---|
'
assert_eq "empty table: run exits 0" "0" "$RC"
assert_has "empty table: documented skip message printed" "$OUT" "$SKIP_MSG"
[ ! -e "$TARGET/.mcp.json" ] || fail "empty table: no .mcp.json written" "file exists"

# --- Case 2: only one of the two rows present -> still a skip ----------------
run_case one-row '# Project params

| Parameter | Value |
|---|---|
| GitLab host (base URL, no trailing `/api`) | `https://gitlab.example.com` |
'
assert_eq "one row: run exits 0" "0" "$RC"
assert_has "one row: documented skip message printed" "$OUT" "$SKIP_MSG"

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "FAILED: $FAIL_COUNT case(s)$FAILURES" >&2
  exit 1
fi
echo "OK: bootstrap-mcp-json-empty-table.test.sh — a project_params.md with an empty section 1 table or only one coordinate row makes bootstrap.sh skip the .mcp.json step with the documented explanation and exit 0 (MCP-REG-8)"
