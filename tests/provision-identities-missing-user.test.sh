#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Targets tooling/provision-identities.sh (WORKING TREE copy). Covers fact VEN-PROV-2: the script
# creates the missing user, membership and token per role (Task #786: an empty user lookup `[]` used to
# abort the script silently because grep exits 1 under set -e/pipefail, so the create path was
# unreachable).
# Also covers VEN-PROV-10 (Task #790): a 201 without `id` exits non-zero with a stderr line naming it.
# Lives at the repo root, outside every vendored layer, so it is never shipped to consumers.
# CI: job provision-identities-test (bash). Needs node, git, curl, bash. No network:
# a local http.createServer stub plays GitLab.
# Usage: bash tests/provision-identities-missing-user.test.sh
# Exit:  0 all cases pass (prints one OK line); 1 otherwise.
# ---------------------------------------------------------------------------
# Execution-evidence marker: see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
# PROVISION_SCRIPT lets a mutation check point the test at a deliberately broken copy.
TARGET="${PROVISION_SCRIPT:-$REPO_ROOT/tooling/provision-identities.sh}"
WORK_DIR="$(mktemp -d)"
SERVER_PID=""
cleanup() { [ -z "$SERVER_PID" ] || kill "$SERVER_PID" 2>/dev/null || true; rm -rf "$WORK_DIR"; }
trap cleanup EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }

# Consumer repo: git-ignored secrets dir and a params file with exactly one role row.
CONSUMER="$WORK_DIR/consumer"
mkdir -p "$CONSUMER/.claude"
git -C "$CONSUMER" init -q
printf '/.claude/secrets/\n' > "$CONSUMER/.gitignore"
cat > "$CONSUMER/.claude/project_params.md" <<'PARAMS'
## 7. Agent identities

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `stub-coder` | `stub-coder@example.local` | `.claude/secrets/gitlab/coder.pat` |

## 8. Next
PARAMS

# Stub GitLab: the user lookup returns [] (the user does not exist); every request is logged.
LOG="$WORK_DIR/requests.log"
: > "$LOG"
cat > "$WORK_DIR/stub.cjs" <<'JS'
const http = require('http'), fs = require('fs');
// userBody: when this file exists its content is the 201 body of POST /users (default carries id 42).
// meBody / tokenBody: likewise override the GET /user and the token-mint answers.
const [log, portFile, userBody, meBody, tokenBody] = process.argv.slice(2);
http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  fs.appendFileSync(log, req.method + ' ' + p + '\n');
  req.resume();
  req.on('end', () => {
    const send = (c, b) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(b); };
    if (req.method === 'GET' && p === '/api/v4/user') return send(200, fs.existsSync(meBody) ? fs.readFileSync(meBody, 'utf8') : '{"id":1,"is_admin":true}');
    if (req.method === 'GET' && p === '/api/v4/users') return send(200, '[]');
    if (req.method === 'POST' && p === '/api/v4/users') return send(201, fs.existsSync(userBody) ? fs.readFileSync(userBody, 'utf8') : '{"id":42}');
    if (req.method === 'GET' && p.indexOf('/members/') > 0) return send(404, '{}');
    if (req.method === 'POST' && p.endsWith('/members')) return send(201, '{}');
    if (req.method === 'POST' && p.endsWith('/personal_access_tokens')) return send(201, fs.existsSync(tokenBody) ? fs.readFileSync(tokenBody, 'utf8') : '{"token":"glpat-stub"}');
    send(404, '{}');
  });
}).listen(0, '127.0.0.1', function () { fs.writeFileSync(portFile, String(this.address().port)); });
JS
node "$WORK_DIR/stub.cjs" "$LOG" "$WORK_DIR/port" "$WORK_DIR/user_body" "$WORK_DIR/me_body" "$WORK_DIR/token_body" &
SERVER_PID=$!
for _ in $(seq 1 50); do [ -s "$WORK_DIR/port" ] && break; sleep 0.1; done
[ -s "$WORK_DIR/port" ] || { echo "ERROR: stub GitLab did not start" >&2; exit 1; }
PORT="$(cat "$WORK_DIR/port")"

set +e
OUT="$(GITLAB_ADMIN_TOKEN=stub-admin bash "$TARGET" --project 7 --host "http://127.0.0.1:$PORT" \
  --repo-root "$CONSUMER" 2>&1)"
RC=$?
set -e
REQS="$(cat "$LOG")"

[ "$RC" -eq 0 ] || fail "VEN-PROV-2 exit" "exit code $RC (want 0); output: $OUT"
for want in "POST /api/v4/users" "POST /api/v4/projects/7/members" "POST /api/v4/users/42/personal_access_tokens"; do
  printf '%s\n' "$REQS" | grep -Fxq "$want" || fail "VEN-PROV-2 request" "no '$want' request; saw: $REQS"
