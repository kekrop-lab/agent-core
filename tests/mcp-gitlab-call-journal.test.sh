#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/call-journal.cjs and its wiring into
# tooling/mcp-gitlab/server.cjs's own handleToolsCall (Task #498 — "Give the
# MCP GitLab server a bounded log, so a crash and a refusal both leave
# evidence", the second piece: "the server's own call journal"). Same shape
# as its sibling oracles in this family: at the repository ROOT, outside
# every vendored layer, driving WORKING TREE copies as real subprocesses —
# never through any already-running session's own MCP connection
# (TOOL-HOOKRT-6).
#
# Scenarios:
#   1. UNIT LEVEL — call-journal.cjs's own record()/journalFilePath():
#      writes a well-formed JSON line naming tool/server/role/outcome/
#      reason/durationMs; a call carrying no role still gets journaled
#      (server/role null, never dropped); NEVER THROWS even when the log
#      directory cannot be created; a REASON is redacted before it is
#      written (a secret-shaped env var's value never reaches the file) and
#      capped in length.
#   2. INTEGRATION — a real server.cjs subprocess, MCP_GITLAB_TOOLS_DIR
#      pointed at a scratch "health" stub whose handler is driven by its
#      own arguments (ok / refusal / throw), exercising the actual
#      exit-point wiring in handleToolsCall: an "ok" call journals
#      outcome:"ok"; the tool's own business refusal AND the per-role
#      permission gate's refusal both journal outcome:"refusal" (the same
#      documented taxonomy server.cjs's own header already uses); an
#      unknown tool name, a schema-invalid call and a handler that throws
#      all journal outcome:"error"; every record's own durationMs is a
#      non-negative number. Since Task #553, this same run's subprocess
#      also closes stdin at EOF (spawnSync's own `input` string is fully
#      written before the process starts), so the journal ALSO carries one
#      `tool: null, outcome: "disconnect"` entry from `main()`'s own
#      stdin-close handler — filtered out by that shape before counting the
#      six tool-call records, then asserted separately as its own case.
#
# Usage: sh tests/mcp-gitlab-call-journal.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-DIAG-3 — every tool call is journaled with outcome and memory use
#   MCP-DIAG-4 — the outcome is ok, refusal, error or disconnect
#   MCP-DIAG-5 — a client disconnect is journaled
#   MCP-DIAG-13 — secret-shaped values are redacted from the journal reason
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
CALL_JOURNAL="$REPO_ROOT/tooling/mcp-gitlab/call-journal.cjs"
SERVER="$REPO_ROOT/tooling/mcp-gitlab/server.cjs"

[ -f "$CALL_JOURNAL" ] || { echo "ERROR: call-journal.cjs not found at $CALL_JOURNAL" >&2; exit 1; }
[ -f "$SERVER" ] || { echo "ERROR: server.cjs not found at $SERVER" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-call-journal-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# agent-core Task #578: MCP_GITLAB_PROJECT_CONFIG is now mandatory for the
# REAL server.cjs subprocess §2 below drives. This file is not about
# project-config behaviour at all, so a single minimal, valid fixture is
# exported here, once, for the whole file (§1 is pure in-process
# call-journal.cjs logic and never spawns a server at all, so it is
# unaffected either way).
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

# =====================================================================
# 1. Unit level — call-journal.cjs directly.
# =====================================================================
cat > "$WORK_DIR/harness-unit.cjs" <<'HARNESSEOF'
'use strict';
const fs = require('fs');
const path = require('path');

const callJournalPath = process.argv[2];
const workDir = process.argv[3];

let failCount = 0;
function check(label, cond) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + label);
  if (!cond) failCount++;
}

function readLines(file) {
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l));
}

// Basic record shape.
process.env.MCP_GITLAB_LOG_DIR = path.join(workDir, 'basic-logs');
const callJournal = require(callJournalPath);
callJournal.record({ tool: 'health', role: 'coder', outcome: 'ok', reason: null, durationMs: 12.7 });
const basicFile = callJournal.journalFilePath('coder');
check('journal-file-created-at-expected-path', basicFile === path.join(process.env.MCP_GITLAB_LOG_DIR, 'coder-journal.log'));
const basicLines = readLines(basicFile);
check('journal-one-line-written', basicLines.length === 1);
check('journal-tool-name-recorded', basicLines[0].tool === 'health');
check('journal-server-name-namespaced-by-role', basicLines[0].server === 'mcp-gitlab-coder');
check('journal-outcome-recorded', basicLines[0].outcome === 'ok');
check('journal-reason-null-when-none-given', basicLines[0].reason === null);
check('journal-duration-rounded-to-integer', basicLines[0].durationMs === 13);
check('journal-timestamp-is-iso-string', typeof basicLines[0].ts === 'string' && !Number.isNaN(Date.parse(basicLines[0].ts)));

