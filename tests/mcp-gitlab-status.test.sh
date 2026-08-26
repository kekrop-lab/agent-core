#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the three-owned-operations tool family added under
# tooling/mcp-gitlab/tools/ by #253 (parent #248, deps #249/#250/#251/#252/
# #257/#261/#262): status_transition, item_block, item_unblock,
# handoff_signal, handoff_accept, label_add, label_remove. Same shape and
# spirit as tests/mcp-gitlab-work-items.test.sh: deliberately at the
# repository ROOT, outside every vendored layer — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow.
#
# Self-contained: NO real network call and NO real GitLab token — the whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), speaking BOTH the GraphQL surface
# (workItemTypes, workItems(iids:...)) and the REST surface (project,
# issues GET/PUT) these tool handlers actually call, and a throwaway PAT
# file written into a scratch directory. Connection facts (host/projectId/
# role/secretsDir) are supplied the way context.cjs documents: environment
# variables, never a call argument.
#
# EVERY REQUEST THE STUB RECEIVES IS LOGGED (method, pathname, parsed body)
# — this is the load-bearing difference from a plain end-state assertion
# (#253's own dispatch instruction): the single-request-coupling scenarios
# below assert on the LOG itself (exactly one PUT, carrying add_labels AND
# remove_labels together in the SAME request body) rather than merely on
# the item's state afterwards, which two sequential PUTs would also reach.
#
# Picked up by the shared mcp-gitlab-test CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md (#253's own
# "Oracle" text).
#
# Scenarios (per #253's own Oracle section):
#   1. status_transition: a legal and an illegal transition, per item type
#      (Task status::* and Issue issue::*).
#   2. status_transition: single-request coupling — exactly ONE PUT, add
#      and remove together — for a legal transition.
#   3. handoff_accept: single-request coupling — exactly ONE PUT, removing
#      handoff::done AND the old status:: label while adding the new one,
#      all in the SAME request.
#   4. item_unblock refused with an open internal dependency — nothing
#      mutated (no PUT sent at all).
#   5. item_unblock deferred (not performed) with an external reference,
#      even once every internal dependency has closed — nothing mutated.
#   6. handoff_signal on someone else's Task refused by the PERMISSION
#      layer (policy.cjs's narrowHandoffOwnTaskOnly) — the same rule
#      tests/mcp-gitlab-permissions.test.sh exercises, asserted here too
#      because #253's own Oracle names it directly.
#   7. A structural label refused through label_add — and (#269) "follow-up"
#      refused through BOTH label_add and label_remove, since it is a
#      provenance marker rather than a structural family with its own
#      dedicated operation (tools/lib/user-label-guard.cjs's own reasoning).
#   8. item_close (#270, extended to Issue at rework r1): single-request
#      coupling — exactly ONE PUT. Task arm: removing the status:: label AND
#      closing (state_event: close) together, adding none. Issue arm: adding
#      issue::resolved AND removing the prior issue::* classifier AND
#      closing, together — a genuinely different, addition-based terminal
#      step (task-close.md's Parent-Issue Closure Sweep), not the same
#      operation as the Task arm. Also: refused on an already-closed Task
#      and on an Issue already carrying issue::resolved (nothing mutated
#      either way).
#   9. item_reopen (#270, extended to Issue at rework r1): single-request
#      coupling — exactly ONE PUT. Task arm: reopening (state_event: reopen)
#      AND adding the entry-state status:: label together. Issue arm: the
#      same reopen+add-entry-label coupling, PLUS removing the kept
#      issue::resolved label in the same PUT — the one place an Issue label
#      is ever removed in this tool family. Also: refused on a still-open
#      Task and a still-open Issue (nothing to reopen either way).
#  10. mr_label_verify (#270): happy path — one PUT against the merge
#      request, add_labels only.
#
# Plus the surrounding happy paths and "nothing to do" refusals every case
# above needs a working comparison against (item_block, handoff_signal,
# handoff_accept "nothing to accept", label_add/label_remove happy paths).
#
# Usage: sh tests/mcp-gitlab-status.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-status-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (field-notes.md §3's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way every sibling oracle's own runner
# already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-status-1234567890\n', 'utf8');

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

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

const statusTransition = loadTool('status-transition.cjs');
const itemBlock = loadTool('item-block.cjs');
const itemUnblock = loadTool('item-unblock.cjs');
const handoffSignal = loadTool('handoff-signal.cjs');
const handoffAccept = loadTool('handoff-accept.cjs');
const labelAdd = loadTool('label-add.cjs');
const labelRemove = loadTool('label-remove.cjs');
const itemClose = loadTool('item-close.cjs');
const itemReopen = loadTool('item-reopen.cjs');
const mrLabelVerify = loadTool('mr-label-verify.cjs');

