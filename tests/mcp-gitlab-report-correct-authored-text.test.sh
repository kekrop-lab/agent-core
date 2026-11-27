#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-CORR-4 - report_correct_authored_text rewrites the authored answers of a finalized report
#   REP-CORR-1 - each correction appends to the shared corrections array
# ---------------------------------------------------------------------------
# Oracle for report_correct_authored_text (tools/report-correct-authored-text.cjs),
# agent-core Task #447: the new, DISTINCT tool that corrects `adoptionEntryText`/
# `followUpsText` on an already-finalized report — never folded into
# `report_correct_mined_fields`, which deliberately never touches either field.
#
# Same shape and spirit as tests/mcp-gitlab-report-correct-outcome.test.sh:
# deliberately a separate file, at the repository ROOT, outside every vendored
# layer — nothing here is added to .claude/instructions.yml and the drift
# manifest does not grow. Picked up by the shared tests-core CI job via
# its tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server this file starts itself, on loopback (127.0.0.1, ephemeral
# port), using Node's stdlib `http` module, and a throwaway PAT file written
# into a scratch directory.
#
# Scenarios:
#   1. adoptionEntryText-only correction accepted against an already-finalized
#      report — round-tripped via report_get, recorded into corrections[]
#      with an "adoptionEntryText" key carrying {from, to} (from: the value
#      report_finalize originally wrote).
#   2. followUpsText-only correction accepted, same shape.
#   3. Both fields corrected in one call — both {from, to} pairs recorded in
#      the SAME corrections[] entry, never split across two.
#   4. A second correction on the SAME report supersedes the first: the
#      chain grows to corrections.length === 2, the newest entry's "from"
#      equals the first correction's "to" (never collapsed).
#   5. Refused against a report still in draft ("report-not-finalized"),
#      never mutating anything.
#   6. Refused when "reason" is missing/empty ("correction-reason").
#   7. Refused when "fields" is missing, an empty object, or names a key
#      other than adoptionEntryText/followUpsText ("authored-text-fields*").
#   8. Refused when a present field value is not a non-empty string
#      ("authored-text-value").
#   9. THE APPEND-ONLY MECHANISM IS SHARED: a report_correct_mined_fields
#      correction and a report_correct_authored_text correction on the SAME
#      report both land in the SAME corrections[] array, in call order,
#      neither one clobbering the other.
#
# Usage: sh tests/mcp-gitlab-report-correct-authored-text.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REP-13 — report_correct_authored_text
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-correct-authored-text-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (field-notes.md 3's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way the sibling report tests already are).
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-report-correct-authored-text-1234567890\n', 'utf8');

const PROJECT_ID = 1;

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

const reportOpen = loadTool('report-open.cjs');
const reportFinalize = loadTool('report-finalize.cjs');
const reportCorrectMinedFields = loadTool('report-correct-mined-fields.cjs');
const reportCorrectAuthoredText = loadTool('report-correct-authored-text.cjs');
const reportGet = loadTool('report-get.cjs');

// ---- stub GitLab server: one project, notes keyed per Task iid, in memory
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

// Task #477: report_finalize now mines route/timing/review/qa/pipelines/code
// itself, directly from GitLab -- this stub must therefore also answer
// resource_label_events, MR discussions, the pipelines list + per-id
// detail, the MR/project resource (target_branch/default_branch), and
// repository/compare. Every default below is EMPTY/ZERO -- the mechanically
// correct mined answer for a synthetic fixture task this stub genuinely
// never gave any label/discussion/pipeline/commit history, never a
// silently wrong non-zero guess. A case that needs a real mined value
// registers an override in one of these maps -- keyed by task iid / mr iid
// / branch (or a "from|to" compare pair) -- before calling
// reportFinalize.handler.
let labelEventsByTask = {};
let discussionsByMr = {};
let pipelinesByBranch = {};
let pipelineDetailById = {};
let mrResourceByIid = {};
let lastCompareAnswer = null; // Task #1168: the last GET /repository/compare answer, mirrored by the tree stub
let compareOverrideByKey = {}; // `${from}|${to}` -> {commits, diffs}
let issueStateByTask = {}; // Task #478 -- {state, closed_at} override per task iid
const DEFAULT_BRANCH = 'master';
// #486 rework r1: route/timing must never mine null on a finalized report
// any more -- see tests/mcp-gitlab-report.test.sh's identical constant for
// the full reasoning.
const DEFAULT_LABEL_EVENTS = [{ action: 'add', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:00:00.000Z' }];

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;
    const notesBaseMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/notes(?:/(\\d+))?$'));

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

    // Task #477 mining endpoints (see STATE_BLOCK comment above for the
    // empty/zero-default rationale).
    const labelEventsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/resource_label_events$'));
    if (labelEventsMatch && req.method === 'GET') {
      send(200, labelEventsByTask[labelEventsMatch[1]] || DEFAULT_LABEL_EVENTS, { 'X-Next-Page': '' });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/pipelines' && req.method === 'GET') {
      const ref = url.searchParams.get('ref');
      send(200, pipelinesByBranch[ref] || [], { 'X-Next-Page': '' });
      return;
    }
    const pipelineDetailMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/pipelines/(\\d+)$'));
    if (pipelineDetailMatch && req.method === 'GET') {
      const detail = pipelineDetailById[pipelineDetailMatch[1]] || { status: 'success', duration: 0 };
      send(200, Object.assign({ id: Number(pipelineDetailMatch[1]) }, detail));
      return;
    }
    const mrDiscussionsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)/discussions$'));
    if (mrDiscussionsMatch && req.method === 'GET') {
      send(200, discussionsByMr[mrDiscussionsMatch[1]] || [], { 'X-Next-Page': '' });
      return;
    }
    const mrResourceMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)$'));
    if (mrResourceMatch && req.method === 'GET') {
      send(200, mrResourceByIid[mrResourceMatch[1]] || { target_branch: DEFAULT_BRANCH });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID && req.method === 'GET') {
      send(200, { default_branch: DEFAULT_BRANCH });
      return;
    }
    // Task #1168: the mr-less path reads the changed paths from the trees of the merge base and the branch head. The base
    // is empty and the head holds exactly the paths of the last compare answer, so every changed path was served.
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/merge_base' && req.method === 'GET') {
      send(200, { id: 'stub-base-sha' });
      return;
    }
    if (pathname.startsWith('/api/v4/projects/' + PROJECT_ID + '/repository/commits/') && req.method === 'GET') {
      send(200, { id: 'stub-head-sha' });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/tree' && req.method === 'GET') {
      const rows = url.searchParams.get('ref') === 'stub-head-sha'
        ? ((lastCompareAnswer && lastCompareAnswer.diffs) || []).map((d) => ({ id: 'h-' + d.new_path, name: d.new_path, type: 'blob', path: d.new_path, mode: '100644' }))
        : [];
      send(200, rows);
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/compare' && req.method === 'GET') {
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      const cmp = compareOverrideByKey[from + '|' + to] || { commits: [], diffs: [] };
      lastCompareAnswer = cmp;
      send(200, cmp);
      return;
    }
    // Task #478 mining endpoint: report_finalize now reads the item's own
    // state/closed_at unconditionally, to resolve timing.closed. Default
    // open/unclosed -- the mechanically correct answer for a synthetic
    // fixture task this stub genuinely never closed.
    const issueStateMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)$'));
    if (issueStateMatch && req.method === 'GET') {
      send(200, issueStateByTask[issueStateMatch[1]] || { state: 'opened', closed_at: null });
      return;
    }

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
        const note = {
          id: nextId++,
          body: parsedBody.body,
          author: { username: 'teststub-architect' },
          created_at: new Date().toISOString(),
        };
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

