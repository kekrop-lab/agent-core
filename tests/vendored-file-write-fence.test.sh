#!/bin/sh
# ---------------------------------------------------------------------------
# Fact checked here (docs/tooling/hooks-inventory.md): TOOL-HOOKS-10 (a Write or Edit of a manifest-listed file).
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/vendored-file-write-fence.cjs (Task #382) — the
# PreToolUse hook on the Write/Edit tools that denies a hand `Write`/`Edit`
# call whose `file_path` names a path a project's own `.claude/instructions.yml`
# (the vendoring manifest) actually lists, while leaving `.claude/instructions.yml`
# itself, every project-owned neighbour it does NOT list, and any path
# outside `.claude/` entirely freely editable — see that hook's own header
# comment for the full contract.
#
# Every case runs the REAL hook script under Node, feeding it a
# `{"tool_name":"Write"|"Edit","tool_input":{"file_path":"..."},"cwd":"..."}`
# payload on stdin — built with `JSON.stringify()` itself, the same
# convention `tests/commit-identity-guard.test.sh` and
# `tests/worktree-isolation-guard.test.sh` already establish for this hook
# family — and asserts the verdict by inspecting stdout: `allow()` writes
# nothing and exits 0; `deny()` writes a JSON body (with
# `"permissionDecision":"deny"`) and ALSO exits 0 — the exit code is never
# the signal here.
#
# Fixture: a throwaway PROJECT_DIR under a scratch `mktemp -d`, never this
# repository's own working tree, carrying its own `.claude/instructions.yml`
# with two listed vendored files (one under `.claude/agents/`, one directly
# under `.claude/`) — never this repository's own real manifest, so the
# cases stay independent of that file's own churn. A second scratch
# directory has NO `.claude/instructions.yml` at all (the absent case), and
# a third has a deliberately garbled one (the malformed case).
#
# Usage: sh tests/vendored-file-write-fence.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HOOK="$REPO_ROOT/tooling/hooks/vendored-file-write-fence.cjs"

[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# See tests/commit-identity-guard.test.sh's own header, "Windows note" (via
# tests/worktree-isolation-guard.test.sh) — the `cwd` field this hook reads
# must arrive in NATIVE form on a Windows host, never MSYS (`/c/dev/...`),
# since it is handed straight to Node's own `fs`/`path` modules.
to_native_path() {
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$1"
  else
    printf '%s' "$1"
  fi
}

# ---------------------------------------------------------------------------
# Fixture 1: a project directory carrying a throwaway .claude/instructions.yml
# listing two vendored files.
# ---------------------------------------------------------------------------
PROJECT_DIR="$WORK_DIR/project"
mkdir -p "$PROJECT_DIR/.claude/agents"
mkdir -p "$PROJECT_DIR/.claude/skills/coder"
cat > "$PROJECT_DIR/.claude/instructions.yml" <<'EOF'
# instructions.yml — vendoring manifest (fixture)
#
# '#'-prefixed lines are comments; every other line is
# '<sha256>  <path-relative-to-repo-root>'.
937ee4456e725ebd2307a42d0ad37a36a893227b52a67642a97810d521363ca3  .claude/agents/coder.md
245aeac1d9819900a99397c8df281ce013f90fddc0f5fe8569c932b67e54175e  .claude/workflow.md
EOF
# The listed files themselves need not exist on disk for the hook to deny —
# it only compares the PATH — but create them anyway for realism.
echo "vendored placeholder" > "$PROJECT_DIR/.claude/agents/coder.md"
echo "vendored placeholder" > "$PROJECT_DIR/.claude/workflow.md"
# A project-owned neighbour NOT listed in the manifest above.
echo "project-owned placeholder" > "$PROJECT_DIR/.claude/AGENTS.md"
echo "project-owned placeholder" > "$PROJECT_DIR/.claude/skills/coder/project_patterns.md"
# A path outside .claude/ entirely.
mkdir -p "$PROJECT_DIR/core"
echo "source placeholder" > "$PROJECT_DIR/core/workflow.md"

PROJECT_DIR_CWD="$(to_native_path "$PROJECT_DIR")"

# ---------------------------------------------------------------------------
# Fixture 2: no .claude/instructions.yml at all (the absent-manifest case).
# ---------------------------------------------------------------------------
NO_MANIFEST_DIR="$WORK_DIR/no-manifest"
mkdir -p "$NO_MANIFEST_DIR/.claude"
NO_MANIFEST_DIR_CWD="$(to_native_path "$NO_MANIFEST_DIR")"

# ---------------------------------------------------------------------------
# Fixture 3: a malformed .claude/instructions.yml — nothing in it parses as
# a '<hex><whitespace><path>' line.
# ---------------------------------------------------------------------------
MALFORMED_DIR="$WORK_DIR/malformed"
mkdir -p "$MALFORMED_DIR/.claude"
cat > "$MALFORMED_DIR/.claude/instructions.yml" <<'EOF'
this file carries nothing this hook can parse as a manifest entry
neither does this line
EOF
MALFORMED_DIR_CWD="$(to_native_path "$MALFORMED_DIR")"

# ---------------------------------------------------------------------------
# Case runner
# ---------------------------------------------------------------------------
payload_for() {
  # $1 = tool_name, $2 = file_path, $3 = cwd
  node -e '
    process.stdout.write(JSON.stringify({
      tool_name: process.argv[1],
      tool_input: { file_path: process.argv[2] },
      cwd: process.argv[3],
    }));
  ' "$1" "$2" "$3"
}

run_case() {
  # $1 = label, $2 = tool_name, $3 = file_path, $4 = cwd, $5 = expected (allow|deny)
  label="$1"; tool="$2"; fp="$3"; cwd="$4"; expected="$5"
  output="$(payload_for "$tool" "$fp" "$cwd" | node "$HOOK" 2>&1)"
  case "$expected" in
    deny)
      case "$output" in
        *'"permissionDecision":"deny"'*) : ;;
        *) fail "$label: expected deny, got: [$output]" ;;
      esac
      ;;
    allow)
      [ -z "$output" ] || fail "$label: expected allow (empty output), got: [$output]"
      ;;
    *)
      fail "$label: bad expected value '$expected' in test itself" ;;
  esac
}

