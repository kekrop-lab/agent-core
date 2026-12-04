#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/hooks-inventory.md): TOOL-HOOKS-5 (remote repoint, credential-shaped
# argument), TOOL-HOOKS-6 (force push, hook-skipping flags) and TOOL-HOOKS-38 (reserved words before the
# command word, fixed in the shared resolver).
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/git-bans-guard.cjs (Task #381) — the PreToolUse
# Bash hook that denies, UNCONDITIONALLY and for every session (not scoped
# to a dispatched execution role): `git remote set-url`; a credential-shaped argument
# (`://<user>:<secret>@`) anywhere on a `git` command line; `git push
# --force`/`-f`/`--force-with-lease`/a force-moving `+<refspec>`; and
# `--no-verify` (`git commit`'s own `-n` alias included, `git push`
# EXCLUDED since its own `-n` means `--dry-run`) on `git commit`/`git push`.
#
# Every case runs the REAL hook script under Node, feeding it a
# `{"tool_name":"Bash","tool_input":{"command":"..."}}` payload on stdin —
# built with `JSON.stringify()` itself (never hand-rolled escaping), the
# same convention `tests/commit-identity-guard.test.sh` already establishes for this hook
# family — and asserts the verdict by inspecting stdout: `allow()` writes
# nothing and exits 0; `deny()` writes a JSON body (with
# `"permissionDecision":"deny"`) and ALSO exits 0 — the exit code is never
# the signal here.
#
# No scratch git repository or fixture file is needed — unlike
# commit-identity-guard.cjs (needs a real
# .claude/project_params.md §7 table and, for its WIDENED leg, a real
# `git config --local`), this hook is a pure command-string parser: it
# never touches the filesystem or spawns `git` itself. `cwd`/`transcript_path`
# are therefore never part of this file's own payloads at all.
#
# Usage: sh tests/git-bans-guard.test.sh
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
HOOK="$REPO_ROOT/tooling/hooks/git-bans-guard.cjs"

[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# ---------------------------------------------------------------------------
# Case runner
# ---------------------------------------------------------------------------
payload_for() {
  # $1 = command
  node -e '
    process.stdout.write(JSON.stringify({
      tool_name: "Bash",
      tool_input: { command: process.argv[1] },
    }));
  ' "$1"
}

run_case() {
  # $1 = label, $2 = command, $3 = expected (allow|deny)
  label="$1"; cmd="$2"; expected="$3"
  output="$(payload_for "$cmd" | node "$HOOK" 2>&1)"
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
# Cases — denied, leg 1: `git remote set-url`.
# ---------------------------------------------------------------------------
run_case "remote-set-url/direct" \
  "git remote set-url origin http://gitlab.example.com/x.git" deny
run_case "remote-set-url/sh-c-wrapped" \
  'sh -c "git remote set-url origin http://gitlab.example.com/x.git"' deny
run_case "remote-set-url/env-wrapped" \
  "env git remote set-url origin http://gitlab.example.com/x.git" deny
run_case "remote-set-url/var-prefixed" \
  "GIT_TRACE=1 git remote set-url origin http://gitlab.example.com/x.git" deny

# ---------------------------------------------------------------------------
# Cases — denied, leg 2: a credential-shaped argument on a git command line.
# ---------------------------------------------------------------------------
run_case "credential/bare-url-on-push/direct" \
  "git push http://user:token@gitlab.example.com/x.git main" deny
run_case "credential/bare-url-on-push/sh-c-wrapped" \
  'sh -c "git push http://user:token@gitlab.example.com/x.git main"' deny
run_case "credential/bare-url-on-push/env-wrapped" \
  "env git push http://user:token@gitlab.example.com/x.git main" deny
run_case "credential/bare-url-on-push/var-prefixed" \
  "GIT_TRACE=1 git push http://user:token@gitlab.example.com/x.git main" deny
run_case "credential/pushurl-c-flag" \
  "git -c remote.origin.pushurl=http://user:token@gitlab.example.com/x.git push origin main" deny
run_case "credential/url-c-flag" \
  "git -c remote.origin.url=http://user:token@gitlab.example.com/x.git push origin main" deny
run_case "credential/on-clone" \
  "git clone http://user:token@gitlab.example.com/x.git" deny

# The deny message must NEVER reproduce the matched credential value itself
# (Reviewer Blocker finding, rework round 1) — only the argument position.
CRED_OUTPUT="$(payload_for "git push http://myuser:glpat-SUPERSECRETTOKENVALUE123@gitlab.example.com/x.git main" | node "$HOOK" 2>&1)"
case "$CRED_OUTPUT" in
  *'"permissionDecision":"deny"'*) : ;;
  *) fail "credential/message-omits-secret: expected deny, got: [$CRED_OUTPUT]" ;;
esac
case "$CRED_OUTPUT" in
  *'glpat-SUPERSECRETTOKENVALUE123'*)
    fail "credential/message-omits-secret: deny message reproduced the matched secret verbatim: [$CRED_OUTPUT]" ;;
  *) : ;;
