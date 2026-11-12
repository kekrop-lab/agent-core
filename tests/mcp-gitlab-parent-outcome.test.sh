#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-CLOSE-12 - item_close takes parentOutcome, required exactly when the Task is the last open child of its parent
#   REP-CLOSE-13 - with parentOutcome close the parent's gates are evaluated before any write
#   REP-CLOSE-14 - a closed parent: close refused, next allowed, no outcome needed
# ---------------------------------------------------------------------------
# Oracle for item-close.cjs's explicit PARENT OUTCOME (agent-core Task #1048,
# child of Issue #1046): closing the last open child Task of a parent Issue
# needs `parentOutcome`; the parent never closes unasked.
#
# Covered, each by its own named case (every refusal also asserts that
# nothing was written: no PUT on the Task or the parent, both still open):
#   - absent on the last open child                      -> refused naming both options
#   - "close" with a refusing parent gate                -> refused, names the parent's reason and the `next` alternative
#   - "close" with the parent's classifier move illegal  -> refused the same way
#   - invalid `next`: a closed Task, a Task of another parent, an Issue, the
#     Task being closed, a nonexistent iid               -> each refused naming the reason
#   - "close" while the parent has other open children   -> refused naming them
#   - parentOutcome given on a Task with no parent       -> refused; absent -> closes as before
#   - a malformed parentOutcome                          -> refused
#   - success "close": Task and parent close, one coupled PUT each
#   - success {next}: Task closes, parent stays open (no PUT on it), result names `next`
#   - other open children and no parentOutcome           -> closes, parent left open and named
#
# Same stub-server technique as tests/mcp-gitlab-item-close-dependents.test
# .sh (REST issue state "opened"/"closed", GraphQL "OPEN"/"CLOSED"). The
# parent's requirement gate is stubbed on the requirements-layer module so the
# refusing-gate case needs no repository fixture. Deliberately at the
# repository ROOT, outside every vendored layer; picked up by the shared
# tests-core CI job's tests/mcp-gitlab-*.test.sh glob.
#
# Usage: sh tests/mcp-gitlab-parent-outcome.test.sh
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-parent-outcome-test.$$)"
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-parent-outcome-1234567890\n', 'utf8');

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

