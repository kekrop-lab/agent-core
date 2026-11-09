#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the PER-ENTRY narrowing of `validateTokenSplitPresence`
# (`tooling/mcp-gitlab/tools/lib/report-schema.cjs`, agent-core Task #541,
# suggestion 2 of Issue #537's own measured finding). Before this Task the
# check collapsed a WHOLE `dispatches[]` array to one boolean via
# `list.every(...)`: ONE measured entry silenced every OTHER entry's
# silently-empty split, with no refusal, no reason and no trace — 39
# already-finalized reports on this project alone are in exactly that
# state, agent-core Task #509 the cleanest specimen this file reproduces
# byte-for-byte (four dispatches: seq 1 all-null, seq 2-4 measured,
# `tokensUnavailable: null`, closed anyway).
#
# Deliberately at the repository ROOT, outside every vendored layer — this
# file is never added to .claude/instructions.yml and the drift manifest
# does not grow. Picked up by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# touches neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Self-contained: NO real network call and NO real GitLab token for the
# UNIT-level cases (1-3), which call `validateTokenSplitPresence`/
# `validateFinalizedCompleteness` directly, as plain pure functions — no
# stub server needed to prove a refusal/acceptance decision that depends on
# nothing but its own arguments. Cases 4-5 add the END-TO-END proof the
# Task's own "Done when" explicitly asks for ("finalizes cleanly", a
# close-time fact, not merely a unit-level one): a stub HTTP server (the
# same loopback recipe tests/mcp-gitlab-item-close-report-gate.test.sh
# already uses) drives the REAL `item_close` handler against an injected
# report note reproducing #509's exact shape, then again once repaired.
# Invoked directly under `node`/`sh`, never through the harness's own MCP
# tool dispatch (TOOL-HOOKRT-6 — a live MCP server process
# caches its tool modules at startup, so exercising the CHANGE this way
# would silently prove nothing about code edited after that process last
# started).
#
# Scenarios:
#   1. #509's exact shape (4 entries, seq 1 all-null, seq 2-4 measured,
#      tokensUnavailable: null) is REFUSED, naming seq 1 specifically — the
#      defect this Task closes: one measured entry no longer silences
#      another's silent emptiness.
#   2. The identical shape, but with a non-empty "tokensUnavailable" reason
#      recorded on the report (the shape report_finalize, Task #540, writes
#      unconditionally whenever it cannot resolve a split itself) — ACCEPTED
#      outright: closing must not become harder than #540 already made it.
#   3. The empty-`dispatches[]` carve-out is UNCHANGED — a pure tracker
#      chore, never dispatched to an execution role, still needs no reason
#      at all, proven by calling the function, never merely read off the
#      code.
#   4. End-to-end: `item_close` REFUSES a Task whose finalized report
#      reproduces #509's shape, naming both "task-report-incomplete" and the
#      offending seq, with NO mutation attempted (no PUT sent).
#   5. End-to-end: the identical report, repaired with a closed-set
#      "tokensUnavailable" reason, closes the Task normally.
#   6. (agent-core Task #550) The LEGACY SCALAR-ONLY shape — a real "tokens"
#      grand total, the five-way split never recorded — is treated exactly
#      like an all-null entry: REFUSED with no reason recorded, ACCEPTED
#      once one is, and named specifically (never silenced) when it sits
#      beside an ordinary measured entry.
#
# Usage: sh tests/mcp-gitlab-report-token-split-per-entry-gate.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-token-split-per-entry-gate-test.$$)"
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-split-per-entry-gate-1234567890\n', 'utf8');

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

const { validateTokenSplitPresence, validateFinalizedCompleteness, renderReportComment } = loadTool(
  path.join('lib', 'report-schema.cjs'),
);

// ---- shared fixture builders: #509's own exact shape ----------------------
const NULL_SPLIT = { input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null };
const MEASURED_SPLIT = { input: 100, output: 50, cache_read: 10, cache_write: 5, cache_write_1h: 2, tokens: 165 };
// The legacy scalar-only shape (agent-core Task #550, Issue #537): a real
// "tokens" grand total with the five-way split never recorded, the exact
// shape 37 already-closed entries on two sibling projects carry, all of
// them permanently unrecoverable (tools/lib/token-split-completeness.cjs's
// own isLegacyScalarOnly header).
const LEGACY_SCALAR_SPLIT = { input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: 165 };

