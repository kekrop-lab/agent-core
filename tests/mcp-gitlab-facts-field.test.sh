#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #817 (child of Issue #814): the Facts field of a
# Task description and the status::ready admission check built on it. Covers:
#   tooling/mcp-gitlab/tools/lib/facts-field.cjs  (the format)
#   tooling/mcp-gitlab/tools/lib/facts-layer.cjs  (layer detection, corpus checks, admission)
#   tooling/mcp-gitlab/policy.cjs                 (render/parse keep the block)
#   tooling/mcp-gitlab/work-items.cjs             (work_item_get shape)
#   tooling/mcp-gitlab/tools/work-item-create.cjs, work-item-update.cjs,
#   tooling/mcp-gitlab/tools/status-transition.cjs (the wired-in checks)
#
# Deliberately at the repository ROOT, outside every vendored layer — nothing
# here is added to .claude/instructions.yml. Picked up automatically by the
# shared tests-core CI job via its tests/mcp-gitlab-*.test.sh glob.
#
# Self-contained: NO real network call and NO real GitLab token — a small stub
# HTTP server on loopback answers in the real GitLab CE shapes (GraphQL work
# items, REST issues, and raw repository files with a 404 for an absent file).
# The stub serves the docs-layer config and lock ONLY at the project config's
# default branch ("trunk"); any other ref is a 404, so a read at the wrong ref
# shows up as "layer off" and fails the case that expects it on.
#
# Scenarios:
#   A. format: serialize/parse round trip keeps order; absent is null (never
#      []); explicit [] is []; an entry that is not a non-empty string, a
#      non-array body and non-JSON are refusals; render/parse of a description
#      keeps the block, and a description rendered without it is unchanged.
#   B. work_item_get: absent -> null, explicit empty -> [], a list in order; an
#      Issue carries no "facts" key at all.
#   C. admission (layer active): kind::bug and kind::change Task with no field,
#      an empty field, a nonexistent ID -> refused into status::ready (rule
#      facts-field, the case and the ID named, no label PUT); an existing req
#      or info ID -> passes; kind::feature / kind::chore with no field pass.
#   D. admission without .claude/docs-facts.json: the same bug Task with no
#      field passes. A config read failing with a 500 and a lock read failing
#      with a 500 fail closed; an absent lock is an empty corpus.
#   E. work_item_update: a nonexistent ID after status::ready is refused naming
#      the ID and writes nothing; valid IDs replace the field in order; [] is
#      an explicit none; a description update keeps the field when facts is
#      omitted; facts alone keeps the rest of the description; an update that
#      leaves the field untouched makes no corpus read; an Issue given facts is
#      refused; layer off accepts any ID; an unreadable config fails closed.
#   F. work_item_create: a Task with a nonexistent ID is refused and nothing is
#      created; with valid IDs it is created carrying the field; an Issue given
#      facts is refused; layer off accepts any ID.
#
# Usage: sh tests/mcp-gitlab-facts-field.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCP-POL-10 (the kekrop-facts/1 block and its three states)
#   MCP-WI-17 (facts on work_item_create / work_item_update / work_item_get, Tasks only)
#   MCP-WI-18 (layer detection at the default branch, ID validation on every write, fail closed)
#   MCP-STAT-10 (status_transition into status::ready refuses bug / change without a valid field)
#   MCP-POL-8 (a description keeps the Facts block, or its absence, through render and parse)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-facts-field-test.$$)"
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-facts-field-1234567890\n', 'utf8');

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

const statusTransition = require(path.join(toolsDir, 'status-transition.cjs'));
const workItemGet = require(path.join(toolsDir, 'work-item-get.cjs'));
const workItemUpdate = require(path.join(toolsDir, 'work-item-update.cjs'));
const workItemCreate = require(path.join(toolsDir, 'work-item-create.cjs'));
const factsField = require(path.join(toolsDir, 'lib', 'facts-field.cjs'));
const policy = require(path.join(toolsDir, '..', 'policy.cjs'));

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  return JSON.parse(textOf(res));
}

// A body quoting an example Facts block, e.g. a Task describing this very field.
const QUOTE_BODY = 'Example of the field:\n\n```kekrop-facts/1\n["A-1"]\n```\n\n## Done when\n\n- done';

