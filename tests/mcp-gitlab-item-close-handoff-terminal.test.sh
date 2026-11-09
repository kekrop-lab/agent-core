#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-CLOSE-5 - the close removes handoff::done together with the terminal status label in one request
# ---------------------------------------------------------------------------
# Oracle for item-close.cjs's own HANDOFF::DONE SWEEP, now documented as the
# TERMINAL ACCEPTANCE of a Task's last handoff (agent-core Task #559): "the
# last handoff of a Task's life is accepted by the close itself, never by
# moving the Task through a stage in order to shed the label". The sweep
# code itself is not new (#302 gap 2) — this file pins the PROPERTY the
# Task's own decision leans on, so a future refactor of item_close's Task
# arm cannot silently drop it: a Task at status::review carrying
# handoff::done closes with ONE request whose remove_labels contains BOTH
# handoff::done and status::review, and which adds no status label.
#
# Same shape and spirit as tests/mcp-gitlab-item-close-report-gate.test.sh
# (same stub-server technique, same in-memory work-item store) — deliberately
# a NEW, standalone file rather than an addition to that one, since its own
# subject (the report-completeness gate) is unrelated to this property.
# Deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — nothing here is added to .claude/instructions.yml and
# the drift manifest does not grow. Picked up by the shared tests-core
# CI job (#250) via its tests/mcp-gitlab-*.test.sh glob — this file adds no
# CI job of its own and edits neither .gitlab-ci.yml nor
# .claude/project_params.md.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server this file starts itself, on loopback (127.0.0.1, ephemeral
# port), speaks both the GraphQL surface (workItems(iids:...)) and the REST
# surface (project, issues GET/PUT, issues/:iid/notes GET-list) item-close.cjs
# actually calls. The report note fixture is injected directly into the
# stub's own note store via renderReportComment, the same technique
# tests/mcp-gitlab-item-close-report-gate.test.sh already uses, so the
# Task-arm report gate (#486) passes and the close itself is reached.
#
# Genuine oracle, not merely a passing assertion: this test was run by hand
# against a temporarily mutated copy of item-close.cjs with the
# `if (labelTitles.includes(HANDOFF_LABEL)) removeLabels.push(HANDOFF_LABEL);`
# line removed, confirmed to FAIL (the handoff::done-in-remove-labels
# assertion below), then the mutation was reverted before this file was
# committed — see this Task's own final summary for the exact before/after
# output.
#
# Usage: sh tests/mcp-gitlab-item-close-handoff-terminal.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-item-close-handoff-terminal-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way every sibling oracle's own runner
# already is).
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-item-close-handoff-terminal-1234567890\n', 'utf8');

const PROJECT_ID = 1;
const FULL_PATH = 'kekrop-lab/agent-core/instructions';

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

const itemClose = loadTool('item-close.cjs');
const { renderReportComment } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));

function textOf(res) {
  return res.content[0].text;
}

// ---- stub GitLab: REST + GraphQL, one project, in-memory work items ------
const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };
function gidWI(iid) {
  return 'gid://gitlab/WorkItem/' + iid;
}

const items = new Map();
function seed(iid, type, labels) {
  items.set(iid, { iid, gid: gidWI(iid), type, state: 'opened', labels: new Set(labels) });
}

const notesByIssue = new Map();
let nextNoteId = 1;
function injectReportNote(iid, report) {
  const note = { id: nextNoteId, body: renderReportComment(report) };
  nextNoteId += 1;
  if (!notesByIssue.has(iid)) notesByIssue.set(iid, []);
  notesByIssue.get(iid).push(note);
  return note.id;
}

function baseReport(iid, overrides) {
  return Object.assign(
    {
      schema: 'kekrop-task-report/1',
      task: iid,
      issue: null,
      branch: 'task/' + iid + '-x',
      mr: null,
      route: null,
      timing: null,
      dispatches: [],
      review: null,
      qa: null,
      pipelines: null,
      code: null,
      draft: true,
    },
    overrides,
  );
}

// The one fixture: a Task at status::review, carrying handoff::done — the
// exact shape the Task's own decision names as the accepted consequence
// (the Reviewer's approving handoff, unaccepted for the whole span between
// approval and merge) — with a schema-valid, complete finalized report so
// the Task-arm report gate (#486) does not itself refuse the close first.
seed(700, 'Task', ['kind::chore', 'status::review', 'handoff::done', 'repo::agent-core']);
injectReportNote(
  700,
  baseReport(700, {
    draft: false,
    mr: 900700,
    route: ['impl', 'review'],
    timing: { created: '2026-01-01T00:00:00.000Z' },
    pipelines: [],
    code: { commits: 1, files_changed: 1, loc_added: 1, loc_removed: 0, modules: [], tests_added: 0 },
    dispatches: [],
    adoptionEntryText: 'no adoption entry: test',
    followUpsText: 'no follow-ups',
  }),
);