esac

# ---------------------------------------------------------------------------
# Cases — denied, leg 1 widening: `git config remote.<name>.url`/`pushurl`
# (Reviewer Minor finding, folded in at rework round 1) — reaches the same
# shared `.git/config` state `git remote set-url` writes to, just a
# different subcommand spelling.
# ---------------------------------------------------------------------------
run_case "remote-url-config/set/direct" \
  "git config remote.origin.url http://gitlab.evil.example.com/x.git" deny
run_case "remote-url-config/set/replace-all" \
  "git config --replace-all remote.origin.url http://gitlab.evil.example.com/x.git" deny
run_case "remote-url-config/set/pushurl" \
  "git config remote.origin.pushurl http://gitlab.evil.example.com/x.git" deny
run_case "remote-url-config/read/no-value-allowed" \
  "git config remote.origin.url" allow
run_case "remote-url-config/read/--get-allowed" \
  "git config --get remote.origin.url" allow
run_case "allow/unrelated-config-key" \
  "git config core.autocrlf false" allow

# Case-insensitivity (rework round 2, Reviewer Critical finding): real git
# treats the config SECTION (`remote`) and VARIABLE (`url`/`pushurl`) as
# case-INSENSITIVE — only the subsection (the remote's own name) is
# case-sensitive — so capitalizing one letter of the key must NOT bypass
# this leg. Verified empirically against real git before this fix: `git
# config remote.origin.URL <value>` succeeds, and a lowercase `--get
# remote.origin.url` reads back that same value.
run_case "remote-url-config/set/case-upper-url" \
  "git config remote.origin.URL http://gitlab.evil.example.com/x.git" deny
run_case "remote-url-config/set/case-mixed-section" \
  "git config Remote.origin.url http://gitlab.evil.example.com/x.git" deny
run_case "remote-url-config/set/case-mixed-pushurl" \
  "git config remote.origin.PushUrl http://gitlab.evil.example.com/x.git" deny

# ---------------------------------------------------------------------------
# Cases — denied, leg 3: force-push shapes on `git push`.
# ---------------------------------------------------------------------------
run_case "force/-f/direct" \
  "git push -f origin main" deny
run_case "force/--force/direct" \
  "git push --force origin main" deny
run_case "force/--force-with-lease-bare" \
  "git push --force-with-lease origin main" deny
run_case "force/--force-with-lease=value" \
  "git push --force-with-lease=refs/heads/main:abc123 origin main" deny
run_case "force/+refspec" \
  "git push origin +HEAD:branch" deny
run_case "force/--force/sh-c-wrapped" \
  'sh -c "git push --force origin main"' deny
run_case "force/--force/env-wrapped" \
  "env git push --force origin main" deny
run_case "force/--force/var-prefixed" \
  "GIT_TRACE=1 git push --force origin main" deny

