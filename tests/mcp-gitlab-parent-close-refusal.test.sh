#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-CLOSE-13 - with parentOutcome close the parent's gates are evaluated before any write
# ---------------------------------------------------------------------------
# Oracle for the WORDING of item-close.cjs's parent-close refusal (agent-core
# Task #1050, child of Issue #1046): when a Task closes with parentOutcome
# "close" and the parent's own close gate refuses, the refusal names
# "Issue #<n> cannot be closed" exactly once, keeps the parent's reason and
# the `next` alternative. The requirement gates' reasons already open with
# that phrase; the wrapper must not prepend it again.
#
# Covered, each by its own named case:
#   - requirement gate refusing with a self-prefixed reason  -> phrase once, not doubled, reason and alternative kept
#   - classifier move illegal (reason without the prefix)    -> phrase once, not doubled, reason and alternative kept
#
# Same stub-server technique as tests/mcp-gitlab-parent-outcome.test.sh. The
# requirement gate is stubbed on the requirements-layer module, returning the
# shape the real gate produces. Deliberately at the repository ROOT, outside
# every vendored layer; picked up by the shared tests-core CI job's
# tests/mcp-gitlab-*.test.sh glob.
#
# Usage: sh tests/mcp-gitlab-parent-close-refusal.test.sh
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-parent-close-refusal-test.$$)"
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-parent-close-refusal-1234567890\n', 'utf8');

const PROJECT_ID = 1;
const FULL_PATH = 'kekrop-lab/agent-core/instructions';

let failCount = 0;
const failures = [];
function assertTrue(label, cond, detail) {
  if (!cond) {
    failCount += 1;
    failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
  }
}

const itemClose = require(path.join(toolsDir, 'item-close.cjs'));
const { renderReportComment } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));
const requirementsLayer = require(path.join(toolsDir, 'lib', 'requirements-layer.cjs'));
const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));
ctxLib.getProjectConfig = () => ({ defaultBranch: 'trunk' });

// Parent 914 refuses with the shape the real gate produces: the reason itself opens with "Issue #N cannot be closed:".
requirementsLayer.checkClose = async (client, projectId, branch, issue) => (
  issue.iid === 914
    ? { ok: false, rule: 'requirements', reason: 'Issue #914 cannot be closed: requirement RQ-5 is not implemented on the default branch' }
    : { ok: true }
);

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  return JSON.parse(textOf(res));
}

const items = new Map();
function seed(iid, type, labels, parentIid) {
  items.set(iid, { iid, type, state: 'opened', labels: new Set(labels), description: '', parentIid: parentIid || null });
}

const notesByIssue = new Map();
function injectFinalReport(iid) {
  notesByIssue.set(iid, [
    {
      id: 1,
      body: renderReportComment({
        schema: 'kekrop-task-report/1',
        task: iid,
        issue: null,
        branch: 'task/' + iid + '-x',
        mr: 900000 + iid,
        route: ['impl', 'review'],
        timing: { created: '2026-01-01T00:00:00.000Z' },
        dispatches: [],
        review: null,
        qa: null,
        pipelines: [],
        code: { commits: 1, files_changed: 1, loc_added: 1, loc_removed: 0, modules: [], tests_added: 0 },
        draft: false,
        adoptionEntryText: 'no adoption entry: test',
        followUpsText: 'no follow-ups',
      }),
    },
  ]);
}

const TASK_LABELS = ['kind::chore', 'status::review', 'repo::agent-core'];
const ISSUE_LABELS = ['kind::feature', 'issue::backlog', 'repo::agent-core'];
function task(iid, parentIid) {
  seed(iid, 'Task', TASK_LABELS, parentIid);
  injectFinalReport(iid);
}

// refusing requirement gate (reason already prefixed): Issue 914, sole open child 915
seed(914, 'Issue', ISSUE_LABELS);
task(915, 914);
// illegal classifier move: Issue 907 at an unrecognized issue:: state, sole open child 908
seed(907, 'Issue', ['kind::feature', 'issue::bogus', 'repo::agent-core']);
task(908, 907);

