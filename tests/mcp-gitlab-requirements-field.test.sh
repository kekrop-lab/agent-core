#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #974 (child of Issue #973): the requirement field
# of an Issue description and the requirement check of `item_close` built on it.
# Covers:
#   tooling/mcp-gitlab/tools/lib/requirements-field.cjs  (the format)
#   tooling/mcp-gitlab/tools/lib/requirements-layer.cjs  (layer detection, known requirements, the four close refusals)
#   tooling/mcp-gitlab/policy.cjs                        (render/parse keep the block)
#   tooling/mcp-gitlab/work-items.cjs                    (work_item_get shape)
#   tooling/mcp-gitlab/tools/work-item-create.cjs, work-item-update.cjs, item-close.cjs (the wired-in checks)
# `sibling_issue_create` carrying the field is covered by tests/mcp-gitlab-sibling-issue-create.test.sh.
#
# Deliberately at the repository ROOT, outside every vendored layer - nothing here is added to
# .claude/instructions.yml. Picked up automatically by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob.
#
# Self-contained: NO real network call and NO real GitLab token - a small stub HTTP server on loopback answers in
# the real GitLab CE shapes (GraphQL work items, REST issues, the repository tree and raw files with a 404 for an
# absent file). The stub serves repository files per REF: the project's default branch is "trunk", and a file
# that exists only at another ref must never count, so a read at the wrong ref shows up as a refusal.
#
# Scenarios:
#   A. format: serialize/parse round trip keeps order; absent is null (never []); explicit [] is []; bad entries and
#      non-JSON are refusals; a description keeps the block through render and parse; a Facts block and a requirements
#      block are never rendered together; a quoted example in the body is not the field.
#   B. work_item_get: an Issue returns null / [] / the list in order, an unreadable block is null plus an error; a
#      Task carries no "requirements" key.
#   C. writes (work_item_create / work_item_update), package layer: an unknown ID is refused naming it and writes
#      nothing; valid IDs replace the field in order; [] is an explicit none; a description update keeps the field;
#      an update leaving the field untouched makes no read; a Task given the field is refused; layer off accepts any
#      ID; linked layer validates against the lock copy's requirementIds; a failed config read fails closed.
#   D. item_close on an Issue, with the layer: absent field, unknown ID, a requirement this repository is not in the
#      implemented-by of, and a requirement no implements line names on the default branch are each refused naming
#      the ID, with no write; every listed requirement implemented, and [], close; an implements line that exists
#      only at another ref, in the translation directory or in the package does not count; linked implementer;
#      layer off closes as before; a failed read fails closed; the parent sweep of a Task close does not bypass it.
#
# Usage: sh tests/mcp-gitlab-requirements-field.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCP-POL-11 (the kekrop-requirements/1 block and its three states)
#   MCP-WI-20 (requirements on work_item_create / work_item_update / work_item_get, Issues only)
#   MCP-WI-21 (layer detection at the default branch, ID validation on every write, fail closed)
#   MCP-WI-22 (item_close checks the field only where the layer is configured)
#   MCP-WI-23 (an absent field is refused)
#   MCP-WI-24 (an unknown ID is refused)
#   MCP-WI-25 (a requirement that does not name this repository is refused where implemented-by is readable)
#   MCP-WI-26 (a requirement no implements line names on the default branch is refused)
#   MCP-WI-27 (a refusal changes nothing; no flag skips the check, the note id of MCP-WI-39 lifts only the guard of MCP-WI-38, see tests/mcp-gitlab-requirements-close-guard.test.sh)
#   MCP-WI-28 (with requirements.path, a listed requirement whose implements pin on the default branch is stale is refused)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-requirements-field-test.$$)"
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-requirements-field-1234567890\n', 'utf8');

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

const workItemGet = require(path.join(toolsDir, 'work-item-get.cjs'));
const workItemUpdate = require(path.join(toolsDir, 'work-item-update.cjs'));
const workItemCreate = require(path.join(toolsDir, 'work-item-create.cjs'));
const itemClose = require(path.join(toolsDir, 'item-close.cjs'));
const requirementsField = require(path.join(toolsDir, 'lib', 'requirements-field.cjs'));
const { renderReportComment } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));
const policy = require(path.join(toolsDir, '..', 'policy.cjs'));

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  return JSON.parse(textOf(res));
}

// A body quoting an example requirement block, e.g. an Issue describing this very field.
const QUOTE_BODY = 'Example of the field:\n\n```kekrop-requirements/1\n["A-1"]\n```\n\nMore text.';

