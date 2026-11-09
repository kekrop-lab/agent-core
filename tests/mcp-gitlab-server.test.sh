#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/server.cjs, the stdio JSON-RPC skeleton for
# this repository's own GitLab MCP server (#248, this Task: #250). Same
# shape and spirit as tests/mine-severity.test.sh and its siblings:
# deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — nothing here is added to .claude/instructions.yml and
# the drift manifest does not grow. Runs against the WORKING TREE copy of
# tooling/mcp-gitlab/server.cjs and its own tools/health.cjs, not a vendored
# one. Self-contained: no REAL network call and no real GitLab token — since
# #335, Scenario 4's mr_thread_resolve enforcement cases drive a stub HTTP
# server this file starts itself, on loopback, plus a throwaway fixture PAT
# file, same discipline as tests/mcp-gitlab-client.test.sh's own stub
# server. Every other scenario in this file still makes no network call of
# any kind, real or fake.
#
# This is the single `tests-core` CI job's own oracle for the skeleton
# itself; every LATER Task in the mcp-gitlab family adds its own
# tests/mcp-gitlab-*.test.sh file, picked up by that same job with no further
# CI wiring (see .gitlab-ci.yml's own comment on that job, added by this
# Task).
#
# Scenarios (per #250's own Oracle section):
#   1. Handshake ("initialize"), "tools/list", a successful "tools/call", a
#      refused "tools/call" (the "health" tool's own precondition), a
#      malformed frame, and an assertion that stdout carried ONLY protocol
#      frames for the whole run — all driven through a SINGLE real
#      subprocess via a small Node harness (tests JSON at the object level,
#      not by grepping raw text), since a shell string comparison cannot
#      safely inspect JSON-RPC frames whose key order it does not control.
#   2. A missing-config start: the tools directory itself does not exist.
#   3. An invalid-config start: the tools directory exists but one of its
#      modules does not export the required shape.
#   Both 2 and 3 assert: non-zero exit, EMPTY stdout (the process never
#   reaches the point of speaking any protocol frame at all), and a single
#   stderr line naming the offending path — exactly `server.cjs`'s own
#   "missing or invalid configuration" contract.
#   4. THE PER-ROLE PERMISSION GATE (#334) — driven through the server's own
#      "tools/call" request path, never by calling policy.cjs's
#      checkToolPermission directly (tests/mcp-gitlab-permissions.test.sh
#      already proves the FUNCTION; this proves something actually CALLS
#      it, which is the exact gap #334 exists to close — before that Task
#      this file never required policy.cjs at all). A scratch
#      MCP_GITLAB_TOOLS_DIR registers one stub tool module named
#      "mr_merge" — a real name in the REAL, unmodified policy.cjs's own
#      ARCHITECT_ONLY_TOOLS inventory — so this exercises the actual
#      shipped matrix, not a synthesized one. Every non-Architect role this
#      repository provisions is refused with a tool result naming both the
#      role and the tool (never a transport error); the Architect is
#      allowed through far enough to actually reach the stub handler; an
#      unset or unrecognized MCP_GITLAB_ROLE is refused too, never a silent
#      default-allow.
#      EXTENDED, #334 rework r1: round 1's own critical finding was that
#      `checkToolPermission` is handed no session context ({}), so
#      handoff_signal's/mr_thread_resolve's own-Task/own-thread narrowing
#      (both context-driven) would fail-closed on EVERY call — including a
#      legitimate one — since that context can never arrive in this
#      single-process server. The Architect's decision (policy.cjs's own
#      comment above ROLE_TOOL_MATRIX) was to unwire those two narrowing
#      rules entirely, enforcing the TOOL-level grant only. Three further
#      stub tool modules (handoff_signal, mr_thread_resolve, mr_create) pin
#      that this decision actually holds on the REAL server call path: a
#      Coder calling handoff_signal and a DevOps calling
#      handoff_signal/mr_create are ALLOWED through — while the SAME roles
#      stay refused an Architect-only tool (mr_merge, re-checked for them),
#      so the boundary is exact, not a wholesale loosening.
#      EXTENDED AGAIN, #335: mr_thread_resolve turned out to have a real
#      per-call fact after all (unlike handoff_signal, whose narrowing
#      function #335 deleted outright — see policy.cjs's own comment where
#      it used to live) — `server.cjs`'s own `resolveThreadAuthorRoleContext`
#      resolves it LIVE, from GitLab, before the permission gate runs. A
#      throwaway fixture GitLab server (this file's own "Self-contained"
#      note above) answers `GET /user` and `GET .../discussions/<id>` for
#      two pretend identities (`reviewer-user`, `qa-user`); Reviewer/QA each
#      resolving their OWN fixture thread is allowed and reaches the stub
#      handler, resolving the OTHER role's fixture thread is refused before
#      the handler ever runs, and calling with no `mrIid`/`discussionId` at
#      all (nothing to verify against — no network attempted) is refused
#      too — a REVERSAL from the #334-rework-r1-era behaviour this file used
#      to pin for that specific case.
#   5. TASK #553 — AN ORDERLY STDIN CLOSE JOURNALS A DISTINCT "disconnect"
#      OUTCOME. Piping a finite request stream through the server closes
#      stdin at EOF, firing `main()`'s own `rl.on('close', ...)` — the
#      client-hung-up-cleanly shape this Task exists to make greppable,
#      distinct from a hard process kill (which never runs this line, or
#      any other JS in this process, at all — see supervisor.cjs's own
#      heartbeat, tests/mcp-gitlab-supervisor.test.sh, for that other half).
#      Asserts the resulting `<role>-journal.log` carries a `"tool":null`,
#      `"outcome":"disconnect"` entry naming the cause, ADDITIONAL to (never
#      instead of) the ordinary per-call entry for the "health" call made
#      just before the disconnect.
#
# Usage: sh tests/mcp-gitlab-server.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-ID-10 — the permission gate runs in handleToolsCall
#   MCP-VAL-6 — a business refusal is a tool result, protocol failures are transport errors
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SERVER="$REPO_ROOT/tooling/mcp-gitlab/server.cjs"