function dispatchEntry(seq, split) {
  return Object.assign(
    {
      seq,
      role: 'coder',
      kind: seq === 1 ? 'initial' : 'rework',
      model: { family: 'sonnet', id: 'claude-sonnet-5' },
      started: '2026-01-01T00:00:00.000Z',
      ended: '2026-01-01T00:05:00.000Z',
    },
    split,
  );
}

// Task #509's own reported shape: 4 dispatches, seq 1 all-null, seq 2-4
// measured, tokensUnavailable: null.
function task509Dispatches() {
  return [dispatchEntry(1, NULL_SPLIT), dispatchEntry(2, MEASURED_SPLIT), dispatchEntry(3, MEASURED_SPLIT), dispatchEntry(4, MEASURED_SPLIT)];
}

// ===== Case 1: #509's exact shape, no reason -> REFUSED, naming seq 1 =====
const case1 = validateTokenSplitPresence(task509Dispatches(), null);
assertTrue('case1-refused', case1.ok === false, JSON.stringify(case1));
assertEq('case1-rule', case1.rule, 'token-split-unmeasured');
assertTrue('case1-names-seq-1', Array.isArray(case1.seqs) && case1.seqs.length === 1 && case1.seqs[0] === 1, JSON.stringify(case1));
assertTrue('case1-message-names-seq', /seq.*\[1\]/.test(case1.reason), case1.reason);

// ===== Case 2: identical shape, closed-set reason recorded -> ACCEPTED ====
const case2 = validateTokenSplitPresence(task509Dispatches(), 'dispatch-interrupted-unreadable');
assertTrue('case2-accepted', case2.ok === true, JSON.stringify(case2));

// ===== Case 3: empty dispatches[] carve-out is unchanged ===================
const case3 = validateTokenSplitPresence([], null);
assertTrue('case3-empty-dispatches-ok', case3.ok === true, JSON.stringify(case3));

// A fully-measured report (no unmeasured entries at all) still needs no
// reason -- the ordinary, already-mined case, unaffected by the narrowing.
const case3b = validateTokenSplitPresence([dispatchEntry(1, MEASURED_SPLIT)], null);
assertTrue('case3b-fully-measured-ok', case3b.ok === true, JSON.stringify(case3b));

// A report that is fully unmeasured (the pre-#541 "every" case) with no
// reason is still refused -- the narrowing must not have loosened this
// original, already-covered case.
const case3c = validateTokenSplitPresence([dispatchEntry(1, NULL_SPLIT)], null);
assertTrue('case3c-fully-unmeasured-still-refused', case3c.ok === false, JSON.stringify(case3c));

// ===== Case 3d/3e (agent-core Task #550): the LEGACY SCALAR-ONLY shape ====
// Before Task #550 this exact shape (a real "tokens" total, all five raw
// fields null) read as "measured" here -- the gate's own "all six fields
// null" test is false the instant "tokens" is non-null -- so a report
// carrying only this shape closed silently, with no reason ever demanded
// and no tool able to record one. "THE LEGACY SCALAR-ONLY DECISION" in this
// function's own header treats it exactly like an all-null entry instead.
const case3d = validateTokenSplitPresence([dispatchEntry(1, LEGACY_SCALAR_SPLIT)], null);
assertTrue('case3d-legacy-scalar-only-refused', case3d.ok === false, JSON.stringify(case3d));
assertEq('case3d-rule', case3d.rule, 'token-split-unmeasured');
assertTrue('case3d-names-seq-1', Array.isArray(case3d.seqs) && case3d.seqs.length === 1 && case3d.seqs[0] === 1, JSON.stringify(case3d));

// The identical shape, with the same recorded-reason escape a fully-null
// entry already has -- accepted, never a harder-to-close special case.
const case3e = validateTokenSplitPresence([dispatchEntry(1, LEGACY_SCALAR_SPLIT)], 'dispatch-interrupted-unreadable');
assertTrue('case3e-legacy-scalar-only-with-reason-accepted', case3e.ok === true, JSON.stringify(case3e));

// A legacy scalar-only entry sitting BESIDE an ordinary measured one, no
// reason recorded -- still refused, naming only the offending seq (the
// per-entry discipline #541 already established, now extended to this
// shape too).
const case3f = validateTokenSplitPresence([dispatchEntry(1, LEGACY_SCALAR_SPLIT), dispatchEntry(2, MEASURED_SPLIT)], null);
assertTrue('case3f-mixed-legacy-scalar-refused', case3f.ok === false, JSON.stringify(case3f));
assertTrue('case3f-names-seq-1-only', Array.isArray(case3f.seqs) && case3f.seqs.length === 1 && case3f.seqs[0] === 1, JSON.stringify(case3f));