// A call with no role is still journaled, honestly.
callJournal.record({ tool: 'health', role: null, outcome: 'error', reason: 'no role set', durationMs: 1 });
const noRoleFile = callJournal.journalFilePath(null);
check('journal-no-role-still-journals-under-unknown-role-file', noRoleFile.endsWith('unknown-role-journal.log'));
const noRoleLines = readLines(noRoleFile);
check('journal-no-role-record-has-null-role-and-server', noRoleLines[0].role === null && noRoleLines[0].server === null);

// Reason redaction: a secret-shaped env var's value must never reach the file.
process.env.MCP_GITLAB_TEST_TOKEN = 'journal-secret-value-99999999';
callJournal.record({
  tool: 'variable_set',
  role: 'devops',
  outcome: 'refusal',
  reason: 'refused: value journal-secret-value-99999999 already set',
  durationMs: 2,
});
const devopsFile = callJournal.journalFilePath('devops');
const devopsRaw = fs.readFileSync(devopsFile, 'utf8');
check('journal-reason-never-carries-the-raw-secret-value', !devopsRaw.includes('journal-secret-value-99999999'));
check('journal-reason-carries-the-redaction-marker-instead', devopsRaw.includes('[REDACTED]'));

// A very long reason is capped, not written unbounded.
callJournal.record({ tool: 'health', role: 'qa', outcome: 'error', reason: 'z'.repeat(5000), durationMs: 0 });
const qaLines = readLines(callJournal.journalFilePath('qa'));
check('journal-reason-length-is-capped', qaLines[0].reason.length < 5000);

// Task #771: every line carries a `mem` sample of this process, so a later
// 0xC0000409 crash can be correlated with memory growth.
const MEM_FIELDS = ['rss', 'heapTotal', 'heapUsed', 'external', 'arrayBuffers'];
const memOk = basicLines[0].mem !== null && typeof basicLines[0].mem === 'object';
check('journal-line-carries-mem-object', memOk);
for (const k of MEM_FIELDS) {
  const v = memOk ? basicLines[0].mem[k] : undefined;
  check('journal-mem-' + k + '-is-positive-integer', Number.isInteger(v) && v > 0);
}
check(
  'journal-mem-has-exactly-the-five-fields',
  memOk && Object.keys(basicLines[0].mem).sort().join(',') === MEM_FIELDS.slice().sort().join(','),
);

// A sampling failure must write mem:null and still write the line.
process.env.MCP_GITLAB_LOG_DIR = path.join(workDir, 'mem-fail-logs');
const realMemoryUsage = process.memoryUsage;
process.memoryUsage = () => {
  throw new Error('forced memoryUsage failure');
};
let memThrew = false;
try {
  callJournal.record({ tool: 'health', role: 'reviewer', outcome: 'ok', reason: null, durationMs: 3 });
} catch {
  memThrew = true;
} finally {
  process.memoryUsage = realMemoryUsage;
}
check('journal-record-never-throws-when-memory-sampling-fails', memThrew === false);
const memFailLines = readLines(callJournal.journalFilePath('reviewer'));
check('journal-line-still-written-when-memory-sampling-fails', memFailLines.length === 1 && memFailLines[0].tool === 'health');
check('journal-mem-is-null-when-memory-sampling-fails', memFailLines.length === 1 && memFailLines[0].mem === null);

// NEVER THROWS — an impossible log directory (a path component that is a
// plain file, not a directory).
const blockerFile = path.join(workDir, 'blocker-is-a-file');
fs.writeFileSync(blockerFile, 'not a directory');
process.env.MCP_GITLAB_LOG_DIR = path.join(blockerFile, 'nested', 'logs');
let threw = false;
try {
  callJournal.record({ tool: 'health', role: 'runner', outcome: 'ok', reason: null, durationMs: 0 });
} catch {
  threw = true;
}
check('journal-record-never-throws-on-impossible-directory', threw === false);

