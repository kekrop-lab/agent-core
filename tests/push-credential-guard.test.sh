#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/credentials.md): TOOL-CRED-7 (a git push is denied unless its remote is a provisioned
# role remote: origin, a bare push, a url, an unknown remote and a remote without the credential section are denied, a
# -c credential.* option is denied, a global -C/--git-dir/--work-tree, a cd and a failed git call deny, --dry-run is
# checked, every role alike, in the main checkout and a linked worktree) and TOOL-CRED-8 (the deny message prints
# `git push <role> <the denied push's own arguments>` and, when provisioning is missing, the provisioning command and who
# runs it; never a -c recipe, a git rev-parse step or a PAT path); TOOL-CRED-9 (a heredoc body is not judged only when its opener line has an exempt shape, every other body is judged and the deny says why),
# TOOL-CRED-24, TOOL-CRED-25, TOOL-CRED-26 and TOOL-CRED-28 (the three shapes, the strict opener line, the exact body bounds and the
# context rules, run from tests/lib/heredoc-shapes.sh); TOOL-CRED-21 (the push option ci.skip is allowed in its three spellings, every
# other -o / --push-option value and a bundled short cluster with o is denied); TOOL-CRED-23 (--receive-pack and --exec
# are denied in the `=`, space-separated and abbreviated spellings).
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/push-credential-guard.cjs (Task #449, rebuilt at Task #1042 around the role remote). Every case
# runs the REAL hook script under Node against a SCRATCH repository (OS temp dir) whose repository-local config carries
# hand-written role remotes and credential sections (the shape tooling/provision-push-remotes.sh writes; that script has
# its own oracle), feeding it a `{"tool_name":"Bash","tool_input":{"command":"..."},"cwd":"..."}` payload on stdin built
# with JSON.stringify (never hand-rolled escaping) and asserting the verdict by inspecting stdout: `allow()` writes nothing
# and exits 0; `deny()` writes a JSON body (with `"permissionDecision":"deny"`) and ALSO exits 0 — the exit code is never
# the signal. The commit-ownership leg has its own oracle (tests/push-credential-guard-ownership.test.sh); here no
# identities table exists, so that leg fails open.
#
# Usage: sh tests/push-credential-guard.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HOOK="$REPO_ROOT/tooling/hooks/push-credential-guard.cjs"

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

# ---------------------------------------------------------------------------
# The scratch repository: origin plus the role remotes of every provisioning shape.
# ---------------------------------------------------------------------------
REPO="$WORK_DIR/repo"
git init -q -b main "$REPO"
git -C "$REPO" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m init
HELPER_VALUE='!"/x/.claude/tooling/git-credential-agent.sh" "localhost:8929" --by-user "/x/pats"'
BASE='http://localhost:8929/grp/proj.git'
git -C "$REPO" remote add origin "$BASE"
# add_role <name>: a provisioned role remote (url with the role as user, the empty reset, then the agent helper).
add_role() {
  git -C "$REPO" remote add "$1" "http://$1@localhost:8929/grp/proj.git"
  git -C "$REPO" config --add "credential.http://$1@localhost:8929.helper" ''
  git -C "$REPO" config --add "credential.http://$1@localhost:8929.helper" "$HELPER_VALUE"
}
add_role coder
add_role tech-writer
add_role architect
# analyst: a role url but NO credential section (the #448 hole: the global credential manager would answer).
git -C "$REPO" remote add analyst "http://analyst@localhost:8929/grp/proj.git"
# reviewer: only the helper, no reset in front of it (a global helper would answer first).
git -C "$REPO" remote add reviewer "http://reviewer@localhost:8929/grp/proj.git"
git -C "$REPO" config --add "credential.http://reviewer@localhost:8929.helper" "$HELPER_VALUE"
# runner: a provisioned section but a foreign helper behind the reset.
git -C "$REPO" remote add runner "http://runner@localhost:8929/grp/proj.git"
git -C "$REPO" config --add "credential.http://runner@localhost:8929.helper" ''
git -C "$REPO" config --add "credential.http://runner@localhost:8929.helper" '!"/x/other-helper.sh"'
# devops: provisioned, but a pushurl sends the push somewhere the section does not describe.
add_role devops
git -C "$REPO" config remote.devops.pushurl "http://elsewhere.example.com/x.git"

WT="$WORK_DIR/wt"
git -C "$REPO" worktree add -q "$WT" -b side
NOT_A_REPO="$WORK_DIR/plain"
mkdir -p "$NOT_A_REPO"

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
      transcript_path: "",
    }));
  ' "$1" "$2"
}

OUT=""
run_hook() {
  # $1 = command, $2 = cwd (default $REPO) -> OUT
  OUT="$(payload_for "$1" "${2:-$REPO}" | node "$HOOK" 2>&1)"
}