[ -f "$SERVER" ] || { echo "ERROR: server script not found at $SERVER" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-server-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# agent-core Task #578: MCP_GITLAB_PROJECT_CONFIG is now mandatory — a real
# server.cjs subprocess refuses to start without one. This file is not
# about project-config behaviour at all (that is
# tests/mcp-gitlab-project-config.test.sh's own job), so a single minimal,
# valid fixture is exported here, once, for every scenario in this file that
# expects the server to actually start (Scenarios 2/3 below, which test a
# missing/invalid TOOLS directory, fail in loadTools() before server.cjs's
# main() ever reaches the project-config check — see that function's own
# ordering — so they are unaffected either way).
PROJECT_CONFIG_FIXTURE="$WORK_DIR/project-config.json"
cat > "$PROJECT_CONFIG_FIXTURE" <<'EOF'
{
  "schema": "kekrop-mcp-gitlab-config/1",
  "host": "http://example.invalid",
  "projectPath": "group/project",
  "projectId": 1,
  "defaultBranch": "main",
  "labels": { "repo": "repo::example" },
  "roles": {},
  "naming": {}
}
EOF
MCP_GITLAB_PROJECT_CONFIG="$PROJECT_CONFIG_FIXTURE"
export MCP_GITLAB_PROJECT_CONFIG

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"

  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]: expected [$A_EXPECT], got [$A_ACTUAL]"
}

# assert_contains <label> <needle> <haystack>
assert_contains() {
  B_LABEL="$1"
  B_NEEDLE="$2"
  B_HAYSTACK="$3"

  case "$B_HAYSTACK" in
    *"$B_NEEDLE"*) return 0 ;;
  esac

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$B_LABEL]:
  expected haystack to contain: $B_NEEDLE
  actual haystack: $B_HAYSTACK"
}

# =====================================================================
# 1. Handshake, tools/list, a successful call, a refused call, a
#    malformed frame, a notification, an unknown tool — one subprocess,
#    one Node harness doing real JSON-level assertions (never grepping
#    raw frame text, whose key order this test does not control).
# =====================================================================

cat > "$WORK_DIR/harness.cjs" <<'HARNESSEOF'
'use strict';
const { spawnSync } = require('child_process');

const serverPath = process.argv[2];

const requestLines = [
  JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
  JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
  JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'health', arguments: { ok: true } } }),
  JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'health', arguments: { ok: false } } }),
  '{ this is not valid json',
  JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'does-not-exist', arguments: {} } }),
];
const input = requestLines.join('\n') + '\n';

// MCP_GITLAB_ROLE is required as of the per-role permission gate (#334) —
// "health" is a READ_TOOLS entry reachable by every role, so any real role
// name proves nothing about permission narrowing here; that is exercised in
// its own dedicated section below (§4). "coder" is arbitrary among the
// roles this repository actually provisions (project_params.md §7).
const env = Object.assign({}, process.env, { MCP_GITLAB_ROLE: 'coder' });
const result = spawnSync(process.execPath, [serverPath], { input, encoding: 'utf8', env });

let failCount = 0;
function check(label, cond) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + label);
  if (!cond) failCount++;
}

check('exit-code-zero', result.status === 0);
check('stderr-empty', (result.stderr || '').length === 0);

const stdoutLines = result.stdout.split('\n').filter((l) => l.trim().length > 0);
let allJson = true;
const parsed = [];
for (const line of stdoutLines) {
  try {
    parsed.push(JSON.parse(line));
  } catch {
    allJson = false;
  }
}
// This IS the "stdout carried only protocol frames for the whole run"
// assertion: every non-blank line the subprocess ever wrote to stdout
// parses as JSON, and there are exactly as many frames as there are
// requests carrying an "id" (six of the seven input lines — the
// notification gets no response, per JSON-RPC 2.0).
check('stdout-every-line-is-json', allJson);
check('stdout-frame-count-excludes-notification-response', stdoutLines.length === 6);

const byId = new Map();
for (const f of parsed) {
  if (f && Object.prototype.hasOwnProperty.call(f, 'id') && f.id !== null) byId.set(f.id, f);
}

const initFrame = byId.get(1);
check('initialize-has-result', Boolean(initFrame && initFrame.result));
check('initialize-protocol-version-present', Boolean(initFrame && initFrame.result && initFrame.result.protocolVersion));
check(
  'initialize-server-name',
  Boolean(initFrame && initFrame.result && initFrame.result.serverInfo && initFrame.result.serverInfo.name === 'mcp-gitlab'),
);
// #414 (the code half of #407): the MCP protocol's own "instructions" slot
// must be a non-empty string — this catches both shapes of the defect it
// fixes, the key absent (typeof !== 'string') and the key present but
// empty (length === 0). Also asserts the vendored-portability rule: no
// host, project id, project/repo name or tracker URL literal in the text.
const instructions = initFrame && initFrame.result && initFrame.result.instructions;
check('initialize-instructions-is-non-empty-string', typeof instructions === 'string' && instructions.length > 0);
const forbiddenInstructionsSubstrings = ['localhost', '8929', 'kekrop-lab', 'gitlab.com', 'agent-core', '.local'];
check(
  'initialize-instructions-carries-no-project-facts',
  typeof instructions === 'string' &&
    forbiddenInstructionsSubstrings.every((needle) => !instructions.toLowerCase().includes(needle.toLowerCase())),
);