done
[ -s "$CONSUMER/.claude/secrets/gitlab/coder.pat" ] || fail "VEN-PROV-2 pat" "PAT file was not written"

# VEN-PROV-10: a 201 from POST /users whose body lacks `id` must fail loudly (non-zero exit, stderr line
# naming the missing user id), never exit silently and never go on with an empty id.
printf '{"username":"stub-coder"}' > "$WORK_DIR/user_body"
rm -rf "$CONSUMER/.claude/secrets"
: > "$LOG"
set +e
ERR="$(GITLAB_ADMIN_TOKEN=stub-admin bash "$TARGET" --project 7 --host "http://127.0.0.1:$PORT" \
  --repo-root "$CONSUMER" 2>&1 >/dev/null)"
RC=$?
set -e
[ "$RC" -ne 0 ] || fail "VEN-PROV-10 exit" "exit code 0 on a 201 without id (want non-zero)"
printf '%s\n' "$ERR" | grep -qi 'missing user id' || fail "VEN-PROV-10 stderr" "no stderr line naming the missing user id; stderr: '$ERR'"
! grep -Eq '/users//|/users/$' "$LOG" || fail "VEN-PROV-10 empty id" "continued with an empty user id; saw: $(cat "$LOG")"

# Runs the script against the stub; sets RC, ERR (stderr only) and OUT (stdout only).
run_script() {
  : > "$LOG"
  rm -rf "$CONSUMER/.claude/secrets"
  set +e
  ERR="$(GITLAB_ADMIN_TOKEN=stub-admin bash "$TARGET" --project 7 --host "http://127.0.0.1:$PORT" \
    --repo-root "$CONSUMER" 2>&1 >"$WORK_DIR/stdout")"
  RC=$?
  set -e
  OUT="$(cat "$WORK_DIR/stdout")"
}
reset_stub() { rm -f "$WORK_DIR/user_body" "$WORK_DIR/me_body" "$WORK_DIR/token_body"; }

# VEN-PROV-10: a token-mint answer whose body lacks `token` must fail loudly
# (non-zero exit, stderr line naming the missing 'token' field) and must not write a PAT file.
reset_stub
printf '{"id":9}' > "$WORK_DIR/token_body"
run_script
[ "$RC" -ne 0 ] || fail "VEN-PROV-10 token exit" "exit code 0 on a token response without 'token'"
printf '%s\n' "$ERR" | grep -q "no readable 'token' field" || fail "VEN-PROV-10 token stderr" "no stderr line naming the missing token; stderr: '$ERR'"
[ ! -e "$CONSUMER/.claude/secrets/gitlab/coder.pat" ] || fail "VEN-PROV-10 token pat" "PAT file written without a token"

# VEN-PROV-10 + VEN-PROV-3: GET /user answering 200 without `is_admin` (what GitLab sends a non-admin)
# is the designed manual-recipe outcome: exit 0, recipe on stdout, no user created, never a silent exit.
reset_stub
printf '{"id":1}' > "$WORK_DIR/me_body"
run_script
[ "$RC" -eq 0 ] || fail "VEN-PROV-3 non-admin exit" "exit code $RC (want 0, the manual recipe); stderr: '$ERR'"
printf '%s\n' "$OUT" | grep -q 'not an instance-administrator token' || fail "VEN-PROV-3 non-admin output" "recipe notice missing; stdout: '$OUT'"
! grep -Fxq "POST /api/v4/users" "$LOG" || fail "VEN-PROV-3 non-admin request" "created a user without admin rights"

# VEN-PROV-10: an Architect line whose two-line window has no backtick span must reach the stderr
# WARNING and skip that identity (the execution roles unaffected), not abort silently.
reset_stub
cp "$CONSUMER/.claude/project_params.md" "$WORK_DIR/params.bak"
cat > "$CONSUMER/.claude/project_params.md" <<'PARAMS'
## 7. Agent identities

**Architect** identity: none written here
(second line, also without a value)

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `stub-coder` | `stub-coder@example.local` | `.claude/secrets/gitlab/coder.pat` |

## 8. Next
PARAMS
run_script
[ "$RC" -eq 0 ] || fail "VEN-PROV-10 architect exit" "exit code $RC (want 0, warn and skip); stderr: '$ERR'"
printf '%s\n' "$ERR" | grep -q 'Architect identity will be skipped' || fail "VEN-PROV-10 architect stderr" "no WARNING naming the skipped Architect identity; stderr: '$ERR'"
cp "$WORK_DIR/params.bak" "$CONSUMER/.claude/project_params.md"
reset_stub

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  exit 1
fi
echo "OK: VEN-PROV-2 — provision-identities.sh creates the missing user, membership and token (exit 0) when the user lookup returns []; VEN-PROV-10 - a 201 without id, a token response without token and an Architect line without values fail loudly; VEN-PROV-3 - a non-admin /user answer yields the recipe"
