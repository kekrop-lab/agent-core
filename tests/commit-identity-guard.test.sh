#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/hooks-inventory.md): TOOL-HOOKS-2 (identity pair per verb, exempt
# forms, fail closed) and TOOL-HOOKS-3 (git alias expansion, repository-local user identity);
# TOOL-CRED-9, TOOL-CRED-24, TOOL-CRED-25, TOOL-CRED-26 and TOOL-CRED-28 (the heredoc exemption: three shapes, strict opener line, exact bounds, context rules);
# PROC-PARAMS-12 (an unreadable or missing identities table, including a cwd outside any repository, fails open).
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/commit-identity-guard.cjs (Task #376, widened by a
# follow-up Task) — the PreToolUse Bash hook that denies a `git commit`
# invocation whose statically-known `GIT_AUTHOR_NAME`/`GIT_AUTHOR_EMAIL`/
# `GIT_COMMITTER_NAME`/`GIT_COMMITTER_EMAIL` are missing, or set to a
# username/email pair not actually recorded together in a fixture
# `.claude/project_params.md` §7 table — read live from that file, never a
# second hand-copied table — OR whose checkout carries a repository-local
# `git config user.name`/`user.email` (the WIDENED leg: see that hook's own
# header comment, "WIDENING", for the four recorded decisions this leg's own
# cases below regression-lock).
#
# Every case runs the REAL hook script under Node, feeding it a
# `{"tool_name":"Bash","tool_input":{"command":"..."},"cwd":"..."}` payload
# on stdin — built with `JSON.stringify()` itself (never hand-rolled
# escaping), the same convention `tests/hook-tokenizers.test.sh`
# already establishes for this hook
# family — and asserts the verdict by inspecting stdout: `allow()` writes
# nothing and exits 0; `deny()` writes a JSON body (with
# `"permissionDecision":"deny"`) and ALSO exits 0 — the exit code is never
# the signal here.
#
# Fixture: a throwaway `.claude/project_params.md` under a scratch
# `mktemp -d` PROJECT_DIR, never this repository's own working tree — carries
# a §7 pipe-table (Coder + Reviewer + Tech-Writer rows) plus an inline
# `` `name` / `email` `` bullet (the Architect row's own real shape), AND
# decoy `` `name` / `email` `` text outside the §7 section (in §6 and §8) to
# prove the section-boundary slicing actually excludes it. The WIDENED leg's
# own cases additionally need a REAL scratch git repository (`git config
# --local` errors outside one) — unlike the rest of this file's fixtures,
# these are actual `git init`-ed directories, one clean and several carrying
# a deliberately left-over `user.name`/`user.email` at the `--local` scope.
#
# Usage: sh tests/commit-identity-guard.test.sh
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
HOOK="$REPO_ROOT/tooling/hooks/commit-identity-guard.cjs"

[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git is required (the WIDENED-leg fixtures are real scratch repos)" >&2; exit 1; }

WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# Windows note — the `cwd` field this hook reads must arrive in NATIVE form on a Windows
# host, never MSYS (`/c/dev/...`), since it is handed straight to Node's own
# `fs`/`path` modules.
to_native_path() {
  if command -v cygpath >/dev/null 2>&1; then
    cygpath -w "$1"
  else
    printf '%s' "$1"
  fi
}

# ---------------------------------------------------------------------------
# Fixture: a project directory carrying a throwaway .claude/project_params.md
# with a §7 agent-identity table.
# ---------------------------------------------------------------------------
PROJECT_DIR="$WORK_DIR/project"
mkdir -p "$PROJECT_DIR/.claude"
cat > "$PROJECT_DIR/.claude/project_params.md" <<'EOF'
# Project Parameters — fixture

## 6. Decoy section

This section must NEVER be read by the hook's §7 parser, even though it
carries text shaped exactly like a real identity row: `decoy-user` /
`decoy-user@example.invalid`.

## 7. Agent identities (`workflow.md` §9)

**Mode:** per-role fixture.

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `test-coder` | `test-coder@example.local` | `.claude/secrets/gitlab/coder.pat` |
| Reviewer | `test-reviewer` | `test-reviewer@example.local` | `.claude/secrets/gitlab/reviewer.pat` |
| Tech-Writer | `test-techwriter` | `test-techwriter@example.local` | `.claude/secrets/gitlab/tech-writer.pat` |

* **Architect:** `test-architect` / `test-architect@example.local`, PAT
  `.claude/secrets/gitlab/architect.pat`.

## 8. Decoy section after

This section must NEVER be read by the hook's §7 parser either: `decoy-user2`
/ `decoy-user2@example.invalid`.
EOF

PROJECT_DIR_CWD="$(to_native_path "$PROJECT_DIR")"

EMPTY_DIR="$WORK_DIR/no-params"
mkdir -p "$EMPTY_DIR/.claude"
EMPTY_DIR_CWD="$(to_native_path "$EMPTY_DIR")"

# ---------------------------------------------------------------------------
# Fixtures for the WIDENED leg — real scratch git repositories, since
# `git config --local` errors outside one (the hook's own `getLocalConfigValue`
# treats that error as "no violation", exercised separately below by
# PROJECT_DIR/EMPTY_DIR above, neither of which is a git repo).
# ---------------------------------------------------------------------------
GIT_PROJECT_CLEAN="$WORK_DIR/git-project-clean"
mkdir -p "$GIT_PROJECT_CLEAN/.claude"
cp "$PROJECT_DIR/.claude/project_params.md" "$GIT_PROJECT_CLEAN/.claude/project_params.md"
git init -q "$GIT_PROJECT_CLEAN"
GIT_PROJECT_CLEAN_CWD="$(to_native_path "$GIT_PROJECT_CLEAN")"

# Both `user.name` and `user.email` left over at the `--local` scope.
GIT_PROJECT_DIRTY="$WORK_DIR/git-project-dirty"
mkdir -p "$GIT_PROJECT_DIRTY/.claude"
cp "$PROJECT_DIR/.claude/project_params.md" "$GIT_PROJECT_DIRTY/.claude/project_params.md"
git init -q "$GIT_PROJECT_DIRTY"
git -C "$GIT_PROJECT_DIRTY" config --local user.name "leftover-role"
git -C "$GIT_PROJECT_DIRTY" config --local user.email "leftover-role@example.invalid"
GIT_PROJECT_DIRTY_CWD="$(to_native_path "$GIT_PROJECT_DIRTY")"

# Only `user.name` left over — proves each key is reported independently.
GIT_PROJECT_DIRTY_NAME_ONLY="$WORK_DIR/git-project-dirty-name-only"
mkdir -p "$GIT_PROJECT_DIRTY_NAME_ONLY/.claude"
cp "$PROJECT_DIR/.claude/project_params.md" "$GIT_PROJECT_DIRTY_NAME_ONLY/.claude/project_params.md"
git init -q "$GIT_PROJECT_DIRTY_NAME_ONLY"
git -C "$GIT_PROJECT_DIRTY_NAME_ONLY" config --local user.name "leftover-role"
GIT_PROJECT_DIRTY_NAME_ONLY_CWD="$(to_native_path "$GIT_PROJECT_DIRTY_NAME_ONLY")"

# A leftover local identity with NO .claude/project_params.md at all — proves
# the WIDENED leg fires independently of the existing leg's own data-source
# fail-open (see the hook's own header comment, "WIDENING" / FAIL-OPEN
# POSTURE).
GIT_PROJECT_DIRTY_NO_PARAMS="$WORK_DIR/git-project-dirty-no-params"
mkdir -p "$GIT_PROJECT_DIRTY_NO_PARAMS/.claude"
git init -q "$GIT_PROJECT_DIRTY_NO_PARAMS"
git -C "$GIT_PROJECT_DIRTY_NO_PARAMS" config --local user.name "leftover-role"
git -C "$GIT_PROJECT_DIRTY_NO_PARAMS" config --local user.email "leftover-role@example.invalid"
GIT_PROJECT_DIRTY_NO_PARAMS_CWD="$(to_native_path "$GIT_PROJECT_DIRTY_NO_PARAMS")"

# ---------------------------------------------------------------------------
# Case runner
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

run_case() {
  # $1 = label, $2 = command, $3 = cwd, $4 = expected (allow|deny)
  label="$1"; cmd="$2"; cwd="$3"; expected="$4"
  output="$(payload_for "$cmd" "$cwd" | node "$HOOK" 2>&1)"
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
# Cases — allowed: a real recorded identity, every var present and correctly
# paired.
# ---------------------------------------------------------------------------
run_case "direct-prefix/coder/valid" \
  'GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@example.local" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@example.local" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" allow

run_case "export-then-commit/reviewer/valid" \
  'export GIT_AUTHOR_NAME="test-reviewer" GIT_AUTHOR_EMAIL="test-reviewer@example.local" GIT_COMMITTER_NAME="test-reviewer" GIT_COMMITTER_EMAIL="test-reviewer@example.local" && git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" allow

run_case "architect-inline-row/valid" \
  'GIT_AUTHOR_NAME="test-architect" GIT_AUTHOR_EMAIL="test-architect@example.local" GIT_COMMITTER_NAME="test-architect" GIT_COMMITTER_EMAIL="test-architect@example.local" git commit -m "chore"' \
  "$PROJECT_DIR_CWD" allow

# Tech-Writer row is the one row whose GitLab username and PAT file name
# diverge by design (`kekrop-techwriter` vs `tech-writer.pat` in the real
# `.claude/project_params.md` §7 — mirrored here as `test-techwriter` /
# `.claude/secrets/gitlab/tech-writer.pat`) — the exact row whose
# misattribution (commit af6ef89, Task #376) motivated this oracle. Confirm
# the parser still allows the CORRECT pairing for this row, not merely
# denies the wrong one (the "wrong-domain/techwriter-bug-reproduction" deny
# case below).
run_case "direct-prefix/techwriter/valid" \
  'GIT_AUTHOR_NAME="test-techwriter" GIT_AUTHOR_EMAIL="test-techwriter@example.local" GIT_COMMITTER_NAME="test-techwriter" GIT_COMMITTER_EMAIL="test-techwriter@example.local" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" allow

run_case "amend/valid" \
  'GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@example.local" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@example.local" git commit --amend -F msg.txt' \
  "$PROJECT_DIR_CWD" allow

run_case "sh-c-wrapped/valid" \
  'sh -c "GIT_AUTHOR_NAME=\"test-coder\" GIT_AUTHOR_EMAIL=\"test-coder@example.local\" GIT_COMMITTER_NAME=\"test-coder\" GIT_COMMITTER_EMAIL=\"test-coder@example.local\" git commit -F msg.txt"' \
  "$PROJECT_DIR_CWD" allow

run_case "non-commit-git-command" \
  "git status" "$PROJECT_DIR_CWD" allow

run_case "non-git-command" \
  "npm install" "$PROJECT_DIR_CWD" allow

run_case "missing-project-params-fails-open" \
  'git commit -m "chore"' "$EMPTY_DIR_CWD" allow

# ---------------------------------------------------------------------------
# Cases — denied: missing, wrong-domain, or cross-role identity.
# ---------------------------------------------------------------------------
run_case "no-identity-vars-at-all" \
  'git commit -m "chore"' "$PROJECT_DIR_CWD" deny

run_case "wrong-domain/techwriter-bug-reproduction" \
  'GIT_AUTHOR_NAME="test-techwriter" GIT_AUTHOR_EMAIL="test-techwriter@wrong-domain" GIT_COMMITTER_NAME="test-techwriter" GIT_COMMITTER_EMAIL="test-techwriter@wrong-domain" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" deny

run_case "cross-role-mismatch/username-from-one-email-from-another" \
  'GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-reviewer@example.local" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@example.local" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" deny

run_case "committer-only-wrong" \
  'GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@example.local" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@wrong-domain" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" deny

# Cross-paired variant of the "cross-role-mismatch" case above, for the
# Tech-Writer row specifically: its own valid username combined with a
# different row's valid email must still be denied, not merely a
# wrong-domain email (Task #376 rework — regression-locks the pairing rule
# for the exact row the af6ef89 misattribution involved).
run_case "cross-role-mismatch/techwriter-name-with-coder-email" \
  'GIT_AUTHOR_NAME="test-techwriter" GIT_AUTHOR_EMAIL="test-coder@example.local" GIT_COMMITTER_NAME="test-techwriter" GIT_COMMITTER_EMAIL="test-coder@example.local" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" deny

run_case "partial-vars/author-only" \
  'GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@example.local" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" deny

run_case "decoy-section-identity-not-honored" \
  'GIT_AUTHOR_NAME="decoy-user" GIT_AUTHOR_EMAIL="decoy-user@example.invalid" GIT_COMMITTER_NAME="decoy-user" GIT_COMMITTER_EMAIL="decoy-user@example.invalid" git commit -F msg.txt' \
  "$PROJECT_DIR_CWD" deny

# ---------------------------------------------------------------------------
# #397 — here-doc BODY recursion, closing this hook's own former "known,
# accepted gap": `sh <<EOF ... EOF`/`bash <<'EOF' ... EOF` feeds its script
# from stdin, never via `-c`, so the `-c`/`eval` recursion this hook already
# has (modeled on commit-message-guard.cjs's own) never reached it — a git
# commit with no verifiable identity, hidden inside such a body, reached a
# real commit unimpeded before this Task. Same class #388 closed in
# gitlab-fence.cjs and #381 closed in git-bans-guard.cjs first, applied here
# via the SAME shared collectHeredocs() accessor. Every DENY case below was
# checked LIVE against this Task's own branch base (this branch's git
# merge-base with master) and confirmed `allow` there, the same
# mutation-proof convention this file's own recursion-bound block below
# already establishes for the substitution shape.
# ---------------------------------------------------------------------------
run_case "heredoc-unquoted-delim-body-no-identity-denied" \
  "$(printf 'sh <<EOF\ngit commit -m "chore"\nEOF')" "$PROJECT_DIR_CWD" deny
run_case "heredoc-quoted-delim-body-no-identity-denied" \
  "$(printf "sh <<'EOF'\ngit commit -m \"chore\"\nEOF")" "$PROJECT_DIR_CWD" deny

# --- #1233 (TOOL-HOOKS-2, TOOL-CRED-9, TOOL-CRED-24..28): the shared shape matrix (tests/lib/heredoc-shapes.sh). A body
# --- whose opener line has an exempt shape is not judged; every other body is, and the deny says why.
. "$SCRIPT_DIR/lib/heredoc-shapes.sh"
COMMIT_BODY='git commit -m "x"'
HD_ID='GIT_AUTHOR_NAME=test-coder GIT_AUTHOR_EMAIL=test-coder@example.local GIT_COMMITTER_NAME=test-coder GIT_COMMITTER_EMAIL=test-coder@example.local '
COMMIT_HERE_NOTE='matches no exempt heredoc shape'
run_deny_note() {
  # $1 = label, $2 = command: denied, and the message carries the heredoc note
  out="$(payload_for "$2" "$PROJECT_DIR_CWD" | node "$HOOK" 2>&1)"
  case "$out" in
    *'"permissionDecision":"deny"'*) : ;;
    *) fail "$1: expected deny, got: [$out]"; return 0 ;;
  esac
  case "$out" in
    *"$COMMIT_HERE_NOTE"*) : ;;
    *) fail "$1: deny message lacks the heredoc note: [$out]" ;;
  esac
}
hd_allow() { run_case "heredoc/$1" "$2" "$PROJECT_DIR_CWD" allow; }
hd_judged() { run_deny_note "heredoc/$1" "$2"; }
hd_deny() { run_case "heredoc/$1" "$2" "$PROJECT_DIR_CWD" deny; }
hd_matrix "$COMMIT_BODY"
# The command itself is still judged: a real commit with an unrecorded identity next to an exempt heredoc is denied,
# in S2 and S3 too (only the body is skipped), and a real commit with a recorded identity is allowed.
run_case "heredoc-exempt/real-commit-after-exempt-body" "$(printf "cat > f <<'EOF'\nprose\nEOF\ngit commit -F f")" "$PROJECT_DIR_CWD" deny
run_case "heredoc-exempt/real-commit-before-exempt-body" "$(printf "git commit -F f && cat > g <<'EOF'\nprose\nEOF")" "$PROJECT_DIR_CWD" deny
run_case "heredoc-exempt/s2-commit-without-identity" "$(printf "git commit -F - <<'EOF'\nprose\nEOF")" "$PROJECT_DIR_CWD" deny
run_case "heredoc-exempt/s2-commit-with-foreign-identity" \
  "$(printf "GIT_AUTHOR_NAME=x GIT_AUTHOR_EMAIL=x@example.com GIT_COMMITTER_NAME=x GIT_COMMITTER_EMAIL=x@example.com git commit -F - <<'EOF'\nprose\nEOF")" "$PROJECT_DIR_CWD" deny