// ===== validateFinalizedCompleteness itself, not only the inner check =====
function baseReport(overrides) {
  return Object.assign(
    {
      schema: 'kekrop-task-report/1',
      task: 509,
      issue: null,
      branch: 'task/509-x',
      mr: 900509,
      route: ['impl'],
      timing: { created: '2026-01-01T00:00:00.000Z' },
      pipelines: [],
      code: { commits: 3, files_changed: 3, loc_added: 30, loc_removed: 0, modules: ['tooling'], tests_added: 1 },
      review: null,
      qa: null,
      draft: false,
      adoptionEntryText: 'no adoption entry: test',
      followUpsText: 'no follow-ups',
      tokensUnavailable: null,
    },
    overrides,
  );
}

const brokenReport = baseReport({ dispatches: task509Dispatches() });
const completenessBroken = validateFinalizedCompleteness(brokenReport);
assertTrue('completeness-refuses-509-shape', completenessBroken.ok === false, JSON.stringify(completenessBroken));
assertEq('completeness-refuses-509-shape-rule', completenessBroken.rule, 'token-split-unmeasured');

const repairedReport = baseReport({ dispatches: task509Dispatches(), tokensUnavailable: 'dispatch-interrupted-unreadable' });
const completenessRepaired = validateFinalizedCompleteness(repairedReport);
assertTrue('completeness-accepts-repaired-509-shape', completenessRepaired.ok === true, JSON.stringify(completenessRepaired));

// Task #550: the identical two checks, against the legacy scalar-only shape
// instead of an all-null one.
const brokenLegacyScalarReport = baseReport({ dispatches: [dispatchEntry(1, LEGACY_SCALAR_SPLIT)] });
const completenessBrokenLegacyScalar = validateFinalizedCompleteness(brokenLegacyScalarReport);
assertTrue(
  'completeness-refuses-legacy-scalar-only',
  completenessBrokenLegacyScalar.ok === false,
  JSON.stringify(completenessBrokenLegacyScalar),
);
assertEq('completeness-refuses-legacy-scalar-only-rule', completenessBrokenLegacyScalar.rule, 'token-split-unmeasured');

const repairedLegacyScalarReport = baseReport({
  dispatches: [dispatchEntry(1, LEGACY_SCALAR_SPLIT)],
  tokensUnavailable: 'dispatch-interrupted-unreadable',
});
const completenessRepairedLegacyScalar = validateFinalizedCompleteness(repairedLegacyScalarReport);
assertTrue(
  'completeness-accepts-repaired-legacy-scalar-only',
  completenessRepairedLegacyScalar.ok === true,
  JSON.stringify(completenessRepairedLegacyScalar),
);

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

// Case 4/5 fixtures: Task #9509 (broken #509 shape) and #9510 (repaired).
seed(9509, 'Task', ['kind::chore', 'status::impl', 'repo::agent-core']);
injectReportNote(9509, baseReport({ task: 9509, branch: 'task/9509-x', dispatches: task509Dispatches() }));

seed(9510, 'Task', ['kind::chore', 'status::impl', 'repo::agent-core']);
injectReportNote(
  9510,
  baseReport({
    task: 9510,
    branch: 'task/9510-x',
    dispatches: task509Dispatches(),
    tokensUnavailable: 'dispatch-interrupted-unreadable',
  }),
);

// Case 6/7 fixtures (agent-core Task #550): Task #9511 (broken, legacy
// scalar-only shape) and #9512 (repaired the same way).
seed(9511, 'Task', ['kind::chore', 'status::impl', 'repo::agent-core']);
injectReportNote(9511, baseReport({ task: 9511, branch: 'task/9511-x', dispatches: [dispatchEntry(1, LEGACY_SCALAR_SPLIT)] }));

seed(9512, 'Task', ['kind::chore', 'status::impl', 'repo::agent-core']);
injectReportNote(
  9512,
  baseReport({
    task: 9512,
    branch: 'task/9512-x',
    dispatches: [dispatchEntry(1, LEGACY_SCALAR_SPLIT)],
    tokensUnavailable: 'dispatch-interrupted-unreadable',
  }),
);

