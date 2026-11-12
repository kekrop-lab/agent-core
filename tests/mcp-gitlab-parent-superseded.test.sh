#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-CLOSE-15 - parentOutcome {"supersededBy": <iid or array of 1-20 distinct iids>}: accepted where "close" is, only for
#                  valid open Issues; one refusal names every failing successor
#   REP-CLOSE-16 - the parent's requirements must be covered by the union of the successors' fields (layer on); the
#                  parent's delivery checks do not run
#   REP-CLOSE-17 - Task and parent close, one comment and one relates-to link per successor on the parent, the parent key
#                  names the successors (always an array) with a per-successor link status;
#                  a failed comment or link write is reported, not thrown; an existing link counts as present
#   REP-CLOSE-18 - with the layer on, an unreadable layer state / parent field / any successor field refuses before any write
# Also checked: MCP-WI-38 (the empty-field guard does not apply to a superseded parent),
#   REP-CLOSE-12 / REP-CLOSE-14 (the placement refusals the outcome shares with "close")
# ---------------------------------------------------------------------------
# Oracle for item-close.cjs's third parent outcome `supersededBy` (agent-core Tasks #1053, #1054: array form).
#
# Covered, each by its own named case (every refusal also asserts that nothing
# was written: no PUT on the Task or the parent, no note, no link, both open):
#   - B is a Task, closed, nonexistent, or the parent itself  -> each refused naming the reason
#   - other open children / a closed parent / no parent        -> refused as "close" is
#   - layer on, B lacks a requirement ID of the parent         -> refused naming the missing IDs and work_item_update
#   - layer on, parent field [] or absent                      -> passes; layer on, B a superset -> passes
#   - layer off                                                -> no requirement check (B without the IDs passes)
#   - success: Task and parent close (one coupled PUT each), "superseded by #B" comment and
#     relates-to link on the parent, the result's parent key names B, no delivery gate ran
#   - malformed shapes (two keys, zero, string)                -> refused
#   - array form (#1054): integer = one-element array; two successors close, one comment naming both, both linked;
#     empty / 21 entries / duplicate / non-integer entry -> refused; two bad successors named in one refusal;
#     requirements split across successors pass, an ID covered by none is refused; an unreadable successor
#     field refuses; one failing link write reports link:false for that successor only
#
# Same stub-server technique as tests/mcp-gitlab-parent-outcome.test.sh. The requirements layer is
# stubbed on its module (loadState = on/off switch, checkClose and the empty-field guard count calls).
# Deliberately at the repository ROOT, outside every vendored layer; picked up by the shared
# tests-core CI job's tests/mcp-gitlab-*.test.sh glob.
#
# Usage: sh tests/mcp-gitlab-parent-superseded.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-parent-superseded-test.$$)"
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-superseded-1234567890\n', 'utf8');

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
const policy = require(path.join(toolsDir, '..', 'policy.cjs'));
const { renderReportComment } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));
const requirementsLayer = require(path.join(toolsDir, 'lib', 'requirements-layer.cjs'));
const closeGuard = require(path.join(toolsDir, 'lib', 'requirements-close-guard.cjs'));
const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));
ctxLib.getProjectConfig = () => ({ defaultBranch: 'trunk' });

// The layer: loadState is the on/off switch; the delivery gates must never run for a superseded parent.
let layerOn = true;
let deliveryGateCalls = 0;
requirementsLayer.loadState = async () => {
  if (layerLoadThrows) throw new Error('stub: layer state unreadable');
  return layerOn ? { layerActive: true } : { layerActive: false };
};
requirementsLayer.checkClose = async () => {
  deliveryGateCalls += 1;
  return { ok: false, rule: 'requirements', reason: 'delivery gate must not run for supersededBy' };
};
closeGuard.checkEmptyFieldGuard = async () => {
  deliveryGateCalls += 1;
  return { ok: false, rule: 'guard', reason: 'empty-field guard must not run for supersededBy' };
};

const textOf = (res) => res.content[0].text;
const jsonOf = (res) => JSON.parse(textOf(res));