run_case "heredoc-exempt/s3-commit-without-identity" "$(printf "git commit -m \"\$(cat <<'EOF'\nprose\nEOF\n)\"")" "$PROJECT_DIR_CWD" deny
run_case "heredoc-exempt/s3-commit-with-one-identity-var-missing" \
  "$(printf "GIT_AUTHOR_NAME=test-coder GIT_AUTHOR_EMAIL=test-coder@example.local GIT_COMMITTER_NAME=test-coder git commit -m \"\$(cat <<'EOF'\nprose\nEOF\n)\"")" "$PROJECT_DIR_CWD" deny
run_case "heredoc-exempt/real-commit-valid-identity-with-exempt-body" \
  "$(printf "cat > f <<'EOF'\n%s\nEOF\n%sgit commit -F f" "$COMMIT_BODY" "$HD_ID")" "$PROJECT_DIR_CWD" allow
run_case "heredoc-exempt/real-commit-after-s3-close" \
  "$(printf "%sgit commit -m \"\$(cat <<'EOF'\nprose\nEOF\n)\"\ngit commit -m y" "$HD_ID")" "$PROJECT_DIR_CWD" deny

# --- still allowed: a fix that only adds denials is half-tested ------------
run_case "heredoc-unquoted-delim-body-valid-identity-allowed" \
  "$(printf 'sh <<EOF\nGIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@example.local" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@example.local" git commit -F msg.txt\nEOF')" \
  "$PROJECT_DIR_CWD" allow

