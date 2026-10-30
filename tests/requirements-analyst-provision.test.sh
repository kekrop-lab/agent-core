#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for REQ-ANL-4: the Analyst's identity row is provisioned by the existing tooling
# (tooling/provision-identities.sh, WORKING TREE copy), and a project that selects `stack/requirements` and has no
# `analyst` row fails the provisioning check by naming the role. A local http.createServer stub plays GitLab (the
# method of tests/layer-role-provision.test.sh); the consumer's role set comes from its `# layers:` line and the
# vendored manifest of the real layer.
#
# Facts covered:
#   REQ-ANL-4  the identity table carries a row whose folded label is `analyst`; provision-identities creates the user,
#              the membership and the token of that row; without the row the check names the role and the run fails
#
# Lives at the repo root, outside every vendored layer, so it is never shipped to consumers.
# CI: job tests-core-curl (bash). Needs node, git, curl, bash. No network.
# Usage: bash tests/requirements-analyst-provision.test.sh
# Exit:  0 all cases pass (prints one OK line); 1 otherwise.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
TARGET="$REPO_ROOT/tooling/provision-identities.sh"

WORK_DIR="$(mktemp -d)"
SERVER_PID=""
cleanup() { [ -z "$SERVER_PID" ] || kill "$SERVER_PID" 2>/dev/null || true; rm -rf "$WORK_DIR"; }
trap cleanup EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2], got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "output lacks [$3]: $(printf '%s' "$2" | tail -n 12)" ;; esac; }

# A consumer repo: git-ignored secrets dir, the vendored manifest of the real layer, the identity table.
CONSUMER="$WORK_DIR/consumer"
mkdir -p "$CONSUMER/.claude/stack/requirements"
git -C "$CONSUMER" init -q
printf '/.claude/secrets/\n' > "$CONSUMER/.gitignore"
cp "$REPO_ROOT/stack/requirements/layer.json" "$CONSUMER/.claude/stack/requirements/layer.json"
printf '# instructions\n# layers: core,tooling,stack/docs,stack/requirements\n' > "$CONSUMER/.claude/instructions.yml"
write_params() {
  {
    printf '## 7. Agent identities\n\n| Role | GitLab username | Commit email | PAT file |\n|---|---|---|---|\n'
    printf '| Coder | `stub-coder` | `stub-coder@example.local` | `.claude/secrets/gitlab/coder.pat` |\n'
    for r in "$@"; do printf '%s\n' "$r"; done
    printf '\n## 8. Next\n'
  } > "$CONSUMER/.claude/project_params.md"
}
ROW_ANALYST='| Analyst | `stub-analyst` | `stub-analyst@example.local` | `.claude/secrets/gitlab/analyst.pat` |'

# Stub GitLab: every user is absent, every other write succeeds; every request is logged.
LOG="$WORK_DIR/requests.log"
: > "$LOG"
cat > "$WORK_DIR/stub.cjs" <<'JS'
const http = require('http'), fs = require('fs');
const [log, portFile] = process.argv.slice(2);
let next = 100;
http.createServer((req, res) => {
  const p = req.url.split('?')[0];
  fs.appendFileSync(log, req.method + ' ' + p + '\n');
  req.resume();
  req.on('end', () => {
    const send = (c, b) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(b); };
    if (req.method === 'GET' && p === '/api/v4/user') return send(200, '{"id":1,"is_admin":true}');
    if (req.method === 'GET' && p === '/api/v4/users') return send(200, '[]');
    if (req.method === 'POST' && p === '/api/v4/users') return send(201, '{"id":' + (next++) + '}');
    if (req.method === 'GET' && p.indexOf('/members/') > 0) return send(404, '{}');
    if (req.method === 'POST' && p.endsWith('/members')) return send(201, '{}');
    if (req.method === 'POST' && p.endsWith('/personal_access_tokens')) return send(201, '{"token":"glpat-stub"}');
    send(404, '{}');
  });
}).listen(0, '127.0.0.1', function () { fs.writeFileSync(portFile, String(this.address().port)); });
JS
node "$WORK_DIR/stub.cjs" "$LOG" "$WORK_DIR/port" &
SERVER_PID=$!
for _ in $(seq 1 50); do [ -s "$WORK_DIR/port" ] && break; sleep 0.1; done
[ -s "$WORK_DIR/port" ] || { echo "ERROR: stub GitLab did not start" >&2; exit 1; }
PORT="$(cat "$WORK_DIR/port")"

run_script() {
  : > "$LOG"
  rm -rf "$CONSUMER/.claude/secrets"
  RC=0
  GITLAB_ADMIN_TOKEN=stub-admin bash "$TARGET" --project 7 --host "http://127.0.0.1:$PORT" --repo-root "$CONSUMER" >"$WORK_DIR/stdout" 2>"$WORK_DIR/stderr" || RC=$?
  OUT="$(cat "$WORK_DIR/stdout")"
  ERR="$(cat "$WORK_DIR/stderr")"
}
user_posts() { grep -c '^POST /api/v4/users$' "$LOG" || true; }
pat() { [ -s "$CONSUMER/.claude/secrets/gitlab/$1.pat" ] && echo yes || echo no; }

# ---- A: the project selects the layer and has no analyst row: the run fails and names the role ------------------
write_params
run_script
assert_eq "REQ-ANL-4 no analyst row: the run fails" "1" "$RC"
assert_has "REQ-ANL-4 the missing row is reported on stderr naming the role" "$ERR" "layer role 'analyst' has no row"
assert_has "REQ-ANL-4 and counted as a failed identity" "$OUT" "1 failed"

# ---- B: the row is there: user, membership and token ----------------------------------------------------------------
write_params "$ROW_ANALYST"
run_script
assert_eq "REQ-ANL-4 with the row the run is green" "0" "$RC"
assert_eq "REQ-ANL-4 the core row and the analyst row each get a user" "2" "$(user_posts)"
assert_eq "REQ-ANL-4 the analyst gets analyst.pat" "yes" "$(pat analyst)"
assert_has "REQ-ANL-4 its user is created" "$OUT" "created: user stub-analyst"
assert_has "REQ-ANL-4 and added as a project member" "$OUT" "added as project member"
write_params "$(printf '%s' "$ROW_ANALYST" | sed 's/| Analyst |/| ANALYST |/')"
run_script
assert_eq "REQ-ANL-4 the label is matched folded: an upper-case row is the same role" "0" "$RC"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: provision-identities provisions the Analyst's row (user, membership, token) and flags a missing analyst row by name (REQ-ANL-4)"
