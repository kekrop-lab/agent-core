#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #1049 (child of Issue #1046): the empty-requirement-field guard of `item_close`.
# Covers:
#   tooling/mcp-gitlab/tools/lib/requirements-close-guard.cjs  (the guard)
#   tooling/mcp-gitlab/tools/item-close.cjs                    (wired into the Issue arm and into a Task's
#                                                               parentOutcome "close", before any write)
#
# Deliberately at the repository ROOT, outside every vendored layer - nothing here is added to
# .claude/instructions.yml. Picked up automatically by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob.
#
# Self-contained: NO real network call and NO real GitLab token - a small stub HTTP server on loopback answers in
# the real GitLab CE shapes (GraphQL work items with a hierarchy widget, REST issues filtered by label and state,
# REST notes, the repository tree and raw files). The project's default branch is "trunk".
#
# Scenarios (each case below is named by its label):
#   G1. direct Issue close, layer on, requirement field [] and a kind::requirements child (open or closed): refused
#       naming the empty field, the children and both ways forward; no write.
#   G2. the same through a Task's parentOutcome "close": refused before any write (the Task stays open too).
#   G3. a valid requirementsRejectedNoteId passes, directly and through parentOutcome "close", and is reported.
#   G4. a note id that is not a comment on that Issue (another Issue's note, a system note, an unknown id) is refused.
#   G5. a non-empty field is not guarded; an Issue with no kind::requirements child closes with [].
#   G6. the note id lifts only this guard: an absent field and a list naming an unimplemented requirement stay refused.
#   G7. no guard without the requirements layer.
#   G8. a failed read of the children fails closed; a note id on a Task close that does not close the parent, and a
#       malformed note id, are refused.
#
# Usage: sh tests/mcp-gitlab-requirements-close-guard.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCP-WI-38 (the guard: layer on, kind::requirements child, empty field; direct close and parentOutcome "close")
#   MCP-WI-39 (the refusal names the field, the children and both ways forward; requirementsRejectedNoteId passes it
#              only for a comment on that Issue and is reported)
#   MCP-WI-27 (the note id lifts only the guard of MCP-WI-38; a refusal writes nothing)
#   REQ-LIFE-17 (the reject branch of the drafting Task closes the Issue with the recorded rejection named)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-requirements-close-guard-test.$$)"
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-close-guard-1234567890\n', 'utf8');

const PROJECT_ID = 1;
const FULL_PATH = 'kekrop-lab/agent-core/instructions';
const DEFAULT_BRANCH = 'trunk';
const REPO_LABEL = 'repo::agent-core';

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
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}

const itemClose = require(path.join(toolsDir, 'item-close.cjs'));
const { renderReportComment } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));
const policy = require(path.join(toolsDir, '..', 'policy.cjs'));

const textOf = (res) => res.content[0].text;
const jsonOf = (res) => JSON.parse(textOf(res));

// ---------------------------------------------------------------------------
// the stub
// ---------------------------------------------------------------------------
const items = new Map();
const notesByIssue = new Map();
const requestLog = [];
let failIssueList = false;