if (failCount > 0) process.exit(1);
console.log('UNIT-HARNESS-ALL-PASS');
HARNESSEOF

set +e
UNIT_OUTPUT="$(node "$WORK_DIR/harness-unit.cjs" "$CALL_JOURNAL" "$WORK_DIR/unit" 2>&1)"
UNIT_EXIT=$?
set -e
printf '%s\n' "$UNIT_OUTPUT"

FAIL_COUNT=0
if [ "$UNIT_EXIT" -ne 0 ] || ! printf '%s' "$UNIT_OUTPUT" | grep -q 'UNIT-HARNESS-ALL-PASS'; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

# =====================================================================
# 2. Integration — a real server.cjs subprocess, driving the actual
#    handleToolsCall exit points.
# =====================================================================
TOOLS_DIR="$WORK_DIR/tools"
mkdir -p "$TOOLS_DIR"
cat > "$TOOLS_DIR/health.cjs" <<'STUBEOF'
'use strict';
module.exports = {
  name: 'health',
  description: 'Stub health tool driven by its own "mode" argument (Task #498 oracle only).',
  inputSchema: {
    type: 'object',
    properties: { mode: { type: 'string' } },
    required: ['mode'],
    additionalProperties: false,
  },
  handler(args) {
    if (args.mode === 'ok') {
      return { isError: false, content: [{ type: 'text', text: 'OK' }] };
    }
    if (args.mode === 'refuse') {
      return { isError: true, content: [{ type: 'text', text: JSON.stringify({ error: 'business refusal' }) }] };
    }
    if (args.mode === 'throw') {
      throw new Error('handler blew up on purpose');
    }
    return { isError: false, content: [{ type: 'text', text: 'unexpected mode' }] };
  },
};
STUBEOF

# A test-only stub standing in for the real Architect-only "mr_merge" tool —
# same NAME (the only thing checkToolPermission actually keys on), so
# calling it as "coder" below exercises the REAL, unmodified policy.cjs
# permission matrix through the server's own request path (same idiom
# tests/mcp-gitlab-server.test.sh's own permission-gate oracle already
# uses), never a live GitLab call.
cat > "$TOOLS_DIR/mr-merge.cjs" <<'STUBEOF'
'use strict';
module.exports = {
  name: 'mr_merge',
  description: 'Test-only stub for tests/mcp-gitlab-call-journal.test.sh\'s own permission-gate case.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  handler() {
    return { content: [{ type: 'text', text: 'stub-mr-merge-handler-ran' }], isError: false };
  },
};
STUBEOF

INTEGRATION_LOG_DIR="$WORK_DIR/integration-logs"
cat > "$WORK_DIR/harness-integration.cjs" <<'HARNESSEOF'
'use strict';
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const serverPath = process.argv[2];
const toolsDir = process.argv[3];
const logDir = process.argv[4];

const requestLines = [
  JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'health', arguments: { mode: 'ok' } } }),
  JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'health', arguments: { mode: 'refuse' } } }),
  JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'health', arguments: { mode: 'throw' } } }),
  JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'does-not-exist', arguments: {} } }),
  JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'health', arguments: { mode: 'ok', extra: 'not allowed by schema' } } }),
  JSON.stringify({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'mr_merge', arguments: {} } }),
];
const input = requestLines.join('\n') + '\n';

const env = Object.assign({}, process.env, {
  MCP_GITLAB_ROLE: 'coder',
  MCP_GITLAB_TOOLS_DIR: toolsDir,
  MCP_GITLAB_LOG_DIR: logDir,
});
const result = spawnSync(process.execPath, [serverPath], { input, encoding: 'utf8', env });

let failCount = 0;
function check(label, cond) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + label);
  if (!cond) failCount++;
}

check('server-exit-code-zero', result.status === 0);

