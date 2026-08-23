#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/server.cjs, the stdio JSON-RPC skeleton for
# this repository's own GitLab MCP server (#248, this Task: #250). Same
# shape and spirit as tests/mine-severity.test.sh and its siblings:
# deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — nothing here is added to .claude/instructions.yml and
# the drift manifest does not grow. Runs against the WORKING TREE copy of
# tooling/mcp-gitlab/server.cjs and its own tools/health.cjs, not a vendored
# one. Self-contained: no token, no network, no GitLab API call.
#
# This is the single `mcp-gitlab-test` CI job's own oracle for the skeleton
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
#
# Usage: sh tests/mcp-gitlab-server.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SERVER="$REPO_ROOT/tooling/mcp-gitlab/server.cjs"

[ -f "$SERVER" ] || { echo "ERROR: server script not found at $SERVER" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-server-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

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

const result = spawnSync(process.execPath, [serverPath], { input, encoding: 'utf8' });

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

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all mcp-gitlab-server.test.sh cases passed (handshake + tools/list + call + refusal + malformed frame + stdout-protocol-only + missing/invalid configuration)"