function descriptionWith(requirements) {
  const r = policy.renderDescription({ summary: 'Body.', summaryLanguage: 'en', english: 'Body.', dependsOn: [], requirements });
  if (!r.ok) throw new Error('fixture: renderDescription failed: ' + JSON.stringify(r));
  return r.text;
}

const items = new Map();
const notesByIssue = new Map();
const posted = []; // {issue, body} of every note written
const links = []; // {source, target, type} of every link written
const existingLinks = []; // {source, target}: links that already exist before the close
let failNotePost = false;
let failLinkPost = false;
let failLinkFor = null; // fail the link write for this one successor iid only
let layerLoadThrows = false;
let nextIid = 1000;
// A requirement block whose body is not valid JSON: the field reads back as unreadable.
function breakField(iid) {
  const item = items.get(iid);
  item.description = item.description.replace('["RQ-1"]', 'not json');
}

function seed(iid, type, labels, requirements, parentIid, state) {
  items.set(iid, { iid, type, state: state || 'opened', labels: new Set(labels), description: descriptionWith(requirements), parentIid: parentIid || null });
}
function injectFinalReport(iid) {
  notesByIssue.set(iid, [
    {
      id: 1,
      body: renderReportComment({
        schema: 'kekrop-task-report/1', task: iid, issue: null, branch: 'task/' + iid + '-x', mr: 900000 + iid,
        route: ['impl', 'review'], timing: { created: '2026-01-01T00:00:00.000Z' }, dispatches: [], review: null, qa: null,
        pipelines: [], code: { commits: 1, files_changed: 1, loc_added: 1, loc_removed: 0, modules: [], tests_added: 0 },
        draft: false, adoptionEntryText: 'no adoption entry: test', followUpsText: 'no follow-ups',
      }),
    },
  ]);
}
const ISSUE_LABELS = ['kind::feature', 'issue::backlog', 'repo::agent-core'];
function newIssue(requirements, state) {
  const iid = nextIid++;
  seed(iid, 'Issue', ISSUE_LABELS, requirements, null, state);
  return iid;
}
function newTask(parentIid) {
  const iid = nextIid++;
  seed(iid, 'Task', ['kind::chore', 'status::review', 'repo::agent-core'], undefined, parentIid);
  injectFinalReport(iid);
  return iid;
}
// A parent with its sole open Task and a valid successor B carrying `bReqs`.
function fixture(parentReqs, bReqs) {
  const parent = newIssue(parentReqs);
  const task = newTask(parent);
  const b = newIssue(bReqs);
  return { parent, task, b };
}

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
const base = '/api/v4/projects/' + PROJECT_ID;

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const pathname = new URL(req.url, 'http://stub.invalid').pathname;
    let body = {};
    if (bodyText) {
      try { body = JSON.parse(bodyText); } catch (e) { body = {}; }
    }
    requestLog.push({ method: req.method, pathname, body });
    const send = (status, obj, h) => {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, h));
      res.end(JSON.stringify(obj));
    };

    if (req.method === 'POST' && pathname === '/api/graphql') {
      const q = String(body.query || '');
      if (q.indexOf('workItems(iids') !== -1) {
        const iids = ((body.variables || {}).iids || []).map(Number);
        send(200, { data: { project: { workItems: { nodes: iids.map((i) => items.get(i)).filter(Boolean).map(shapeNode) } } } });
        return;
      }
      send(200, { errors: [{ message: 'stub: unrecognized GraphQL query' }] });
      return;
    }
    if (pathname === base && req.method === 'GET') { send(200, { path_with_namespace: FULL_PATH }); return; }
    if (pathname === base + '/issues' && req.method === 'GET') { send(200, [], { 'X-Next-Page': '' }); return; }

    let m = pathname.match(new RegExp('^' + base + '/issues/(\\d+)/links$'));
    if (m && req.method === 'GET') {
      const rows = existingLinks.filter((l) => l.source === Number(m[1])).map((l) => ({ iid: l.target, project_id: PROJECT_ID, title: 't', state: 'opened', link_type: 'relates_to', issue_link_id: 1 }));
      send(200, rows);
      return;
    }
    if (m && req.method === 'POST' && failLinkFor !== null && body.target_issue_iid === failLinkFor) { send(500, { message: 'stub: link write failed for one successor' }); return; }
    if (m && req.method === 'POST' && failLinkPost) { send(500, { message: 'stub: link write failed' }); return; }
    if (m && req.method === 'POST' && existingLinks.some((l) => l.source === Number(m[1]) && l.target === body.target_issue_iid)) {
      send(409, { message: 'Issue(s) already assigned' });
      return;
    }
    if (m && req.method === 'POST') {
      links.push({ source: Number(m[1]), target: body.target_issue_iid, type: body.link_type });
      send(201, { source_issue: { iid: Number(m[1]) }, target_issue: { iid: body.target_issue_iid }, link_type: body.link_type });
      return;
    }
    m = pathname.match(new RegExp('^' + base + '/issues/(\\d+)/notes$'));
    if (m && req.method === 'GET') { send(200, notesByIssue.get(Number(m[1])) || [], { 'X-Next-Page': '' }); return; }
    if (m && req.method === 'POST' && failNotePost) { send(500, { message: 'stub: note write failed' }); return; }
    if (m && req.method === 'POST') {
      posted.push({ issue: Number(m[1]), body: body.body });
      send(201, { id: 5000 + posted.length, body: body.body });
      return;
    }
    m = pathname.match(new RegExp('^' + base + '/issues/(\\d+)/notes/(\\d+)$'));
    if (m && req.method === 'GET') {
      const n = posted[Number(m[2]) - 5001];
      send(n ? 200 : 404, n ? { id: Number(m[2]), body: n.body } : { message: '404' });
      return;
    }
    m = pathname.match(new RegExp('^' + base + '/issues/(\\d+)$'));
    if (m) {
      const item = items.get(Number(m[1]));
      if (!item) { send(404, { message: '404 Issue Not Found' }); return; }
      if (req.method === 'PUT') {
        if (typeof body.add_labels === 'string' && body.add_labels.trim() !== '') body.add_labels.split(',').forEach((l) => item.labels.add(l));
        if (typeof body.remove_labels === 'string' && body.remove_labels.trim() !== '') body.remove_labels.split(',').forEach((l) => item.labels.delete(l));
        if (body.state_event === 'close') item.state = 'closed';
      }
      send(200, { iid: item.iid, state: item.state, labels: Array.from(item.labels), description: item.description });
      return;
    }
    send(404, { message: '404 stub: unrecognized route ' + req.method + ' ' + pathname });
  });
});