const listFrame = byId.get(2);
const toolNames =
  listFrame && listFrame.result && Array.isArray(listFrame.result.tools) ? listFrame.result.tools.map((t) => t.name) : [];
check('tools-list-contains-health', toolNames.includes('health'));

const okFrame = byId.get(3);
check('call-ok-result-present', Boolean(okFrame && okFrame.result));
check('call-ok-is-not-error', Boolean(okFrame && okFrame.result && okFrame.result.isError === false));

const refusedFrame = byId.get(4);
check('call-refused-result-present-not-transport-error', Boolean(refusedFrame && refusedFrame.result && !refusedFrame.error));
check('call-refused-is-error-true', Boolean(refusedFrame && refusedFrame.result && refusedFrame.result.isError === true));

const nullIdFrames = parsed.filter((f) => f && Object.prototype.hasOwnProperty.call(f, 'id') && f.id === null);
check(
  'malformed-frame-produces-single-parse-error',
  nullIdFrames.length === 1 && Boolean(nullIdFrames[0].error) && nullIdFrames[0].error.code === -32700,
);

const unknownToolFrame = byId.get(5);
check('unknown-tool-is-transport-level-rpc-error', Boolean(unknownToolFrame && unknownToolFrame.error && unknownToolFrame.error.code === -32602));

if (failCount > 0) {
  process.exit(1);
}
console.log('HARNESS-ALL-PASS');
HARNESSEOF

set +e
HARNESS_OUTPUT="$(node "$WORK_DIR/harness.cjs" "$SERVER" 2>&1)"
HARNESS_EXIT=$?
set -e

printf '%s\n' "$HARNESS_OUTPUT"

if [ "$HARNESS_EXIT" -ne 0 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [handshake-harness]: harness exited non-zero (see PASS/FAIL lines printed above)"
fi

# =====================================================================
# 2. Missing configuration: the tools directory itself does not exist.
# =====================================================================

MISSING_DIR="$WORK_DIR/does-not-exist"
MISSING_STDERR_FILE="$WORK_DIR/missing-stderr.log"

set +e
MISSING_STDOUT="$(printf '' | env MCP_GITLAB_TOOLS_DIR="$MISSING_DIR" node "$SERVER" 2>"$MISSING_STDERR_FILE")"
MISSING_EXIT=$?
set -e
MISSING_STDERR="$(cat "$MISSING_STDERR_FILE")"

assert_eq "missing-tools-dir: non-zero exit" "1" "$MISSING_EXIT"
assert_eq "missing-tools-dir: stdout stays empty" "" "$MISSING_STDOUT"
# Match on the basename only, not the full path string: a POSIX shell on
# Windows (Git Bash/MSYS) auto-rewrites an absolute /tmp/... argument/env
# value into a backslashed Windows path before a native node.exe ever sees
# it, so the two sides of this comparison can legitimately use different
# separators for the SAME directory — a path-representation quirk of the
# local dev environment, not a fact about server.cjs's own behaviour (CI's
# Linux runner never hits this). The basename is separator-agnostic.
assert_contains "missing-tools-dir: stderr names the path" "does-not-exist" "$MISSING_STDERR"
assert_contains "missing-tools-dir: stderr carries ERROR marker" "ERROR:" "$MISSING_STDERR"

# =====================================================================
# 3. Invalid configuration: the tools directory exists, but one module
#    inside it does not export the required shape.
# =====================================================================

BAD_TOOLS_DIR="$WORK_DIR/bad-tools"
mkdir -p "$BAD_TOOLS_DIR"
BAD_MODULE="$BAD_TOOLS_DIR/broken.cjs"
cat > "$BAD_MODULE" <<'BADEOF'
'use strict';
// Deliberately missing "description", "inputSchema" and "handler".
module.exports = { name: 'broken' };
BADEOF

BAD_STDERR_FILE="$WORK_DIR/bad-stderr.log"

set +e
BAD_STDOUT="$(printf '' | env MCP_GITLAB_TOOLS_DIR="$BAD_TOOLS_DIR" node "$SERVER" 2>"$BAD_STDERR_FILE")"
BAD_EXIT=$?
set -e
BAD_STDERR="$(cat "$BAD_STDERR_FILE")"

assert_eq "invalid-module: non-zero exit" "1" "$BAD_EXIT"
assert_eq "invalid-module: stdout stays empty" "" "$BAD_STDOUT"
# Basename only — same Windows/Git-Bash path-separator quirk noted above.
assert_contains "invalid-module: stderr names the offending file" "broken.cjs" "$BAD_STDERR"
assert_contains "invalid-module: stderr carries ERROR marker" "ERROR:" "$BAD_STDERR"

# =====================================================================
# 4. THE PER-ROLE PERMISSION GATE (#334) — see the file header's own
#    Scenario 4 for the full rationale. One stub tool module, named after a
#    REAL ARCHITECT_ONLY_TOOLS entry, registered via a scratch
#    MCP_GITLAB_TOOLS_DIR; the REAL, unmodified policy.cjs decides whether
#    each subprocess run's own MCP_GITLAB_ROLE may reach it.
# =====================================================================

PERM_TOOLS_DIR="$WORK_DIR/perm-tools"
mkdir -p "$PERM_TOOLS_DIR"
cat > "$PERM_TOOLS_DIR/mr-merge.cjs" <<'STUBEOF'
'use strict';
// Test-only stub standing in for the real Architect-only "mr_merge" tool
// (tools/mr-merge.cjs) — same NAME (the only thing checkToolPermission
// actually keys on), deliberately trivial body: this oracle exercises the
// REAL, unmodified policy.cjs permission matrix through the server's own
// request path, with no live GitLab call at all.
module.exports = {
  name: 'mr_merge',
  description: 'Test-only stub for tests/mcp-gitlab-server.test.sh\'s own permission-gate oracle.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  handler() {
    return { content: [{ type: 'text', text: 'stub-mr-merge-handler-ran' }], isError: false };
  },
};
STUBEOF

