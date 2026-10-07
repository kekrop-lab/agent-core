#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the location conventions of the repository map (Task #806), so a rename cannot rot
# docs/map/ silently. Four conventions, each a function over a repository root, run first on the
# REAL working tree (must be clean) and then on scratch copies broken one way at a time (each
# must be reported):
#   * every registered MCP tool x_y is tooling/mcp-gitlab/tools/x-y.cjs and every .cjs directly
#     under tools/ registers such a tool; tools are discovered the way server.cjs loadTools does
#     (every *.cjs directly in tools/, require()d, module.name read), tools/lib/ registers none;
#   * every file in adoption/ except README.md is named vX.Y.Z.md;
#   * each execution role has core/agents/<role>.md and scripts/agent-heads/<role>.md, the
#     architect has neither (it ships as an output style);
#   * every stack/<name>/ layer has index.md and README.md.
#
# Deliberately at the repository ROOT, outside every vendored layer. Runs the WORKING-TREE copies.
# Needs: node (present in the agent-core-ci image); no git history, no network, no token.
# Usage: sh tests/repo-layout-conventions.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed and the exit is non-zero.
#
# Docs facts (docs/map) checked here:
#   MAP-LOC-4 - an MCP tool named x_y is the file tooling/mcp-gitlab/tools/x-y.cjs
#   MAP-LOC-7 - the adoption note of a release is adoption/vX.Y.Z.md
#   MAP-LOC-1 - a role's agent definition and loader head are found by role name
#   MAP-STK-1 - every stack layer is an index, a README and its topic files
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }
[ -d "$REPO_ROOT/tooling/mcp-gitlab/tools" ] || { echo "ERROR: tools directory not found under $REPO_ROOT" >&2; exit 1; }

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/repo-layout-test.XXXXXX")"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
CASES=0
S=""
OUT=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

# Prints "<file> <name>" per .cjs directly under the given dir, name as the module registers it.
cat > "$WORK_DIR/list-tools.cjs" <<'EOF'
const fs = require('fs');
const path = require('path');
const dir = path.resolve(process.argv[2]);
for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.cjs')).sort()) {
  const mod = require(path.join(dir, f));
  console.log(f + ' ' + (mod && typeof mod.name === 'string' ? mod.name : '<no-name>'));
}
EOF

# --- the four conventions: each prints one line per violation under the root given as $1 ---
check_tools() {
  node "$WORK_DIR/list-tools.cjs" "$1/tooling/mcp-gitlab/tools" | while read -r file name; do
    want="$(printf '%s' "$name" | tr '_' '-').cjs"
    [ "$file" = "$want" ] || echo "tool '$name' is registered by $file, expected $want"
  done
}
check_adoption() {
  for f in "$1"/adoption/*; do
    b="$(basename "$f")"
    [ "$b" = README.md ] && continue
    printf '%s\n' "$b" | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+\.md$' || echo "adoption/$b is not named vX.Y.Z.md"
  done
}
# Vacuity guard of check_adoption: an adoption/ holding only README.md would pass it.
check_adoption_notes_exist() {
  ls "$1"/adoption/ 2>/dev/null | grep -Eq '^v[0-9]+\.[0-9]+\.[0-9]+\.md$' || echo "no adoption notes found"
}
check_roles() {
  for r in coder devops qa reviewer runner tech-writer; do
    [ -f "$1/core/agents/$r.md" ] || echo "core/agents/$r.md is missing"
    [ -f "$1/scripts/agent-heads/$r.md" ] || echo "scripts/agent-heads/$r.md is missing"
  done
  [ ! -e "$1/core/agents/architect.md" ] || echo "core/agents/architect.md must not exist"
  [ ! -e "$1/scripts/agent-heads/architect.md" ] || echo "scripts/agent-heads/architect.md must not exist"
}
check_stacks() {
  for d in "$1"/stack/*/; do
    n="$(basename "$d")"
    [ -f "$d/index.md" ] || echo "stack/$n/index.md is missing"
    [ -f "$d/README.md" ] || echo "stack/$n/README.md is missing"
  done
}

# Real tree: every convention clean.
for c in tools adoption adoption_notes_exist roles stacks; do
  CASES=$((CASES + 1))
  OUT="$(check_$c "$REPO_ROOT" 2>&1)" || true
  [ -z "$OUT" ] || fail "real tree: $c" "$OUT"
