#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #1014 (child of Issue #1003): the UI-elements field of a Task description and the
# stack/ui stale-debt guard of `item_close` built on it. Covers:
#   tooling/mcp-gitlab/tools/lib/ui-elements-field.cjs  (the format)
#   tooling/mcp-gitlab/tools/lib/facts-field.cjs        (the Facts block survives next to it, and it next to Facts)
#   tooling/mcp-gitlab/tools/lib/ui-stale-guard.cjs     (layer selection, palette check on writes, debt lines, the two close refusals)
#   tooling/mcp-gitlab/policy.cjs, work-items.cjs       (render/parse keep the block; work_item_get shape)
#   tooling/mcp-gitlab/tools/work-item-create.cjs, work-item-update.cjs, item-close.cjs (the wired-in checks)
#
# Deliberately at the repository ROOT, outside every vendored layer. Picked up by the tests-core CI job through the
# `tests/mcp-gitlab-*.test.sh` glob of scripts/ci-test-groups/core.list.
#
# Self-contained: NO real network call and NO real GitLab token - a small stub HTTP server on loopback answers in the
# real GitLab CE shapes (GraphQL work items; REST issue list, issue, notes; the repository tree with real entries
# {id, name, type, path, mode} listing a directory or a subtree; raw files with a 404 for an absent file). The stub
# serves repository files per REF: the default branch is "trunk", and a file that exists only at another ref must
# never count.
#
# Scenarios:
#   A. format (pure): round trip keeps order; absent is null (never []); explicit [] is []; bad entries refused; render
#      and parse keep the block after the Facts block; a Facts write keeps the UI block and a UI write keeps the Facts
#      block; a quoted example in the body is not the field; CRLF reads like LF.
#   B. work_item_get: a Task returns null / [] / the list in order, an unreadable block is null plus an error; an
#      Issue carries no "uiElements" key.
#   C. writes, stack/ui selected: an unknown or malformed ID is refused naming it and writes nothing; valid IDs replace
#      the field in order; a description update keeps the field and the Facts; an untouched field makes no read; a
#      failed read fails closed; an Issue given the field is refused on create and on update; stack/ui off accepts any
#      ID and reads nothing but the layer line.
#   D. item_close: a design Task is refused while a debt element has no other open Task (element and components named),
#      allowed once another open Task names it, the closing Task itself and a closed Task do not count; a Task naming a
#      debt element is refused, allowed once the code is current; unlisted or removed elements do not block; stack/ui
#      off is unaffected and reads nothing; every failed read fails closed; the default branch only; the config keys.
#   F. a default branch that holds a directory of the old layout (design/palette, design/samples, design/style/screens,
#      a feature's pages or components folder, a group folder under src/ui) is refused, naming every directory found
#      and the migration section, by the write of the field and by the close of a Task, never read as an empty
#      palette; the places of the new layout that look alike are none; another ref and a project without stack/ui are
#      not looked at; the script exits 2 on the same tree.
#   G. a repository of more than 2000 tree entries: the debt read, the close of a design Task, of a Task naming an element
#      and of a Task with an empty field, the refusals of a debt element and of an old-layout directory that lie behind the
#      2000th row, and a failed tree read, all through keyset pages (the offset reader's 20-page bound never applies).
#   E. one fixture set, both readers: the debt lines the server derives equal what stack/ui/tooling/ui-linkage.cjs
#      check prints for the same tree; the stated differences are pinned: a symlink in the component scan is skipped by
#      both, a symlink pointer leaving the repository is an element only for the server, and a linkage config the
#      script rejects with exit 2 is a refused read on the server.
#
# Usage: sh tests/mcp-gitlab-ui-stale-close.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCP-WI-29 (the kekrop-ui-elements/1 block, uiElements on create / update / get, Tasks only)
#   MCP-WI-30 (every write validates its IDs against the default branch's palette when stack/ui is selected)
#   MCP-WI-31 (stack/ui is selected by the # layers: line; the debt lines are read from the default branch, failed reads fail closed)
#   MCP-WI-32 (item_close on a kind::design Task refuses while a debt element has no open Task naming it; a refusal changes nothing)
#   MCP-WI-33 (item_close on a Task naming elements refuses while any is still a debt element)
#   MCP-WI-34 (without stack/ui nothing is checked and the stored block is not examined; with it an unreadable stored block refuses the close first)
#   MCP-WI-35 (the server's debt reading equals the linkage check's except: a symlink is skipped, an invalid linkage config fails closed, tsconfig and imports are not read)
#   MCP-WI-40 (a derived element's pinned-base DEBT line is a debt line of the server's reading, as ui-linkage check prints it)
#   MCP-WI-41 (a default branch that holds a directory of the old UI layout fails closed, naming the directory and the migration section)
#   MCP-PAGE-1 (a reader returns the whole collection across pages: scenario G reads a tree of over 2000 rows to its end)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"
LINKAGE="$REPO_ROOT/stack/ui/tooling/ui-linkage.cjs"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
[ -f "$LINKAGE" ] || { echo "ERROR: ui-linkage.cjs not found at $LINKAGE" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-ui-stale-close-test.$$)"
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
const childProcess = require('child_process');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;
const linkageScript = process.env.LINKAGE;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-ui-stale-close-1234567890\n', 'utf8');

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
const uiField = require(path.join(toolsDir, 'lib', 'ui-elements-field.cjs'));
const factsField = require(path.join(toolsDir, 'lib', 'facts-field.cjs'));
const uiGuard = require(path.join(toolsDir, 'lib', 'ui-stale-guard.cjs'));
const { renderReportComment } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));
const policy = require(path.join(toolsDir, '..', 'policy.cjs'));
const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  return JSON.parse(textOf(res));
}

// ---------------------------------------------------------------------------
// A. the format (pure)
// ---------------------------------------------------------------------------
const BASE = { summary: 'body', summaryLanguage: 'en', english: 'body', dependsOn: [] };
const QUOTE_BODY = 'Example of the field:\n\n```kekrop-ui-elements/1\n["DS-A"]\n```\n\nMore text.';

function formatCases() {
  const ids = ['DS-ZED', 'DS-ALPHA', 'DS-MID'];
  const ser = uiField.serializeUiElements(ids);
  assertTrue('A-serialize-ok', ser.ok === true, JSON.stringify(ser));
  assertEq('A-serialize-text', ser.text, '```kekrop-ui-elements/1\n["DS-ZED","DS-ALPHA","DS-MID"]\n```');
  assertEq('A-roundtrip-order-kept', uiField.parseUiElements('Body.\n\n' + ser.text + '\n').value, ids);
  const absent = uiField.parseUiElements('Body only, no block.\n');
  assertTrue('A-absent-is-null-not-empty', absent.ok === true && absent.value === null, JSON.stringify(absent));
  assertEq('A-explicit-empty-is-empty-list', uiField.parseUiElements('```kekrop-ui-elements/1\n[]\n```').value, []);
  for (const [label, body] of [
    ['number-entry', '[1]'],
    ['empty-string-entry', '[""]'],
    ['blank-string-entry', '["  "]'],
    ['null-entry', '[null]'],
    ['object-body', '{"a":1}'],
    ['not-json', 'DS-A'],
  ]) {
    const r = uiField.parseUiElements('```kekrop-ui-elements/1\n' + body + '\n```');
    assertTrue('A-refused-' + label, r.ok === false && r.rule === 'ui-elements-field', JSON.stringify(r));
  }
  assertTrue('A-serialize-refuses-non-array', uiField.serializeUiElements('DS-A').ok === false, '');

  const without = policy.renderDescription(BASE);
  const withUi = policy.renderDescription(Object.assign({ uiElements: ids }, BASE));
  const withBoth = policy.renderDescription(Object.assign({ uiElements: ids, facts: ['F-1'] }, BASE));
  assertTrue('A-render-without-unchanged', without.text === 'body\n\n```kekrop-depends-on/1\n[]\n```', without.text);
  assertTrue('A-render-block-follows-depends-on', withUi.text.indexOf('kekrop-depends-on/1') < withUi.text.indexOf('kekrop-ui-elements/1'), withUi.text);
  assertTrue('A-render-block-follows-facts', withBoth.text.indexOf('kekrop-facts/1') < withBoth.text.indexOf('kekrop-ui-elements/1'), withBoth.text);
  assertEq('A-parse-without-null', policy.parseDescription(without.text).uiElements, null);
  assertEq('A-parse-empty', policy.parseDescription(policy.renderDescription(Object.assign({ uiElements: [] }, BASE)).text).uiElements, []);
  const parsed = policy.parseDescription(withBoth.text);
  assertEq('A-parse-list', parsed.uiElements, ids);
  assertEq('A-parse-facts-beside-it', parsed.facts, ['F-1']);
  assertEq('A-parse-body-unaffected', parsed.english, 'body');
  assertEq('A-parse-depends-on-unaffected', parsed.dependsOn, []);
  assertTrue('A-render-refuses-bad-list', policy.renderDescription(Object.assign({ uiElements: [1] }, BASE)).ok === false, '');
  assertTrue('A-render-refuses-requirements-and-ui-together', policy.renderDescription(Object.assign({ uiElements: ['DS-A'], requirements: ['R-1'] }, BASE)).ok === false, '');
  const tolerant = policy.parseDescriptionLegacyTolerant(withBoth.text);
  assertEq('A-tolerant-list', tolerant.uiElements, ids);
  assertEq('A-tolerant-facts', tolerant.facts, ['F-1']);
  assertEq('A-tolerant-body-unaffected', tolerant.english, 'body');
  assertTrue('A-tolerant-no-block-leaks-into-body', tolerant.english.indexOf('kekrop-') === -1, tolerant.english);

  // The Facts block next to it: a Facts write keeps the UI block, a UI write keeps the Facts block, each exactly once.
  const factsSwapped = factsField.withFacts(withBoth.text, ['NEW-1', 'NEW-2']);
  assertEq('A-facts-write-reads-new-facts', factsField.parseFacts(factsSwapped.text).value, ['NEW-1', 'NEW-2']);
  assertEq('A-facts-write-keeps-ui', uiField.parseUiElements(factsSwapped.text).value, ids);
  assertTrue('A-facts-write-ui-stays-last', factsSwapped.text.indexOf('kekrop-facts/1') < factsSwapped.text.indexOf('kekrop-ui-elements/1'), factsSwapped.text);
  assertEq('A-facts-write-one-ui-block', (factsSwapped.text.match(/kekrop-ui-elements\/1/g) || []).length, 1);
  assertEq('A-facts-write-one-facts-block', (factsSwapped.text.match(/kekrop-facts\/1/g) || []).length, 1);
  const factsAdded = factsField.withFacts(withUi.text, ['ADDED-1']);
  assertEq('A-facts-added-before-ui', factsField.parseFacts(factsAdded.text).value, ['ADDED-1']);
  assertEq('A-facts-added-keeps-ui', uiField.parseUiElements(factsAdded.text).value, ids);
  assertTrue('A-facts-added-ui-stays-last', factsAdded.text.indexOf('kekrop-facts/1') < factsAdded.text.indexOf('kekrop-ui-elements/1'), factsAdded.text);
  const uiSwapped = uiField.withUiElements(withBoth.text, ['DS-NEW']);
  assertEq('A-ui-write-reads-new-ui', uiField.parseUiElements(uiSwapped.text).value, ['DS-NEW']);
  assertEq('A-ui-write-keeps-facts', factsField.parseFacts(uiSwapped.text).value, ['F-1']);
  assertEq('A-ui-write-one-block', (uiSwapped.text.match(/kekrop-ui-elements\/1/g) || []).length, 1);
  assertEq('A-strip-facts-keeps-ui', uiField.parseUiElements(factsField.stripFacts(withBoth.text)).value, ids);
  assertEq('A-strip-facts-removes-facts', factsField.parseFacts(factsField.stripFacts(withBoth.text)).value, null);
  assertEq('A-strip-ui-keeps-facts', factsField.parseFacts(uiField.stripUiElements(withBoth.text)).value, ['F-1']);
  assertEq('A-ui-alone-is-no-facts', factsField.parseFacts(withUi.text).value, null);
  assertEq('A-facts-alone-is-no-ui', uiField.parseUiElements(policy.renderDescription(Object.assign({ facts: ['F-1'] }, BASE)).text).value, null);
  // A block written before the Facts block is in the wrong place: neither field is read from it.
  const wrongOrder = 'body\n\n```kekrop-depends-on/1\n[]\n```\n\n```kekrop-ui-elements/1\n["DS-A"]\n```\n\n```kekrop-facts/1\n["F-1"]\n```';
  assertEq('A-wrong-order-ui-unread', uiField.parseUiElements(wrongOrder).value, null);
  assertEq('A-wrong-order-facts-unread', factsField.parseFacts(wrongOrder).value, null);

  // A body that only QUOTES an example block is not the field.
  const quoted = policy.renderDescription(Object.assign({}, BASE, { english: QUOTE_BODY, summary: QUOTE_BODY }));
  assertEq('A-quoted-example-absent', policy.parseDescription(quoted.text).uiElements, null);
  assertEq('A-quoted-example-stays-in-body', policy.parseDescriptionLegacyTolerant(quoted.text).english, QUOTE_BODY);
  const quotedWith = uiField.withUiElements(quoted.text, ['DS-REAL']);
  assertTrue('A-quoted-example-with-keeps-quote', quotedWith.text.indexOf(QUOTE_BODY) !== -1, quotedWith.text);
  assertEq('A-quoted-example-with-reads-real', uiField.parseUiElements(quotedWith.text).value, ['DS-REAL']);
  // Legacy (no depends-on block): only the final fence counts.
  assertEq('A-legacy-final-fence', uiField.parseUiElements('Old.\n\ndepends-on: none\n\n```kekrop-ui-elements/1\n["DS-L"]\n```\n').value, ['DS-L']);
  assertEq('A-legacy-mid-text-fence-ignored', uiField.parseUiElements('Old.\n\n```kekrop-ui-elements/1\n["DS-L"]\n```\n\nMore.\n').value, null);
  // CRLF reads like LF, for both blocks together.
  const crlf = withBoth.text.replace(/\n/g, '\r\n');
  assertEq('A-crlf-ui', uiField.parseUiElements(crlf).value, ids);
  assertEq('A-crlf-facts', factsField.parseFacts(crlf).value, ['F-1']);
  const crlfSwapped = factsField.withFacts(crlf, ['C-1']);
  assertTrue('A-crlf-facts-write-no-mixed-endings', !/[^\r]\n/.test(crlfSwapped.text), JSON.stringify(crlfSwapped.text));
  assertEq('A-crlf-facts-write-keeps-ui', uiField.parseUiElements(crlfSwapped.text).value, ids);
}