# ---------------------------------------------------------------------------
# Cases — denied, leg 4: --no-verify (commit's own -n alias included, push
# EXCLUDED — see header comment).
# ---------------------------------------------------------------------------
run_case "no-verify/commit/--no-verify" \
  'git commit --no-verify -m "x"' deny
run_case "no-verify/commit/-n" \
  'git commit -n -m "x"' deny
run_case "no-verify/commit/--no-verify/sh-c-wrapped" \
  'sh -c "git commit --no-verify -m x"' deny
run_case "no-verify/commit/--no-verify/env-wrapped" \
  'env git commit --no-verify -m x' deny
run_case "no-verify/commit/--no-verify/var-prefixed" \
  'GIT_TRACE=1 git commit --no-verify -m x' deny
run_case "no-verify/push/--no-verify" \
  "git push --no-verify origin main" deny

# ---------------------------------------------------------------------------
# Cases — denied, here-doc bypass (Reviewer Blocker finding, rework round
# 1): `sh <<'EOF' ... EOF` / `bash <<EOF ... EOF` feeds its script from
# stdin, never via `-c`, so it was a FULL, untested bypass of all four legs
# before `evaluateCommandString()` learned to recurse into
# `shellTokenize.collectHeredocs()` bodies too. Quoted- and
# unquoted-delimiter forms, across two different legs (3 and 4), regression-
# locked here.
# ---------------------------------------------------------------------------
run_case "heredoc/quoted-delim/force-push-leg3" \
  "$(printf "sh <<'EOF'\ngit push --force origin master\nEOF")" deny
run_case "heredoc/unquoted-delim/force-push-leg3" \
  "$(printf 'bash <<EOF\ngit push --force origin master\nEOF')" deny
run_case "heredoc/quoted-delim/no-verify-leg4" \
  "$(printf "sh <<'EOF'\ngit commit --no-verify -m x\nEOF")" deny
run_case "heredoc/unquoted-delim/no-verify-leg4" \
  "$(printf 'bash <<EOF\ngit commit --no-verify -m x\nEOF')" deny
# A fix that only adds denials is half-tested (`tests/hook-tokenizers.test.sh`'s
# own convention) — an ordinary here-doc whose body is plain prose, not a
# banned invocation, must stay allowed.
run_case "heredoc/quoted-delim/prose-body-allowed" \
  "$(printf "cat <<'EOF'\nThis is just some text, not a command.\nEOF")" allow

# ---------------------------------------------------------------------------
# Cases — allowed: everything this hook must NOT stand in the way of.
# ---------------------------------------------------------------------------
run_case "allow/ordinary-push" \
  "git push origin HEAD:branch" allow
run_case "allow/remote--v" \
  "git remote -v" allow
run_case "allow/remote-add" \
  "git remote add origin http://gitlab.example.com/x.git" allow
run_case "allow/push--dry-run-n" \
  "git push -n origin main" allow
run_case "allow/non-git-command-with-push-word" \
  "npm run push-something" allow
run_case "allow/non-git-command-with-push-word2" \
  "echo push --force" allow
run_case "allow/plain-commit" \
  'git commit -m "an ordinary commit"' allow
run_case "allow/plain-branch" \
  "git branch other-branch2" allow
# The project's own sanctioned push, a plain push to a role remote
# (`.claude/field-notes.md` §7, Task #1042) — MUST stay allowed, it never puts a
# credential shape on argv at all (the credential routing is repository
# configuration, the token is read from a file by the helper script).
run_case "allow/sanctioned-role-remote-push" \
  'git push coder HEAD:task/1-x' allow