done
# Guard against a vacuous pass: the checks must have had something to look at.
CASES=$((CASES + 1))
[ "$(node "$WORK_DIR/list-tools.cjs" "$REPO_ROOT/tooling/mcp-gitlab/tools" | wc -l)" -gt 10 ] || fail "real tree: tools" "fewer than 11 tools discovered"
CASES=$((CASES + 1))
[ "$(ls "$REPO_ROOT/stack" | wc -l)" -ge 3 ] || fail "real tree: stacks" "fewer than 3 layers found"

# Scratch copy of just the surfaces the conventions read; tooling/ whole because tool modules
# require siblings outside tools/.
scratch() {
  CASES=$((CASES + 1))
  S="$WORK_DIR/scratch$CASES"
  mkdir -p "$S/core" "$S/scripts" "$S/stack"
  cp -R "$REPO_ROOT/tooling" "$S/tooling"
  cp -R "$REPO_ROOT/adoption" "$S/adoption"
  cp -R "$REPO_ROOT/core/agents" "$S/core/agents"
  cp -R "$REPO_ROOT/scripts/agent-heads" "$S/scripts/agent-heads"
  for d in "$REPO_ROOT"/stack/*/; do
    n="$(basename "$d")"
    mkdir -p "$S/stack/$n"
    cp "$d/index.md" "$d/README.md" "$S/stack/$n/"
  done
}
# expect_red <label> <check> <needle>: the check must report a line containing <needle>.
expect_red() {
  CASES=$((CASES + 1))
  OUT="$(check_$2 "$S" 2>&1)" || true
  case "$OUT" in *"$3"*) ;; *) fail "$1" "expected a violation containing '$3', got: ${OUT:-<nothing>}" ;; esac
}

# MAP-LOC-4: a file renamed without its tool, and a tool renamed without its file.
scratch
mv "$S/tooling/mcp-gitlab/tools/health.cjs" "$S/tooling/mcp-gitlab/tools/health-check.cjs"
expect_red "MAP-LOC-4 file renamed" tools "health-check.cjs, expected health.cjs"
scratch
sed -i "s/name: 'job_log'/name: 'job_logs'/" "$S/tooling/mcp-gitlab/tools/job-log.cjs"
expect_red "MAP-LOC-4 tool renamed" tools "tool 'job_logs'"

# MAP-LOC-7
scratch
: > "$S/adoption/2.0.0.md"; : > "$S/adoption/v2.0.md"; : > "$S/adoption/notes.txt"
expect_red "MAP-LOC-7 missing v" adoption "adoption/2.0.0.md"
expect_red "MAP-LOC-7 two-part version" adoption "adoption/v2.0.md"
expect_red "MAP-LOC-7 stray file" adoption "adoption/notes.txt"

scratch
find "$S/adoption" -name 'v*.md' -exec rm {} +
expect_red "MAP-LOC-7 only README.md" adoption_notes_exist "no adoption notes found"

# MAP-LOC-1
scratch
rm "$S/core/agents/qa.md" "$S/scripts/agent-heads/runner.md"
: > "$S/core/agents/architect.md"; : > "$S/scripts/agent-heads/architect.md"
expect_red "MAP-LOC-1 missing agent" roles "core/agents/qa.md is missing"
expect_red "MAP-LOC-1 missing head" roles "scripts/agent-heads/runner.md is missing"
expect_red "MAP-LOC-1 architect agent" roles "core/agents/architect.md must not exist"
expect_red "MAP-LOC-1 architect head" roles "scripts/agent-heads/architect.md must not exist"

# MAP-STK-1
scratch
rm "$S/stack/java/index.md" "$S/stack/docs/README.md"
expect_red "MAP-STK-1 missing index" stacks "stack/java/index.md is missing"
expect_red "MAP-STK-1 missing README" stacks "stack/docs/README.md is missing"

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "$FAIL_COUNT of $CASES assertions failed:$FAILURES" >&2
  exit 1
fi
echo "OK: repo layout conventions - $CASES assertions: MCP tool name to file name both ways (MAP-LOC-4), adoption file names (MAP-LOC-7), role agent and head files with the architect having none (MAP-LOC-1), stack layer index and README (MAP-STK-1); real tree clean, each broken scratch tree reported"