const FIELDS_COMMITS_ZERO = {
  code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 },
};

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  // Task #540: point report_finalize's own token-split resolution at a
  // directory that never exists, so it never scans this machine's real
  // "~/.claude/projects" transcript history — this file's own fixtures
  // never intend to exercise that (tools/lib/token-split-resolve.cjs's own
  // MCP_GITLAB_CLAUDE_PROJECTS_DIR override).
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');

  let taskIid = 300;
  async function freshFinalizedTask(adoptionEntryText, followUpsText) {
    taskIid += 1;
    const t = taskIid;
    const open = await reportOpen.handler({ taskIid: t, issue: null, branch: 'task/' + t + '-x' });
    assertTrue('setup-report-open-' + t, open.isError === false, JSON.stringify(open));
    const finalize = await reportFinalize.handler({
      taskIid: t,
      mr: null,
      adoptionEntryText: adoptionEntryText || 'no adoption entry: test',
      followUpsText: followUpsText || 'no follow-ups',
      fields: FIELDS_COMMITS_ZERO,
    });
    assertTrue('setup-report-finalize-' + t, finalize.isError === false, JSON.stringify(finalize));
    return t;
  }

  // ===== Case 1: adoptionEntryText-only correction accepted, recorded with
  // {from, to}.
  const t1 = await freshFinalizedTask('original adoption text', 'no follow-ups');
  const correct1 = await reportCorrectAuthoredText.handler({
    taskIid: t1,
    reason: 'test: the original adoption text was a placeholder, replacing with the real one',
    fields: { adoptionEntryText: 'corrected adoption text' },
  });
  assertTrue('adoption-only-correction-ok', correct1.isError === false, JSON.stringify(correct1));
  const report1 = JSON.parse((await reportGet.handler({ taskIid: t1 })).content[0].text).report;
  assertEq('adoption-only-correction-round-trip', report1.adoptionEntryText, 'corrected adoption text');
  assertEq('adoption-only-correction-followups-untouched', report1.followUpsText, 'no follow-ups');
  assertTrue('adoption-only-correction-recorded', Array.isArray(report1.corrections) && report1.corrections.length === 1, JSON.stringify(report1.corrections));
  const entry1 = (Array.isArray(report1.corrections) ? report1.corrections[0] : undefined) || {};
  const entry1Fields = entry1.fields || {};
  assertTrue('adoption-only-correction-entry-has-key', Object.prototype.hasOwnProperty.call(entry1Fields, 'adoptionEntryText'), JSON.stringify(entry1));
  assertEq('adoption-only-correction-from', (entry1Fields.adoptionEntryText || {}).from, 'original adoption text');
  assertEq('adoption-only-correction-to', (entry1Fields.adoptionEntryText || {}).to, 'corrected adoption text');
  assertTrue('adoption-only-correction-reason-recorded', typeof entry1.reason === 'string' && entry1.reason.length > 0, JSON.stringify(entry1));
  assertTrue('adoption-only-correction-at-stamped', typeof entry1.at === 'string' && entry1.at.length > 0, JSON.stringify(entry1));

  // ===== Case 2: followUpsText-only correction accepted, same shape.
  const t2 = await freshFinalizedTask('no adoption entry: test', 'original follow-ups text');
  const correct2 = await reportCorrectAuthoredText.handler({
    taskIid: t2,
    reason: 'test: the original follow-ups text was a placeholder',
    fields: { followUpsText: 'corrected follow-ups text' },
  });
  assertTrue('followups-only-correction-ok', correct2.isError === false, JSON.stringify(correct2));
  const report2 = JSON.parse((await reportGet.handler({ taskIid: t2 })).content[0].text).report;
  assertEq('followups-only-correction-round-trip', report2.followUpsText, 'corrected follow-ups text');
  assertEq('followups-only-correction-adoption-untouched', report2.adoptionEntryText, 'no adoption entry: test');

  // ===== Case 3: both fields corrected in one call — one corrections[]
  // entry carrying both {from, to} pairs.
  const t3 = await freshFinalizedTask('placeholder adoption', 'placeholder followups');
  const correct3 = await reportCorrectAuthoredText.handler({
    taskIid: t3,
    reason: 'test: both answers were placeholders, replacing both together',
    fields: { adoptionEntryText: 'real adoption', followUpsText: 'real followups' },
  });
  assertTrue('both-fields-correction-ok', correct3.isError === false, JSON.stringify(correct3));
  const report3 = JSON.parse((await reportGet.handler({ taskIid: t3 })).content[0].text).report;
  assertEq('both-fields-correction-adoption-round-trip', report3.adoptionEntryText, 'real adoption');
  assertEq('both-fields-correction-followups-round-trip', report3.followUpsText, 'real followups');
  assertTrue('both-fields-correction-single-entry', Array.isArray(report3.corrections) && report3.corrections.length === 1, JSON.stringify(report3.corrections));
  const entry3Fields = (report3.corrections[0] || {}).fields || {};
  assertTrue('both-fields-correction-entry-has-both-keys', Object.prototype.hasOwnProperty.call(entry3Fields, 'adoptionEntryText') && Object.prototype.hasOwnProperty.call(entry3Fields, 'followUpsText'), JSON.stringify(entry3Fields));

  // ===== Case 4: a SECOND correction on the SAME report supersedes the
  // first — the chain grows, it is never collapsed.
  const correct1b = await reportCorrectAuthoredText.handler({
    taskIid: t1,
    reason: 'test: correcting the adoption text a second time',
    fields: { adoptionEntryText: 'twice-corrected adoption text' },
  });
  assertTrue('second-correction-ok', correct1b.isError === false, JSON.stringify(correct1b));
  const report1b = JSON.parse((await reportGet.handler({ taskIid: t1 })).content[0].text).report;
  const corrections1b = Array.isArray(report1b.corrections) ? report1b.corrections : [];
  assertTrue('second-correction-chain-grows', corrections1b.length === 2, JSON.stringify(report1b.corrections));
  const entry1bFields = (corrections1b[1] || {}).fields || {};
  assertEq('second-correction-from-equals-first-to', (entry1bFields.adoptionEntryText || {}).from, 'corrected adoption text');
  assertEq('second-correction-to', (entry1bFields.adoptionEntryText || {}).to, 'twice-corrected adoption text');
  assertEq('second-correction-report-value', report1b.adoptionEntryText, 'twice-corrected adoption text');

  // ===== Case 5: refused against a report still in draft, never mutating
  // anything.
  taskIid += 1;
  const tDraft = taskIid;
  const openDraft = await reportOpen.handler({ taskIid: tDraft, issue: null, branch: 'task/' + tDraft + '-x' });
  assertTrue('setup-draft-report-open', openDraft.isError === false, JSON.stringify(openDraft));
  const correctDraft = await reportCorrectAuthoredText.handler({
    taskIid: tDraft,
    reason: 'test: should be refused, report still in draft',
    fields: { adoptionEntryText: 'should never land' },
  });
  assertTrue(
    'draft-correction-refused',
    correctDraft.isError === true && /report-not-finalized/.test(correctDraft.content[0].text),
    JSON.stringify(correctDraft),
  );
  const reportDraftAfter = JSON.parse((await reportGet.handler({ taskIid: tDraft })).content[0].text).report;
  assertTrue('draft-correction-not-mutated', reportDraftAfter.adoptionEntryText === null || reportDraftAfter.adoptionEntryText === undefined, JSON.stringify(reportDraftAfter));
  assertTrue('draft-correction-no-corrections', reportDraftAfter.corrections === undefined, JSON.stringify(reportDraftAfter));

  // ===== Case 6: refused when "reason" is missing/empty.
  const t6 = await freshFinalizedTask('x', 'y');
  const correctNoReason = await reportCorrectAuthoredText.handler({
    taskIid: t6,
    reason: '   ',
    fields: { adoptionEntryText: 'irrelevant' },
  });
  assertTrue(
    'empty-reason-refused',
    correctNoReason.isError === true && /correction-reason/.test(correctNoReason.content[0].text),
    JSON.stringify(correctNoReason),
  );

  // ===== Case 7: refused when "fields" is missing, empty, or names an
  // unrecognized key.
  const correctNoFields = await reportCorrectAuthoredText.handler({
    taskIid: t6,
    reason: 'test: should be refused, fields omitted',
  });
  assertTrue(
    'missing-fields-refused',
    correctNoFields.isError === true && /authored-text-fields/.test(correctNoFields.content[0].text),
    JSON.stringify(correctNoFields),
  );
  const correctEmptyFields = await reportCorrectAuthoredText.handler({
    taskIid: t6,
    reason: 'test: should be refused, fields is empty',
    fields: {},
  });
  assertTrue(
    'empty-fields-refused',
    correctEmptyFields.isError === true && /authored-text-fields-empty/.test(correctEmptyFields.content[0].text),
    JSON.stringify(correctEmptyFields),
  );
  const correctUnknownKey = await reportCorrectAuthoredText.handler({
    taskIid: t6,
    reason: 'test: should be refused, unknown key',
    fields: { route: ['status::backlog'] },
  });
  assertTrue(
    'unknown-key-refused',
    correctUnknownKey.isError === true && /authored-text-fields-unknown-key/.test(correctUnknownKey.content[0].text),
    JSON.stringify(correctUnknownKey),
  );

  // ===== Case 8: refused when a present field value is not a non-empty
  // string.
  const correctBadValue = await reportCorrectAuthoredText.handler({
    taskIid: t6,
    reason: 'test: should be refused, empty string value',
    fields: { adoptionEntryText: '   ' },
  });
  assertTrue(
    'blank-value-refused',
    correctBadValue.isError === true && /authored-text-value/.test(correctBadValue.content[0].text),
    JSON.stringify(correctBadValue),
  );

  // ===== Case 9: THE SHARED MECHANISM — a report_correct_mined_fields
  // correction and a report_correct_authored_text correction on the SAME
  // report both land in the SAME corrections[] array, in call order.
  const t9 = await freshFinalizedTask('adoption for shared array test', 'followups for shared array test');
  const mixedMined = await reportCorrectMinedFields.handler({
    taskIid: t9,
    reason: 'test: correcting route',
    fields: { route: ['status::backlog', 'status::in-review'] },
  });
  assertTrue('shared-array-mined-correction-ok', mixedMined.isError === false, JSON.stringify(mixedMined));
  const mixedAuthored = await reportCorrectAuthoredText.handler({
    taskIid: t9,
    reason: 'test: correcting adoption text after the mined-fields correction',
    fields: { adoptionEntryText: 'shared array adoption, corrected' },
  });
  assertTrue('shared-array-authored-correction-ok', mixedAuthored.isError === false, JSON.stringify(mixedAuthored));
  const report9 = JSON.parse((await reportGet.handler({ taskIid: t9 })).content[0].text).report;
  const corrections9 = Array.isArray(report9.corrections) ? report9.corrections : [];
  assertTrue('shared-array-both-entries-present', corrections9.length === 2, JSON.stringify(corrections9));
  assertTrue('shared-array-first-entry-is-mined', Object.prototype.hasOwnProperty.call((corrections9[0] || {}).fields || {}, 'route'), JSON.stringify(corrections9));
  assertTrue('shared-array-second-entry-is-authored', Object.prototype.hasOwnProperty.call((corrections9[1] || {}).fields || {}, 'adoptionEntryText'), JSON.stringify(corrections9));
  assertEq('shared-array-authored-round-trip', report9.adoptionEntryText, 'shared array adoption, corrected');
  assertTrue('shared-array-mined-round-trip', Array.isArray(report9.route) && report9.route.length === 2, JSON.stringify(report9.route));

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-report-correct-authored-text.test.sh cases passed (report_correct_authored_text ' +
      'corrects adoptionEntryText/followUpsText independently or together on an already-finalized report, ' +
      'round-tripped through report_get and recorded into corrections[] with {from, to} pairs; a second ' +
      'correction supersedes the first without collapsing the chain; refused against a still-draft report, ' +
      'a missing/blank reason, a missing/empty/unrecognized-key fields object, and a blank field value; ' +
      'and a report_correct_mined_fields correction plus a report_correct_authored_text correction on the ' +
      'same report share ONE corrections[] array, in call order, neither clobbering the other)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
