#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-SCHEMA-13 - followUps is an optional [{iid, shape}] list; omitted stays absent, [] persists
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #575: the structured "followUps" field on the
# kekrop-task-report/1 document — the sibling of the prose "followUpsText"
# that records WHICH tails (core/workflow.md §7's loose-end fork) a Task
# directly produced, as [{iid, shape}], rather than only WHY.
#
# WHAT THIS FILE PROVES, in order:
#   1. the base document schema's own declared shape for "followUps" — an
#      array of {iid, shape} objects, shape restricted to "task"/"issue",
#      additionalProperties:false on each entry — and that "followUps" is
#      NOT in either the base or the finalized-completeness "required" list
#      (additive/optional, the same discipline adoptionEntryText/
#      followUpsText already carry);
#   2. tools/lib/report-schema.cjs's own exported validateFollowUpsValue,
#      called directly as a pure, synchronous unit: a valid non-empty list,
#      an explicit empty list ("no tails" — a real, distinguishable answer),
#      and every named refusal shape (not an array, a non-object entry, an
#      unrecognized key, a non-positive-integer iid, a shape outside the
#      enum);
#   3. report_finalize refuses an invalid "followUps" argument before it
#      ever performs an HTTP call — the real production handler, called
#      directly against an unreachable fake host, exactly the technique
#      tests/mcp-gitlab-report-nullable-followupstext.test.sh's own Case 5
#      already uses;
#   4. an end-to-end round trip through report_open -> report_finalize ->
#      report_get, against a stub GitLab server, proving THREE distinguished
#      shapes survive byte-for-byte: "followUps" omitted at finalize time
#      stays genuinely ABSENT on the persisted report (never coerced to []
#      or to a present null); an explicit "followUps": [] persists as a
#      real, present empty array; a real non-empty list round-trips exactly.
#      Every fixture Task in this file is branch:null/mr:null (a
#      decision-only Task, agent-core Task #517/#490's own already-shipped
#      shape) so mining never needs a pipelines/diffs/compare endpoint at
#      all — the stub server only ever needs to answer notes,
#      resource_label_events and the bare issue resource;
#   5. report_correct_authored_text corrects "followUps" on an
#      already-finalized report exactly like it already corrects
#      "followUpsText" — round-tripped via report_get, recorded into the
#      SAME corrections[] array with a {from, to} pair — and refuses an
#      invalid "followUps" value the identical way report_finalize's own
#      inputSchema-level argument does.
#
# Self-contained: NO real network call and NO real GitLab token. Cases 1-3
# need no stub server at all (pure functions, or a refusal that fires before
# any HTTP call); cases 4-5 drive a minimal stub HTTP server this file
# starts itself, on loopback (127.0.0.1, ephemeral port) — the same recipe
# tests/mcp-gitlab-report.test.sh already uses, trimmed to the handful of
# routes a branch:null/mr:null fixture Task's own mining actually reaches.
#
# Picked up by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Usage: sh tests/mcp-gitlab-report-follow-up-list.test.sh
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
SCHEMA_PATH="$REPO_ROOT/tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
[ -f "$SCHEMA_PATH" ] || { echo "ERROR: schema file not found at $SCHEMA_PATH" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-follow-up-list-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap — sidestepped the same way every sibling mcp-gitlab-*.test.sh
# runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;
const schemaPath = process.env.SCHEMA_PATH;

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

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

const { BASE_SCHEMA, FINALIZED_SCHEMA, validateReportDocument, validateFinalizedReport } = loadTool('lib/report-schema-store.cjs');
const { validateFollowUpsValue, validateAuthoredTextCorrection } = loadTool('lib/report-schema.cjs');

// ===== Case 1: the base schema's OWN declared shape for "followUps" =====
const followUpsSchema = BASE_SCHEMA.properties.followUps;
assertTrue('followUps-type-is-array', followUpsSchema.type === 'array', 'followUps.type = ' + JSON.stringify(followUpsSchema.type));
assertTrue(
  'followUps-items-require-iid-and-shape',
  Array.isArray(followUpsSchema.items.required) &&
    followUpsSchema.items.required.includes('iid') &&
    followUpsSchema.items.required.includes('shape'),
  JSON.stringify(followUpsSchema.items.required),
);
assertTrue('followUps-items-no-stray-keys', followUpsSchema.items.additionalProperties === false, JSON.stringify(followUpsSchema.items));
assertTrue(
  'followUps-shape-enum-is-task-or-issue',
  Array.isArray(followUpsSchema.items.properties.shape.enum) &&
    followUpsSchema.items.properties.shape.enum.length === 2 &&
    followUpsSchema.items.properties.shape.enum.includes('task') &&
    followUpsSchema.items.properties.shape.enum.includes('issue'),
  JSON.stringify(followUpsSchema.items.properties.shape.enum),
);
assertTrue('followUps-not-in-base-required', !BASE_SCHEMA.required.includes('followUps'), JSON.stringify(BASE_SCHEMA.required));
assertTrue('followUps-not-in-finalized-required', !FINALIZED_SCHEMA.required.includes('followUps'), JSON.stringify(FINALIZED_SCHEMA.required));

// A document carrying a real followUps list (alongside an ABSENT branch —
// #517/#490's own already-shipped decision-only shape) validates cleanly
// against both the base and finalized schemas.
const followUpsDoc = {
  schema: 'kekrop-task-report/1',
  task: 575,
  issue: 571,
  branch: null,
  mr: null,
  route: ['status::backlog'],
  timing: { created: '2026-09-08T00:00:00.000Z', closed: '2026-09-08T01:00:00.000Z', stage_seconds: { 'status::backlog': 3600 }, awaiting_answer: { parks: 0, seconds: 0 } },
  dispatches: [],
  review: null,
  qa: null,
  pipelines: [],
  code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 },
  draft: false,
  adoptionEntryText: 'no adoption entry: schema/tooling-only change',
  followUpsText: 'two tails filed: a follow-up Task (#576) and a new Issue (#577)',
  followUps: [
    { iid: 576, shape: 'task' },
    { iid: 577, shape: 'issue' },
  ],
};
const doc1 = validateReportDocument(followUpsDoc);
assertTrue('follow-ups-list-base-schema-ok', doc1.ok === true, JSON.stringify(doc1));
const doc2 = validateFinalizedReport(followUpsDoc);
assertTrue('follow-ups-list-finalized-profile-ok', doc2.ok === true, JSON.stringify(doc2));