# #334 rework r1 — three further stub tool modules, same shape as
# mr-merge.cjs above, standing in for the real tools an EXECUTION role's own
# ordinary work actually calls: handoff_signal (every execution/review/QA
# role's own tracker carve-out), mr_thread_resolve (Reviewer/QA's own
# verification act), and mr_create (a Coder/DevOps/Tech-Writer's own Draft-MR
# creation). These exist to answer the question this Task's rework exists to
# settle — after handoff_signal/mr_thread_resolve's own-Task/own-thread
# narrowing was deliberately unwired from ROLE_TOOL_MATRIX (policy.cjs, see
# its own comment above ROLE_TOOL_MATRIX), does the TOOL-level grant these
# roles actually depend on for their everyday work still come through the
# REAL server call path, not merely the policy.cjs CLI
# (tests/mcp-gitlab-permissions.test.sh already proves the function; this
# proves the wiring).
cat > "$PERM_TOOLS_DIR/handoff-signal.cjs" <<'STUBEOF'
'use strict';
module.exports = {
  name: 'handoff_signal',
  description: 'Test-only stub for tests/mcp-gitlab-server.test.sh\'s own permission-gate oracle.',
  inputSchema: { type: 'object', properties: { taskIid: { type: 'number' } }, additionalProperties: false },
  handler() {
    return { content: [{ type: 'text', text: 'stub-handoff-signal-handler-ran' }], isError: false };
  },
};
STUBEOF

cat > "$PERM_TOOLS_DIR/mr-thread-resolve.cjs" <<'STUBEOF'
'use strict';
// inputSchema mirrors the REAL tools/mr-thread-resolve.cjs (mrIid,
// discussionId, both optional here only so the pre-#335 "no args at all"
// refusal case below can still be driven through the same stub) — #335's
// own permission-gate live lookup (resolveThreadAuthorRoleContext,
// server.cjs) reads args.mrIid/args.discussionId BEFORE this handler ever
// runs, so the stub must accept them for the enforcement cases to reach
// this handler at all.
module.exports = {
  name: 'mr_thread_resolve',
  description: 'Test-only stub for tests/mcp-gitlab-server.test.sh\'s own permission-gate oracle.',
  inputSchema: {
    type: 'object',
    properties: { mrIid: { type: 'integer' }, discussionId: { type: 'string' } },
    additionalProperties: false,
  },
  handler() {
    return { content: [{ type: 'text', text: 'stub-mr-thread-resolve-handler-ran' }], isError: false };
  },
};
STUBEOF

cat > "$PERM_TOOLS_DIR/mr-create.cjs" <<'STUBEOF'
'use strict';
module.exports = {
  name: 'mr_create',
  description: 'Test-only stub for tests/mcp-gitlab-server.test.sh\'s own permission-gate oracle.',
  inputSchema: { type: 'object', properties: { draft: { type: 'boolean' } }, additionalProperties: false },
  handler() {
    return { content: [{ type: 'text', text: 'stub-mr-create-handler-ran' }], isError: false };
  },
};
STUBEOF

# #335's own addition: `mr_thread_resolve`'s own-thread-authorship narrowing
# is enforced through a LIVE GitLab lookup (resolveThreadAuthorRoleContext,
# server.cjs) — proving that end to end needs a real (if fake) GitLab to
# answer `GET /user` and `GET .../discussions/<id>`. Same "self-contained, no
# real network call" discipline as tests/mcp-gitlab-client.test.sh: a stub
# HTTP server this file starts itself, on loopback, ephemeral port. It runs
# as a SEPARATE process (not inside this harness's own event loop) because
# the harness drives the real server.cjs subprocess via `spawnSync`, which
# blocks the whole calling process/event loop for the call's duration — an
# in-process fixture server could never answer a request arriving during
# that blocked window.
PERM_SECRETS_DIR="$WORK_DIR/perm-secrets"
mkdir -p "$PERM_SECRETS_DIR"
printf 'reviewer-fixture-token\n' > "$PERM_SECRETS_DIR/reviewer.pat"
printf 'qa-fixture-token\n' > "$PERM_SECRETS_DIR/qa.pat"

cat > "$WORK_DIR/thread-fixture.cjs" <<'FIXTUREEOF'
'use strict';
// Standalone stub GitLab server for the mr_thread_resolve own-thread-
// authorship enforcement cases below — a SEPARATE OS process from this
// test's own harness, listening on loopback/ephemeral port, its assigned
// port written to argv[2] once listening (the parent `sh` script polls for
// that file rather than assuming a fixed port). Maps each fixture PAT token
// to a pretend GitLab username via GET /user, and answers
// GET /projects/:id/merge_requests/:mr/discussions/:id with a canned
// first-note author for two fixed discussion ids.
const http = require('http');
const fs = require('fs');

const portFile = process.argv[2];

const TOKEN_TO_USERNAME = {
  'reviewer-fixture-token': 'reviewer-user',
  'qa-fixture-token': 'qa-user',
};
const DISCUSSION_AUTHORS = {
  'own-thread-reviewer': 'reviewer-user',
  'own-thread-qa': 'qa-user',
};

