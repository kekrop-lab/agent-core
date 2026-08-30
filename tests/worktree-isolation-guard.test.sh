#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/worktree-isolation-guard.cjs (Task #356) — the
# PreToolUse Bash hook that denies a dispatched EXECUTION role's own
# `git checkout`/`switch`/`stash`/`reset`, or a force-moving
# `branch -f`/`--force`, when the call's own working directory is the shared
# MAIN checkout rather than a worktree of its own. Never fires for the
# Architect's own interactive session, and never fires inside a genuine
# linked worktree, whatever role issued the command.
#
# Every case runs the REAL hook script under Node, feeding it a
# `{"tool_name":"Bash","tool_input":{"command":"..."},"cwd":"...",
# "transcript_path":"..."}` payload on stdin — built with `JSON.stringify()`
# itself (never hand-rolled escaping), same convention
# `tests/hook-tokenizers.test.sh` already established for this hook family
# — and asserts the verdict by inspecting stdout: `allow()` writes nothing
# and exits 0; `deny()` writes a JSON body (with `"permissionDecision":
# "deny"`) and ALSO exits 0 — the exit code is never the signal here.
#
# Fixtures built fresh under a throwaway `mktemp -d` WORK_DIR, never this
# repository's own working tree:
#   - a scratch git repository (MAIN_REPO) standing in for "the shared main
#     checkout", with one extra branch (`other-branch`) to move onto/away
#     from, plus a genuine LINKED worktree of it (WORKTREE_DIR, via
#     `git worktree add`) standing in for "a role's own worktree" — same
#     recipe `tests/mcp-gitlab-client.test.sh`'s own #272 main-worktree-
#     fallback cases already established for the identical
#     `--git-common-dir` resolution this hook's `isMainCheckout()` reuses;
#   - throwaway single-line JSONL transcripts, each carrying one assistant
#     text entry with a `[Claude Log | <Role>]` banner (or none at all),
#     standing in for the shared transcript this hook scans for "whichever
#     role is currently active" — see that hook's own header for why the
#     LAST banner in the file is read as the answer, and its own documented
#     best-effort limit: THIS oracle asserts that reading directly (an
#     interleaved-transcript case below), it does not attempt to reproduce
#     genuinely concurrent sub-session interleaving, which is a property of
#     the harness, not of this hook or this test.
#
# Windows note: the `cwd` field this hook actually reads (`commit-message-
# guard.cjs`'s own header calls this "the Bash tool's own working
# directory") arrives in NATIVE form on a Windows host, never MSYS
# (`/c/dev/...`) — the hook hands it straight to `execFileSync('git', ...,
# {cwd})`, a plain OS process outside MSYS, which does not understand MSYS
# notation. `mktemp -d` under Git Bash returns an MSYS-style path, so every
# path embedded in a JSON payload's `cwd` field below goes through
# `to_native_path()` (a `cygpath -w`-based translation, falling back to the
# path unchanged when `cygpath` is absent — true on this project's own
# POSIX/Alpine CI, where the raw path is already correct) before it is
# embedded; every path used directly by a shell-invoked `git`/`mkdir`
# command stays in its original MSYS/POSIX form, since those run through the
# POSIX shell, not through Node's own `child_process`.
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
# Fixtures: throwaway single-entry JSONL transcripts.
# ---------------------------------------------------------------------------
banner_transcript() {
  # $1 = role token, $2 = output file
  node -e '
    const fs = require("fs");
    const role = process.argv[1];
    const out = process.argv[2];
    const entry = {
      type: "assistant",
      message: { content: [{ type: "text", text: "[Claude Log | " + role + "] Starting work..." }] },
    };
    fs.writeFileSync(out, JSON.stringify(entry) + "\n");
  ' "$1" "$2"
}

CODER_TRANSCRIPT="$WORK_DIR/coder-transcript.jsonl"
banner_transcript Coder "$CODER_TRANSCRIPT"

ARCHITECT_TRANSCRIPT="$WORK_DIR/architect-transcript.jsonl"
banner_transcript Architect "$ARCHITECT_TRANSCRIPT"

EMPTY_TRANSCRIPT="$WORK_DIR/empty-transcript.jsonl"
: > "$EMPTY_TRANSCRIPT"