// ---------------------------------------------------------------------------
// A. the format (pure)
// ---------------------------------------------------------------------------
function formatCases() {
  const ids = ['ZED-9', 'ALPHA-1', 'MID-5'];
  const ser = factsField.serializeFacts(ids);
  assertTrue('A-serialize-ok', ser.ok === true, JSON.stringify(ser));
  assertEq('A-serialize-text', ser.text, '```kekrop-facts/1\n["ZED-9","ALPHA-1","MID-5"]\n```');
  const back = factsField.parseFacts('Body.\n\n' + ser.text + '\n');
  assertEq('A-roundtrip-order-kept', back.value, ids);

  const absent = factsField.parseFacts('Body only, no block.\n');
  assertTrue('A-absent-ok', absent.ok === true, JSON.stringify(absent));
  assertTrue('A-absent-is-null-not-empty', absent.value === null, JSON.stringify(absent));

  const empty = factsField.parseFacts('```kekrop-facts/1\n[]\n```');
  assertEq('A-explicit-empty-is-empty-list', empty.value, []);

  for (const [label, body] of [
    ['number-entry', '[1]'],
    ['empty-string-entry', '[""]'],
    ['blank-string-entry', '["  "]'],
    ['null-entry', '[null]'],
    ['object-body', '{"a":1}'],
    ['not-json', 'REQ-A-1'],
  ]) {
    const r = factsField.parseFacts('```kekrop-facts/1\n' + body + '\n```');
    assertTrue('A-refused-' + label, r.ok === false && r.rule === 'facts-field', JSON.stringify(r));
  }
  assertTrue('A-serialize-refuses-non-array', factsField.serializeFacts('REQ-A-1').ok === false, '');
  assertTrue('A-serialize-refuses-non-string-entry', factsField.serializeFacts([1]).ok === false, '');

  // render/parse of a whole description keeps the block, or its absence.
  const base = { summary: 'body', summaryLanguage: 'en', english: 'body', dependsOn: [] };
  const without = policy.renderDescription(base);
  const withEmpty = policy.renderDescription(Object.assign({ facts: [] }, base));
  const withList = policy.renderDescription(Object.assign({ facts: ids }, base));
  assertTrue('A-render-without-has-no-block', without.ok && !/kekrop-facts/.test(without.text), without.text);
  assertTrue('A-render-without-unchanged', without.text === 'body\n\n```kekrop-depends-on/1\n[]\n```', without.text);
  assertTrue('A-render-block-follows-depends-on', withList.text.indexOf('kekrop-depends-on/1') < withList.text.indexOf('kekrop-facts/1'), withList.text);
  assertEq('A-parse-without-facts-null', policy.parseDescription(without.text).facts, null);
  assertEq('A-parse-empty-facts', policy.parseDescription(withEmpty.text).facts, []);
  const parsed = policy.parseDescription(withList.text);
  assertEq('A-parse-list-facts', parsed.facts, ids);
  assertEq('A-parse-body-unaffected', parsed.english, 'body');
  assertEq('A-parse-depends-on-unaffected', parsed.dependsOn, []);
  assertTrue('A-render-refuses-bad-facts', policy.renderDescription(Object.assign({ facts: [1] }, base)).ok === false, '');
  // A body that only QUOTES an example block is not the field (the block must be the one after depends-on).
  const quoted = policy.renderDescription(Object.assign({}, base, { english: QUOTE_BODY, summary: QUOTE_BODY }));
  assertEq('A-quoted-example-parses-absent', policy.parseDescriptionLegacyTolerant(quoted.text).facts, null);
  assertEq('A-quoted-example-strict-parse-absent', policy.parseDescription(quoted.text).facts, null);
  assertEq('A-quoted-example-stays-in-legacy-body', policy.parseDescriptionLegacyTolerant(quoted.text).english, QUOTE_BODY);
  assertTrue('A-quoted-example-strip-keeps-it', factsField.stripFacts(quoted.text) === quoted.text, factsField.stripFacts(quoted.text));
  const quotedWith = factsField.withFacts(quoted.text, ['REAL-1']);
  assertTrue('A-quoted-example-with-facts-keeps-quote', quotedWith.text.indexOf(QUOTE_BODY) !== -1, quotedWith.text);
  assertEq('A-quoted-example-with-facts-reads-real', factsField.parseFacts(quotedWith.text).value, ['REAL-1']);
  // Quote AND a real block: the real one wins, the quote survives a replacement.
  const both = policy.renderDescription(Object.assign({}, base, { english: QUOTE_BODY, summary: QUOTE_BODY, facts: ['REAL-2'] }));
  assertEq('A-quote-and-real-reads-real', factsField.parseFacts(both.text).value, ['REAL-2']);
  assertTrue('A-quote-and-real-strip-keeps-quote', factsField.stripFacts(both.text).indexOf(QUOTE_BODY) !== -1, '');
  // Legacy (no depends-on block): only the final fence counts.
  assertEq('A-legacy-final-fence-counts', factsField.parseFacts('Old.\n\ndepends-on: none\n\n```kekrop-facts/1\n["L-1"]\n```\n').value, ['L-1']);
  assertEq('A-legacy-mid-text-fence-ignored', factsField.parseFacts('Old.\n\n```kekrop-facts/1\n["L-1"]\n```\n\nMore text.\n').value, null);

  const legacy = policy.parseDescriptionLegacyTolerant(withList.text);
  assertEq('A-tolerant-parse-facts', legacy.facts, ids);
  assertEq('A-tolerant-parse-body-unaffected', legacy.english, 'body');
}

