#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/credentials.md): TOOL-CRED-4 (a role pushes with `git push <role> HEAD:<branch>`, plain
# unless its prompt says intermediate push - the plain push is what runs here - to a role remote, carrying no -c; git sends the url's user to the helper, which reads that role's PAT), TOOL-CRED-5 (the
# provisioning script writes that routing once per clone) and TOOL-CRED-6 (the credential routing is persistent
# configuration, so a linked worktree needs nothing of its own); docs/tooling/vendored-scripts.md: TLS-7 (the helper's
# by-user mode answers from the username= line git sends).
# ---------------------------------------------------------------------------
# End-to-end oracle of Task #1042: a REAL `git push <role> HEAD:<branch>` from a LINKED WORKTREE of a scratch repository
# to a local fake HTTP server that answers 401 Basic and records what git sends (tests/fixtures/push-by-role-remote/
# auth-recorder.cjs). The scratch repository is provisioned by the REAL tooling/provision-push-remotes.sh. A fake
# GLOBAL credential helper (isolated global config, no system config) answers a marker token for everything: it stands for
# the human's Git Credential Manager. The server must record `user=<role> pass=<that role's PAT>` for a role push and never
# the marker; a push through `origin` or through a role remote nobody provisioned must never send a role PAT.
#
# The provisioning script under test can be replaced with PUSH_BY_ROLE_REMOTE_PROVISION=<path> (the script finds the
# credential helper next to itself): the way the test is shown red against the pre-change helper.
#
# Usage: sh tests/push-by-role-remote.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
PROVISION="${PUSH_BY_ROLE_REMOTE_PROVISION:-$REPO_ROOT/tooling/provision-push-remotes.sh}"
RECORDER="$SCRIPT_DIR/fixtures/push-by-role-remote/auth-recorder.cjs"

[ -f "$PROVISION" ] || { echo "ERROR: provisioning script not found at $PROVISION" >&2; exit 1; }
[ -f "$RECORDER" ] || { echo "ERROR: recorder fixture not found at $RECORDER" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git is required" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node is required" >&2; exit 1; }

