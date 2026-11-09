#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #704: status_transition refuses a Task's FIRST
# start (leaving status::planning/status::ready into a dispatchable stage)
# while the Task is inadmissible. Covers:
#   tooling/mcp-gitlab/tools/lib/admissibility.cjs (the gate)
#   tooling/mcp-gitlab/tools/status-transition.cjs (the gate wired in)
#   tooling/mcp-gitlab/work-items.cjs              (checkInternalDependsOnState's "details")
#
# Deliberately at the repository ROOT, outside every vendored layer — nothing
# here is added to .claude/instructions.yml. Picked up automatically by the
# shared tests-core CI job via its tests/mcp-gitlab-*.test.sh glob.
#
# Self-contained: NO real network call and NO real GitLab token — a small
# stub HTTP server on loopback, answering in the REAL GitLab CE shapes: REST
# issue state is "opened"/"closed", GraphQL WorkItemState is "OPEN"/"CLOSED"
# (a fake that mixed the two up would agree with a comparison bug rather than
# with GitLab — the #286 lesson).
#
# Scenarios:
#   1. every bare-iid dependency closed, no blocked        -> start succeeds
#   2. one of two dependencies still open                  -> refused, names
#      the open one (iid, title, state), no PUT, no report write
#   3. blocked carried, every dependency closed            -> refused (blocked)
#   4. opaque reference WITHOUT blocked                    -> start succeeds,
#      and NO dependency lookup is made for it
#   5. opaque reference WITH blocked                       -> refused
#   6. legacy descriptions: parseable list (closed) and explicit "none" start;
#      unparseable prose and absent depends-on are refused naming the format
#   7. a dependency that does not exist on the project     -> refused
#   8. status::planning -> impl is a first start too       -> gated
#   9. a LATER stage of an already-started Task (impl -> review) is never
#      gated, even with an open dependency and blocked on it
#
# Usage: sh tests/mcp-gitlab-admissibility.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCPC-3 (the start rule of admissibility.cjs: dependencies closed and no blocked label)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-admissibility-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: no shell expansion of the Node source.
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-admissibility-1234567890\n', 'utf8');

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
function assertEq(label, actual, expected) {
  if (actual !== expected) fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}

const statusTransition = require(path.join(toolsDir, 'status-transition.cjs'));
const policy = require(path.join(toolsDir, '..', 'policy.cjs'));
const { renderReportComment } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));

function textOf(res) {
  return res.content[0].text;
}

const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };
const items = new Map();

function descriptionWith(dependsOn) {
  const r = policy.renderDescription({ summary: 'body', summaryLanguage: 'en', english: 'body', dependsOn });
  if (!r.ok) throw new Error('fixture: renderDescription failed: ' + JSON.stringify(r));
  return r.text;
}

function seed(iid, title, labels, description, state) {
  items.set(iid, {
    iid,
    gid: 'gid://gitlab/WorkItem/' + iid,
    type: 'Task',
    title,
    state: state || 'opened', // REST vocabulary; shapeNode maps to GraphQL's own
    description,
    labels: new Set(labels),
  });
}

const NEW = (deps) => descriptionWith(deps);
const STARTABLE = ['kind::chore', 'status::ready', 'repo::agent-core'];

// Dependencies (never started themselves): closed and open ones.
seed(500, 'closed dependency A', ['kind::chore', 'repo::agent-core'], NEW([]), 'closed');
seed(501, 'closed dependency B', ['kind::chore', 'repo::agent-core'], NEW([]), 'closed');
seed(502, 'still open dependency', ['kind::chore', 'repo::agent-core'], NEW([]), 'opened');

// 1: all closed.
seed(510, 'all deps closed', STARTABLE, NEW([{ link: 500, kind: 'task' }, { link: 501, kind: 'issue' }]));
// 2: one open of two.
seed(511, 'one dep open', STARTABLE, NEW([{ link: 500, kind: 'task' }, { link: 502, kind: 'task' }]));
// 3: blocked with closed deps.
seed(512, 'blocked, deps closed', STARTABLE.concat(['blocked']), NEW([{ link: 500, kind: 'task' }]));
// 4/5: opaque reference with and without blocked.
seed(513, 'opaque, not blocked', STARTABLE, NEW([{ link: 'other-group/other-project#7', kind: 'external' }]));
seed(514, 'opaque, blocked', STARTABLE.concat(['blocked']), NEW([{ link: 'other-group/other-project#7', kind: 'external' }]));
// 6: legacy descriptions.
seed(515, 'legacy list, closed', STARTABLE, 'Old body.\n\ndepends-on: 500, 501\n');
seed(516, 'legacy none', STARTABLE, 'Old body.\n\ndepends-on: none\n');
seed(517, 'legacy prose', STARTABLE, 'Old body.\n\ndepends-on: after the thing that Ivan is doing lands\n');
seed(518, 'no depends-on at all', STARTABLE, 'Old body, nothing else.\n');
seed(519, 'legacy list, one open', STARTABLE, 'Old body.\n\ndepends-on: 500, 502\n');
// 7: dependency that does not exist.
seed(520, 'dep does not exist', STARTABLE, NEW([{ link: 999, kind: 'task' }]));
// 8: planning -> impl is a first start too.
seed(521, 'from planning, dep open', ['kind::chore', 'status::planning', 'repo::agent-core'], NEW([{ link: 502, kind: 'task' }]));
// 9: later stage of a started Task is not gated.
seed(522, 'impl -> review, open dep and blocked', ['kind::chore', 'status::impl', 'repo::agent-core', 'blocked'], NEW([{ link: 502, kind: 'task' }]));