# ---------------------------------------------------------------------------
# Cases — the WIDENED leg (checkout-local git config user.name/user.email).
# Every command below carries a fully valid GIT_AUTHOR_*/GIT_COMMITTER_* pair
# — proving this leg denies on the checkout's OWN local config regardless of
# an otherwise-correct inline identity, exactly as recorded in the hook's own
# header comment ("WIDENING" / BEHAVIOUR: refuse, never auto-clear).
# ---------------------------------------------------------------------------
VALID_CODER_INLINE='GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@example.local" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@example.local"'

run_case "local-config/clean-repo-no-leftover/allow" \
  "$VALID_CODER_INLINE git commit -F msg.txt" "$GIT_PROJECT_CLEAN_CWD" allow

run_case "local-config/name-and-email-set/deny" \
  "$VALID_CODER_INLINE git commit -F msg.txt" "$GIT_PROJECT_DIRTY_CWD" deny

run_case "local-config/name-only-set/deny" \
  "$VALID_CODER_INLINE git commit -F msg.txt" "$GIT_PROJECT_DIRTY_NAME_ONLY_CWD" deny

# Independence from the OTHER leg's own data-source fail-open (header
# comment, FAIL-OPEN POSTURE): no .claude/project_params.md at all, yet this
# leg still denies on the leftover local identity alone.
run_case "local-config/deny-even-without-project-params" \
  "$VALID_CODER_INLINE git commit -F msg.txt" "$GIT_PROJECT_DIRTY_NO_PARAMS_CWD" deny

