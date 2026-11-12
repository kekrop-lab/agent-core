#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-CLOSE-8 — item_close nextSteps name task-cleanup, then the declared closeSteps
#   MCP-WI-14 — closing clears blocked on dependents only when everything they wait for is closed
#
# Report facts checked here (docs/report/*.md):
#   REP-CLOSE-9 - the close clears blocked on the dependents it unblocks and reports what it kept
# ---------------------------------------------------------------------------
# Oracle for item-close.cjs's DEPENDENT `blocked` CLEARING (agent-core Task
# #689): closing a Task or an Issue clears `blocked` on every open dependent
# the close fully unblocks, in the same call, and never on an item that names
# an opaque reference.
#
# Covered (each case is one dependent of the closed item):
#   - only dependency is the closed item                    -> cleared
#   - other dependency still open                           -> kept, untouched
#   - other dependency already closed                       -> cleared
#   - names an opaque reference alongside the closed item   -> kept, untouched
#   - other dependency does not resolve (404)               -> kept, untouched
#   - does not name the closed item at all                  -> untouched
#   - legacy (unparseable) depends-on                       -> untouched
#   - NOT labelled blocked                                  -> untouched (the
#     candidate list is label-scoped by construction)
#   - Issue arm clears dependents too
#   - a failed candidate-list read never fails the close (dependents.error)
#
# Same stub-server technique as tests/mcp-gitlab-item-close-handoff-terminal
# .test.sh. The stub answers in the REAL GitLab CE shape: REST issue state is
# "opened"/"closed", GraphQL work-item state is "OPEN"/"CLOSED", the REST
# issue list carries `description`, `iid` and a `labels` array of names.
# Deliberately at the repository ROOT, outside every vendored layer; picked up
# by the shared tests-core CI job's tests/mcp-gitlab-*.test.sh glob.
#
# Usage: sh tests/mcp-gitlab-item-close-dependents.test.sh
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-item-close-dependents-test.$$)"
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-item-close-dependents-1234567890\n', 'utf8');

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
const policy = require(path.join(toolsDir, '..', 'policy.cjs'));
const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));
// Task #702: the project config as the close tools read it (context.cjs's getProjectConfig); null = none declared.
let currentConfig = null;
// An Issue close reads the requirements layer at the default branch (MCP-WI-22), so the config always names one; this
// stub serves no repository file, so the layer reads as off and an Issue closes as it always did.
ctxLib.getProjectConfig = () => Object.assign({ defaultBranch: 'trunk' }, currentConfig || {});

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  return JSON.parse(textOf(res));
}

const items = new Map();
function seed(iid, type, labels, dependsOn, rawDescription) {
  let description = '';
  if (rawDescription !== undefined) {
    description = rawDescription;
  } else if (dependsOn) {
    const r = policy.renderDescription({ summary: 'fixture ' + iid, summaryLanguage: 'en', english: 'fixture ' + iid, dependsOn });
    if (!r.ok) throw new Error('fixture render failed: ' + JSON.stringify(r));
    description = r.text;
  }
  items.set(iid, { iid, type, state: 'opened', labels: new Set(labels), description });
}

const notesByIssue = new Map();
function injectFinalReport(iid, overrides) {
  notesByIssue.set(iid, [
    {
      id: 1,
      body: renderReportComment(Object.assign({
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
      }, overrides || {})),
    },
  ]);
}

// ---- fixtures: the closed Task 700 and its dependents --------------------
seed(700, 'Task', ['kind::chore', 'status::review', 'handoff::done', 'repo::agent-core'], []);
injectFinalReport(700);
seed(810, 'Task', ['kind::chore', 'status::ready', 'repo::agent-core'], []); // stays open
seed(811, 'Task', ['kind::chore', 'repo::agent-core'], []);
items.get(811).state = 'closed'; // already closed

