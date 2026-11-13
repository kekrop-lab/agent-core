#!/bin/bash
# ---------------------------------------------------------------------------
# Oracle for four scripts/ units that had no dedicated test (#800): cheap-gate.sh, check-merge-gate-legs.cjs,
# contract-check.cjs and install.sh.in. Every case runs the REAL script as a child process. Local fake HTTP
# servers (node, loopback, ephemeral port) stand in for GitLab; nothing here needs a token or the network.
#
#   Part A - scripts/cheap-gate.sh: the real script is copied into a scratch tree whose ten checks are stubs
#     (pass or fail on demand). Asserts the order, PASS/FAIL lines, the sweep continuing after a failure, the
#     verdict line, the exit code and that the run writes nothing.
#   Part B - scripts/check-merge-gate-legs.cjs: self-test only; a live run against the fake (match, divergence,
#     403 on protected_tags as NOT_COVERED, 500 as exit 2); no token (exit 1); no block (exit 2); only GET calls;
#     the fenced block is the only text read (a contradicting prose line is ignored); a blinded predicate halts the
#     run before any network call.
#   Part C - scripts/contract-check.cjs: offline self-test output, a blinded #286 assertion halts before any
#     network call, a missing token, a live run against a fake answering an empty object (shape mismatch, non-zero).
#   Part D - scripts/install.sh.in: the unrendered template refuses to run; the rendered script lists every missing
#     prerequisite in one pass (curl only warns); -h exits 0 with the usage; an unknown argument exits 1.
#
# Docs facts (docs/tooling) checked here:
#   SCR-1  - cheap-gate.sh runs the ten light checks (the tenth is docs-facts check) and prints one verdict line
#   SCR-9  - check-merge-gate-legs.cjs compares the merge-gate record with the live project settings
#   SCR-10 - contract-check.cjs compares the MCP server's response-shape assumptions with the live instance
#   SCR-12 - install.sh.in refuses to run unrendered and reports every missing prerequisite at once
#
# Lives at the repository root, outside every vendored layer; CI job tests-core. Needs bash, node, sed.
# Usage: bash tests/repo-scripts.test.sh
# Exit: 0 and one OK line; otherwise every failed case is listed, non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/repo-scripts-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
SERVER_PIDS=""
cleanup() {
  for p in $SERVER_PIDS; do kill "$p" 2>/dev/null || true; done
  rm -rf "$WORK_DIR"
}
trap cleanup EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
  - $1"; }
expect() { # <label> <want-rc> [substring]
  [ "$RC" -eq "$2" ] || fail "$1: expected exit $2, got $RC: $OUT"
  if [ $# -ge 3 ]; then
    case "$OUT" in *"$3"*) ;; *) fail "$1: output lacks '$3': $OUT" ;; esac
  fi
}
absent() { # <label> <substring>
  case "$OUT" in *"$2"*) fail "$1: output must not contain '$2': $OUT" ;; esac
}

# --- fake HTTP server: routes file maps "METHOD /path" -> {status, body}; anything else 404 ----------
cat > "$WORK_DIR/fake-server.cjs" <<'NODE_EOF'
'use strict';
const http = require('http');
const fs = require('fs');
const [portFile, routesFile, logFile] = process.argv.slice(2);
const routes = JSON.parse(fs.readFileSync(routesFile, 'utf8'));
const srv = http.createServer((req, res) => {
  fs.appendFileSync(logFile, req.method + ' ' + req.url + '\n');
  const key = req.method + ' ' + req.url.split('?')[0];
  const r = routes[key] || routes['*'] || { status: 404, body: { message: '404 Not Found' } };
  res.writeHead(r.status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(r.body));
});
srv.listen(0, '127.0.0.1', () => fs.writeFileSync(portFile, String(srv.address().port)));
NODE_EOF
# start_server <name> <routes-json>: sets HOST_URL and LOG_FILE
start_server() {
  SRV_DIR="$WORK_DIR/srv-$1"
  mkdir -p "$SRV_DIR"
  printf '%s' "$2" > "$SRV_DIR/routes.json"
  : > "$SRV_DIR/log"
  node "$WORK_DIR/fake-server.cjs" "$SRV_DIR/port" "$SRV_DIR/routes.json" "$SRV_DIR/log" &
  SERVER_PIDS="$SERVER_PIDS $!"
  i=0
  while [ ! -s "$SRV_DIR/port" ] && [ "$i" -lt 100 ]; do sleep 0.1; i=$((i + 1)); done
  [ -s "$SRV_DIR/port" ] || { echo "ERROR: fake server did not start" >&2; exit 1; }
  HOST_URL="http://127.0.0.1:$(cat "$SRV_DIR/port")"
  LOG_FILE="$SRV_DIR/log"
}
run() { # <cmd...>: sets RC, OUT (stdout+stderr)
  set +e
  OUT="$("$@" 2>&1)"
  RC=$?
  set -e
}