# A non-repository checkout is a data-source failure for THIS leg too — the
# hook's own `getLocalConfigValue()` treats a `--local` error as "no
# violation" and stays consistent with the rest of this file's already-
# established fail-open cases (regression-locks that a repo-less cwd never
# spuriously denies because of the new leg).
run_case "local-config/non-repo-cwd-still-fails-open" \
  "$VALID_CODER_INLINE git commit -F msg.txt" "$PROJECT_DIR_CWD" allow

# The refusal message itself: names the offending key(s), the value(s)
# found, and the exact remedy (`git config --unset <key>`) — never performs
# it (BEHAVIOUR: refuse, never auto-clear).
local_config_deny_output="$(payload_for "$VALID_CODER_INLINE git commit -F msg.txt" "$GIT_PROJECT_DIRTY_CWD" | node "$HOOK" 2>&1)"
case "$local_config_deny_output" in
  *"checkout-local git config carries user.name=leftover-role"*) : ;;
  *) fail "local-config/message-names-key-and-value(user.name): got: [$local_config_deny_output]" ;;
esac
case "$local_config_deny_output" in
  *"checkout-local git config carries user.email=leftover-role@example.invalid"*) : ;;
  *) fail "local-config/message-names-key-and-value(user.email): got: [$local_config_deny_output]" ;;
esac
case "$local_config_deny_output" in
  *"git config --unset user.name"*"git config --unset user.email"*) : ;;
  *) fail "local-config/message-names-remedy: got: [$local_config_deny_output]" ;;
esac

# ---------------------------------------------------------------------------
# #386 — recursion-bound fail-CLOSED posture, shared via command-resolve.cjs's
# own MAX_RECURSION_DEPTH (now 12, raised from 6 — see that module's own
# header). Before #386, hitting the bound with content still left
# uninspected silently answered ALLOW — an unverifiable `git commit`
# identity wrapped one `$(...)` layer deeper than the bound reached this
# guard unimpeded. These cases prove the fix: below the bound (unchanged),
# exactly AT the new bound (still found by ordinary detection — including a
# genuinely VALID identity, which must still allow), and one past it
# (denied by the recursion-bound leg instead, regardless of whether the
# uninspected content was actually a problem).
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

run_case "recursion-bound/n=2-below-bound-missing-identity-still-denied" \
  "$(nest_subst 2 'git commit -F msg.txt')" "$PROJECT_DIR_CWD" deny
run_case "recursion-bound/n=2-below-bound-valid-identity-still-allowed" \
  "$(nest_subst 2 "$VALID_CODER_INLINE git commit -F msg.txt")" "$PROJECT_DIR_CWD" allow
run_case "recursion-bound/n=12-at-bound-missing-identity-denied-by-detection" \
  "$(nest_subst 12 'git commit -F msg.txt')" "$PROJECT_DIR_CWD" deny
run_case "recursion-bound/n=12-at-bound-valid-identity-allowed-nothing-uninspected" \
  "$(nest_subst 12 "$VALID_CODER_INLINE git commit -F msg.txt")" "$PROJECT_DIR_CWD" allow
run_case "recursion-bound/n=13-one-past-bound-missing-identity-denied-by-bound-leg" \
  "$(nest_subst 13 'git commit -F msg.txt')" "$PROJECT_DIR_CWD" deny