# Architect's own banner earlier, a Coder banner later — the LAST banner in
# the file is what this hook reads as "currently active", so this must
# behave exactly like CODER_TRANSCRIPT above, not like ARCHITECT_TRANSCRIPT.
INTERLEAVED_TRANSCRIPT="$WORK_DIR/interleaved-transcript.jsonl"
node -e '
  const fs = require("fs");
  const out = process.argv[1];
  const line = (role) =>
    JSON.stringify({
      type: "assistant",
      message: { content: [{ type: "text", text: "[Claude Log | " + role + "] Starting work..." }] },
    });
  fs.writeFileSync(out, line("Architect") + "\n" + line("Coder") + "\n");
' "$INTERLEAVED_TRANSCRIPT"

# ---------------------------------------------------------------------------
# Case runner
# ---------------------------------------------------------------------------
payload_for() {
  # $1 = command, $2 = cwd, $3 = transcript_path
  node -e '
    process.stdout.write(JSON.stringify({
      tool_name: "Bash",
      tool_input: { command: process.argv[1] },
      cwd: process.argv[2],
      transcript_path: process.argv[3],
    }));
  ' "$1" "$2" "$3"
}

run_case() {
  # $1 = label, $2 = command, $3 = cwd, $4 = transcript, $5 = expected (allow|deny)
  label="$1"; cmd="$2"; cwd="$3"; transcript="$4"; expected="$5"
  output="$(payload_for "$cmd" "$cwd" "$transcript" | node "$HOOK" 2>&1)"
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
# Cases — denied: a dispatched execution role's own branch-mutating git
# command against the shared MAIN checkout.
# ---------------------------------------------------------------------------
run_case "checkout/main-checkout/coder" \
  "git checkout other-branch" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny
run_case "switch/main-checkout/coder" \
  "git switch other-branch" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny
run_case "stash/main-checkout/coder" \
  "git stash" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny
run_case "reset/main-checkout/coder" \
  "git reset --hard HEAD~1" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny
run_case "branch-force-short/main-checkout/coder" \
  "git branch -f other-branch HEAD" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny
run_case "branch-force-long/main-checkout/coder" \
  "git branch --force other-branch HEAD" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny
run_case "sh-c-wrapped-checkout/main-checkout/coder" \
  'sh -c "git checkout other-branch"' "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny
run_case "env-wrapped-checkout/main-checkout/coder" \
  "env git checkout other-branch" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny
run_case "last-banner-wins/interleaved-transcript" \
  "git checkout other-branch" "$MAIN_REPO_CWD" "$INTERLEAVED_TRANSCRIPT" deny
QA_TRANSCRIPT="$WORK_DIR/qa-transcript.jsonl"
banner_transcript QA "$QA_TRANSCRIPT"
run_case "qa-role/main-checkout" \
  "git reset --hard origin/main" "$MAIN_REPO_CWD" "$QA_TRANSCRIPT" deny

# ---------------------------------------------------------------------------
# Cases — allowed: everything this hook must NOT stand in the way of.
# ---------------------------------------------------------------------------
run_case "branch-plain/main-checkout/coder" \
  "git branch other-branch2" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" allow
run_case "status/main-checkout/coder" \
  "git status" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" allow
run_case "checkout/main-checkout/architect" \
  "git checkout other-branch" "$MAIN_REPO_CWD" "$ARCHITECT_TRANSCRIPT" allow
run_case "checkout/main-checkout/no-banner" \
  "git checkout other-branch" "$MAIN_REPO_CWD" "$EMPTY_TRANSCRIPT" allow
run_case "checkout/own-worktree/coder" \
  "git checkout other-branch" "$WORKTREE_DIR_CWD" "$CODER_TRANSCRIPT" allow
run_case "reset/own-worktree/coder" \
  "git reset --hard HEAD" "$WORKTREE_DIR_CWD" "$CODER_TRANSCRIPT" allow
run_case "checkout/not-a-repo/coder" \
  "git checkout other-branch" "$NOT_A_REPO_CWD" "$CODER_TRANSCRIPT" allow
run_case "non-git-command/main-checkout/coder" \
  "npm install" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" allow

# ---------------------------------------------------------------------------
# #397 — here-doc BODY recursion, closing this hook's own former "known,
# accepted gap": `sh <<EOF ... EOF`/`bash <<'EOF' ... EOF` feeds its script
# from stdin, never via `-c`, so the `-c`/`eval` recursion this hook already
# has never reached it — a FULL, untested bypass of the mutating-git-verb
# check. Same class #388 closed in gitlab-fence.cjs and #381 closed in
# git-bans-guard.cjs first, applied here via the SAME shared
# collectHeredocs() accessor. Every DENY case below was checked LIVE against
# this Task's own branch base (this branch's git merge-base with master)
# and confirmed `allow` there, the same mutation-proof convention this
# file's own recursion-bound block below already establishes for the
# substitution shape.
# ---------------------------------------------------------------------------
run_case "heredoc-unquoted-delim-body-checkout/main-checkout/coder" \
  "$(printf 'sh <<EOF\ngit checkout other-branch\nEOF')" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny
run_case "heredoc-quoted-delim-body-checkout/main-checkout/coder" \
  "$(printf "sh <<'EOF'\ngit checkout other-branch\nEOF")" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny

# --- still allowed: a fix that only adds denials is half-tested ------------
run_case "heredoc-unquoted-delim-body-checkout/own-worktree/coder" \
  "$(printf 'sh <<EOF\ngit checkout other-branch\nEOF')" "$WORKTREE_DIR_CWD" "$CODER_TRANSCRIPT" allow
run_case "heredoc-quoted-delim-body-prose/main-checkout/coder" \
  "$(printf "sh <<'EOF'\nThis is just some text, not a command.\nEOF")" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" allow

# ---------------------------------------------------------------------------
# #386 — recursion-bound fail-CLOSED posture, shared via command-resolve.cjs's
# own MAX_RECURSION_DEPTH (now 12, raised from 6 — see that module's own
# header). Before #386, hitting the bound with content still left
# uninspected silently answered ALLOW; a mutating `git checkout` wrapped one
# `$(...)` layer deeper than the bound reached this guard unimpeded, against
# the shared main checkout, a dispatched execution role's own session. These
# cases prove the fix: below the bound (unchanged), exactly AT the new bound
# (still found by ordinary detection), and one past it (denied by the
# recursion-bound leg instead) — for both a denial-worthy command and a
# harmless one, since the bound denial does not depend on whether the
# uninspected content was actually dangerous. Run only against the shared
# main checkout, with a Coder banner active — the exact combination this
# hook's own detection fires for.
#
# nest_subst <n> <inner-command> — wraps <inner-command> in <n> nested
# `echo "$(...)"` command-substitution layers.
nest_subst() {
  n_levels="$1"
  result="$2"
  i=0
  while [ "$i" -lt "$n_levels" ]; do
    result="echo \"\$($result)\""
    i=$((i + 1))
  done
  printf '%s' "$result"
}

run_case "recursion-bound/n=2-below-bound-checkout-still-denied" \
  "$(nest_subst 2 'git checkout other-branch')" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny
run_case "recursion-bound/n=2-below-bound-harmless-still-allowed" \
  "$(nest_subst 2 'echo hi')" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" allow
run_case "recursion-bound/n=12-at-bound-checkout-denied-by-detection" \
  "$(nest_subst 12 'git checkout other-branch')" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny
run_case "recursion-bound/n=12-at-bound-harmless-allowed-nothing-uninspected" \
  "$(nest_subst 12 'echo hi')" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" allow
run_case "recursion-bound/n=13-one-past-bound-checkout-denied-by-bound-leg" \
  "$(nest_subst 13 'git checkout other-branch')" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny
run_case "recursion-bound/n=13-one-past-bound-harmless-denied-by-bound-leg" \
  "$(nest_subst 13 'echo hi')" "$MAIN_REPO_CWD" "$CODER_TRANSCRIPT" deny

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: worktree-isolation-guard.cjs denies a dispatched execution role's own checkout/switch/stash/reset/branch-force against the shared main checkout (direct, sh -c-wrapped, env-wrapped, and here-doc-body-fed alike, as of #397), reads the LAST transcript banner as the active role, allows the identical commands inside a role's own worktree, never fires for the Architect's own session or an unrecognized cwd, and, as of #386, fails CLOSED (never open) once its shared MAX_RECURSION_DEPTH bound is reached with content still left uninspected"
