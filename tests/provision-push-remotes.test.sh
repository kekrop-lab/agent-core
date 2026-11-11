#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/credentials.md): TOOL-CRED-5 (the provisioning script writes each role's push
# remote and credential section into the repository-local config once per clone: a remote per role with a PAT file or
# the shared agent.pat, url scheme/host/port/path from origin with the role as user and no fetch refspec, the empty
# reset then the by-user helper; a re-run converges and duplicates nothing; a remote held by a different url is
# refused with nothing written for it).
# ---------------------------------------------------------------------------
# Oracle for tooling/provision-push-remotes.sh (Task #1042). Every case runs the REAL script against a SCRATCH
# repository (OS temp dir) with a project_params.md identities table and a scratch secrets directory named through
# MCP_GITLAB_SECRETS_DIR; nothing outside the temp dir is touched. No network.
#
# Usage: sh tests/provision-push-remotes.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
PROVISION="$REPO_ROOT/tooling/provision-push-remotes.sh"
HELPER="$(CDPATH= cd -- "$REPO_ROOT/tooling" && pwd)/git-credential-agent.sh"

[ -f "$PROVISION" ] || { echo "ERROR: script not found at $PROVISION" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git is required" >&2; exit 1; }

WORK_DIR=$(mktemp -d)
trap 'rm -rf "$WORK_DIR"' EXIT

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

PARAMS_TEXT='# Params

<!-- id: agent-identities -->
## 7. Agent identities

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `scr-coder` | `scr-coder@scr.local` | `.claude/secrets/gitlab/coder.pat` |
| Tech-Writer | `scr-techwriter` | `scr-techwriter@scr.local` | `.claude/secrets/gitlab/tech-writer.pat` |

* **Architect:** `scr-architect` / `scr-architect@scr.local`, PAT `.claude/secrets/gitlab/architect.pat`.

## 8. Next
'

# new_repo <name> <origin-url>: a scratch main checkout with the identities table; prints its path.
new_repo() {
  r="$WORK_DIR/$1"
  mkdir -p "$r/.claude"
  git init -q "$r"
  git -C "$r" remote add origin "$2"
  printf '%s' "$PARAMS_TEXT" > "$r/.claude/project_params.md"
  printf '%s' "$r"
}

# run_in <repo> <secrets-dir>: runs the script there, output in $OUT, status in $RC.
OUT=""
RC=0
run_in() {
  RC=0
  OUT=$(cd "$1" && MCP_GITLAB_SECRETS_DIR="$2" sh "$PROVISION" 2>&1) || RC=$?
}

cfg_all() { # <repo> <key>
  git -C "$1" config --local --get-all "$2" 2>/dev/null || true
}

# ---------------------------------------------------------------------------
# Case 1: coder.pat, tech-writer via the shared agent.pat, architect via agent.pat; origin on a local http port.
# ---------------------------------------------------------------------------
SEC1="$WORK_DIR/sec1"
mkdir -p "$SEC1"
printf 'tok-coder\n' > "$SEC1/coder.pat"
printf 'tok-agent\n' > "$SEC1/agent.pat"
R1=$(new_repo r1 "http://localhost:8929/grp/proj.git")
run_in "$R1" "$SEC1"
[ "$RC" -eq 0 ] || fail "case1: expected exit 0, got $RC: $OUT"
for role in coder tech-writer architect; do
  [ "$(git -C "$R1" config --local --get "remote.$role.url")" = "http://$role@localhost:8929/grp/proj.git" ] \
    || fail "case1/$role: remote url is [$(git -C "$R1" config --local --get "remote.$role.url" || true)]"
  [ -z "$(git -C "$R1" config --local --get-all "remote.$role.fetch" || true)" ] || fail "case1/$role: a fetch refspec was written (push-only remote)"
  want=$(printf '\n!"%s" "localhost:8929" --by-user "%s"' "$HELPER" "$(CDPATH= cd -- "$SEC1" && pwd)")
  [ "$(cfg_all "$R1" "credential.http://$role@localhost:8929.helper")" = "$want" ] \
    || fail "case1/$role: credential section is not [reset, by-user helper]: [$(cfg_all "$R1" "credential.http://$role@localhost:8929.helper")]"
done
case "$OUT" in *tok-coder* | *tok-agent*) fail "case1: the output printed a token" ;; esac
case "$OUT" in *"wrote  remote coder"*) : ;; *) fail "case1: the output does not name the remote it wrote: $OUT" ;; esac