const BLOCKED_TASK = ['kind::chore', 'status::ready', 'repo::agent-core', 'blocked'];
seed(801, 'Task', BLOCKED_TASK, [{ link: 700, kind: 'task' }]);
seed(802, 'Task', BLOCKED_TASK, [{ link: 700, kind: 'task' }, { link: 810, kind: 'task' }]);
seed(803, 'Task', BLOCKED_TASK, [{ link: 700, kind: 'task' }, { link: 'dashboard!12', kind: 'external' }]);
seed(804, 'Task', BLOCKED_TASK, [{ link: 700, kind: 'task' }, { link: 811, kind: 'task' }]);
seed(805, 'Task', BLOCKED_TASK, [{ link: 810, kind: 'task' }]);
// Stale label on an item that does NOT name 700 and whose only dependency is already closed: the
// tool clears dependents of the closed item only, never an unrelated stale label.
seed(809, 'Task', BLOCKED_TASK, [{ link: 811, kind: 'task' }]);
seed(806, 'Task', BLOCKED_TASK, null, 'plain legacy text\n\ndepends-on: 700\n');
seed(807, 'Task', ['kind::chore', 'status::ready', 'repo::agent-core'], [{ link: 700, kind: 'task' }]); // not blocked
seed(808, 'Task', BLOCKED_TASK, [{ link: 700, kind: 'task' }, { link: 9999, kind: 'task' }]); // 9999 does not exist

// Issue arm fixtures.
seed(701, 'Issue', ['kind::feature', 'issue::backlog', 'repo::agent-core'], []);
seed(820, 'Task', BLOCKED_TASK, [{ link: 701, kind: 'issue' }]);

// Parent-closure fixtures: Task 703 is the last open child of Issue 704, which Task 831 depends on.
seed(704, 'Issue', ['kind::feature', 'issue::backlog', 'repo::agent-core'], []);
seed(703, 'Task', ['kind::chore', 'status::review', 'repo::agent-core'], []);
items.get(703).parentIid = 704;
injectFinalReport(703);
seed(831, 'Task', BLOCKED_TASK, [{ link: 704, kind: 'issue' }]);

// Next-step fixtures (Task #702): a Task whose report records no branch (a decision-only Task).
seed(706, 'Task', ['kind::chore', 'status::review', 'repo::agent-core'], []);
injectFinalReport(706, { branch: null, mr: null, outcome: { value: 'no-change' }, code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 } });
seed(707, 'Task', ['kind::chore', 'status::review', 'repo::agent-core'], []);
injectFinalReport(707);

// List-failure fixtures.
seed(702, 'Issue', ['kind::feature', 'issue::backlog', 'repo::agent-core'], []);