// The parent's requirement gate (the requirement check of an Issue close) is stubbed: parent 904 refuses, every other Issue passes.
requirementsLayer.checkClose = async (client, projectId, branch, issue) => (
  issue.iid === 904 ? { ok: false, rule: 'requirements', reason: 'requirement RQ-4 is not implemented on the default branch' } : { ok: true }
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

// absent-on-last-child / invalid-next / close-with-others fixtures: Issue 900, sole open child 901
seed(900, 'Issue', ISSUE_LABELS);
task(901, 900);
// a closed Task of 900 (not open), a Task of another parent, an Issue, as `next` candidates
task(902, 900);
items.get(902).state = 'closed';
seed(903, 'Issue', ISSUE_LABELS);
task(905, 903); // another parent's open Task
// refusing parent gate: Issue 904, sole open child 906
seed(904, 'Issue', ISSUE_LABELS);
task(906, 904);
// illegal classifier move: Issue 907 at an unrecognized issue:: state, sole open child 908
seed(907, 'Issue', ['kind::feature', 'issue::bogus', 'repo::agent-core']);
task(908, 907);
// other open children: Issue 910 with children 911 (closed here) and 912
seed(910, 'Issue', ISSUE_LABELS);
task(911, 910);
task(912, 910);
// no parent
task(913);
// success close: Issue 920 (planned), sole child 921
seed(920, 'Issue', ['kind::feature', 'issue::planned', 'repo::agent-core']);
task(921, 920);
// success next: Issue 930, children 931 (closed here) and 932 (the next Task)
seed(930, 'Issue', ISSUE_LABELS);
task(931, 930);
task(932, 930);
// next while other open children exist: Issue 940, children 941 (closed here), 942, 943 (the next Task)
seed(940, 'Issue', ISSUE_LABELS);
task(941, 940);
task(942, 940);
task(943, 940);
// no parentOutcome while other open children exist: Issue 950, children 951 (closed here), 952
seed(950, 'Issue', ISSUE_LABELS);
task(951, 950);
task(952, 950);

// REP-CLOSE-14: closed parents. 960: sole open child 961 (close refused, then no outcome needed);
// 965: open children 966 and 967 (967 is a valid next).
seed(960, 'Issue', ['kind::feature', 'issue::resolved', 'repo::agent-core']);
items.get(960).state = 'closed';
task(961, 960);
seed(965, 'Issue', ['kind::feature', 'issue::resolved', 'repo::agent-core']);
items.get(965).state = 'closed';
task(966, 965);
task(967, 965);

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

// A refused close: isError, the reason text carries every needle, and not one PUT reached either item.
function assertRefusedBeforeWrite(label, res, needles, iids) {
  assertTrue(label + '-refused', res.isError === true, textOf(res));
  for (const n of needles) assertTrue(label + '-names-' + String(n), new RegExp(n).test(textOf(res)), textOf(res));
  for (const iid of iids) {
    assertTrue(label + '-no-put-on-' + iid, putsFor(iid).length === 0, JSON.stringify(putsFor(iid)));
    assertTrue(label + '-still-open-' + iid, items.get(iid).state === 'opened', items.get(iid).state);
  }
}

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // ---- absent on the last open child: refused naming both options -------
  assertRefusedBeforeWrite(
    'absent-on-last-child',
    await itemClose.handler({ iid: 901 }),
    ['last open child', 'parentOutcome', 'close parent Issue #900', 'next'],
    [901, 900],
  );

  // ---- "close" with a refusing parent gate: refused, nothing written ----
  assertRefusedBeforeWrite(
    'close-parent-gate-refuses',
    await itemClose.handler({ iid: 906, parentOutcome: 'close' }),
    ['RQ-4 is not implemented', 'alternative', 'next'],
    [906, 904],
  );
  assertRefusedBeforeWrite(
    'close-parent-classifier-illegal',
    await itemClose.handler({ iid: 908, parentOutcome: 'close' }),
    ['cannot be closed', 'alternative', 'next'],
    [908, 907],
  );

  // ---- invalid `next`, each kind: refused before any write --------------
  assertRefusedBeforeWrite(
    'next-closed-task',
    await itemClose.handler({ iid: 901, parentOutcome: { next: 902 } }),
    ['#902', 'already', 'not open'],
    [901, 900],
  );
  assertRefusedBeforeWrite(
    'next-other-parent',
    await itemClose.handler({ iid: 901, parentOutcome: { next: 905 } }),
    ['#905', 'not a child of parent #900'],
    [901, 900],
  );
  assertRefusedBeforeWrite(
    'next-an-issue',
    await itemClose.handler({ iid: 901, parentOutcome: { next: 903 } }),
    ['#903', 'not a Task'],
    [901, 900],
  );
  assertRefusedBeforeWrite(
    'next-the-same-task',
    await itemClose.handler({ iid: 901, parentOutcome: { next: 901 } }),
    ['#901', 'Task being closed'],
    [901, 900],
  );
  assertRefusedBeforeWrite(
    'next-nonexistent',
    await itemClose.handler({ iid: 901, parentOutcome: { next: 99999 } }),
    ['#99999', 'does not exist'],
    [901, 900],
  );
  assertRefusedBeforeWrite(
    'parent-outcome-malformed',
    await itemClose.handler({ iid: 901, parentOutcome: 'keep' }),
    ['parentOutcome', 'must be'],
    [901, 900],
  );

  // ---- "close" while the parent has other open children -----------------
  assertRefusedBeforeWrite(
    'close-with-other-open-children',
    await itemClose.handler({ iid: 911, parentOutcome: 'close' }),
    ['still has other open children', '#912'],
    [911, 910, 912],
  );

  // ---- no parent: given is refused, absent closes as before -------------
  assertRefusedBeforeWrite(
    'parent-outcome-without-parent',
    await itemClose.handler({ iid: 913, parentOutcome: 'close' }),
    ['no parent Issue', 'omit it'],
    [913],
  );
  const noParent = await itemClose.handler({ iid: 913 });
  assertTrue('no-parent-absent-closes', noParent.isError === false && items.get(913).state === 'closed', textOf(noParent));
  assertTrue('no-parent-no-parent-key', !Object.prototype.hasOwnProperty.call(jsonOf(noParent), 'parent'), textOf(noParent));

  // ---- success: "close" closes the Task and the parent, one coupled PUT each
  requestLog.length = 0;
  const closed = await itemClose.handler({ iid: 921, parentOutcome: 'close' });
  assertTrue('close-succeeds', closed.isError === false, textOf(closed));
  assertTrue('close-task-closed', items.get(921).state === 'closed', items.get(921).state);
  assertTrue('close-parent-closed', items.get(920).state === 'closed', items.get(920).state);
  assertTrue('close-parent-resolved', items.get(920).labels.has('issue::resolved') && !items.get(920).labels.has('issue::planned'), Array.from(items.get(920).labels).join(','));
  assertTrue('close-one-put-per-item', putsFor(921).length === 1 && putsFor(920).length === 1, JSON.stringify(requestLog.filter((r) => r.method === 'PUT')));
  const closedParent = jsonOf(closed).parent;
  assertTrue(
    'close-result-reports-parent',
    closedParent && closedParent.iid === 920 && closedParent.closed === true && closedParent.outcome === 'close' && closedParent.to === 'issue::resolved',
    JSON.stringify(closedParent),
  );

  // ---- success: {next} closes the Task and leaves the parent open ------
  requestLog.length = 0;
  const nexted = await itemClose.handler({ iid: 931, parentOutcome: { next: 932 } });
  assertTrue('next-succeeds', nexted.isError === false, textOf(nexted));
  assertTrue('next-task-closed', items.get(931).state === 'closed', items.get(931).state);
  assertTrue('next-parent-open-untouched', items.get(930).state === 'opened' && putsFor(930).length === 0, JSON.stringify(putsFor(930)));
  const nextedParent = jsonOf(nexted).parent;
  assertTrue(
    'next-result-reports-parent',
    nextedParent && nextedParent.iid === 930 && nextedParent.closed === false && nextedParent.outcome === 'next' && nextedParent.next === 932,
    JSON.stringify(nextedParent),
  );

  // ---- other open children: `next` is optional but validated; close refused above
  requestLog.length = 0;
  const optionalNext = await itemClose.handler({ iid: 941, parentOutcome: { next: 943 } });
  assertTrue('optional-next-succeeds', optionalNext.isError === false && items.get(941).state === 'closed', textOf(optionalNext));
  const noOutcome = await itemClose.handler({ iid: 951 });
  assertTrue('other-open-no-outcome-closes', noOutcome.isError === false && items.get(951).state === 'closed', textOf(noOutcome));
  const left = jsonOf(noOutcome).parent;
  assertTrue(
    'other-open-no-outcome-parent-left-open',
    left && left.iid === 950 && left.closed === false && JSON.stringify((left.openChildren || []).map((c) => c.iid)) === '[952]' && putsFor(950).length === 0,
    JSON.stringify(left),
  );

  // ---- REP-CLOSE-14: a parent that is not open ---------------------------
  assertRefusedBeforeWrite(
    'closed-parent-close-refused',
    await itemClose.handler({ iid: 961, parentOutcome: 'close' }),
    ['already', 'CLOSED', 'omit parentOutcome'],
    [961],
  );
  requestLog.length = 0;
  const closedNext = await itemClose.handler({ iid: 966, parentOutcome: { next: 967 } });
  assertTrue('closed-parent-next-allowed', closedNext.isError === false && items.get(966).state === 'closed', textOf(closedNext));
  assertTrue('closed-parent-next-parent-untouched', putsFor(965).length === 0, JSON.stringify(putsFor(965)));
  assertRefusedBeforeWrite(
    'closed-parent-next-still-validated',
    await itemClose.handler({ iid: 961, parentOutcome: { next: 99999 } }),
    ['#99999', 'does not exist'],
    [961],
  );
  requestLog.length = 0;
  const closedNoOutcome = await itemClose.handler({ iid: 961 });
  assertTrue('closed-parent-no-outcome-needed-on-last-child', closedNoOutcome.isError === false && items.get(961).state === 'closed', textOf(closedNoOutcome));
  assertTrue('closed-parent-no-outcome-parent-untouched', putsFor(960).length === 0, JSON.stringify(putsFor(960)));

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: item_close parentOutcome (agent-core Task #1048) -- refused before any write: absent on the last open child, ' +
      '"close" with a refusing parent gate or an illegal classifier move, invalid next (closed Task, other parent, an Issue, ' +
      'the Task itself, nonexistent), "close" with other open children, given with no parent, malformed; succeeds: "close" ' +
      'closes Task and parent in one PUT each, {next} leaves the parent open, optional with other open children\n',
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
