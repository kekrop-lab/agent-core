#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/credentials.md): TOOL-CRED-14 (a push to role remote <role> is denied when a pushed
# commit's committer role differs from the remote's role; the architect remote exempt), TOOL-CRED-15 (commit set from the
# command alone, committer resolved through the identities table), TOOL-CRED-16 (every fail-open case), TOOL-CRED-19 (the
# push shapes whose commit set is not computed, a failing rev-list) and TOOL-CRED-17 (the deny message names both commit
# roles, the remote's role and the fix); TOOL-CRED-7 (the allowance check comes first and denies what the leg cannot read).
# ---------------------------------------------------------------------------
# Oracle for the commit-ownership leg of tooling/hooks/push-credential-guard.cjs (Task #870). Every case runs the REAL
# hook under Node against a SCRATCH repository (OS temp dir): a bare "remote", a clone with a project_params.md section 7
# identities table, and commits made with inline GIT_AUTHOR_*/GIT_COMMITTER_* env. The hook is fed a PreToolUse payload
# on stdin; allow = empty stdout, deny = a JSON body with "permissionDecision":"deny".
#
# Usage: sh tests/push-credential-guard-ownership.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HOOK="${PUSH_CREDENTIAL_GUARD_HOOK:-$REPO_ROOT/tooling/hooks/push-credential-guard.cjs}"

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
# Scratch repositories
# ---------------------------------------------------------------------------
REMOTE="$WORK_DIR/remote.git"
REPO="$WORK_DIR/repo"
git init -q --bare "$REMOTE"
git init -q "$REPO"
git -C "$REPO" remote add origin "$REMOTE"
git -C "$REPO" config core.autocrlf false
# The provisioned role remotes (the shape tooling/provision-push-remotes.sh writes): push-only, no fetch refspec, so no
# remote-tracking refs of their own.
HELPER_VALUE='!"/x/.claude/tooling/git-credential-agent.sh" "localhost:8929" --by-user "/x/pats"'
for role in coder tech-writer architect; do
  git -C "$REPO" remote add "$role" "http://$role@localhost:8929/grp/proj.git"
  git -C "$REPO" config --add "credential.http://$role@localhost:8929.helper" ''
  git -C "$REPO" config --add "credential.http://$role@localhost:8929.helper" "$HELPER_VALUE"
done
mkdir -p "$REPO/.claude"
cat > "$REPO/.claude/project_params.md" <<'EOF'
# Params

## 6. Something else

| a | b | c |
|---|---|---|

<!-- id: agent-identities -->
## 7. Agent identities

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `scr-coder` | `scr-coder@scr.local` | `.claude/secrets/gitlab/coder.pat` |
| Tech-Writer | `scr-techwriter` | `scr-techwriter@scr.local` | `.claude/secrets/gitlab/tech-writer.pat` |

* **Architect:** `scr-architect` / `scr-architect@scr.local`, PAT `.claude/secrets/gitlab/architect.pat`.

## 8. Next
EOF

# commit_as <who> <file>: one commit authored AND committed by <who>
# (coder|tw|arch|human).
commit_as() {
  case "$1" in
    coder) n=scr-coder; e=scr-coder@scr.local ;;
    tw) n=scr-techwriter; e=scr-techwriter@scr.local ;;
    arch) n=scr-architect; e=scr-architect@scr.local ;;
    human) n="A Human"; e=human@example.com ;;
  esac
  echo "$2 $1" >> "$REPO/$2"
  git -C "$REPO" add "$2"
  GIT_AUTHOR_NAME="$n" GIT_AUTHOR_EMAIL="$e" GIT_COMMITTER_NAME="$n" GIT_COMMITTER_EMAIL="$e" \
    git -C "$REPO" commit -q -m "$1 $2"
}

commit_as human base.txt
git -C "$REPO" branch -M master
git -C "$REPO" push -q origin master
git -C "$REPO" fetch -q origin

# fresh_branch: a clean feature branch at origin/master with no remote-tracking ref of its own.
fresh_branch() {
  git -C "$REPO" update-ref -d refs/remotes/origin/feat 2>/dev/null || true
  git -C "$REPO" checkout -q -B feat origin/master
}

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
  # $1 = command, $2 = cwd -> OUT
  OUT="$(payload_for "$1" "$2" | node "$HOOK" 2>&1)"
}

