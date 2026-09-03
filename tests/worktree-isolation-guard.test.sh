#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/worktree-isolation-guard.cjs — WITHDRAWN at Task
# #465 (see the hook's own header for the full account). The hook used to
# deny a dispatched sub-session's own `git checkout`/`switch`/`stash`/`reset`,
# or a force-moving `branch -f`/`--force`, against the shared MAIN checkout —
# gated on `CLAUDE_CODE_CHILD_SESSION` since #456. That gate was measured at
# #465 to also fire for the Architect's own TOP-LEVEL interactive session (the
# variable identifies "launched by Claude Code", never "dispatched"), and no
# replacement signal was found anywhere this hook can read (environment or
# its own `PreToolUse` payload) that tells the two apart. The hook now
# UNCONDITIONALLY allows, permanently — this oracle exists to prove exactly
# that: every input this hook USED to deny now allows, most importantly the
# shape that used to regress the Architect's own main-checkout work
# (`CLAUDE_CODE_CHILD_SESSION=1`, cwd = the shared main checkout).
#
# Every case runs the REAL hook script under Node, feeding it a
# `{"tool_name":"Bash","tool_input":{"command":"..."},"cwd":"..."}` payload on
# stdin — built with `JSON.stringify()` itself (never hand-rolled escaping),
# same convention `tests/hook-tokenizers.test.sh` already established for
# this hook family. A withdrawn hook has exactly one correct verdict for
# every input: `allow()` writes nothing to stdout and exits 0 — there is no
# `deny` case left to assert.
#
# Windows note: `cwd` is still passed through `to_native_path()` below purely
# so a fixture path built by `mktemp -d` under Git Bash (MSYS-style) is valid
# JSON payload content on a Windows host, matching every sibling oracle in
# this family — the hook itself no longer reads `cwd` for any decision, but
# the payload shape it is fed should stay realistic regardless.
#
# Usage: sh tests/worktree-isolation-guard.test.sh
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
HOOK="$REPO_ROOT/tooling/hooks/worktree-isolation-guard.cjs"

