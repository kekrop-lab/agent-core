#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Targets tooling/provision-identities.sh (WORKING TREE copy) and the roles a selected layer ships. A local
# http.createServer stub plays GitLab (the method of tests/provision-identities-missing-user.test.sh); the
# project's role set comes from its `# layers:` line and the vendored manifests (tests/lib/layer-role-runtime-fixture.sh).
#
# Facts covered:
#   MCP-LROLE-12  every row of the section 7 table gets its user, membership and token whatever its first cell
#                 says (a free label such as "Coder (backend)" included); a role of the selected layers is
#                 matched to its row by the folded label (lower-cased, spaces to hyphens) and, with no row, is
#                 reported on stderr by name and counted as a failed identity (non-zero exit)
#   MCP-LROLE-13  provision-tracker creates the same labels whatever the project's role set
#   VEN-PROV-2    the per-role provisioning is unchanged for the core roles (user, membership, token, idempotent
#                 per user), and a project without layer roles gets exactly the output it got before
#
# Lives at the repo root, outside every vendored layer, so it is never shipped to consumers.
# CI: job tests-core-curl (bash). Needs node, git, curl, bash. No network.
# Usage: bash tests/layer-role-provision.test.sh
# Exit:  0 all cases pass (prints one OK line); 1 otherwise.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
TARGET="$REPO_ROOT/tooling/provision-identities.sh"
. "$SCRIPT_DIR/lib/layer-role-fixture.sh"
. "$SCRIPT_DIR/lib/layer-role-runtime-fixture.sh"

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
assert_lacks() { case "$2" in *"$3"*) fail "$1" "output has [$3]: $(printf '%s' "$2" | tail -n 12)" ;; *) ;; esac; }

# A consumer repo: git-ignored secrets dir, the vendored manifests of two layers, the identity table.
CONSUMER="$WORK_DIR/consumer"
mkdir -p "$CONSUMER/.claude"
git -C "$CONSUMER" init -q
printf '/.claude/secrets/\n' > "$CONSUMER/.gitignore"
rt_layers "$CONSUMER/.claude"
set_layers() { printf '# instructions\n# layers: %s\n' "$1" > "$CONSUMER/.claude/instructions.yml"; }
# write_params <extra rows...>: the table always holds the Coder row.
write_params() {
  {
    printf '## 7. Agent identities\n\n| Role | GitLab username | Commit email | PAT file |\n|---|---|---|---|\n'
    printf '| Coder | `stub-coder` | `stub-coder@example.local` | `.claude/secrets/gitlab/coder.pat` |\n'
    for r in "$@"; do printf '%s\n' "$r"; done
    printf '\n## 8. Next\n'
  } > "$CONSUMER/.claude/project_params.md"
}
ROW_SCRIBE='| Scribe | `stub-scribe` | `stub-scribe@example.local` | `.claude/secrets/gitlab/scribe.pat` |'
ROW_LURKER='| Lurker | `stub-lurker` | `stub-lurker@example.local` | `.claude/secrets/gitlab/lurker.pat` |'
ROW_GHOST='| Ghost | `stub-ghost` | `stub-ghost@example.local` | `.claude/secrets/gitlab/ghost.pat` |'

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

# run_script [--admin|--no-admin] [extra args...]: sets RC, OUT (stdout), ERR (stderr); a fresh log and secrets dir.
run_script() {
  _adm="$1"; shift
  : > "$LOG"
  rm -rf "$CONSUMER/.claude/secrets"
  RC=0
  if [ "$_adm" = "--admin" ]; then
    GITLAB_ADMIN_TOKEN=stub-admin bash "$TARGET" --project 7 --host "http://127.0.0.1:$PORT" --repo-root "$CONSUMER" "$@" >"$WORK_DIR/stdout" 2>"$WORK_DIR/stderr" || RC=$?
  else
    env -u GITLAB_ADMIN_TOKEN bash "$TARGET" --project 7 --host "http://127.0.0.1:$PORT" --repo-root "$CONSUMER" "$@" >"$WORK_DIR/stdout" 2>"$WORK_DIR/stderr" || RC=$?
  fi
  OUT="$(cat "$WORK_DIR/stdout")"
  ERR="$(cat "$WORK_DIR/stderr")"
}
user_posts() { grep -c '^POST /api/v4/users$' "$LOG" || true; }
pat() { [ -s "$CONSUMER/.claude/secrets/gitlab/$1.pat" ] && echo yes || echo no; }