function shapeNode(item) {
  return {
    id: item.gid,
    iid: String(item.iid),
    title: 'fixture #' + item.iid,
    state: item.state === 'closed' ? 'CLOSED' : 'OPEN',
    workItemType: { name: item.type },
    widgets: [{ description: '' }, { labels: { nodes: Array.from(item.labels).map((t) => ({ title: t })) } }, { parent: null, children: { nodes: [] } }],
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

    const notesCollectionMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes$'));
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
  const configPath = path.join(workDir, 'mcp-gitlab-report-token-split-per-entry-gate-project-config.json');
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

  const itemClose = loadTool('item-close.cjs');

  // ===== Case 4: item_close refuses the #509-shaped Task, naming the seq =
  const res4 = await itemClose.handler({ iid: 9509 });
  const res4Text = res4.content[0].text;
  assertTrue('case4-refused', res4.isError === true, res4Text);
  assertTrue('case4-incomplete', /task-report-incomplete/.test(res4Text), res4Text);
  assertTrue('case4-names-token-split-unmeasured', /token-split-unmeasured/.test(res4Text), res4Text);
  assertTrue('case4-names-seq-1', /\[1\]/.test(res4Text), res4Text);
  assertTrue('case4-no-mutation', putRequestsFor(9509).length === 0, JSON.stringify(putRequestsFor(9509)));
  assertTrue('case4-item-still-open', items.get(9509).state === 'opened', JSON.stringify(items.get(9509)));

  // ===== Case 5: the repaired report closes the Task normally ============
  const res5 = await itemClose.handler({ iid: 9510 });
  assertTrue('case5-closes-ok', res5.isError === false, res5.content[0].text);
  assertTrue('case5-item-closed', items.get(9510).state === 'closed', JSON.stringify(items.get(9510)));
  const closePuts9510 = putRequestsFor(9510);
  assertTrue('case5-exactly-one-put', closePuts9510.length === 1, JSON.stringify(closePuts9510));
  assertTrue('case5-put-closes', closePuts9510[0].body.state_event === 'close', JSON.stringify(closePuts9510[0]));

  // ===== Case 6 (Task #550): item_close refuses the legacy scalar-only ===
  // shape the identical way, with no mutation attempted.
  const res6 = await itemClose.handler({ iid: 9511 });
  const res6Text = res6.content[0].text;
  assertTrue('case6-refused', res6.isError === true, res6Text);
  assertTrue('case6-incomplete', /task-report-incomplete/.test(res6Text), res6Text);
  assertTrue('case6-names-token-split-unmeasured', /token-split-unmeasured/.test(res6Text), res6Text);
  assertTrue('case6-names-seq-1', /\[1\]/.test(res6Text), res6Text);
  assertTrue('case6-no-mutation', putRequestsFor(9511).length === 0, JSON.stringify(putRequestsFor(9511)));
  assertTrue('case6-item-still-open', items.get(9511).state === 'opened', JSON.stringify(items.get(9511)));

  // ===== Case 7 (Task #550): the repaired legacy scalar-only report closes
  // the Task normally, exactly like Case 5.
  const res7 = await itemClose.handler({ iid: 9512 });
  assertTrue('case7-closes-ok', res7.isError === false, res7.content[0].text);
  assertTrue('case7-item-closed', items.get(9512).state === 'closed', JSON.stringify(items.get(9512)));
  const closePuts9512 = putRequestsFor(9512);
  assertTrue('case7-exactly-one-put', closePuts9512.length === 1, JSON.stringify(closePuts9512));
  assertTrue('case7-put-closes', closePuts9512[0].body.state_event === 'close', JSON.stringify(closePuts9512[0]));

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-report-token-split-per-entry-gate.test.sh cases passed (validateTokenSplitPresence/' +
      'validateFinalizedCompleteness refuse a dispatches[] array carrying even ONE all-null entry beside a measured ' +
      'one, naming the offending seq, reproducing agent-core Task #509\'s exact shape -- fixed by the #541 narrowing ' +
      'from list.every() to per-entry filtering; the same shape is accepted once "tokensUnavailable" carries a ' +
      'non-empty reason (the shape report_finalize, Task #540, already writes unconditionally); the empty-' +
      'dispatches[] carve-out and the fully-measured/fully-unmeasured original cases are all unchanged; ' +
      'item_close end-to-end refuses the broken shape with no mutation, then closes the repaired one normally; and ' +
      '(Task #550) the legacy scalar-only shape -- a real "tokens" total with no five-way split -- is refused, ' +
      'accepted with a recorded reason, and named specifically when mixed with an ordinary measured entry, the ' +
      'exact same way an all-null entry already is)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