[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git is required (this oracle builds a real scratch repo + linked worktree)" >&2; exit 1; }

WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# See header comment, "Windows note".
to_native_path() {
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$1"
  else
    printf '%s' "$1"
  fi
}

# ---------------------------------------------------------------------------
# Fixtures: a scratch git repository + a genuine linked worktree of it.
# ---------------------------------------------------------------------------
MAIN_REPO="$WORK_DIR/main-repo"
mkdir -p "$MAIN_REPO"
git init -q -b main "$MAIN_REPO"
git -C "$MAIN_REPO" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m init
git -C "$MAIN_REPO" branch other-branch >/dev/null

WORKTREE_DIR="$WORK_DIR/own-worktree"
git -C "$MAIN_REPO" worktree add -q "$WORKTREE_DIR" -b task-branch >/dev/null

NOT_A_REPO="$WORK_DIR/not-a-repo"
mkdir -p "$NOT_A_REPO"

MAIN_REPO_CWD="$(to_native_path "$MAIN_REPO")"
WORKTREE_DIR_CWD="$(to_native_path "$WORKTREE_DIR")"
NOT_A_REPO_CWD="$(to_native_path "$NOT_A_REPO")"

# ---------------------------------------------------------------------------
# Case runner — every case must allow; a withdrawn hook has no deny case.
# ---------------------------------------------------------------------------
payload_for() {
  # $1 = command, $2 = cwd
  node -e '
    process.stdout.write(JSON.stringify({
      tool_name: "Bash",
      tool_input: { command: process.argv[1] },
      cwd: process.argv[2],
    }));
  ' "$1" "$2"
}

run_allow_case() {
  # $1 = label, $2 = command, $3 = cwd, $4 = CLAUDE_CODE_CHILD_SESSION value
  #      (set EXPLICITLY on the node invocation, never inherited ambient
  #      state, since the harness running THIS test file may itself already
  #      be a dispatched sub-session with that variable set to `1`)
  label="$1"; cmd="$2"; cwd="$3"; child_session="$4"
  output="$(payload_for "$cmd" "$cwd" | CLAUDE_CODE_CHILD_SESSION="$child_session" node "$HOOK" 2>&1)"
  [ -z "$output" ] || fail "$label: expected allow (empty output) now that the hook is withdrawn, got: [$output]"
}

# ---------------------------------------------------------------------------
# The regression case (Task #465): the exact shape that used to wrongly deny
# the Architect's own interactive session in the main checkout.
# ---------------------------------------------------------------------------
run_allow_case "regression/checkout/main-checkout/child-session-set-like-architect" \
  "git checkout other-branch" "$MAIN_REPO_CWD" 1

# ---------------------------------------------------------------------------
# Every shape the hook used to deny before withdrawal — all now allow.
# ---------------------------------------------------------------------------
run_allow_case "switch/main-checkout/child-session-set" \
  "git switch other-branch" "$MAIN_REPO_CWD" 1
run_allow_case "stash/main-checkout/child-session-set" \
  "git stash" "$MAIN_REPO_CWD" 1
run_allow_case "reset/main-checkout/child-session-set" \
  "git reset --hard HEAD~1" "$MAIN_REPO_CWD" 1
run_allow_case "branch-force-short/main-checkout/child-session-set" \
  "git branch -f other-branch HEAD" "$MAIN_REPO_CWD" 1
run_allow_case "branch-force-long/main-checkout/child-session-set" \
  "git branch --force other-branch HEAD" "$MAIN_REPO_CWD" 1
run_allow_case "sh-c-wrapped-checkout/main-checkout/child-session-set" \
  'sh -c "git checkout other-branch"' "$MAIN_REPO_CWD" 1
run_allow_case "env-wrapped-checkout/main-checkout/child-session-set" \
  "env git checkout other-branch" "$MAIN_REPO_CWD" 1
run_allow_case "heredoc-unquoted-delim-body-checkout/main-checkout/child-session-set" \
  "$(printf 'sh <<EOF\ngit checkout other-branch\nEOF')" "$MAIN_REPO_CWD" 1
run_allow_case "heredoc-quoted-delim-body-checkout/main-checkout/child-session-set" \
  "$(printf "sh <<'EOF'\ngit checkout other-branch\nEOF")" "$MAIN_REPO_CWD" 1

# ---------------------------------------------------------------------------
# Everything already allowed before withdrawal — still allowed.
# ---------------------------------------------------------------------------
run_allow_case "branch-plain/main-checkout/child-session-set" \
  "git branch other-branch2" "$MAIN_REPO_CWD" 1
run_allow_case "status/main-checkout/child-session-set" \
  "git status" "$MAIN_REPO_CWD" 1
run_allow_case "checkout/main-checkout/child-session-unset" \
  "git checkout other-branch" "$MAIN_REPO_CWD" ""
run_allow_case "checkout/main-checkout/child-session-zero" \
  "git checkout other-branch" "$MAIN_REPO_CWD" 0
run_allow_case "checkout/own-worktree/child-session-set" \
  "git checkout other-branch" "$WORKTREE_DIR_CWD" 1
run_allow_case "checkout/not-a-repo/child-session-set" \
  "git checkout other-branch" "$NOT_A_REPO_CWD" 1
run_allow_case "non-git-command/main-checkout/child-session-set" \
  "npm install" "$MAIN_REPO_CWD" 1
run_allow_case "malformed-stdin/no-command-field" \
  "" "$MAIN_REPO_CWD" 1

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: worktree-isolation-guard.cjs is withdrawn as of #465 and unconditionally allows every case it used to deny (direct, sh -c-wrapped, env-wrapped, and here-doc-body-fed alike), including the exact shape that used to regress the Architect's own interactive session in the main checkout"