# ---- A: a layer role is provisioned like a core role; a layer role with no row is a failed identity --------------
set_layers "core,tooling,stack/fixtools"
write_params "$ROW_SCRIBE" "$ROW_GHOST"
run_script --admin
assert_eq "A1 one layer role has no row: the run fails" "1" "$RC"
assert_has "A1 the missing row is reported on stderr by name" "$ERR" "layer role 'lurker' has no row"
assert_has "A1 and counted as a failed identity" "$OUT" "1 failed"
assert_lacks "A2 no row is reported as outside a role set" "$ERR" "names no role"
assert_eq "A3 every row is provisioned: the core role, the layer role and the free-label row" "3" "$(user_posts)"
assert_eq "A3 the layer role gets its own token file" "yes" "$(pat scribe)"
assert_eq "A3 the core role too" "yes" "$(pat coder)"
assert_eq "A3 a row that names no role is still provisioned (its first cell is a free label)" "yes" "$(pat ghost)"
assert_has "A4 membership at the execution-role level, as for a core role" "$OUT" "added as project member (Developer, 30)"
assert_has "A5 the user of the layer role is named in the output" "$OUT" "created: user stub-scribe"

# ---- B: every layer role has a row: green; the row label is compared case-insensitively ------------------------
write_params "$(printf '%s' "$ROW_SCRIBE" | sed 's/| Scribe |/| SCRIBE |/')" "$ROW_LURKER" "$ROW_GHOST"
run_script --admin
assert_eq "B1 all layer roles have a row: the run is green" "0" "$RC"
assert_eq "B2 all four rows are provisioned" "4" "$(user_posts)"
assert_lacks "B4 no missing-row error" "$ERR" "has no row"
assert_eq "B5 the upper-case row is the same role: its token file is scribe.pat" "yes" "$(pat scribe)"
# idempotent per user: a second run with the token files present creates no token
BEFORE="$(grep -c 'personal_access_tokens' "$LOG" || true)"
GITLAB_ADMIN_TOKEN=stub-admin bash "$TARGET" --project 7 --host "http://127.0.0.1:$PORT" --repo-root "$CONSUMER" >/dev/null 2>&1 || true
AFTER="$(grep -c 'personal_access_tokens' "$LOG" || true)"
assert_eq "B6 a user whose token file exists gets no new token (idempotent per user)" "$BEFORE" "$AFTER"

# ---- C: a layer that is not selected: its role's row is a row naming no role of the set ----------------------------
set_layers "core,tooling"
write_params "$ROW_SCRIBE"
run_script --admin
assert_eq "C1 the layer is not selected: no missing-row failure" "0" "$RC"
assert_lacks "C2 the Scribe row is not reported as anything" "$ERR" "Scribe"
assert_eq "C3 both rows are provisioned: a row is a row, selected layer or not" "2" "$(user_posts)"

# ---- D: no layer ships roles: nothing is reported, the core rows are provisioned as before (MCP-LROLE-15) ------------
set_layers "core,tooling"
write_params
run_script --admin
assert_eq "D1 the run is green" "0" "$RC"
assert_lacks "D2 no missing-row report on stderr" "$ERR" "has no row"
assert_lacks "D2 no outside-the-set report on stderr" "$ERR" "names no role"
assert_eq "D3 the core role is provisioned" "1" "$(user_posts)"
rm -f "$CONSUMER/.claude/instructions.yml"
run_script --admin
assert_eq "D4 a project with no instructions.yml at all behaves the same" "0" "$RC"
assert_eq "D5 and provisions the same" "1" "$(user_posts)"