run_case "recursion-bound/n=13-one-past-bound-valid-identity-denied-by-bound-leg" \
  "$(nest_subst 13 "$VALID_CODER_INLINE git commit -F msg.txt")" "$PROJECT_DIR_CWD" deny

# ---------------------------------------------------------------------------
# #673 (parent #670) — every commit-creating git verb, not only `git commit`.
# Consumer evidence: a `git merge` run without the per-invocation identity env
# produced a merge commit under the machine's human identity. Per verb: denied
# without the env, allowed with a valid env; then one case per exemption (a
# form that provably creates no commit stays allowed WITHOUT the env), plus
# fail-closed cases where an exempting flag is overridden by a conflicting one.
# ---------------------------------------------------------------------------
verb_pair() {
  # $1 = label, $2 = git invocation (everything after the env prefix)
  run_case "verb/$1/no-env/deny" "$2" "$PROJECT_DIR_CWD" deny
  run_case "verb/$1/valid-env/allow" "$VALID_CODER_INLINE $2" "$PROJECT_DIR_CWD" allow
}

verb_pair "merge" 'git merge origin/master'
verb_pair "merge-continue" 'git merge --continue'
verb_pair "pull" 'git pull origin master'
verb_pair "pull-rebase" 'git pull --rebase origin master'
verb_pair "cherry-pick" 'git cherry-pick abc1234'
verb_pair "cherry-pick-continue" 'git cherry-pick --continue'
verb_pair "revert" 'git revert abc1234'
verb_pair "revert-continue" 'git revert --continue'
verb_pair "rebase" 'git rebase origin/master'
verb_pair "rebase-continue" 'git rebase --continue'
verb_pair "am" 'git am patch.mbox'
verb_pair "am-continue" 'git am --continue'
verb_pair "global-opts-merge" 'git -C sub -c core.editor=true merge origin/master'

# Verb inside a wrapper / chained command is still found.
run_case "verb/merge/sh-c-wrapped/no-env/deny" \
  'sh -c "git merge origin/master"' "$PROJECT_DIR_CWD" deny
run_case "verb/merge/chained/no-env/deny" \
  'git fetch origin && git merge origin/master' "$PROJECT_DIR_CWD" deny
run_case "verb/merge/export-then-merge/valid/allow" \
  'export GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@example.local" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@example.local" && git merge origin/master' \
  "$PROJECT_DIR_CWD" allow
run_case "verb/merge/wrong-identity/deny" \
  'GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@wrong-domain" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@wrong-domain" git merge origin/master' \
  "$PROJECT_DIR_CWD" deny
run_case "verb/merge/local-config-leftover/deny" \
  "$VALID_CODER_INLINE git merge origin/master" "$GIT_PROJECT_DIRTY_CWD" deny

# The deny message names the actual verb, not always `git commit`.
merge_deny_output="$(payload_for 'git merge origin/master' "$PROJECT_DIR_CWD" | node "$HOOK" 2>&1)"
case "$merge_deny_output" in
  *'`git merge`'*) : ;;
  *) fail "verb/merge/message-names-verb: got: [$merge_deny_output]" ;;
esac

# --- exemptions: provably no commit, allowed WITHOUT the env ----------------
for v in merge cherry-pick revert rebase am; do
  run_case "exempt/$v-abort/allow" "git $v --abort" "$PROJECT_DIR_CWD" allow
  run_case "exempt/$v-quit/allow" "git $v --quit" "$PROJECT_DIR_CWD" allow
done
run_case "exempt/rebase-show-current-patch/allow" "git rebase --show-current-patch" "$PROJECT_DIR_CWD" allow
run_case "exempt/am-show-current-patch/allow" "git am --show-current-patch" "$PROJECT_DIR_CWD" allow
run_case "exempt/merge-ff-only/allow" "git merge --ff-only origin/master" "$PROJECT_DIR_CWD" allow
run_case "exempt/merge-no-commit/allow" "git merge --no-commit origin/master" "$PROJECT_DIR_CWD" allow
run_case "exempt/merge-squash/allow" "git merge --squash origin/master" "$PROJECT_DIR_CWD" allow
run_case "exempt/pull-ff-only/allow" "git pull --ff-only origin master" "$PROJECT_DIR_CWD" allow
# `pull --no-commit`/`--squash` are NOT exempt: a `pull.rebase=true` config
# would still rebase (and create commits) under them; only `--ff-only` was
# measured to win over that config, so only it is exempt for `pull`.
run_case "failclosed/pull-no-commit-not-exempt/deny" "git pull --no-commit origin master" "$PROJECT_DIR_CWD" deny
run_case "failclosed/pull-squash-not-exempt/deny" "git pull --squash origin master" "$PROJECT_DIR_CWD" deny
run_case "exempt/cherry-pick-no-commit-long/allow" "git cherry-pick --no-commit abc1234" "$PROJECT_DIR_CWD" allow
run_case "exempt/cherry-pick-no-commit-short/allow" "git cherry-pick -n abc1234" "$PROJECT_DIR_CWD" allow
run_case "exempt/revert-no-commit-long/allow" "git revert --no-commit abc1234" "$PROJECT_DIR_CWD" allow
run_case "exempt/revert-no-commit-short/allow" "git revert -n abc1234" "$PROJECT_DIR_CWD" allow
run_case "exempt/merge-abort-with-global-opts/allow" \
  "git -C sub merge --abort" "$PROJECT_DIR_CWD" allow