// An entry naming the excluded ordinary-child-Task shape is refused by the
// enum outright — proves the schema itself, not merely this file's own
// prose, actually narrows "shape" to the two loose-end kinds that have no
// other structural link back to their origin.
const wrongShapeDoc = Object.assign({}, followUpsDoc, { followUps: [{ iid: 578, shape: 'child' }] });
const doc3 = validateReportDocument(wrongShapeDoc);
assertTrue('follow-ups-entry-wrong-shape-value-refused-by-schema', doc3.ok === false, JSON.stringify(doc3));

// ===== Case 2: validateFollowUpsValue — the pure, synchronous unit =====
const valid1 = validateFollowUpsValue([{ iid: 1, shape: 'task' }, { iid: 2, shape: 'issue' }]);
assertTrue('validate-follow-ups-real-list-ok', valid1.ok === true, JSON.stringify(valid1));

const valid2 = validateFollowUpsValue([]);
assertTrue('validate-follow-ups-empty-list-ok', valid2.ok === true, JSON.stringify(valid2));

const notArray = validateFollowUpsValue('none');
assertTrue('validate-follow-ups-not-array-refused', notArray.ok === false, JSON.stringify(notArray));

const notObjectEntry = validateFollowUpsValue(['#576']);
assertTrue('validate-follow-ups-non-object-entry-refused', notObjectEntry.ok === false, JSON.stringify(notObjectEntry));

const unknownKey = validateFollowUpsValue([{ iid: 1, shape: 'task', note: 'extra' }]);
assertTrue('validate-follow-ups-unknown-key-refused', unknownKey.ok === false && /unrecognized/i.test(unknownKey.reason), JSON.stringify(unknownKey));

const badIid = validateFollowUpsValue([{ iid: 0, shape: 'task' }]);
assertTrue('validate-follow-ups-non-positive-iid-refused', badIid.ok === false, JSON.stringify(badIid));

const badIidType = validateFollowUpsValue([{ iid: '576', shape: 'task' }]);
assertTrue('validate-follow-ups-string-iid-refused', badIidType.ok === false, JSON.stringify(badIidType));

const badShape = validateFollowUpsValue([{ iid: 1, shape: 'epic' }]);
assertTrue('validate-follow-ups-unknown-shape-refused', badShape.ok === false, JSON.stringify(badShape));

// ===== Case 3: report_finalize refuses an invalid "followUps" argument
// BEFORE any HTTP call — a fake, unreachable host is enough. =====
const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');
process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:1';
process.env.MCP_GITLAB_PROJECT_ID = '1';
process.env.MCP_GITLAB_ROLE = 'architect';
process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');