const journalFile = path.join(logDir, 'coder-journal.log');
let lines = [];
try {
  lines = fs
    .readFileSync(journalFile, 'utf8')
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((l) => JSON.parse(l));
} catch (e) {
  check('journal-file-readable', false);
}
// Task #553 — spawnSync's own `input` string is fully written and the pipe
// closed before the subprocess is even started, so `main()`'s own
// stdin-close handler ALWAYS fires here too, adding one more record beyond
// the six "tools/call" ones: a `tool: null`, `outcome: 'disconnect'` line,
// never one of the six this assertion is actually about. Filtered out here
// by its own distinguishing shape (`tool === null`) rather than by
// position, then asserted separately below — the SAME "match by content,
// never by position" discipline this file's own next comment already
// states for the six tool-call records.
const toolCallLines = lines.filter((l) => l.tool !== null);
check('journal-has-one-record-per-call', toolCallLines.length === 6);

const disconnectRecord = findRecord((l) => l.tool === null && l.outcome === 'disconnect');
check('journal-also-records-the-stdin-close-as-a-distinct-disconnect-entry', Boolean(disconnectRecord));
check(
  'disconnect-entry-reason-names-the-cause',
  Boolean(disconnectRecord) && typeof disconnectRecord.reason === 'string' && disconnectRecord.reason.includes('stdin closed by client'),
);

// server.cjs dispatches every "tools/call" line WITHOUT awaiting the
// previous one (handleMessage's own "tools/call" case, by design — see its
// own comment), so records do NOT necessarily land in request-submission
// order: a call whose own exit point is reached with no real `await`
// suspension in between (unknown tool, schema-invalid, a permission
// refusal, a handler that throws SYNCHRONOUSLY) finishes — journal entry
// included — before one that genuinely awaits its own handler, REGARDLESS
// of which request arrived first. This is pre-existing server.cjs
// behaviour (the SAME reordering is already visible on the stdout response
// frames, unchanged by this Task) — matching records by their own content
// below, never by array position, is what a correct oracle for this file
// has to do.
function findRecord(predicate) {
  return lines.find(predicate);
}

const okRecord = findRecord((l) => l.tool === 'health' && l.outcome === 'ok');
check('ok-call-journaled-ok', Boolean(okRecord) && okRecord.reason === null);
check('ok-call-duration-is-non-negative-number', Boolean(okRecord) && typeof okRecord.durationMs === 'number' && okRecord.durationMs >= 0);

const refuseRecord = findRecord((l) => l.tool === 'health' && l.outcome === 'refusal');
check('handler-refusal-journaled-as-refusal-not-error', Boolean(refuseRecord) && refuseRecord.reason === 'business refusal');

const throwRecord = findRecord((l) => l.tool === 'health' && l.outcome === 'error' && typeof l.reason === 'string' && l.reason.includes('blew up on purpose'));
check('handler-throw-journaled-as-error', Boolean(throwRecord));

const unknownToolRecord = findRecord((l) => l.tool === 'does-not-exist');
check(
  'unknown-tool-journaled-as-error-with-tool-name-preserved',
  Boolean(unknownToolRecord) && unknownToolRecord.outcome === 'error',
);

const schemaInvalidRecord = findRecord((l) => l.tool === 'health' && l.outcome === 'error' && typeof l.reason === 'string' && l.reason.includes('extra'));
check('schema-invalid-call-journaled-as-error', Boolean(schemaInvalidRecord));

const permissionRecord = findRecord((l) => l.tool === 'mr_merge');
check(
  'permission-gate-refusal-journaled-as-refusal-naming-the-tool',
  Boolean(permissionRecord) && permissionRecord.outcome === 'refusal' && typeof permissionRecord.reason === 'string' && permissionRecord.reason.includes('mr_merge'),
);

if (failCount > 0) process.exit(1);
console.log('INTEGRATION-HARNESS-ALL-PASS');
HARNESSEOF

set +e
INTEGRATION_OUTPUT="$(node "$WORK_DIR/harness-integration.cjs" "$SERVER" "$TOOLS_DIR" "$INTEGRATION_LOG_DIR" 2>&1)"
INTEGRATION_EXIT=$?
set -e
printf '%s\n' "$INTEGRATION_OUTPUT"

if [ "$INTEGRATION_EXIT" -ne 0 ] || ! printf '%s' "$INTEGRATION_OUTPUT" | grep -q 'INTEGRATION-HARNESS-ALL-PASS'; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "FAIL: $FAIL_COUNT call-journal.cjs scenario(s) failed (see PASS/FAIL lines above)" >&2
  exit 1
fi

echo "OK: call-journal.cjs unit contract + server.cjs handleToolsCall journal wiring (ok/refusal/error, permission gate, redaction, never-throws) all passed"