# --- fail closed: an exempting flag overridden by a later/conflicting one ---
run_case "failclosed/merge-ff-only-then-no-ff/deny" "git merge --ff-only --no-ff origin/master" "$PROJECT_DIR_CWD" deny
run_case "failclosed/merge-no-commit-then-commit/deny" "git merge --no-commit --commit origin/master" "$PROJECT_DIR_CWD" deny
run_case "failclosed/pull-ff-only-with-rebase/deny" "git pull --ff-only --rebase origin master" "$PROJECT_DIR_CWD" deny
run_case "failclosed/pull-ff-only-with-short-rebase/deny" "git pull -r --ff-only origin master" "$PROJECT_DIR_CWD" deny
run_case "failclosed/pull-ff-only-with-clustered-short-rebase/deny" "git pull -rq --ff-only origin master" "$PROJECT_DIR_CWD" deny
run_case "failclosed/merge-short-n-is-no-stat/deny" "git merge -n origin/master" "$PROJECT_DIR_CWD" deny
run_case "failclosed/rebase-skip/deny" "git rebase --skip" "$PROJECT_DIR_CWD" deny
run_case "failclosed/am-skip/deny" "git am --skip" "$PROJECT_DIR_CWD" deny

# --- non-commit verbs and look-alike words stay untouched ------------------
run_case "other/fetch/allow" "git fetch origin" "$PROJECT_DIR_CWD" allow
run_case "other/log-merge-in-args/allow" "git log --merges origin/master" "$PROJECT_DIR_CWD" allow
run_case "other/branch-named-merge/allow" "git branch merge" "$PROJECT_DIR_CWD" allow
run_case "other/merge-base/allow" "git merge-base HEAD origin/master" "$PROJECT_DIR_CWD" allow

# ---------------------------------------------------------------------------
# #677 — git ALIASES that expand to a commit-creating verb, and `git
# commit-tree`. Before this Task the hook identified the subcommand by its
# literal name only, so `git ci` (alias.ci=commit) reached a commit with no
# identity check at all, and `commit-tree` (plumbing that writes a pushable
# commit object) was not in the verb set. Two-sided: every alias that expands to
# a commit-creating verb is denied without the env and allowed with it; a
# harmless alias (to `status`) and a provably commit-free expansion stay
# allowed; the alias table is read from git's own config at check time.
# ---------------------------------------------------------------------------
GIT_PROJECT_ALIAS="$WORK_DIR/git-project-alias"
mkdir -p "$GIT_PROJECT_ALIAS/.claude"
cp "$PROJECT_DIR/.claude/project_params.md" "$GIT_PROJECT_ALIAS/.claude/project_params.md"
git init -q "$GIT_PROJECT_ALIAS"
git -C "$GIT_PROJECT_ALIAS" config --local alias.ci commit
git -C "$GIT_PROJECT_ALIAS" config --local alias.mg merge
git -C "$GIT_PROJECT_ALIAS" config --local alias.st status
git -C "$GIT_PROJECT_ALIAS" config --local alias.cm 'commit -v'
git -C "$GIT_PROJECT_ALIAS" config --local alias.ffm 'merge --ff-only'
git -C "$GIT_PROJECT_ALIAS" config --local alias.ci2 ci
git -C "$GIT_PROJECT_ALIAS" config --local alias.loopa loopb
git -C "$GIT_PROJECT_ALIAS" config --local alias.loopb loopa
git -C "$GIT_PROJECT_ALIAS" config --local alias.optc '-c core.editor=true commit'
git -C "$GIT_PROJECT_ALIAS" config --local alias.shci '!git commit -a'
git -C "$GIT_PROJECT_ALIAS" config --local alias.shecho '!echo hello'
git -C "$GIT_PROJECT_ALIAS" config --local alias.shst '!git status'
git -C "$GIT_PROJECT_ALIAS" config --local alias.shdeep '!sh -c "git merge origin/master"'
git -C "$GIT_PROJECT_ALIAS" config --local alias.shloop '!git shloop'
GIT_PROJECT_ALIAS_CWD="$(to_native_path "$GIT_PROJECT_ALIAS")"

alias_pair() {
  # $1 = label, $2 = git invocation (everything after the env prefix)
  run_case "alias/$1/no-env/deny" "$2" "$GIT_PROJECT_ALIAS_CWD" deny
  run_case "alias/$1/valid-env/allow" "$VALID_CODER_INLINE $2" "$GIT_PROJECT_ALIAS_CWD" allow
}

alias_pair "to-commit" 'git ci -m chore'
alias_pair "to-merge" 'git mg origin/master'
alias_pair "to-commit-with-args" 'git cm -m chore'
alias_pair "chain" 'git ci2 -m chore'
alias_pair "expansion-with-global-opts" 'git optc -m chore'
alias_pair "shell-alias-git-commit" 'git shci'
# A shell alias whose body wraps the git call in `sh -c` is found too. Its
# valid-env twin is deliberately NOT asserted: the exported map does not cross
# a `sh -c` recursion boundary (header, "Segment/recursion shape" — accepted,
# over-cautious-only simplification), so that shape is denied even with env.
run_case "alias/shell-alias-nested-sh-c/no-env/deny" 'git shdeep' "$GIT_PROJECT_ALIAS_CWD" deny
alias_pair "after-global-opts" 'git -C sub ci -m chore'
alias_pair "inline-c-alias" 'git -c alias.zz=commit zz -m chore'
alias_pair "inline-c-alias-to-merge-no-config" 'git -c alias.zz=merge zz origin/master'

# A self-referencing shell alias cannot be classified by finite expansion: it
# fails CLOSED at the shared recursion bound (header, "ALIASES").
run_case "alias/shell-alias-self-reference/unclassifiable/deny" 'git shloop' "$GIT_PROJECT_ALIAS_CWD" deny