expect_allow() {
  # $1 = label, $2 = command, $3 = cwd (default $REPO)
  run_hook "$2" "${3:-$REPO}"
  [ -z "$OUT" ] || fail "$1: expected allow (empty output), got: [$OUT]"
}

expect_deny() {
  # $1 = label, $2 = command, then substrings the deny message must contain (cwd is $REPO)
  label="$1"; cmd="$2"; shift 2
  run_hook "$cmd" "$REPO"
  case "$OUT" in
    *'"permissionDecision":"deny"'*) : ;;
    *) fail "$label: expected deny, got: [$OUT]"; return 0 ;;
  esac
  for needle in "$@"; do
    case "$OUT" in
      *"$needle"*) : ;;
      *) fail "$label: deny message lacks [$needle]: [$OUT]" ;;
    esac
  done
}

expect_deny_without() {
  # $1 = label, $2 = command, $3 = substring the deny message must NOT contain
  label="$1"; cmd="$2"; needle="$3"
  run_hook "$cmd" "$REPO"
  case "$OUT" in
    *'"permissionDecision":"deny"'*) : ;;
    *) fail "$label: expected deny, got: [$OUT]"; return 0 ;;
  esac
  case "$OUT" in
    *"$needle"*) fail "$label: deny message must NOT contain [$needle]: [$OUT]" ;;
  esac
}

# ---------------------------------------------------------------------------
# Allowed: a push to a provisioned role remote, plain, in the main checkout and a linked worktree, every role alike.
# ---------------------------------------------------------------------------
expect_allow "role-remote/coder" "git push coder HEAD:task/1-x"
expect_allow "role-remote/tech-writer" "git push tech-writer HEAD:task/1-x"
expect_allow "role-remote/architect" "git push architect HEAD:task/1-x"
expect_allow "role-remote/from-linked-worktree" "git push coder HEAD:task/1-x" "$WT"
expect_allow "role-remote/dry-run-is-checked-and-passes" "git push --dry-run coder HEAD:task/1-x"
expect_allow "role-remote/set-upstream-flag" "git push -u coder HEAD:task/1-x"
expect_allow "role-remote/chained" 'echo hi && git push coder HEAD:task/1-x'
expect_allow "role-remote/sh-c-wrapped" 'sh -c "git push coder HEAD:task/1-x"'
expect_allow "role-remote/env-wrapped" "env git push coder HEAD:task/1-x"
expect_allow "role-remote/heredoc-body" "$(printf 'sh <<EOF\ngit push coder HEAD:task/1-x\nEOF')"
expect_allow "non-push-git-command" "git status"
expect_allow "non-git-command" "npm install"
expect_allow "non-git-command-with-push-word" "echo git push origin"

# ---------------------------------------------------------------------------
# Denied: everything that is not a provisioned role remote.
# ---------------------------------------------------------------------------
# origin and a bare push: the deny prints the plain role-remote push with the denied push's own arguments.
expect_deny "origin" "git push origin HEAD:task/1-x" 'Blocked: `git push` that is not a push to a provisioned role remote' \
  'git push <role> HEAD:task/1-x'
expect_deny "origin/architect-not-carved-out" "git push origin HEAD:task/1-x"
expect_deny "origin/dry-run-still-a-push-attempt" "git push --dry-run origin HEAD:task/1-x" 'git push --dry-run <role> HEAD:task/1-x'
expect_deny "origin/no-refspec-gets-placeholder" "git push origin" 'git push <role> HEAD:<task-branch>'
expect_deny "bare-push" "git push" 'git push <role> HEAD:<task-branch>'
expect_deny "bare-push-with-flag-only" "git push -u" 'git push -u <role> HEAD:<task-branch>'
expect_deny "origin/chained" 'echo hi && git push origin HEAD:task/1-x'
expect_deny "origin/semicolon-chained" 'echo hi ; git push origin HEAD:task/1-x'
expect_deny "origin/sh-c-wrapped" 'sh -c "git push origin HEAD:task/1-x"'
expect_deny "origin/env-wrapped" "env git push origin HEAD:task/1-x"
expect_deny "url-as-remote" "git push http://coder@localhost:8929/grp/proj.git HEAD:task/1-x"
expect_deny "repo-option-remote" "git push --repo=coder HEAD:task/1-x"

# An unprovisioned remote (no such remote, no section, reset missing, foreign helper): denied, with the provisioning command.
for spec in "nosuch:no such remote" "analyst:role url, no credential section" "reviewer:helper without the reset" "runner:foreign helper behind the reset"; do
  name=${spec%%:*}
  expect_deny "unprovisioned/$name" "git push $name HEAD:task/1-x" \
    'sh .claude/tooling/provision-push-remotes.sh' 'from the main checkout' 'escalates to the Architect' 'git push <role> HEAD:task/1-x'
