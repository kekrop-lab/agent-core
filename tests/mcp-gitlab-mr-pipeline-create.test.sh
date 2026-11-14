#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the mr_pipeline_create tool (#1081, child of Issue #1077):
# tooling/mcp-gitlab/tools/mr-pipeline-create.cjs. Same shape as
# tests/mcp-gitlab-mr-close.test.sh: deliberately at the repository ROOT,
# against the WORKING TREE copy of tooling/mcp-gitlab/, picked up by the
# tests-core CI job through its tests/mcp-gitlab-*.test.sh glob.
#
# Self-contained: an in-process stub HTTP GitLab on loopback, a throwaway PAT
# file in a scratch directory, no network, no real token. Needs node.
#
# Cases:
#   1. args validation: mrIid omitted -> refused, rule "args"; nothing fetched.
#   2. An OPEN MR: one POST .../merge_requests/:iid/pipelines, the result names
#      the new pipeline id, status and URL.
#   3. A MERGED MR and a CLOSED MR are refused, rule "mr-state", naming the
#      state, and no POST reaches the stub.
#   4. GitLab rejecting the POST is reported, rule "pipeline-create".
#   (Architect-only routing is asserted in tests/mcp-gitlab-permissions.test.sh.)
#
# Usage: sh tests/mcp-gitlab-mr-pipeline-create.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-PIPE-10 — a new Architect-only tool starts a merge-request pipeline for an open MR and returns its id and URL
#   MCP-MR-48 — the gate's refusal names the next step: start a merge-request pipeline with the Architect tool
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
TOOLS_DIR="$MCP_DIR/tools"

[ -f "$TOOLS_DIR/mr-pipeline-create.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-pipeline-create.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-mr-pipeline-create-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const tool = require(path.join(toolsDir, 'mr-pipeline-create.cjs'));

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-do-not-use-1234567890\n', 'utf8');

let failCount = 0;
const failures = [];
function assertTrue(label, cond, detail) {
  if (!cond) {
    failCount += 1;
    failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
  }
}

const PROJECT_ID = 1;
const mrs = new Map(); // iid -> mr
const posts = []; // iids a pipeline POST reached
let requests = 0;
let postMode = 'ok'; // 'ok' | 'reject'

const server = http.createServer((req, res) => {
  req.on('data', () => {});
  req.on('end', () => {
    requests += 1;
    const p = new URL(req.url, 'http://127.0.0.1').pathname;
    const base = '/api/v4/projects/' + PROJECT_ID + '/merge_requests';
    function json(status, obj) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    }
    const get = p.match(new RegExp('^' + base + '/(\\d+)$'));
    if (get && req.method === 'GET') {
      const mr = mrs.get(Number(get[1]));
      return mr ? json(200, mr) : json(404, { message: '404 Not found' });
    }
    const post = p.match(new RegExp('^' + base + '/(\\d+)/pipelines$'));
    if (post && req.method === 'POST') {
      const iid = Number(post[1]);
      posts.push(iid);
      if (postMode === 'reject') return json(403, { message: 'stub: pipeline creation is not allowed' });
      return json(201, { id: 5000 + iid, status: 'created', web_url: 'http://127.0.0.1/pipelines/' + (5000 + iid) });
    }
    json(404, { message: 'not found in stub: ' + req.method + ' ' + p });
  });
});

function text(res) {
  return res.content[0].text;
}

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // Case 1: args validation, no network.
  const argsRes = await tool.handler({});
  assertTrue('args-refused', argsRes.isError === true && /\(args\)/.test(text(argsRes)), JSON.stringify(argsRes));
  assertTrue('args-no-network', requests === 0, 'requests: ' + requests);

  // Case 2: an open MR gets one pipeline, id and URL returned.
  mrs.set(2, { iid: 2, state: 'opened', source_branch: 'task/1081-x' });
  const okRes = await tool.handler({ mrIid: 2 });
  assertTrue('open-ok', okRes.isError === false, JSON.stringify(okRes));
  assertTrue('open-one-post', posts.length === 1 && posts[0] === 2, 'posts: ' + JSON.stringify(posts));
  assertTrue('open-names-id-and-url', text(okRes).includes('5002') && text(okRes).includes('http://127.0.0.1/pipelines/5002'), text(okRes));

  // Case 3: merged and closed MRs are refused before any POST.
  const before = posts.length;
  mrs.set(3, { iid: 3, state: 'merged', source_branch: 'task/1081-y' });
  mrs.set(4, { iid: 4, state: 'closed', source_branch: 'task/1081-z' });
  const mergedRes = await tool.handler({ mrIid: 3 });
  const closedRes = await tool.handler({ mrIid: 4 });
  assertTrue('merged-refused', mergedRes.isError === true && /\(mr-state\)/.test(text(mergedRes)) && text(mergedRes).includes('"merged"'), text(mergedRes));
  assertTrue('closed-refused', closedRes.isError === true && /\(mr-state\)/.test(text(closedRes)) && text(closedRes).includes('"closed"'), text(closedRes));
  assertTrue('refused-no-post', posts.length === before, 'a POST reached the stub for a merged/closed MR: ' + JSON.stringify(posts));

  // Case 4: GitLab rejecting the POST is reported, not swallowed.
  postMode = 'reject';
  const rejectRes = await tool.handler({ mrIid: 2 });
  assertTrue('reject-reported', rejectRes.isError === true && /\(pipeline-create\)/.test(text(rejectRes)), text(rejectRes));
  postMode = 'ok';

  server.close();
  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-mr-pipeline-create.test.sh cases passed (args validation, an open MR gets one pipeline and the ' +
      'id and URL come back, a merged or closed MR is refused before any POST, a GitLab rejection is reported)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  server.close();
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
