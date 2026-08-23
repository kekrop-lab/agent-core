#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the execution-report / park / comment tool family added under
# tooling/mcp-gitlab/tools/ by #254 (parent #248, deps #249/#250/#251/#262):
# report_open, report_append_dispatch, report_finalize, report_get, park_ask,
# park_answer, comment_post, comment_update, comments_list. Same shape and
# spirit as tests/mcp-gitlab-client.test.sh: deliberately at the repository
# ROOT, outside every vendored layer — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow.
#
# Self-contained: NO real network call and NO real GitLab token — the whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), using Node's stdlib `http` module (the same
# recipe tests/mcp-gitlab-client.test.sh already uses for gitlab.cjs, one
# layer up: this file drives the TOOL HANDLERS, which build their own client
# via tools/lib/gitlab-context.cjs + gitlab.cjs, against that same stub), and
# a throwaway PAT file written into a scratch directory. Connection facts
# (host/projectId/role/secretsDir) are supplied the way
# tools/lib/gitlab-context.cjs documents: environment variables, never a call
# argument.
#
# Picked up by the shared mcp-gitlab-test CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md (#254's own
# "Oracle" text).
#
# Scenarios (per #254's own Oracle section):
#   1. report_open -> report_append_dispatch -> report_finalize in sequence
#      produce a valid document, read back whole by report_get.
#   2. report_open refuses a second time once a report is already open.
#   3. report_append_dispatch: an unknown model family is refused; an unknown
#      *exact version* under a KNOWN family passes (the enum protects the
#      family only, never the free-string id).
#   4. report_append_dispatch: a partial-null token split is refused; a
#      tokens value not equal to the measured sum is refused.
#   5. report_append_dispatch refuses once the report is already finalized
#      (proves the check by construction: this case would flip to a pass if
#      the guard were deleted from report-append-dispatch.cjs).
#   6. report_finalize refuses when either the adoption-entry answer or the
#      follow-ups answer is missing/empty.
#   7. A park comment (park_ask, then park_answer) round-trips non-ASCII
#      (Russian, em-dash) text byte-for-byte through comments_list, which
#      also excludes the report's own comment from that list.
#   8. park_ask refuses an unrecognized role and a stage not shaped
#      status::* — each proven a real fence by the same "delete the rule,
#      watch it flip to a pass" reasoning as case 5.
#   9. comment_post / comment_update happy path, round-tripped via
#      comments_list.
#
# Usage: sh tests/mcp-gitlab-report.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (field-notes.md §3's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way tests/mcp-gitlab-client.test.sh's
# own runner already is).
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-report-1234567890\n', 'utf8');

const PROJECT_ID = 1;
const TASK_IID = 42;

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

const reportOpen = loadTool('report-open.cjs');
const reportAppendDispatch = loadTool('report-append-dispatch.cjs');
const reportFinalize = loadTool('report-finalize.cjs');
const reportGet = loadTool('report-get.cjs');
const parkAsk = loadTool('park-ask.cjs');
const parkAnswer = loadTool('park-answer.cjs');
const commentPost = loadTool('comment-post.cjs');
const commentUpdate = loadTool('comment-update.cjs');
const commentsList = loadTool('comments-list.cjs');

const { renderQuestion, renderAnswer } = require(path.join(toolsDir, 'lib', 'park-schema.cjs'));

// Mirrors gitlab.cjs's own predictStoredValue (field-notes.md §4 invariant
// 4): CR stripped, then ALL trailing newlines stripped — GitLab's two
// documented storage transformations, and nothing else. Used below to build
// the exact expected byte-for-byte body rather than settling for a substring
// containment check (field-notes.md §4 invariant 4's own named anti-pattern).
function predictStoredBody(sentText) {
  return sentText.replace(/\r/g, '').replace(/\n+$/, '');
}

// ---- stub GitLab server: one project, one Task's notes, in memory --------
let notes = [];
let nextId = 1;