done
expect_deny "unprovisioned/pushurl-overrides-the-section" "git push devops HEAD:task/1-x" 'git push <role> HEAD:task/1-x'
# origin and a bare push are not "not provisioned": no provisioning command (a role remote may exist).
expect_deny_without "origin/no-provisioning-command" "git push origin HEAD:task/1-x" 'provision-push-remotes.sh'

# The old recipe is not accepted: any -c credential.* on a push is denied, even on a provisioned remote.
expect_deny "old-recipe/on-origin" \
  'git -c credential.helper= -c credential.helper='"'"'!"/x/git-credential-agent.sh" "localhost:8929" "/x/pats/coder.pat"'"'"' push origin HEAD:task/1-x' \
  '`-c` or `--config-env` option is not accepted'
expect_deny "old-recipe/on-provisioned-remote" \
  'git -c credential.helper= push coder HEAD:task/1-x' '`-c` or `--config-env` option is not accepted'
expect_deny "credential-option/uppercase" 'git -c Credential.helper=x push coder HEAD:task/1-x' '`-c` or `--config-env` option is not accepted'
expect_deny "credential-option/config-env" 'git --config-env=credential.helper=H push coder HEAD:task/1-x' '`-c` or `--config-env` option is not accepted'
# Round 1 of #1042: ANY -c / --config-env is denied (a pushurl or an insteadOf redirects the push past the role's section).
expect_deny "config-option/non-credential-key" 'git -c core.quotepath=false push coder HEAD:task/1-x' '`-c` or `--config-env` option is not accepted' 'global credential manager'
expect_deny "config-option/pushurl" 'git -c remote.coder.pushurl=https://other-host/x.git push coder HEAD:task/1-x' '`-c` or `--config-env` option is not accepted'
expect_deny "config-option/insteadof" 'git -c url.https://other-host/.insteadOf=http://localhost:8929/ push coder HEAD:task/1-x' '`-c` or `--config-env` option is not accepted'
expect_deny "config-option/include" 'git -c include.path=/x/evil.cfg push coder HEAD:task/1-x' '`-c` or `--config-env` option is not accepted'
expect_deny "config-option/config-env-non-credential" 'git --config-env=remote.coder.pushurl=URLV push coder HEAD:task/1-x' '`-c` or `--config-env` option is not accepted'
expect_deny "config-option/config-env-separate" 'git --config-env remote.coder.pushurl=URLV push coder HEAD:task/1-x' '`-c` or `--config-env` option is not accepted'
# The same redirection through environment names, prefixed, exported, wrapped or inside a here-doc body.
for envname in GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=remote.coder.pushurl GIT_CONFIG_VALUE_0=https://other-host/x.git \
  GIT_CONFIG_PARAMETERS="'remote.coder.pushurl=x'" GIT_CONFIG=/x/evil.cfg GIT_CONFIG_GLOBAL=/x/evil.cfg GIT_CONFIG_SYSTEM=/x/evil.cfg; do
  expect_deny "config-env/prefix/${envname%%=*}" "$envname git push coder HEAD:task/1-x" 'GIT_CONFIG' 'exactly as `-c` does'
done
expect_deny "config-env/export-then-push" 'export GIT_CONFIG_COUNT=1 && git push coder HEAD:task/1-x' 'exactly as `-c` does'
expect_deny "config-env/env-wrapper" 'env GIT_CONFIG_COUNT=1 git push coder HEAD:task/1-x' 'exactly as `-c` does'
expect_deny "config-env/sh-c" 'sh -c "GIT_CONFIG_COUNT=1 git push coder HEAD:task/1-x"' 'exactly as `-c` does'
expect_deny "config-env/heredoc" "$(printf 'sh <<EOF\nGIT_CONFIG_COUNT=1 git push coder HEAD:task/1-x\nEOF')" 'exactly as `-c` does'
# Round 2 of #1042: GIT_DIR / GIT_WORK_TREE / GIT_COMMON_DIR, the environment twins of --git-dir / --work-tree.
for envname in GIT_DIR=/x/other/.git GIT_WORK_TREE=/x/other GIT_COMMON_DIR=/x/other/.git; do
  expect_deny "repo-env/prefix/${envname%%=*}" "$envname git push coder HEAD:task/1-x" 'GIT_DIR' 'exactly as a global `--git-dir`'