# ===========================================================================
# Part A - cheap-gate.sh
# ===========================================================================
GATE_NAMES="instructions-drift check-task-numbers check-ci-params-drift check-script-api-facts-drift check-mcp-coverage-matrix-drift check-core-budget check-references check-contract-coverage check-ci-proven-tests docs-facts-check"
GT="$WORK_DIR/gate-tree"
mkdir -p "$GT/scripts" "$GT/tooling"
cp "$REPO_ROOT/scripts/cheap-gate.sh" "$GT/scripts/cheap-gate.sh"
stub_sh() { # <path> <name>
  cat > "$1" <<EOF
#!/bin/sh
case " \$STUB_FAIL " in *" $2 "*) echo "boom from $2"; exit 1 ;; esac
echo "ok $2"
EOF
}
stub_cjs() { # <path> <name>
  cat > "$1" <<EOF
if ((process.env.STUB_FAIL || '').split(' ').includes('$2')) { console.log('boom from $2'); process.exit(1); }
console.log('ok $2');
EOF
}
stub_sh "$GT/tooling/instructions-drift.sh" instructions-drift
stub_sh "$GT/scripts/check-task-numbers.sh" check-task-numbers
stub_sh "$GT/scripts/check-ci-proven-tests.sh" check-ci-proven-tests
mkdir -p "$GT/.claude/stack/docs/tooling"
stub_cjs "$GT/.claude/stack/docs/tooling/docs-facts.cjs" docs-facts-check
for n in check-ci-params-drift check-script-api-facts-drift check-mcp-coverage-matrix-drift check-core-budget check-references check-contract-coverage; do
  stub_cjs "$GT/scripts/$n.cjs" "$n"
done
BEFORE="$(cd "$GT" && find . -type f | sort | xargs cksum)"

STUB_FAIL="" run sh "$GT/scripts/cheap-gate.sh"
expect "cheap-gate all pass" 0 "cheap-gate: OK (10/10 checks passed)"
[ "$(printf '%s\n' "$OUT" | tail -1)" = "cheap-gate: OK (10/10 checks passed)" ] || fail "cheap-gate: the verdict is not the last line: $OUT"
GOT_ORDER="$(printf '%s\n' "$OUT" | sed -n 's/^PASS  //p' | tr '\n' ' ' | sed 's/ $//')"
[ "$GOT_ORDER" = "$GATE_NAMES" ] || fail "cheap-gate: PASS lines '$GOT_ORDER' are not the ten checks in order '$GATE_NAMES'"

STUB_FAIL="instructions-drift check-core-budget" run sh "$GT/scripts/cheap-gate.sh"
expect "cheap-gate two failures" 1 "cheap-gate: FAILED (2 of 10 checks failed: instructions-drift check-core-budget)"
case "$OUT" in *"FAIL  instructions-drift"*"        boom from instructions-drift"*) ;; *) fail "cheap-gate: a failing check must print FAIL plus its indented output: $OUT" ;; esac
case "$OUT" in *"FAIL  instructions-drift"*"PASS  check-contract-coverage"*) ;; *) fail "cheap-gate: a failing check must not stop the sweep: $OUT" ;; esac
AFTER="$(cd "$GT" && find . -type f | sort | xargs cksum)"
[ "$BEFORE" = "$AFTER" ] || fail "cheap-gate: the run changed files in the tree"