// ---------------------------------------------------------------------------
// the stub
// ---------------------------------------------------------------------------
const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };
const TYPE_NAME_BY_GID = { [TYPE_GIDS.Issue]: 'Issue', [TYPE_GIDS.Task]: 'Task' };
const items = new Map();
let nextIid = 900;

function descriptionWith(facts, english) {
  const r = policy.renderDescription({
    summary: english || 'Body.\n\n## Done when\n\n- it works',
    summaryLanguage: 'en',
    english: english || 'Body.\n\n## Done when\n\n- it works',
    dependsOn: [],
    facts,
  });
  if (!r.ok) throw new Error('fixture: renderDescription failed: ' + JSON.stringify(r));
  return r.text;
}

function seed(iid, type, labels, description) {
  items.set(iid, {
    iid,
    gid: 'gid://gitlab/WorkItem/' + iid,
    type,
    title: 'item ' + iid,
    state: 'opened',
    description,
    labels: new Set(labels),
  });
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
    ],
  };
}

// Layer state served by the stub, switched per scenario:
//   'on'        config + lock at the default branch
//   'off'       no config (404)
//   'config-500' the config read fails with a 500
//   'lock-500'  config present, the lock read fails with a 500
//   'no-lock'   config present, lock absent (404) — an empty corpus
let layerMode = 'on';
const LOCK = {
  version: 1,
  facts: {
    'REQ-A-1': { fingerprint: '0123456789abcdef', depends: {}, kind: 'req' },
    'INF-B-2': { fingerprint: 'fedcba9876543210', depends: {}, kind: 'info' },
  },
  tests: {},
};
const requestLog = [];
function rawFileReads() {
  return requestLog.filter((r) => r.method === 'GET' && /\/repository\/files\//.test(r.pathname));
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
    requestLog.push({ method: req.method, pathname, ref: urlObj.searchParams.get('ref'), body });

    function send(status, obj, headers) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers));
      res.end(JSON.stringify(obj));
    }
    function sendRaw(text) {
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end(text);
    }

    if (req.method === 'POST' && pathname === '/api/graphql') {
      const q = String(body.query || '');
      const variables = body.variables || {};
      if (q.indexOf('workItemTypes') !== -1) {
        send(200, { data: { project: { workItemTypes: { nodes: [{ id: TYPE_GIDS.Issue, name: 'Issue' }, { id: TYPE_GIDS.Task, name: 'Task' }] } } } });
        return;
      }
      if (q.indexOf('workItemCreate(') !== -1) {
        const input = variables.input || {};
        const iid = nextIid++;
        seed(iid, TYPE_NAME_BY_GID[input.workItemTypeId], [], '');
        items.get(iid).title = input.title;
        send(200, { data: { workItemCreate: { workItem: { id: items.get(iid).gid, iid: String(iid), title: input.title }, errors: [] } } });
        return;
      }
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

    const file = pathname.match(new RegExp('^' + root + '/repository/files/(.+)/raw$'));
    if (file && req.method === 'GET') {
      const name = decodeURIComponent(file[1]);
      const ref = urlObj.searchParams.get('ref');
      if (ref !== DEFAULT_BRANCH) {
        send(404, { message: '404 File Not Found' });
        return;
      }
      if (name === '.claude/docs-facts.json') {
        if (layerMode === 'off') send(404, { message: '404 File Not Found' });
        else if (layerMode === 'config-500') send(500, { message: 'stub: config read failure' });
        else sendRaw('{}');
        return;
      }
      if (name === 'docs/facts.lock') {
        if (layerMode === 'no-lock') send(404, { message: '404 File Not Found' });
        else if (layerMode === 'lock-500') send(500, { message: 'stub: lock read failure' });
        else sendRaw(JSON.stringify(LOCK));
        return;
      }
      send(404, { message: '404 File Not Found' });
      return;
    }

    // The dependsOn link sync of a description update lists the item's links; none exist here.
    if (req.method === 'GET' && new RegExp('^' + root + '/issues/\\d+/links$').test(pathname)) {
      send(200, [], { 'X-Next-Page': '' });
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
        if (typeof body.description === 'string') item.description = body.description;
        if (typeof body.add_labels === 'string' && body.add_labels.trim() !== '') body.add_labels.split(',').forEach((l) => item.labels.add(l));
        if (typeof body.remove_labels === 'string' && body.remove_labels.trim() !== '') body.remove_labels.split(',').forEach((l) => item.labels.delete(l));
        send(200, { iid: item.iid, title: item.title, state: item.state, description: item.description, labels: Array.from(item.labels) });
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

function putsOn(iid) {
  return requestLog.filter((r) => r.method === 'PUT' && new RegExp('/issues/' + iid + '$').test(r.pathname)).length;
}

// ---------------------------------------------------------------------------
// B. work_item_get
// ---------------------------------------------------------------------------
async function getCases() {
  layerMode = 'on';
  seed(100, 'Task', ['kind::bug', 'status::backlog', REPO_LABEL], descriptionWith(undefined));
  seed(101, 'Task', ['kind::bug', 'status::backlog', REPO_LABEL], descriptionWith([]));
  seed(102, 'Task', ['kind::bug', 'status::backlog', REPO_LABEL], descriptionWith(['INF-B-2', 'REQ-A-1']));
  seed(103, 'Issue', ['kind::bug', 'issue::backlog', REPO_LABEL], descriptionWith(undefined));
  seed(104, 'Task', ['kind::bug', 'status::backlog', REPO_LABEL], 'Old body.\n\ndepends-on: none\n');
  seed(105, 'Task', ['kind::bug', 'status::backlog', REPO_LABEL], descriptionWith(undefined) + '\n\n```kekrop-facts/1\n[7]\n```');

  const absent = jsonOf(await workItemGet.handler({ iid: 100 }));
  assertTrue('B-absent-is-null', absent.facts === null && Object.prototype.hasOwnProperty.call(absent, 'facts'), JSON.stringify(absent.facts));
  const empty = jsonOf(await workItemGet.handler({ iid: 101 }));
  assertEq('B-explicit-empty-is-empty-list', empty.facts, []);
  const list = jsonOf(await workItemGet.handler({ iid: 102 }));
  assertEq('B-list-in-order', list.facts, ['INF-B-2', 'REQ-A-1']);
  assertEq('B-list-leaves-body-alone', list.description.english, 'Body.\n\n## Done when\n\n- it works');
  const issueGet = jsonOf(await workItemGet.handler({ iid: 103 }));
  assertTrue('B-issue-has-no-facts-key', !Object.prototype.hasOwnProperty.call(issueGet, 'facts'), JSON.stringify(issueGet));
  const legacy = jsonOf(await workItemGet.handler({ iid: 104 }));
  assertTrue('B-legacy-task-absent-is-null', legacy.facts === null, JSON.stringify(legacy.facts));
  const broken = jsonOf(await workItemGet.handler({ iid: 105 }));
  assertTrue('B-unreadable-block-is-null-with-error', broken.facts === null && /not valid|failed validation/.test(broken.factsError || ''), JSON.stringify(broken));
}

// ---------------------------------------------------------------------------
// C. / D. admission
// ---------------------------------------------------------------------------
async function moveToReady(iid) {
  requestLog.length = 0;
  const res = await statusTransition.handler({ iid, to: 'status::ready' });
  return { res, text: textOf(res), puts: putsOn(iid) };
}
function seedPlanning(iid, kind, facts) {
  seed(iid, 'Task', ['kind::' + kind, 'status::planning', REPO_LABEL], descriptionWith(facts));
}
function expectRefused(label, iid, a, caseName, needle) {
  assertTrue(label + '-refused', a.res.isError === true, a.text);
  assertTrue(label + '-names-rule', /facts-field/.test(a.text), a.text);
  assertTrue(label + '-names-case', new RegExp('"case":"' + caseName + '"').test(a.text), a.text);
  if (needle) assertTrue(label + '-names-id', a.text.indexOf(needle) !== -1, a.text);
  assertEq(label + '-no-label-put', a.puts, 0);
  assertTrue(label + '-still-planning', items.get(iid).labels.has('status::planning') && !items.get(iid).labels.has('status::ready'), '');
}
function expectPasses(label, iid, a) {
  assertTrue(label + '-ok', a.res.isError === false, a.text);
  assertEq(label + '-one-label-put', a.puts, 1);
  assertTrue(label + '-now-ready', items.get(iid).labels.has('status::ready'), '');
}

async function admissionCases() {
  layerMode = 'on';
  let iid = 200;
  for (const kind of ['bug', 'change']) {
    const k = kind;
    seedPlanning(iid, k, undefined);
    expectRefused('C-' + k + '-absent', iid, await moveToReady(iid), 'absent');
    iid += 1;
    seedPlanning(iid, k, []);
    expectRefused('C-' + k + '-empty', iid, await moveToReady(iid), 'empty');
    iid += 1;
    seedPlanning(iid, k, ['REQ-A-1', 'NOPE-9']);
    expectRefused('C-' + k + '-nonexistent', iid, await moveToReady(iid), 'nonexistent', 'NOPE-9');
    iid += 1;
    seedPlanning(iid, k, ['REQ-A-1']);
    expectPasses('C-' + k + '-req', iid, await moveToReady(iid));
    iid += 1;
    seedPlanning(iid, k, ['INF-B-2']);
    expectPasses('C-' + k + '-info', iid, await moveToReady(iid));
    iid += 1;
  }
  // The corpus was read at the default branch.
  seedPlanning(iid, 'bug', ['REQ-A-1']);
  const read = await moveToReady(iid);
  expectPasses('C-ref-read', iid, read);
  assertTrue('C-corpus-read-at-default-branch', rawFileReads().length >= 2 && rawFileReads().every((r) => r.ref === DEFAULT_BRANCH), JSON.stringify(rawFileReads()));
  iid += 1;

  // kind::feature / kind::chore are not required to carry the field.
  seedPlanning(iid, 'feature', undefined);
  expectPasses('C-feature-absent', iid, await moveToReady(iid));
  iid += 1;
  seedPlanning(iid, 'chore', undefined);
  expectPasses('C-chore-absent', iid, await moveToReady(iid));
  iid += 1;

  // An unreadable stored block counts as no valid field.
  seed(iid, 'Task', ['kind::bug', 'status::planning', REPO_LABEL], descriptionWith(undefined) + '\n\n```kekrop-facts/1\n[7]\n```');
  expectRefused('C-unreadable', iid, await moveToReady(iid), 'unreadable');
  iid += 1;

  // A body that only quotes a facts block does not pass the admission (no field was ever written).
  seed(iid, 'Task', ['kind::bug', 'status::planning', REPO_LABEL], descriptionWith(undefined, QUOTE_BODY));
  expectRefused('C-quoted-example', iid, await moveToReady(iid), 'absent');
  const quotedGet = jsonOf(await workItemGet.handler({ iid }));
  assertTrue('C-quoted-example-get-absent', quotedGet.facts === null, JSON.stringify(quotedGet.facts));
  // A facts-only update keeps the quoted example in the body and writes the real field.
  const upd = await workItemUpdate.handler({ iid, facts: ['REQ-A-1'] });
  assertTrue('C-quoted-example-update-ok', upd.isError === false, textOf(upd));
  assertTrue('C-quoted-example-update-keeps-quote', items.get(iid).description.indexOf('```kekrop-facts/1\n["A-1"]\n```') !== -1, items.get(iid).description);
  assertEq('C-quoted-example-update-real-field', jsonOf(upd).facts, ['REQ-A-1']);
  iid += 1;

  // D. layer absent: the same bug Task with no field passes, and no corpus is read.
  layerMode = 'off';
  seedPlanning(iid, 'bug', undefined);
  const off = await moveToReady(iid);
  expectPasses('D-layer-off-bug-absent', iid, off);
  assertEq('D-layer-off-reads-config-only', rawFileReads().map((r) => r.pathname.split('/files/')[1]), ['.claude%2Fdocs-facts.json/raw']);
  iid += 1;

  // Fail closed on a read error other than 404.
  layerMode = 'config-500';
  seedPlanning(iid, 'bug', ['REQ-A-1']);
  {
    const a = await moveToReady(iid);
    assertTrue('D-config-500-refused', a.res.isError === true && /facts-field/.test(a.text) && /could not be read/.test(a.text), a.text);
    assertEq('D-config-500-no-put', a.puts, 0);
  }
  iid += 1;
  layerMode = 'lock-500';
  seedPlanning(iid, 'bug', ['REQ-A-1']);
  {
    const a = await moveToReady(iid);
    assertTrue('D-lock-500-refused', a.res.isError === true && /facts-field/.test(a.text) && /could not be read/.test(a.text), a.text);
    assertEq('D-lock-500-no-put', a.puts, 0);
  }
  iid += 1;
  // A kind that is not gated never reads the layer at all, so it passes even while the layer is unreadable.
  seedPlanning(iid, 'feature', undefined);
  expectPasses('D-feature-ignores-unreadable-layer', iid, await moveToReady(iid));
  iid += 1;
  // An absent lock is an empty corpus: every ID is missing.
  layerMode = 'no-lock';
  seedPlanning(iid, 'bug', ['REQ-A-1']);
  expectRefused('D-no-lock-empty-corpus', iid, await moveToReady(iid), 'nonexistent', 'REQ-A-1');
}

// ---------------------------------------------------------------------------
// E. work_item_update
// ---------------------------------------------------------------------------
async function updateCases() {
  layerMode = 'on';
  const english = 'Fix the thing.\n\n## Done when\n\n- fixed';
  seed(300, 'Task', ['kind::bug', 'status::ready', REPO_LABEL], descriptionWith(['REQ-A-1'], english));
  const before = items.get(300).description;

  requestLog.length = 0;
  const bad = await workItemUpdate.handler({ iid: 300, facts: ['REQ-A-1', 'NOPE-1'] });
  assertTrue('E-nonexistent-after-ready-refused', bad.isError === true, textOf(bad));
  assertTrue('E-nonexistent-names-id', /NOPE-1/.test(textOf(bad)) && /facts-field/.test(textOf(bad)), textOf(bad));
  assertTrue('E-nonexistent-does-not-name-valid-id', !/"REQ-A-1" do not exist/.test(textOf(bad)), textOf(bad));
  assertEq('E-nonexistent-no-write', putsOn(300), 0);
  assertEq('E-nonexistent-description-untouched', items.get(300).description, before);

  const good = await workItemUpdate.handler({ iid: 300, facts: ['INF-B-2', 'REQ-A-1'] });
  assertTrue('E-valid-ids-ok', good.isError === false, textOf(good));
  assertEq('E-valid-ids-replace-in-order', jsonOf(good).facts, ['INF-B-2', 'REQ-A-1']);
  assertEq('E-valid-ids-body-kept', jsonOf(good).description.english, english);
  assertEq('E-valid-ids-depends-on-kept', jsonOf(good).dependsOn.entries, []);
  assertEq('E-valid-ids-single-block', (items.get(300).description.match(/kekrop-facts\/1/g) || []).length, 1);

  const emptied = await workItemUpdate.handler({ iid: 300, facts: [] });
  assertTrue('E-empty-ok', emptied.isError === false, textOf(emptied));
  assertEq('E-empty-is-explicit-empty', jsonOf(emptied).facts, []);

  // A description update with facts omitted keeps the stored field.
  await workItemUpdate.handler({ iid: 300, facts: ['REQ-A-1'] });
  const redescribed = await workItemUpdate.handler({
    iid: 300,
    summary: 'New body.\n\n## Done when\n\n- done',
    summaryLanguage: 'en',
    english: 'New body.\n\n## Done when\n\n- done',
    dependsOn: [],
  });
  assertTrue('E-description-update-ok', redescribed.isError === false, textOf(redescribed));
  assertEq('E-description-update-keeps-facts', jsonOf(redescribed).facts, ['REQ-A-1']);
  assertEq('E-description-update-new-body', jsonOf(redescribed).description.english, 'New body.\n\n## Done when\n\n- done');

  // A description update that also gives facts replaces the field.
  const both = await workItemUpdate.handler({
    iid: 300,
    summary: 'Body.\n\n## Done when\n\n- done',
    summaryLanguage: 'en',
    english: 'Body.\n\n## Done when\n\n- done',
    dependsOn: [],
    facts: ['INF-B-2'],
  });
  assertEq('E-description-and-facts-replace', jsonOf(both).facts, ['INF-B-2']);

  // An update that leaves the field untouched is not validated and makes no corpus read, even if the layer is unreadable.
  layerMode = 'config-500';
  requestLog.length = 0;
  const titleOnly = await workItemUpdate.handler({ iid: 300, title: 'renamed' });
  assertTrue('E-untouched-field-ok', titleOnly.isError === false, textOf(titleOnly));
  assertEq('E-untouched-field-no-corpus-read', rawFileReads().length, 0);
  assertEq('E-untouched-field-keeps-facts', jsonOf(titleOnly).facts, ['INF-B-2']);

  // Fail closed when the layer state cannot be read.
  const closed = await workItemUpdate.handler({ iid: 300, facts: ['REQ-A-1'] });
  assertTrue('E-config-500-refused', closed.isError === true && /facts-field/.test(textOf(closed)) && /could not be read/.test(textOf(closed)), textOf(closed));

  // Layer off: any ID is accepted and no corpus is looked up.
  layerMode = 'off';
  requestLog.length = 0;
  const loose = await workItemUpdate.handler({ iid: 300, facts: ['ANYTHING-1'] });
  assertTrue('E-layer-off-accepts-any-id', loose.isError === false, textOf(loose));
  assertEq('E-layer-off-field-written', jsonOf(loose).facts, ['ANYTHING-1']);
  assertTrue('E-layer-off-no-lock-read', rawFileReads().every((r) => /docs-facts\.json/.test(r.pathname)), JSON.stringify(rawFileReads()));

  // An Issue never carries the field.
  layerMode = 'on';
  seed(301, 'Issue', ['kind::bug', 'issue::backlog', REPO_LABEL], descriptionWith(undefined));
  requestLog.length = 0;
  const issue = await workItemUpdate.handler({ iid: 301, facts: ['REQ-A-1'] });
  assertTrue('E-issue-refused', issue.isError === true && /Issue/.test(textOf(issue)) && /facts-field/.test(textOf(issue)), textOf(issue));
  assertEq('E-issue-no-write', putsOn(301), 0);

  // A malformed argument is refused before anything is read.
  const malformed = await workItemUpdate.handler({ iid: 300, facts: ['REQ-A-1', ''] });
  assertTrue('E-malformed-refused', malformed.isError === true && /facts-field|non-empty/.test(textOf(malformed)), textOf(malformed));

  // A facts-only update on a Task whose description has no block adds one without touching the rest.
  layerMode = 'on';
  seed(302, 'Task', ['kind::bug', 'status::backlog', REPO_LABEL], descriptionWith(undefined, english));
  const added = await workItemUpdate.handler({ iid: 302, facts: ['REQ-A-1'] });
  assertEq('E-block-added', jsonOf(added).facts, ['REQ-A-1']);
  assertEq('E-block-added-body-kept', jsonOf(added).description.english, english);
}

// ---------------------------------------------------------------------------
// F. work_item_create
// ---------------------------------------------------------------------------
function createArgs(extra) {
  const english = 'Create body.\n\n## Done when\n\n- created';
  return Object.assign(
    { type: 'Task', title: 'created task', kind: 'bug', status: 'status::backlog', dependsOn: [], summary: english, summaryLanguage: 'en', english, noMilestone: true },
    extra || {},
  );
}

async function createCases() {
  layerMode = 'on';
  const sizeBefore = items.size;
  const bad = await workItemCreate.handler(createArgs({ facts: ['REQ-A-1', 'NOPE-2'] }));
  assertTrue('F-nonexistent-refused', bad.isError === true && /NOPE-2/.test(textOf(bad)) && /facts-field/.test(textOf(bad)), textOf(bad));
  assertEq('F-nonexistent-creates-nothing', items.size, sizeBefore);

  const good = await workItemCreate.handler(createArgs({ facts: ['INF-B-2', 'REQ-A-1'] }));
  assertTrue('F-valid-created', good.isError === false, textOf(good));
  assertEq('F-valid-carries-field', jsonOf(good).facts, ['INF-B-2', 'REQ-A-1']);

  const noField = await workItemCreate.handler(createArgs({}));
  assertTrue('F-no-field-created', noField.isError === false, textOf(noField));
  assertTrue('F-no-field-is-absent', jsonOf(noField).facts === null, JSON.stringify(jsonOf(noField).facts));

  const emptyField = await workItemCreate.handler(createArgs({ facts: [] }));
  assertEq('F-empty-field-is-explicit-empty', jsonOf(emptyField).facts, []);

  const sizeIssue = items.size;
  const issue = await workItemCreate.handler(createArgs({ type: 'Issue', status: 'issue::backlog', facts: ['REQ-A-1'] }));
  assertTrue('F-issue-refused', issue.isError === true && /Issue/.test(textOf(issue)) && /facts-field/.test(textOf(issue)), textOf(issue));
  assertEq('F-issue-creates-nothing', items.size, sizeIssue);

  layerMode = 'off';
  const loose = await workItemCreate.handler(createArgs({ facts: ['ANYTHING-1'] }));
  assertTrue('F-layer-off-accepts-any-id', loose.isError === false, textOf(loose));
  assertEq('F-layer-off-field-written', jsonOf(loose).facts, ['ANYTHING-1']);

  layerMode = 'config-500';
  const sizeClosed = items.size;
  const closed = await workItemCreate.handler(createArgs({ facts: ['REQ-A-1'] }));
  assertTrue('F-config-500-refused', closed.isError === true && /could not be read/.test(textOf(closed)), textOf(closed));
  assertEq('F-config-500-creates-nothing', items.size, sizeClosed);
}

async function main() {
  formatCases();

  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_REPO_LABEL = REPO_LABEL;
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');
  // Independent of this machine's real .claude/agent_config.md: an absent file means English.
  process.env.MCP_GITLAB_AGENT_CONFIG = path.join(workDir, 'agent-config-absent.md');

  const configPath = path.join(workDir, 'facts-field-project-config.json');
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

  await getCases();
  await admissionCases();
  await updateCases();
  await createCases();

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-facts-field.test.sh cases passed (the kekrop-facts/1 block round-trips in order with absent ' +
      'null and explicit empty told apart and bad entries refused; work_item_get returns the field for a Task and ' +
      'none for an Issue; with the docs layer active status_transition into status::ready refuses a kind::bug / ' +
      'kind::change Task whose field is absent, empty or names a nonexistent ID and passes an existing req or info ID, ' +
      'feature/chore are not gated, the layer-off bug Task passes and a config or lock 500 fails closed; ' +
      'work_item_update refuses a nonexistent ID after status::ready, replaces/keeps the field correctly and makes no ' +
      'corpus read when the field is untouched; work_item_create refuses a nonexistent ID and creates nothing; an ' +
      'Issue given facts is refused by both)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
  server.close();
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