# Harmless / provably commit-free aliases stay allowed WITHOUT the env.
run_case "alias/to-status/allow" 'git st' "$GIT_PROJECT_ALIAS_CWD" allow
run_case "alias/to-commit-free-merge-ff-only/allow" 'git ffm origin/master' "$GIT_PROJECT_ALIAS_CWD" allow
run_case "alias/to-commit-with-abort-style-arg-merge/allow" 'git mg --abort' "$GIT_PROJECT_ALIAS_CWD" allow
run_case "alias/shell-echo/allow" 'git shecho' "$GIT_PROJECT_ALIAS_CWD" allow
run_case "alias/shell-git-status/allow" 'git shst' "$GIT_PROJECT_ALIAS_CWD" allow
run_case "alias/inline-c-harmless/allow" 'git -c alias.zz=status zz' "$GIT_PROJECT_ALIAS_CWD" allow
# A cyclic alias pair makes git itself refuse ("alias loop detected"), so it
# can never create a commit; the hook must terminate and allow it.
run_case "alias/loop/allow" 'git loopa' "$GIT_PROJECT_ALIAS_CWD" allow
# An unknown subcommand that is not an alias at all is just a git error.
run_case "alias/unknown-subcommand/allow" 'git nosuchverb' "$GIT_PROJECT_ALIAS_CWD" allow
# The same alias name in a repo that does NOT define it is not an alias there.
run_case "alias/not-defined-in-this-repo/allow" 'git ci -m chore' "$GIT_PROJECT_CLEAN_CWD" allow
# A wrong identity under an alias is denied exactly like under the literal verb.
run_case "alias/to-commit/wrong-identity/deny" \
  'GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@wrong-domain" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@wrong-domain" git ci -m chore' \
  "$GIT_PROJECT_ALIAS_CWD" deny
# Alias inside a wrapper / chain is still found.
run_case "alias/to-commit/sh-c-wrapped/no-env/deny" 'sh -c "git ci -m chore"' "$GIT_PROJECT_ALIAS_CWD" deny
run_case "alias/to-commit/chained/no-env/deny" 'git add -A && git ci -m chore' "$GIT_PROJECT_ALIAS_CWD" deny
# The deny message names the verb the alias resolves to.
alias_deny_output="$(payload_for 'git ci -m chore' "$GIT_PROJECT_ALIAS_CWD" | node "$HOOK" 2>&1)"
case "$alias_deny_output" in
  *'`git commit`'*) : ;;
  *) fail "alias/message-names-resolved-verb: got: [$alias_deny_output]" ;;
esac

# A GLOBAL alias (the usual place a user defines one): GIT_CONFIG_GLOBAL points
# the hook's own git child at a scratch global file, in a non-repository cwd.
GLOBAL_ALIAS_CFG="$WORK_DIR/global-alias.gitconfig"
printf '[alias]\n\tgci = commit\n' > "$GLOBAL_ALIAS_CFG"
GLOBAL_ALIAS_CFG_NATIVE="$(to_native_path "$GLOBAL_ALIAS_CFG")"
export GIT_CONFIG_GLOBAL="$GLOBAL_ALIAS_CFG_NATIVE"
run_case "alias/global-config/no-env/deny" 'git gci -m chore' "$PROJECT_DIR_CWD" deny
run_case "alias/global-config/valid-env/allow" "$VALID_CODER_INLINE git gci -m chore" "$PROJECT_DIR_CWD" allow
unset GIT_CONFIG_GLOBAL

# Fail-open on an unreadable alias config: a config file git cannot parse makes
# `git config` fail, which must never block an ordinary command.
BROKEN_CFG="$WORK_DIR/broken.gitconfig"
printf '[alias\n\tbroken = commit\n' > "$BROKEN_CFG"
BROKEN_CFG_NATIVE="$(to_native_path "$BROKEN_CFG")"
export GIT_CONFIG_GLOBAL="$BROKEN_CFG_NATIVE"
run_case "alias/unreadable-config/fails-open/allow" 'git ci -m chore' "$PROJECT_DIR_CWD" allow
run_case "alias/unreadable-config/ordinary-git-still-allowed" 'git status' "$PROJECT_DIR_CWD" allow
unset GIT_CONFIG_GLOBAL

# `git commit-tree` — plumbing that writes a (pushable) commit object.
verb_pair "commit-tree" 'git commit-tree abc1234^{tree} -p HEAD -m chore'
run_case "verb/commit-tree/global-opts/no-env/deny" 'git -C sub commit-tree abc1234^{tree}' "$PROJECT_DIR_CWD" deny
tree_deny_output="$(payload_for 'git commit-tree HEAD^{tree}' "$PROJECT_DIR_CWD" | node "$HOOK" 2>&1)"
case "$tree_deny_output" in
  *'`git commit-tree`'*) : ;;
  *) fail "verb/commit-tree/message-names-verb: got: [$tree_deny_output]" ;;
esac
# `stash` and `notes` stay deliberately unguarded (local refs, almost never pushed).
run_case "unguarded/stash/allow" 'git stash push -m wip' "$PROJECT_DIR_CWD" allow
run_case "unguarded/notes/allow" 'git notes add -m note HEAD' "$PROJECT_DIR_CWD" allow

# ---------------------------------------------------------------------------
# Cases — the identities table is read from the REPOSITORY ROOT, not from the
# hook payload's cwd (a role may commit from a subdirectory; resolving the
# table against that cwd found nothing and silently allowed any identity).
# ---------------------------------------------------------------------------
SUB_REPO="$WORK_DIR/sub-repo"
mkdir -p "$SUB_REPO/.claude" "$SUB_REPO/sub/deeper"
cp "$PROJECT_DIR/.claude/project_params.md" "$SUB_REPO/.claude/project_params.md"
git init -q "$SUB_REPO"
git -C "$SUB_REPO" add .claude/project_params.md
GIT_AUTHOR_NAME=fixture GIT_AUTHOR_EMAIL=fixture@example.local \
  GIT_COMMITTER_NAME=fixture GIT_COMMITTER_EMAIL=fixture@example.local \
  git -C "$SUB_REPO" commit -q -m fixture
SUB_REPO_SUB_CWD="$(to_native_path "$SUB_REPO/sub")"
SUB_REPO_DEEP_CWD="$(to_native_path "$SUB_REPO/sub/deeper")"