# The tenth check with the REAL docs-facts.cjs (not a stub): a fact over the body limit must fail the gate on that
# step, and a clean fact tree must pass it. Every other check stays a passing stub.
GR="$WORK_DIR/gate-real-tree"
mkdir -p "$GR"
cp -R "$GT/." "$GR/"
cp "$REPO_ROOT/.claude/stack/docs/tooling/docs-facts.cjs" "$GR/.claude/stack/docs/tooling/docs-facts.cjs"
cp "$REPO_ROOT/.claude/docs-facts.json" "$GR/.claude/docs-facts.json"
mkdir -p "$GR/docs/x" "$GR/tests"
printf '### T-1 \342\200\224 A fact\n- **kind:** info\n\nA short body.\n' > "$GR/docs/x/a.md"
(cd "$GR" && node .claude/stack/docs/tooling/docs-facts.cjs init >/dev/null 2>&1) || fail "cheap-gate: could not init the scratch facts tree"
STUB_FAIL="" run sh "$GR/scripts/cheap-gate.sh"
expect "cheap-gate real facts clean" 0 "PASS  docs-facts-check"
[ "$(printf '%s\n' "$OUT" | tail -1)" = "cheap-gate: OK (10/10 checks passed)" ] || fail "cheap-gate: a clean facts tree must end 10/10: $OUT"
LONG_BODY="$(head -c 1200 /dev/zero | tr '\0' a)"
printf '### T-1 \342\200\224 A fact\n- **kind:** info\n\n%s\n' "$LONG_BODY" > "$GR/docs/x/a.md"
STUB_FAIL="" run sh "$GR/scripts/cheap-gate.sh"
expect "cheap-gate real facts over the limit" 1 "cheap-gate: FAILED (1 of 10 checks failed: docs-facts-check)"
case "$OUT" in *"FAIL  docs-facts-check"*"over the limit"*) ;; *) fail "cheap-gate: an over-limit fact must fail the docs-facts-check step with its message: $OUT" ;; esac

# ===========================================================================
# Part B - check-merge-gate-legs.cjs
# ===========================================================================
CMG="$REPO_ROOT/scripts/check-merge-gate-legs.cjs"
cat > "$WORK_DIR/params.md" <<'EOF'
# params

Prose that contradicts the block and must never be read: merge_method is rebase_merge, default_branch is develop.

```merge-gate-legs
{
  "merge_method": "merge",
  "squash_option": "default_off",
  "remove_source_branch_after_merge": true,
  "only_allow_merge_if_pipeline_succeeds": true,
  "only_allow_merge_if_all_discussions_are_resolved": true,
  "default_branch": "master",
  "protectedTags": [ { "pattern": "v*", "createAccessLevels": [30] } ]
}
```
EOF
LIVE_OK='{"merge_method":"merge","squash_option":"default_off","remove_source_branch_after_merge":true,"only_allow_merge_if_pipeline_succeeds":true,"only_allow_merge_if_all_discussions_are_resolved":true,"default_branch":"master"}'
TAGS_OK='[{"name":"v*","create_access_levels":[{"access_level":30}]}]'

run node "$CMG" --self-test-only
expect "mgl self-test only" 0 "OK: self-test passed"
case "$OUT" in *"no live call made"*) ;; *) fail "mgl self-test only: missing the no-live-call line: $OUT" ;; esac

start_server mgl-ok "{\"GET /api/v4/projects/grp%2Fproj\":{\"status\":200,\"body\":$LIVE_OK},\"GET /api/v4/projects/grp%2Fproj/protected_tags\":{\"status\":200,\"body\":$TAGS_OK}}"
GITLAB_TOKEN=t run node "$CMG" --host "$HOST_URL" --project grp/proj --project-params "$WORK_DIR/params.md"
expect "mgl live match" 0 "OK: every merge-gate leg"
if grep -v '^GET ' "$LOG_FILE" | grep -q .; then fail "mgl: a non-GET request was made: $(cat "$LOG_FILE")"; fi
[ "$(wc -l < "$LOG_FILE" | tr -d ' ')" = "2" ] || fail "mgl: expected exactly the two documented GET calls, saw: $(cat "$LOG_FILE")"