const server = http.createServer((req, res) => {
  const token = req.headers['private-token'];
  if (req.method === 'GET' && req.url === '/api/v4/user') {
    const username = TOKEN_TO_USERNAME[token];
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ username: username || 'unknown-fixture-user' }));
    return;
  }
  const match =
    req.method === 'GET' &&
    /^\/api\/v4\/projects\/\d+\/merge_requests\/\d+\/discussions\/([^/]+)$/.exec(req.url);
  if (match) {
    const author = DISCUSSION_AUTHORS[match[1]];
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ notes: author ? [{ author: { username: author } }] : [] }));
    return;
  }
  res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ message: 'not found (mcp-gitlab-server.test.sh thread-fixture)' }));
});

server.listen(0, '127.0.0.1', () => {
  fs.writeFileSync(portFile, String(server.address().port), 'utf8');
});
FIXTUREEOF

FIXTURE_PORT_FILE="$WORK_DIR/fixture-port.txt"
node "$WORK_DIR/thread-fixture.cjs" "$FIXTURE_PORT_FILE" &
FIXTURE_PID=$!
# Widen the existing cleanup trap to also stop the fixture process — no
# other trap is registered on EXIT between here and the original one above.
trap 'kill "$FIXTURE_PID" 2>/dev/null; rm -rf "$WORK_DIR"' EXIT

FIXTURE_WAIT=0
while [ ! -s "$FIXTURE_PORT_FILE" ] && [ "$FIXTURE_WAIT" -lt 50 ]; do
  sleep 0.1
  FIXTURE_WAIT=$((FIXTURE_WAIT + 1))
done
[ -s "$FIXTURE_PORT_FILE" ] || { echo "ERROR: thread-authorship fixture server did not start" >&2; exit 1; }
FIXTURE_PORT="$(cat "$FIXTURE_PORT_FILE")"
export MCP_GITLAB_THREAD_FIXTURE_HOST="http://127.0.0.1:$FIXTURE_PORT"
export MCP_GITLAB_THREAD_FIXTURE_SECRETS_DIR="$PERM_SECRETS_DIR"

cat > "$WORK_DIR/perm-harness.cjs" <<'PERMEOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);
const { spawnSync, spawn } = require('child_process');

const serverPath = process.argv[2];
const toolsDir = process.argv[3];

let failCount = 0;
function check(label, cond) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + label);
  if (!cond) failCount++;
}

// Generic single-request helper — every case below (the original mr_merge
// scenario, #334 rework r1's own additions, and #335's mr_thread_resolve
// enforcement cases) drives the REAL server subprocess through this one
// function, never policy.cjs's checkToolPermission directly (that is
// tests/mcp-gitlab-permissions.test.sh's own job — see this file's header
// Scenario 4). `extraEnv` (#335) carries the thread-authorship fixture's
// own MCP_GITLAB_HOST/MCP_GITLAB_PROJECT_ID/MCP_GITLAB_SECRETS_DIR for the
// ONE tool (mr_thread_resolve, given a real mrIid/discussionId) whose
// permission gate makes a live GitLab call — every other case leaves it
// undefined and touches no network at all.
function callTool(name, args, role, extraEnv) {
  const request = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args || {} } }) + '\n';
  const env = Object.assign({}, process.env, { MCP_GITLAB_TOOLS_DIR: toolsDir }, extraEnv || {});
  if (role === undefined) {
    delete env.MCP_GITLAB_ROLE;
  } else {
    env.MCP_GITLAB_ROLE = role;
  }
  const result = spawnSync(process.execPath, [serverPath], { input: request, encoding: 'utf8', env });
  const lines = result.stdout.split('\n').filter((l) => l.trim().length > 0);
  let frame = null;
  try {
    frame = lines.length > 0 ? JSON.parse(lines[0]) : null;
  } catch {
    frame = null;
  }
  return { result, frame };
}

function callMrMerge(role) {
  return callTool('mr_merge', {}, role);
}

// Every non-Architect role this repository actually provisions
// (project_params.md §7) — one refusal case each, all through the same
// real, un-mocked mr_merge stub name.
const EXECUTION_ROLES = ['coder', 'devops', 'tech-writer', 'reviewer', 'qa', 'runner'];

for (const role of EXECUTION_ROLES) {
  const { frame } = callMrMerge(role);
  const isRefusedToolResult = Boolean(frame && frame.result && frame.result.isError === true && !frame.error);
  check(`role-${role}-refused-architect-only-tool-as-tool-result`, isRefusedToolResult);
  const text = isRefusedToolResult && frame.result.content[0] ? frame.result.content[0].text : '';
  check(`role-${role}-refusal-names-role`, text.indexOf(role) !== -1);
  check(`role-${role}-refusal-names-tool`, text.indexOf('mr_merge') !== -1);
}

const { frame: architectFrame } = callMrMerge('architect');
check('architect-allowed-through-to-stub-handler', Boolean(architectFrame && architectFrame.result && architectFrame.result.isError === false));
const architectText = architectFrame && architectFrame.result && architectFrame.result.content[0] ? architectFrame.result.content[0].text : '';
check('architect-call-actually-reached-the-handler', architectText.indexOf('stub-mr-merge-handler-ran') !== -1);

const { frame: missingRoleFrame, result: missingRoleResult } = callMrMerge(undefined);
check(
  'missing-role-is-refused-not-silently-allowed',
  Boolean(missingRoleFrame && missingRoleFrame.error) ||
    Boolean(missingRoleFrame && missingRoleFrame.result && missingRoleFrame.result.isError === true),
);
check('missing-role-never-reaches-the-handler', (missingRoleResult.stdout || '').indexOf('stub-mr-merge-handler-ran') === -1);