WRONG_CODER_INLINE='GIT_AUTHOR_NAME="stranger" GIT_AUTHOR_EMAIL="stranger@example.invalid" GIT_COMMITTER_NAME="stranger" GIT_COMMITTER_EMAIL="stranger@example.invalid"'

run_case "repo-root-table/subdir/unrecorded-pair/deny" \
  "$WRONG_CODER_INLINE git commit -F msg.txt" "$SUB_REPO_SUB_CWD" deny
run_case "repo-root-table/nested-subdir/unrecorded-pair/deny" \
  "$WRONG_CODER_INLINE git commit -F msg.txt" "$SUB_REPO_DEEP_CWD" deny
run_case "repo-root-table/subdir/recorded-pair/allow" \
  "$VALID_CODER_INLINE git commit -F msg.txt" "$SUB_REPO_SUB_CWD" allow

# A linked worktree carries its own tracked table; a subdirectory of it must
# read the worktree's table, not the main checkout's.
SUB_WT="$WORK_DIR/sub-repo-wt"
git -C "$SUB_REPO" worktree add -q -b wt-branch "$SUB_WT"
mkdir -p "$SUB_WT/sub"
SUB_WT_SUB_CWD="$(to_native_path "$SUB_WT/sub")"
run_case "repo-root-table/linked-worktree-subdir/unrecorded-pair/deny" \
  "$WRONG_CODER_INLINE git commit -F msg.txt" "$SUB_WT_SUB_CWD" deny
run_case "repo-root-table/linked-worktree-subdir/recorded-pair/allow" \
  "$VALID_CODER_INLINE git commit -F msg.txt" "$SUB_WT_SUB_CWD" allow

# No repository at all: the root cannot be resolved, so the table is missing
# and the deliberate fail-open stays.
NO_REPO_SUB="$WORK_DIR/no-repo/sub"
mkdir -p "$NO_REPO_SUB"
run_case "repo-root-table/outside-any-repo/fails-open" \
  "$WRONG_CODER_INLINE git commit -F msg.txt" "$(to_native_path "$NO_REPO_SUB")" allow

# ---------------------------------------------------------------------------
# TOOL-HOOKS-7 (Task #1240): the shared tokenizer reads a `#` comment and an ANSI-C string as the shell does, so a real
# `git commit` on a later line is still judged: a `<<` in a comment opens no here-doc, `\'` in `$'...'` does not end the string.
# ---------------------------------------------------------------------------
CMD=$(cat <<'CASE'
echo x # <<EOF
echo "$(cat <<'EOF'
body
EOF
)"
git commit -m "chore"
CASE
)
run_case "comment-heredoc/commit-after-substitution-no-identity-denied" "$CMD" "$PROJECT_DIR_CWD" deny
CMD=$(cat <<'CASE'
cat $'\''
git commit -m "chore"
CASE
)
run_case "ansi-c/escaped-quote-then-commit-no-identity-denied" "$CMD" "$PROJECT_DIR_CWD" deny
CMD=$(cat <<'CASE'
echo x # <<EOF
echo "$(cat <<'EOF'
body
EOF
)"
GIT_AUTHOR_NAME="test-coder" GIT_AUTHOR_EMAIL="test-coder@example.local" GIT_COMMITTER_NAME="test-coder" GIT_COMMITTER_EMAIL="test-coder@example.local" git commit -F msg.txt
CASE
)
run_case "comment-heredoc/commit-after-substitution-valid-identity-allowed" "$CMD" "$PROJECT_DIR_CWD" allow

# Rework round 2 (#1240, TOOL-HOOKS-7): the guard judges a command under the master and the new tokenizer reading and denies
# when either does, so a `#` the new reading takes for a comment (after `((` in a group or a for header, in an extglob
# group) cannot hide a commit.
run_case "readings/arithmetic-in-group-commit-denied" '{ (( # )); git commit -m "chore"; }' "$PROJECT_DIR_CWD" deny
run_case "readings/arithmetic-for-header-commit-denied" 'for ((;;#)); do git commit -m "chore"; break; done' "$PROJECT_DIR_CWD" deny
run_case "readings/extglob-alternative-commit-denied" '[[ a == @(a|#b) ]] && git commit -m "chore"' "$PROJECT_DIR_CWD" deny
run_case "readings/quoted-paren-hash-commit-denied" 'echo ")"#x; git commit -m "chore"' "$PROJECT_DIR_CWD" deny

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: commit-identity-guard.cjs allows a git commit whose GIT_AUTHOR_*/GIT_COMMITTER_* match a §7 row (direct prefix, export+&&, sh -c-wrapped, --amend, the Architect's own inline row, here-doc-body-fed as of #397), fails open when project_params.md/§7 is absent, denies a missing, wrong-domain, cross-role-mismatched, partially-set, decoy-section, or here-doc-body-hidden identity, and (WIDENED leg) denies a git commit whose checkout carries a repository-local user.name/user.email even with an otherwise-valid inline identity, independently of project_params.md/§7, while a non-repository checkout still fails open; and, as of #386, fails CLOSED (never open) once its shared MAX_RECURSION_DEPTH bound is reached with content still left uninspected; as of #673, the same identity requirement covers merge/pull/cherry-pick/revert/rebase/am (incl. --continue), with provably commit-free forms (--abort/--quit/--ff-only/--no-commit/--squash) exempt and overridden exemptions failing closed; as of #677, git aliases (repo-local, global, inline -c, chained, shell-alias) expanding to a commit-creating verb and git commit-tree need the same identity, harmless aliases stay allowed, and an unreadable alias config fails open; as of #1233, a here-doc body whose opener line has one of the three exact shapes (cat/tee to a file, git commit -F -, git commit -m with a cat heredoc substitution is not judged (the git commit itself still is) while every other body keeps it judged with a note saying why"
