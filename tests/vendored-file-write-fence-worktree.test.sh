#!/bin/sh
# ---------------------------------------------------------------------------
# Fact checked here (docs/tooling/hooks-inventory.md): TOOL-HOOKS-10 (a Write or Edit of a manifest-listed file).
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/vendored-file-write-fence.cjs when the role runs in a
# LINKED WORKTREE: its hook has CLAUDE_PROJECT_DIR = the MAIN checkout, while the
# role edits its own worktree's copy. The fence must deny that copy AND the main
# checkout's vendored file, and still allow a project-owned file. Sibling of
# tests/vendored-file-write-fence.test.sh (the non-worktree cases).
#
# Runs the hook SOURCE directly under node (a session's own hooks run from the
# main checkout and cannot prove a fix). Fixture: a real temp git repo plus
# `git worktree add`, under a scratch mktemp -d.
#
# Usage: sh tests/vendored-file-write-fence-worktree.test.sh
# Exit: 0 and a single OK line on a clean run; non-zero listing every failed case.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

# The hook prefers CLAUDE_PROJECT_DIR over the payload cwd; a session's own value
# would leak into the cases, so start clean (each case sets it explicitly).
unset CLAUDE_PROJECT_DIR

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HOOK="$REPO_ROOT/tooling/hooks/vendored-file-write-fence.cjs"

[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git is required" >&2; exit 1; }

WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# The payload cwd must arrive in NATIVE form on a Windows host (handed to Node's fs/path).
to_native_path() {
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$1"
  else
    printf '%s' "$1"
  fi
}

WT_MAIN="$WORK_DIR/wt-main"
WT_LINKED="$WORK_DIR/wt-linked"
mkdir -p "$WT_MAIN/.claude"
cat > "$WT_MAIN/.claude/instructions.yml" <<'EOF'
# instructions.yml — vendoring manifest (fixture)
245aeac1d9819900a99397c8df281ce013f90fddc0f5fe8569c932b67e54175e  .claude/workflow.md
EOF
echo "vendored placeholder" > "$WT_MAIN/.claude/workflow.md"
echo "project-owned placeholder" > "$WT_MAIN/.claude/project_params.md"
(
  cd "$WT_MAIN"
  git init -q
  git add -A
  GIT_AUTHOR_NAME=kekrop-coder GIT_AUTHOR_EMAIL=kekrop-coder@kekrop.local \
    GIT_COMMITTER_NAME=kekrop-coder GIT_COMMITTER_EMAIL=kekrop-coder@kekrop.local \
    git commit -q -m fixture
  git worktree add -q -b wt-branch "$WT_LINKED"
) >/dev/null 2>&1 || { echo "ERROR: could not build the git worktree fixture" >&2; exit 1; }
WT_MAIN_CWD="$(to_native_path "$WT_MAIN")"
WT_LINKED_CWD="$(to_native_path "$WT_LINKED")"
WT_SUB_CWD="$WT_LINKED_CWD/.claude"

payload_for() {
  # $1 = file_path, $2 = cwd
  node -e '
    process.stdout.write(JSON.stringify({
      tool_name: "Write",
      tool_input: { file_path: process.argv[1] },
      cwd: process.argv[2],
    }));
  ' "$1" "$2"
}

run_case() {
  # $1 = label, $2 = file_path, $3 = cwd, $4 = CLAUDE_PROJECT_DIR, $5 = expected (allow|deny)
  label="$1"; fp="$2"; cwd="$3"; pdir="$4"; expected="$5"
  output="$(payload_for "$fp" "$cwd" | CLAUDE_PROJECT_DIR="$pdir" node "$HOOK" 2>&1)"
  case "$expected" in
    deny)
      case "$output" in
        *'"permissionDecision":"deny"'*) : ;;
        *) fail "$label: expected deny, got: [$output]" ;;
      esac ;;
    allow)
      [ -z "$output" ] || fail "$label: expected allow (empty output), got: [$output]" ;;
    *) fail "$label: bad expected value '$expected' in test itself" ;;
  esac
}

run_case "worktree/own-vendored-file/deny" \
  "$WT_LINKED_CWD/.claude/workflow.md" "$WT_LINKED_CWD" "$WT_MAIN_CWD" deny
run_case "worktree/own-vendored-file-from-subdir-cwd/deny" \
  "$WT_LINKED_CWD/.claude/workflow.md" "$WT_SUB_CWD" "$WT_MAIN_CWD" deny
run_case "worktree/main-checkout-vendored-file/deny" \
  "$WT_MAIN_CWD/.claude/workflow.md" "$WT_LINKED_CWD" "$WT_MAIN_CWD" deny
run_case "worktree/own-project-owned-file/allow" \
  "$WT_LINKED_CWD/.claude/project_params.md" "$WT_LINKED_CWD" "$WT_MAIN_CWD" allow

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: vendored-file-write-fence.cjs, run from a linked worktree, denies a Write or Edit of the worktree's own and of the main checkout's manifest-listed file and allows a project-owned file"