const reportFinalize = loadTool('report-finalize.cjs');

async function refusalChecks() {
  const badFollowUpsRes = await reportFinalize.handler({
    taskIid: 1,
    mr: null,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: 'no follow-ups',
    fields: { route: ['status::backlog'] },
    followUps: [{ iid: 1, shape: 'epic' }],
  });
  assertTrue(
    'report-finalize-refuses-invalid-follow-ups-shape',
    badFollowUpsRes.isError === true && /followUps/i.test(badFollowUpsRes.content[0].text),
    JSON.stringify(badFollowUpsRes),
  );

  // report_correct_authored_text's own validator refuses the identical
  // shape — pure, synchronous, no client/host/PAT needed.
  const correctionCheck = validateAuthoredTextCorrection({ followUps: [{ iid: 1, shape: 'epic' }] });
  assertTrue(
    'report-correct-authored-text-refuses-invalid-follow-ups-shape',
    correctionCheck.ok === false && /followUps/i.test(correctionCheck.reason),
    JSON.stringify(correctionCheck),
  );
}

// ===== Cases 4-5: end-to-end round trip against a minimal stub server.
// Every fixture Task here is branch:null/mr:null, so mining never reaches a
// pipelines/diffs/compare endpoint at all (report-mining.cjs's own #517
// short-circuit) — the stub only ever needs notes, resource_label_events,
// and the bare issue resource.
let notesByTask = {};
let nextId = 1;
function notesFor(taskIid) {
  if (!notesByTask[taskIid]) notesByTask[taskIid] = [];
  return notesByTask[taskIid];
}
function findNote(id) {
  for (const taskIid of Object.keys(notesByTask)) {
    const found = notesByTask[taskIid].find((n) => n.id === id);
    if (found) return found;
  }
  return undefined;
}
const DEFAULT_LABEL_EVENTS = [{ action: 'add', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:00:00.000Z' }];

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
    function send(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(obj));
    }

    const labelEventsMatch = pathname.match(/^\/api\/v4\/projects\/1\/issues\/(\d+)\/resource_label_events$/);
    if (labelEventsMatch && req.method === 'GET') {
      send(200, DEFAULT_LABEL_EVENTS, { 'X-Next-Page': '' });
      return;
    }
    const issueMatch = pathname.match(/^\/api\/v4\/projects\/1\/issues\/(\d+)$/);
    if (issueMatch && req.method === 'GET') {
      send(200, { state: 'opened', closed_at: null });
      return;
    }
    const notesBaseMatch = pathname.match(/^\/api\/v4\/projects\/1\/issues\/(\d+)\/notes(?:\/(\d+))?$/);
    if (!notesBaseMatch) {
      send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
      return;
    }
    const taskIid = notesBaseMatch[1];
    const notes = notesFor(taskIid);
    if (!notesBaseMatch[2]) {
      if (req.method === 'GET') {
        send(200, notes, { 'X-Next-Page': '' });
        return;
      }
      if (req.method === 'POST') {
        const note = { id: nextId++, body: parsedBody.body, author: { username: 'teststub-architect' }, created_at: new Date().toISOString() };
        notes.push(note);
        send(201, note);
        return;
      }
    } else {
      const noteId = Number(notesBaseMatch[2]);
      const note = findNote(noteId);
      if (!note) {
        send(404, { message: 'note not found in stub' });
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

async function endToEndChecks() {
  const reportOpen = loadTool('report-open.cjs');
  const reportGet = loadTool('report-get.cjs');
  const reportCorrectAuthoredText = loadTool('report-correct-authored-text.cjs');

  async function finalizeAndGet(taskIid, followUpsArg) {
    const openRes = await reportOpen.handler({ taskIid, issue: null, branch: null });
    assertTrue('report-open-ok-task-' + taskIid, openRes.isError === false, JSON.stringify(openRes));
    const finalizeArgs = {
      taskIid,
      mr: null,
      adoptionEntryText: 'no adoption entry: test fixture',
      followUpsText: 'test fixture follow-ups text',
      fields: { route: ['status::backlog'], code: { tests_added: 0 } },
    };
    if (Object.prototype.hasOwnProperty.call(followUpsArg, 'value')) {
      finalizeArgs.followUps = followUpsArg.value;
    }
    const finalizeRes = await reportFinalize.handler(finalizeArgs);
    assertTrue('report-finalize-ok-task-' + taskIid, finalizeRes.isError === false, JSON.stringify(finalizeRes));
    const getRes = await reportGet.handler({ taskIid });
    assertTrue('report-get-ok-task-' + taskIid, getRes.isError === false, JSON.stringify(getRes));
    return JSON.parse(getRes.content[0].text).report;
  }

  // ---- Case 4a: "followUps" OMITTED at finalize time stays genuinely
  // ABSENT on the persisted, round-tripped report.
  const reportAbsent = await finalizeAndGet(601, {});
  assertTrue('follow-ups-omitted-stays-absent', !Object.prototype.hasOwnProperty.call(reportAbsent, 'followUps'), JSON.stringify(reportAbsent.followUps));

  // ---- Case 4b: an explicit "followUps": [] is a REAL, present, empty
  // array — a distinguishable answer from Case 4a's absence, never
  // collapsed into it.
  const reportEmpty = await finalizeAndGet(602, { value: [] });
  assertTrue(
    'follow-ups-explicit-empty-is-present-and-empty',
    Object.prototype.hasOwnProperty.call(reportEmpty, 'followUps') && Array.isArray(reportEmpty.followUps) && reportEmpty.followUps.length === 0,
    JSON.stringify(reportEmpty.followUps),
  );

  // ---- Case 4c: a real, non-empty list round-trips byte-for-byte.
  const realList = [
    { iid: 611, shape: 'task' },
    { iid: 612, shape: 'issue' },
  ];
  const reportReal = await finalizeAndGet(603, { value: realList });
  assertEq('follow-ups-real-list-round-trips', reportReal.followUps, realList);

  // ---- Case 5: report_correct_authored_text corrects "followUps" on the
  // already-finalized Task #603 report from Case 4c — round-tripped via
  // report_get, recorded into the SAME corrections[] array with {from, to}.
  const correctedList = [{ iid: 611, shape: 'task' }, { iid: 613, shape: 'issue' }];
  const correctRes = await reportCorrectAuthoredText.handler({
    taskIid: 603,
    reason: 'test fixture: iid 612 was actually iid 613',
    fields: { followUps: correctedList },
  });
  assertTrue('report-correct-authored-text-follow-ups-ok', correctRes.isError === false, JSON.stringify(correctRes));
  const correctBody = JSON.parse(correctRes.content[0].text);
  assertEq('report-correct-authored-text-follow-ups-correction-from', correctBody.correction.fields.followUps.from, realList);
  assertEq('report-correct-authored-text-follow-ups-correction-to', correctBody.correction.fields.followUps.to, correctedList);
  const getAfterCorrection = await reportGet.handler({ taskIid: 603 });
  const reportAfterCorrection = JSON.parse(getAfterCorrection.content[0].text).report;
  assertEq('follow-ups-round-trips-after-correction', reportAfterCorrection.followUps, correctedList);

  // report_correct_authored_text refuses an invalid "followUps" value the
  // same way report_finalize's own argument does (Case 3 above already
  // proved the pure validator; this proves the real tool call end-to-end).
  const badCorrectRes = await reportCorrectAuthoredText.handler({
    taskIid: 603,
    reason: 'test fixture: intentionally invalid',
    fields: { followUps: [{ iid: -1, shape: 'task' }] },
  });
  assertTrue(
    'report-correct-authored-text-refuses-invalid-follow-ups-value-end-to-end',
    badCorrectRes.isError === true && /followUps/i.test(badCorrectRes.content[0].text),
    JSON.stringify(badCorrectRes),
  );
}

async function main() {
  await refusalChecks();
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = '1';
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects-2');
  await endToEndChecks();
  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('\nERROR: ' + failCount + ' case(s) failed\n');
    process.exit(1);
  }
  caseGuard.reached();
  console.log(
    'OK: mcp-gitlab-report-follow-up-list: the base schema declares "followUps" as an additive/optional ' +
      '[{iid, shape}] list (shape restricted to task/issue); validateFollowUpsValue/validateAuthoredTextCorrection ' +
      'refuse every malformed shape; report_finalize refuses an invalid "followUps" argument before any HTTP ' +
      'call; and omitted/explicit-empty/real-list all round-trip through report_open -> report_finalize -> ' +
      'report_get -> report_correct_authored_text -> report_get as three honestly distinguished shapes',
  );
}

main().catch((e) => {
  process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : e) + '\n');
  process.exit(1);
});
NODE_EOF

node --check "$RUNNER" || {
  echo "ERROR: the generated test runner is not valid JavaScript" >&2
  exit 1
}

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" SCHEMA_PATH="$SCHEMA_PATH" node "$RUNNER"