# ---------------------------------------------------------------------------
# Cases — denied: a listed vendored path, on both Write and Edit.
# ---------------------------------------------------------------------------
run_case "write/listed-agents-file/deny" \
  "Write" "$PROJECT_DIR_CWD/.claude/agents/coder.md" "$PROJECT_DIR_CWD" deny

run_case "edit/listed-agents-file/deny" \
  "Edit" "$PROJECT_DIR_CWD/.claude/agents/coder.md" "$PROJECT_DIR_CWD" deny

run_case "write/listed-workflow-file/deny" \
  "Write" "$PROJECT_DIR_CWD/.claude/workflow.md" "$PROJECT_DIR_CWD" deny

run_case "edit/listed-workflow-file/deny" \
  "Edit" "$PROJECT_DIR_CWD/.claude/workflow.md" "$PROJECT_DIR_CWD" deny

# ---------------------------------------------------------------------------
# Cases — allowed.
# ---------------------------------------------------------------------------
run_case "project-owned-neighbour-AGENTS.md/allow" \
  "Write" "$PROJECT_DIR_CWD/.claude/AGENTS.md" "$PROJECT_DIR_CWD" allow

run_case "project-owned-neighbour-project-patterns.md/allow" \
  "Edit" "$PROJECT_DIR_CWD/.claude/skills/coder/project_patterns.md" "$PROJECT_DIR_CWD" allow

run_case "instructions.yml-itself/allow" \
  "Edit" "$PROJECT_DIR_CWD/.claude/instructions.yml" "$PROJECT_DIR_CWD" allow

run_case "path-outside-dot-claude/allow" \
  "Write" "$PROJECT_DIR_CWD/core/workflow.md" "$PROJECT_DIR_CWD" allow

run_case "manifest-absent/allow" \
  "Write" "$NO_MANIFEST_DIR_CWD/.claude/agents/coder.md" "$NO_MANIFEST_DIR_CWD" allow

run_case "manifest-malformed/allow" \
  "Write" "$MALFORMED_DIR_CWD/.claude/agents/coder.md" "$MALFORMED_DIR_CWD" allow

run_case "non-write-edit-tool/allow" \
  "Read" "$PROJECT_DIR_CWD/.claude/agents/coder.md" "$PROJECT_DIR_CWD" allow

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: vendored-file-write-fence.cjs denies a Write or Edit whose file_path names a .claude/instructions.yml-listed path, allows the identical call for a project-owned neighbour, .claude/instructions.yml itself, and a path outside .claude/, and fails open when the manifest is absent or malformed"