function shapeNode(item) {
  return {
    id: item.gid,
    iid: String(item.iid),
    title: 'fixture #' + item.iid,
    state: item.state === 'closed' ? 'CLOSED' : 'OPEN',
    workItemType: { name: item.type },
    widgets: [
      { description: '' },
      { labels: { nodes: Array.from(item.labels).map((t) => ({ title: t })) } },
      { parent: null, children: { nodes: [] } },
    ],
  };
}

function handleGraphQL(body) {
  const q = String(body.query || '');
  const variables = body.variables || {};
  if (q.indexOf('workItems(iids') !== -1) {
    const iids = (variables.iids || []).map(Number);
    const nodes = iids.map((iid) => items.get(iid)).filter(Boolean).map(shapeNode);
    return { data: { project: { workItems: { nodes } } } };
  }
  return { errors: [{ message: 'stub: unrecognized GraphQL query' }] };
}

const requestLog = [];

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
    requestLog.push({ method: req.method, pathname, body: parsedBody });

    function send(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(obj));
    }

    if (req.method === 'POST' && pathname === '/api/graphql') {
      send(200, handleGraphQL(parsedBody));
      return;
    }

    const projectBase = '/api/v4/projects/' + PROJECT_ID;

    if (pathname === projectBase && req.method === 'GET') {
      send(200, { path_with_namespace: FULL_PATH });
      return;
    }

    const issueMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)$'));
    if (issueMatch) {
      const iid = Number(issueMatch[1]);
      const item = items.get(iid);
      if (req.method === 'PUT') {
        if (!item) {
          send(404, { message: '404 Issue Not Found' });
          return;
        }
        if (typeof parsedBody.add_labels === 'string' && parsedBody.add_labels.trim() !== '') {
          parsedBody.add_labels.split(',').forEach((l) => item.labels.add(l));
        }
        if (typeof parsedBody.remove_labels === 'string' && parsedBody.remove_labels.trim() !== '') {
          parsedBody.remove_labels.split(',').forEach((l) => item.labels.delete(l));
        }
        if (parsedBody.state_event === 'close') item.state = 'closed';
        send(200, { iid: item.iid, state: item.state, labels: Array.from(item.labels) });
        return;
      }
    }

    const notesCollectionMatch = pathname.match(
      new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes$'),
    );
    if (notesCollectionMatch && req.method === 'GET') {
      const iid = Number(notesCollectionMatch[1]);
      send(200, notesByIssue.get(iid) || [], { 'X-Next-Page': '' });
      return;
    }

    send(404, { message: '404 stub: unrecognized route ' + req.method + ' ' + pathname });
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function putRequestsFor(iid) {
  return requestLog.filter((r) => r.method === 'PUT' && r.pathname === '/api/v4/projects/' + PROJECT_ID + '/issues/' + iid);
}

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // A Task close reads the stack/ui selection at the project's default branch, so the project config
  // must be loaded like the live server loads it; this stub serves no repository file, so the layer reads as off.
  const configPath = path.join(workDir, 'mcp-gitlab-item-close-handoff-terminal-project-config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: 'kekrop-lab/agent-core/instructions',
      projectId: PROJECT_ID,
      defaultBranch: 'trunk',
      labels: { repo: 'repo::agent-core' },
      roles: {},
      naming: {},
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = configPath;
  require(path.join(toolsDir, '..', 'context.cjs')).loadAndCacheProjectConfig();

  const res = await itemClose.handler({ iid: 700 });
  assertTrue('close-succeeds', res.isError === false, textOf(res));
  assertTrue('item-actually-closed', items.get(700).state === 'closed', JSON.stringify(items.get(700)));

  const puts = putRequestsFor(700);
  assertTrue('exactly-one-put', puts.length === 1, JSON.stringify(puts));

  if (puts.length === 1) {
    const body = puts[0].body;
    const removeLabels = typeof body.remove_labels === 'string' ? body.remove_labels.split(',') : [];
    assertTrue(
      'remove-labels-contains-handoff-done',
      removeLabels.includes('handoff::done'),
      JSON.stringify(body),
    );
    assertTrue(
      'remove-labels-contains-status-review',
      removeLabels.includes('status::review'),
      JSON.stringify(body),
    );
    assertTrue(
      'no-add-labels-no-new-status',
      body.add_labels === undefined || body.add_labels === null || body.add_labels === '',
      JSON.stringify(body),
    );
    assertTrue('put-closes-state-event', body.state_event === 'close', JSON.stringify(body));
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
    'OK: item_close accepts a Task\'s terminal handoff (agent-core Task #559) -- a Task at status::review ' +
      'carrying handoff::done closes with exactly ONE PUT whose remove_labels contains BOTH handoff::done ' +
      'and status::review, adding no new status label\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
