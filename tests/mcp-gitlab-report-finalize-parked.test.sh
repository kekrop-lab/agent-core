#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-CLOSE-10 — report_finalize refuses while the Task is parked at status::awaiting-answer
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #847: report_finalize on a Task carrying
# status::awaiting-answer is refused under the named rule
# report-finalize-task-parked, BEFORE any write (the stub records every
# non-GET request: none may follow the refusal, and the report stays a
# draft); the same Task at status::review finalizes as before; the tool
# description names the refusal.
#
# The stub answers in the real GitLab CE shape: GET /issues/:iid returns
# {iid, state, closed_at, labels:[...]} with labels as plain strings.
#
# Usage: sh tests/mcp-gitlab-report-finalize-parked.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-finalize-parked-test.$$)"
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

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-finalize-parked-1234567890\n', 'utf8');

const PROJECT_ID = 1;

const failures = [];
function assertTrue(label, cond, detail) {
  if (!cond) failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
}

const reportOpen = require(path.join(toolsDir, 'report-open.cjs'));
const reportFinalize = require(path.join(toolsDir, 'report-finalize.cjs'));
const reportGet = require(path.join(toolsDir, 'report-get.cjs'));
const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));

function textOf(res) {
  return res.content[0].text;
}

ctxLib.getProjectConfig = () => ({
  schema: 'kekrop-mcp-gitlab-config/1', host: 'http://x', projectPath: 'g/p', projectId: 1, defaultBranch: 'master',
  labels: {}, roles: {}, testsAdded: { fixed: 0 },
});

const notesByTask = {};
let nextId = 1;
const labelsByTask = {};
const writes = []; // every non-GET request the stub saw while recording
let recordWrites = false;

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;
    const base = '/api/v4/projects/' + PROJECT_ID;
    if (recordWrites && req.method !== 'GET') writes.push(req.method + ' ' + pathname);
    function send(status, obj, extra) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extra));
      res.end(JSON.stringify(obj));
    }
    if (pathname === base + '/merge_requests' && req.method === 'GET') {
      send(200, [{ iid: 41, state: 'merged', source_branch: url.searchParams.get('source_branch'), title: 'MR 41', target_branch: 'master' }], { 'X-Next-Page': '' });
      return;
    }
    if (/\/resource_label_events$/.test(pathname) && req.method === 'GET') {
      send(200, [{ action: 'add', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:00:00.000Z' }], { 'X-Next-Page': '' });
      return;
    }
    if (pathname === base + '/pipelines' && req.method === 'GET') {
      send(200, [], { 'X-Next-Page': '' });
      return;
    }
    if (/\/merge_requests\/\d+\/(discussions|commits)$/.test(pathname) && req.method === 'GET') {
      send(200, /commits$/.test(pathname) ? [{ id: 'c1' }] : [], { 'X-Next-Page': '' });
      return;
    }
    // Task #1168: mining reads the MR resource (changes_count must equal the one diff served below).
    if (/\/merge_requests\/\d+$/.test(pathname) && req.method === 'GET') {
      send(200, { sha: 'head', changes_count: '1', diff_refs: { base_sha: 'base', head_sha: 'head' } });
      return;
    }
    if (/\/merge_requests\/\d+\/diffs$/.test(pathname) && req.method === 'GET') {
      send(200, [{ old_path: 'a', new_path: 'a', diff: '@@ -1 +1 @@\n-x\n+y\n' }], { 'X-Next-Page': '' });
      return;
    }
    if (pathname === base && req.method === 'GET') {
      send(200, { default_branch: 'master' });
      return;
    }
    if (pathname === base + '/repository/compare' && req.method === 'GET') {
      send(200, { commits: [], diffs: [] });
      return;
    }
    const issue = pathname.match(new RegExp('^' + base + '/issues/(\\d+)$'));
    if (issue && req.method === 'GET') {
      send(200, { iid: Number(issue[1]), state: 'opened', closed_at: null, labels: labelsByTask[issue[1]] || [] });
      return;
    }
    const m = pathname.match(new RegExp('^' + base + '/issues/(\\d+)/notes(?:/(\\d+))?$'));
    if (!m) {
      send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
      return;
    }
    const notes = (notesByTask[m[1]] = notesByTask[m[1]] || []);
    let parsed = {};
    try {
      parsed = bodyText ? JSON.parse(bodyText) : {};
    } catch (e) {
      parsed = {};
    }
    if (!m[2]) {
      if (req.method === 'GET') {
        send(200, notes, { 'X-Next-Page': '' });
        return;
      }
      const created = { id: nextId++, body: parsed.body, author: { username: 'teststub-architect' }, created_at: new Date().toISOString() };
      notes.push(created);
      send(201, created);
      return;
    }
    const note = notes.find((n) => n.id === Number(m[2]));
    if (!note) {
      send(404, { message: 'note not found in stub' });
      return;
    }
    if (req.method === 'PUT') note.body = parsed.body;
    send(200, note);
  });
});

const ANSWERS = { adoptionEntryText: 'no adoption entry: test', followUpsText: 'no follow-ups' };
let taskIid = 300;
async function freshTask(labels) {
  taskIid += 1;
  labelsByTask[taskIid] = labels;
  const branch = 'task/' + taskIid + '-x';
  const open = await reportOpen.handler({ taskIid, issue: null, branch });
  assertTrue('setup-open-' + taskIid, open.isError === false, textOf(open));
  return taskIid;
}
async function draftOf(iid) {
  return JSON.parse(textOf(await reportGet.handler({ taskIid: iid }))).report.draft;
}

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');

  // 1. parked Task with an open draft: refused under the named rule, no write, report unchanged
  const parked = await freshTask(['kind::feature', 'status::awaiting-answer', 'repo::x']);
  recordWrites = true;
  writes.length = 0;
  const r1 = await reportFinalize.handler(Object.assign({ taskIid: parked }, ANSWERS));
  recordWrites = false;
  assertTrue('parked-refused', r1.isError === true && /report-finalize-task-parked:/.test(textOf(r1)), textOf(r1));
  assertTrue(
    'parked-fix-text',
    /resume it to its parkedFrom stage first/.test(textOf(r1)) && /close it from its real stage/.test(textOf(r1)),
    textOf(r1),
  );
  assertTrue('parked-no-write-request', writes.length === 0, JSON.stringify(writes));
  assertTrue('parked-report-still-draft', (await draftOf(parked)) === true, 'report was finalized');

  // 2. the same Task at status::review finalizes as before
  const reviewing = await freshTask(['kind::feature', 'status::review', 'repo::x']);
  const r2 = await reportFinalize.handler(Object.assign({ taskIid: reviewing }, ANSWERS));
  assertTrue('review-finalizes', r2.isError === false, textOf(r2));
  assertTrue('review-report-final', (await draftOf(reviewing)) === false, 'report still draft');

  // 3. the tool description names the refusal
  assertTrue('description-names-refusal', /status::awaiting-answer/.test(reportFinalize.description), reportFinalize.description);

  server.close();
  if (failures.length) {
    process.stderr.write(failures.join('\n') + '\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: report_finalize refuses a Task parked at status::awaiting-answer before any write (MCP-CLOSE-10), ' +
      'finalizes the same Task at status::review, and the description names the refusal\n',
  );
}

main().catch((e) => {
  server.close();
  if (failures.length) process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