# ---- G: a free-label core row provisions (MCP-LROLE-12); the label of a layer role folds to its name ---------------
set_layers "core,tooling"
write_params '| Coder (backend) | `stub-be` | `stub-be@example.local` | `.claude/secrets/gitlab/coder-be.pat` |' \
  '| Technical Writer | `stub-tw` | `stub-tw@example.local` | `.claude/secrets/gitlab/tech-writer.pat` |'
run_script --admin
assert_eq "G1 free-label rows provision, exit 0" "0" "$RC"
assert_eq "G2 the Coder row and both free-label rows each get a user" "3" "$(user_posts)"
assert_eq "G3 the free-label core row gets its token file" "yes" "$(pat coder-be)"
assert_eq "G4 and the other" "yes" "$(pat tech-writer)"
assert_lacks "G5 nothing reported" "$ERR" "names no role"
set_layers "core,tooling,stack/fixtools"
write_params '| Scribe | `stub-scribe` | `stub-scribe@example.local` | `.claude/secrets/gitlab/scribe.pat` |' "$ROW_LURKER"
run_script --admin
assert_eq "G6 the layer roles' rows are found by their folded label: green" "0" "$RC"
write_params '| SCRIBE | `stub-scribe` | `stub-scribe@example.local` | `.claude/secrets/gitlab/scribe.pat` |' "$ROW_LURKER"
run_script --admin
assert_eq "G7 the folded match is case-insensitive" "0" "$RC"

# ---- H: provision-tracker creates the same labels whatever the role set (MCP-LROLE-13) ----------------------------
TRACKER="$REPO_ROOT/tooling/provision-tracker.sh"
set_layers "core,tooling"
PLAIN_OUT="$(cd "$CONSUMER" && env -u GITLAB_TOKEN bash "$TRACKER" --project 7 --host "http://127.0.0.1:$PORT" --dry-run 2>&1)"
set_layers "core,tooling,stack/fixtools,stack/fixtools2"
LAYER_OUT="$(cd "$CONSUMER" && env -u GITLAB_TOKEN bash "$TRACKER" --project 7 --host "http://127.0.0.1:$PORT" --dry-run 2>&1)"
assert_eq "H1 the label set does not depend on the layers' roles" "$PLAIN_OUT" "$LAYER_OUT"
assert_lacks "H2 and names no layer role" "$LAYER_OUT" "scribe"

# ---- E: the manual recipe and the dry run list the layer role as they list a core role -------------------------------
set_layers "core,tooling,stack/fixtools"
write_params "$ROW_SCRIBE"
run_script --no-admin
assert_eq "E1 without an admin token the recipe is printed and the exit is 0" "0" "$RC"
assert_has "E2 the layer role is listed in the recipe" "$OUT" "Role:      Scribe"
assert_has "E3 with its user and PAT file" "$OUT" "scribe.pat"
assert_has "E4 a layer role with no row is still named on stderr" "$ERR" "layer role 'lurker' has no row"
run_script --admin --dry-run
assert_has "E5 a dry run plans the layer role's user" "$OUT" "PLAN   : Scribe — would create user 'stub-scribe'"
assert_eq "E6 and writes nothing" "0" "$(user_posts)"

# ---- F: a role set that cannot be determined is refused, never guessed ----------------------------------------------------
set_layers "core,tooling,stack/fixtools"
printf '{ "roles": [ \n' > "$CONSUMER/.claude/stack/fixtools/layer.json"
write_params "$ROW_SCRIBE"
run_script --admin
assert_eq "F1 an invalid recorded manifest stops the run" "1" "$RC"
assert_has "F2 saying the role set is unknown" "$ERR" "could not determine the layer roles"
assert_eq "F3 before any request" "0" "$(grep -c . "$LOG" || true)"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: provision-identities provisions a selected layer's roles like core roles, provisions every row whatever its label, and flags a layer role with no row (cases A-H)"