done
expect_deny "repo-env/export-then-push" 'export GIT_DIR=/x/other/.git && git push coder HEAD:task/1-x' 'exactly as a global `--git-dir`'
expect_deny "repo-env/env-wrapper" 'env GIT_WORK_TREE=/x/other git push coder HEAD:task/1-x' 'exactly as a global `--git-dir`'
expect_deny "repo-env/sh-c" 'sh -c "GIT_DIR=/x/other/.git git push coder HEAD:task/1-x"' 'exactly as a global `--git-dir`'
expect_deny "repo-env/heredoc" "$(printf 'sh <<EOF\nGIT_DIR=/x/other/.git git push coder HEAD:task/1-x\nEOF')" 'exactly as a global `--git-dir`'
expect_allow "repo-env/no-push-no-deny" 'GIT_DIR=/x/other/.git git status'
expect_allow "repo-env/longer-name-is-not-the-name" 'GIT_DIRECTORY_X=1 git push coder HEAD:task/1-x'
expect_allow "config-env/GIT_CONFIG_NOSYSTEM-is-not-injection-of-a-key" 'echo GIT_CONFIG_NOSYSTEM'
expect_allow "config-env/unrelated-name-still-passes" 'GIT_TERMINAL_PROMPT=0 git push coder HEAD:task/1-x'
expect_allow "config-env/no-push-no-deny" 'GIT_CONFIG_COUNT=1 git status'

# ---------------------------------------------------------------------------
# Abbreviated long options (round 1 of #1042). First measure git's own behaviour against a local bare repository: a
# unique prefix IS accepted, and it takes the repository from the option, so the next word is a refspec, not the remote.
# ---------------------------------------------------------------------------
BARE="$WORK_DIR/bare.git"
git init -q --bare "$BARE"
PROBE_OUT="$WORK_DIR/probe.out"
# (1) `--rep=<url>` is accepted as `--repo=<url>`: with no positional word, it names the repository pushed to.
git -C "$REPO" -c push.default=current push -q --rep="$BARE" >"$PROBE_OUT" 2>&1 \
  && git -C "$BARE" rev-parse -q --verify refs/heads/main >/dev/null \
  || fail "git behaviour: --rep=<url> was expected to be accepted as --repo=<url> and push to it: $(cat "$PROBE_OUT")"
# (2) `--receive-p <cmd>` is accepted as `--receive-pack <cmd>` and CONSUMES the next token as its value, so the word
# after it is not the remote: the abbreviated form moves the remote one token over, which a name-exact skip list misses.
git -C "$REPO" push -q --receive-p git-receive-pack "$BARE" HEAD:refs/heads/probe-rp >"$PROBE_OUT" 2>&1 \
  && git -C "$BARE" rev-parse -q --verify refs/heads/probe-rp >/dev/null \
  || fail "git behaviour: --receive-p <cmd> <url> was expected to push to <url>: $(cat "$PROBE_OUT")"
# (3) The same for `--exec` and `--push-opt` (prefix of --push-option).
git -C "$REPO" push -q --ex git-receive-pack "$BARE" HEAD:refs/heads/probe-ex >"$PROBE_OUT" 2>&1 \
  && git -C "$BARE" rev-parse -q --verify refs/heads/probe-ex >/dev/null \
  || fail "git behaviour: --ex <cmd> <url> was expected to push to <url>: $(cat "$PROBE_OUT")"
for pushargs in '--rep=origin coder HEAD:x' '--rep origin coder HEAD:x' '--re=origin coder HEAD:x' '--repo origin coder HEAD:x' \
  '--repo=origin coder HEAD:x' '--receive-p coder origin HEAD:x' '--receive-pack coder origin HEAD:x' '--receive-p=x coder HEAD:x' \
  '--exec coder origin HEAD:x' '--ex coder origin HEAD:x' '--ex=x coder HEAD:x' '--push-opt coder origin HEAD:x' \
  '--push-opt=x coder HEAD:x' '--dry coder HEAD:x' '--set-up coder HEAD:x' '--force-w coder HEAD:x' '--bogus coder HEAD:x' \
  '-uo coder origin HEAD:x'; do
  expect_deny "abbreviated-option/$pushargs" "git push $pushargs"
done
expect_deny "abbreviated-option/message-says-why" 'git push --rep=origin coder HEAD:x' 'abbreviated long option'
# The full, standard flags still pass, with or without a value.
expect_allow "option/known-flags-pass" 'git push --dry-run --set-upstream --follow-tags coder HEAD:task/1-x'
expect_allow "option/force-with-lease-eq-passes" 'git push --force-with-lease=main:abc coder HEAD:task/1-x'
expect_allow "option/push-option-with-value-passes" 'git push --push-option ci.skip coder HEAD:task/1-x'
expect_allow "option/short-o-with-value-passes" 'git push -o ci.skip coder HEAD:task/1-x'
# TOOL-CRED-21: the one push option let through is ci.skip, in exactly three spellings; every other value is denied.
expect_allow "push-option/ci-skip-eq-passes" 'git push --push-option=ci.skip coder HEAD:task/1-x'
expect_allow "push-option/ci-skip-after-refspec-passes" 'git push coder HEAD:task/1-x -o ci.skip'
expect_allow "push-option/ci-skip-eq-after-refspec-passes" 'git push coder HEAD:task/1-x --push-option=ci.skip'
for pushargs in '-o ci.variable=X coder HEAD:x' 'coder HEAD:x -o ci.variable=X' '-o merge_request.create coder HEAD:x' \
  '--push-option=foo coder HEAD:x' '--push-option foo coder HEAD:x' '--push-option=ci.skip2 coder HEAD:x' \
  '-o ci.skipx coder HEAD:x' '-o CI.SKIP coder HEAD:x' '-oci.skip coder HEAD:x' '-oci.variable=X coder HEAD:x' \
  '-fo ci.skip coder HEAD:x' '-fo coder HEAD:x' '-o coder HEAD:x' 'coder HEAD:x -o' '--push-option coder HEAD:x' \
  '-o ci.skip -o ci.variable=X coder HEAD:x' '--push-option=ci.variable=X --push-option=ci.skip coder HEAD:x'; do
  expect_deny "push-option/$pushargs" "git push $pushargs"