# ---------------------------------------------------------------------------
# #386 — recursion-bound fail-CLOSED posture, shared via command-resolve.cjs's
# own MAX_RECURSION_DEPTH (now 12, raised from 6 — see that module's own
# header). Before #386, hitting the bound with content still left
# uninspected silently answered ALLOW; a banned command wrapped one
# `$(...)` layer deeper than the bound reached this guard unimpeded. These
# cases prove the fix: below the bound (unchanged), exactly AT the new
# bound (still found by ordinary detection), and one past it (denied by the
# recursion-bound leg instead, never silently allowed) — for both a truly
# banned command and a harmless one, since the bound denial does not depend
# on whether the uninspected content was actually dangerous.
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

run_case "recursion-bound/n=2-below-bound-force-push-still-denied" \
  "$(nest_subst 2 'git push --force')" deny
run_case "recursion-bound/n=2-below-bound-harmless-still-allowed" \
  "$(nest_subst 2 'echo hi')" allow
run_case "recursion-bound/n=12-at-bound-force-push-denied-by-detection" \
  "$(nest_subst 12 'git push --force')" deny
run_case "recursion-bound/n=12-at-bound-harmless-allowed-nothing-uninspected" \
  "$(nest_subst 12 'echo hi')" allow
run_case "recursion-bound/n=13-one-past-bound-force-push-denied-by-bound-leg" \
  "$(nest_subst 13 'git push --force')" deny
run_case "recursion-bound/n=13-one-past-bound-harmless-denied-by-bound-leg" \
  "$(nest_subst 13 'echo hi')" deny

# ---------------------------------------------------------------------------
# Cases — a ban after a shell reserved word (#1232, fixed in the shared resolver
# command-resolve.cjs, TOOL-HOOKS-38): the command word after then/do/else/elif/if/while/until/!/{/time is the
# command the guard must see (TOOL-HOOKS-6, TOOL-HOOKS-5).
# ---------------------------------------------------------------------------
run_case "TOOL-HOOKS-38 reserved/then-force-push" "if true; then git push --force origin x; fi" deny
run_case "TOOL-HOOKS-38 reserved/do-force-push" "while true; do git push -f origin x; done" deny
run_case "TOOL-HOOKS-38 reserved/brace-force-push" "{ git push --force-with-lease origin x; }" deny
run_case "TOOL-HOOKS-38 reserved/time-force-push" "time git push origin +HEAD:x" deny
run_case "TOOL-HOOKS-38 reserved/else-no-verify" "if false; then echo a; else git commit --no-verify -m x; fi" deny
run_case "TOOL-HOOKS-38 reserved/do-no-verify" "for i in 1 2; do git commit -n -m x; done" deny
run_case "TOOL-HOOKS-38 reserved/negation-set-url" "! git remote set-url origin http://gitlab.example.com/x.git" deny
run_case "TOOL-HOOKS-38 reserved/then-credential" "if true; then git push http://user:token@gitlab.example.com/x.git main; fi" deny
run_case "TOOL-HOOKS-38 reserved/allowed-plain-push" "if true; then git push origin main; fi" allow
run_case "TOOL-HOOKS-38 reserved/allowed-loop" "for i in 1 2; do echo \$i; done" allow
run_case "TOOL-HOOKS-38 reserved/allowed-dry-run" "while true; do git push -n origin main; done" allow

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: git-bans-guard.cjs denies git remote set-url, git config [--replace-all] remote.<name>.url/pushurl sets (reads and unrelated keys stay allowed), a credential-shaped argument on a git command line (bare URL, -c remote.<name>.url=/pushurl=) without ever reproducing the matched secret in its own deny message, a force-push (-f/--force/--force-with-lease/+refspec), and --no-verify (git commit's own -n alias included, git push's own -n/--dry-run excluded) on git commit/git push — direct, sh -c-wrapped, env-wrapped, VAR=-prefixed, and here-doc-fed (quoted and unquoted delimiter alike) — while allowing an ordinary push, git remote -v/add, git push -n (dry-run), a non-git command containing the word push, a prose here-doc body, and the project's own sanctioned read-only credential-helper push recipe; and, as of #386, fails CLOSED (never open) once its shared MAX_RECURSION_DEPTH bound is reached with content still left uninspected"