// ---------------------------------------------------------------------------
// A. the format (pure)
// ---------------------------------------------------------------------------
function formatCases() {
  const ids = ['ZED-9', 'ALPHA-1', 'MID-5'];
  const ser = requirementsField.serializeRequirements(ids);
  assertTrue('A-serialize-ok', ser.ok === true, JSON.stringify(ser));
  assertEq('A-serialize-text', ser.text, '```kekrop-requirements/1\n["ZED-9","ALPHA-1","MID-5"]\n```');
  assertEq('A-roundtrip-order-kept', requirementsField.parseRequirements('Body.\n\n' + ser.text + '\n').value, ids);

  const absent = requirementsField.parseRequirements('Body only, no block.\n');
  assertTrue('A-absent-is-null-not-empty', absent.ok === true && absent.value === null, JSON.stringify(absent));
  assertEq('A-explicit-empty-is-empty-list', requirementsField.parseRequirements('```kekrop-requirements/1\n[]\n```').value, []);

  for (const [label, body] of [
    ['number-entry', '[1]'],
    ['empty-string-entry', '[""]'],
    ['blank-string-entry', '["  "]'],
    ['null-entry', '[null]'],
    ['object-body', '{"a":1}'],
    ['not-json', 'FR-A-1'],
  ]) {
    const r = requirementsField.parseRequirements('```kekrop-requirements/1\n' + body + '\n```');
    assertTrue('A-refused-' + label, r.ok === false && r.rule === 'requirements-field', JSON.stringify(r));
  }
  assertTrue('A-serialize-refuses-non-array', requirementsField.serializeRequirements('FR-A-1').ok === false, '');
  assertTrue('A-serialize-refuses-non-string-entry', requirementsField.serializeRequirements([1]).ok === false, '');

  const base = { summary: 'body', summaryLanguage: 'en', english: 'body', dependsOn: [] };
  const without = policy.renderDescription(base);
  const withEmpty = policy.renderDescription(Object.assign({ requirements: [] }, base));
  const withList = policy.renderDescription(Object.assign({ requirements: ids }, base));
  assertTrue('A-render-without-unchanged', without.text === 'body\n\n```kekrop-depends-on/1\n[]\n```', without.text);
  assertTrue('A-render-block-follows-depends-on', withList.text.indexOf('kekrop-depends-on/1') < withList.text.indexOf('kekrop-requirements/1'), withList.text);
  assertEq('A-parse-without-null', policy.parseDescription(without.text).requirements, null);
  assertEq('A-parse-empty', policy.parseDescription(withEmpty.text).requirements, []);
  const parsed = policy.parseDescription(withList.text);
  assertEq('A-parse-list', parsed.requirements, ids);
  assertEq('A-parse-body-unaffected', parsed.english, 'body');
  assertEq('A-parse-depends-on-unaffected', parsed.dependsOn, []);
  assertEq('A-parse-facts-unaffected', parsed.facts, null);
  assertTrue('A-render-refuses-bad-list', policy.renderDescription(Object.assign({ requirements: [1] }, base)).ok === false, '');
  assertTrue(
    'A-render-refuses-facts-and-requirements-together',
    policy.renderDescription(Object.assign({ requirements: ['A-1'], facts: ['B-1'] }, base)).ok === false,
    '',
  );
  // The legacy-tolerant read strips the block out of the body and reports it.
  const tolerant = policy.parseDescriptionLegacyTolerant(withList.text);
  assertEq('A-tolerant-parse-list', tolerant.requirements, ids);
  assertEq('A-tolerant-parse-body-unaffected', tolerant.english, 'body');
  // A body that only QUOTES an example block is not the field.
  const quoted = policy.renderDescription(Object.assign({}, base, { english: QUOTE_BODY, summary: QUOTE_BODY }));
  assertEq('A-quoted-example-absent', policy.parseDescription(quoted.text).requirements, null);
  assertEq('A-quoted-example-stays-in-body', policy.parseDescriptionLegacyTolerant(quoted.text).english, QUOTE_BODY);
  const quotedWith = requirementsField.withRequirements(quoted.text, ['REAL-1']);
  assertTrue('A-quoted-example-with-keeps-quote', quotedWith.text.indexOf(QUOTE_BODY) !== -1, quotedWith.text);
  assertEq('A-quoted-example-with-reads-real', requirementsField.parseRequirements(quotedWith.text).value, ['REAL-1']);
  // Legacy (no depends-on block): only the final fence counts.
  assertEq('A-legacy-final-fence', requirementsField.parseRequirements('Old.\n\ndepends-on: none\n\n```kekrop-requirements/1\n["L-1"]\n```\n').value, ['L-1']);
  assertEq('A-legacy-mid-text-fence-ignored', requirementsField.parseRequirements('Old.\n\n```kekrop-requirements/1\n["L-1"]\n```\n\nMore.\n').value, null);
  // CRLF reads like LF.
  assertEq('A-crlf', requirementsField.parseRequirements('Body.\r\n\r\n```kekrop-requirements/1\r\n["C-1"]\r\n```\r\n').value, ['C-1']);
}

// ---------------------------------------------------------------------------
// the stub
// ---------------------------------------------------------------------------
const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };
const TYPE_NAME_BY_GID = { [TYPE_GIDS.Issue]: 'Issue', [TYPE_GIDS.Task]: 'Task' };
const items = new Map();
const notesByIssue = new Map();
let nextIid = 900;

function descriptionWith(requirements, english) {
  const r = policy.renderDescription({
    summary: english || 'Body of the Issue.',
    summaryLanguage: 'en',
    english: english || 'Body of the Issue.',
    dependsOn: [],
    requirements,
  });
  if (!r.ok) throw new Error('fixture: renderDescription failed: ' + JSON.stringify(r));
  return r.text;
}