LIVE_BAD="$(printf '%s' "$LIVE_OK" | sed 's/"merge_method":"merge"/"merge_method":"rebase_merge"/')"
start_server mgl-bad "{\"GET /api/v4/projects/grp%2Fproj\":{\"status\":200,\"body\":$LIVE_BAD},\"GET /api/v4/projects/grp%2Fproj/protected_tags\":{\"status\":200,\"body\":$TAGS_OK}}"
GITLAB_TOKEN=t run node "$CMG" --host "$HOST_URL" --project grp/proj --project-params "$WORK_DIR/params.md"
expect "mgl divergence" 1 'FOUND: "merge_method": declared "merge", live "rebase_merge"'

start_server mgl-403 "{\"GET /api/v4/projects/grp%2Fproj\":{\"status\":200,\"body\":$LIVE_OK},\"GET /api/v4/projects/grp%2Fproj/protected_tags\":{\"status\":403,\"body\":{\"message\":\"403 Forbidden\"}}}"
GITLAB_TOKEN=t run node "$CMG" --host "$HOST_URL" --project grp/proj --project-params "$WORK_DIR/params.md"
expect "mgl unreadable leg is NOT_COVERED, never a failure" 0 "NOT_COVERED: protected tags"

start_server mgl-500 "{\"GET /api/v4/projects/grp%2Fproj\":{\"status\":500,\"body\":{\"message\":\"boom\"}}}"
GITLAB_TOKEN=t run node "$CMG" --host "$HOST_URL" --project grp/proj --project-params "$WORK_DIR/params.md"
expect "mgl unrecognised transport error" 2 "HTTP 500"

run env -u GITLAB_TOKEN node "$CMG" --host http://127.0.0.1:1 --project grp/proj --project-params "$WORK_DIR/params.md"
expect "mgl missing token" 1 "GITLAB_TOKEN is not set"
printf 'no block here\n' > "$WORK_DIR/params-none.md"
GITLAB_TOKEN=t run node "$CMG" --host http://127.0.0.1:1 --project grp/proj --project-params "$WORK_DIR/params-none.md"
expect "mgl missing block" 2 "merge-gate-legs"

# A blinded predicate must halt the run before any network call: scratch copy with violationsForProjectSettings gutted.
sed 's/^function violationsForProjectSettings(declared, live) {$/function violationsForProjectSettings(declared, live) { return [];/' "$CMG" > "$WORK_DIR/cmg-blind.cjs"
start_server mgl-blind "{\"GET /api/v4/projects/grp%2Fproj\":{\"status\":200,\"body\":$LIVE_OK}}"
GITLAB_TOKEN=t run node "$WORK_DIR/cmg-blind.cjs" --host "$HOST_URL" --project grp/proj --project-params "$WORK_DIR/params.md"
expect "mgl blinded predicate halts" 1 "self-test failed"
[ ! -s "$LOG_FILE" ] || fail "mgl blinded predicate: a network call was made: $(cat "$LOG_FILE")"

# ===========================================================================
# Part C - contract-check.cjs
# ===========================================================================
CC="$REPO_ROOT/scripts/contract-check.cjs"
run node "$CC" --self-test-only
expect "cc self-test only" 0 "OK: self-test passed"
case "$OUT" in *"PROVED-CATCHES-#286"*"NOT COVERED:"*"no live GitLab call made"*) ;; *) fail "cc self-test only: missing the #286 proof, the NOT COVERED listing or the no-live-call line" ;; esac