function shapeNode(item) {
  return {
    id: item.gid,
    iid: String(item.iid),
    title: item.title,
    state: item.state === 'closed' ? 'CLOSED' : 'OPEN',
    workItemType: { name: item.type },
    widgets: [
      { description: item.description },
      { labels: { nodes: Array.from(item.labels).map((t) => ({ title: t })) } },
    ],
  };
}

function handleGraphQL(body) {
  const q = String(body.query || '');
  const variables = body.variables || {};
  if (q.indexOf('workItemTypes') !== -1) {
    return {
      data: { project: { workItemTypes: { nodes: [{ id: TYPE_GIDS.Issue, name: 'Issue' }, { id: TYPE_GIDS.Task, name: 'Task' }] } } },
    };
  }
  if (q.indexOf('workItems(iids') !== -1) {
    const iids = (variables.iids || []).map(Number);
    const nodes = iids.map((iid) => items.get(iid)).filter(Boolean).map(shapeNode);
    return { data: { project: { workItems: { nodes } } } };
  }
  return { errors: [{ message: 'stub: unrecognized GraphQL query' }] };
}

const notesByIssue = new Map();
let nextNoteId = 1;
function seedOpenReport(iid) {
  notesByIssue.set(iid, [
    {
      id: nextNoteId++,
      body: renderReportComment({
        schema: 'kekrop-task-report/1',
        task: iid,
        issue: null,
        branch: 'task/' + iid + '-fixture',
        mr: null,
        dispatches: [],
        draft: true,
        adoptionEntryText: null,
        followUpsText: null,
      }),
    },
  ]);
}
// Every startable Task needs an open report for the round gate AFTER the
// admissibility gate passes; refused ones never reach it, so seeding all of
// them also proves a refusal writes nothing to the report.
[510, 511, 512, 513, 514, 515, 516, 517, 518, 519, 520, 521, 522].forEach(seedOpenReport);

const requestLog = [];
function requestsMatching(method, re) {
  return requestLog.filter((r) => r.method === method && re.test(r.pathname));
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const pathname = new URL(req.url, 'http://stub.invalid').pathname;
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
    if (req.method === 'GET' && pathname === projectBase) {
      send(200, { id: PROJECT_ID, path_with_namespace: FULL_PATH, default_branch: 'master' });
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
        send(200, { iid: item.iid, title: item.title, state: item.state });
        return;
      }
      if (req.method === 'PUT') {
        if (typeof parsedBody.add_labels === 'string' && parsedBody.add_labels.trim() !== '') {
          parsedBody.add_labels.split(',').forEach((l) => item.labels.add(l));
        }
        if (typeof parsedBody.remove_labels === 'string' && parsedBody.remove_labels.trim() !== '') {
          parsedBody.remove_labels.split(',').forEach((l) => item.labels.delete(l));
        }
        send(200, { iid: item.iid, title: item.title, state: item.state, labels: Array.from(item.labels) });
        return;
      }
    }
    const notesCollectionMatch = pathname.match(
      new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes$'),
    );
    if (notesCollectionMatch && req.method === 'GET') {
      send(200, notesByIssue.get(Number(notesCollectionMatch[1])) || [], { 'X-Next-Page': '' });
      return;
    }
    const noteItemMatch = pathname.match(
      new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes\\/(\\d+)$'),
    );
    if (noteItemMatch) {
      const note = (notesByIssue.get(Number(noteItemMatch[1])) || []).find((n) => n.id === Number(noteItemMatch[2]));
      if (!note) {
        send(404, { message: '404 Note Not Found' });
        return;
      }
      if (req.method === 'GET') {
        send(200, note);
        return;
      }
      if (req.method === 'PUT') {
        note.body = parsedBody.body;
        send(200, note);
        return;
      }
    }
    send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

const NOT_DISPATCHING = 'admissibility oracle: nobody dispatched';