function descriptionWith(requirements) {
  const r = policy.renderDescription({ summary: 'Body.', summaryLanguage: 'en', english: 'Body.', dependsOn: [], requirements });
  if (!r.ok) throw new Error('fixture: renderDescription failed: ' + JSON.stringify(r));
  return r.text;
}
function seed(iid, type, labels, description, parentIid, state) {
  items.set(iid, {
    iid,
    gid: 'gid://gitlab/WorkItem/' + iid,
    type,
    title: 'item ' + iid,
    state: state || 'opened',
    description,
    labels: new Set(labels),
    parentIid: parentIid || null,
  });
}
function seedIssue(iid, requirements) {
  seed(iid, 'Issue', ['kind::feature', 'issue::backlog', REPO_LABEL], descriptionWith(requirements));
}
// A kind::requirements child Task of an Issue: open (status::review, closable) or already closed.
function seedRequirementsChild(iid, parentIid, closed) {
  seed(iid, 'Task', closed ? ['kind::requirements', REPO_LABEL] : ['kind::requirements', 'status::review', REPO_LABEL], descriptionWith(undefined), parentIid, closed ? 'closed' : 'opened');
}
function injectFinalReport(iid) {
  notesByIssue.set(iid, [
    {
      id: 1,
      system: false,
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
      {
        parent: item.parentIid ? { iid: String(item.parentIid) } : null,
        children: {
          nodes: Array.from(items.values())
            .filter((c) => c.parentIid === item.iid)
            .map((c) => ({ iid: String(c.iid), title: c.title, state: c.state === 'closed' ? 'CLOSED' : 'OPEN' })),
        },
      },
    ],
  };
}

// Repository files at the default branch only.
let repoFiles = {};
const fact = (id) => '### ' + id + ' — A fact\n- **kind:** req\n\nBody of ' + id + '.\n';
const reqFact = (id) => '### ' + id + ' — A requirement\n- **kind:** req\n- **status:** approved\n\nThe requirement ' + id + '.\n';
function layerRepo() {
  return {
    '.claude/docs-facts.json': JSON.stringify({ docsPaths: ['docs'], requirements: { path: 'docs/req' } }),
    'docs/req/r.md': [reqFact('RQ-1'), reqFact('RQ-2')].join('\n'),
    'docs/impl.md': 'implements: RQ-1\n\n' + fact('IM-1'),
  };
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const urlObj = new URL(req.url, 'http://stub.invalid');
    const pathname = urlObj.pathname;
    let body = {};
    if (bodyText) {
      try {
        body = JSON.parse(bodyText);
      } catch (e) {
        body = {};
      }
    }
    requestLog.push({ method: req.method, pathname });
    const send = (status, obj, headers) => {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers));
      res.end(JSON.stringify(obj));
    };

    if (req.method === 'POST' && pathname === '/api/graphql') {
      const q = String(body.query || '');
      const variables = body.variables || {};
      if (q.indexOf('workItems(iids') !== -1) {
        const nodes = (variables.iids || []).map(Number).map((iid) => items.get(iid)).filter(Boolean).map(shapeNode);
        send(200, { data: { project: { workItems: { nodes } } } });
        return;
      }
      send(200, { errors: [{ message: 'stub: unrecognized GraphQL query' }] });
      return;
    }

    const root = '/api/v4/projects/' + PROJECT_ID;
    if (req.method === 'GET' && pathname === root) {
      send(200, { id: PROJECT_ID, path_with_namespace: FULL_PATH, default_branch: DEFAULT_BRANCH });
      return;
    }
    if (req.method === 'GET' && pathname === root + '/repository/tree') {
      const dir = urlObj.searchParams.get('path');
      const listed = Object.keys(repoFiles).filter((f) => dir === null || f === dir || f.startsWith(dir + '/'));
      if (listed.length === 0) {
        send(404, { message: '404 Tree Not Found' });
        return;
      }
      send(200, listed.map((f) => ({ id: 'x', name: f.split('/').pop(), type: 'blob', path: f, mode: '100644' })), { 'X-Next-Page': '' });
      return;
    }
    const file = pathname.match(new RegExp('^' + root + '/repository/files/(.+)/raw$'));
    if (file && req.method === 'GET') {
      const name = decodeURIComponent(file[1]);
      if (urlObj.searchParams.get('ref') !== DEFAULT_BRANCH || !Object.prototype.hasOwnProperty.call(repoFiles, name)) {
        send(404, { message: '404 File Not Found' });
        return;
      }
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(repoFiles[name]);
      return;
    }
    if (req.method === 'GET' && pathname === root + '/issues') {
      if (failIssueList) {
        send(500, { message: 'stub: issue list failure' });
        return;
      }
      const wanted = (urlObj.searchParams.get('labels') || '').split(',').filter(Boolean);
      const state = urlObj.searchParams.get('state');
      const listed = Array.from(items.values())
        .filter((i) => wanted.every((l) => i.labels.has(l)))
        .filter((i) => !state || state === 'all' || i.state === state)
        .map((i) => ({ iid: i.iid, title: i.title, state: i.state, description: i.description, labels: Array.from(i.labels) }));
      send(200, listed, { 'X-Next-Page': '' });
      return;
    }
    if (req.method === 'GET' && new RegExp('^' + root + '/issues/\\d+/links$').test(pathname)) {
      send(200, [], { 'X-Next-Page': '' });
      return;
    }
    const notes = pathname.match(new RegExp('^' + root + '/issues/(\\d+)/notes$'));
    if (notes && req.method === 'GET') {
      send(200, notesByIssue.get(Number(notes[1])) || [], { 'X-Next-Page': '' });
      return;
    }
    const issue = pathname.match(new RegExp('^' + root + '/issues/(\\d+)$'));
    if (issue) {
      const item = items.get(Number(issue[1]));
      if (!item) {
        send(404, { message: '404 Issue Not Found' });
        return;
      }
      if (req.method === 'GET') {
        send(200, { iid: item.iid, title: item.title, state: item.state, description: item.description });
        return;
      }
      if (req.method === 'PUT') {
        if (typeof body.add_labels === 'string' && body.add_labels.trim() !== '') body.add_labels.split(',').forEach((l) => item.labels.add(l));
        if (typeof body.remove_labels === 'string' && body.remove_labels.trim() !== '') body.remove_labels.split(',').forEach((l) => item.labels.delete(l));
        if (body.state_event === 'close') item.state = 'closed';
        send(200, { iid: item.iid, title: item.title, state: item.state, description: item.description, labels: Array.from(item.labels) });
        return;
      }
    }
    send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
  });
});