# Idempotent: a second run leaves .git/config byte for byte as it was.
cp "$R1/.git/config" "$WORK_DIR/config.before"
run_in "$R1" "$SEC1"
[ "$RC" -eq 0 ] || fail "case1/rerun: expected exit 0, got $RC: $OUT"
cmp -s "$R1/.git/config" "$WORK_DIR/config.before" || fail "case1/rerun: .git/config changed on a re-run"
case "$OUT" in *"wrote "*) fail "case1/rerun: the re-run claims it wrote something: $OUT" ;; esac

# A drifted credential section is converged back, with no entry duplicated.
git -C "$R1" config --local --unset-all "credential.http://coder@localhost:8929.helper"
git -C "$R1" config --local --add "credential.http://coder@localhost:8929.helper" '!wrong'
run_in "$R1" "$SEC1"
# git rewrites the section at the end of the file, so the text may be reordered: compare the sorted lines (same
# entries, none duplicated).
sort "$R1/.git/config" > "$WORK_DIR/config.after.sorted"
sort "$WORK_DIR/config.before" > "$WORK_DIR/config.before.sorted"
cmp -s "$WORK_DIR/config.after.sorted" "$WORK_DIR/config.before.sorted" || fail "case1/drift: the drifted section was not converged back to the same entries"

# ---------------------------------------------------------------------------
# Case 2: only coder.pat exists (no agent.pat) -> only coder is provisioned; https origin with userinfo and a port.
# ---------------------------------------------------------------------------
SEC2="$WORK_DIR/sec2"
mkdir -p "$SEC2"
printf 'tok-coder\n' > "$SEC2/coder.pat"
R2=$(new_repo r2 "https://someone@gl.example.com:8443/a/b")
run_in "$R2" "$SEC2"
[ "$RC" -eq 0 ] || fail "case2: expected exit 0, got $RC: $OUT"
[ "$(git -C "$R2" config --local --get remote.coder.url)" = "https://coder@gl.example.com:8443/a/b" ] \
  || fail "case2: coder url is [$(git -C "$R2" config --local --get remote.coder.url || true)] (scheme, port and path must come from origin, its userinfo dropped)"
[ -n "$(cfg_all "$R2" "credential.https://coder@gl.example.com:8443.helper")" ] || fail "case2: no credential section for https://coder@gl.example.com:8443"
[ -z "$(git -C "$R2" config --local --get remote.tech-writer.url || true)" ] || fail "case2: tech-writer has no PAT file and must not get a remote"
[ -z "$(git -C "$R2" config --local --get remote.architect.url || true)" ] || fail "case2: architect has no PAT file and must not get a remote"

# ---------------------------------------------------------------------------
# Case 3: a remote name already held by a different url -> refused (exit 1), nothing written for it, the rest done.
# ---------------------------------------------------------------------------
R3=$(new_repo r3 "http://localhost:8929/grp/proj.git")
git -C "$R3" remote add tech-writer "http://elsewhere.example.com/other.git"
run_in "$R3" "$SEC1"
[ "$RC" -ne 0 ] || fail "case3: expected a non-zero exit for the conflicting remote"
case "$OUT" in *"remote 'tech-writer' already exists with a different url"*) : ;; *) fail "case3: the refusal does not name the remote: $OUT" ;; esac
[ "$(git -C "$R3" config --local --get remote.tech-writer.url)" = "http://elsewhere.example.com/other.git" ] \
  || fail "case3: the conflicting remote's url was changed"