done
# TOOL-CRED-23: --receive-pack and --exec run a program, so the guard denies both in every spelling: `=` form,
# space-separated form and every abbreviated prefix, even with a well-formed role remote and refspec.
for pushargs in 'coder HEAD:task/x --receive-pack=x' 'coder HEAD:task/x --receive-pack x' 'coder HEAD:task/x --exec=x' \
  'coder HEAD:task/x --exec x' 'coder HEAD:task/x --receive-p=x' 'coder HEAD:task/x --ex=x' \
  '--receive-pack=x coder HEAD:task/x' '--exec=x coder HEAD:task/x' '--receive-pack x coder HEAD:task/x' '--exec x coder HEAD:task/x' \
  '--receive-p=x coder HEAD:task/x' '--ex=x coder HEAD:task/x' '--receive-p x coder HEAD:task/x' '--ex x coder HEAD:task/x' \
  '--receive coder HEAD:task/x' '--e=x coder HEAD:task/x' \
  '-o ci.skip --receive-pack=x coder HEAD:task/x' '--receive-pack=x -o ci.skip coder HEAD:task/x' \
  '-o ci.skip --exec=x coder HEAD:task/x' 'coder HEAD:task/x -o ci.skip --exec=x' \
  '--push-option=ci.skip --receive-pack=x coder HEAD:task/x' 'coder HEAD:task/x --push-option=ci.skip --exec=x' \
  '--push-option=ci.skip --exec x coder HEAD:task/x' 'coder HEAD:task/x -o ci.skip --receive-pack x'; do
  expect_deny "receive-pack-exec/$pushargs" "git push $pushargs"
done
expect_allow "option/after-double-dash-is-positional" 'git push -- coder HEAD:task/1-x'

# The message never teaches a -c recipe, a rev-parse step, a substitution or a PAT path.
for needle in 'credential.helper=' '--git-common-dir' '$(' '.pat' '.claude/secrets' '<checkout-root>' '$SECRETS_DIR'; do
  expect_deny_without "message-never-prints/$needle" "git push origin HEAD:task/1-x" "$needle"
  expect_deny_without "message-never-prints-unprovisioned/$needle" "git push analyst HEAD:task/1-x" "$needle"
done
expect_deny_without "message-never-prints/rev-parse" "git push" 'git rev-parse'

# The repository the push targets is unknown: a global -C/--git-dir/--work-tree, a cd, a pushd all deny.
expect_deny "relocated/dash-C" "git -C $REPO push coder HEAD:task/1-x" 'no `cd` and no global option'
expect_deny "relocated/dash-C-attached" "git -C$REPO push coder HEAD:task/1-x" 'no `cd` and no global option'
expect_deny "relocated/git-dir" "git --git-dir=$REPO/.git push coder HEAD:task/1-x" 'no `cd` and no global option'
expect_deny "relocated/work-tree" "git --work-tree=$REPO push coder HEAD:task/1-x" 'no `cd` and no global option'
expect_deny "relocated/cd" "cd $REPO && git push coder HEAD:task/1-x" 'no `cd` and no global option'
expect_deny "relocated/pushd" "pushd $REPO && git push coder HEAD:task/1-x" 'no `cd` and no global option'

# A git call that fails (cwd is not a repository, no cwd at all) or exceeds its bound denies.
run_hook "git push coder HEAD:task/1-x" "$NOT_A_REPO"
case "$OUT" in *'"permissionDecision":"deny"'*'could not be read'*) : ;; *) fail "not-a-repository: expected a deny naming the unreadable configuration, got: [$OUT]" ;; esac
OUT="$(node -e 'process.stdout.write(JSON.stringify({tool_name:"Bash",tool_input:{command:"git push coder HEAD:task/1-x"}}))' | node "$HOOK" 2>&1)"
case "$OUT" in *'"permissionDecision":"deny"'*) : ;; *) fail "no-cwd: expected deny, got: [$OUT]" ;; esac
OUT="$(payload_for "git push coder HEAD:task/1-x" "$REPO" | PUSH_CREDENTIAL_GUARD_GIT_TIMEOUT_MS=1 node "$HOOK" 2>&1)"
case "$OUT" in *'"permissionDecision":"deny"'*'could not be read'*) : ;; *) fail "git-times-out: expected a deny naming the unreadable configuration, got: [$OUT]" ;; esac