const writes = () => requestLog.filter((r) => r.method === 'PUT' || r.method === 'POST' && r.pathname !== '/api/graphql').length;

// ---------------------------------------------------------------------------
// cases
// ---------------------------------------------------------------------------
let nextIid = 1000;
const fresh = () => {
  nextIid += 10;
  return nextIid;
};

// An Issue with the given field and one kind::requirements child (open Task ready to close, or a closed one).
function issueWithChild(requirements, childClosed) {
  const issueIid = fresh();
  seedIssue(issueIid, requirements);
  const childIid = issueIid + 1;
  seedRequirementsChild(childIid, issueIid, childClosed);
  if (!childClosed) injectFinalReport(childIid);
  return { issueIid, childIid };
}
function expectGuardRefusal(label, res, issueIid) {
  const text = textOf(res);
  assertTrue(label + '-refused', res.isError === true, text);
  assertTrue(label + '-case', /empty-field-requirements-children/.test(text), text);
  assertTrue(label + '-names-empty-field', /requirement field is empty/.test(text), text);
  assertTrue(label + '-names-children', /kind::requirements/.test(text) && /#\d+/.test(text), text);
  assertTrue(label + '-names-both-ways', /work_item_update/.test(text) && /requirementsRejectedNoteId/.test(text), text);
  assertEq(label + '-no-write', writes(), 0);
  if (issueIid !== undefined) assertTrue(label + '-issue-open', items.get(issueIid).state === 'opened', 'issue state ' + items.get(issueIid).state);
}

async function cases() {
  // ---- G1: direct close
  repoFiles = layerRepo();
  for (const childClosed of [false, true]) {
    const { issueIid } = issueWithChild([], childClosed);
    requestLog.length = 0;
    const res = await itemClose.handler({ iid: issueIid });
    expectGuardRefusal('G1-direct-' + (childClosed ? 'closed' : 'open') + '-child', res, issueIid);
  }

  // ---- G2: through the last child's parentOutcome "close", before any write
  {
    const { issueIid, childIid } = issueWithChild([], false);
    requestLog.length = 0;
    const res = await itemClose.handler({ iid: childIid, parentOutcome: 'close' });
    expectGuardRefusal('G2-parent-outcome', res, issueIid);
    assertTrue('G2-task-still-open', items.get(childIid).state === 'opened', 'task state ' + items.get(childIid).state);
    assertTrue('G2-names-next-alternative', /parentOutcome {\\"next\\"/.test(textOf(res)), textOf(res));
  }

  // ---- G3: a valid note id passes and is reported
  {
    const { issueIid } = issueWithChild([], true);
    notesByIssue.set(issueIid, [{ id: 71, system: false, body: 'Owner: "no, drop this feature".' }]);
    requestLog.length = 0;
    const res = await itemClose.handler({ iid: issueIid, requirementsRejectedNoteId: 71 });
    assertTrue('G3-direct-ok', res.isError === false, textOf(res));
    assertTrue('G3-direct-closed', items.get(issueIid).state === 'closed' && items.get(issueIid).labels.has('issue::resolved'), '');
    assertEq('G3-direct-reports-note-id', jsonOf(res).requirementsRejectedNoteId, 71);
  }
  {
    const { issueIid, childIid } = issueWithChild([], false);
    notesByIssue.set(issueIid, [{ id: 72, system: false, body: 'Owner: "reject".' }]);
    const res = await itemClose.handler({ iid: childIid, parentOutcome: 'close', requirementsRejectedNoteId: 72 });
    assertTrue('G3-parent-outcome-ok', res.isError === false, textOf(res));
    const out = jsonOf(res);
    assertTrue('G3-parent-outcome-parent-closed', out.parent && out.parent.closed === true && items.get(issueIid).state === 'closed', textOf(res));
    assertEq('G3-parent-outcome-reports-note-id', out.parent && out.parent.requirementsRejectedNoteId, 72);
    assertTrue('G3-parent-outcome-task-closed', items.get(childIid).state === 'closed', '');
  }

  // ---- G4: a note id that is not a comment on that Issue
  {
    const { issueIid } = issueWithChild([], true);
    const other = fresh();
    seedIssue(other, []);
    notesByIssue.set(other, [{ id: 81, system: false, body: 'A comment on another Issue.' }]);
    notesByIssue.set(issueIid, [
      { id: 82, system: true, body: 'changed the description' },
      { id: 83, system: false, body: 'A comment.' },
    ]);
    for (const [label, id] of [['another-issue', 81], ['system-note', 82], ['unknown-id', 9999]]) {
      requestLog.length = 0;
      const res = await itemClose.handler({ iid: issueIid, requirementsRejectedNoteId: id });
      assertTrue('G4-' + label + '-refused', res.isError === true && /rejected-note-not-on-issue/.test(textOf(res)) && new RegExp('names no comment on Issue #' + issueIid).test(textOf(res)), textOf(res));
      assertEq('G4-' + label + '-no-write', writes(), 0);
      assertTrue('G4-' + label + '-issue-open', items.get(issueIid).state === 'opened', '');
    }
    // The same through the parent outcome: the Task stays open as well.
    const viaTask = issueWithChild([], false);
    notesByIssue.set(viaTask.issueIid, [{ id: 84, system: false, body: 'A comment.' }]);
    requestLog.length = 0;
    const res = await itemClose.handler({ iid: viaTask.childIid, parentOutcome: 'close', requirementsRejectedNoteId: 81 });
    assertTrue('G4-parent-outcome-refused', res.isError === true && /names no comment/.test(textOf(res)), textOf(res));
    assertEq('G4-parent-outcome-no-write', writes(), 0);
    assertTrue('G4-parent-outcome-task-open', items.get(viaTask.childIid).state === 'opened', '');
  }

  // ---- G5: a non-empty field is not guarded; no kind::requirements child means nothing to guard
  {
    const { issueIid } = issueWithChild(['RQ-1'], true);
    const res = await itemClose.handler({ iid: issueIid });
    assertTrue('G5-non-empty-field-closes', res.isError === false && items.get(issueIid).state === 'closed', textOf(res));
    assertTrue('G5-non-empty-field-no-note-id-reported', jsonOf(res).requirementsRejectedNoteId === undefined, textOf(res));
    const plain = fresh();
    seedIssue(plain, []);
    seed(plain + 1, 'Task', ['kind::feature', REPO_LABEL], descriptionWith(undefined), plain, 'closed');
    const res2 = await itemClose.handler({ iid: plain });
    assertTrue('G5-no-requirements-child-closes-with-empty-field', res2.isError === false && items.get(plain).state === 'closed', textOf(res2));
    const bare = fresh();
    seedIssue(bare, []);
    const res3 = await itemClose.handler({ iid: bare });
    assertTrue('G5-no-child-closes-with-empty-field', res3.isError === false && items.get(bare).state === 'closed', textOf(res3));
  }

  // ---- G6: the note id lifts only this guard (MCP-WI-27)
  {
    const absent = issueWithChild(undefined, true);
    notesByIssue.set(absent.issueIid, [{ id: 91, system: false, body: 'Owner rejected.' }]);
    requestLog.length = 0;
    const res = await itemClose.handler({ iid: absent.issueIid, requirementsRejectedNoteId: 91 });
    assertTrue('G6-absent-field-still-refused', res.isError === true && /"case":"absent"/.test(textOf(res)), textOf(res));
    assertEq('G6-absent-field-no-write', writes(), 0);
    const unimplemented = issueWithChild(['RQ-2'], true);
    notesByIssue.set(unimplemented.issueIid, [{ id: 92, system: false, body: 'Owner rejected.' }]);
    requestLog.length = 0;
    const res2 = await itemClose.handler({ iid: unimplemented.issueIid, requirementsRejectedNoteId: 92 });
    assertTrue('G6-unimplemented-requirement-still-refused', res2.isError === true && /"case":"not-implemented"/.test(textOf(res2)), textOf(res2));
    assertEq('G6-unimplemented-requirement-no-write', writes(), 0);
  }

  // ---- G8: fail closed, and the note id has a meaning only for an Issue close
  {
    const { issueIid } = issueWithChild([], true);
    failIssueList = true;
    requestLog.length = 0;
    const res = await itemClose.handler({ iid: issueIid });
    failIssueList = false;
    assertTrue('G8-children-read-failure-refused', res.isError === true && /could not be read/.test(textOf(res)) && /requirements-children-unreadable/.test(textOf(res)), textOf(res));
    assertEq('G8-children-read-failure-no-write', writes(), 0);
    const t = { childIid: fresh() };
    seed(t.childIid, 'Task', ['kind::feature', 'status::review', REPO_LABEL], descriptionWith(undefined));
    injectFinalReport(t.childIid);
    requestLog.length = 0;
    const res2 = await itemClose.handler({ iid: t.childIid, requirementsRejectedNoteId: 5 });
    assertTrue('G8-note-id-without-parent-close-refused', res2.isError === true && /Issue close only/.test(textOf(res2)), textOf(res2));
    assertEq('G8-note-id-without-parent-close-no-write', writes(), 0);
    for (const bad of [0, -3, 1.5, '7']) {
      const res3 = await itemClose.handler({ iid: issueIid, requirementsRejectedNoteId: bad });
      assertTrue('G8-malformed-note-id-' + JSON.stringify(bad) + '-refused', res3.isError === true && /positive integer/.test(textOf(res3)), textOf(res3));
    }
  }

  // ---- G7: no guard without the requirements layer
  for (const [label, files] of [
    ['no-config', {}],
    ['config-without-requirements', { '.claude/docs-facts.json': JSON.stringify({ docsPaths: ['docs'] }) }],
  ]) {
    repoFiles = files;
    const { issueIid } = issueWithChild([], true);
    const res = await itemClose.handler({ iid: issueIid });
    assertTrue('G7-' + label + '-closes', res.isError === false && items.get(issueIid).state === 'closed', textOf(res));
    const open = issueWithChild([], false);
    const res2 = await itemClose.handler({ iid: open.childIid, parentOutcome: 'close' });
    assertTrue('G7-' + label + '-parent-outcome-closes', res2.isError === false && items.get(open.issueIid).state === 'closed', textOf(res2));
  }
}

async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_REPO_LABEL = REPO_LABEL;
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');
  process.env.MCP_GITLAB_AGENT_CONFIG = path.join(workDir, 'agent-config-absent.md');

  const configPath = path.join(workDir, 'close-guard-project-config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: FULL_PATH,
      projectId: PROJECT_ID,
      defaultBranch: DEFAULT_BRANCH,
      labels: { repo: REPO_LABEL },
      roles: {},
      naming: {},
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = configPath;
  require(path.join(toolsDir, '..', 'context.cjs')).loadAndCacheProjectConfig();

  await cases();
  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-requirements-close-guard.test.sh cases passed (with the layer an Issue with a kind::requirements ' +
      'child and an empty field is refused with no write, directly and through parentOutcome "close"; a note id on that ' +
      'Issue passes and is reported, one not on it is refused; a non-empty field, no such child and no layer are not guarded; ' +
      'the id lifts no other check; an unreadable child list fails closed)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
  server.close();
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
