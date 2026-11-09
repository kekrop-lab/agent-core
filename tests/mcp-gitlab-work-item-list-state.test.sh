#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for #804 (fact MCPT-32): work_item_list validated "state" only when
# "parent" was given; without "parent" an unknown word such as "bogus-state"
# went straight to GitLab's issues filter, which answers it with an empty
# list instead of a refusal. The contract: any state other than "opened" or
# "closed" is refused on BOTH paths, before any request, naming the invalid
# state and the allowed values.
#
# Runs against the WORKING TREE copy of tooling/mcp-gitlab/tools/
# work-item-list.cjs. Picked up by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob. Self-contained: one in-process stub HTTP
# server (Node stdlib, loopback, ephemeral port) that counts EVERY request,
# so "refused before any request" is measured, not assumed.
#
# Cases (MCPT-32):
#   1. no parent + state "bogus-state": isError, text names the state and
#      both allowed values, the stub received zero requests.
#   2. parent + state "bogus-state": same refusal, zero requests.
#   3. no parent + state "opened": still succeeds and reaches the stub with
#      state=opened (the validation does not reject valid words).
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -f "$TOOLS_DIR/work-item-list.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/work-item-list.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-work-item-list-state-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const workItemList = require(path.join(process.env.TOOLS_DIR, 'work-item-list.cjs'));
const workDir = process.env.WORK_DIR;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-do-not-use-1234567890\n', 'utf8');

const failures = [];
function assertTrue(label, cond, detail) {
  if (!cond) failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
}

const PROJECT_ID = 1;
const requests = [];

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, 'http://127.0.0.1');
  requests.push(req.method + ' ' + urlObj.pathname + urlObj.search);
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'X-Next-Page': '' });
  res.end('[]');
});

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // Resilient on purpose: against the unfixed code the with-parent path throws once the
  // stub cannot answer GraphQL; that must surface as a recorded case failure, not abort the runner.
  async function call(args) {
    try {
      return await workItemList.handler(args);
    } catch (err) {
      return { isError: false, content: [{ type: 'text', text: 'THROWN: ' + (err && err.message) }] };
    }
  }

  function textOf(res) {
    return res && res.content && res.content[0] ? String(res.content[0].text) : '';
  }

  // Case 1: no parent.
  requests.length = 0;
  const noParent = await call({ state: 'bogus-state' });
  const noParentText = textOf(noParent);
  assertTrue(
    'no-parent-invalid-state-refused-naming-state-and-allowed-values',
    noParent.isError === true && noParentText.includes('bogus-state') && noParentText.includes('opened') && noParentText.includes('closed'),
    JSON.stringify(noParent),
  );
  assertTrue(
    'no-parent-invalid-state-refused-before-any-request',
    requests.length === 0,
    'requests that reached the stub: ' + JSON.stringify(requests),
  );

  // Case 2: with parent.
  requests.length = 0;
  const withParent = await call({ parent: 10, state: 'bogus-state' });
  const withParentText = textOf(withParent);
  assertTrue(
    'with-parent-invalid-state-refused-naming-state-and-allowed-values',
    withParent.isError === true && withParentText.includes('bogus-state') && withParentText.includes('opened') && withParentText.includes('closed'),
    JSON.stringify(withParent),
  );
  assertTrue(
    'with-parent-invalid-state-refused-before-any-request',
    requests.length === 0,
    'requests that reached the stub: ' + JSON.stringify(requests),
  );

  // Case 3: a valid word is still passed through.
  requests.length = 0;
  const valid = await call({ state: 'opened' });
  assertTrue('no-parent-valid-state-ok', valid.isError === false, JSON.stringify(valid));
  assertTrue(
    'no-parent-valid-state-reaches-gitlab',
    requests.length === 1 && requests[0].includes('state=opened'),
    'requests that reached the stub: ' + JSON.stringify(requests),
  );

  server.close();

  if (failures.length > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('\nERROR: ' + failures.length + ' case(s) failed\n');
    process.exit(1);
  }
  caseGuard.reached();
  console.log(
    'OK: all mcp-gitlab-work-item-list-state.test.sh cases passed (work_item_list refuses an invalid state ' +
      'on both paths before any request, naming the state and the allowed values, and still passes "opened" through (#804))',
  );
}

main().catch((err) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + (err && err.stack ? err.stack : err) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