# ---------------------------------------------------------------------------
# Placeholder-branch route: printed for a push with no explicit refspec, not for one that names one.
# ---------------------------------------------------------------------------
expect_deny "placeholder-branch/bare-push" "git push" 'git fetch origin <task-branch>' \
  'git checkout -b <local-name> origin/<task-branch>' 'push by explicit refspec `HEAD:<task-branch>`' 'never a bare `git push`' \
  'never reach into the other worktree' 'a mismatch means someone else pushed: STOP'
expect_deny "placeholder-branch/push-origin-only" "git push origin" 'git checkout -b <local-name> origin/<task-branch>'
expect_deny_without "placeholder-branch/absent-for-explicit-refspec" "git push origin HEAD:task/1-x" 'git fetch origin <task-branch>'

# ---------------------------------------------------------------------------
# Here-doc body recursion: a genuine push hidden in a here-doc body is still caught, and a document that merely quotes a
# push command is denied the same way (the documented Task #471 false positive); the message carries the authoring route.
# ---------------------------------------------------------------------------
expect_deny "heredoc/unquoted-delim-origin-push" "$(printf 'sh <<EOF\ngit push origin HEAD:task/1-x\nEOF')" 'git push <role> HEAD:task/1-x'
expect_deny "heredoc/quoted-delim-origin-push" "$(printf "sh <<'EOF'\ngit push origin HEAD:task/1-x\nEOF")"
expect_allow "heredoc/quoted-delim-prose-body-allowed" "$(printf "sh <<'EOF'\nThis is just some text, not a command.\nEOF")"
PUSH_BODY='git push origin master'
# TOOL-CRED-9, TOOL-CRED-24..28: the shared shape matrix (tests/lib/heredoc-shapes.sh). A body whose opener line has an
# exempt shape is not judged; every other body is, and the deny says why.
. "$SCRIPT_DIR/lib/heredoc-shapes.sh"
HD_ID='GIT_AUTHOR_NAME=test-coder GIT_AUTHOR_EMAIL=test-coder@example.local GIT_COMMITTER_NAME=test-coder GIT_COMMITTER_EMAIL=test-coder@example.local '
NOTE_JUDGED='matches no exempt heredoc shape'
hd_allow() { expect_allow "heredoc/$1" "$2"; }
hd_judged() { expect_deny "heredoc/$1" "$2" "$NOTE_JUDGED" '`cat`/`tee`'; }
hd_deny() { expect_deny "heredoc/$1" "$2" 'git push <role>'; }
hd_matrix "$PUSH_BODY"
# A real push outside an exempt body is judged as any push (TOOL-CRED-7), before it, after it and on the opener's own line.
expect_deny "heredoc-exempt/real-push-after" "$(printf "cat > /tmp/n.md <<'EOF'\nprose\nEOF\ngit push origin master")" 'git push <role>'
expect_deny "heredoc-exempt/real-push-before" "$(printf "git push origin master\ncat > /tmp/n.md <<'EOF'\nprose\nEOF")" 'git push <role>'
expect_deny "heredoc-exempt/real-push-in-second-heredoc-body-of-a-shell" "$(printf "cat > /tmp/n.md <<'A'\n%s\nA\nsh <<'B'\n%s\nB" "$PUSH_BODY" "$PUSH_BODY")" "$NOTE_JUDGED"
expect_deny "heredoc-exempt/s3-real-push-after-close" "$(printf "%sgit commit -m \"\$(cat <<'EOF'\nprose\nEOF\n)\"\ngit push origin master" "$HD_ID")" 'git push <role>'
expect_allow "heredoc-exempt/role-push-after" "$(printf "cat > /tmp/n.md <<'EOF'\n%s\nEOF\ngit push coder HEAD:task/1-x" "$PUSH_BODY")"
# The exempt body leaves the `cd` and environment scans of the push guard alone: they read judged text only.
expect_allow "heredoc-exempt/cd-in-body-does-not-block-a-role-push" "$(printf "cat > /tmp/n.md <<'EOF'\ncd /x\nEOF\ngit push coder HEAD:task/1-x")"
expect_deny_without "heredoc-note-absent/plain-push" "git push origin HEAD:task/1-x" 'here-doc body'
expect_deny_without "heredoc-note-absent/sh-c-push" 'sh -c "git push origin HEAD:task/1-x"' 'here-doc body'