expect_allow() {
  # $1 = label, $2 = command, $3 = cwd (default $REPO)
  run_hook "$2" "${3:-$REPO}"
  [ -z "$OUT" ] || fail "$1: expected allow (empty output), got: [$OUT]"
}

expect_deny() {
  # $1 = label, $2 = command, then substrings the deny message must contain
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

push_with() {
  # $1 = the role remote the push goes to, rest = push args; the word `origin` among them stands for that remote
  role="$1"; shift
  cmd="git push"
  for a in "$@"; do
    [ "$a" = origin ] && a="$role"
    cmd="$cmd $a"
  done
  printf '%s' "$cmd"
}

# ---------------------------------------------------------------------------
# Oracle case 1 (TOOL-CRED-14, 17): Coder commits pushed to the tech-writer remote -> denied.
# ---------------------------------------------------------------------------
fresh_branch
commit_as coder a.txt
expect_deny "case1/coder-commits-tech-writer-pat" "$(push_with tech-writer origin HEAD:feat)" \
  '`tech-writer` remote' '`coder` role' 'push to the commits'"'"' own role'"'"'s remote'

# Case 2: the same commits to the coder remote -> allowed.
expect_allow "case2/coder-commits-coder-pat" "$(push_with coder origin HEAD:feat)"

# Case 3: the same commits to the architect remote -> allowed (exempt).
expect_allow "case3/coder-commits-architect-pat" "$(push_with architect origin HEAD:feat)"

# Case 4: mixed coder + tech-writer commits to the coder remote -> denied, message names both roles.
commit_as tw b.txt
expect_deny "case4/mixed-coder-pat" "$(push_with coder origin HEAD:feat)" \
  '`coder`' '`tech-writer`' 'separately' 'the remote is `coder`'
expect_deny "case4/mixed-tech-writer-pat" "$(push_with tech-writer origin HEAD:feat)" \
  '`coder`' '`tech-writer`' 'separately'
expect_allow "case4/mixed-architect-pat" "$(push_with architect origin HEAD:feat)"

# ---------------------------------------------------------------------------
# Case 5 (TOOL-CRED-16): every fail-open case.
# ---------------------------------------------------------------------------
# 5a. an unlisted (human) identity only -> allowed even to the wrong role's remote.
fresh_branch
commit_as human h.txt
expect_allow "case5a/human-identity-only" "$(push_with tech-writer origin HEAD:feat)"
# 5a'. per commit: a human commit is skipped, the coder commit beside it is still checked.
commit_as coder c.txt
expect_deny "case5a/human-plus-coder-wrong-pat" "$(push_with tech-writer origin HEAD:feat)" '`coder`'
expect_allow "case5a/human-plus-coder-own-pat" "$(push_with coder origin HEAD:feat)"

# 5b. --all / --mirror -> allowed.
fresh_branch
commit_as coder d.txt
expect_allow "case5b/all" "$(push_with tech-writer --all origin)"
expect_allow "case5b/mirror" "$(push_with tech-writer --mirror origin)"

# 5c/5d. a push whose repository or remote the guard cannot read never reaches this leg: the allowance check
# (TOOL-CRED-7) denies a global -C/--git-dir/--work-tree, a cd/pushd, a cwd that is not a repository, a url or path as
# remote, an unknown remote and a bare push before any commit is looked at.
expect_deny "case5c/dash-C" "git -C $REPO push tech-writer HEAD:feat" 'no `cd` and no global option'
expect_deny "case5c/cd-prefix" "cd $REPO && git push tech-writer HEAD:feat" 'no `cd` and no global option'
expect_deny "case5c/git-dir" "git --git-dir=$REPO/.git push tech-writer HEAD:feat" 'no `cd` and no global option'
expect_deny "case5c/work-tree" "git --work-tree=$REPO push tech-writer HEAD:feat" 'no `cd` and no global option'
expect_deny "case5c/pushd-prefix" "pushd $REPO && git push tech-writer HEAD:feat" 'no `cd` and no global option'
run_hook "$(push_with tech-writer origin HEAD:feat)" "$WORK_DIR"
case "$OUT" in *'"permissionDecision":"deny"'*) : ;; *) fail "case5c/cwd-not-a-repo: expected deny, got: [$OUT]" ;; esac
expect_deny "case5d/url-remote" "$(push_with tech-writer "$REMOTE" HEAD:feat)" 'provisioned role remote'
expect_deny "case5d/unknown-remote" "$(push_with tech-writer nosuchremote HEAD:feat)" 'provision-push-remotes.sh'
expect_deny "case5d/origin" "git push origin HEAD:feat" 'git push <role> HEAD:feat'
expect_deny "case5d/bare-push" "git push" 'git push <role> HEAD:<task-branch>'