function seed(iid, type, labels, description, parentIid) {
  items.set(iid, {
    iid,
    gid: 'gid://gitlab/WorkItem/' + iid,
    type,
    title: 'item ' + iid,
    state: 'opened',
    description,
    labels: new Set(labels),
    parentIid: parentIid || null,
  });
}
function seedIssue(iid, requirements) {
  seed(iid, 'Issue', ['kind::feature', 'issue::backlog', REPO_LABEL], descriptionWith(requirements));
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

// Repository files per ref: refFiles[ref] = { path: text }. Only the default branch is read by the tools; another
// ref exists to prove that a file there never counts. `failPaths` makes one path answer 500.
const refFiles = {};
const failPaths = new Set();
let failTree = false;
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

    if (req.method === 'GET' && pathname === root + '/repository/tree') {
      if (failTree) {
        send(500, { message: 'stub: tree read failure' });
        return;
      }
      const files = refFiles[urlObj.searchParams.get('ref')];
      const dir = urlObj.searchParams.get('path');
      const listed = files ? Object.keys(files).filter((f) => dir === null || f === dir || f.startsWith(dir + '/')) : [];
      // The real tree API answers 404 "Tree Not Found" for a directory absent at the ref.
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
      const files = refFiles[urlObj.searchParams.get('ref')];
      if (failPaths.has(name)) {
        send(500, { message: 'stub: read failure for ' + name });
        return;
      }
      if (!files || !Object.prototype.hasOwnProperty.call(files, name)) {
        send(404, { message: '404 File Not Found' });
        return;
      }
      sendRaw(files[name]);
      return;
    }

    if (req.method === 'GET' && pathname === root + '/issues') {
      send(200, [], { 'X-Next-Page': '' });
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
        if (typeof body.description === 'string') item.description = body.description;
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

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function putsOn(iid) {
  return requestLog.filter((r) => r.method === 'PUT' && new RegExp('/issues/' + iid + '$').test(r.pathname)).length;
}

// ---- repository fixtures ---------------------------------------------------------------------------------------
const fact = (id, extra) => '### ' + id + ' — A fact\n- **kind:** req\n' + (extra || '') + '\nBody of ' + id + '.\n';
const reqFact = (id, status, by) =>
  '### ' + id + ' — A requirement\n- **kind:** req\n- **status:** ' + status + '\n' + (by ? '- **implemented-by:** ' + by + '\n' : '') + '\nThe requirement ' + id + '.\n';

const PACKAGE_REQS = [
  reqFact('RQ-1', 'approved', 'pkg, app'),
  reqFact('RQ-2', 'approved', 'app'),
  reqFact('RQ-3', 'draft', null),
  reqFact('RQ-4', 'approved', 'pkg, app'),
].join('\n');

// Package repository with implementers (itself named "pkg", one linked implementer "app").
function packageRepo() {
  return {
    '.claude/docs-facts.json': JSON.stringify({
      docsPaths: ['docs'],
      linkedRepositories: [{ project: 'grp/app', branch: 'main', copyPath: 'vendor/app.lock' }],
      requirements: { path: 'docs/req', implementers: [{ name: 'pkg', self: true }, { name: 'app', project: 'grp/app' }] },
    }),
    'docs/req/r.md': PACKAGE_REQS,
    'docs/impl.md': 'implements: RQ-1\n\n' + fact('IM-1'),
    'docs/plain.md': fact('PL-1'),
    // Neither the translation directory nor the package counts as an implementation of anything.
    'docs-translated/impl.md': 'implements: RQ-4\n\n' + fact('IM-1'),
  };
}
// Package repository without implementers: nothing to read implemented-by from.
function localPackageRepo() {
  const files = packageRepo();
  files['.claude/docs-facts.json'] = JSON.stringify({ docsPaths: ['docs'], requirements: { path: 'docs/req' } });
  files['docs/req/r.md'] = [reqFact('RQ-1', 'approved', null), reqFact('RQ-2', 'approved', null), reqFact('RQ-3', 'draft', null)].join('\n');
  return files;
}
// Linked implementer: the requirements come from the committed lock copy, the implements lines are its own.
function linkedRepo() {
  return {
    '.claude/docs-facts.json': JSON.stringify({
      docsPaths: ['docs'],
      linkedRepositories: [{ project: 'grp/pkg', branch: 'main', copyPath: 'vendor/pkg.lock' }],
      requirements: { linked: 'grp/pkg' },
    }),
    'vendor/pkg.lock': JSON.stringify({ version: 1, facts: {}, tests: {}, requirementIds: ['RQ-1', 'RQ-2'] }),
    'docs/impl.md': 'implements: RQ-1\n\n' + fact('IM-1'),
  };
}
// A lock at the default branch: the requirement facts (id -> 16-hex fingerprint) and the requirementPins (file -> id -> stamp).
function lockWith(facts, pins) {
  const f = {};
  for (const [id, fp] of Object.entries(facts)) f[id] = { fingerprint: fp, depends: {}, kind: 'req' };
  return JSON.stringify({ version: 1, facts: f, tests: {}, requirementPins: pins });
}
function layerOffRepo() {
  return { 'docs/readme.md': fact('RD-1') };
}
function useRepo(files, otherRefFiles) {
  for (const k of Object.keys(refFiles)) delete refFiles[k];
  failPaths.clear();
  refFiles[DEFAULT_BRANCH] = files;
  if (otherRefFiles) refFiles.feature = otherRefFiles;
}

// ---------------------------------------------------------------------------
// B. work_item_get
// ---------------------------------------------------------------------------
async function getCases() {
  useRepo(packageRepo());
  seedIssue(100, undefined);
  seedIssue(101, []);
  seedIssue(102, ['RQ-4', 'RQ-1']);
  seed(103, 'Task', ['kind::bug', 'status::backlog', REPO_LABEL], descriptionWith(undefined));
  seed(104, 'Issue', ['kind::feature', 'issue::backlog', REPO_LABEL], 'Old body.\n\ndepends-on: none\n');
  seed(105, 'Issue', ['kind::feature', 'issue::backlog', REPO_LABEL], descriptionWith(undefined) + '\n\n```kekrop-requirements/1\n[7]\n```');

  const absent = jsonOf(await workItemGet.handler({ iid: 100 }));
  assertTrue('B-absent-is-null', absent.requirements === null && Object.prototype.hasOwnProperty.call(absent, 'requirements'), JSON.stringify(absent.requirements));
  assertEq('B-explicit-empty-is-empty-list', jsonOf(await workItemGet.handler({ iid: 101 })).requirements, []);
  const list = jsonOf(await workItemGet.handler({ iid: 102 }));
  assertEq('B-list-in-order', list.requirements, ['RQ-4', 'RQ-1']);
  assertEq('B-list-leaves-body-alone', list.description.english, 'Body of the Issue.');
  const task = jsonOf(await workItemGet.handler({ iid: 103 }));
  assertTrue('B-task-has-no-requirements-key', !Object.prototype.hasOwnProperty.call(task, 'requirements'), JSON.stringify(task));
  assertEq('B-legacy-issue-absent-is-null', jsonOf(await workItemGet.handler({ iid: 104 })).requirements, null);
  const broken = jsonOf(await workItemGet.handler({ iid: 105 }));
  assertTrue('B-unreadable-block-is-null-with-error', broken.requirements === null && /not valid|failed validation/.test(broken.requirementsError || ''), JSON.stringify(broken));
}

// ---------------------------------------------------------------------------
// C. work_item_update / work_item_create
// ---------------------------------------------------------------------------
async function writeCases() {
  useRepo(packageRepo());
  seedIssue(300, ['RQ-1']);
  const before = items.get(300).description;

  requestLog.length = 0;
  const bad = await workItemUpdate.handler({ iid: 300, requirements: ['RQ-1', 'NOPE-1'] });
  assertTrue('C-unknown-refused', bad.isError === true && /NOPE-1/.test(textOf(bad)) && /requirements-field/.test(textOf(bad)), textOf(bad));
  assertTrue('C-unknown-does-not-name-valid-id', !/"RQ-1"/.test(textOf(bad)), textOf(bad));
  assertEq('C-unknown-no-write', putsOn(300), 0);
  assertEq('C-unknown-description-untouched', items.get(300).description, before);
  assertTrue('C-known-read-at-default-branch', rawFileReads().length > 0 && rawFileReads().every((r) => r.ref === DEFAULT_BRANCH), JSON.stringify(rawFileReads()));

  const good = await workItemUpdate.handler({ iid: 300, requirements: ['RQ-4', 'RQ-1', 'RQ-3'] });
  assertTrue('C-valid-ok', good.isError === false, textOf(good));
  assertEq('C-valid-replaces-in-order', jsonOf(good).requirements, ['RQ-4', 'RQ-1', 'RQ-3']);
  assertEq('C-valid-body-kept', jsonOf(good).description.english, 'Body of the Issue.');
  assertEq('C-valid-single-block', (items.get(300).description.match(/kekrop-requirements\/1/g) || []).length, 1);
  const emptied = await workItemUpdate.handler({ iid: 300, requirements: [] });
  assertEq('C-empty-is-explicit-empty', jsonOf(emptied).requirements, []);

  // A description update with the field omitted keeps the stored field; one that gives it replaces it.
  await workItemUpdate.handler({ iid: 300, requirements: ['RQ-1'] });
  const redescribed = await workItemUpdate.handler({ iid: 300, summary: 'New body.', summaryLanguage: 'en', english: 'New body.', dependsOn: [] });
  assertTrue('C-description-update-ok', redescribed.isError === false, textOf(redescribed));
  assertEq('C-description-update-keeps-field', jsonOf(redescribed).requirements, ['RQ-1']);
  assertEq('C-description-update-new-body', jsonOf(redescribed).description.english, 'New body.');
  const both = await workItemUpdate.handler({ iid: 300, summary: 'Body.', summaryLanguage: 'en', english: 'Body.', dependsOn: [], requirements: ['RQ-2'] });
  assertEq('C-description-and-field-replace', jsonOf(both).requirements, ['RQ-2']);

  // An update that leaves the field untouched makes no layer read, even while the layer is unreadable.
  failPaths.add('.claude/docs-facts.json');
  requestLog.length = 0;
  const titleOnly = await workItemUpdate.handler({ iid: 300, title: 'renamed' });
  assertTrue('C-untouched-ok', titleOnly.isError === false, textOf(titleOnly));
  assertEq('C-untouched-no-read', rawFileReads().length, 0);
  assertEq('C-untouched-keeps-field', jsonOf(titleOnly).requirements, ['RQ-2']);
  // A write of the field fails closed when the layer state cannot be read.
  const closed = await workItemUpdate.handler({ iid: 300, requirements: ['RQ-1'] });
  assertTrue('C-config-500-fails-closed', closed.isError === true && /requirements-field/.test(textOf(closed)) && /could not be read/.test(textOf(closed)), textOf(closed));
  failPaths.clear();
  // A package file that cannot be read fails closed as well.
  failPaths.add('docs/req/r.md');
  const closedFile = await workItemUpdate.handler({ iid: 300, requirements: ['RQ-1'] });
  assertTrue('C-package-file-500-fails-closed', closedFile.isError === true && /could not be read/.test(textOf(closedFile)), textOf(closedFile));
  failPaths.clear();

  // A Task never carries the field.
  seed(301, 'Task', ['kind::bug', 'status::backlog', REPO_LABEL], descriptionWith(undefined, 'Fix.\n\n## Done when\n\n- fixed'));
  const task = await workItemUpdate.handler({ iid: 301, requirements: ['RQ-1'] });
  assertTrue('C-task-refused', task.isError === true && /Task/.test(textOf(task)) && /requirements-field/.test(textOf(task)), textOf(task));
  assertEq('C-task-no-write', putsOn(301), 0);

  // A malformed argument is refused before anything is read.
  const malformed = await workItemUpdate.handler({ iid: 300, requirements: ['RQ-1', ''] });
  assertTrue('C-malformed-refused', malformed.isError === true && /non-empty/.test(textOf(malformed)), textOf(malformed));

  // A field-only update on an Issue without a block adds one without touching the rest.
  seed(302, 'Issue', ['kind::feature', 'issue::backlog', REPO_LABEL], descriptionWith(undefined, 'Keep this body.'));
  const added = await workItemUpdate.handler({ iid: 302, requirements: ['RQ-1'] });
  assertEq('C-block-added', jsonOf(added).requirements, ['RQ-1']);
  assertEq('C-block-added-body-kept', jsonOf(added).description.english, 'Keep this body.');

  // Layer off: any ID is accepted and no requirement is looked up.
  useRepo(layerOffRepo());
  requestLog.length = 0;
  const loose = await workItemUpdate.handler({ iid: 300, requirements: ['ANYTHING-1'] });
  assertTrue('C-layer-off-accepts-any-id', loose.isError === false && JSON.stringify(jsonOf(loose).requirements) === '["ANYTHING-1"]', textOf(loose));
  assertTrue('C-layer-off-reads-config-only', rawFileReads().every((r) => /docs-facts\.json/.test(r.pathname)), JSON.stringify(rawFileReads()));
  // A docs config without the requirements key is the layer off as well.
  useRepo({ '.claude/docs-facts.json': JSON.stringify({ docsPaths: ['docs'] }) });
  const looseToo = await workItemUpdate.handler({ iid: 300, requirements: ['ANYTHING-2'] });
  assertTrue('C-config-without-requirements-key-is-off', looseToo.isError === false, textOf(looseToo));

  // Linked layer: validated against the requirementIds of the committed lock copy.
  useRepo(linkedRepo());
  const linkedBad = await workItemUpdate.handler({ iid: 300, requirements: ['RQ-1', 'RQ-3'] });
  assertTrue('C-linked-unknown-refused', linkedBad.isError === true && /RQ-3/.test(textOf(linkedBad)), textOf(linkedBad));
  const linkedGood = await workItemUpdate.handler({ iid: 300, requirements: ['RQ-1', 'RQ-2'] });
  assertEq('C-linked-known-accepted', jsonOf(linkedGood).requirements, ['RQ-1', 'RQ-2']);
  // An absent lock copy is an empty set of requirements.
  const noCopy = linkedRepo();
  delete noCopy['vendor/pkg.lock'];
  useRepo(noCopy);
  const noCopyRes = await workItemUpdate.handler({ iid: 300, requirements: ['RQ-1'] });
  assertTrue('C-linked-absent-copy-knows-nothing', noCopyRes.isError === true && /RQ-1/.test(textOf(noCopyRes)), textOf(noCopyRes));
  // [] needs no lookup result.
  const noCopyEmpty = await workItemUpdate.handler({ iid: 300, requirements: [] });
  assertTrue('C-linked-empty-list-ok', noCopyEmpty.isError === false, textOf(noCopyEmpty));

  // ---- work_item_create
  useRepo(packageRepo());
  const createArgs = (extra) =>
    Object.assign(
      { type: 'Issue', title: 'created issue', kind: 'feature', status: 'issue::backlog', dependsOn: [], summary: 'Create body.', summaryLanguage: 'en', english: 'Create body.', noMilestone: true },
      extra || {},
    );
  const sizeBefore = items.size;
  const createBad = await workItemCreate.handler(createArgs({ requirements: ['RQ-1', 'NOPE-2'] }));
  assertTrue('C-create-unknown-refused', createBad.isError === true && /NOPE-2/.test(textOf(createBad)) && /requirements-field/.test(textOf(createBad)), textOf(createBad));
  assertEq('C-create-unknown-creates-nothing', items.size, sizeBefore);
  const createGood = await workItemCreate.handler(createArgs({ requirements: ['RQ-4', 'RQ-1'] }));
  assertTrue('C-create-valid-created', createGood.isError === false, textOf(createGood));
  assertEq('C-create-valid-carries-field', jsonOf(createGood).requirements, ['RQ-4', 'RQ-1']);
  const createEmpty = await workItemCreate.handler(createArgs({ requirements: [] }));
  assertEq('C-create-empty-is-explicit-empty', jsonOf(createEmpty).requirements, []);
  const createNone = await workItemCreate.handler(createArgs({}));
  assertTrue('C-create-omitted-is-absent', jsonOf(createNone).requirements === null, JSON.stringify(jsonOf(createNone).requirements));
  const sizeTask = items.size;
  const createTask = await workItemCreate.handler(
    createArgs({ type: 'Task', status: 'status::backlog', kind: 'bug', english: 'Task body.\n\n## Done when\n\n- done', summary: 'Task body.\n\n## Done when\n\n- done', requirements: ['RQ-1'] }),
  );
  assertTrue('C-create-task-refused', createTask.isError === true && /requirements-field/.test(textOf(createTask)), textOf(createTask));
  assertEq('C-create-task-creates-nothing', items.size, sizeTask);
  failPaths.add('.claude/docs-facts.json');
  const sizeClosed = items.size;
  const createClosed = await workItemCreate.handler(createArgs({ requirements: ['RQ-1'] }));
  assertTrue('C-create-config-500-fails-closed', createClosed.isError === true && /could not be read/.test(textOf(createClosed)), textOf(createClosed));
  assertEq('C-create-config-500-creates-nothing', items.size, sizeClosed);
  failPaths.clear();
  useRepo(layerOffRepo());
  const createLoose = await workItemCreate.handler(createArgs({ requirements: ['ANYTHING-1'] }));
  assertTrue('C-create-layer-off-accepts-any-id', createLoose.isError === false, textOf(createLoose));
}

// ---------------------------------------------------------------------------
// D. item_close on an Issue
// ---------------------------------------------------------------------------
let closeIid = 500;
async function closeWith(requirements, label) {
  const iid = closeIid++;
  seedIssue(iid, requirements);
  requestLog.length = 0;
  const res = await itemClose.handler({ iid });
  return { iid, res, text: textOf(res), puts: putsOn(iid), label };
}
function expectRefused(label, r, caseName, needle) {
  assertTrue(label + '-refused', r.res.isError === true, r.text);
  assertTrue(label + '-names-case', new RegExp('"case":"' + caseName + '"').test(r.text), r.text);
  if (needle) assertTrue(label + '-names-id', r.text.indexOf(needle) !== -1, r.text);
  assertTrue(label + '-names-fix', /work_item_update/.test(r.text), r.text);
  assertEq(label + '-no-write', r.puts, 0);
  assertTrue(label + '-still-open', items.get(r.iid).state === 'opened' && !items.get(r.iid).labels.has('issue::resolved'), '');
}
function expectClosed(label, r) {
  assertTrue(label + '-ok', r.res.isError === false, r.text);
  assertTrue(label + '-closed', items.get(r.iid).state === 'closed' && items.get(r.iid).labels.has('issue::resolved'), '');
  assertEq(label + '-one-coupled-put', r.puts, 1);
}

async function closeCases() {
  // ---- package repository with implementers: RQ-1 is implemented by docs/impl.md and delivered by pkg
  useRepo(packageRepo(), { 'docs/feature.md': 'implements: RQ-4\n\n' + fact('FE-1') });
  expectRefused('D-absent', await closeWith(undefined), 'absent');
  expectRefused('D-unknown', await closeWith(['RQ-1', 'NOPE-9']), 'unknown', 'NOPE-9');
  expectRefused('D-not-this-repository', await closeWith(['RQ-1', 'RQ-2']), 'not-implementer', 'RQ-2');
  const notThisText = (await closeWith(['RQ-2'])).text;
  assertTrue('D-not-this-repository-does-not-name-implemented', !/"RQ-1"/.test(notThisText), notThisText);
  // A draft requirement carries no implemented-by: it is not this repository's to deliver either.
  expectRefused('D-draft-without-implemented-by', await closeWith(['RQ-3']), 'not-implementer', 'RQ-3');
  // RQ-4: this repository delivers it, but the only implements lines are in the translation directory and on another ref.
  const unimplemented = await closeWith(['RQ-1', 'RQ-4']);
  expectRefused('D-not-implemented', unimplemented, 'not-implemented', 'RQ-4');
  assertTrue('D-not-implemented-names-both-fixes', /implements/.test(unimplemented.text) && /correct the list/.test(unimplemented.text), unimplemented.text);
  assertTrue('D-everything-read-at-default-branch', rawFileReads().length > 0 && rawFileReads().every((r) => r.ref === DEFAULT_BRANCH), JSON.stringify(rawFileReads()));
  expectClosed('D-implemented', await closeWith(['RQ-1']));
  expectClosed('D-explicit-none', await closeWith([]));
  // The check ran before the close: a refusal sends no write to any item at all.
  requestLog.length = 0;
  const refusedAgain = await closeWith(['RQ-4']);
  assertEq('D-refusal-sends-no-write', requestLog.filter((r) => r.method === 'PUT').length, 0);
  assertTrue('D-refusal-is-a-tool-result', refusedAgain.res.isError === true && typeof refusedAgain.text === 'string', refusedAgain.text);

  // Once the line reaches the default branch, the same list closes (the fix the refusal names).
  refFiles[DEFAULT_BRANCH]['docs/feature.md'] = 'implements: RQ-4\n\n' + fact('FE-1');
  expectClosed('D-implemented-after-merge', await closeWith(['RQ-1', 'RQ-4']));

  // A package that carries an implements line in a package file does not count it (a file under the package holds requirements).
  useRepo(packageRepo());
  refFiles[DEFAULT_BRANCH]['docs/req/r.md'] = PACKAGE_REQS + '\nimplements: RQ-4\n';
  expectRefused('D-package-file-never-implements', await closeWith(['RQ-4']), 'not-implemented', 'RQ-4');

  // ---- MCP-WI-28: a stale implements pin on the default branch (package in this repository)
  const FP_NEW = 'a'.repeat(16);
  const FP_OLD = 'b'.repeat(16);
  const stale = packageRepo();
  stale['docs/facts.lock'] = lockWith({ 'RQ-1': FP_NEW, 'RQ-4': FP_NEW }, { 'docs/impl.md': { 'RQ-1': FP_OLD } });
  useRepo(stale);
  const stalePin = await closeWith(['RQ-1']);
  expectRefused('D-stale-pin', stalePin, 'stale-pin', 'RQ-1');
  assertTrue('D-stale-pin-names-file', /docs\/impl\.md/.test(stalePin.text), stalePin.text);
  assertTrue('D-stale-pin-names-both-fixes', /accept/.test(stalePin.text) && /merged to trunk/.test(stalePin.text) && /correct the list/.test(stalePin.text), stalePin.text);
  assertTrue('D-stale-pin-read-at-default-branch', rawFileReads().length > 0 && rawFileReads().every((r) => r.ref === DEFAULT_BRANCH), JSON.stringify(rawFileReads()));
  // A requirement the Issue does not list is not judged: a stale pin of RQ-1 does not hold an Issue that lists RQ-4 only.
  const otherStale = packageRepo();
  otherStale['docs/feature.md'] = 'implements: RQ-4\n\n' + fact('FE-1');
  otherStale['docs/facts.lock'] = lockWith({ 'RQ-1': FP_NEW, 'RQ-4': FP_NEW }, { 'docs/impl.md': { 'RQ-1': FP_OLD }, 'docs/feature.md': { 'RQ-4': FP_NEW } });
  useRepo(otherStale);
  expectClosed('D-stale-pin-of-unlisted-requirement-passes', await closeWith(['RQ-4']));
  expectRefused('D-stale-pin-among-listed', await closeWith(['RQ-4', 'RQ-1']), 'stale-pin', 'RQ-1');
  // After the pin is re-accepted and merged, the same close passes.
  const fresh = packageRepo();
  fresh['docs/facts.lock'] = lockWith({ 'RQ-1': FP_NEW, 'RQ-4': FP_NEW }, { 'docs/impl.md': { 'RQ-1': FP_NEW } });
  useRepo(fresh);
  expectClosed('D-reaccepted-pin-closes', await closeWith(['RQ-1']));
  // A current pin at another ref does not hide the stale default branch.
  useRepo(stale, { 'docs/facts.lock': lockWith({ 'RQ-1': FP_NEW }, { 'docs/impl.md': { 'RQ-1': FP_NEW } }) });
  expectRefused('D-stale-pin-other-ref-does-not-hide', await closeWith(['RQ-1']), 'stale-pin', 'RQ-1');
  // A failing lock read refuses the close and writes nothing.
  useRepo(fresh);
  failPaths.add('docs/facts.lock');
  const lockFail = await closeWith(['RQ-1']);
  assertTrue('D-lock-500-refused', lockFail.res.isError === true && /could not be read/.test(lockFail.text) && /docs\/facts\.lock/.test(lockFail.text), lockFail.text);
  assertEq('D-lock-500-no-write', lockFail.puts, 0);
  assertTrue('D-lock-500-still-open', items.get(lockFail.iid).state === 'opened', '');
  failPaths.clear();
  // A pin of a requirement the lock holds no fact entry for has no current stamp to compare with: refused, never "not stale".
  const noEntry = packageRepo();
  noEntry['docs/facts.lock'] = lockWith({}, { 'docs/impl.md': { 'RQ-1': FP_NEW } });
  useRepo(noEntry);
  const noEntryRes = await closeWith(['RQ-1']);
  assertTrue('D-pin-without-fact-entry-refused', noEntryRes.res.isError === true && /could not be read/.test(noEntryRes.text), noEntryRes.text);

  // ---- package repository without implementers: nothing to read implemented-by from, only the implements lines count
  useRepo(localPackageRepo());
  expectClosed('D-local-implemented', await closeWith(['RQ-1']));
  expectRefused('D-local-not-implemented', await closeWith(['RQ-1', 'RQ-2']), 'not-implemented', 'RQ-2');
  expectRefused('D-local-unknown', await closeWith(['RQ-9']), 'unknown', 'RQ-9');

  // ---- linked implementer: the requirements are the lock copy's, the implements lines are the own fact files
  useRepo(linkedRepo());
  expectRefused('D-linked-absent', await closeWith(undefined), 'absent');
  expectRefused('D-linked-unknown', await closeWith(['RQ-9']), 'unknown', 'RQ-9');
  expectRefused('D-linked-not-implemented', await closeWith(['RQ-1', 'RQ-2']), 'not-implemented', 'RQ-2');
  expectClosed('D-linked-implemented', await closeWith(['RQ-1']));
  expectClosed('D-linked-explicit-none', await closeWith([]));

  // ---- layer off: closes exactly as before, field or not
  useRepo(layerOffRepo());
  expectClosed('D-layer-off-absent', await closeWith(undefined));
  expectClosed('D-layer-off-with-anything', await closeWith(['ANYTHING-1']));
  useRepo({});
  expectClosed('D-no-config-at-all', await closeWith(undefined));
  useRepo({ '.claude/docs-facts.json': JSON.stringify({ docsPaths: ['docs'] }) });
  expectClosed('D-config-without-requirements-key', await closeWith(undefined));

  // ---- a read that fails other than with a 404 fails closed
  useRepo(packageRepo());
  failPaths.add('.claude/docs-facts.json');
  const configFail = await closeWith(['RQ-1']);
  assertTrue('D-config-500-refused', configFail.res.isError === true && /could not be read/.test(configFail.text), configFail.text);
  assertEq('D-config-500-no-write', configFail.puts, 0);
  failPaths.clear();
  failPaths.add('docs/impl.md');
  const factFail = await closeWith(['RQ-1']);
  assertTrue('D-fact-file-500-refused', factFail.res.isError === true && /could not be read/.test(factFail.text) && /docs\/impl\.md/.test(factFail.text), factFail.text);
  assertEq('D-fact-file-500-no-write', factFail.puts, 0);
  assertTrue('D-fact-file-500-still-open', items.get(factFail.iid).state === 'opened', '');
  failPaths.clear();

  // ---- an unreadable stored block is neither "absent" nor "satisfied"
  useRepo(packageRepo());
  const iidBroken = closeIid++;
  seed(iidBroken, 'Issue', ['kind::feature', 'issue::backlog', REPO_LABEL], descriptionWith(undefined) + '\n\n```kekrop-requirements/1\n[7]\n```');
  requestLog.length = 0;
  const brokenRes = await itemClose.handler({ iid: iidBroken });
  expectRefused('D-unreadable-block', { iid: iidBroken, res: brokenRes, text: textOf(brokenRes), puts: putsOn(iidBroken) }, 'unreadable');

  // ---- a docs config that cannot be parsed fails closed, as does a read failure of the tree or of a package file
  const brokenConfigs = [
    ['invalid-json', '{ not json'],
    ['both-keys', JSON.stringify({ docsPaths: ['docs'], requirements: { path: 'docs/req', linked: 'grp/pkg' } })],
    ['requirements-not-object', JSON.stringify({ docsPaths: ['docs'], requirements: 5 })],
  ];
  for (const [label, text] of brokenConfigs) {
    const files = packageRepo();
    files['.claude/docs-facts.json'] = text;
    useRepo(files);
    const r = await closeWith(['RQ-1']);
    assertTrue('D-bad-config-' + label + '-refused', r.res.isError === true && /could not be read/.test(r.text), r.text);
    assertEq('D-bad-config-' + label + '-no-write', r.puts, 0);
    assertTrue('D-bad-config-' + label + '-still-open', items.get(r.iid).state === 'opened', '');
  }
  useRepo(packageRepo());
  failTree = true;
  const treeFail = await closeWith(['RQ-1']);
  failTree = false;
  assertTrue('D-tree-500-refused', treeFail.res.isError === true && /could not be read/.test(treeFail.text), treeFail.text);
  assertEq('D-tree-500-no-write', treeFail.puts, 0);
  failPaths.add('docs/req/r.md');
  const pkgFileFail = await closeWith(['RQ-1']);
  failPaths.clear();
  assertTrue('D-package-file-500-refused', pkgFileFail.res.isError === true && /could not be read/.test(pkgFileFail.text), pkgFileFail.text);
  assertEq('D-package-file-500-no-write', pkgFileFail.puts, 0);

  // ---- no requirements layer: an unrelated bad docs-config key does not change how an Issue closes
  for (const [label, cfg] of [
    ['bad-docsPaths', { docsPaths: 'docs' }],
    ['bad-lockPath', { lockPath: '' }],
    ['bad-translationPath', { translationPath: 7 }],
  ]) {
    useRepo({ '.claude/docs-facts.json': JSON.stringify(cfg) });
    expectClosed('D-layer-off-' + label, await closeWith(undefined));
  }

  // ---- closing the last child with parentOutcome "close" does not bypass the parent's requirement check, and the
  // refusal happens before any write (REP-CLOSE-13): the Task stays open and the parent too
  useRepo(packageRepo());
  seed(600, 'Issue', ['kind::feature', 'issue::backlog', REPO_LABEL], descriptionWith(['RQ-4']));
  seed(601, 'Task', ['kind::feature', 'status::review', REPO_LABEL], descriptionWith(undefined), 600);
  injectFinalReport(601);
  const swept = await itemClose.handler({ iid: 601, parentOutcome: 'close' });
  assertTrue('D-sweep-task-refused', swept.isError === true && /RQ-4/.test(textOf(swept)) && /parentOutcome/.test(textOf(swept)), textOf(swept));
  assertTrue('D-sweep-task-still-open', items.get(601).state === 'opened', '');
  assertTrue('D-sweep-parent-still-open', items.get(600).state === 'opened', '');
  seed(602, 'Issue', ['kind::feature', 'issue::backlog', REPO_LABEL], descriptionWith(['RQ-1']));
  seed(603, 'Task', ['kind::feature', 'status::review', REPO_LABEL], descriptionWith(undefined), 602);
  injectFinalReport(603);
  const swept2 = await itemClose.handler({ iid: 603, parentOutcome: 'close' });
  assertTrue('D-sweep-implemented-parent-closes', swept2.isError === false && jsonOf(swept2).parent && jsonOf(swept2).parent.closed === true, textOf(swept2));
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

  const configPath = path.join(workDir, 'requirements-field-project-config.json');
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
  await writeCases();
  await closeCases();

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-requirements-field.test.sh cases passed (the kekrop-requirements/1 block round-trips in ' +
      'order with absent null and explicit empty told apart, bad entries refused, never rendered with a Facts block; ' +
      'work_item_get returns the field for an Issue and none for a Task; work_item_create / work_item_update validate ' +
      'every ID against the requirements known at the default branch (package or lock copy), fail closed, refuse a ' +
      'Task, keep the field through a description update; item_close on an Issue with the layer refuses an absent ' +
      'field, an unknown ID, a requirement this repository does not deliver and a requirement no implements line ' +
      'names on the default branch, each with no write, and closes on implemented lists and []; layer off closes ' +
      'as before; a failed read fails closed; the parent sweep keeps the check)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
  server.close();
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