# ---------------------------------------------------------------------------
# TOOL-CRED-7 / TOOL-HOOKS-7 (Task #1240): the shared Bash tokenizer reads a comment and an ANSI-C string as the shell does, so
# a push on a later line is still judged. A `<<` inside a `#` comment opens no here-doc (its phantom body used to end at the next
# `EOF` and leave the closing quote of a following substitution to swallow the push line), and a backslash-escaped quote in
# `$'...'` does not end the string. The commands are read from quoted here-docs so the quoting under test stays literal.
# ---------------------------------------------------------------------------
MSG_AFTER_COMMENT_HEREDOC=$(cat <<'CASE'
echo x # <<EOF
git commit -m "$(cat <<'EOF'
body
EOF
)"
CASE
)
expect_deny "comment-heredoc/origin-push-after-commit-message-denied" "$MSG_AFTER_COMMENT_HEREDOC
git push origin master" 'git push <role>'
expect_deny "comment-heredoc/bare-push-after-commit-message-denied" "$MSG_AFTER_COMMENT_HEREDOC
git push" 'git push <role>'
expect_allow "comment-heredoc/role-push-after-commit-message-allowed" "$MSG_AFTER_COMMENT_HEREDOC
git push coder HEAD:task/1-x"
CMD=$(cat <<'CASE'
echo $(true # <<EOF
)
echo "$(cat <<'EOF'
x
EOF
)"
git push origin master
CASE
)
expect_deny "comment-heredoc/comment-in-substitution-origin-push-denied" "$CMD" 'git push <role>'
CMD=$(cat <<'CASE'
cat $'\''
git push origin master
CASE
)
expect_deny "ansi-c/escaped-quote-then-origin-push-denied" "$CMD" 'git push <role>'
CMD=$(cat <<'CASE'
cat $'\'' <<EOF
x
EOF
git push origin master
CASE
)
expect_deny "ansi-c/escaped-quote-with-heredoc-then-origin-push-denied" "$CMD" 'git push <role>'
CMD=$(cat <<'CASE'
cat $'\''
git push coder HEAD:task/1-x
CASE
)
expect_allow "ansi-c/escaped-quote-then-role-push-allowed" "$CMD"
# Same class, found by comparing the tokenizer with a real bash: an apostrophe in a comment after each separator, and a
# here-doc delimiter spelled with ANSI-C quoting, a backslash or a mixed quote (the shell strips them; read literally the
# delimiter never closes and the body swallows the push line).
CMD=$(cat <<'CASE'
echo x # it's
git push origin master
CASE
)
expect_deny "comment-apostrophe/after-word-origin-push-denied" "$CMD" 'git push <role>'
CMD=$(cat <<'CASE'
echo x;# it's
git push origin master
CASE
)
expect_deny "comment-apostrophe/after-semicolon-origin-push-denied" "$CMD" 'git push <role>'
CMD=$(cat <<'CASE'
(# it's
git push origin master)
CASE
)
expect_deny "comment-apostrophe/after-subshell-open-origin-push-denied" "$CMD" 'git push <role>'
CMD=$(cat <<'CASE'
cat <<$'EOF'
x
EOF
git push origin master
CASE
)
expect_deny "heredoc-delimiter/ansi-c-origin-push-denied" "$CMD" 'git push <role>'
CMD=$(cat <<'CASE'
cat <<\EOF
x
EOF
git push origin master
CASE
)
expect_deny "heredoc-delimiter/backslash-origin-push-denied" "$CMD" 'git push <role>'
CMD=$(cat <<'CASE'
cat <<E"O"F
x
EOF
git push origin master
CASE
)
expect_deny "heredoc-delimiter/mixed-quote-origin-push-denied" "$CMD" 'git push <role>'

# Rework round 1 (#1240). A `#` is a comment only where the shell starts a word, decided from the SOURCE text: a quoted,
# escaped or ANSI-C paren is a word character, so the `#` after it is part of the word and the push on the same line runs.
# `((` is arithmetic, where `#` is not a comment either.
HASH_PUSH_TAIL='; git push origin master'
expect_deny "hash-word/double-quoted-paren-then-hash-denied" "echo \")\"#x$HASH_PUSH_TAIL" 'git push <role>'
expect_deny "hash-word/single-quoted-paren-then-hash-denied" "echo '('#x$HASH_PUSH_TAIL" 'git push <role>'
expect_deny "hash-word/escaped-paren-then-hash-denied" "echo \\(#x$HASH_PUSH_TAIL" 'git push <role>'
expect_deny "hash-word/ansi-c-paren-then-hash-denied" "echo \$'('#x$HASH_PUSH_TAIL" 'git push <role>'
expect_deny "hash-word/arithmetic-command-hash-denied" "(( # ))$HASH_PUSH_TAIL" 'git push <role>'
expect_deny "hash-word/arithmetic-command-expression-hash-denied" "(( 1 # 2 ))$HASH_PUSH_TAIL" 'git push <role>'
# A NUL ends an ANSI-C string in bash, so the command word below is `git`.
expect_deny "ansi-c/nul-hex-ends-the-word-denied" "\$'git\\x00' push origin master" 'git push <role>'
expect_deny "ansi-c/nul-octal-ends-the-word-denied" "\$'git\\0junk' push origin master" 'git push <role>'
expect_deny "ansi-c/nul-unicode-ends-the-word-denied" "\$'git\\u0000junk' push origin master" 'git push <role>'
expect_deny "ansi-c/nul-control-ends-the-word-denied" "\$'git\\c@junk' push origin master" 'git push <role>'
expect_deny "ansi-c/octal-400-is-nul-denied" "\$'git\\400junk' push origin master" 'git push <role>'