const policy = require(path.join(toolsDir, '..', 'policy.cjs'));

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  return JSON.parse(textOf(res));
}

// ---- stub GitLab: REST + GraphQL, one project, in-memory work items ------
const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };

function gidWI(iid) {
  return 'gid://gitlab/WorkItem/' + iid;
}

const items = new Map();
function seed(iid, type, title, labels, description) {
  items.set(iid, {
    iid,
    gid: gidWI(iid),
    type,
    title,
    state: 'opened',
    description: description || '',
    labels: new Set(labels),
  });
}

function dependsOnDescription(dependsOn) {
  const r = policy.renderDescription({ summary: 'body', summaryLanguage: 'en', english: 'body', dependsOn });
  if (!r.ok) throw new Error('fixture: renderDescription failed: ' + JSON.stringify(r));
  return r.text;
}

// ---- Task fixtures ---------------------------------------------------
seed(30, 'Task', 'Legal/illegal transition subject', ['kind::chore', 'status::backlog', 'repo::agent-core'], dependsOnDescription([]));
seed(31, 'Task', 'handoff_signal happy path', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(32, 'Task', 'handoff_accept happy path', ['kind::chore', 'status::impl', 'repo::agent-core', 'handoff::done'], dependsOnDescription([]));
seed(33, 'Task', 'handoff_accept illegal transition', ['kind::chore', 'status::impl', 'repo::agent-core', 'handoff::done'], dependsOnDescription([]));
seed(34, 'Task', 'handoff_accept nothing to accept', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(36, 'Task', 'Open internal dependency', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(39, 'Task', 'Closed internal dependency', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
items.get(39).state = 'closed';
seed(
  35,
  'Task',
  'item_unblock: open internal dependency',
  ['kind::chore', 'status::impl', 'repo::agent-core', 'blocked'],
  dependsOnDescription([{ link: 36, kind: 'task' }]),
);
seed(
  37,
  'Task',
  'item_unblock: external reference deferred',
  ['kind::chore', 'status::impl', 'repo::agent-core', 'blocked'],
  dependsOnDescription([{ link: 'https://example.com/upstream', kind: 'external' }]),
);
seed(
  38,
  'Task',
  'item_unblock: happy path',
  ['kind::chore', 'status::impl', 'repo::agent-core', 'blocked'],
  dependsOnDescription([{ link: 39, kind: 'task' }]),
);
seed(40, 'Task', 'item_block happy path', ['kind::chore', 'status::backlog', 'repo::agent-core'], dependsOnDescription([]));
seed(
  41,
  'Task',
  'label_add/label_remove subject',
  ['kind::chore', 'status::backlog', 'repo::agent-core', 'module::already-there'],
  dependsOnDescription([]),
);

// ---- Issue fixtures ----------------------------------------------------
seed(50, 'Issue', 'Legal issue transition', ['kind::chore', 'issue::backlog', 'repo::agent-core']);
seed(51, 'Issue', 'Illegal issue transition (terminal)', ['kind::chore', 'issue::resolved', 'repo::agent-core']);

// ---- item_close/item_reopen fixtures (#270) ----------------------------
seed(60, 'Task', 'item_close happy path', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
seed(61, 'Task', 'item_close: already closed', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
items.get(61).state = 'closed';
seed(62, 'Issue', 'item_close: Issue happy path (#270 rework r1)', ['kind::chore', 'issue::backlog', 'repo::agent-core']);
seed(63, 'Task', 'item_reopen happy path', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));
items.get(63).state = 'closed';
items.get(63).labels = new Set(['kind::chore', 'repo::agent-core']); // item_close's own terminal step leaves no status:: label
seed(64, 'Task', 'item_reopen: still open', ['kind::chore', 'status::impl', 'repo::agent-core'], dependsOnDescription([]));

// item_close/item_reopen Issue arm fixtures (#270 rework r1, Architect scope
// extension — task-close.md's "Parent-Issue Closure Sweep"): an Issue's own
// terminal label, issue::resolved, is REACHED and KEPT (never removed) at
// close, unlike a Task's removal-only terminal step — these fixtures prove
// that distinct shape end-to-end, not merely that policy.cjs's graph agrees
// with itself offline.
seed(65, 'Issue', 'item_close: Issue already resolved (terminal, no legal edge)', ['kind::chore', 'issue::resolved', 'repo::agent-core']);

// item_close handoff::done sweep fixture (#302 gap 2): a Task closed while
// still carrying handoff::done (the state #300 actually hit) must have it
// swept in the SAME coupled PUT — the terminal step has no other legal way
// to remove it afterward (label_remove refuses the structural family;
// handoff_accept needs a live status::* target to advance TO, which a
// closed item no longer offers).
seed(68, 'Task', 'item_close: handoff::done sweep (#302 gap 2)', ['kind::chore', 'status::review', 'repo::agent-core', 'handoff::done'], dependsOnDescription([]));

seed(66, 'Issue', 'item_reopen: Issue happy path', ['kind::chore', 'issue::resolved', 'repo::agent-core']);
items.get(66).state = 'closed';
seed(67, 'Issue', 'item_reopen: Issue still open', ['kind::chore', 'issue::backlog', 'repo::agent-core']);

// ---- merge_requests fixture (mr_label_verify, #270) ---------------------
const mergeRequests = new Map();
mergeRequests.set(70, { iid: 70, labels: ['kind::chore'] });

// Real GitLab's GraphQL WorkItemState enum is "OPEN"/"CLOSED" — a different
// vocabulary from this fixture's own internal `item.state` ("opened"/
// "closed", the REST vocabulary its REST handlers below respond with
// verbatim). A GraphQL response fixture that echoed `item.state` unchanged
// would itself agree with the very item-close.cjs/item-reopen.cjs bug this
// file exists to catch (#286) — translate explicitly so the stub is honest
// about what a GraphQL `workItems(iids:...)` query actually returns.
function graphqlStateOf(item) {
  return item.state === 'closed' ? 'CLOSED' : 'OPEN';
}

function shapeNode(item) {
  return {
    id: item.gid,
    iid: String(item.iid),
    title: item.title,
    state: graphqlStateOf(item),
    workItemType: { name: item.type },
    widgets: [{ description: item.description }, { labels: { nodes: Array.from(item.labels).map((t) => ({ title: t })) } }],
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

// ---- Request log: every request the stub receives, in order ------------
const requestLog = [];
function requestsMatching(method, pathnameSuffixRe) {
  return requestLog.filter((r) => r.method === method && pathnameSuffixRe.test(r.pathname));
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

    requestLog.push({ method: req.method, pathname, body: parsedBody });

    function send(status, obj) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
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
      const iid = Number(issueMatch[1]);
      const item = items.get(iid);
      if (req.method === 'GET') {
        if (!item) {
          send(404, { message: '404 Issue Not Found' });
        } else {
          send(200, { iid: item.iid, title: item.title, state: item.state });
        }
        return;
      }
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
        if (parsedBody.state_event === 'reopen') item.state = 'opened';
        send(200, { iid: item.iid, title: item.title, state: item.state, labels: Array.from(item.labels) });
        return;
      }
    }

    const mrMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/merge_requests\\/(\\d+)$'));
    if (mrMatch) {
      const mrIid = Number(mrMatch[1]);
      const mr = mergeRequests.get(mrIid);
      if (req.method === 'PUT') {
        if (!mr) {
          send(404, { message: '404 Merge Request Not Found' });
          return;
        }
        if (typeof parsedBody.add_labels === 'string' && parsedBody.add_labels.trim() !== '') {
          const toAdd = parsedBody.add_labels.split(',');
          toAdd.forEach((l) => {
            if (mr.labels.indexOf(l) === -1) mr.labels.push(l);
          });
        }
        send(200, { iid: mr.iid, labels: mr.labels });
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

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // =====================================================================
  // 1. status_transition: legal + illegal, per item type.
  // =====================================================================
  const taskLegal = await statusTransition.handler({ iid: 30, to: 'status::planning' });
  assertTrue('task-legal-transition-ok', taskLegal.isError === false, JSON.stringify(taskLegal));
  assertTrue('task-now-carries-planning', items.get(30).labels.has('status::planning'), Array.from(items.get(30).labels).join(','));
  assertTrue('task-no-longer-carries-backlog', !items.get(30).labels.has('status::backlog'), Array.from(items.get(30).labels).join(','));

  const taskIllegal = await statusTransition.handler({ iid: 30, to: 'status::verify' });
  assertTrue('task-illegal-transition-refused', taskIllegal.isError === true, JSON.stringify(taskIllegal));
  assertTrue('task-illegal-transition-nothing-changed', items.get(30).labels.has('status::planning'), 'status must be untouched by the refused call');

  const issueLegal = await statusTransition.handler({ iid: 50, to: 'issue::planned' });
  assertTrue('issue-legal-transition-ok', issueLegal.isError === false, JSON.stringify(issueLegal));
  assertTrue('issue-now-carries-planned', items.get(50).labels.has('issue::planned'), Array.from(items.get(50).labels).join(','));

  const issueIllegal = await statusTransition.handler({ iid: 51, to: 'issue::planned' });
  assertTrue('issue-illegal-transition-refused-terminal', issueIllegal.isError === true, JSON.stringify(issueIllegal));
  assertTrue(
    'issue-illegal-transition-nothing-changed',
    items.get(51).labels.has('issue::resolved'),
    'terminal issue::resolved must be untouched by the refused call',
  );

  // =====================================================================
  // 2. status_transition: single-request coupling.
  // =====================================================================
  requestLog.length = 0;
  const couplingRes = await statusTransition.handler({ iid: 50, to: 'issue::resolved' });
  assertTrue('coupling-status-transition-ok', couplingRes.isError === false, JSON.stringify(couplingRes));
  const couplingPuts = requestsMatching('PUT', /\/issues\/50$/);
  assertEq('coupling-status-transition-exactly-one-put', couplingPuts.length, 1);
  if (couplingPuts.length === 1) {
    const b = couplingPuts[0].body;
    assertEq('coupling-status-transition-add-labels', b.add_labels, 'issue::resolved');
    assertEq('coupling-status-transition-remove-labels', b.remove_labels, 'issue::planned');
  }

  // =====================================================================
  // 3. handoff_accept: single-request coupling.
  // =====================================================================
  requestLog.length = 0;
  const acceptRes = await handoffAccept.handler({ iid: 32, to: 'status::review' });
  assertTrue('handoff-accept-happy-ok', acceptRes.isError === false, JSON.stringify(acceptRes));
  const acceptPuts = requestsMatching('PUT', /\/issues\/32$/);
  assertEq('handoff-accept-exactly-one-put', acceptPuts.length, 1);
  if (acceptPuts.length === 1) {
    const b = acceptPuts[0].body;
    assertEq('handoff-accept-add-labels', b.add_labels, 'status::review');
    const removed = String(b.remove_labels || '').split(',').sort();
    assertEq('handoff-accept-remove-labels', removed.join(','), ['handoff::done', 'status::impl'].sort().join(','));
  }
  assertTrue('handoff-accept-task-now-review', items.get(32).labels.has('status::review'), Array.from(items.get(32).labels).join(','));
  assertTrue('handoff-accept-task-handoff-gone', !items.get(32).labels.has('handoff::done'), Array.from(items.get(32).labels).join(','));

  // handoff_accept: illegal transition — refuses, nothing mutated (neither label touched).
  requestLog.length = 0;
  const acceptIllegal = await handoffAccept.handler({ iid: 33, to: 'status::planning' });
  assertTrue('handoff-accept-illegal-refused', acceptIllegal.isError === true, JSON.stringify(acceptIllegal));
  assertEq('handoff-accept-illegal-no-put-sent', requestsMatching('PUT', /\/issues\/33$/).length, 0);
  assertTrue('handoff-accept-illegal-handoff-still-there', items.get(33).labels.has('handoff::done'), 'handoff::done must stay untouched on refusal');
  assertTrue('handoff-accept-illegal-status-still-impl', items.get(33).labels.has('status::impl'), 'status must stay untouched on refusal');

  // handoff_accept: nothing to accept (no handoff::done at all) — refuses, nothing mutated.
  requestLog.length = 0;
  const acceptNothing = await handoffAccept.handler({ iid: 34, to: 'status::review' });
  assertTrue('handoff-accept-nothing-to-accept-refused', acceptNothing.isError === true, JSON.stringify(acceptNothing));
  assertEq('handoff-accept-nothing-to-accept-no-put-sent', requestsMatching('PUT', /\/issues\/34$/).length, 0);

  // =====================================================================
  // 4. item_unblock refused with an open internal dependency.
  // =====================================================================
  requestLog.length = 0;
  const unblockOpenInternal = await itemUnblock.handler({ iid: 35 });
  assertTrue('unblock-open-internal-refused', unblockOpenInternal.isError === true, JSON.stringify(unblockOpenInternal));
  assertEq('unblock-open-internal-no-put-sent', requestsMatching('PUT', /\/issues\/35$/).length, 0);
  assertTrue('unblock-open-internal-still-blocked', items.get(35).labels.has('blocked'), 'blocked must stay untouched on refusal');

  // =====================================================================
  // 5. item_unblock deferred (not performed) with an external reference.
  // =====================================================================
  requestLog.length = 0;
  const unblockExternal = await itemUnblock.handler({ iid: 37 });
  assertTrue('unblock-external-deferred', unblockExternal.isError === true, JSON.stringify(unblockExternal));
  assertTrue('unblock-external-mentions-ready', /ready/i.test(textOf(unblockExternal)), textOf(unblockExternal));
  assertTrue('unblock-external-mentions-explicit-call', /explicit call/i.test(textOf(unblockExternal)), textOf(unblockExternal));
  assertEq('unblock-external-no-put-sent', requestsMatching('PUT', /\/issues\/37$/).length, 0);
  assertTrue('unblock-external-still-blocked', items.get(37).labels.has('blocked'), 'blocked must stay untouched — never resolved on the server\'s own behalf');

  // item_unblock happy path: no open internal, no external -> removes blocked, one PUT.
  requestLog.length = 0;
  const unblockHappy = await itemUnblock.handler({ iid: 38 });
  assertTrue('unblock-happy-ok', unblockHappy.isError === false, JSON.stringify(unblockHappy));
  const unblockPuts = requestsMatching('PUT', /\/issues\/38$/);
  assertEq('unblock-happy-exactly-one-put', unblockPuts.length, 1);
  if (unblockPuts.length === 1) {
    assertEq('unblock-happy-remove-labels-only', unblockPuts[0].body.remove_labels, 'blocked');
    assertTrue('unblock-happy-no-add-labels', unblockPuts[0].body.add_labels === undefined, JSON.stringify(unblockPuts[0].body));
  }
  assertTrue('unblock-happy-no-longer-blocked', !items.get(38).labels.has('blocked'), Array.from(items.get(38).labels).join(','));

  // item_block happy path: adds blocked, one PUT.
  requestLog.length = 0;
  const blockHappy = await itemBlock.handler({ iid: 40 });
  assertTrue('block-happy-ok', blockHappy.isError === false, JSON.stringify(blockHappy));
  const blockPuts = requestsMatching('PUT', /\/issues\/40$/);
  assertEq('block-happy-exactly-one-put', blockPuts.length, 1);
  if (blockPuts.length === 1) {
    assertEq('block-happy-add-labels-only', blockPuts[0].body.add_labels, 'blocked');
  }
  assertTrue('block-happy-now-blocked', items.get(40).labels.has('blocked'), Array.from(items.get(40).labels).join(','));

  // =====================================================================
  // 6. handoff_signal on someone else's Task refused (permission layer).
  // =====================================================================
  const misdirectedHandoff = policy.checkToolPermission('coder', 'handoff_signal', { taskIid: 999 }, { ownTaskIid: 31 });
  assertTrue('handoff-signal-wrong-task-refused', misdirectedHandoff.ok === false, JSON.stringify(misdirectedHandoff));
  const ownHandoffPermission = policy.checkToolPermission('coder', 'handoff_signal', { taskIid: 31 }, { ownTaskIid: 31 });
  assertTrue('handoff-signal-own-task-allowed', ownHandoffPermission.ok === true, JSON.stringify(ownHandoffPermission));

  // handoff_signal happy path itself (the handler's own business rule, not the
  // permission layer): adds handoff::done, one PUT.
  requestLog.length = 0;
  const signalHappy = await handoffSignal.handler({ taskIid: 31 });
  assertTrue('handoff-signal-happy-ok', signalHappy.isError === false, JSON.stringify(signalHappy));
  const signalPuts = requestsMatching('PUT', /\/issues\/31$/);
  assertEq('handoff-signal-happy-exactly-one-put', signalPuts.length, 1);
  if (signalPuts.length === 1) {
    assertEq('handoff-signal-happy-add-labels-only', signalPuts[0].body.add_labels, 'handoff::done');
  }
  assertTrue('handoff-signal-happy-now-signalled', items.get(31).labels.has('handoff::done'), Array.from(items.get(31).labels).join(','));

  // =====================================================================
  // 7. A structural label refused through label_add.
  // =====================================================================
  requestLog.length = 0;
  const structuralViaAdd = await labelAdd.handler({ iid: 41, label: 'status::impl' });
  assertTrue('label-add-structural-refused', structuralViaAdd.isError === true, JSON.stringify(structuralViaAdd));
  assertEq('label-add-structural-no-put-sent', requestsMatching('PUT', /\/issues\/41$/).length, 0);

  const blockedViaAdd = await labelAdd.handler({ iid: 41, label: 'blocked' });
  assertTrue('label-add-blocked-refused', blockedViaAdd.isError === true, JSON.stringify(blockedViaAdd));

  const handoffViaAdd = await labelAdd.handler({ iid: 41, label: 'handoff::done' });
  assertTrue('label-add-handoff-refused', handoffViaAdd.isError === true, JSON.stringify(handoffViaAdd));

  // follow-up (#269): a PROVENANCE marker, not a user label — label_add must
  // refuse it exactly like the structural families above, since attaching it
  // to an already-existing item (iid 41, no relation to how/when it was
  // created) would assert a false creation-time claim. This is the oracle
  // case that fails if #269's enforcement is ever removed.
  requestLog.length = 0;
  const followUpViaAdd = await labelAdd.handler({ iid: 41, label: 'follow-up' });
  assertTrue('label-add-follow-up-refused', followUpViaAdd.isError === true, JSON.stringify(followUpViaAdd));
  assertEq('label-add-follow-up-no-put-sent', requestsMatching('PUT', /\/issues\/41$/).length, 0);

  // label_add happy path: a genuine user label, one PUT (add_labels only).
  requestLog.length = 0;
  const addUserLabel = await labelAdd.handler({ iid: 41, label: 'triage::needs-look' });
  assertTrue('label-add-user-label-ok', addUserLabel.isError === false, JSON.stringify(addUserLabel));
  const addUserPuts = requestsMatching('PUT', /\/issues\/41$/);
  assertEq('label-add-user-label-exactly-one-put', addUserPuts.length, 1);
  if (addUserPuts.length === 1) {
    assertEq('label-add-user-label-add-only', addUserPuts[0].body.add_labels, 'triage::needs-look');
    assertTrue('label-add-user-label-no-remove', addUserPuts[0].body.remove_labels === undefined, JSON.stringify(addUserPuts[0].body));
  }
  assertTrue('label-add-user-label-present', items.get(41).labels.has('triage::needs-look'), Array.from(items.get(41).labels).join(','));

  // label_remove: a structural label refused too.
  const structuralViaRemove = await labelRemove.handler({ iid: 41, label: 'repo::agent-core' });
  assertTrue('label-remove-structural-refused', structuralViaRemove.isError === true, JSON.stringify(structuralViaRemove));

  // follow-up (#269): label_remove refuses it too — a provenance marker has
  // no legitimate removal path (unlike blocked's item_unblock).
  const followUpViaRemove = await labelRemove.handler({ iid: 41, label: 'follow-up' });
  assertTrue('label-remove-follow-up-refused', followUpViaRemove.isError === true, JSON.stringify(followUpViaRemove));

  // label_remove happy path: a genuine user label, one PUT (remove_labels only).
  requestLog.length = 0;
  const removeUserLabel = await labelRemove.handler({ iid: 41, label: 'module::already-there' });
  assertTrue('label-remove-user-label-ok', removeUserLabel.isError === false, JSON.stringify(removeUserLabel));
  const removeUserPuts = requestsMatching('PUT', /\/issues\/41$/);
  assertEq('label-remove-user-label-exactly-one-put', removeUserPuts.length, 1);
  if (removeUserPuts.length === 1) {
    assertEq('label-remove-user-label-remove-only', removeUserPuts[0].body.remove_labels, 'module::already-there');
    assertTrue('label-remove-user-label-no-add', removeUserPuts[0].body.add_labels === undefined, JSON.stringify(removeUserPuts[0].body));
  }
  assertTrue('label-remove-user-label-gone', !items.get(41).labels.has('module::already-there'), Array.from(items.get(41).labels).join(','));

  // =====================================================================
  // 8. item_close (#270): single-request coupling.
  // =====================================================================
  requestLog.length = 0;
  const closeHappy = await itemClose.handler({ iid: 60 });
  assertTrue('item-close-happy-ok', closeHappy.isError === false, JSON.stringify(closeHappy));
  const closePuts = requestsMatching('PUT', /\/issues\/60$/);
  assertEq('item-close-exactly-one-put', closePuts.length, 1);
  if (closePuts.length === 1) {
    assertEq('item-close-remove-labels', closePuts[0].body.remove_labels, 'status::impl');
    assertEq('item-close-state-event', closePuts[0].body.state_event, 'close');
    assertTrue('item-close-no-add-labels', closePuts[0].body.add_labels === undefined, JSON.stringify(closePuts[0].body));
  }
  assertTrue('item-close-now-closed', items.get(60).state === 'closed', items.get(60).state);
  assertTrue('item-close-status-label-gone', !items.get(60).labels.has('status::impl'), Array.from(items.get(60).labels).join(','));

  // item_close: refused on an already-closed Task — nothing mutated.
  requestLog.length = 0;
  const closeAlready = await itemClose.handler({ iid: 61 });
  assertTrue('item-close-already-closed-refused', closeAlready.isError === true, JSON.stringify(closeAlready));
  assertEq('item-close-already-closed-no-put-sent', requestsMatching('PUT', /\/issues\/61$/).length, 0);

  // item_close: Task arm sweeps handoff::done in the SAME coupled PUT, when
  // present (#302 gap 2 — the exact state #300 hit: a Task closed while
  // still carrying handoff::done, with no tool afterward able to remove it).
  requestLog.length = 0;
  const closeHandoffSweep = await itemClose.handler({ iid: 68 });
  assertTrue('item-close-handoff-sweep-ok', closeHandoffSweep.isError === false, JSON.stringify(closeHandoffSweep));
  const closeHandoffSweepPuts = requestsMatching('PUT', /\/issues\/68$/);
  assertEq('item-close-handoff-sweep-exactly-one-put', closeHandoffSweepPuts.length, 1);
  if (closeHandoffSweepPuts.length === 1) {
    const removed = String(closeHandoffSweepPuts[0].body.remove_labels || '').split(',').sort();
    assertEq('item-close-handoff-sweep-remove-labels', removed.join(','), ['handoff::done', 'status::review'].sort().join(','));
    assertEq('item-close-handoff-sweep-state-event', closeHandoffSweepPuts[0].body.state_event, 'close');
    assertTrue('item-close-handoff-sweep-no-add-labels', closeHandoffSweepPuts[0].body.add_labels === undefined, JSON.stringify(closeHandoffSweepPuts[0].body));
  }
  assertTrue('item-close-handoff-sweep-now-closed', items.get(68).state === 'closed', items.get(68).state);
  // Mutation-proof: this assertion goes RED if the fix left handoff::done
  // standing (the exact defect #302 gap 2 reports) — deleting the sweep
  // would flip this from a fail back to a pass, proving it is a real check.
  assertTrue('item-close-handoff-sweep-label-gone', !items.get(68).labels.has('handoff::done'), Array.from(items.get(68).labels).join(','));
  assertTrue('item-close-handoff-sweep-status-gone', !items.get(68).labels.has('status::review'), Array.from(items.get(68).labels).join(','));

  // item_close: Issue arm happy path (#270 rework r1) — issue::resolved is
  // ADDED (and the prior issue::backlog classifier removed) in the SAME
  // coupled PUT that closes the item; a genuinely different shape from the
  // Task arm's removal-only close above, asserted on the request log the
  // same way.
  requestLog.length = 0;
  const closeIssueHappy = await itemClose.handler({ iid: 62 });
  assertTrue('item-close-issue-happy-ok', closeIssueHappy.isError === false, JSON.stringify(closeIssueHappy));
  const closeIssuePuts = requestsMatching('PUT', /\/issues\/62$/);
  assertEq('item-close-issue-exactly-one-put', closeIssuePuts.length, 1);
  if (closeIssuePuts.length === 1) {
    assertEq('item-close-issue-add-labels', closeIssuePuts[0].body.add_labels, 'issue::resolved');
    assertEq('item-close-issue-remove-labels', closeIssuePuts[0].body.remove_labels, 'issue::backlog');
    assertEq('item-close-issue-state-event', closeIssuePuts[0].body.state_event, 'close');
  }
  assertTrue('item-close-issue-now-closed', items.get(62).state === 'closed', items.get(62).state);
  assertTrue('item-close-issue-resolved-added', items.get(62).labels.has('issue::resolved'), Array.from(items.get(62).labels).join(','));
  assertTrue('item-close-issue-backlog-gone', !items.get(62).labels.has('issue::backlog'), Array.from(items.get(62).labels).join(','));

  // item_close: refused on an Issue already carrying issue::resolved —
  // ISSUE_GRAPH has no legal edge FROM its own terminal state, so this
  // refuses exactly like an illegal Task transition would, nothing mutated.
  requestLog.length = 0;
  const closeIssueTerminal = await itemClose.handler({ iid: 65 });
  assertTrue('item-close-issue-terminal-refused', closeIssueTerminal.isError === true, JSON.stringify(closeIssueTerminal));
  assertEq('item-close-issue-terminal-no-put-sent', requestsMatching('PUT', /\/issues\/65$/).length, 0);

  // =====================================================================
  // 9. item_reopen (#270): single-request coupling.
  // =====================================================================
  requestLog.length = 0;
  const reopenHappy = await itemReopen.handler({ iid: 63, to: 'status::backlog' });
  assertTrue('item-reopen-happy-ok', reopenHappy.isError === false, JSON.stringify(reopenHappy));
  const reopenPuts = requestsMatching('PUT', /\/issues\/63$/);
  assertEq('item-reopen-exactly-one-put', reopenPuts.length, 1);
  if (reopenPuts.length === 1) {
    assertEq('item-reopen-add-labels', reopenPuts[0].body.add_labels, 'status::backlog');
    assertEq('item-reopen-state-event', reopenPuts[0].body.state_event, 'reopen');
    assertTrue('item-reopen-no-remove-labels', reopenPuts[0].body.remove_labels === undefined, JSON.stringify(reopenPuts[0].body));
  }
  assertTrue('item-reopen-now-opened', items.get(63).state === 'opened', items.get(63).state);
  assertTrue('item-reopen-status-label-present', items.get(63).labels.has('status::backlog'), Array.from(items.get(63).labels).join(','));

  // item_reopen: refused on a still-open Task — nothing to reopen.
  requestLog.length = 0;
  const reopenStillOpen = await itemReopen.handler({ iid: 64, to: 'status::backlog' });
  assertTrue('item-reopen-still-open-refused', reopenStillOpen.isError === true, JSON.stringify(reopenStillOpen));
  assertEq('item-reopen-still-open-no-put-sent', requestsMatching('PUT', /\/issues\/64$/).length, 0);

  // item_reopen: Issue arm happy path (#270 rework r1) — the reverse of the
  // Issue close arm above: reopen AND enter at an entry-state issue:: label
  // in the SAME PUT, which ALSO removes the kept issue::resolved label —
  // the one place in this tool family an Issue label is ever removed.
  requestLog.length = 0;
  const reopenIssueHappy = await itemReopen.handler({ iid: 66, to: 'issue::backlog' });
  assertTrue('item-reopen-issue-happy-ok', reopenIssueHappy.isError === false, JSON.stringify(reopenIssueHappy));
  const reopenIssuePuts = requestsMatching('PUT', /\/issues\/66$/);
  assertEq('item-reopen-issue-exactly-one-put', reopenIssuePuts.length, 1);
  if (reopenIssuePuts.length === 1) {
    assertEq('item-reopen-issue-add-labels', reopenIssuePuts[0].body.add_labels, 'issue::backlog');
    assertEq('item-reopen-issue-remove-labels', reopenIssuePuts[0].body.remove_labels, 'issue::resolved');
    assertEq('item-reopen-issue-state-event', reopenIssuePuts[0].body.state_event, 'reopen');
  }
  assertTrue('item-reopen-issue-now-opened', items.get(66).state === 'opened', items.get(66).state);
  assertTrue('item-reopen-issue-backlog-present', items.get(66).labels.has('issue::backlog'), Array.from(items.get(66).labels).join(','));
  assertTrue('item-reopen-issue-resolved-gone', !items.get(66).labels.has('issue::resolved'), Array.from(items.get(66).labels).join(','));

  // item_reopen: refused on a still-open Issue — nothing to reopen.
  requestLog.length = 0;
  const reopenIssueStillOpen = await itemReopen.handler({ iid: 67, to: 'issue::backlog' });
  assertTrue('item-reopen-issue-still-open-refused', reopenIssueStillOpen.isError === true, JSON.stringify(reopenIssueStillOpen));
  assertEq('item-reopen-issue-still-open-no-put-sent', requestsMatching('PUT', /\/issues\/67$/).length, 0);

  // =====================================================================
  // 10. mr_label_verify (#270): happy path — one PUT, add_labels only.
  // =====================================================================
  requestLog.length = 0;
  const mrLabelHappy = await mrLabelVerify.handler({ mrIid: 70, action: 'add', label: 'review::approved' });
  assertTrue('mr-label-verify-happy-ok', mrLabelHappy.isError === false, JSON.stringify(mrLabelHappy));
  const mrLabelPuts = requestsMatching('PUT', /\/merge_requests\/70$/);
  assertEq('mr-label-verify-exactly-one-put', mrLabelPuts.length, 1);
  if (mrLabelPuts.length === 1) {
    assertEq('mr-label-verify-add-labels', mrLabelPuts[0].body.add_labels, 'review::approved');
  }
  assertTrue(
    'mr-label-verify-label-present',
    mergeRequests.get(70).labels.indexOf('review::approved') !== -1,
    mergeRequests.get(70).labels.join(','),
  );

  // mr_label_verify: structurally refused on action !== "add", no network call.
  requestLog.length = 0;
  const mrLabelRemoveRefused = await mrLabelVerify.handler({ mrIid: 70, action: 'remove', label: 'review::approved' });
  assertTrue('mr-label-verify-remove-refused', mrLabelRemoveRefused.isError === true, JSON.stringify(mrLabelRemoveRefused));
  assertEq('mr-label-verify-remove-no-put-sent', requestsMatching('PUT', /\/merge_requests\/70$/).length, 0);

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    'OK: all mcp-gitlab-status.test.sh cases passed (status_transition legal/illegal per type, single-request ' +
      'coupling for status_transition and handoff_accept, item_unblock refused on open internal dependency and ' +
      'deferred (not performed) on an external reference, item_block/item_unblock/handoff_signal happy paths, ' +
      'handoff_signal on someone else\'s Task refused by the permission layer, structural labels refused through ' +
      'label_add/label_remove, follow-up refused through label_add/label_remove as a provenance marker (#269), ' +
      'label_add/label_remove user-label happy paths, item_close/item_reopen single-request coupling and their ' +
      'own refusals, mr_label_verify happy path and add-only refusal)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