# Blinded #286 assertion (scratch copy; its sibling sources are copied next to it): halts before any network call.
mkdir -p "$WORK_DIR/cc-tree/scripts"
cp -R "$REPO_ROOT/tooling" "$WORK_DIR/cc-tree/tooling"
sed 's/^function violationsForGraphqlIssuesMilestoneState(body) {$/function violationsForGraphqlIssuesMilestoneState(body) { return [];/' "$CC" > "$WORK_DIR/cc-tree/scripts/contract-check.cjs"
start_server cc-blind '{"*":{"status":200,"body":{}}}'
GITLAB_TOKEN=t run node "$WORK_DIR/cc-tree/scripts/contract-check.cjs" --host "$HOST_URL"
[ "$RC" -ne 0 ] || fail "cc blinded #286 assertion: expected a non-zero exit"
case "$OUT" in *"self-test failed"*) ;; *) fail "cc blinded #286 assertion: missing the self-test-failed message: $OUT" ;; esac
[ ! -s "$LOG_FILE" ] || fail "cc blinded: a network call was made: $(cat "$LOG_FILE")"

run env -u GITLAB_TOKEN node "$CC" --host http://127.0.0.1:1
expect "cc missing token" 1 "GITLAB_TOKEN is not set"

# Live mode against a fake that answers an empty object everywhere: every shape check must fail, non-zero.
start_server cc-empty '{"*":{"status":200,"body":{}}}'
GITLAB_TOKEN=t run node "$CC" --host "$HOST_URL"
[ "$RC" -ne 0 ] || fail "cc live mismatch: expected a non-zero exit against an empty-object fake: $OUT"
[ -s "$LOG_FILE" ] || fail "cc live mismatch: no live call reached the fake"
if grep -v '^GET \|^POST /api/graphql' "$LOG_FILE" | grep -q .; then fail "cc: a non-read request was made: $(grep -v '^GET \|^POST /api/graphql' "$LOG_FILE" | head -3)"; fi

# ===========================================================================
# Part D - install.sh.in
# ===========================================================================
TEMPLATE="$REPO_ROOT/scripts/install.sh.in"
run bash "$TEMPLATE"
expect "install template unrendered" 1 "this is the install.sh TEMPLATE"
sed -e 's|@AGENT_CORE_TAG@|v9.9.9|g' -e 's|@AGENT_CORE_CLONE_URL@|https://example.invalid/x.git|g' -e 's|@AGENT_CORE_WEB_URL@|https://example.invalid/x|g' "$TEMPLATE" > "$WORK_DIR/install.sh"
BASH_BIN="$(command -v bash)"
mkdir -p "$WORK_DIR/empty-path"
set +e
OUT="$(PATH="$WORK_DIR/empty-path" "$BASH_BIN" "$WORK_DIR/install.sh" --target "$WORK_DIR" 2>&1)"
RC=$?
set -e
expect "install missing prerequisites in one pass" 1 "ERROR: git is required"
for tool in bash sha256sum node; do
  case "$OUT" in *"ERROR: $tool is required"*) ;; *) fail "install: the missing $tool is not reported in the same pass: $OUT" ;; esac
done
case "$OUT" in *"WARNING: curl not found"*) ;; *) fail "install: a missing curl must warn: $OUT" ;; esac
case "$OUT" in *"4 problem(s) above"*) ;; *) fail "install: expected 4 problems (git, bash, sha256sum, node; curl only warns): $OUT" ;; esac
run bash "$WORK_DIR/install.sh" -h
expect "install -h" 0 "Usage:"
run bash "$WORK_DIR/install.sh" --bogus
expect "install unknown argument" 1 "unknown argument: --bogus"
case "$OUT" in *"Usage:"*) ;; *) fail "install unknown argument: the usage is not printed: $OUT" ;; esac

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "FAIL: $FAIL_COUNT case(s) failed:$FAILURES" >&2
  exit 1
fi
echo "OK: repo-scripts oracle passed (cheap-gate order/verdict/sweep/no-write, check-merge-gate-legs self-test + match + divergence + NOT_COVERED + transport error + missing token/block + GET-only + blinded predicate halts, contract-check self-test + blinded #286 halts + missing token + live mismatch non-zero, install.sh.in template refusal + all prerequisites at once + -h + unknown argument)"