const { frame: bogusRoleFrame, result: bogusRoleResult } = callMrMerge('not-a-real-role');
check(
  'unrecognized-role-is-refused-not-silently-allowed',
  Boolean(bogusRoleFrame && bogusRoleFrame.error) ||
    Boolean(bogusRoleFrame && bogusRoleFrame.result && bogusRoleFrame.result.isError === true),
);
check('unrecognized-role-never-reaches-the-handler', (bogusRoleResult.stdout || '').indexOf('stub-mr-merge-handler-ran') === -1);

// =====================================================================
// #334 rework r1 (handoff_signal) + #335 (mr_thread_resolve) — THE BOUNDARY
// THESE TWO ROUNDS EXIST TO PIN. Round 1 wired the gate correctly for the
// Architect-only refusal above, but checkToolPermission was handed no
// session context ({}), so handoff_signal's own-Task-only narrowing and
// mr_thread_resolve's own-thread-only narrowing (both context-driven)
// fail-closed on EVERY call — including a legitimate one. #334 rework r1's
// fix, kept permanently for handoff_signal (#335 deleted its narrowing
// function outright — no live fact ever makes it enforceable, see
// policy.cjs's own comment where it used to live), was to enforce the
// TOOL-level grant only. #335 found mr_thread_resolve genuinely different:
// server.cjs's own resolveThreadAuthorRoleContext resolves the needed fact
// LIVE, from GitLab, so that rule is now actually enforced — the cases
// below prove BOTH halves of that boundary on the REAL server call path: an
// execution/review role's own everyday tools go through when they should
// (handoff_signal always; mr_thread_resolve on its OWN thread), get refused
// when they should not (mr_thread_resolve on the OTHER role's thread, or
// with no mrIid/discussionId at all to verify against), and an
// Architect-only tool (mr_merge, checked again below for the same roles)
// stays refused exactly as before.
// =====================================================================

// Coder calling handoff_signal on its own Task — the single tracker
// mutation an execution role is permitted at all (workflow.md §3).
{
  const { frame } = callTool('handoff_signal', { taskIid: 262 }, 'coder');
  check('coder-handoff-signal-allowed', Boolean(frame && frame.result && frame.result.isError === false));
  const text = frame && frame.result && frame.result.content[0] ? frame.result.content[0].text : '';
  check('coder-handoff-signal-reached-handler', text.indexOf('stub-handoff-signal-handler-ran') !== -1);
}

// mr_thread_resolve with no mrIid/discussionId at all: resolveThreadAuthorRoleContext
// has nothing to look up (no network attempted — see its own header), so
// the call is refused for missing context, exactly like #335's own
// mcp-gitlab-permissions.test.sh case for a bare checkToolPermission call.
// This is a REVERSAL from the #334-rework-r1-era behaviour this file used
// to pin (that version was ALLOWED, own-thread narrowing not yet wired).
{
  const { frame } = callTool('mr_thread_resolve', {}, 'reviewer');
  check('reviewer-mr-thread-resolve-no-args-refused', Boolean(frame && frame.result && frame.result.isError === true && !frame.error));
}
{
  const { frame } = callTool('mr_thread_resolve', {}, 'qa');
  check('qa-mr-thread-resolve-no-args-refused', Boolean(frame && frame.result && frame.result.isError === true && !frame.error));
}

// #335's own enforcement cases: a real mrIid/discussionId, verified against
// the thread-authorship fixture server started above. Reviewer/QA each
// resolving their OWN thread is allowed and actually reaches the stub
// handler; each resolving the OTHER role's thread is refused before the
// handler ever runs (the Coder contract's "never resolve a thread" rule —
// resolution is the Reviewer's/QA's own verification act", now backed by a
// real server-side check rather than discipline alone).
const FIXTURE_ENV = {
  MCP_GITLAB_HOST: process.env.MCP_GITLAB_THREAD_FIXTURE_HOST,
  MCP_GITLAB_PROJECT_ID: '1',
  MCP_GITLAB_SECRETS_DIR: process.env.MCP_GITLAB_THREAD_FIXTURE_SECRETS_DIR,
};

// #335's own async call helper. `callTool` above uses `spawnSync`, which
// writes the whole request then closes the child's stdin immediately — fine
// for every OTHER tool here (every stub handler in this file resolves
// synchronously fast), but fatal for a call that triggers
// `resolveThreadAuthorRoleContext`'s own REAL network round trip:
// `server.cjs`'s own `rl.on('close', () => process.exit(0))` fires the
// instant stdin ends, killing the process before that in-flight lookup can
// ever finish — this races and loses every time in practice (verified while
// building this fixture: closing stdin immediately produced a clean exit
// code 0 with EMPTY stdout AND stderr, the in-flight lookup simply
// vanishing). A real MCP client (Claude Code) never closes stdin mid-session
// this way — this is purely an artifact of `spawnSync`'s one-shot input
// model, not a production defect — so the fix belongs here, not in
// `server.cjs`: keep the child's stdin open until a full response LINE has
// actually arrived, THEN end it, mirroring how a real client only closes
// the pipe once it is done with the whole session.
function callToolAsync(name, args, role, extraEnv) {
  return new Promise((resolve) => {
    const request = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args || {} } }) + '\n';
    const env = Object.assign({}, process.env, { MCP_GITLAB_TOOLS_DIR: toolsDir }, extraEnv || {});
    if (role === undefined) {
      delete env.MCP_GITLAB_ROLE;
    } else {
      env.MCP_GITLAB_ROLE = role;
    }
    const child = spawn(process.execPath, [serverPath], { env });
    let stdout = '';
    let stderr = '';
    let settled = false;
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (!settled && stdout.indexOf('\n') !== -1) {
        settled = true;
        const line = stdout.split('\n')[0];
        let frame = null;
        try {
          frame = JSON.parse(line);
        } catch {
          frame = null;
        }
        child.once('close', () => resolve({ frame, result: { stdout, stderr } }));
        child.stdin.end();
      }
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        resolve({ frame: null, result: { stdout, stderr, error: err } });
      }
    });
    child.stdin.write(request);
  });
}