const putsFor = (iid) => requestLog.filter((r) => r.method === 'PUT' && r.pathname === base + '/issues/' + iid);

// A refused close: isError, every needle named, nothing written anywhere.
function assertRefusedBeforeWrite(label, res, needles, iids) {
  assertTrue(label + '-refused', res.isError === true, textOf(res));
  for (const n of needles) assertTrue(label + '-names-' + String(n), new RegExp(n).test(textOf(res)), textOf(res));
  assertTrue(label + '-says-nothing-written', /nothing was written/.test(textOf(res)), textOf(res));
  for (const iid of iids) {
    assertTrue(label + '-no-put-on-' + iid, putsFor(iid).length === 0, JSON.stringify(putsFor(iid)));
    assertTrue(label + '-still-open-' + iid, items.get(iid).state === 'opened', items.get(iid).state);
  }
  assertTrue(label + '-no-note', posted.length === 0, JSON.stringify(posted));
  assertTrue(label + '-no-link', links.length === 0, JSON.stringify(links));
}
function reset() {
  requestLog.length = 0;
  posted.length = 0;
  links.length = 0;
  existingLinks.length = 0;
  failNotePost = false;
  failLinkPost = false;
  failLinkFor = null;
  layerLoadThrows = false;
  deliveryGateCalls = 0;
}

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // ---- REP-CLOSE-15: each bad B is refused before any write ---------------
  {
    const f = fixture(['RQ-1'], ['RQ-1']);
    const aTask = newTask(null); // a Task, as B
    const closedIssue = newIssue(['RQ-1'], 'closed');
    reset();
    assertRefusedBeforeWrite('b-a-task', await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: aTask } }), ['#' + aTask, 'not an Issue', 'supersededBy'], [f.task, f.parent]);
    assertRefusedBeforeWrite('b-closed', await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: closedIssue } }), ['#' + closedIssue, 'already', 'not open'], [f.task, f.parent]);
    assertRefusedBeforeWrite('b-nonexistent', await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: 99999 } }), ['#99999', 'does not exist'], [f.task, f.parent]);
    assertRefusedBeforeWrite('b-the-parent', await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: f.parent } }), ['#' + f.parent, 'parent Issue itself'], [f.task, f.parent]);
    assertTrue('b-refusals-ran-no-delivery-gate', deliveryGateCalls === 0, String(deliveryGateCalls));
  }

  // ---- REP-CLOSE-15 / REP-CLOSE-12 / REP-CLOSE-14: placement as "close" ----
  {
    const parent = newIssue(['RQ-1']);
    const t1 = newTask(parent);
    const t2 = newTask(parent);
    const b = newIssue(['RQ-1']);
    reset();
    assertRefusedBeforeWrite('other-open-children', await itemClose.handler({ iid: t1, parentOutcome: { supersededBy: b } }), ['still has other open children', '#' + t2], [t1, t2, parent]);

    const closedParent = newIssue(['RQ-1'], 'closed');
    const ct = newTask(closedParent);
    reset();
    assertRefusedBeforeWrite('closed-parent', await itemClose.handler({ iid: ct, parentOutcome: { supersededBy: b } }), ['already', 'CLOSED', 'omit parentOutcome'], [ct]);

    const orphan = newTask(null);
    reset();
    assertRefusedBeforeWrite('no-parent', await itemClose.handler({ iid: orphan, parentOutcome: { supersededBy: b } }), ['no parent Issue', 'omit it'], [orphan]);
  }

  // ---- malformed shapes ----------------------------------------------------
  for (const [label, value] of [['two-keys', { supersededBy: 1, next: 1 }], ['zero', { supersededBy: 0 }], ['string', { supersededBy: '1' }]]) {
    const f = fixture([], []);
    reset();
    const res = await itemClose.handler({ iid: f.task, parentOutcome: value });
    assertTrue('malformed-' + label + '-refused', res.isError === true && /supersededBy/.test(textOf(res)) && /must be/.test(textOf(res)), textOf(res));
    // REP-CLOSE-15: the shape refusal of this outcome states it too.
    assertTrue('malformed-' + label + '-says-nothing-written', /nothing was written/.test(textOf(res)), textOf(res));
    assertTrue('malformed-' + label + '-nothing-written', putsFor(f.task).length === 0 && putsFor(f.parent).length === 0 && items.get(f.task).state === 'opened', JSON.stringify(requestLog));
  }

  // ---- REP-CLOSE-16: requirement subset, layer on -------------------------
  {
    const f = fixture(['RQ-1', 'RQ-2'], ['RQ-1']);
    reset();
    const res = await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: f.b } });
    assertRefusedBeforeWrite('layer-missing-id', res, ['RQ-2', 'work_item_update', 'requirements'], [f.task, f.parent, f.b]);
    assertTrue('layer-missing-id-does-not-name-present-id', !/RQ-1/.test(textOf(res)), textOf(res));
    // B has no field at all: every parent ID is missing.
    const g = fixture(['RQ-1'], undefined);
    reset();
    assertRefusedBeforeWrite('layer-b-absent-field', await itemClose.handler({ iid: g.task, parentOutcome: { supersededBy: g.b } }), ['RQ-1', 'work_item_update'], [g.task, g.parent]);
  }

  // ---- REP-CLOSE-18: fail closed when a state the check needs cannot be read (layer on) ----
  {
    const f = fixture(['RQ-1'], ['RQ-1']);
    reset();
    layerLoadThrows = true;
    assertRefusedBeforeWrite('failclosed-layer-state', await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: f.b } }), ['requirements-layer state', 'could not be read', 'unreadable'], [f.task, f.parent, f.b]);

    const g = fixture(['RQ-1'], ['RQ-1']);
    breakField(g.parent);
    reset();
    assertRefusedBeforeWrite('failclosed-parent-field', await itemClose.handler({ iid: g.task, parentOutcome: { supersededBy: g.b } }), ['requirement field is unreadable', '#' + g.parent], [g.task, g.parent, g.b]);

    const h = fixture(['RQ-1'], ['RQ-1']);
    breakField(h.b);
    reset();
    assertRefusedBeforeWrite('failclosed-b-field', await itemClose.handler({ iid: h.task, parentOutcome: { supersededBy: h.b } }), ['requirement field is unreadable', '#' + h.b], [h.task, h.parent, h.b]);

    // Layer off: the check does not exist, so an unreadable parent field does not refuse.
    layerOn = false;
    const k = fixture(['RQ-1'], undefined);
    breakField(k.parent);
    reset();
    const ok = await itemClose.handler({ iid: k.task, parentOutcome: { supersededBy: k.b } });
    assertTrue('layer-off-unreadable-parent-field-passes', ok.isError === false && items.get(k.parent).state === 'closed', textOf(ok));
    layerOn = true;
  }

  // ---- REP-CLOSE-17: partial failure and an existing link -------------------
  {
    const f = fixture(['RQ-1'], ['RQ-1']);
    reset();
    failNotePost = true;
    const res = await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: f.b } });
    const pk = res.isError === false ? jsonOf(res).parent : null;
    assertTrue('comment-fails-call-succeeds', res.isError === false && items.get(f.task).state === 'closed' && items.get(f.parent).state === 'closed', textOf(res));
    assertTrue('comment-fails-flag-and-error', pk && pk.closed === true && pk.comment === false && typeof pk.commentError === 'string' && pk.commentError !== '' && pk.links.length === 1 && pk.links[0].link === true, JSON.stringify(pk));
    assertTrue('comment-fails-nothing-undone', putsFor(f.task).length === 1 && putsFor(f.parent).length === 1 && links.length === 1, JSON.stringify(requestLog.filter((r) => r.method === 'PUT')));

    const g = fixture(['RQ-1'], ['RQ-1']);
    reset();
    failLinkPost = true;
    const res2 = await itemClose.handler({ iid: g.task, parentOutcome: { supersededBy: g.b } });
    const pk2 = res2.isError === false ? jsonOf(res2).parent : null;
    assertTrue('link-fails-call-succeeds', res2.isError === false && items.get(g.task).state === 'closed' && items.get(g.parent).state === 'closed', textOf(res2));
    assertTrue('link-fails-flag-and-error', pk2 && pk2.closed === true && pk2.links.length === 1 && pk2.links[0].iid === g.b && pk2.links[0].link === false && typeof pk2.links[0].linkError === 'string' && pk2.links[0].linkError !== '' && pk2.comment === true, JSON.stringify(pk2));

    const h = fixture(['RQ-1'], ['RQ-1']);
    reset();
    existingLinks.push({ source: h.parent, target: h.b });
    const res3 = await itemClose.handler({ iid: h.task, parentOutcome: { supersededBy: h.b } });
    const pk3 = res3.isError === false ? jsonOf(res3).parent : null;
    assertTrue('existing-link-counts-as-present', pk3 && pk3.closed === true && pk3.links.length === 1 && pk3.links[0].link === true && pk3.links[0].linkError === undefined && pk3.comment === true, JSON.stringify(pk3));
  }

  // ---- REP-CLOSE-16: a superset, an empty parent field, no layer ----------
  const successes = [
    ['superset', ['RQ-1', 'RQ-2'], ['RQ-2', 'RQ-1', 'RQ-3'], true],
    ['empty-parent-field', [], undefined, true],
    ['absent-parent-field', undefined, ['RQ-9'], true],
    ['layer-off-no-check', ['RQ-1', 'RQ-2'], ['RQ-7'], false],
  ];
  for (const [label, parentReqs, bReqs, layer] of successes) {
    layerOn = layer;
    const f = fixture(parentReqs, bReqs);
    reset();
    const res = await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: f.b } });
    assertTrue(label + '-succeeds', res.isError === false, textOf(res));
    assertTrue(label + '-task-closed', items.get(f.task).state === 'closed', items.get(f.task).state);
    assertTrue(label + '-parent-closed', items.get(f.parent).state === 'closed', items.get(f.parent).state);
    assertTrue(label + '-b-untouched', items.get(f.b).state === 'opened' && putsFor(f.b).length === 0, JSON.stringify(putsFor(f.b)));
    assertTrue(label + '-no-delivery-gate', deliveryGateCalls === 0, String(deliveryGateCalls));
  }
  layerOn = true;

  // ---- REP-CLOSE-17: what is written and reported -------------------------
  {
    const f = fixture(['RQ-1'], ['RQ-1', 'RQ-2']);
    reset();
    const res = await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: f.b } });
    assertTrue('success-ok', res.isError === false, textOf(res));
    assertTrue('success-one-put-per-item', putsFor(f.task).length === 1 && putsFor(f.parent).length === 1, JSON.stringify(requestLog.filter((r) => r.method === 'PUT')));
    const parentPut = putsFor(f.parent)[0].body;
    assertTrue('success-parent-coupled-close', parentPut.state_event === 'close' && /issue::resolved/.test(parentPut.add_labels || '') && /issue::backlog/.test(parentPut.remove_labels || ''), JSON.stringify(parentPut));
    assertTrue('success-parent-resolved', items.get(f.parent).labels.has('issue::resolved') && !items.get(f.parent).labels.has('issue::backlog'), Array.from(items.get(f.parent).labels).join(','));
    assertTrue('success-comment-on-parent', posted.length === 1 && posted[0].issue === f.parent && posted[0].body === 'superseded by #' + f.b, JSON.stringify(posted));
    assertTrue('success-relates-to-link', links.length === 1 && links[0].source === f.parent && links[0].target === f.b && links[0].type === 'relates_to', JSON.stringify(links));
    const parentKey = jsonOf(res).parent;
    assertTrue(
      'success-result-names-b',
      parentKey && parentKey.iid === f.parent && parentKey.closed === true && parentKey.outcome === 'superseded' && Array.isArray(parentKey.supersededBy) && parentKey.supersededBy.length === 1 && parentKey.supersededBy[0] === f.b && parentKey.comment === true && parentKey.links.length === 1 && parentKey.links[0].iid === f.b && parentKey.links[0].link === true,
      JSON.stringify(parentKey),
    );
  }

  // ---- REP-CLOSE-15 (array form): shape refusals before any write -----------
  {
    const f = fixture([], []);
    const dup = newIssue([]);
    const many = [];
    for (let i = 0; i < 21; i += 1) many.push(newIssue([]));
    const shapes = [
      ['array-empty', []],
      ['array-21-entries', many],
      ['array-duplicate', [dup, f.b, dup]],
      ['array-string-entry', [f.b, 'x']],
      ['array-float-entry', [f.b, 1.5]],
      ['array-zero-entry', [f.b, 0]],
      ['array-negative-entry', [f.b, -3]],
      ['array-nested', [[f.b]]],
    ];
    for (const [label, value] of shapes) {
      reset();
      assertRefusedBeforeWrite(label, await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: value } }), ['supersededBy', '1 to 20'], [f.task, f.parent, f.b, dup]);
    }
    // The bound is inclusive: exactly 20 distinct valid successors are accepted.
    const g = fixture([], []);
    const twenty = [];
    for (let i = 0; i < 20; i += 1) twenty.push(newIssue([]));
    reset();
    const res = await itemClose.handler({ iid: g.task, parentOutcome: { supersededBy: twenty } });
    assertTrue('array-20-entries-accepted', res.isError === false && jsonOf(res).parent.supersededBy.length === 20 && links.length === 20, textOf(res));
    // The array form shares the other shape rules: no extra key beside it.
    const h = fixture([], []);
    reset();
    const res2 = await itemClose.handler({ iid: h.task, parentOutcome: { supersededBy: [h.b], next: h.b } });
    assertTrue('array-extra-key-refused', res2.isError === true && /nothing was written/.test(textOf(res2)) && items.get(h.task).state === 'opened', textOf(res2));
  }

  // ---- REP-CLOSE-15 / REP-CLOSE-17 (array form): success and the integer form ----
  {
    const f = fixture(['RQ-1'], ['RQ-1']);
    reset();
    const res = await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: f.b } });
    assertTrue('integer-form-accepted', res.isError === false, textOf(res));
    assertTrue('integer-form-result-is-one-element-array', JSON.stringify(jsonOf(res).parent.supersededBy) === JSON.stringify([f.b]), textOf(res));

    const g = fixture(['RQ-1', 'RQ-2'], ['RQ-1']);
    const b2 = newIssue(['RQ-2']);
    reset();
    const res2 = await itemClose.handler({ iid: g.task, parentOutcome: { supersededBy: [g.b, b2] } });
    assertTrue('array-two-succeeds', res2.isError === false, textOf(res2));
    assertTrue('array-two-task-and-parent-closed', items.get(g.task).state === 'closed' && items.get(g.parent).state === 'closed', 'task/parent not closed');
    assertTrue('array-two-successors-untouched', putsFor(g.b).length === 0 && putsFor(b2).length === 0 && items.get(g.b).state === 'opened' && items.get(b2).state === 'opened', JSON.stringify(requestLog));
    assertTrue('array-two-one-comment-naming-both', posted.length === 1 && posted[0].issue === g.parent && posted[0].body === 'superseded by #' + g.b + ', #' + b2, JSON.stringify(posted));
    assertTrue('array-two-both-linked', links.length === 2 && links.every((l) => l.source === g.parent && l.type === 'relates_to') && links[0].target === g.b && links[1].target === b2, JSON.stringify(links));
    const pk = jsonOf(res2).parent;
    assertTrue(
      'array-two-result',
      pk.outcome === 'superseded' && JSON.stringify(pk.supersededBy) === JSON.stringify([g.b, b2]) && pk.comment === true &&
        JSON.stringify(pk.links) === JSON.stringify([{ iid: g.b, link: true }, { iid: b2, link: true }]),
      JSON.stringify(pk),
    );
    assertTrue('array-two-no-delivery-gate', deliveryGateCalls === 0, String(deliveryGateCalls));

    // The comment keeps the order given.
    const h = fixture([], []);
    const h2 = newIssue([]);
    reset();
    await itemClose.handler({ iid: h.task, parentOutcome: { supersededBy: [h2, h.b] } });
    assertTrue('array-comment-order-as-given', posted.length === 1 && posted[0].body === 'superseded by #' + h2 + ', #' + h.b, JSON.stringify(posted));
  }

  // ---- REP-CLOSE-15 (array form): every failing successor named in one refusal ----
  {
    const f = fixture(['RQ-1'], ['RQ-1']);
    const aTask = newTask(null);
    const closedIssue = newIssue(['RQ-1'], 'closed');
    reset();
    const res = await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: [f.b, aTask, 99998, closedIssue, f.parent] } });
    assertRefusedBeforeWrite('multi-bad', res, ['#' + aTask + ' is a', 'not an Issue', '#99998 does not exist', '#' + closedIssue + ' is already', '#' + f.parent + ' is the parent Issue itself', 'supersededBy'], [f.task, f.parent, f.b]);
    assertTrue('multi-bad-does-not-name-the-valid-one', !new RegExp('#' + f.b + '\\b').test(textOf(res)), textOf(res));
    assertTrue('multi-bad-single-refusal', res.isError === true && (textOf(res).match(/nothing was written/g) || []).length === 1, textOf(res));
  }

  // ---- REP-CLOSE-16 (array form): coverage by the union ---------------------
  {
    const f = fixture(['RQ-1', 'RQ-2', 'RQ-3'], ['RQ-1']);
    const b2 = newIssue(['RQ-2', 'RQ-3']);
    reset();
    const res = await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: [f.b, b2] } });
    assertTrue('union-split-passes', res.isError === false && items.get(f.parent).state === 'closed', textOf(res));

    const g = fixture(['RQ-1', 'RQ-2', 'RQ-3'], ['RQ-1']);
    const g2 = newIssue(['RQ-2']);
    reset();
    const res2 = await itemClose.handler({ iid: g.task, parentOutcome: { supersededBy: [g.b, g2] } });
    assertRefusedBeforeWrite('union-missing-id', res2, ['RQ-3', 'work_item_update', 'requirements', '#' + g.b, '#' + g2], [g.task, g.parent, g.b, g2]);
    assertTrue('union-missing-id-names-only-the-uncovered', !/RQ-1/.test(textOf(res2)) && !/RQ-2/.test(textOf(res2)), textOf(res2));
  }

  // ---- REP-CLOSE-18 (array form): an unreadable successor field refuses, naming that successor ----
  {
    const f = fixture(['RQ-1'], ['RQ-1']);
    const b2 = newIssue(['RQ-1']);
    breakField(b2);
    reset();
    const res = await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: [f.b, b2] } });
    assertRefusedBeforeWrite('failclosed-second-successor-field', res, ['#' + b2 + ': its requirement field is unreadable'], [f.task, f.parent, f.b, b2]);
    assertTrue('failclosed-second-successor-does-not-name-readable-one', !new RegExp('#' + f.b + '\\b').test(textOf(res)), textOf(res));
  }

  // ---- REP-CLOSE-17 (array form): one failing link write is reported for that successor only ----
  {
    const f = fixture(['RQ-1'], ['RQ-1']);
    const b2 = newIssue(['RQ-1']);
    reset();
    failLinkFor = b2;
    const res = await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: [f.b, b2] } });
    failLinkFor = null;
    const pk = res.isError === false ? jsonOf(res).parent : null;
    assertTrue('one-link-fails-call-succeeds', res.isError === false && items.get(f.task).state === 'closed' && items.get(f.parent).state === 'closed', textOf(res));
    assertTrue(
      'one-link-fails-reported-per-successor',
      pk && pk.comment === true && pk.links.length === 2 && pk.links[0].iid === f.b && pk.links[0].link === true && pk.links[0].linkError === undefined &&
        pk.links[1].iid === b2 && pk.links[1].link === false && typeof pk.links[1].linkError === 'string' && pk.links[1].linkError !== '',
      JSON.stringify(pk),
    );
    assertTrue('one-link-fails-other-link-written', links.length === 1 && links[0].target === f.b, JSON.stringify(links));

    // An existing link for one successor counts as present, the other is written.
    const g = fixture([], []);
    const g2 = newIssue([]);
    reset();
    existingLinks.push({ source: g.parent, target: g2 });
    const res2 = await itemClose.handler({ iid: g.task, parentOutcome: { supersededBy: [g.b, g2] } });
    const pk2 = res2.isError === false ? jsonOf(res2).parent : null;
    assertTrue('one-existing-link-present', pk2 && pk2.links.length === 2 && pk2.links.every((l) => l.link === true && l.linkError === undefined) && links.length === 1 && links[0].target === g.b, JSON.stringify(pk2));
  }

  // ---- MCP-WI-38: the empty-field guard does not stop a superseded parent --
  {
    const f = fixture([], ['RQ-1']);
    const reqChild = newTask(f.parent);
    items.get(reqChild).state = 'closed';
    items.get(reqChild).labels.add('kind::requirements');
    reset();
    const res = await itemClose.handler({ iid: f.task, parentOutcome: { supersededBy: f.b } });
    assertTrue('guard-not-applied-succeeds', res.isError === false && deliveryGateCalls === 0, textOf(res));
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
    'OK: item_close parentOutcome supersededBy (agent-core Tasks #1053, #1054) -- refused before any write: B a Task / closed / nonexistent / the parent, ' +
      'other open children, closed parent, no parent, malformed, a requirement ID missing in B (layer on); succeeds: superset, empty or absent parent field, ' +
      'layer off; array form: integer = one-element array, two successors, shape refusals, every bad successor named once, union coverage, ' +
      'unreadable successor field, per-successor link status; writes the coupled parent close, the "superseded by" comment and the relates-to links, names the successors in the parent key, runs no delivery gate\n',
  );
}

main().catch((e) => {
  // Close the stub first: its listening socket would otherwise keep the process alive.
  server.close();
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