# 5e. an empty commit set (nothing new relative to the remote-tracking refs) -> allowed.
git -C "$REPO" update-ref refs/remotes/origin/feat HEAD
expect_allow "case5e/empty-set" "$(push_with tech-writer origin HEAD:feat)"
git -C "$REPO" update-ref -d refs/remotes/origin/feat
git -C "$REPO" tag v0.0.1 master
expect_allow "case5e/tag-push" "$(push_with tech-writer origin v0.0.1)"

# 5f. the identities table missing or without a section 7 -> allowed.
mv "$REPO/.claude/project_params.md" "$WORK_DIR/params.bak"
expect_allow "case5f/table-missing" "$(push_with tech-writer origin HEAD:feat)"
printf '# no identities here\n' > "$REPO/.claude/project_params.md"
expect_allow "case5f/table-without-section-7" "$(push_with tech-writer origin HEAD:feat)"
mv "$WORK_DIR/params.bak" "$REPO/.claude/project_params.md"
expect_deny "case5f/table-restored" "$(push_with tech-writer origin HEAD:feat)" '`coder`'

# 5g. the remote names the role even when the shared agent.pat serves it (TOOL-CRED-14): no PAT-file exemption exists. A
# role remote provisioned only through agent.pat is checked like any other: coder commits to a `reviewer` remote are denied.
git -C "$REPO" remote add reviewer "http://reviewer@localhost:8929/grp/proj.git"
git -C "$REPO" config --add "credential.http://reviewer@localhost:8929.helper" ''
git -C "$REPO" config --add "credential.http://reviewer@localhost:8929.helper" "$HELPER_VALUE"
expect_deny "case5g/shared-pat-role-is-still-checked" "$(push_with reviewer origin HEAD:feat)" '`coder`'

# ---------------------------------------------------------------------------
# Case 6 (TOOL-CRED-19): each push shape whose commit set is not computed allows the push. The baseline just below
# proves the same commits are denied under tech-writer.pat in the plain form, so each allow is the shape's own
# fail-open and not an empty set.
# ---------------------------------------------------------------------------
expect_deny "case6/baseline" "$(push_with tech-writer origin HEAD:feat)" '`coder`'
# item 1: --all/--mirror are case 5b; the rest of the list.
expect_allow "case6/delete-long" "$(push_with tech-writer --delete origin feat)"
expect_allow "case6/delete-short" "$(push_with tech-writer -d origin feat)"
expect_allow "case6/tags" "$(push_with tech-writer --tags origin)"
expect_allow "case6/prune" "$(push_with tech-writer --prune origin HEAD:feat)"
# item 2: --repo= names no remote the guard can read, so the allowance check denies it (case 5d covers the other
# remote-less shapes).
expect_deny "case6/repo-equals" "$(push_with tech-writer --repo=origin HEAD:feat)" 'git push <role>'
# item 3: refspec shapes.
expect_allow "case6/colon-dst-refspec" "$(push_with tech-writer origin :feat)"
expect_allow "case6/dash-prefixed-source" "$(push_with tech-writer -- origin -weird:feat)"
expect_allow "case6/glob-source" "$(push_with tech-writer origin 'refs/heads/f*:feat')"
# item 4: a failing rev-list (an unknown source ref exits non-zero) allows; a failing or timed-out git call in the
# allowance check (-C, --git-dir, --work-tree, cd, pushd, an unreadable repository) is denied before this leg
# (case 5c, and tests/push-credential-guard.test.sh for the timeout).
expect_allow "case6/git-call-fails" "$(push_with tech-writer origin nosuchref:feat)"

