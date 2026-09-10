#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for scripts/check-mcp-coverage-matrix-drift.cjs — see
# Task #591. Modeled directly on tests/check-ci-params-drift.test.sh and
# tests/check-script-api-facts-drift.test.sh: every case below drives the
# REAL script end-to-end via --matrix/--tools-dir/--repo-root, against
# synthetic fixtures built fresh per case under a scratch WORK_DIR — never
# this repository's own real docs/mcp-coverage-matrix.md or
# tooling/mcp-gitlab/tools/ (the check-mcp-coverage-matrix-drift CI job is
# the one that runs the real script against the real tree).
#
# WHAT A FIXTURE "TOOL" LOOKS LIKE. listRealTools() require()s every .cjs
# file directly under --tools-dir and reads its own module.exports.name —
# so each fixture tool file is a minimal, real, loadable module of that
# shape, never a stub the checker would reject before comparison even runs.
#
# WHAT A FIXTURE "SCRIPT" LOOKS LIKE. listRealApiReachingScripts() delegates
# to check-script-api-facts-drift.cjs's own listCandidateFiles()/
# detectApiReaching() against --repo-root — so a fixture script that must be
# picked up as GitLab-reaching carries a literal "api/v4" (or
# "PRIVATE-TOKEN") string in its own text, the same positive-evidence signal
# that sibling checker's own header documents; a fixture script with neither
# is real tree noise the sweep correctly ignores, used here to prove this
# checker does not over-collect.
#
# Usage: sh tests/check-mcp-coverage-matrix-drift.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/scripts/check-mcp-coverage-matrix-drift.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: guard script not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-mcp-coverage-matrix-drift-test.$$)"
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

# assert_contains <label> <haystack> <needle-grep-pattern (plain -F match)>
assert_contains() {
  AC_LABEL="$1"
  AC_HAYSTACK="$2"
  AC_NEEDLE="$3"
  if printf '%s\n' "$AC_HAYSTACK" | grep -qF "$AC_NEEDLE"; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$AC_LABEL]: expected output to contain [$AC_NEEDLE]
  got: [$AC_HAYSTACK]"
}

# write_tool <case-dir> <filename> <tool-name>
# Writes a minimal, real, loadable tool module — the same
# {name, description, inputSchema, handler} shape server.cjs's own
# loadTools() (and this checker's own listRealTools()) actually reads.
write_tool() {
  WT_DIR="$1"
  WT_FILE="$2"
  WT_NAME="$3"
  mkdir -p "$WT_DIR/tooling/mcp-gitlab/tools"
  cat > "$WT_DIR/tooling/mcp-gitlab/tools/$WT_FILE" <<EOF
'use strict';
module.exports = {
  name: '$WT_NAME',
  description: 'fixture tool for check-mcp-coverage-matrix-drift.test.sh',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  handler: function () { return { content: [], isError: false }; },
};
EOF
}

# write_api_script <case-dir> <dir: tooling|scripts> <filename>
# Writes a fixture script that DOES trip the API-reaching sweep (a literal
# "api/v4" string in its own text).
write_api_script() {
  WA_DIR="$1"
  WA_SUBDIR="$2"
  WA_FILE="$3"
  mkdir -p "$WA_DIR/$WA_SUBDIR"
  cat > "$WA_DIR/$WA_SUBDIR/$WA_FILE" <<'EOF'
#!/bin/sh
# fixture script — reaches https://example.invalid/api/v4/projects
echo "fixture"
EOF
}

# run_checker <case-dir>
# Runs the real script against <case-dir>/matrix.md, <case-dir>'s own
# tooling/mcp-gitlab/tools/ (--tools-dir), with --repo-root <case-dir>.
# Sets RUN_RC and RUN_OUT (combined stdout+stderr).
run_checker() {
  RC_DIR="$1"
  RUN_RC=0
  RUN_OUT="$(node "$SCRIPT" \
    --matrix "$RC_DIR/matrix.md" \
    --tools-dir "$RC_DIR/tooling/mcp-gitlab/tools" \
    --repo-root "$RC_DIR" 2>&1)" || RUN_RC=$?
}

# ---------------------------------------------------------------------------
# Case 1: clean_pass — one tool, one API-reaching script, both declared.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/clean_pass"
mkdir -p "$CASE_DIR"
write_tool "$CASE_DIR" "sample-tool.cjs" "sample_tool"
write_api_script "$CASE_DIR" "tooling" "sample-script.sh"
cat > "$CASE_DIR/matrix.md" <<'EOF'
# Fixture matrix