// ---------------------------------------------------------------------------
// the stub
// ---------------------------------------------------------------------------
const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };
const TYPE_NAME_BY_GID = { [TYPE_GIDS.Issue]: 'Issue', [TYPE_GIDS.Task]: 'Task' };
const items = new Map();
const notesByIssue = new Map();
let nextIid = 900;

function descriptionWith(fields, english) {
  const f = fields || {};
  const r = policy.renderDescription({
    summary: english || 'Body of the item.',
    summaryLanguage: 'en',
    english: english || 'Body of the item.',
    dependsOn: [],
    facts: f.facts,
    uiElements: f.uiElements,
    requirements: f.requirements,
  });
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
function seedTask(iid, kind, uiElements, state) {
  seed(iid, 'Task', ['kind::' + kind, 'status::review', REPO_LABEL], descriptionWith({ uiElements }), null, state);
}
function resetItems() {
  items.clear();
  notesByIssue.clear();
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

// One entry of GET /issues (the REST list): the shape GitLab returns for an Issue and for a Task alike.
function restIssue(item) {
  return {
    id: 10000 + item.iid,
    iid: item.iid,
    project_id: PROJECT_ID,
    title: item.title,
    description: item.description,
    state: item.state,
    labels: Array.from(item.labels),
    issue_type: item.type.toLowerCase(),
    type: item.type.toUpperCase(),
    milestone: null,
    assignees: [],
    web_url: 'http://stub.invalid/' + FULL_PATH + '/-/work_items/' + item.iid,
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

// Repository files per ref: refFiles[ref] = { path: text }. Only the default branch is read by the tools; another ref
// exists to prove that a file there never counts. `failPaths` makes one raw path answer 500, `failTreeDirs` a tree path.
const refFiles = {};
const failPaths = new Set();
const failTreeDirs = new Set();
const requestLog = [];
function rawFileReads() {
  return requestLog.filter((r) => r.method === 'GET' && /\/repository\/files\//.test(r.pathname));
}
function treeReads() {
  return requestLog.filter((r) => r.method === 'GET' && /\/repository\/tree$/.test(r.pathname));
}
function readPaths() {
  return rawFileReads().map((r) => decodeURIComponent(r.pathname.replace(/^.*\/repository\/files\//, '').replace(/\/raw$/, '')));
}

// The tree API: a directory lists its immediate children (blobs and trees); recursive lists the whole subtree. A
// directory absent at the ref answers 404 "Tree Not Found".
// A symlink fixture is { symlink: <target> }: its tree entry carries mode 120000, as GitLab reports a link blob.
function modeOf(entry) {
  return typeof entry === 'object' ? '120000' : '100644';
}
function treeEntries(files, dir, recursive) {
  const prefix = dir === null ? '' : dir + '/';
  const under = Object.keys(files).filter((f) => f.startsWith(prefix));
  if (dir !== null && under.length === 0) return null;
  const out = [];
  const seenDirs = new Set();
  for (const f of under.sort()) {
    const rest = f.slice(prefix.length);
    const parts = rest.split('/');
    if (recursive) {
      for (let i = 1; i < parts.length; i += 1) {
        const d = prefix + parts.slice(0, i).join('/');
        if (!seenDirs.has(d)) {
          seenDirs.add(d);
          out.push({ id: 'd' + out.length, name: parts[i - 1], type: 'tree', path: d, mode: '040000' });
        }
      }
      out.push({ id: 'b' + out.length, name: parts[parts.length - 1], type: 'blob', path: f, mode: modeOf(files[f]) });
    } else if (parts.length === 1) {
      out.push({ id: 'b' + out.length, name: rest, type: 'blob', path: f, mode: modeOf(files[f]) });
    } else if (!seenDirs.has(prefix + parts[0])) {
      seenDirs.add(prefix + parts[0]);
      out.push({ id: 'd' + out.length, name: parts[0], type: 'tree', path: prefix + parts[0], mode: '040000' });
    }
  }
  return out;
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
    requestLog.push({ method: req.method, pathname, ref: urlObj.searchParams.get('ref'), query: Object.fromEntries(urlObj.searchParams), body });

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
      const dir = urlObj.searchParams.get('path');
      if (failTreeDirs.has(dir === null ? '.' : dir)) {
        send(500, { message: 'stub: tree read failure' });
        return;
      }
      const files = refFiles[urlObj.searchParams.get('ref')];
      const listed = files ? treeEntries(files, dir, urlObj.searchParams.get('recursive') === 'true') : null;
      if (listed === null) {
        send(404, { message: '404 Tree Not Found' });
        return;
      }
      // Both paginations GitLab speaks: keyset (page_token, next page in the Link header) and offset (page, X-Next-Page).
      // A request that names neither gets its whole list on one page, as every fixture before the large tree expects.
      const q = Object.fromEntries(urlObj.searchParams);
      const perPage = Math.min(Number(q.per_page) || 20, 100);
      if (q.pagination === 'keyset') {
        const from = q.page_token ? Number(String(q.page_token).slice(2)) : 0;
        const headers = {};
        if (from + perPage < listed.length) {
          headers.Link = '<http://stub.invalid' + pathname + '?pagination=keyset&per_page=' + perPage + '&page_token=tk' + (from + perPage) + '>; rel="next"';
        }
        send(200, listed.slice(from, from + perPage), headers);
        return;
      }
      if (q.page !== undefined && listed.length > perPage) {
        const page = Number(q.page);
        send(200, listed.slice((page - 1) * perPage, page * perPage), { 'X-Next-Page': page * perPage < listed.length ? String(page + 1) : '' });
        return;
      }
      send(200, listed, { 'X-Next-Page': '' });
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
      // A link blob answers the content of its target here (the worst case for a reader that does not skip links:
      // it would see the target's declarations a second time, under the link's own path).
      const linkTarget = typeof files[name] === 'object' ? path.posix.join(path.posix.dirname(name), files[name].symlink) : null;
      sendRaw(linkTarget === null ? files[name] : (typeof files[linkTarget] === 'string' ? files[linkTarget] : ''));
      return;
    }

    if (req.method === 'GET' && pathname === root + '/issues') {
      const want = urlObj.searchParams.get('state');
      const labels = urlObj.searchParams.get('labels');
      const wanted = labels ? labels.split(',') : [];
      const list = Array.from(items.values())
        .filter((i) => (want === null || i.state === want) && wanted.every((l) => i.labels.has(l)))
        .map(restIssue);
      send(200, list, { 'X-Next-Page': '' });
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
        send(200, restIssue(item));
        return;
      }
      if (req.method === 'PUT') {
        if (typeof body.description === 'string') item.description = body.description;
        if (typeof body.add_labels === 'string' && body.add_labels.trim() !== '') body.add_labels.split(',').forEach((l) => item.labels.add(l));
        if (typeof body.remove_labels === 'string' && body.remove_labels.trim() !== '') body.remove_labels.split(',').forEach((l) => item.labels.delete(l));
        if (body.state_event === 'close') item.state = 'closed';
        send(200, restIssue(item));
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
function anyPut() {
  return requestLog.filter((r) => r.method === 'PUT').length;
}

// ---- repository fixtures ---------------------------------------------------------------------------------------
// The per-entity layout: an element is the passport design/<folder>.json of its entity folder (UI-STP-1), and the
// shared sample and stylesheet its pointers name lie outside every entity folder and outside design/samples (a
// directory of the old layout).
const SAMPLE_PTR = 'design/shared/sample.tsx';
const CSS_PTR = 'design/shared/tokens.css';
const lowerOf = (id) => id.toLowerCase();
function folderOf(id, level) {
  return level === 'block' ? 'src/ui/blocks/forms/' + lowerOf(id) : 'src/ui/base/controls/' + lowerOf(id);
}
function passportOf(id, level) {
  return folderOf(id, level) + '/design/' + lowerOf(id) + '.json';
}
function spec(id, version, level) {
  const lv = level || 'base';
  const doc = {
    level: lv,
    id,
    version,
    sizes: ['small', 'large'],
    variants: ['primary'],
    states: [{ name: 'default', sample: SAMPLE_PTR }],
    events: [{ name: 'press', meaning: 'the user pressed it' }],
    textSlots: [{ name: 'label', purpose: 'the caption' }],
    styles: [CSS_PTR],
  };
  if (lv === 'block') doc.builtFrom = ['DS-BUTTON'];
  return JSON.stringify(doc, null, 2) + '\n';
}
// a spec of `spec`'s shape with extra keys (e.g. an optional `base`)
function specWith(id, version, extra) {
  return JSON.stringify(Object.assign(JSON.parse(spec(id, version)), extra), null, 2) + '\n';
}
// the files of one base element (or block): { <passport path>: <text> }
function ent(id, version, level) {
  return { [passportOf(id, level)]: spec(id, version, level) };
}
const LAYERS_UI = '# instructions.yml\n# source: x\n# tag: v1.0.0\n# layers: core,tooling,stack/docs,stack/ui\n';
const LAYERS_NO_UI = '# instructions.yml\n# source: x\n# tag: v1.0.0\n# layers: core,tooling,stack/docs\n';

// a derived element: own states empty, so the resolved ones come from its base
function extending(id, version, extendsValue, extra) {
  return JSON.stringify(
    Object.assign({ level: 'base', id, version, extends: extendsValue, sizes: [], variants: [], states: [], events: [], textSlots: [], styles: [CSS_PTR] }, extra || {}),
    null,
    2,
  ) + '\n';
}
// stack/ui selected: DS-BUTTON (v3) is declared at v2 by src/button/button.tsx and at v1 by src/old/legacy.ts (two
// debt components); DS-CARD (v2) is current. The components directory is the default.
function uiRepo(extra) {
  return Object.assign(
    {
      '.claude/instructions.yml': LAYERS_UI,
      [SAMPLE_PTR]: 'export const s = 1;\n',
      [CSS_PTR]: ':root {}\n',
      'src/button/button.tsx': '// implements DS-BUTTON@2\nexport const Button = 1;\n',
      'src/old/legacy.ts': '/* implements DS-BUTTON@1 */\nexport const Legacy = 1;\n',
      'src/card/card.tsx': '// implements DS-CARD@2\nexport const Card = 1;\n',
    },
    ent('DS-BUTTON', 3),
    ent('DS-CARD', 2),
    extra || {},
  );
}
function cleanUiRepo(extra) {
  return uiRepo(Object.assign({ 'src/button/button.tsx': '// implements DS-BUTTON@3\n', 'src/old/legacy.ts': '// implements DS-BUTTON@3\n' }, extra || {}));
}
function useRepo(files, otherRefFiles) {
  for (const k of Object.keys(refFiles)) delete refFiles[k];
  failPaths.clear();
  failTreeDirs.clear();
  refFiles[DEFAULT_BRANCH] = files;
  if (otherRefFiles) refFiles.feature = otherRefFiles;
}

// ---------------------------------------------------------------------------
// B. work_item_get
// ---------------------------------------------------------------------------
async function getCases() {
  useRepo(uiRepo());
  resetItems();
  seed(100, 'Task', ['kind::feature', 'status::backlog', REPO_LABEL], descriptionWith({}));
  seed(101, 'Task', ['kind::feature', 'status::backlog', REPO_LABEL], descriptionWith({ uiElements: [] }));
  seed(102, 'Task', ['kind::feature', 'status::backlog', REPO_LABEL], descriptionWith({ uiElements: ['DS-CARD', 'DS-BUTTON'], facts: ['F-1'] }));
  seed(103, 'Issue', ['kind::feature', 'issue::backlog', REPO_LABEL], descriptionWith({}));
  seed(104, 'Task', ['kind::feature', 'status::backlog', REPO_LABEL], 'Old body.\n\ndepends-on: none\n');
  seed(105, 'Task', ['kind::feature', 'status::backlog', REPO_LABEL], descriptionWith({}) + '\n\n```kekrop-ui-elements/1\n[7]\n```');

  const absent = jsonOf(await workItemGet.handler({ iid: 100 }));
  assertTrue('B-absent-is-null', absent.uiElements === null && Object.prototype.hasOwnProperty.call(absent, 'uiElements'), JSON.stringify(absent.uiElements));
  assertEq('B-explicit-empty-is-empty-list', jsonOf(await workItemGet.handler({ iid: 101 })).uiElements, []);
  const list = jsonOf(await workItemGet.handler({ iid: 102 }));
  assertEq('B-list-in-order', list.uiElements, ['DS-CARD', 'DS-BUTTON']);
  assertEq('B-list-beside-facts', list.facts, ['F-1']);
  assertEq('B-list-leaves-body-alone', list.description.english, 'Body of the item.');
  const issue = jsonOf(await workItemGet.handler({ iid: 103 }));
  assertTrue('B-issue-has-no-uiElements-key', !Object.prototype.hasOwnProperty.call(issue, 'uiElements'), JSON.stringify(issue));
  assertEq('B-legacy-task-absent-is-null', jsonOf(await workItemGet.handler({ iid: 104 })).uiElements, null);
  const broken = jsonOf(await workItemGet.handler({ iid: 105 }));
  assertTrue('B-unreadable-block-is-null-with-error', broken.uiElements === null && /not valid|failed validation/.test(broken.uiElementsError || ''), JSON.stringify(broken));
}

// ---------------------------------------------------------------------------
// C. work_item_update / work_item_create
// ---------------------------------------------------------------------------
const TASK_BODY = 'Task body.\n\n## Done when\n\n- done';
const createArgs = (extra) =>
  Object.assign(
    { type: 'Task', title: 'created task', kind: 'feature', status: 'status::backlog', dependsOn: [], summary: TASK_BODY, summaryLanguage: 'en', english: TASK_BODY, noMilestone: true },
    extra || {},
  );

async function writeCases() {
  resetItems();
  useRepo(uiRepo());
  seed(300, 'Task', ['kind::feature', 'status::backlog', REPO_LABEL], descriptionWith({ uiElements: ['DS-CARD'], facts: ['F-1'] }, TASK_BODY));
  const before = items.get(300).description;

  requestLog.length = 0;
  const bad = await workItemUpdate.handler({ iid: 300, uiElements: ['DS-CARD', 'DS-NOPE'] });
  assertTrue('C-unknown-refused', bad.isError === true && /DS-NOPE/.test(textOf(bad)) && /ui-elements-field/.test(textOf(bad)), textOf(bad));
  assertTrue('C-unknown-does-not-name-valid-id', !/"DS-CARD"/.test(textOf(bad)), textOf(bad));
  assertEq('C-unknown-no-write', putsOn(300), 0);
  assertEq('C-unknown-description-untouched', items.get(300).description, before);
  assertTrue('C-palette-read-at-default-branch', rawFileReads().length > 0 && rawFileReads().every((r) => r.ref === DEFAULT_BRANCH), JSON.stringify(rawFileReads()));
  assertTrue('C-palette-file-probed', readPaths().indexOf(passportOf('DS-CARD')) !== -1, JSON.stringify(readPaths()));
  // An ID that is no well-formed element ID names no file and is never put into a path.
  requestLog.length = 0;
  const traversal = await workItemUpdate.handler({ iid: 300, uiElements: ['../../.claude/instructions'] });
  assertTrue('C-malformed-id-refused', traversal.isError === true && /instructions/.test(textOf(traversal)), textOf(traversal));
  assertTrue('C-malformed-id-not-in-a-path', readPaths().every((p) => p.indexOf('..') === -1), JSON.stringify(readPaths()));

  const good = await workItemUpdate.handler({ iid: 300, uiElements: ['DS-CARD', 'DS-BUTTON'] });
  assertTrue('C-valid-ok', good.isError === false, textOf(good));
  assertEq('C-valid-replaces-in-order', jsonOf(good).uiElements, ['DS-CARD', 'DS-BUTTON']);
  assertEq('C-valid-keeps-facts', jsonOf(good).facts, ['F-1']);
  assertEq('C-valid-body-kept', jsonOf(good).description.english, TASK_BODY);
  assertEq('C-valid-single-block', (items.get(300).description.match(/kekrop-ui-elements\/1/g) || []).length, 1);
  assertTrue('C-valid-ui-block-last', items.get(300).description.lastIndexOf('kekrop-facts/1') < items.get(300).description.lastIndexOf('kekrop-ui-elements/1'), items.get(300).description);
  const emptied = await workItemUpdate.handler({ iid: 300, uiElements: [] });
  assertEq('C-empty-is-explicit-empty', jsonOf(emptied).uiElements, []);
  assertEq('C-empty-keeps-facts', jsonOf(emptied).facts, ['F-1']);

  // A Facts write keeps the UI block, and the reverse.
  await workItemUpdate.handler({ iid: 300, uiElements: ['DS-BUTTON'] });
  const factsWrite = await workItemUpdate.handler({ iid: 300, facts: ['F-2', 'F-3'] });
  assertTrue('C-facts-write-ok', factsWrite.isError === false, textOf(factsWrite));
  assertEq('C-facts-write-replaces-facts', jsonOf(factsWrite).facts, ['F-2', 'F-3']);
  assertEq('C-facts-write-keeps-ui', jsonOf(factsWrite).uiElements, ['DS-BUTTON']);
  assertEq('C-facts-write-one-ui-block', (items.get(300).description.match(/kekrop-ui-elements\/1/g) || []).length, 1);
  const bothWrite = await workItemUpdate.handler({ iid: 300, facts: ['F-9'], uiElements: ['DS-CARD'] });
  assertEq('C-both-in-one-call-facts', jsonOf(bothWrite).facts, ['F-9']);
  assertEq('C-both-in-one-call-ui', jsonOf(bothWrite).uiElements, ['DS-CARD']);

  // A description update with the field omitted keeps it (and the Facts); one that gives it replaces it.
  const redescribed = await workItemUpdate.handler({ iid: 300, summary: TASK_BODY, summaryLanguage: 'en', english: TASK_BODY, dependsOn: [] });
  assertTrue('C-description-update-ok', redescribed.isError === false, textOf(redescribed));
  assertEq('C-description-update-keeps-field', jsonOf(redescribed).uiElements, ['DS-CARD']);
  assertEq('C-description-update-keeps-facts', jsonOf(redescribed).facts, ['F-9']);
  const both = await workItemUpdate.handler({ iid: 300, summary: TASK_BODY, summaryLanguage: 'en', english: TASK_BODY, dependsOn: [], uiElements: ['DS-BUTTON'] });
  assertEq('C-description-and-field-replace', jsonOf(both).uiElements, ['DS-BUTTON']);

  // An update that leaves the field untouched makes no layer read, even while the layer is unreadable.
  failPaths.add('.claude/instructions.yml');
  requestLog.length = 0;
  const titleOnly = await workItemUpdate.handler({ iid: 300, title: 'renamed' });
  assertTrue('C-untouched-ok', titleOnly.isError === true ? false : true, textOf(titleOnly));
  assertEq('C-untouched-no-read', rawFileReads().length, 0);
  assertEq('C-untouched-keeps-field', jsonOf(titleOnly).uiElements, ['DS-BUTTON']);
  // A write of the field fails closed when the layer state cannot be read.
  const closed = await workItemUpdate.handler({ iid: 300, uiElements: ['DS-CARD'] });
  assertTrue('C-layer-line-500-fails-closed', closed.isError === true && /ui-elements-field/.test(textOf(closed)) && /could not be read/.test(textOf(closed)), textOf(closed));
  failPaths.clear();
  failPaths.add('.claude/ui-linkage.json');
  const closedCfg = await workItemUpdate.handler({ iid: 300, uiElements: ['DS-CARD'] });
  assertTrue('C-config-500-fails-closed', closedCfg.isError === true && /could not be read/.test(textOf(closedCfg)), textOf(closedCfg));
  failPaths.clear();
  failPaths.add(passportOf('DS-CARD'));
  const closedFile = await workItemUpdate.handler({ iid: 300, uiElements: ['DS-CARD'] });
  assertTrue('C-palette-file-500-fails-closed', closedFile.isError === true && /could not be read/.test(textOf(closedFile)), textOf(closedFile));
  failPaths.clear();

  // The palette is the base elements and the blocks the entity folders hold, wherever they lie (UI-ENT-1, UI-ENT-3): a
  // block of a feature counts like a base element, and a passport that is no passport of its folder does not.
  const featureBlock = { 'src/features/shop/blocks/ds-panel/design/ds-panel.json': spec('DS-PANEL', 1, 'block') };
  useRepo(uiRepo(Object.assign({
    // not a passport: the file is not named after its folder
    'src/ui/base/controls/ds-stray/design/other.json': spec('DS-STRAY', 1),
    // not a passport: its level is not the level of its path
    'src/ui/base/controls/ds-wrong/design/ds-wrong.json': spec('DS-WRONG', 1, 'block'),
    // not a passport: the folder is no entity folder
    'src/misc/ds-loose/design/ds-loose.json': spec('DS-LOOSE', 1),
    // not a passport: under node_modules
    'node_modules/pkg/src/ui/base/controls/ds-vendored/design/ds-vendored.json': spec('DS-VENDORED', 1),
    // not a passport: the design folder of the root is the global design directory
    'design/design.json': spec('DS-GLOBAL', 1),
  }, featureBlock)));
  const custom = await workItemUpdate.handler({ iid: 300, uiElements: ['DS-PANEL', 'DS-CARD'] });
  assertTrue('C-block-of-a-feature-and-base-element-accepted', custom.isError === false, textOf(custom));
  for (const absent of ['DS-STRAY', 'DS-WRONG', 'DS-LOOSE', 'DS-VENDORED', 'DS-GLOBAL']) {
    const miss = await workItemUpdate.handler({ iid: 300, uiElements: [absent] });
    assertTrue('C-no-element-without-a-passport-of-its-folder-' + absent, miss.isError === true && new RegExp(absent).test(textOf(miss)), textOf(miss));
  }

  // An Issue never carries the field.
  useRepo(uiRepo());
  seed(301, 'Issue', ['kind::feature', 'issue::backlog', REPO_LABEL], descriptionWith({}));
  const issueUpdate = await workItemUpdate.handler({ iid: 301, uiElements: ['DS-CARD'] });
  assertTrue('C-issue-update-refused', issueUpdate.isError === true && /Issue/.test(textOf(issueUpdate)) && /ui-elements-field/.test(textOf(issueUpdate)), textOf(issueUpdate));
  assertEq('C-issue-update-no-write', putsOn(301), 0);

  // ---- work_item_create
  const sizeBefore = items.size;
  const createBad = await workItemCreate.handler(createArgs({ uiElements: ['DS-CARD', 'DS-NOPE'] }));
  assertTrue('C-create-unknown-refused', createBad.isError === true && /DS-NOPE/.test(textOf(createBad)) && /ui-elements-field/.test(textOf(createBad)), textOf(createBad));
  assertEq('C-create-unknown-creates-nothing', items.size, sizeBefore);
  const createGood = await workItemCreate.handler(createArgs({ uiElements: ['DS-BUTTON', 'DS-CARD'], facts: ['F-1'] }));
  assertTrue('C-create-valid-created', createGood.isError === false, textOf(createGood));
  assertEq('C-create-valid-carries-field', jsonOf(createGood).uiElements, ['DS-BUTTON', 'DS-CARD']);
  assertEq('C-create-valid-carries-facts', jsonOf(createGood).facts, ['F-1']);
  const createEmpty = await workItemCreate.handler(createArgs({ uiElements: [] }));
  assertEq('C-create-empty-is-explicit-empty', jsonOf(createEmpty).uiElements, []);
  const createNone = await workItemCreate.handler(createArgs({}));
  assertTrue('C-create-omitted-is-absent', jsonOf(createNone).uiElements === null, JSON.stringify(jsonOf(createNone).uiElements));
  const sizeIssue = items.size;
  const createIssue = await workItemCreate.handler(
    createArgs({ type: 'Issue', status: 'issue::backlog', english: 'Create body.', summary: 'Create body.', uiElements: ['DS-CARD'] }),
  );
  assertTrue('C-create-issue-refused', createIssue.isError === true && /ui-elements-field/.test(textOf(createIssue)), textOf(createIssue));
  assertEq('C-create-issue-creates-nothing', items.size, sizeIssue);
  failPaths.add('.claude/instructions.yml');
  const sizeClosed = items.size;
  const createClosed = await workItemCreate.handler(createArgs({ uiElements: ['DS-CARD'] }));
  assertTrue('C-create-layer-line-500-fails-closed', createClosed.isError === true && /could not be read/.test(textOf(createClosed)), textOf(createClosed));
  assertEq('C-create-layer-line-500-creates-nothing', items.size, sizeClosed);
  failPaths.clear();

  // ---- stack/ui not selected: any ID is accepted, and nothing but the layer line is read
  for (const [label, files] of [
    ['layer-absent', { '.claude/instructions.yml': LAYERS_NO_UI, [passportOf('DS-CARD')]: spec('DS-CARD', 2) }],
    ['no-instructions-file', {}],
    ['stack-ui-web-is-not-stack-ui', { '.claude/instructions.yml': '# layers: core,tooling,stack/ui-web\n' }],
  ]) {
    useRepo(files);
    requestLog.length = 0;
    const loose = await workItemUpdate.handler({ iid: 300, uiElements: ['ANYTHING-1'] });
    assertTrue('C-' + label + '-accepts-any-id', loose.isError === false, textOf(loose));
    assertEq('C-' + label + '-reads-only-the-layer-line', readPaths(), ['.claude/instructions.yml']);
    assertEq('C-' + label + '-no-tree-read', treeReads().length, 0);
    const looseCreate = await workItemCreate.handler(createArgs({ uiElements: ['ANYTHING-2'] }));
    assertTrue('C-' + label + '-create-accepts-any-id', looseCreate.isError === false, textOf(looseCreate));
  }
}

// ---------------------------------------------------------------------------
// D. item_close on a Task
// ---------------------------------------------------------------------------
async function closeTask(iid) {
  injectFinalReport(iid);
  requestLog.length = 0;
  const res = await itemClose.handler({ iid });
  return { iid, res, text: textOf(res), puts: putsOn(iid), anyPuts: anyPut() };
}
function expectRefused(label, r, caseName, needles) {
  assertTrue(label + '-refused', r.res.isError === true, r.text);
  if (caseName) assertTrue(label + '-names-case', new RegExp('"case":"' + caseName + '"').test(r.text), r.text);
  for (const n of needles || []) assertTrue(label + '-names-' + n, r.text.indexOf(n) !== -1, r.text);
  assertEq(label + '-no-write-at-all', r.anyPuts, 0);
  assertTrue(label + '-still-open', items.get(r.iid).state === 'opened' && items.get(r.iid).labels.has('status::review'), '');
}
function expectClosed(label, r) {
  assertTrue(label + '-ok', r.res.isError === false, r.text);
  assertTrue(label + '-closed', items.get(r.iid).state === 'closed' && !items.get(r.iid).labels.has('status::review'), '');
  assertEq(label + '-one-coupled-put', r.puts, 1);
}

async function closeCases() {
  // ---- MCP-WI-32: a design Task and a debt element no other open Task names
  resetItems();
  useRepo(uiRepo());
  seedTask(700, 'design', undefined);
  const uncovered = await closeTask(700);
  expectRefused('D-design-uncovered', uncovered, 'design-debt-uncovered', ['DS-BUTTON', 'src/button/button.tsx', 'src/old/legacy.ts', 'catch-up Task', 'uiElements']);
  assertTrue('D-design-uncovered-does-not-name-current-element', uncovered.text.indexOf('DS-CARD') === -1, uncovered.text);
  assertTrue('D-design-uncovered-says-how-to-fix', /work_item_create/.test(uncovered.text) && /close this Task again/.test(uncovered.text), uncovered.text);
  assertTrue('D-everything-read-at-default-branch', rawFileReads().length > 0 && rawFileReads().concat(treeReads()).every((r) => r.ref === DEFAULT_BRANCH), JSON.stringify(rawFileReads()));

  // another OPEN Task names it -> allowed
  seedTask(701, 'feature', ['DS-BUTTON']);
  expectClosed('D-design-covered-by-open-task', await closeTask(700));

  // the closing Task itself does not count
  resetItems();
  seedTask(702, 'design', ['DS-BUTTON']);
  expectRefused('D-closing-task-itself-does-not-count', await closeTask(702), 'design-debt-uncovered', ['DS-BUTTON']);

  // a CLOSED Task naming it does not count, an Issue is not a Task, an unreadable block names nothing
  resetItems();
  seedTask(703, 'design', undefined);
  seedTask(704, 'feature', ['DS-BUTTON'], 'closed');
  seed(705, 'Issue', ['kind::feature', 'issue::backlog', REPO_LABEL], descriptionWith({}) + '\n\n```kekrop-ui-elements/1\n["DS-BUTTON"]\n```');
  seed(706, 'Task', ['kind::feature', 'status::backlog', REPO_LABEL], descriptionWith({}) + '\n\n```kekrop-ui-elements/1\n[7]\n```');
  expectRefused('D-closed-task-does-not-count', await closeTask(703), 'design-debt-uncovered', ['DS-BUTTON']);
  items.get(704).state = 'opened';
  expectClosed('D-reopened-task-counts', await closeTask(703));

  // two debt elements, one covered: the other is listed alone
  resetItems();
  useRepo(uiRepo({ 'src/card/card.tsx': '// implements DS-CARD@1\n' }));
  seedTask(710, 'design', undefined);
  seedTask(711, 'feature', ['DS-BUTTON']);
  const oneLeft = await closeTask(710);
  expectRefused('D-one-covered-one-not', oneLeft, 'design-debt-uncovered', ['DS-CARD', 'src/card/card.tsx']);
  assertTrue('D-one-covered-one-not-omits-covered', oneLeft.text.indexOf('DS-BUTTON') === -1, oneLeft.text);
  seedTask(712, 'chore', ['DS-CARD']);
  expectClosed('D-both-covered', await closeTask(710));

  // a design Task with no debt closes; so does a Task of another kind with debt on the branch
  resetItems();
  useRepo(cleanUiRepo());
  seedTask(713, 'design', undefined);
  expectClosed('D-design-no-debt', await closeTask(713));
  useRepo(uiRepo());
  seedTask(714, 'feature', undefined);
  const noFieldReads = await closeTask(714);
  expectClosed('D-other-kind-with-debt-on-branch', noFieldReads);
  assertEq('D-other-kind-without-field-reads-only-the-layer-line', readPaths(), ['.claude/instructions.yml']);
  assertEq('D-other-kind-without-field-no-tree-read', treeReads().length, 0);
  seedTask(715, 'feature', []);
  expectClosed('D-empty-field-not-subject', await closeTask(715));

  // ---- MCP-WI-33: a Task naming elements while one is still a debt element
  resetItems();
  useRepo(uiRepo());
  seedTask(720, 'feature', ['DS-BUTTON', 'DS-CARD']);
  const still = await closeTask(720);
  expectRefused('D-named-still-debt', still, 'named-element-still-debt', ['DS-BUTTON', 'src/button/button.tsx', 'src/old/legacy.ts', 'work_item_update']);
  assertTrue('D-named-still-debt-does-not-name-clean-element', still.text.indexOf('DS-CARD') === -1, still.text);
  assertTrue('D-named-still-debt-says-the-fix', /current version/.test(still.text), still.text);
  // one component is brought up, the other is still behind
  refFiles[DEFAULT_BRANCH]['src/button/button.tsx'] = '// implements DS-BUTTON@3\n';
  const partly = await closeTask(720);
  expectRefused('D-one-component-still-behind', partly, 'named-element-still-debt', ['src/old/legacy.ts']);
  assertTrue('D-one-component-still-behind-omits-fixed', partly.text.indexOf('src/button/button.tsx') === -1, partly.text);
  refFiles[DEFAULT_BRANCH]['src/old/legacy.ts'] = '// implements DS-BUTTON@3\n';
  expectClosed('D-named-clean-closes', await closeTask(720));

  // an element debt that the Task does not name does not block it; one removed from the palette does not block
  resetItems();
  useRepo(uiRepo());
  seedTask(721, 'feature', ['DS-CARD']);
  expectClosed('D-unnamed-debt-does-not-block', await closeTask(721));
  seedTask(722, 'feature', ['DS-GONE']);
  expectClosed('D-element-no-longer-in-palette-does-not-block', await closeTask(722));
  // the same rule for a design Task that names an element: it is checked by MCP-WI-32 first, then by MCP-WI-33
  seedTask(723, 'feature', ['DS-BUTTON']);
  seedTask(724, 'design', ['DS-BUTTON']);
  expectRefused('D-design-naming-debt-element-checked-by-33', await closeTask(724), 'named-element-still-debt', ['DS-BUTTON']);
  refFiles[DEFAULT_BRANCH]['src/button/button.tsx'] = '// implements DS-BUTTON@3\n';
  refFiles[DEFAULT_BRANCH]['src/old/legacy.ts'] = '// implements DS-BUTTON@3\n';
  expectClosed('D-design-naming-clean-element-closes', await closeTask(724));

  // an unreadable stored block cannot say what the Task names: refused, never read as "names nothing"
  resetItems();
  useRepo(uiRepo());
  seed(725, 'Task', ['kind::feature', 'status::review', REPO_LABEL], descriptionWith({}) + '\n\n```kekrop-ui-elements/1\n[7]\n```');
  const unreadable = await closeTask(725);
  expectRefused('D-unreadable-block', unreadable, 'unreadable', ['work_item_update']);
  assertTrue(
    'D-unreadable-block-refusal-wording',
    unreadable.text.indexOf("Task #725 cannot be closed: stack/ui is selected and the Task's UI-elements field is unreadable (") !== -1 &&
      unreadable.text.indexOf('); set it with work_item_update (uiElements: the palette element IDs the Task brings up to date, or [])') !== -1,
    unreadable.text,
  );
  // whatever the kind, and before the checks of the two debt refusals
  seed(726, 'Task', ['kind::design', 'status::review', REPO_LABEL], descriptionWith({}) + '\n\n```kekrop-ui-elements/1\n[7]\n```');
  expectRefused('D-unreadable-block-design-task-first', await closeTask(726), 'unreadable', ['work_item_update']);
  // without stack/ui the stored block is not examined at close
  useRepo(uiRepo({ '.claude/instructions.yml': LAYERS_NO_UI }));
  const unexamined = await closeTask(725);
  expectClosed('D-unreadable-block-ignored-without-stack-ui', unexamined);
  assertEq('D-unreadable-block-ignored-without-stack-ui-reads-only-the-layer-line', readPaths(), ['.claude/instructions.yml']);

  // ---- the debt is the default branch's, never another ref's
  resetItems();
  useRepo(cleanUiRepo(), uiRepo());
  seedTask(730, 'design', undefined);
  expectClosed('D-debt-only-on-another-ref-does-not-count', await closeTask(730));
  seedTask(731, 'feature', ['DS-BUTTON']);
  expectClosed('D-clean-on-default-branch-closes-named', await closeTask(731));
  resetItems();
  useRepo(uiRepo(), cleanUiRepo());
  seedTask(732, 'design', undefined);
  expectRefused('D-clean-only-on-another-ref-does-not-hide', await closeTask(732), 'design-debt-uncovered', ['DS-BUTTON']);

  // ---- the linkage config decides what is read
  resetItems();
  useRepo(
    uiRepo({
      '.claude/ui-linkage.json': JSON.stringify({ components: ['app', 'lib'] }),
      [passportOf('DS-BUTTON')]: spec('DS-BUTTON', 4),
      'app/x.tsx': '// implements DS-BUTTON@3\n',
      'lib/y.ts': '// implements DS-BUTTON@4\n',
    }),
  );
  seedTask(740, 'design', undefined);
  const custom = await closeTask(740);
  expectRefused('D-custom-config', custom, 'design-debt-uncovered', ['DS-BUTTON', 'app/x.tsx']);
  assertTrue('D-custom-config-does-not-scan-default-src', custom.text.indexOf('src/button') === -1 && custom.text.indexOf('lib/y.ts') === -1, custom.text);
  resetItems();
  useRepo(uiRepo({ '.claude/ui-linkage.json': '{ not json' }));
  seedTask(741, 'design', undefined);
  const badCfg = await closeTask(741);
  expectRefused('D-invalid-config-fails-closed', badCfg, null, ['could not be read']);
  useRepo(uiRepo({ '.claude/ui-linkage.json': JSON.stringify({ palete: 'x' }) }));
  expectRefused('D-unknown-config-key-fails-closed', await closeTask(741), null, ['could not be read']);

  // ---- MCP-WI-34: without stack/ui nothing is checked and nothing is read
  for (const [label, files] of [
    ['layer-absent', uiRepo({ '.claude/instructions.yml': LAYERS_NO_UI })],
    ['no-instructions-file', (() => { const f = uiRepo(); delete f['.claude/instructions.yml']; return f; })()],
    ['stack-ui-web-only', uiRepo({ '.claude/instructions.yml': '# layers: core,tooling,stack/ui-web,stack/angular\n' })],
  ]) {
    resetItems();
    useRepo(files);
    seedTask(750, 'design', undefined);
    const design = await closeTask(750);
    expectClosed('D-' + label + '-design-unaffected', design);
    assertEq('D-' + label + '-design-reads-only-the-layer-line', readPaths(), ['.claude/instructions.yml']);
    assertEq('D-' + label + '-design-no-tree-read', treeReads().length, 0);
    seedTask(751, 'feature', ['DS-BUTTON']);
    expectClosed('D-' + label + '-named-unaffected', await closeTask(751));
  }

  // ---- a read that fails other than with a 404 fails closed, and writes nothing
  const failCases = [
    ['layer-line', () => failPaths.add('.claude/instructions.yml')],
    ['linkage-config', () => failPaths.add('.claude/ui-linkage.json')],
    ['palette-spec', () => failPaths.add(passportOf('DS-CARD'))],
    ['component-source', () => failPaths.add('src/card/card.tsx')],
    ['sample-pointer', () => failPaths.add(SAMPLE_PTR)],
    ['tree-listing', () => failTreeDirs.add('.')],
  ];
  for (const [label, arm] of failCases) {
    resetItems();
    useRepo(uiRepo());
    arm();
    seedTask(760, 'design', undefined);
    seedTask(761, 'feature', ['DS-BUTTON']);
    const designFail = await closeTask(760);
    expectRefused('D-fail-' + label + '-design', designFail, null, ['could not be read']);
    const namedFail = await closeTask(761);
    expectRefused('D-fail-' + label + '-named', namedFail, null, ['could not be read']);
  }
  // a tree with no entity and an absent components directory are empty, not failures
  resetItems();
  useRepo({ '.claude/instructions.yml': LAYERS_UI });
  seedTask(762, 'design', undefined);
  expectClosed('D-empty-palette-and-components-closes', await closeTask(762));

  // ---- the parent sweep of a Task close is unaffected: a refused Task leaves its parent alone
  resetItems();
  useRepo(uiRepo());
  seed(770, 'Issue', ['kind::feature', 'issue::backlog', REPO_LABEL], descriptionWith({}));
  seed(771, 'Task', ['kind::design', 'status::review', REPO_LABEL], descriptionWith({}), 770);
  expectRefused('D-refused-task-leaves-parent-open', await closeTask(771), 'design-debt-uncovered', ['DS-BUTTON']);
  assertTrue('D-refused-task-parent-open', items.get(770).state === 'opened', '');
}

// ---------------------------------------------------------------------------
// E. one fixture set, both readers: the server's debt lines equal `ui-linkage.cjs check`
// ---------------------------------------------------------------------------
const SPEC_BAD_VERSION = spec('DS-BAD', 1).replace('"version": 1', '"version": "1"');
const FIXTURES = {
  basic: uiRepo(),
  clean: cleanUiRepo(),
  // UI-STP-5, UI-STR-18: a layout block has an empty builtFrom and is still an element, so its stale declaration is a debt
  'layout-block': Object.assign(uiRepo(), {
    [passportOf('DS-STACK', 'block')]: JSON.stringify(Object.assign(JSON.parse(spec('DS-STACK', 2, 'block')), { builtFrom: [] }), null, 2) + '\n',
    'src/stack/stack.tsx': '// implements DS-STACK@1\nexport const Stack = 1;\n',
  }),
  'edge-versions': Object.assign(uiRepo(), {
    [passportOf('DS-BUTTON')]: spec('DS-BUTTON', 12),
    'src/a.tsx': [
      '// implements DS-BUTTON@11',
      '// implements DS-BUTTON@11.',
      '/* implements DS-BUTTON@3 */',
      ' * implements DS-CARD@1,',
      '// implements DS-CARD@2.1',
      '// implements DS-CARD@03',
      '// implements DS-BUTTON@13',
      'export class X implements DS-CARD@1 {}',
      '// implements DS-UNKNOWN@1',
      '// implements DS-BUTTON@99999999999999999999',
      '// implements DS-BUTTON@0',
      '// implements DS-CARD@',
      '',
    ].join('\n'),
    'src/b.spec.tsx': '// implements DS-BUTTON@1\n',
    'src/c.stories.ts': '// implements DS-BUTTON@1\n',
    'src/node_modules/pkg/index.ts': '// implements DS-BUTTON@1\n',
    'src/deep/er/d.js': '// implements DS-BUTTON@2\n',
    'src/e.vue': '// implements DS-BUTTON@1\n',
    'src/f.d.ts': '// implements DS-CARD@1\n',
    'src/g.jsx': '// implements DS-CARD@1\n',
    'src/crlf.ts': '// implements DS-BUTTON@4\r\n// implements DS-BUTTON@5\r\n',
  }),
  'malformed-specs': Object.assign(uiRepo(), {
    [passportOf('DS-BAD')]: SPEC_BAD_VERSION,
    [passportOf('DS-NOPTR')]: spec('DS-NOPTR', 4).replace(CSS_PTR, 'design/shared/missing.css'),
    // two passports carrying one ID are both malformed (UI-PAL-1)
    [passportOf('DS-OTHER')]: spec('DS-OTHER', 2),
    'src/ui/base/controls/ds-twin/design/ds-twin.json': spec('DS-OTHER', 2),
    'src/ui/base/controls/ds-other/design/readme.txt': 'not a passport\n',
    'src/ui/base/controls/ds-nested/design/sub/ds-nested.json': spec('DS-NESTED', 5),
    [passportOf('DS-BOM')]: '﻿' + spec('DS-BOM', 3),
    // a level that is not the level of its path
    'src/ui/base/controls/ds-lvl/design/ds-lvl.json': spec('DS-LVL', 3, 'block'),
    // a block of a feature is an element like any other
    'src/features/shop/blocks/ds-fb/design/ds-fb.json': spec('DS-FB', 6, 'block'),
    // not entity folders: the root design folder, node_modules, a folder of no shape
    'design/design.json': spec('DS-GLOBAL', 1),
    'node_modules/pkg/src/ui/base/controls/ds-nm/design/ds-nm.json': spec('DS-NM', 1),
    'src/misc/ds-loose/design/ds-loose.json': spec('DS-LOOSE', 1),
    'src/m.ts': ['// implements DS-BAD@0', '// implements DS-NOPTR@1', '// implements DS-OTHER@1', '// implements DS-NESTED@1', '// implements DS-BOM@1', '// implements DS-LVL@1', '// implements DS-FB@2', '// implements DS-GLOBAL@0', '// implements DS-NM@0', '// implements DS-LOOSE@0', ''].join('\n'),
  }),
  'custom-config': Object.assign(uiRepo(), {
    '.claude/ui-linkage.json': JSON.stringify({ components: ['app', 'lib'], requireAllImplemented: true, tsconfig: 'tsconfig.json' }),
    'tsconfig.json': '{}\n',
    // the elements are blocks of a feature here, in no default place
    'src/features/shop/blocks/ds-button/design/ds-button.json': spec('DS-BUTTON', 4, 'block'),
    'src/features/shop/blocks/ds-card/design/ds-card.json': spec('DS-CARD', 2, 'block'),
    'app/x.tsx': '// implements DS-BUTTON@3\n',
    'lib/y.ts': '// implements DS-BUTTON@4\n// implements DS-CARD@1\n',
  }),
  'root-components': Object.assign(uiRepo(), {
    '.claude/ui-linkage.json': JSON.stringify({ components: ['.'] }),
    'main.ts': '// implements DS-CARD@1\n',
    'node_modules/z/index.js': '// implements DS-CARD@1\n',
    'packages/p/node_modules/q.ts': '// implements DS-CARD@1\n',
  }),
  'defaults-no-config': (() => { const f = uiRepo(); delete f['.claude/ui-linkage.json']; return f; })(),
  'no-palette': { '.claude/instructions.yml': LAYERS_UI, 'src/a.ts': '// implements DS-BUTTON@1\n' },
  // Palette inheritance: DS-FIELD extends DS-BUTTON@2 (older than 3: debt), DS-WIDE extends DS-FIELD@1 (current: none),
  // DS-NEWER pins a newer base (a failure, no debt), DS-NOBASE and DS-BADPIN print no debt either.
  extends: Object.assign(uiRepo(), {
    [passportOf('DS-FIELD')]: extending('DS-FIELD', 1, 'DS-BUTTON@2'),
    [passportOf('DS-WIDE')]: extending('DS-WIDE', 1, 'DS-FIELD@1'),
    [passportOf('DS-NEWER')]: extending('DS-NEWER', 1, 'DS-BUTTON@9'),
    [passportOf('DS-NOBASE')]: extending('DS-NOBASE', 1, 'DS-NOPE@1'),
    [passportOf('DS-BADPIN')]: extending('DS-BADPIN', 1, 'DS-BUTTON@2.0'),
    [passportOf('DS-LOOPA')]: extending('DS-LOOPA', 1, 'DS-LOOPB@1'),
    [passportOf('DS-LOOPB')]: extending('DS-LOOPB', 2, 'DS-LOOPA@1'),
    // a block extending a base element is across levels: a finding of the script, no debt
    [passportOf('DS-CROSS', 'block')]: JSON.stringify({ level: 'block', id: 'DS-CROSS', version: 1, extends: 'DS-BUTTON@1', builtFrom: ['DS-BUTTON'], sizes: [], variants: [], states: [], events: [], textSlots: [], styles: [CSS_PTR] }),
    'src/button/button.tsx': '// implements DS-BUTTON@3\nexport const Button = 1;\n',
    'src/old/legacy.ts': '/* implements DS-BUTTON@1 */\nexport const Legacy = 1;\n',
  }),
  // UI-PAL-13, UI-PAL-15, UI-PAL-16: the optional `base` is judged by the script and the server alike wherever the server can resolve it. A valid
  // one leaves the element (and its DEBT line); a `base` that is no name, or names an undeclared state of an element with no `extends`, makes
  // the passport malformed for both (no element, no DEBT line).
  'base-key': Object.assign(uiRepo(), {
    [passportOf('DS-BKOK')]: specWith('DS-BKOK', 2, { base: 'default' }),
    [passportOf('DS-BKNUM')]: specWith('DS-BKNUM', 2, { base: 3 }),
    [passportOf('DS-BKNAME')]: specWith('DS-BKNAME', 2, { base: 'Bad Name' }),
    [passportOf('DS-BKMISS')]: specWith('DS-BKMISS', 2, { base: 'nope' }),
    [passportOf('DS-BKEXT')]: extending('DS-BKEXT', 1, 'DS-BUTTON@2', { base: 'default' }),
    [passportOf('DS-BKEXTNUM')]: extending('DS-BKEXTNUM', 1, 'DS-BUTTON@2', { base: ['default'] }),
    'src/bk.ts': '// implements DS-BKOK@1\n// implements DS-BKNUM@1\n// implements DS-BKNAME@1\n// implements DS-BKMISS@1\n',
  }),
  // UI-PAL-22, UI-PAL-23, UI-PAL-25: the optional `dropStates` is judged by the script and the server alike as far as the own spec tells. A valid
  // list (or an empty one) leaves the element and its DEBT line; a list on an element with no `extends`, a value that is no array of state names,
  // a repeated name, `default`, and a name that the own `states` declare make the passport malformed for both (no element, no DEBT line).
  'drop-states-key': Object.assign(uiRepo(), {
    [passportOf('DS-DSBASE')]: specWith('DS-DSBASE', 2, { base: 'default', states: [{ name: 'default', sample: SAMPLE_PTR }, { name: 'hover', sample: SAMPLE_PTR }] }),
    [passportOf('DS-DSOK')]: extending('DS-DSOK', 1, 'DS-DSBASE@1', { dropStates: ['hover'] }),
    [passportOf('DS-DSEMPTY')]: extending('DS-DSEMPTY', 1, 'DS-DSBASE@1', { dropStates: [] }),
    [passportOf('DS-DSNOEXT')]: specWith('DS-DSNOEXT', 2, { dropStates: ['hover'] }),
    [passportOf('DS-DSNOEXTEMPTY')]: specWith('DS-DSNOEXTEMPTY', 2, { dropStates: [] }),
    [passportOf('DS-DSSTR')]: extending('DS-DSSTR', 1, 'DS-DSBASE@1', { dropStates: 'hover' }),
    [passportOf('DS-DSNUM')]: extending('DS-DSNUM', 1, 'DS-DSBASE@1', { dropStates: [1] }),
    [passportOf('DS-DSNAME')]: extending('DS-DSNAME', 1, 'DS-DSBASE@1', { dropStates: ['Hover'] }),
    [passportOf('DS-DSDUP')]: extending('DS-DSDUP', 1, 'DS-DSBASE@1', { dropStates: ['hover', 'hover'] }),
    [passportOf('DS-DSDEF')]: extending('DS-DSDEF', 1, 'DS-DSBASE@1', { dropStates: ['default'] }),
    [passportOf('DS-DSOWN')]: extending('DS-DSOWN', 1, 'DS-DSBASE@1', { dropStates: ['hover'], states: [{ name: 'hover', sample: SAMPLE_PTR }] }),
    'src/ds.ts': '// implements DS-DSNOEXT@1\n// implements DS-DSNOEXTEMPTY@1\n',
  }),
  // UI-PAL-31, UI-PAL-32, UI-PAL-33: `emulatesFocus` is judged by the script and the server alike: any value but `true` is malformed in every
  // spec, and the key on every state is malformed in a spec without `extends`.
  'emulates-focus-key': Object.assign(uiRepo(), {
    [passportOf('DS-EFOK')]: specWith('DS-EFOK', 2, { states: [{ name: 'default', sample: SAMPLE_PTR }, { name: 'focus', sample: SAMPLE_PTR, emulatesFocus: true }] }),
    [passportOf('DS-EFFALSE')]: specWith('DS-EFFALSE', 2, { states: [{ name: 'default', sample: SAMPLE_PTR }, { name: 'focus', sample: SAMPLE_PTR, emulatesFocus: false }] }),
    [passportOf('DS-EFALL')]: specWith('DS-EFALL', 2, { states: [{ name: 'focus', sample: SAMPLE_PTR, emulatesFocus: true }] }),
    [passportOf('DS-EFEXT')]: extending('DS-EFEXT', 1, 'DS-BUTTON@2', { states: [{ name: 'focus', sample: SAMPLE_PTR, emulatesFocus: true }] }),
    [passportOf('DS-EFEXTSTR')]: extending('DS-EFEXTSTR', 1, 'DS-BUTTON@2', { states: [{ name: 'focus', sample: SAMPLE_PTR, emulatesFocus: 'true' }] }),
    'src/ef.ts': '// implements DS-EFOK@1\n// implements DS-EFFALSE@1\n// implements DS-EFALL@1\n',
  }),
  'duplicate-declarations': Object.assign(uiRepo(), {
    'src/dup.ts': '// implements DS-BUTTON@1\n// implements DS-BUTTON@1\n// implements DS-BUTTON@2\n',
  }),
};

// Writes a fixture tree to disk. A { symlink: target } entry becomes a real symlink; returns false when the platform
// refuses to create one (an unprivileged Windows account), so the caller can fall back to the tree without the link.
function writeTree(dir, files) {
  let linksMade = true;
  for (const [rel, text] of Object.entries(files)) {
    const abs = path.join(dir, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    if (typeof text === 'object') {
      try {
        fs.symlinkSync(text.symlink, abs);
      } catch (e) {
        linksMade = false;
      }
    } else {
      fs.writeFileSync(abs, text, 'utf8');
    }
  }
  return linksMade;
}
function withoutLinks(files) {
  // A link the walk would not see is dropped; a pointer link that stays in the repository is a plain file instead.
  const out = {};
  for (const [k, v] of Object.entries(files)) {
    if (typeof v !== 'object') out[k] = v;
    else if (v.copyOnFallback !== undefined) out[k] = v.copyOnFallback;
  }
  return out;
}
function runScript(dir) {
  const run = childProcess.spawnSync(process.execPath, [linkageScript, '--root', dir, 'check'], { encoding: 'utf8' });
  return { status: run.status, stderr: run.stderr, debt: run.stdout.split('\n').filter((l) => l.startsWith('DEBT ')) };
}

// MCP-WI-35: a symlink (tree mode 120000) is skipped by the component scan, as the script's directory walk skips it.
// 'src/link.ts' would declare DS-CARD@1 a second time if it were read; a symlink pointer that stays inside the
// repository is no difference at all.
const SYMLINK_FIXTURES = {
  'component-symlink': Object.assign(uiRepo(), {
    'src/real.ts': '// implements DS-CARD@1\n',
    'src/link.ts': { symlink: 'real.ts' },
  }),
  'pointer-symlink-inside': Object.assign(uiRepo(), {
    'design/shared/real.css': ':root {}\n',
    [CSS_PTR]: { symlink: 'real.css', copyOnFallback: ':root {}\n' },
  }),
};

async function sharedFixtureCases() {
  const { client } = ctxLib.getClient();
  for (const [name, files] of Object.entries(FIXTURES)) {
    const dir = path.join(workDir, 'fixture-' + name);
    writeTree(dir, files);
    const run = runScript(dir);
    assertTrue('E-' + name + '-script-ran', run.status === 0 || run.status === 1, 'exit ' + run.status + ' ' + run.stderr);
    const expected = run.debt;
    useRepo(files);
    const got = (await uiGuard.readDebt(client, PROJECT_ID, DEFAULT_BRANCH)).map((d) => d.line);
    assertEq('E-' + name + '-debt-lines-equal-the-script', got, expected);
    if (name === 'basic') assertEq('E-basic-has-two-debt-lines', expected.length, 2);
    if (name === 'layout-block') assertTrue('UI-STP-5 UI-STR-18 E-layout-block-is-an-element-with-a-debt', expected.some((l) => l.indexOf('DS-STACK') !== -1), JSON.stringify(expected));
    if (name === 'extends') {
      assertTrue('MCP-WI-40 E-extends-debt-line-of-the-derived-element', expected.some((l) => l.indexOf(passportOf('DS-FIELD') + ': DS-FIELD extends DS-BUTTON@2, current version is 3') !== -1), JSON.stringify(expected));
      assertEq('MCP-WI-40 E-extends-only-the-older-pins-are-debts', expected.filter((l) => l.indexOf(' extends ') !== -1).length, 2);
    }
    if (name === 'edge-versions') assertTrue('E-edge-versions-has-debt', expected.length >= 6, JSON.stringify(expected));
    if (name === 'base-key') {
      const named = (id) => expected.some((l) => new RegExp(': ' + id + '[@ ]').test(l));
      assertTrue('UI-PAL-13 UI-PAL-16 E-base-key-a-valid-base-leaves-the-element-and-its-debt', named('DS-BKOK') && named('DS-BKEXT'), JSON.stringify(expected));
      assertTrue('UI-PAL-13 UI-PAL-16 E-base-key-a-base-that-is-no-name-is-malformed-for-both', !named('DS-BKNUM') && !named('DS-BKNAME') && !named('DS-BKEXTNUM'), JSON.stringify(expected));
      assertTrue('UI-PAL-15 UI-PAL-16 E-base-key-a-base-naming-an-undeclared-state-is-malformed-for-both-where-there-is-no-extends', !named('DS-BKMISS'), JSON.stringify(expected));
    }
    if (name === 'emulates-focus-key') {
      const named = (id) => expected.some((l) => new RegExp(': ' + id + '[@ ]').test(l));
      assertTrue('UI-PAL-31 UI-PAL-33 E-emulates-focus-a-valid-key-leaves-the-element-and-its-debt', named('DS-EFOK') && named('DS-EFEXT'), JSON.stringify(expected));
      for (const id of ['DS-EFFALSE', 'DS-EFALL', 'DS-EFEXTSTR']) {
        assertTrue('UI-PAL-32 UI-PAL-33 E-emulates-focus-' + id + '-is-malformed-for-both', !named(id), JSON.stringify(expected));
      }
    }
    if (name === 'drop-states-key') {
      const named = (id) => expected.some((l) => new RegExp(': ' + id + '[@ ]').test(l));
      assertTrue('UI-PAL-22 UI-PAL-25 E-drop-states-key-a-valid-list-and-an-empty-one-leave-the-element-and-its-debt', named('DS-DSOK') && named('DS-DSEMPTY'), JSON.stringify(expected));
      for (const id of ['DS-DSNOEXT', 'DS-DSNOEXTEMPTY', 'DS-DSSTR', 'DS-DSNUM', 'DS-DSNAME', 'DS-DSDUP', 'DS-DSDEF', 'DS-DSOWN']) {
        assertTrue('UI-PAL-23 UI-PAL-25 E-drop-states-key-' + id + '-is-malformed-for-both', !named(id), JSON.stringify(expected));
      }
    }
  }

  // ---- UI-PAL-25, MCP-WI-35: the two places where the server cannot reach the script's verdict on `dropStates`. A name that is the resolved base state
  // or that no resolved state of the extended element has needs the resolution of `extends`, which the server (it reads one passport) never does: the
  // script calls the passport MALFORMED and the server reads the element for its debt.
  {
    const base = specWith('DS-DSBASE', 2, { base: 'hover', states: [{ name: 'default', sample: SAMPLE_PTR }, { name: 'hover', sample: SAMPLE_PTR }] });
    const files = Object.assign(uiRepo(), {
      [passportOf('DS-DSBASE')]: base,
      [passportOf('DS-DSBS')]: extending('DS-DSBS', 1, 'DS-DSBASE@1', { dropStates: ['hover'] }),
      [passportOf('DS-DSGONE')]: extending('DS-DSGONE', 1, 'DS-DSBASE@1', { dropStates: ['ghost'] }),
      // a base with no `default` whose states are all dropped, with no own states: the resolved states would be empty (UI-PAL-23)
      [passportOf('DS-DSNODEF')]: specWith('DS-DSNODEF', 2, { states: [{ name: 'hover', sample: SAMPLE_PTR }, { name: 'focus', sample: SAMPLE_PTR }] }),
      [passportOf('DS-DSEMPTYRES')]: extending('DS-DSEMPTYRES', 1, 'DS-DSNODEF@1', { dropStates: ['hover', 'focus'] }),
    });
    const dir = path.join(workDir, 'fixture-drop-states-unresolved');
    writeTree(dir, files);
    const out = childProcess.spawnSync(process.execPath, [linkageScript, '--root', dir, 'check'], { encoding: 'utf8' }).stdout;
    assertTrue('UI-PAL-23 UI-PAL-25 MCP-WI-35 E-drop-states-unresolved-the-script-calls-the-base-state-and-the-unknown-name-and-the-empty-result-malformed', out.indexOf('MALFORMED ' + passportOf('DS-DSBS')) !== -1 && out.indexOf('MALFORMED ' + passportOf('DS-DSGONE')) !== -1 && out.indexOf('MALFORMED ' + passportOf('DS-DSEMPTYRES')) !== -1 && out.indexOf('DS-DSEMPTYRES extends') === -1 && out.indexOf('DS-DSBS extends') === -1 && out.indexOf('DS-DSGONE extends') === -1, out);
    useRepo(files);
    const got = (await uiGuard.readDebt(client, PROJECT_ID, DEFAULT_BRANCH)).map((d) => d.line);
    assertTrue('UI-PAL-25 MCP-WI-35 E-drop-states-unresolved-the-server-reads-all-three-elements-for-their-debt', got.some((l) => l.indexOf('DS-DSBS extends DS-DSBASE@1') !== -1) && got.some((l) => l.indexOf('DS-DSGONE extends DS-DSBASE@1') !== -1) && got.some((l) => l.indexOf('DS-DSEMPTYRES extends DS-DSNODEF@1') !== -1), JSON.stringify(got));
  }

  // ---- UI-PAL-33, MCP-WI-35: a spec with `extends` whose resolved states all carry `emulatesFocus` is malformed for the script, and the server,
  // which does not resolve `extends`, reads the element.
  {
    const files = Object.assign(uiRepo(), {
      [passportOf('DS-EFGONE')]: extending('DS-EFGONE', 1, 'DS-BUTTON@2', { states: [{ name: 'default', sample: SAMPLE_PTR, emulatesFocus: true }] }),
    });
    const dir = path.join(workDir, 'fixture-emulates-focus-unresolved');
    writeTree(dir, files);
    const out = childProcess.spawnSync(process.execPath, [linkageScript, '--root', dir, 'check'], { encoding: 'utf8' }).stdout;
    assertTrue('UI-PAL-32 MCP-WI-35 E-emulates-focus-unresolved-the-script-calls-it-malformed', out.indexOf('MALFORMED ' + passportOf('DS-EFGONE')) !== -1, out);
    useRepo(files);
    const got = (await uiGuard.readDebt(client, PROJECT_ID, DEFAULT_BRANCH)).map((d) => d.line);
    assertTrue('UI-PAL-33 MCP-WI-35 E-emulates-focus-unresolved-the-server-reads-the-element', got.some((l) => l.indexOf('DS-EFGONE extends DS-BUTTON@2') !== -1), JSON.stringify(got));
  }

  // ---- UI-PAL-16, MCP-WI-35: the one place where the server cannot reach the script's verdict on `base`. An element with `extends` may name an
  // inherited state, which the server (it reads one passport, never resolves `extends`) cannot see: it never calls such a spec malformed, so a
  // `base` that names no state of the resolved element is MALFORMED for the script and an element with its debt for the server.
  {
    const files = Object.assign(uiRepo(), { [passportOf('DS-BKGONE')]: extending('DS-BKGONE', 1, 'DS-BUTTON@2', { base: 'nope' }) });
    const dir = path.join(workDir, 'fixture-base-key-unresolved');
    writeTree(dir, files);
    const out = childProcess.spawnSync(process.execPath, [linkageScript, '--root', dir, 'check'], { encoding: 'utf8' }).stdout;
    assertTrue('UI-PAL-15 UI-PAL-16 MCP-WI-35 E-base-unresolved-the-script-calls-it-malformed', out.indexOf('MALFORMED ' + passportOf('DS-BKGONE')) !== -1 && out.indexOf('DS-BKGONE extends') === -1, out);
    useRepo(files);
    const got = (await uiGuard.readDebt(client, PROJECT_ID, DEFAULT_BRANCH)).map((d) => d.line);
    assertTrue('UI-PAL-16 MCP-WI-35 E-base-unresolved-the-server-reads-the-element-for-its-debt', got.some((l) => l.indexOf('DS-BKGONE extends DS-BUTTON@2') !== -1), JSON.stringify(got));
  }

  // ---- MCP-WI-35, point 1: symlinks. The script's side needs a real symlink; where the platform cannot make one the
  // script runs on the tree without the link, which is what its walk sees anyway.
  for (const [name, files] of Object.entries(SYMLINK_FIXTURES)) {
    const dir = path.join(workDir, 'fixture-' + name);
    const made = writeTree(dir, files);
    if (!made) writeTree(dir + '-nolink', withoutLinks(files));
    const run = runScript(made ? dir : dir + '-nolink');
    assertTrue('E-' + name + '-script-ran', run.status === 0 || run.status === 1, 'exit ' + run.status + ' ' + run.stderr);
    useRepo(files);
    const got = (await uiGuard.readDebt(client, PROJECT_ID, DEFAULT_BRANCH)).map((d) => d.line);
    assertEq('E-' + name + '-debt-lines-equal-the-script', got, run.debt);
    assertTrue('E-' + name + '-has-debt', run.debt.length >= 2, JSON.stringify(run.debt));
    if (name === 'component-symlink') {
      assertTrue('E-component-symlink-link-not-read', got.every((l) => l.indexOf('src/link.ts') === -1), JSON.stringify(got));
      assertTrue('E-component-symlink-target-read', got.some((l) => l.indexOf('src/real.ts') !== -1), JSON.stringify(got));
    }
  }
  // A symlink pointer that LEAVES the repository: the script calls every spec using it malformed (no element, no
  // debt); the server cannot see where a link leads and reads the specs as elements. This is the stated difference.
  {
    const files = Object.assign(uiRepo(), { [CSS_PTR]: { symlink: '../../../outside.css' } });
    const dir = path.join(workDir, 'fixture-pointer-symlink-outside');
    fs.writeFileSync(path.join(workDir, 'outside.css'), ':root {}\n', 'utf8');
    const made = writeTree(dir, files);
    useRepo(files);
    const got = (await uiGuard.readDebt(client, PROJECT_ID, DEFAULT_BRANCH)).map((d) => d.line);
    assertEq('E-pointer-symlink-outside-server-reads-the-elements', got.length, 2);
    if (made) assertEq('E-pointer-symlink-outside-script-calls-the-specs-malformed', runScript(dir).debt, []);
  }

  // ---- MCP-WI-35, point 2: a linkage config the script rejects with a usage error (exit 2, no DEBT line) fails closed
  // on the server, which refuses the read instead of reading "no debt".
  const badConfigs = [
    ['not-json', '{ nope'],
    ['unknown-key', JSON.stringify({ palete: 'x' })],
    ['old-palette-key', JSON.stringify({ palette: 'design/palette' })],
    ['old-palette-key-outside-repo', JSON.stringify({ palette: '../x' })],
    ['components-not-array', JSON.stringify({ components: 'src' })],
    ['require-all-not-boolean', JSON.stringify({ requireAllImplemented: 'yes' })],
    ['screen-styles-not-string', JSON.stringify({ screenStyles: 3 })],
    ['old-screen-styles-key', JSON.stringify({ screenStyles: 'design/style/screens' })],
  ];
  for (const [label, cfg] of badConfigs) {
    const files = uiRepo({ '.claude/ui-linkage.json': cfg });
    const dir = path.join(workDir, 'fixture-badcfg-' + label);
    writeTree(dir, files);
    const run = runScript(dir);
    assertEq('E-badcfg-' + label + '-script-exits-2', run.status, 2);
    assertEq('E-badcfg-' + label + '-script-prints-no-debt', run.debt, []);
    useRepo(files);
    let threw = null;
    try {
      await uiGuard.readDebt(client, PROJECT_ID, DEFAULT_BRANCH);
    } catch (e) {
      threw = e;
    }
    assertTrue('E-badcfg-' + label + '-server-refuses-the-read', threw !== null && /ui-linkage\.json/.test(threw.message), String(threw));
  }
}

// ---------------------------------------------------------------------------
// F. MCP-WI-41: a default branch that holds a directory of the old layout is refused, never read as an empty palette
// ---------------------------------------------------------------------------
async function oldLayoutCases() {
  const MIGRATION = 'Migrating from the old layout';
  const { client } = ctxLib.getClient();
  const oldDirs = {
    'design/palette/DS-OLD.json': '{}\n',
    'design/samples/old.html': '<p></p>\n',
    'design/style/screens/home.css': '/* old */\n',
    'src/features/orders/pages/list/list.ts': 'export const p = 1;\n',
    'src/features/orders/components/row/row.ts': 'export const c = 1;\n',
    'src/ui/inputs/text-field/text-field.ts': 'export const t = 1;\n',
  };
  const dirList = ['design/palette', 'design/samples', 'design/style/screens', 'src/features/orders/components', 'src/features/orders/pages', 'src/ui/inputs'];

  // ---- the write of the UI-elements field (MCP-WI-30)
  resetItems();
  useRepo(uiRepo(oldDirs));
  seed(800, 'Task', ['kind::feature', 'status::backlog', REPO_LABEL], descriptionWith({ uiElements: ['DS-CARD'] }, TASK_BODY));
  const before = items.get(800).description;
  const refused = await workItemUpdate.handler({ iid: 800, uiElements: ['DS-CARD'] });
  assertTrue('F-write-refused-although-the-element-exists', refused.isError === true && /ui-elements-field/.test(textOf(refused)), textOf(refused));
  for (const d of dirList) assertTrue('F-write-names-' + d, textOf(refused).indexOf(d) !== -1, textOf(refused));
  assertTrue('F-write-names-the-migration-section', textOf(refused).indexOf(MIGRATION) !== -1 && textOf(refused).indexOf('stack/ui/README.md') !== -1, textOf(refused));
  assertEq('F-write-no-put', putsOn(800), 0);
  assertEq('F-write-description-untouched', items.get(800).description, before);
  const sizeBefore = items.size;
  const createRefused = await workItemCreate.handler(createArgs({ uiElements: ['DS-CARD'] }));
  assertTrue('F-create-refused', createRefused.isError === true && textOf(createRefused).indexOf(MIGRATION) !== -1 && textOf(createRefused).indexOf('design/palette') !== -1, textOf(createRefused));
  assertEq('F-create-creates-nothing', items.size, sizeBefore);

  // one directory is enough, and it is named alone; the refusal never reads a passport, so it is no empty-palette answer
  for (const [label, file, dir] of [
    ['design-palette', 'design/palette/x.json', 'design/palette'],
    ['design-samples', 'design/samples/x.html', 'design/samples'],
    ['design-style-screens', 'design/style/screens/x.css', 'design/style/screens'],
    ['feature-pages', 'src/features/a/pages/x.ts', 'src/features/a/pages'],
    ['feature-components', 'src/features/a/components/x.ts', 'src/features/a/components'],
    ['ui-group-folder', 'src/ui/forms/x.ts', 'src/ui/forms'],
  ]) {
    useRepo(uiRepo({ [file]: 'x\n' }));
    const one = await workItemUpdate.handler({ iid: 800, uiElements: ['DS-CARD'] });
    assertTrue('F-write-' + label + '-refused', one.isError === true && textOf(one).indexOf(dir) !== -1 && textOf(one).indexOf(MIGRATION) !== -1, textOf(one));
    for (const other of dirList) if (other !== dir) assertTrue('F-write-' + label + '-names-no-other-directory-' + other, textOf(one).indexOf(other) === -1, textOf(one));
  }

  // the places of the new layout that look like old directories are none: base/ and blocks/ under src/ui, the
  // design/samples folder of an entity, a design/palette file (not a directory)
  useRepo(uiRepo({
    'src/ui/base/controls/ds-card/design/samples/default.html': '<p></p>\n',
    'src/ui/blocks/forms/x/x.ts': 'x\n',
    'src/ui/index.ts': 'export {};\n',
    'design/palette': 'a file, not a directory\n',
    'src/features/a/screens/home/design/samples/default.html': '<p></p>\n',
  }));
  const fine = await workItemUpdate.handler({ iid: 800, uiElements: ['DS-CARD'] });
  assertTrue('F-write-new-layout-places-are-no-old-directory', fine.isError === false, textOf(fine));

  // the tree of another ref never counts
  useRepo(uiRepo(), uiRepo(oldDirs));
  const otherRef = await workItemUpdate.handler({ iid: 800, uiElements: ['DS-CARD'] });
  assertTrue('F-write-old-layout-on-another-ref-does-not-count', otherRef.isError === false, textOf(otherRef));

  // without stack/ui nothing is looked up, so nothing is refused (MCP-WI-41 last sentence)
  useRepo(uiRepo(Object.assign({ '.claude/instructions.yml': LAYERS_NO_UI }, oldDirs)));
  requestLog.length = 0;
  const off = await workItemUpdate.handler({ iid: 800, uiElements: ['ANYTHING-1'] });
  assertTrue('F-write-without-stack-ui-accepts', off.isError === false, textOf(off));
  assertEq('F-write-without-stack-ui-reads-only-the-layer-line', readPaths(), ['.claude/instructions.yml']);
  assertEq('F-write-without-stack-ui-no-tree-read', treeReads().length, 0);

  // ---- the close of a Task (MCP-WI-31): a design Task and a Task naming elements, both
  resetItems();
  useRepo(cleanUiRepo(oldDirs));
  seedTask(810, 'design', undefined);
  const designRefused = await closeTask(810);
  expectRefused('F-close-design-task', designRefused, null, ['design/palette', 'src/ui/inputs', MIGRATION, 'stack/ui/README.md']);
  seedTask(811, 'feature', ['DS-CARD']);
  expectRefused('F-close-task-naming-an-element', await closeTask(811), null, ['design/style/screens', MIGRATION]);
  seedTask(812, 'feature', undefined);
  expectClosed('F-close-task-with-no-field-is-no-subject', await closeTask(812));
  // the old layout gone, the same Tasks close
  useRepo(cleanUiRepo());
  expectClosed('F-close-design-task-after-the-migration', await closeTask(810));
  expectClosed('F-close-named-task-after-the-migration', await closeTask(811));
  // without stack/ui the close reads nothing
  resetItems();
  useRepo(uiRepo(Object.assign({ '.claude/instructions.yml': LAYERS_NO_UI }, oldDirs)));
  seedTask(813, 'design', undefined);
  expectClosed('F-close-without-stack-ui-is-unaffected', await closeTask(813));
  assertEq('F-close-without-stack-ui-reads-only-the-layer-line', readPaths(), ['.claude/instructions.yml']);

  // ---- both readers on one tree: the script exits 2 with the same directories, the server throws naming them
  {
    const files = uiRepo(oldDirs);
    const dir = path.join(workDir, 'fixture-old-layout');
    writeTree(dir, files);
    const run = runScript(dir);
    assertEq('F-script-exits-2-on-the-old-layout', run.status, 2);
    assertEq('F-script-prints-no-debt-on-the-old-layout', run.debt, []);
    for (const d of dirList) assertTrue('F-script-names-' + d, run.stderr.indexOf(d) !== -1, run.stderr);
    assertTrue('F-script-names-the-migration-section', run.stderr.indexOf(MIGRATION) !== -1, run.stderr);
    useRepo(files);
    let threw = null;
    try {
      await uiGuard.readDebt(client, PROJECT_ID, DEFAULT_BRANCH);
    } catch (e) {
      threw = e;
    }
    assertTrue('F-server-refuses-the-read', threw !== null && threw.dirs !== undefined, String(threw));
    assertEq('F-server-names-the-same-directories', threw && threw.dirs, dirList);
  }
}

// ---------------------------------------------------------------------------
// G. MCP-WI-31 / MCP-WI-41 on a repository of more than 2000 tree entries: the default branch's tree is read to its end
// with the keyset walk, not cut by the offset reader's 20-page bound (2000 rows)
// ---------------------------------------------------------------------------
async function largeTreeCases() {
  const { client } = ctxLib.getClient();
  // 2300 blobs in 23 folders: 2323 recursive rows before any fixture file, all of them sorted before `src/`
  const bulk = {};
  for (let i = 0; i < 2300; i += 1) bulk['docs/bulk' + String(i % 23).padStart(2, '0') + '/note' + String(i).padStart(4, '0') + '.txt'] = 'x\n';
  const rowsOf = (files) => treeEntries(files, null, true).length;
  assertTrue('G-fixture-is-over-the-offset-bound', rowsOf(Object.assign({}, bulk, uiRepo())) > 2000, String(rowsOf(bulk)));

  // the debt read sees the files that lie behind the 2000th row, and reads the tree by keyset pages
  useRepo(Object.assign({}, bulk, uiRepo()));
  requestLog.length = 0;
  const debt = await uiGuard.readDebt(client, PROJECT_ID, DEFAULT_BRANCH);
  assertEq('G-debt-lines-behind-the-2000th-row', debt.map((d) => d.line), [
    'DEBT src/button/button.tsx: DS-BUTTON@2 declared, current version is 3',
    'DEBT src/old/legacy.ts: DS-BUTTON@1 declared, current version is 3',
  ]);
  const reads = treeReads();
  assertTrue('G-tree-read-in-more-than-one-page', reads.length > 20, String(reads.length));
  assertTrue('G-every-tree-page-is-a-keyset-page', reads.every((r) => r.query.pagination === 'keyset' && r.query.recursive === 'true'), JSON.stringify(reads[0] && reads[0].query));

  // item_close: a design Task, a Task naming an element and a Task with an empty field, on a clean large repository
  resetItems();
  useRepo(Object.assign({}, bulk, cleanUiRepo()));
  seedTask(900, 'design', undefined);
  expectClosed('G-close-design-task', await closeTask(900));
  seedTask(901, 'feature', ['DS-CARD']);
  expectClosed('G-close-task-naming-an-element', await closeTask(901));
  seedTask(902, 'feature', []);
  expectClosed('G-close-task-with-an-empty-field', await closeTask(902));

  // the debt still refuses a Task naming the element, from behind the 2000th row
  useRepo(Object.assign({}, bulk, uiRepo()));
  seedTask(903, 'feature', ['DS-BUTTON']);
  expectRefused('G-close-named-element-still-debt', await closeTask(903), 'named-element-still-debt', ['DS-BUTTON', 'src/button/button.tsx']);

  // MCP-WI-41: an old-layout directory that only the last pages hold is still found
  useRepo(Object.assign({}, bulk, cleanUiRepo({ 'src/ui/inputs/text-field/text-field.ts': 'export const t = 1;\n' })));
  seedTask(904, 'design', undefined);
  expectRefused('G-close-old-layout-behind-the-2000th-row', await closeTask(904), null, ['src/ui/inputs', 'Migrating from the old layout']);

  // a genuine read failure of the tree still refuses (MCP-WI-31)
  useRepo(Object.assign({}, bulk, cleanUiRepo()));
  failTreeDirs.add('.');
  seedTask(905, 'design', undefined);
  const failed = await closeTask(905);
  expectRefused('G-close-failed-tree-read', failed, null, ['failedRead']);
  failTreeDirs.clear();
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

  const configPath = path.join(workDir, 'ui-stale-close-project-config.json');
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
  ctxLib.loadAndCacheProjectConfig();

  await getCases();
  await writeCases();
  await closeCases();
  await oldLayoutCases();
  await largeTreeCases();
  await sharedFixtureCases();

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-ui-stale-close.test.sh cases passed (the kekrop-ui-elements/1 block round-trips in order after ' +
      'the Facts block with absent null and explicit empty told apart, each block surviving a write of the other; ' +
      'work_item_get returns the field for a Task and none for an Issue; work_item_create / work_item_update validate ' +
      'every ID against the default branch\'s palette when stack/ui is selected, fail closed, refuse an Issue; ' +
      'item_close refuses a design Task while a debt element has no other open Task, and a Task naming an element that ' +
      'is still debt, allows both once covered or clean, leaves a project without stack/ui alone, and fails closed on ' +
      'every failed read; the server\'s debt lines equal ui-linkage.cjs check on one fixture set)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
  server.close();
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" LINKAGE="$LINKAGE" node "$RUNNER"