# ---------------------------------------------------------------------------
# Rework round 2 (#1240, TOOL-HOOKS-7): the guard judges a command under two tokenizer readings, the master reading and the
# new one, and denies when either denies, so the comment and ANSI-C fixes can only add denials. Every shape below was a hole
# of the new reading alone (a `#` after `((` that follows a reserved word or a group opener, a balanced inner pair, an
# extglob group); the master reading denies them.
# ---------------------------------------------------------------------------
expect_deny "readings/arithmetic-for-header-denied" 'for ((;;#)); do git push origin master; break; done' 'git push <role>'
expect_deny "readings/arithmetic-in-group-denied" '{ (( # )); git push origin master; }' 'git push <role>'
expect_deny "readings/arithmetic-in-if-denied" 'if ((1 # 2)); then :; else git push origin master; fi' 'git push <role>'
expect_deny "readings/arithmetic-after-bang-denied" 'x=1; ! (( # )); git push origin master' 'git push <role>'
expect_deny "readings/arithmetic-after-time-denied" 'time (( # )); git push origin master' 'git push <role>'
expect_deny "readings/arithmetic-inner-pair-denied" '(( ((1)) # 2 )); git push origin master' 'git push <role>'
expect_deny "readings/arithmetic-for-semicolon-hash-denied" 'for ((i=0;#;i++)); do :; done; git push origin master' 'git push <role>'
expect_deny "readings/extglob-alternative-comment-denied" '[[ a == @(a|#b) ]] && git push origin master' 'git push <role>'
expect_deny "readings/extglob-plus-group-denied" '[[ a == +(a|#) ]] && git push origin master' 'git push <role>'
CMD=$(cat <<'CASE'
shopt -s extglob
echo @(a|#b); git push origin master
CASE
)
expect_deny "readings/extglob-after-shopt-denied" "$CMD" 'git push <role>'
# A command only the new reading denies is the intended fix: it is still denied by the pair.
expect_deny "readings/new-reading-only-nul-ansi-c-denied" "\$'git\\x00' push origin master" 'git push <role>'
expect_allow "readings/role-push-allowed-by-both" 'git push coder HEAD:task/1-x'
# The property: no command of the corpus that the master reading denies is allowed by the pair.
PROP="$(node "$SCRIPT_DIR/lib/readings-property.cjs" "$HOOK" "$REPO" push 2>&1)" || fail "readings property (push): $PROP"
case "$PROP" in 'property: '*' 0 violations'*) : ;; *) fail "readings property (push): unexpected output: [$PROP]" ;; esac

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: push-credential-guard.cjs allows a plain git push to a provisioned role remote (a url with the role as user and a credential section holding exactly the empty reset then the agent helper) from the main checkout and a linked worktree for every role alike, and denies origin, a bare push, a url or path, an unknown remote, a role url without the section, a section missing its reset or holding a foreign helper, a remote with a pushurl, any -c/--config-env option (the old recipe, a pushurl, an insteadOf), a GIT_CONFIG* environment injection (prefixed, exported, wrapped, in a here-doc), a GIT_DIR/GIT_WORK_TREE/GIT_COMMON_DIR environment name (same scan), an unrecognised or abbreviated long push option (git behaviour measured against a local bare repository), a global -C/--git-dir/--work-tree, a cd, a failed or timed-out git call and a nested push (chained, sh -c, env, here-doc body) alike, with a message that prints git push <role> and the denied push's own arguments, the provisioning command and who runs it only for an unprovisioned remote, the placeholder-branch route only for a push naming no refspec, the matches-no-exempt-heredoc-shape note only inside a judged here-doc body, a here-doc body whose opener line has one of the three exact shapes (cat/tee to a file, git commit -F -, git commit -m with a cat heredoc substitution is not judged (a quoted push in it is allowed) while every other body, an unquoted delimiter and any grouping or compound syntax around it keep it judged, and never a -c recipe, a rev-parse step or a PAT path"