WORK_DIR=$(mktemp -d)
RECORDER_PID=""
cleanup() {
  [ -n "$RECORDER_PID" ] && kill "$RECORDER_PID" 2>/dev/null || true
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

FAILED=0
fail() {
  echo "FAIL: $1" >&2
  FAILED=1
}

# The fake server, on an OS-assigned port.
LOG="$WORK_DIR/requests.log"
: > "$LOG"
SERVER_OUT="$WORK_DIR/server.out"
node "$RECORDER" "$LOG" > "$SERVER_OUT" 2>&1 &
RECORDER_PID=$!
PORT=""
i=0
while [ "$i" -lt 30 ]; do
  PORT=$(sed -n 's/^LISTENING //p' "$SERVER_OUT" 2>/dev/null | head -n1)
  [ -n "$PORT" ] && break
  i=$((i + 1))
  sleep 1
done
[ -n "$PORT" ] || { echo "ERROR: the recorder did not report a port: $(cat "$SERVER_OUT")" >&2; exit 1; }

# The human's global credential manager, stood in by a helper answering a marker for any request. Isolated: this global
# file only, and no system config (Git for Windows ships Git Credential Manager there).
MARKER="MARKER-human-gcm-token"
GLOBAL_CFG="$WORK_DIR/global.gitconfig"
# The helper is a script file: a `;` inside a gitconfig value would start a comment.
FAKE_GCM="$WORK_DIR/fake-gcm.sh"
printf '#!/bin/sh\nif [ "$1" = get ]; then\n  echo username=gcm-human\n  echo password=%s\nfi\n' "$MARKER" > "$FAKE_GCM"
cat > "$GLOBAL_CFG" <<EOF
[credential]
	helper = !sh "$FAKE_GCM"
EOF
GIT_CONFIG_GLOBAL="$GLOBAL_CFG"
GIT_CONFIG_NOSYSTEM=1
GIT_TERMINAL_PROMPT=0
export GIT_CONFIG_GLOBAL GIT_CONFIG_NOSYSTEM GIT_TERMINAL_PROMPT

# The scratch main checkout, its identities table and secrets directory.
REPO="$WORK_DIR/repo"
SECRETS="$WORK_DIR/pats"
mkdir -p "$REPO/.claude" "$SECRETS"
git init -q -b main "$REPO"
git -C "$REPO" remote add origin "http://127.0.0.1:$PORT/grp/proj.git"
cat > "$REPO/.claude/project_params.md" <<'EOF'
# Params

<!-- id: agent-identities -->
## 7. Agent identities

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `scr-coder` | `scr-coder@scr.local` | `.claude/secrets/gitlab/coder.pat` |
| Tech-Writer | `scr-techwriter` | `scr-techwriter@scr.local` | `.claude/secrets/gitlab/tech-writer.pat` |

* **Architect:** `scr-architect` / `scr-architect@scr.local`, PAT `.claude/secrets/gitlab/architect.pat`.

## 8. Next
EOF
PAT_CODER="pat-coder-0001"
PAT_AGENT="pat-agent-shared-0002"
PAT_ANALYST="pat-analyst-0003"
printf '%s\n' "$PAT_CODER" > "$SECRETS/coder.pat"
printf '%s\n' "$PAT_AGENT" > "$SECRETS/agent.pat" # tech-writer and architect have no own file: the shared fallback
printf '%s\n' "$PAT_ANALYST" > "$SECRETS/analyst.pat" # a role nobody provisioned (not in the table)

git -C "$REPO" -c user.name=t -c user.email=t@example.com commit -q --allow-empty -m "scratch commit"
if ! (cd "$REPO" && MCP_GITLAB_SECRETS_DIR="$SECRETS" sh "$PROVISION" > "$WORK_DIR/provision.out" 2>&1); then
  fail "provisioning failed: $(cat "$WORK_DIR/provision.out")"
fi

# A role remote nobody provisioned: a url with a role user and NO credential section (the #448 hole), its PAT file exists.
git -C "$REPO" remote add analyst "http://analyst@127.0.0.1:$PORT/grp/proj.git"

# The pushes run from a LINKED worktree: it shares the main checkout's .git/config and needs nothing of its own.
WT="$WORK_DIR/wt"
git -C "$REPO" worktree add -q "$WT" -b probe

# push_from_worktree <remote>: one plain `git push <remote> HEAD:<branch>` with no -c; the fake server never grants
# access, so a failing exit is expected. $LOG then holds exactly what git sent for this one push.
push_from_worktree() {
  : > "$LOG"
  git -C "$WT" push "$1" HEAD:refs/heads/probe > "$WORK_DIR/push.out" 2>&1 || true
}

# Role pushes: the recorded credential is the role's own PAT under the role's own user, never the marker.
push_from_worktree coder
grep -qx "user=coder pass=$PAT_CODER" "$LOG" || fail "push coder: the server did not record user=coder with coder's PAT; recorded: [$(cat "$LOG")] push said: [$(cat "$WORK_DIR/push.out")]"
if grep -qF "$MARKER" "$LOG"; then fail "push coder: the human's marker credential reached the server: [$(cat "$LOG")]"; fi

push_from_worktree tech-writer
grep -qx "user=tech-writer pass=$PAT_AGENT" "$LOG" || fail "push tech-writer: the server did not record user=tech-writer with the shared agent.pat; recorded: [$(cat "$LOG")]"
if grep -qF "$MARKER" "$LOG"; then fail "push tech-writer: the marker credential reached the server: [$(cat "$LOG")]"; fi

# origin: no role routing, the global helper answers; no role PAT is ever sent.
push_from_worktree origin
grep -qF "pass=$MARKER" "$LOG" || fail "push origin: expected the global helper's marker to be what git sent (the baseline); recorded: [$(cat "$LOG")]"
for token in "$PAT_CODER" "$PAT_AGENT" "$PAT_ANALYST"; do
  if grep -qF "$token" "$LOG"; then fail "push origin: a role PAT reached the server: [$(cat "$LOG")]"; fi
done

# An unprovisioned role remote: the global helper answers (what the push guard denies); the role's PAT is never sent.
push_from_worktree analyst
grep -qF "pass=$MARKER" "$LOG" || fail "push analyst (unprovisioned): expected the global helper's marker; recorded: [$(cat "$LOG")]"
for token in "$PAT_CODER" "$PAT_AGENT" "$PAT_ANALYST"; do
  if grep -qF "$token" "$LOG"; then fail "push analyst (unprovisioned): a role PAT reached the server: [$(cat "$LOG")]"; fi
done

# The PATs appear in no push output either.
for token in "$PAT_CODER" "$PAT_AGENT" "$PAT_ANALYST"; do
  if grep -qF "$token" "$WORK_DIR/push.out" "$WORK_DIR/provision.out"; then fail "a PAT was printed in push or provisioning output"; fi
done

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: a real git push <role> HEAD:<branch> from a linked worktree of a provisioned scratch repository sends user=<role> with that role's own PAT (its own file, or the shared agent.pat) to a local 401-Basic server and never the global credential manager's marker, while a push through origin or through an unprovisioned role remote sends no role PAT"