function findNote(id) {
  return notes.find((n) => n.id === id);
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;
    const notesBase = '/api/v4/projects/' + PROJECT_ID + '/issues/' + TASK_IID + '/notes';

    let parsedBody = {};
    if (bodyText) {
      try {
        parsedBody = JSON.parse(bodyText);
      } catch (e) {
        parsedBody = {};
      }
    }

    function send(status, obj) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    }

    if (req.method === 'GET' && pathname === notesBase) {
      send(200, notes);
      return;
    }
    if (req.method === 'POST' && pathname === notesBase) {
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
    const noteIdMatch = pathname.match(new RegExp('^' + notesBase.replace(/\//g, '\\/') + '\\/(\\d+)$'));
    if (noteIdMatch) {
      const noteId = Number(noteIdMatch[1]);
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

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // ===== Case 1+2: report_open, then a second report_open is refused =====
  const openRes1 = await reportOpen.handler({ taskIid: TASK_IID, issue: 41, branch: 'task/42-slug' });
  assertTrue('report-open-ok', openRes1.isError === false, 'report_open failed: ' + JSON.stringify(openRes1));

  const openRes2 = await reportOpen.handler({ taskIid: TASK_IID, issue: 41, branch: 'task/42-slug' });
  assertTrue(
    'report-open-twice-refused',
    openRes2.isError === true && /report-already-open/.test(openRes2.content[0].text),
    'expected a report-already-open refusal, got: ' + JSON.stringify(openRes2),
  );

  const getAfterOpen = await reportGet.handler({ taskIid: TASK_IID });
  assertTrue('report-get-after-open-ok', getAfterOpen.isError === false, JSON.stringify(getAfterOpen));
  const parsedAfterOpen = JSON.parse(getAfterOpen.content[0].text);
  assertTrue('report-get-after-open-draft-true', parsedAfterOpen.report.draft === true, JSON.stringify(parsedAfterOpen));
  assertTrue('report-get-after-open-empty-dispatches', Array.isArray(parsedAfterOpen.report.dispatches) && parsedAfterOpen.report.dispatches.length === 0, JSON.stringify(parsedAfterOpen));

  // ===== Case 3: unknown model family refused; unknown version passes =====
  const badFamily = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: { role: 'coder', kind: 'initial', model: { family: 'gpt-nonexistent', id: 'x' }, started: 'a', ended: 'b' },
  });
  assertTrue(
    'append-dispatch-unknown-family-refused',
    badFamily.isError === true && /model-family/.test(badFamily.content[0].text),
    JSON.stringify(badFamily),
  );

  const newVersion = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'initial',
      model: { family: 'sonnet', id: 'sonnet-9999-never-seen-before' },
      started: '2026-01-01T00:00:00Z',
      ended: '2026-01-01T01:00:00Z',
    },
  });
  assertTrue(
    'append-dispatch-unknown-exact-version-passes',
    newVersion.isError === false,
    'a brand-new exact model id under a KNOWN family must be accepted: ' + JSON.stringify(newVersion),
  );

  // ===== Case 4: partial-null split refused; tokens != sum refused =======
  const partialSplit = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'rework',
      model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-01-01T02:00:00Z',
      ended: '2026-01-01T03:00:00Z',
      input: 10, output: 20, cache_read: null, cache_write: 30, cache_write_1h: 0, tokens: 60,
    },
  });
  assertTrue(
    'append-dispatch-partial-split-refused',
    partialSplit.isError === true && /token-split-partial/.test(partialSplit.content[0].text),
    JSON.stringify(partialSplit),
  );

  const sumMismatch = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'rework',
      model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-01-01T02:00:00Z',
      ended: '2026-01-01T03:00:00Z',
      input: 10, output: 20, cache_read: 5, cache_write: 30, cache_write_1h: 0, tokens: 999,
    },
  });
  assertTrue(
    'append-dispatch-sum-mismatch-refused',
    sumMismatch.isError === true && /token-sum-mismatch/.test(sumMismatch.content[0].text),
    JSON.stringify(sumMismatch),
  );

  const cacheWriteExceeds = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'rework',
      model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-01-01T02:00:00Z',
      ended: '2026-01-01T03:00:00Z',
      input: 10, output: 20, cache_read: 5, cache_write: 30, cache_write_1h: 31, tokens: 65,
    },
  });
  assertTrue(
    'append-dispatch-cache-write-1h-exceeds-refused',
    cacheWriteExceeds.isError === true && /cache-write-1h-exceeds-cache-write/.test(cacheWriteExceeds.content[0].text),
    JSON.stringify(cacheWriteExceeds),
  );

  // ===== Case 1 (cont'd): a fully valid dispatch entry is accepted =======
  const validDispatch = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'initial',
      model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-01-01T00:00:00Z',
      ended: '2026-01-01T02:00:00Z',
      input: 62, output: 2794, cache_read: 1944877, cache_write: 76625, cache_write_1h: 0, tokens: 2024358,
    },
  });
  assertTrue('append-dispatch-valid-ok', validDispatch.isError === false, JSON.stringify(validDispatch));

  // ===== Case 6: finalize refuses a missing adoption/follow-ups answer ===
  const finalizeNoAdoption = await reportFinalize.handler({
    taskIid: TASK_IID,
    mr: 7,
    adoptionEntryText: '',
    followUpsText: 'no follow-ups',
  });
  assertTrue(
    'finalize-missing-adoption-refused',
    finalizeNoAdoption.isError === true && /adoption-entry/.test(finalizeNoAdoption.content[0].text),
    JSON.stringify(finalizeNoAdoption),
  );

  const finalizeNoFollowUps = await reportFinalize.handler({
    taskIid: TASK_IID,
    mr: 7,
    adoptionEntryText: 'no adoption entry: internal refactor',
    followUpsText: '',
  });
  assertTrue(
    'finalize-missing-followups-refused',
    finalizeNoFollowUps.isError === true && /follow-ups/.test(finalizeNoFollowUps.content[0].text),
    JSON.stringify(finalizeNoFollowUps),
  );

  // ===== Case 1 (cont'd): a valid finalize closes the report =============
  const finalizeOk = await reportFinalize.handler({
    taskIid: TASK_IID,
    mr: 7,
    adoptionEntryText: 'no adoption entry: internal refactor, no consumer-facing knob introduced',
    followUpsText: 'no follow-ups',
  });
  assertTrue('finalize-ok', finalizeOk.isError === false, JSON.stringify(finalizeOk));

  const getAfterFinalize = await reportGet.handler({ taskIid: TASK_IID });
  const parsedAfterFinalize = JSON.parse(getAfterFinalize.content[0].text);
  assertTrue('report-get-after-finalize-draft-false', parsedAfterFinalize.report.draft === false, JSON.stringify(parsedAfterFinalize));
  assertTrue('report-get-after-finalize-mr-set', parsedAfterFinalize.report.mr === 7, JSON.stringify(parsedAfterFinalize));
  assertTrue(
    'report-get-after-finalize-two-dispatches',
    parsedAfterFinalize.report.dispatches.length === 2,
    JSON.stringify(parsedAfterFinalize),
  );

  // ===== Case 5: append_dispatch refuses once already finalized ==========
  const appendAfterFinalize = await reportAppendDispatch.handler({
    taskIid: TASK_IID,
    entry: {
      role: 'coder',
      kind: 'rework',
      model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-01-01T04:00:00Z',
      ended: '2026-01-01T05:00:00Z',
    },
  });
  assertTrue(
    'append-dispatch-after-finalize-refused',
    appendAfterFinalize.isError === true && /report-already-finalized/.test(appendAfterFinalize.content[0].text),
    JSON.stringify(appendAfterFinalize),
  );

  // ===== Case 8: park_ask refuses an unrecognized role / a bad stage =====
  const badRole = await parkAsk.handler({ taskIid: TASK_IID, role: 'no-such-role', stage: 'status::impl', text: 'q?' });
  assertTrue(
    'park-ask-bad-role-refused',
    badRole.isError === true && /park-ask-role/.test(badRole.content[0].text),
    JSON.stringify(badRole),
  );

  const badStage = await parkAsk.handler({ taskIid: TASK_IID, role: 'coder', stage: 'impl', text: 'q?' });
  assertTrue(
    'park-ask-bad-stage-refused',
    badStage.isError === true && /park-ask-stage/.test(badStage.content[0].text),
    JSON.stringify(badStage),
  );

  // ===== Case 7: a park comment round-trips non-ASCII text ===============
  const russianQuestion = 'Продолжать без покрытия тестами — да или нет? Решение важное — не гадаю.';
  const askRes = await parkAsk.handler({ taskIid: TASK_IID, role: 'coder', stage: 'status::impl', text: russianQuestion });
  assertTrue('park-ask-ok', askRes.isError === false, JSON.stringify(askRes));
  const askedAt = JSON.parse(askRes.content[0].text).asked;
  const expectedQuestionBody = predictStoredBody(
    renderQuestion({ taskIid: TASK_IID, role: 'coder', stage: 'status::impl', text: russianQuestion, asked: askedAt }),
  );

  const russianAnswer = 'Да, продолжай — приемлемо в этом случае.';
  const answerRes = await parkAnswer.handler({ taskIid: TASK_IID, text: russianAnswer, recordedFromChat: true });
  assertTrue('park-answer-ok', answerRes.isError === false, JSON.stringify(answerRes));
  const answeredAt = JSON.parse(answerRes.content[0].text).answered;
  const expectedAnswerBody = predictStoredBody(
    renderAnswer({ taskIid: TASK_IID, text: russianAnswer, answered: answeredAt, recordedFromChat: true }),
  );

  const listAfterPark = await commentsList.handler({ taskIid: TASK_IID });
  assertTrue('comments-list-after-park-ok', listAfterPark.isError === false, JSON.stringify(listAfterPark));
  const conversation = JSON.parse(listAfterPark.content[0].text).comments;
  assertTrue(
    'comments-list-excludes-report',
    conversation.every((c) => !/kekrop-task-report\/1/.test(c.body)),
    'the report comment leaked into comments_list: ' + JSON.stringify(conversation),
  );
  assertTrue(
    'park-question-roundtrips-byte-exact',
    conversation.some((c) => c.body === expectedQuestionBody),
    'the Russian question text did not round-trip byte-exact: ' + JSON.stringify(conversation),
  );
  assertTrue(
    'park-answer-roundtrips-byte-exact',
    conversation.some((c) => c.body === expectedAnswerBody),
    'the Russian answer text (with recorded_from_chat:true) did not round-trip byte-exact: ' + JSON.stringify(conversation),
  );

  // ===== Case 9: comment_post / comment_update happy path =================
  const postRes = await commentPost.handler({ taskIid: TASK_IID, text: 'a plain, unvalidated comment' });
  assertTrue('comment-post-ok', postRes.isError === false, JSON.stringify(postRes));
  const postedNoteId = JSON.parse(postRes.content[0].text).noteId;

  const updateRes = await commentUpdate.handler({ taskIid: TASK_IID, noteId: postedNoteId, text: 'edited in place' });
  assertTrue('comment-update-ok', updateRes.isError === false, JSON.stringify(updateRes));

  const listAfterComment = await commentsList.handler({ taskIid: TASK_IID });
  const conversation2 = JSON.parse(listAfterComment.content[0].text).comments;
  assertTrue(
    'comment-update-visible-in-list',
    conversation2.some((c) => c.id === postedNoteId && c.body === 'edited in place'),
    JSON.stringify(conversation2),
  );

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    'OK: all mcp-gitlab-report.test.sh cases passed (report_open/append_dispatch/finalize/get, ' +
      'model-family and token-split refusals, already-finalized refusal, park_ask/park_answer non-ASCII ' +
      'round-trip, comment_post/update/list)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