# The table is read from the repository root, not the cwd.
mkdir -p "$REPO/sub/dir"
run_hook "$(push_with tech-writer origin HEAD:feat)" "$REPO/sub/dir"
case "$OUT" in
  *'"permissionDecision":"deny"'*) : ;;
  *) fail "table-from-root/subdirectory-cwd: expected deny, got: [$OUT]" ;;
esac

# The allowance check still comes first: not a role remote -> the allowance deny, not the ownership one.
expect_deny "allowance-first/origin" "git push origin HEAD:feat" 'not a push to a provisioned role remote'

# ---------------------------------------------------------------------------
# Normal flows of this repository stay allowed.
# ---------------------------------------------------------------------------
# A Coder merging origin/master into its branch after master moved (a Tech-Writer commit already on the remote) and
# pushing: the merge commit is the Coder's, the master commits are already on the remote.
fresh_branch
commit_as coder e.txt
git -C "$REPO" checkout -q master
commit_as tw f.txt
git -C "$REPO" push -q origin master
git -C "$REPO" fetch -q origin
git -C "$REPO" checkout -q feat
GIT_AUTHOR_NAME=scr-coder GIT_AUTHOR_EMAIL=scr-coder@scr.local GIT_COMMITTER_NAME=scr-coder GIT_COMMITTER_EMAIL=scr-coder@scr.local \
  git -C "$REPO" merge -q --no-edit origin/master
expect_allow "flow/coder-merge-origin-master" "$(push_with coder origin HEAD:feat)"
expect_deny "flow/coder-merge-origin-master-wrong-pat" "$(push_with tech-writer origin HEAD:feat)" '`coder`'

# A Tech-Writer pushing its fact commit with its own PAT.
git -C "$REPO" checkout -q -B docs origin/master
commit_as tw fact.md
expect_allow "flow/tech-writer-fact-commit" "$(push_with tech-writer origin HEAD:docs)"

# The Architect pushing a release branch holding several roles' commits with architect.pat.
git -C "$REPO" checkout -q -B release origin/master
commit_as coder r1.txt
commit_as tw r2.txt
commit_as arch r3.txt
expect_allow "flow/architect-release-commits" "$(push_with architect origin HEAD:release)"
expect_allow "flow/architect-release-tag" "$(push_with architect origin v0.0.1)"

# The Architect's own commits under architect.pat, and under a wrong PAT (denied: its role is architect).
git -C "$REPO" checkout -q -B archb origin/master
commit_as arch g.txt
expect_allow "flow/architect-own-commits" "$(push_with architect origin HEAD:archb)"
expect_deny "flow/architect-commits-coder-pat" "$(push_with coder origin HEAD:archb)" '`architect`'

# Wrapped forms are seen as well.
git -C "$REPO" checkout -q -B wrap origin/master
commit_as coder w.txt
expect_deny "wrapped/sh-c" "sh -c \"$(push_with tech-writer origin HEAD:wrap | sed 's/"/\\"/g')\"" '`coder`'

if [ "$FAILED" -ne 0 ]; then
  exit 1
fi

echo "OK: push-credential-guard.cjs commit-ownership leg denies a push whose commits' committer role differs from the role in the remote's url (single and mixed roles, the message naming the roles and the fix), exempts the architect remote only (a role served by the shared agent.pat is checked like any other), allows every case where the commit set or a role cannot be established (unlisted identity, --all/--mirror, empty set, tag, missing or section-less table, --delete/--tags/--prune, :dst/-prefixed/glob refspecs, a failing rev-list), lets the allowance check deny what it cannot read (-C/--git-dir/--work-tree/cd/pushd, a url, an unknown remote, --repo=, a bare push), reads the table from the repository root, and lets this repository's normal flows (a Coder merge of origin/master through a push-only remote with no tracking refs, a Tech-Writer fact commit, the Architect's release commits) through"