```mcp-coverage-facts
[
  {"kind": "tool", "name": "sample_tool"},
  {"kind": "script", "path": "tooling/sample-script.sh"}
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "clean_pass: exit code" "0" "$RUN_RC"
assert_contains "clean_pass: OK line" "$RUN_OUT" "OK: 2 mcp-coverage-facts entries match"

# ---------------------------------------------------------------------------
# Case 2: tool_no_entry — a real tool with no matrix entry at all.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/tool_no_entry"
mkdir -p "$CASE_DIR"
write_tool "$CASE_DIR" "sample-tool.cjs" "sample_tool"
write_tool "$CASE_DIR" "orphan-tool.cjs" "orphan_tool"
cat > "$CASE_DIR/matrix.md" <<'EOF'
```mcp-coverage-facts
[
  {"kind": "tool", "name": "sample_tool"}
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "tool_no_entry: exit code" "1" "$RUN_RC"
assert_contains "tool_no_entry: finding" "$RUN_OUT" "tool_no_entry	orphan_tool"

# ---------------------------------------------------------------------------
# Case 3: entry_no_tool — a matrix entry naming a tool that does not exist.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/entry_no_tool"
mkdir -p "$CASE_DIR"
write_tool "$CASE_DIR" "sample-tool.cjs" "sample_tool"
cat > "$CASE_DIR/matrix.md" <<'EOF'
```mcp-coverage-facts
[
  {"kind": "tool", "name": "sample_tool"},
  {"kind": "tool", "name": "ghost_tool"}
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "entry_no_tool: exit code" "1" "$RUN_RC"
assert_contains "entry_no_tool: finding" "$RUN_OUT" "entry_no_tool	ghost_tool"

# ---------------------------------------------------------------------------
# Case 4: script_no_entry — a real GitLab-reaching script with no entry.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/script_no_entry"
mkdir -p "$CASE_DIR"
write_tool "$CASE_DIR" "sample-tool.cjs" "sample_tool"
write_api_script "$CASE_DIR" "tooling" "sample-script.sh"
write_api_script "$CASE_DIR" "scripts" "orphan-script.sh"
cat > "$CASE_DIR/matrix.md" <<'EOF'
```mcp-coverage-facts
[
  {"kind": "tool", "name": "sample_tool"},
  {"kind": "script", "path": "tooling/sample-script.sh"}
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "script_no_entry: exit code" "1" "$RUN_RC"
assert_contains "script_no_entry: finding" "$RUN_OUT" "script_no_entry	scripts/orphan-script.sh"

# ---------------------------------------------------------------------------
# Case 5: entry_no_script — a matrix entry naming a script that is not (or
# no longer) GitLab-reaching.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/entry_no_script"
mkdir -p "$CASE_DIR"
write_tool "$CASE_DIR" "sample-tool.cjs" "sample_tool"
write_api_script "$CASE_DIR" "tooling" "sample-script.sh"
cat > "$CASE_DIR/matrix.md" <<'EOF'
```mcp-coverage-facts
[
  {"kind": "tool", "name": "sample_tool"},
  {"kind": "script", "path": "tooling/sample-script.sh"},
  {"kind": "script", "path": "tooling/ghost-script.sh"}
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "entry_no_script: exit code" "1" "$RUN_RC"
assert_contains "entry_no_script: finding" "$RUN_OUT" "entry_no_script	tooling/ghost-script.sh"

# ---------------------------------------------------------------------------
# Case 6: duplicate_entry — the same tool name declared twice.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/duplicate_tool_entry"
mkdir -p "$CASE_DIR"
write_tool "$CASE_DIR" "sample-tool.cjs" "sample_tool"
cat > "$CASE_DIR/matrix.md" <<'EOF'
```mcp-coverage-facts
[
  {"kind": "tool", "name": "sample_tool"},
  {"kind": "tool", "name": "sample_tool"}
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "duplicate_tool_entry: exit code" "1" "$RUN_RC"
assert_contains "duplicate_tool_entry: finding" "$RUN_OUT" "duplicate_entry	sample_tool"

# ---------------------------------------------------------------------------
# Case 7: malformed_entry — an unrecognized kind, and a stray key for a
# recognized one.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/malformed_entry"
mkdir -p "$CASE_DIR"
write_tool "$CASE_DIR" "sample-tool.cjs" "sample_tool"
write_api_script "$CASE_DIR" "tooling" "sample-script.sh"
cat > "$CASE_DIR/matrix.md" <<'EOF'
```mcp-coverage-facts
[
  {"kind": "tool", "name": "sample_tool"},
  {"kind": "script", "path": "tooling/sample-script.sh"},
  {"kind": "widget", "name": "nonsense"},
  {"kind": "tool", "name": "sample_tool", "path": "stray"}
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "malformed_entry: exit code" "1" "$RUN_RC"
assert_contains "malformed_entry: unrecognized kind" "$RUN_OUT" "malformed_entry	nonsense"
assert_contains "malformed_entry: stray key" "$RUN_OUT" "unrecognized key \"path\""

# ---------------------------------------------------------------------------
# Case 8: fatal — no mcp-coverage-facts block at all (exit 2).
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/fatal_block_missing"
mkdir -p "$CASE_DIR"
write_tool "$CASE_DIR" "sample-tool.cjs" "sample_tool"
cat > "$CASE_DIR/matrix.md" <<'EOF'
Just prose, no fenced block at all.
EOF
run_checker "$CASE_DIR"
assert_eq "fatal_block_missing: exit code" "2" "$RUN_RC"
assert_contains "fatal_block_missing: message" "$RUN_OUT" "no \`\`\`mcp-coverage-facts block found"

# ---------------------------------------------------------------------------
# Case 9: fatal — two mcp-coverage-facts blocks (exit 2).
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/fatal_block_duplicated"
mkdir -p "$CASE_DIR"
write_tool "$CASE_DIR" "sample-tool.cjs" "sample_tool"
cat > "$CASE_DIR/matrix.md" <<'EOF'
```mcp-coverage-facts
[]
```

```mcp-coverage-facts
[]
```
EOF
run_checker "$CASE_DIR"
assert_eq "fatal_block_duplicated: exit code" "2" "$RUN_RC"
assert_contains "fatal_block_duplicated: message" "$RUN_OUT" "blocks found — exactly one is required"

# ---------------------------------------------------------------------------
# Case 10: fatal — invalid JSON inside the block (exit 2).
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/fatal_invalid_json"
mkdir -p "$CASE_DIR"
write_tool "$CASE_DIR" "sample-tool.cjs" "sample_tool"
cat > "$CASE_DIR/matrix.md" <<'EOF'
```mcp-coverage-facts
[ this is not json ]
```
EOF
run_checker "$CASE_DIR"
assert_eq "fatal_invalid_json: exit code" "2" "$RUN_RC"
assert_contains "fatal_invalid_json: message" "$RUN_OUT" "not valid JSON"

# ---------------------------------------------------------------------------
# Case 11: fatal — the --tools-dir itself does not exist (exit 2).
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/fatal_tools_dir_missing"
mkdir -p "$CASE_DIR"
cat > "$CASE_DIR/matrix.md" <<'EOF'
```mcp-coverage-facts
[]
```
EOF
run_checker "$CASE_DIR"
assert_eq "fatal_tools_dir_missing: exit code" "2" "$RUN_RC"
assert_contains "fatal_tools_dir_missing: message" "$RUN_OUT" "tools directory not found"

# ---------------------------------------------------------------------------
# Case 12: a script with neither signal is correctly never a candidate — no
# finding names it either way (proves this checker does not over-collect).
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/non_api_script_ignored"
mkdir -p "$CASE_DIR/tooling"
write_tool "$CASE_DIR" "sample-tool.cjs" "sample_tool"
cat > "$CASE_DIR/tooling/plain.sh" <<'EOF'
#!/bin/sh
echo "no GitLab reach here at all"
EOF
cat > "$CASE_DIR/matrix.md" <<'EOF'
```mcp-coverage-facts
[
  {"kind": "tool", "name": "sample_tool"}
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "non_api_script_ignored: exit code" "0" "$RUN_RC"

# ---------------------------------------------------------------------------
if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "FAILURES:$FAILURES" >&2
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all check-mcp-coverage-matrix-drift.cjs table-driven cases passed (clean_pass + tool_no_entry + entry_no_tool + script_no_entry + entry_no_script + duplicate_entry + malformed_entry (unrecognized kind + stray key) + fatal block-missing/block-duplicated/invalid-json/tools-dir-missing + a non-API-reaching script correctly ignored)"