let failListRead = false;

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
            .map((c) => ({ iid: String(c.iid), title: 'fixture #' + c.iid, state: c.state === 'closed' ? 'CLOSED' : 'OPEN' })),
        },
      },
    ],
  };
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
    requestLog.push({ method: req.method, pathname, query: url.search, body: parsedBody });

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
      if (failListRead) {
        send(400, { message: 'stub: forced list failure' });
        return;
      }
      const wantState = url.searchParams.get('state');
      const wantLabels = (url.searchParams.get('labels') || '').split(',').filter(Boolean);
      const rows = Array.from(items.values())
        .filter((it) => !wantState || it.state === wantState)
        .filter((it) => wantLabels.every((l) => it.labels.has(l)))
        .map((it) => ({
          iid: it.iid,
          state: it.state,
          issue_type: it.type.toLowerCase(),
          title: 'fixture #' + it.iid,
          description: it.description,
          labels: Array.from(it.labels),
        }));
      send(200, rows, { 'X-Next-Page': '' });
      return;
    }

    const issueMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)$'));
    if (issueMatch) {
      const iid = Number(issueMatch[1]);
      const item = items.get(iid);
      if (!item) {
        send(404, { message: '404 Issue Not Found' });
        return;
      }
      if (req.method === 'GET') {
        send(200, { iid: item.iid, state: item.state, labels: Array.from(item.labels), description: item.description });
        return;
      }
      if (req.method === 'PUT') {
        if (typeof parsedBody.add_labels === 'string' && parsedBody.add_labels.trim() !== '') {
          parsedBody.add_labels.split(',').forEach((l) => item.labels.add(l));
        }
        if (typeof parsedBody.remove_labels === 'string' && parsedBody.remove_labels.trim() !== '') {
          parsedBody.remove_labels.split(',').forEach((l) => item.labels.delete(l));
        }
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

function putsFor(iid) {
  return requestLog.filter((r) => r.method === 'PUT' && r.pathname === '/api/v4/projects/' + PROJECT_ID + '/issues/' + iid);
}
function hasBlocked(iid) {
  return items.get(iid).labels.has('blocked');
}

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // ---- Task arm ---------------------------------------------------------
  const res = await itemClose.handler({ iid: 700 });
  assertTrue('task-close-succeeds', res.isError === false, textOf(res));
  const out = jsonOf(res);
  assertTrue('task-closed', items.get(700).state === 'closed', JSON.stringify(items.get(700)));

  assertTrue('801-only-dep-cleared', !hasBlocked(801), 'blocked still on 801');
  assertTrue('804-other-dep-closed-cleared', !hasBlocked(804), 'blocked still on 804');
  assertTrue('802-other-dep-open-kept', hasBlocked(802), 'blocked wrongly removed from 802');
  assertTrue('803-opaque-kept', hasBlocked(803), 'blocked wrongly removed from 803 (opaque reference)');
  assertTrue('805-unrelated-untouched', hasBlocked(805), 'blocked wrongly removed from 805');
  assertTrue('806-legacy-untouched', hasBlocked(806), 'blocked wrongly removed from 806 (unparseable depends-on)');
  assertTrue('808-unresolved-dep-kept', hasBlocked(808), 'blocked wrongly removed from 808 (dependency does not resolve)');

  assertTrue('809-stale-unrelated-untouched', hasBlocked(809), 'blocked wrongly removed from unrelated 809');
  for (const iid of [802, 803, 805, 806, 807, 808, 809]) {
    assertTrue('no-put-on-' + iid, putsFor(iid).length === 0, JSON.stringify(putsFor(iid)));
  }
  assertTrue('807-never-blocked-never-added', !hasBlocked(807), 'blocked appeared on 807');

  const d = out.dependents || {};
  assertTrue('result-cleared', JSON.stringify((d.cleared || []).slice().sort()) === JSON.stringify([801, 804]), JSON.stringify(d));
  const keptIids = (d.kept || []).map((k) => k.iid).sort();
  assertTrue('result-kept', JSON.stringify(keptIids) === JSON.stringify([802, 803, 808]), JSON.stringify(d));
  assertTrue('result-failed-empty', Array.isArray(d.failed) && d.failed.length === 0, JSON.stringify(d));

  // each cleared dependent: ONE PUT, remove_labels exactly "blocked", no add_labels
  for (const iid of [801, 804]) {
    const puts = putsFor(iid);
    assertTrue('one-put-on-' + iid, puts.length === 1, JSON.stringify(puts));
    if (puts.length === 1) {
      assertTrue('remove-only-blocked-on-' + iid, puts[0].body.remove_labels === 'blocked' && !puts[0].body.add_labels, JSON.stringify(puts[0].body));
    }
  }

  // ---- next step (Task #702): the result names what comes after the close -----
  assertTrue('task-result-has-next-steps', Array.isArray(out.nextSteps) && out.nextSteps.length === 1, JSON.stringify(out.nextSteps));
  const cleanup = (out.nextSteps || [])[0] || '';
  assertTrue('next-step-is-the-cleanup-script-with-the-branch', cleanup.indexOf(': sh .claude/tooling/task-cleanup.sh task/700-x [') !== -1, cleanup);
  assertTrue('next-step-names-the-optional-worktree-path', cleanup.indexOf('[<worktree-path>]') !== -1, cleanup);
  assertTrue('next-step-states-the-finished-session-assertion', /sub-session is finished/.test(cleanup), cleanup);
  assertTrue('next-step-says-never-force', /never force past it with --force or -D/.test(cleanup) && /exit 2/.test(cleanup), cleanup);

  // Task #848: the recorded dispatches' agent ids ride on the step as --agents; unsafe tokens and duplicates are dropped
  const closeCfg = require(path.join(toolsDir, 'lib', 'close-config.cjs'));
  const withIds = closeCfg.nextStepsAfterClose('task/9-x', { closeSteps: { afterClose: [] } }, ['a1b2', 'a1b2', 'c3-d4', 'x; rm -rf /'])[0];
  assertTrue('next-step-passes-agent-ids', withIds.indexOf('task/9-x [<worktree-path>] --agents a1b2,c3-d4 ') !== -1, withIds);
  assertTrue('next-step-without-ids-has-no-agents-arg', cleanup.indexOf('[<worktree-path>] --agents ') === -1, cleanup);

  // a Task whose report records no branch has no local branch to clean up: no cleanup step
  const resNoBranch = await itemClose.handler({ iid: 706 });
  assertTrue('no-branch-close-succeeds', resNoBranch.isError === false, textOf(resNoBranch));
  assertTrue('no-branch-no-cleanup-step', JSON.stringify(jsonOf(resNoBranch).nextSteps) === '[]', JSON.stringify(jsonOf(resNoBranch)));

  // a step the project declares is named after the tool's own
  currentConfig = { closeSteps: { afterClose: ['Rebuild the dashboard: sh scripts/rebuild.sh'] } };
  const resDeclared = await itemClose.handler({ iid: 707 });
  assertTrue('declared-step-close-succeeds', resDeclared.isError === false, textOf(resDeclared));
  const declaredSteps = jsonOf(resDeclared).nextSteps || [];
  assertTrue(
    'declared-step-follows-cleanup',
    declaredSteps.length === 2 && declaredSteps[0].indexOf('task-cleanup.sh task/707-x') !== -1 && declaredSteps[1] === 'Rebuild the dashboard: sh scripts/rebuild.sh',
    JSON.stringify(declaredSteps),
  );
  currentConfig = null;

  // ---- Issue arm --------------------------------------------------------
  const resIssue = await itemClose.handler({ iid: 701 });
  assertTrue('issue-close-succeeds', resIssue.isError === false, textOf(resIssue));
  assertTrue('issue-dependent-cleared', !hasBlocked(820), 'blocked still on 820');
  const outIssue = jsonOf(resIssue);
  assertTrue('issue-result-has-no-next-steps', outIssue.nextSteps === undefined, JSON.stringify(outIssue));
  assertTrue(
    'issue-result-cleared',
    outIssue.dependents && JSON.stringify(outIssue.dependents.cleared) === JSON.stringify([820]),
    JSON.stringify(outIssue),
  );

  // ---- parent closure: closing the last open child with parentOutcome "close" closes the parent Issue (REP-CLOSE-12),
  // and the parent's own dependents are cleared too ------------------------
  const resParent = await itemClose.handler({ iid: 703, parentOutcome: 'close' });
  assertTrue('parent-close-succeeds', resParent.isError === false, textOf(resParent));
  assertTrue('parent-issue-closed', items.get(704).state === 'closed', JSON.stringify(items.get(704)));
  assertTrue('parent-dependent-cleared', !hasBlocked(831), 'blocked still on 831');
  const outParent = jsonOf(resParent);
  assertTrue(
    'parent-result-dependents-cleared',
    outParent.parent && outParent.parent.closed === true && outParent.parent.dependents &&
      JSON.stringify(outParent.parent.dependents.cleared) === JSON.stringify([831]),
    JSON.stringify(outParent),
  );

  // ---- a failed candidate-list read never fails the close ----------------
  failListRead = true;
  const resFail = await itemClose.handler({ iid: 702 });
  failListRead = false;
  assertTrue('list-failure-close-still-ok', resFail.isError === false, textOf(resFail));
  assertTrue('list-failure-item-closed', items.get(702).state === 'closed', 'Issue 702 not closed');
  const outFail = jsonOf(resFail);
  assertTrue(
    'list-failure-reported',
    outFail.dependents && typeof outFail.dependents.error === 'string' && outFail.dependents.error.length > 0,
    JSON.stringify(outFail),
  );

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: item_close clears blocked on fully-unblocked dependents (agent-core Task #689) -- Task and Issue arms; ' +
      'kept untouched: other dependency open/unresolved, opaque reference, unrelated, legacy, not-blocked; ' +
      'a failed candidate-list read is reported without failing the close; a closed Task result names the cleanup script ' +
      'with the branch (none for a branch-less Task) then the project-declared closeSteps.afterClose (agent-core Task #702)\n',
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