function shapeNode(item) {
  return {
    id: 'gid://gitlab/WorkItem/' + item.iid,
    iid: String(item.iid),
    title: 'fixture #' + item.iid,
    state: item.state === 'closed' ? 'CLOSED' : 'OPEN',
    workItemType: { name: item.type },
    widgets: [
      { description: item.description },
      { labels: { nodes: Array.from(item.labels).map((t) => ({ title: t })) } },
      {
        parent: item.parentIid ? { iid: String(item.parentIid) } : null,
        children: {
          nodes: Array.from(items.values())
            .filter((c) => c.parentIid === item.iid)
            .map((c) => ({ iid: String(c.iid), title: 'fixture #' + c.iid, state: c.state === 'closed' ? 'CLOSED' : 'OPEN', workItemType: { name: c.type } })),
        },
      },
    ],
  };
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;
    let parsedBody = {};
    if (bodyText) {
      try {
        parsedBody = JSON.parse(bodyText);
      } catch (e) {
        parsedBody = {};
      }
    }

    function send(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(obj));
    }

    if (req.method === 'POST' && pathname === '/api/graphql') {
      const q = String(parsedBody.query || '');
      if (q.indexOf('workItems(iids') !== -1) {
        const iids = ((parsedBody.variables || {}).iids || []).map(Number);
        const nodes = iids.map((iid) => items.get(iid)).filter(Boolean).map(shapeNode);
        send(200, { data: { project: { workItems: { nodes } } } });
        return;
      }
      send(200, { errors: [{ message: 'stub: unrecognized GraphQL query' }] });
      return;
    }

    const projectBase = '/api/v4/projects/' + PROJECT_ID;

    if (pathname === projectBase && req.method === 'GET') {
      send(200, { path_with_namespace: FULL_PATH });
      return;
    }

    if (pathname === projectBase + '/issues' && req.method === 'GET') {
      send(200, [], { 'X-Next-Page': '' });
      return;
    }

    const issueMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)$'));
    if (issueMatch) {
      const item = items.get(Number(issueMatch[1]));
      if (!item) {
        send(404, { message: '404 Issue Not Found' });
        return;
      }
      if (req.method === 'GET') {
        send(200, { iid: item.iid, state: item.state, labels: Array.from(item.labels), description: item.description });
        return;
      }
      if (req.method === 'PUT') {
        if (parsedBody.state_event === 'close') item.state = 'closed';
        send(200, { iid: item.iid, state: item.state, labels: Array.from(item.labels), description: item.description });
        return;
      }
    }

    const notesMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes$'));
    if (notesMatch && req.method === 'GET') {
      send(200, notesByIssue.get(Number(notesMatch[1])) || [], { 'X-Next-Page': '' });
      return;
    }

    send(404, { message: '404 stub: unrecognized route ' + req.method + ' ' + pathname });
  });
});

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // REP-CLOSE-13: the parent's own reason already opens with "Issue #N cannot be closed", so the wrapper must not
  // prepend that phrase a second time; each refusal carries it exactly once, with the reason and the alternative intact.
  for (const [label, taskIid, parentIid, reasonNeedle] of [
    ['requirement-gate', 915, 914, 'RQ-5 is not implemented'],
    ['classifier-move', 908, 907, 'alternative'],
  ]) {
    const res = await itemClose.handler({ iid: taskIid, parentOutcome: 'close' });
    assertTrue('close-refused-' + label, res.isError === true, textOf(res));
    // The refusal message is the `error` field; the gate's own detail copy beside it legitimately repeats the reason.
    const txt = jsonOf(res).error;
    const phrase = 'Issue #' + parentIid + ' cannot be closed';
    assertTrue('close-prefix-once-' + label, txt.split(phrase).length - 1 === 1, txt);
    assertTrue('close-prefix-not-doubled-' + label, !/cannot be closed: Issue #\d+ cannot be closed/.test(txt), txt);
    assertTrue('close-reason-kept-' + label, txt.includes(reasonNeedle) && /alternative: file the next Task/.test(txt), txt);
  }

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: item_close parent-close refusal (agent-core Task #1050) -- names "Issue #N cannot be closed" once, for a self-prefixed requirement-gate reason ' +
      'and for an illegal classifier move, keeping the parent reason and the next-Task alternative\n',
  );
}

main().catch((e) => {
  // Close the stub first: its listening socket would otherwise keep the
  // process alive, turning a thrown handler into a hang instead of a failure.
  server.close();
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