(async () => {
  {
    const { frame } = await callToolAsync('mr_thread_resolve', { mrIid: 7, discussionId: 'own-thread-reviewer' }, 'reviewer', FIXTURE_ENV);
    check('reviewer-mr-thread-resolve-own-thread-allowed', Boolean(frame && frame.result && frame.result.isError === false));
    const text = frame && frame.result && frame.result.content[0] ? frame.result.content[0].text : '';
    check('reviewer-mr-thread-resolve-own-thread-reached-handler', text.indexOf('stub-mr-thread-resolve-handler-ran') !== -1);
  }
  {
    const { frame } = await callToolAsync('mr_thread_resolve', { mrIid: 7, discussionId: 'own-thread-qa' }, 'reviewer', FIXTURE_ENV);
    check('reviewer-mr-thread-resolve-other-thread-refused', Boolean(frame && frame.result && frame.result.isError === true && !frame.error));
    const text = frame && frame.result && frame.result.content[0] ? frame.result.content[0].text : '';
    check('reviewer-mr-thread-resolve-other-thread-names-real-author', text.indexOf('qa-user') !== -1);
  }
  {
    const { frame } = await callToolAsync('mr_thread_resolve', { mrIid: 7, discussionId: 'own-thread-qa' }, 'qa', FIXTURE_ENV);
    check('qa-mr-thread-resolve-own-thread-allowed', Boolean(frame && frame.result && frame.result.isError === false));
    const text = frame && frame.result && frame.result.content[0] ? frame.result.content[0].text : '';
    check('qa-mr-thread-resolve-own-thread-reached-handler', text.indexOf('stub-mr-thread-resolve-handler-ran') !== -1);
  }
  {
    const { frame } = await callToolAsync('mr_thread_resolve', { mrIid: 7, discussionId: 'own-thread-reviewer' }, 'qa', FIXTURE_ENV);
    check('qa-mr-thread-resolve-other-thread-refused', Boolean(frame && frame.result && frame.result.isError === true && !frame.error));
  }

  // DevOps calling what it normally calls: handoff_signal (its own tracker
  // carve-out) and mr_create with draft:true (its own Draft-MR creation —
  // narrowMrDraftOnly is untouched by this rework and still enforced: only
  // draft:true is allowed, proven by mcp-gitlab-permissions.test.sh already;
  // this just confirms the real call path reaches the same "allowed" result).
  {
    const { frame } = callTool('handoff_signal', { taskIid: 400 }, 'devops');
    check('devops-handoff-signal-allowed', Boolean(frame && frame.result && frame.result.isError === false));
  }
  {
    const { frame } = callTool('mr_create', { draft: true }, 'devops');
    check('devops-mr-create-draft-allowed', Boolean(frame && frame.result && frame.result.isError === false));
    const text = frame && frame.result && frame.result.content[0] ? frame.result.content[0].text : '';
    check('devops-mr-create-reached-handler', text.indexOf('stub-mr-create-handler-ran') !== -1);
  }

  // The boundary is exact: the SAME roles that just went through on their own
  // tools above are STILL refused an Architect-only tool — this rework widens
  // nothing beyond the narrowing rules actually touched by #334/#335.
  for (const role of ['coder', 'reviewer', 'qa', 'devops']) {
    const { frame } = callMrMerge(role);
    check(
      `${role}-still-refused-mr-merge-after-narrowing-change`,
      Boolean(frame && frame.result && frame.result.isError === true && !frame.error),
    );
  }

  if (failCount > 0) {
    process.exit(1);
  }
  caseGuard.reached();
  console.log('PERMISSION-GATE-HARNESS-ALL-PASS');
})().catch((err) => {
  console.error('PERMISSION-GATE-HARNESS-UNCAUGHT: ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
PERMEOF

set +e
PERM_OUTPUT="$(node "$WORK_DIR/perm-harness.cjs" "$SERVER" "$PERM_TOOLS_DIR" 2>&1)"
PERM_EXIT=$?
set -e

printf '%s\n' "$PERM_OUTPUT"

if [ "$PERM_EXIT" -ne 0 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [permission-gate-harness]: harness exited non-zero (see PASS/FAIL lines printed above)"
fi

# =====================================================================
# 4b. TASK #731 — "tools/list" serves each role ONLY the tools it may
#     call (policy.permittedToolsFor), against the REAL tools directory
#     and the REAL policy.cjs. Per role: listed set == permitted set
#     (the architect: every tool module). A non-permitted tool is still a
#     real tool on "tools/call" (a permission refusal, never "unknown
#     tool"), and an unset role is a fail-stop, never "list everything".
# =====================================================================

cat > "$WORK_DIR/list-harness.cjs" <<'LISTEOF'
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const serverPath = process.argv[2];
const policy = require(path.join(path.dirname(serverPath), 'policy.cjs'));
const toolsDir = path.join(path.dirname(serverPath), 'tools');

let failCount = 0;
function check(label, cond, detail) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + label + (cond || !detail ? '' : ' :: ' + detail));
  if (!cond) failCount++;
}

// Every tool module the real server registers (same shape test server.cjs applies).
const allNames = fs
  .readdirSync(toolsDir)
  .filter((n) => n.endsWith('.cjs'))
  .map((n) => require(path.join(toolsDir, n)))
  .filter((m) => m && typeof m.name === 'string' && typeof m.description === 'string' && m.inputSchema)
  .map((m) => m.name);

function run(role, requests) {
  const env = Object.assign({}, process.env);
  delete env.MCP_GITLAB_ROLE;
  if (role !== null) env.MCP_GITLAB_ROLE = role;
  const input = requests.map((r) => JSON.stringify(r)).join('\n') + '\n';
  const res = spawnSync(process.execPath, [serverPath], { input, encoding: 'utf8', env });
  return res.stdout.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

const listReq = { jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} };
for (const role of policy.ROLES) {
  const frames = run(role, [listReq]);
  const listed = frames[0].result.tools.map((t) => t.name).sort();
  const permitted = policy.permittedToolsFor(role);
  const expected = (permitted.includes('*') ? allNames : permitted).slice().sort();
  check('list-' + role + '-equals-permitted-set', JSON.stringify(listed) === JSON.stringify(expected),
    'listed ' + listed.length + ' vs expected ' + expected.length + '; extra=' + JSON.stringify(listed.filter((n) => !expected.includes(n))) + ' missing=' + JSON.stringify(expected.filter((n) => !listed.includes(n))));
  check('list-' + role + '-nonempty', listed.length > 0);
  if (!permitted.includes('*')) check('list-' + role + '-narrower-than-registry', listed.length < allNames.length);
}

// A non-permitted real tool: absent from the coder's list, but a permission refusal (not "unknown tool") on call.
const coderFrames = run('coder', [
  listReq,
  { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'mr_merge', arguments: { mrIid: 1, requireQaPassed: false } } },
]);
check('coder-list-omits-mr-merge', !coderFrames[0].result.tools.some((t) => t.name === 'mr_merge'));
check(
  'coder-call-of-unlisted-real-tool-is-permission-refusal',
  Boolean(coderFrames[1].result && coderFrames[1].result.isError === true && !coderFrames[1].error),
  JSON.stringify(coderFrames[1]).slice(0, 300),
);

// No role at all: an error frame naming the variable, never the full list.
const noRole = run(null, [listReq]);
check('list-without-role-is-error-frame', Boolean(noRole[0].error && /MCP_GITLAB_ROLE/.test(noRole[0].error.message) && !noRole[0].result));

if (failCount > 0) process.exit(1);
console.log('LIST-HARNESS-ALL-PASS');
LISTEOF

set +e
LIST_OUTPUT="$(node "$WORK_DIR/list-harness.cjs" "$SERVER" 2>&1)"
LIST_EXIT=$?
set -e

printf '%s\n' "$LIST_OUTPUT"

if [ "$LIST_EXIT" -ne 0 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [tools-list-per-role-harness]: harness exited non-zero (see PASS/FAIL lines printed above)"
fi

# =====================================================================
# 5. TASK #553 — an orderly stdin close journals a distinct "disconnect"
#    outcome. Piping a finite input through `node "$SERVER"` closes stdin
#    at EOF the instant the pipe's writer (this shell's own `printf`) is
#    done — the exact "client hung up cleanly" shape readline's own 'close'
#    event exists to catch, same mechanism as scenarios 2/3 above already
#    rely on to make the process exit at all. MCP_GITLAB_LOG_DIR points at a
#    scratch subdirectory (same convention tests/mcp-gitlab-supervisor.test.sh
#    already uses) so this assertion reads back a real, on-disk journal
#    file rather than the repository's own git-ignored default location.
# =====================================================================

DISCONNECT_LOG_DIR="$WORK_DIR/disconnect-logs"
mkdir -p "$DISCONNECT_LOG_DIR"

DISCONNECT_REQUEST="$(printf '%s\n%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{}}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"health","arguments":{"ok":true}}}')"

printf '%s\n' "$DISCONNECT_REQUEST" | env MCP_GITLAB_ROLE=coder MCP_GITLAB_LOG_DIR="$DISCONNECT_LOG_DIR" \
  node "$SERVER" >/dev/null 2>"$WORK_DIR/disconnect-stderr.txt"

DISCONNECT_JOURNAL_FILE="$DISCONNECT_LOG_DIR/coder-journal.log"
if [ -f "$DISCONNECT_JOURNAL_FILE" ]; then
  DISCONNECT_JOURNAL_CONTENT="$(cat "$DISCONNECT_JOURNAL_FILE")"
else
  DISCONNECT_JOURNAL_CONTENT=""
fi

assert_contains "stdin-close: journal carries a disconnect outcome" '"outcome":"disconnect"' "$DISCONNECT_JOURNAL_CONTENT"
assert_contains "stdin-close: disconnect entry names no tool" '"tool":null' "$DISCONNECT_JOURNAL_CONTENT"
assert_contains "stdin-close: disconnect reason names the cause" "stdin closed by client" "$DISCONNECT_JOURNAL_CONTENT"
# The preceding "health" tools/call must ALSO still be journaled normally —
# proving the new disconnect entry is an ADDITION, never a replacement of
# the ordinary per-call journaling.
assert_contains "stdin-close: the preceding tools/call is still journaled too" '"tool":"health","outcome":"ok"' "$DISCONNECT_JOURNAL_CONTENT"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all mcp-gitlab-server.test.sh cases passed (handshake + tools/list + call + refusal + malformed frame + stdout-protocol-only + missing/invalid configuration + per-role permission gate + per-role tools/list + stdin-close disconnect journaling)"