// Runs one start attempt and returns {res, text, puts, notePuts, depGets}.
async function attempt(iid, to) {
  requestLog.length = 0;
  const res = await statusTransition.handler({ iid, to: to || 'status::impl', notDispatching: NOT_DISPATCHING });
  const text = textOf(res);
  return {
    res,
    text,
    puts: requestsMatching('PUT', new RegExp('/issues/' + iid + '$')).length,
    notePuts: requestLog.filter((r) => r.method === 'PUT' && /\/notes\//.test(r.pathname)).length,
    depGets: requestLog.filter((r) => r.method === 'GET' && /\/issues\/\d+$/.test(r.pathname)).map((r) => r.pathname),
  };
}

function assertStarted(label, iid, a) {
  assertTrue(label + '-ok', a.res.isError === false, a.text);
  assertEq(label + '-one-label-put', a.puts, 1);
  assertTrue(label + '-now-impl', items.get(iid).labels.has('status::impl'), JSON.stringify(Array.from(items.get(iid).labels)));
}
function assertRefused(label, iid, a, fromLabel) {
  assertTrue(label + '-refused', a.res.isError === true, a.text);
  assertTrue(label + '-rule-named', /admissibility/.test(a.text), a.text);
  assertEq(label + '-no-label-put', a.puts, 0);
  assertEq(label + '-no-report-write', a.notePuts, 0);
  assertTrue(label + '-label-untouched', items.get(iid).labels.has(fromLabel || 'status::ready'), '');
}

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');

  // Minimal project config (empty roles map): status_transition derives the
  // assignee from it, which this file is not about — same priming the
  // round-boundary oracle does.
  const configPath = path.join(workDir, 'admissibility-project-config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: FULL_PATH,
      projectId: PROJECT_ID,
      defaultBranch: 'main',
      labels: { repo: 'repo::example' },
      roles: {},
      naming: {},
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = configPath;
  require(path.join(toolsDir, '..', 'context.cjs')).loadAndCacheProjectConfig();

  // 1. all closed -> starts.
  assertStarted('all-closed', 510, await attempt(510));

  // 2. one open -> refused, naming iid + title + state.
  {
    const a = await attempt(511);
    assertRefused('one-open', 511, a);
    assertTrue('one-open-names-iid', /#502\b/.test(a.text), a.text);
    assertTrue('one-open-names-title', /still open dependency/.test(a.text), a.text);
    assertTrue('one-open-names-state', /opened/.test(a.text), a.text);
    assertTrue('one-open-does-not-name-closed-dep', !/#500\b/.test(a.text), a.text);
    assertTrue('one-open-says-what-to-do', /Wait for the dependencies to close/.test(a.text), a.text);
  }

  // 3. blocked with closed deps -> refused.
  {
    const a = await attempt(512);
    assertRefused('blocked-closed-deps', 512, a);
    assertTrue('blocked-closed-deps-names-label', /"blocked"/.test(a.text), a.text);
    assertTrue('blocked-closed-deps-no-open-dep-named', !/open dependencies/.test(a.text), a.text);
  }

  // 4. opaque without blocked -> starts, and no dependency lookup at all.
  {
    const a = await attempt(513);
    assertStarted('opaque-unblocked', 513, a);
    assertEq('opaque-unblocked-no-dependency-get', a.depGets.length, 0);
  }

  // 5. opaque with blocked -> refused (the label alone decides), no lookup.
  {
    const a = await attempt(514);
    assertRefused('opaque-blocked', 514, a);
    assertTrue('opaque-blocked-names-opaque', /other-group\/other-project#7/.test(a.text), a.text);
    assertEq('opaque-blocked-no-dependency-get', a.depGets.length, 0);
  }

  // 6. legacy descriptions.
  assertStarted('legacy-list-closed', 515, await attempt(515));
  assertStarted('legacy-none', 516, await attempt(516));
  {
    const a = await attempt(517);
    assertRefused('legacy-prose', 517, a);
    assertTrue('legacy-prose-names-unparseable', /cannot be parsed/.test(a.text), a.text);
    assertTrue('legacy-prose-quotes-raw', /Ivan/.test(a.text), a.text);
    assertEq('legacy-prose-no-dependency-get', a.depGets.length, 0);
  }
  {
    const a = await attempt(518);
    assertRefused('absent', 518, a);
    assertTrue('absent-names-absent', /no depends-on at all/.test(a.text), a.text);
  }
  {
    const a = await attempt(519);
    assertRefused('legacy-list-one-open', 519, a);
    assertTrue('legacy-list-one-open-names-iid', /#502\b/.test(a.text), a.text);
  }

  // 7. nonexistent dependency -> refused.
  {
    const a = await attempt(520);
    assertRefused('nonexistent-dep', 520, a);
    assertTrue('nonexistent-dep-names-iid', /#999\b/.test(a.text), a.text);
  }

  // 8. planning -> impl is a first start too.
  assertRefused('from-planning', 521, await attempt(521), 'status::planning');

  // 9. a later stage of an already-started Task is never gated.
  {
    const a = await attempt(522, 'status::review');
    assertTrue('later-stage-ok', a.res.isError === false, a.text);
    assertEq('later-stage-one-put', a.puts, 1);
    assertTrue('later-stage-now-review', items.get(522).labels.has('status::review'), '');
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
    'OK: all mcp-gitlab-admissibility.test.sh cases passed (a first start succeeds with every bare-iid ' +
      'dependency closed; refused naming the open dependency (iid/title/state) while one is open; refused ' +
      'while "blocked" is carried even with every dependency closed; an opaque reference is judged by the ' +
      'label alone with no lookup; legacy lists/"none" start, unparseable prose and an absent depends-on are ' +
      'refused naming the format; a nonexistent dependency is refused; planning -> impl is gated too; a ' +
      'later stage of a started Task is never gated; every refusal sends no label PUT and no report write)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
  server.close();
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