[ -z "$(cfg_all "$R3" "credential.http://tech-writer@localhost:8929.helper")" ] || fail "case3: a credential section was written for the refused remote"
[ "$(git -C "$R3" config --local --get remote.coder.url)" = "http://coder@localhost:8929/grp/proj.git" ] || fail "case3: coder was not provisioned beside the refused remote"

# ---------------------------------------------------------------------------
# Case 4: refusals - a linked worktree, a non-http origin, a missing secrets directory.
# ---------------------------------------------------------------------------
R4=$(new_repo r4 "http://localhost:8929/grp/proj.git")
git -C "$R4" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m init
git -C "$R4" worktree add -q "$WORK_DIR/r4-wt" -b side
run_in "$WORK_DIR/r4-wt" "$SEC1"
[ "$RC" -ne 0 ] || fail "case4/worktree: expected a refusal from a linked worktree"
case "$OUT" in *"main checkout"*) : ;; *) fail "case4/worktree: the refusal does not say to use the main checkout: $OUT" ;; esac
[ -z "$(git -C "$R4" config --local --get remote.coder.url || true)" ] || fail "case4/worktree: something was written from a worktree"

R5=$(new_repo r5 "git@gl.example.com:grp/proj.git")
run_in "$R5" "$SEC1"
[ "$RC" -ne 0 ] || fail "case4/ssh-origin: expected a refusal for a non-http origin"

run_in "$R4" "$WORK_DIR/no-such-dir"
[ "$RC" -ne 0 ] || fail "case4/no-secrets-dir: expected a refusal for a missing secrets directory"

# ---------------------------------------------------------------------------
# Case 5: a path or host that `sh -c` would expand inside the helper's double quotes is refused, nothing written.
# ---------------------------------------------------------------------------
refused_nothing_written() { # <label> <repo> <secrets-dir> <expected-substring>
  run_in "$2" "$3"
  [ "$RC" -ne 0 ] || fail "case5/$1: expected a non-zero exit"
  case "$OUT" in *"$4"*) : ;; *) fail "case5/$1: the refusal lacks [$4]: $OUT" ;; esac
  [ -z "$(git -C "$2" config --local --get remote.coder.url || true)" ] || fail "case5/$1: a remote was written"
  [ -z "$(git -C "$2" config --local --get-regexp '^credential\.' || true)" ] || fail "case5/$1: a credential section was written"
}
for bad in 'dollar$1' 'back`tick' 'dq"quote'; do
  SEC5="$WORK_DIR/sec5-$bad"
  mkdir -p "$SEC5" 2>/dev/null || continue # a filesystem that cannot hold the name cannot hit the case either
  printf 'tok-coder\n' > "$SEC5/coder.pat"
  R5=$(new_repo "r5-$(printf '%s' "$bad" | tr -c 'A-Za-z0-9\n' '_')" "http://localhost:8929/grp/proj.git")
  refused_nothing_written "secrets-dir-$bad" "$R5" "$SEC5" 'refusing a secrets directory or helper path'
done
for badorigin in 'http://bad$host/x.git' 'http://local`host/x.git' 'http://localhost:80a/x.git' 'http://localhost:/x.git' 'http://a:1:2/x.git' 'http://lo calhost/x.git'; do
  R6=$(new_repo "r6-$(printf '%s' "$badorigin" | tr -c 'A-Za-z0-9\n' '_')" "$badorigin") || continue
  refused_nothing_written "origin-$badorigin" "$R6" "$SEC1" "origin"
done
# A forward-slash Windows-style path and a plain host with a port stay accepted (case 1 ran from such a path already).

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: provision-push-remotes.sh writes a push-only remote per role with a PAT file or the shared agent.pat (url scheme, host, port and path from origin with the role as user, origin's userinfo dropped) and the empty-reset plus by-user helper credential section, converges a re-run and a drifted section without duplicating or touching an unchanged config, refuses a remote name held by a different url while provisioning the rest, and refuses a linked worktree, a non-http origin and a missing secrets directory"
