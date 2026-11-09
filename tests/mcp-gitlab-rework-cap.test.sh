#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-CLOSE-2 — the dispatch tools refuse a rework round beyond the cap
#
# Report facts checked here (docs/report/*.md):
#   REP-DISP-17 - a rework round beyond the cap is refused, counted per loop and implementer role
#   REP-DISP-18 - mergeOnly rounds are never counted; capOverride is server-built from a park answer
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #703: the dispatch tools refuse a rework round
# beyond the project's rework cap, and the way past it is explicit and
# recorded. Covers:
#   tooling/mcp-gitlab/tools/lib/rework-cap.cjs   (the decision, loop key, override)
#   tooling/mcp-gitlab/tools/lib/round-boundary.cjs (the step wired into openRound)
#   tooling/mcp-gitlab/tools/status-transition.cjs  (a declared dispatch is gated)
#   tooling/mcp-gitlab/tools/report-append-dispatch.cjs (an appended entry is gated)
#   tooling/mcp-gitlab/tools/lib/report-schema.cjs  (mergeOnly validation/persistence)
#
# Deliberately at the repository ROOT, outside every vendored layer — nothing
# here is added to .claude/instructions.yml. Picked up automatically by the
# shared tests-core CI job via its tests/mcp-gitlab-*.test.sh glob.
#
# Self-contained: NO real network call and NO real GitLab token — a small stub
# HTTP server on loopback. The project config declares reworkCap {review: 2,
# qa: 3} so the cap is reached with two rounds, and the default (3) is covered
# separately against the pure decision function.
#
# Scenarios:
#   1. under the cap                      -> appended, no capOverride
#   2. at the cap                         -> refused naming count, cap, loop and
#      the park step; no report write
#   3. override with a valid park answer  -> appended, capOverride recorded
#      (answer id, loop, prior rounds, cap); echoed in the result
#   4. override without an answer ref / naming a missing comment / naming a
#      comment that is not a park answer  -> refused, nothing written
#   5. one answer authorises grantRounds rounds (default 1): a second use is
#      refused; grantRounds 2 allows exactly two
#   6. mergeOnly rounds are never counted, recorded with the flag; mergeOnly on
#      an "initial" round is refused
#   7. loops are counted apart: reviewer/qa re-verification entries are never
#      rounds; a qa-loop round is counted against reworkCap.qa; a fix before any
#      review is the "pipeline" loop on the review cap
#   8. status_transition: a declared beyond-cap dispatch is refused with no
#      label PUT and no report write; with the override it moves and records it
#   9. a "notDispatching" declaration and an "initial" round are never gated
#  10. the default cap is 3 when the config declares none (pure decision)
#  11. (Task #751) the counter key is (loop, implementer role): a coder at the cap
#      does not block a tech-writer round, a tech-writer at the cap is refused
#      (naming loop, role, count, cap) while a coder round is still allowed, a
#      tech-writer's mergeOnly rounds are excluded, and the override is
#      recorded with the role it lifted
#
# Usage: sh tests/mcp-gitlab-rework-cap.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-rework-cap-test.$$)"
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-rework-cap-1234567890\n', 'utf8');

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
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}

const statusTransition = require(path.join(toolsDir, 'status-transition.cjs'));
const handoffAccept = require(path.join(toolsDir, 'handoff-accept.cjs'));
const appendDispatch = require(path.join(toolsDir, 'report-append-dispatch.cjs'));
const reworkCap = require(path.join(toolsDir, 'lib', 'rework-cap.cjs'));
const { renderReportComment, findReportNote } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));
const { renderAnswer, renderQuestion } = require(path.join(toolsDir, 'lib', 'park-schema.cjs'));
const policy = require(path.join(toolsDir, '..', 'policy.cjs'));

const textOf = (res) => res.content[0].text;

const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };
const items = new Map();
const notesByIssue = new Map();
let nextNoteId = 1000;

const MODEL = { family: 'sonnet', id: 'claude-sonnet-5-5' };
function mk(seq, role, kind, extra) {
  return Object.assign(
    {
      seq,
      role,
      kind,
      model: MODEL,
      agent_id: 'agent-' + seq,
      session_id: 'session-x',
      started: '2026-10-01T10:00:0' + (seq % 10) + '.000Z',
      ended: '2026-10-01T10:30:0' + (seq % 10) + '.000Z',
      input: null,
      output: null,
      cache_read: null,
      cache_write: null,
      cache_write_1h: null,
      tokens: null,
    },
    extra || {},
  );
}

function seedTask(iid, labels, dispatches) {
  const description = policy.renderDescription({ summary: 'body', summaryLanguage: 'en', english: 'body', dependsOn: [] });
  if (!description.ok) throw new Error('fixture: renderDescription failed');
  items.set(iid, { iid, gid: 'gid://gitlab/WorkItem/' + iid, title: 'task ' + iid, state: 'opened', description: description.text, labels: new Set(labels) });
  const reportNote = {
    id: nextNoteId++,
    body: renderReportComment({
      schema: 'kekrop-task-report/1',
      task: iid,
      issue: null,
      branch: 'task/' + iid + '-fixture',
      mr: null,
      dispatches,
      draft: true,
      adoptionEntryText: null,
      followUpsText: null,
    }),
  };
  const answer = {
    id: nextNoteId++,
    body: renderAnswer({ taskIid: iid, text: 'yes, two more rounds', answered: '2026-10-01T11:00:00.000Z', recordedFromChat: false }),
  };
  const question = {
    id: nextNoteId++,
    body: renderQuestion({ taskIid: iid, role: 'architect', stage: 'status::impl', text: 'cap hit, allow more?', asked: '2026-10-01T10:59:00.000Z' }),
  };
  const prose = { id: nextNoteId++, body: 'just a free-prose comment' };
  notesByIssue.set(iid, [reportNote, question, answer, prose]);
  return { reportNoteId: reportNote.id, questionId: question.id, answerId: answer.id, proseId: prose.id };
}

function reportOf(iid) {
  const found = findReportNote(notesByIssue.get(iid));
  return found.report;
}

function shapeNode(item) {
  return {
    id: item.gid,
    iid: String(item.iid),
    title: item.title,
    state: 'OPEN',
    workItemType: { name: 'Task' },
    widgets: [{ description: item.description }, { labels: { nodes: Array.from(item.labels).map((t) => ({ title: t })) } }],
  };
}

function handleGraphQL(body) {
  const q = String(body.query || '');
  const variables = body.variables || {};
  if (q.indexOf('workItemTypes') !== -1) {
    return { data: { project: { workItemTypes: { nodes: [{ id: TYPE_GIDS.Issue, name: 'Issue' }, { id: TYPE_GIDS.Task, name: 'Task' }] } } } };
  }
  if (q.indexOf('workItems(iids') !== -1) {
    const iids = (variables.iids || []).map(Number);
    return { data: { project: { workItems: { nodes: iids.map((i) => items.get(i)).filter(Boolean).map(shapeNode) } } } };
  }
  return { errors: [{ message: 'stub: unrecognized GraphQL query' }] };
}

const requestLog = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const pathname = new URL(req.url, 'http://stub.invalid').pathname;
    let parsedBody = {};
    if (bodyText) {
      try { parsedBody = JSON.parse(bodyText); } catch (e) { parsedBody = {}; }
    }
    requestLog.push({ method: req.method, pathname, body: parsedBody });
    const send = (status, obj, h) => {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, h));
      res.end(JSON.stringify(obj));
    };
    if (req.method === 'POST' && pathname === '/api/graphql') return send(200, handleGraphQL(parsedBody));
    const base = '/api/v4/projects/' + PROJECT_ID;
    if (req.method === 'GET' && pathname === base) return send(200, { id: PROJECT_ID, path_with_namespace: FULL_PATH, default_branch: 'master' });
    const issueMatch = pathname.match(new RegExp('^' + base.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)$'));
    if (issueMatch) {
      const item = items.get(Number(issueMatch[1]));
      if (!item) return send(404, { message: '404 Issue Not Found' });
      if (req.method === 'GET') return send(200, { iid: item.iid, title: item.title, state: item.state });
      if (req.method === 'PUT') {
        if (typeof parsedBody.add_labels === 'string' && parsedBody.add_labels.trim() !== '') parsedBody.add_labels.split(',').forEach((l) => item.labels.add(l));
        if (typeof parsedBody.remove_labels === 'string' && parsedBody.remove_labels.trim() !== '') parsedBody.remove_labels.split(',').forEach((l) => item.labels.delete(l));
        return send(200, { iid: item.iid, title: item.title, state: item.state, labels: Array.from(item.labels) });
      }
    }
    const collection = pathname.match(new RegExp('^' + base.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes$'));
    if (collection && req.method === 'GET') return send(200, notesByIssue.get(Number(collection[1])) || [], { 'X-Next-Page': '' });
    const noteItem = pathname.match(new RegExp('^' + base.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes\\/(\\d+)$'));
    if (noteItem) {
      const note = (notesByIssue.get(Number(noteItem[1])) || []).find((n) => n.id === Number(noteItem[2]));
      if (!note) return send(404, { message: '404 Note Not Found' });
      if (req.method === 'GET') return send(200, note);
      if (req.method === 'PUT') {
        note.body = parsedBody.body;
        return send(200, note);
      }
    }
    send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
  });
});

function listen() {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

const notePuts = (iid) => requestLog.filter((r) => r.method === 'PUT' && new RegExp('/issues/' + iid + '/notes/').test(r.pathname)).length;
const labelPuts = (iid) => requestLog.filter((r) => r.method === 'PUT' && new RegExp('/issues/' + iid + '$').test(r.pathname)).length;

// A review loop already holding `n` counted coder rework rounds, each followed by a reviewer re-review
// (which must never be counted): coder initial, reviewer initial, then (coder rework, reviewer rework) x n.
function reviewLoopWith(n) {
  const out = [mk(1, 'coder', 'initial'), mk(2, 'reviewer', 'initial')];
  for (let i = 0; i < n; i += 1) {
    out.push(mk(out.length + 1, 'coder', 'rework'));
    out.push(mk(out.length + 1, 'reviewer', 'rework'));
  }
  return out;
}

async function append(iid, entry, overrideCap) {
  requestLog.length = 0;
  const args = { taskIid: iid, entry: Object.assign({ model: MODEL, agent_id: 'agent-new' }, entry) };
  if (overrideCap !== undefined) args.overrideCap = overrideCap;
  const res = await appendDispatch.handler(args);
  return { res, text: textOf(res), puts: notePuts(iid) };
}

async function transition(iid, to, dispatch, overrideCap) {
  requestLog.length = 0;
  const args = { iid, to };
  if (dispatch) args.dispatch = Object.assign({ model: MODEL, agent_id: 'agent-new' }, dispatch);
  else args.notDispatching = 'cap oracle: nobody dispatched';
  if (overrideCap !== undefined) args.overrideCap = overrideCap;
  const res = await statusTransition.handler(args);
  return { res, text: textOf(res), notePuts: notePuts(iid), labelPuts: labelPuts(iid) };
}

async function accept(iid, to, dispatch, overrideCap) {
  requestLog.length = 0;
  const args = { iid, to, dispatch: Object.assign({ model: MODEL, agent_id: 'agent-new' }, dispatch) };
  if (overrideCap !== undefined) args.overrideCap = overrideCap;
  const res = await handoffAccept.handler(args);
  return { res, text: textOf(res), notePuts: notePuts(iid), labelPuts: labelPuts(iid) };
}

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');

  const configPath = path.join(workDir, 'rework-cap-project-config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: FULL_PATH,
      projectId: PROJECT_ID,
      defaultBranch: 'main',
      labels: { repo: 'repo::example' },
      roles: {},
      naming: {},
      reworkCap: { review: 2, qa: 3 },
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = configPath;
  require(path.join(toolsDir, '..', 'context.cjs')).loadAndCacheProjectConfig();

  const CODER_REWORK = { role: 'coder', kind: 'rework' };

  // 1. under the cap: one counted round recorded, cap 2 -> allowed, no override recorded.
  {
    seedTask(600, ['kind::chore', 'status::impl'], reviewLoopWith(1));
    const a = await append(600, CODER_REWORK);
    assertTrue('under-ok', a.res.isError === false, a.text);
    assertEq('under-one-write', a.puts, 1);
    const body = JSON.parse(a.text);
    assertEq('under-echo', body.reworkCap, { loop: 'review', roundsBefore: 1, cap: 2, overridden: false });
    const last = reportOf(600).dispatches.slice(-1)[0];
    assertTrue('under-no-capOverride', last.capOverride === undefined, JSON.stringify(last));
    assertTrue('under-no-mergeOnly', last.mergeOnly === undefined, JSON.stringify(last));
  }

  // 2. at the cap: refused, naming count/cap/loop and the park step; nothing written.
  const t2 = seedTask(601, ['kind::chore', 'status::impl'], reviewLoopWith(2));
  {
    const a = await append(601, CODER_REWORK);
    assertTrue('at-cap-refused', a.res.isError === true, a.text);
    assertTrue('at-cap-rule', /rework-cap/.test(a.text), a.text);
    assertTrue('at-cap-names-count', /2 rework round\(s\) already recorded/.test(a.text), a.text);
    assertTrue('at-cap-names-cap', /cap 2/.test(a.text), a.text);
    assertTrue('at-cap-names-loop', /"review" loop/.test(a.text), a.text);
    assertTrue('at-cap-names-park', /status::awaiting-answer/.test(a.text) && /park_ask/.test(a.text), a.text);
    assertTrue('at-cap-names-override', /overrideCap/.test(a.text) && /park_answer/.test(a.text), a.text);
    assertEq('at-cap-no-write', a.puts, 0);
    assertEq('at-cap-report-unchanged', reportOf(601).dispatches.length, 6);
  }

  // 3. override with the park answer comment: allowed, recorded.
  {
    const a = await append(601, CODER_REWORK, { answerNoteId: t2.answerId });
    assertTrue('override-ok', a.res.isError === false, a.text);
    const last = reportOf(601).dispatches.slice(-1)[0];
    assertEq('override-seq', last.seq, 7);
    assertTrue('override-recorded', last.capOverride && last.capOverride.answerNoteId === t2.answerId, JSON.stringify(last));
    assertEq('override-fields', [last.capOverride.grantRounds, last.capOverride.loop, last.capOverride.priorRounds, last.capOverride.cap], [1, 'review', 2, 2]);
    assertEq('override-role', last.capOverride.role, 'coder');
    assertTrue('override-stamped', typeof last.capOverride.at === 'string' && last.capOverride.at !== '', JSON.stringify(last.capOverride));
    assertEq('override-echo', JSON.parse(a.text).reworkCap.overridden, true);
  }

  // 5 (first half). the same answer authorised ONE round (default grant): a second use is refused.
  {
    const a = await append(601, CODER_REWORK, { answerNoteId: t2.answerId });
    assertTrue('exhausted-refused', a.res.isError === true, a.text);
    assertTrue('exhausted-rule', /rework-cap-override-exhausted/.test(a.text), a.text);
    assertTrue('exhausted-names-seq', /seq 7/.test(a.text), a.text);
    assertEq('exhausted-no-write', a.puts, 0);
    assertEq('exhausted-report-unchanged', reportOf(601).dispatches.length, 7);
  }

  // 4. override without an answer reference / naming a bad comment: refused, nothing written.
  {
    const t = seedTask(602, ['kind::chore', 'status::impl'], reviewLoopWith(2));
    const none = await append(602, CODER_REWORK);
    assertTrue('no-override-refused', none.res.isError === true && /rework-cap/.test(none.text), none.text);
    const noId = await append(602, CODER_REWORK, {});
    // The transport layer would refuse the missing id; a direct call must refuse too.
    assertTrue('override-without-id-refused', noId.res.isError === true, noId.text);
    const missing = await append(602, CODER_REWORK, { answerNoteId: 999999 });
    assertTrue('override-missing-note-refused', missing.res.isError === true && /not a comment of this Task/.test(missing.text), missing.text);
    const prose = await append(602, CODER_REWORK, { answerNoteId: t.proseId });
    assertTrue('override-prose-refused', prose.res.isError === true && /not a kekrop-task-park\/1 answer/.test(prose.text), prose.text);
    const question = await append(602, CODER_REWORK, { answerNoteId: t.questionId });
    assertTrue('override-question-refused', question.res.isError === true && /not a kekrop-task-park\/1 answer/.test(question.text), question.text);
    const report = await append(602, CODER_REWORK, { answerNoteId: t.reportNoteId });
    assertTrue('override-report-note-refused', report.res.isError === true && /not a kekrop-task-park\/1 answer/.test(report.text), report.text);
    assertEq('override-bad-no-write', [none.puts, noId.puts, missing.puts, prose.puts, question.puts, report.puts], [0, 0, 0, 0, 0, 0]);
    assertEq('override-bad-report-unchanged', reportOf(602).dispatches.length, 6);
  }

  // 5 (second half). grantRounds 2: exactly two beyond-cap rounds on one answer.
  {
    const t = seedTask(603, ['kind::chore', 'status::impl'], reviewLoopWith(2));
    const first = await append(603, CODER_REWORK, { answerNoteId: t.answerId, grantRounds: 2 });
    const second = await append(603, CODER_REWORK, { answerNoteId: t.answerId });
    const third = await append(603, CODER_REWORK, { answerNoteId: t.answerId, grantRounds: 9 });
    assertTrue('grant-first-ok', first.res.isError === false, first.text);
    assertTrue('grant-second-ok', second.res.isError === false, second.text);
    assertTrue('grant-third-refused', third.res.isError === true && /rework-cap-override-exhausted/.test(third.text), third.text);
    const d = reportOf(603).dispatches;
    assertEq('grant-recorded-grant', [d[6].capOverride.grantRounds, d[7].capOverride.grantRounds], [2, 2]);
    assertEq('grant-prior-rounds-grow', [d[6].capOverride.priorRounds, d[7].capOverride.priorRounds], [2, 3]);
  }

  // 6. mergeOnly: at the cap it is allowed, flagged, and does not raise the count.
  {
    seedTask(604, ['kind::chore', 'status::impl'], reviewLoopWith(2));
    const m = await append(604, { role: 'coder', kind: 'rework', mergeOnly: true });
    assertTrue('merge-only-ok-at-cap', m.res.isError === false, m.text);
    const last = reportOf(604).dispatches.slice(-1)[0];
    assertEq('merge-only-flag-persisted', last.mergeOnly, true);
    assertTrue('merge-only-no-capOverride', last.capOverride === undefined, JSON.stringify(last));
    assertEq('merge-only-echo-not-counted', JSON.parse(m.text).reworkCap, null);
    const again = await append(604, { role: 'coder', kind: 'rework', mergeOnly: true });
    assertTrue('merge-only-repeatable', again.res.isError === false, again.text);
    const real = await append(604, CODER_REWORK);
    assertTrue('merge-only-did-not-consume-cap', real.res.isError === true && /2 rework round\(s\) already recorded/.test(real.text), real.text);
    const bad = await append(604, { role: 'coder', kind: 'initial', mergeOnly: true });
    assertTrue('merge-only-initial-refused', bad.res.isError === true && /dispatch-merge-only/.test(bad.text), bad.text);
    const notTrue = await append(604, { role: 'coder', kind: 'rework', mergeOnly: false });
    assertTrue('merge-only-false-refused', notTrue.res.isError === true && /dispatch-merge-only/.test(notTrue.text), notTrue.text);
  }

  // 7. loops are counted apart.
  {
    // reviewer re-review entries are never rounds: only the coder entries count (checked in 1/2 via counts).
    // A qa loop after a full review loop starts at zero and uses reworkCap.qa (3).
    const base = reviewLoopWith(2).concat([mk(7, 'qa', 'initial')]);
    seedTask(605, ['kind::chore', 'status::impl'], base);
    const q1 = await append(605, CODER_REWORK);
    assertTrue('qa-loop-first-ok', q1.res.isError === false, q1.text);
    assertEq('qa-loop-echo', JSON.parse(q1.text).reworkCap, { loop: 'qa', roundsBefore: 0, cap: 3, overridden: false });
    await append(605, { role: 'qa', kind: 'rework' });
    const q2 = await append(605, CODER_REWORK);
    await append(605, { role: 'qa', kind: 'rework' });
    const q3 = await append(605, CODER_REWORK);
    assertTrue('qa-loop-rounds-2-3-ok', q2.res.isError === false && q3.res.isError === false, q2.text + ' | ' + q3.text);
    await append(605, { role: 'qa', kind: 'rework' });
    const q4 = await append(605, CODER_REWORK);
    assertTrue('qa-loop-cap-3-refused', q4.res.isError === true && /"qa" loop/.test(q4.text) && /cap 3/.test(q4.text), q4.text);
    // The review loop is untouched by the qa rounds.
    const d = reportOf(605).dispatches;
    assertEq('qa-loop-no-leak-into-review', d.filter((x) => x.role === 'coder' && x.kind === 'rework').length, 5);

    // A fix before any verifier is the "pipeline" loop, on the review cap.
    seedTask(606, ['kind::chore', 'status::impl'], [mk(1, 'coder', 'initial'), mk(2, 'coder', 'rework'), mk(3, 'coder', 'rework')]);
    const p = await append(606, CODER_REWORK);
    assertTrue('pipeline-loop-refused', p.res.isError === true && /"pipeline" loop/.test(p.text) && /cap 2/.test(p.text), p.text);
  }

  // 8. status_transition: refused beyond the cap with no label PUT and no report write; the override moves and records.
  {
    const t = seedTask(607, ['kind::chore', 'status::review'], reviewLoopWith(2));
    const refused = await transition(607, 'status::impl', { role: 'coder', kind: 'rework' });
    assertTrue('st-refused', refused.res.isError === true && /rework-cap/.test(refused.text), refused.text);
    assertTrue('st-names-park', /status::awaiting-answer/.test(refused.text) && /park_ask/.test(refused.text), refused.text);
    assertEq('st-no-label-put', refused.labelPuts, 0);
    assertEq('st-no-report-write', refused.notePuts, 0);
    assertTrue('st-label-untouched', items.get(607).labels.has('status::review'), '');
    assertEq('st-report-unchanged', reportOf(607).dispatches.length, 6);

    const bad = await transition(607, 'status::impl', { role: 'coder', kind: 'rework' }, { answerNoteId: t.proseId });
    assertTrue('st-bad-override-refused', bad.res.isError === true && bad.labelPuts === 0 && bad.notePuts === 0, bad.text);

    const ok = await transition(607, 'status::impl', { role: 'coder', kind: 'rework' }, { answerNoteId: t.answerId });
    assertTrue('st-override-ok', ok.res.isError === false, ok.text);
    assertEq('st-override-one-label-put', ok.labelPuts, 1);
    assertTrue('st-override-now-impl', items.get(607).labels.has('status::impl'), '');
    assertEq('st-override-echo', JSON.parse(ok.text).reworkCap.overridden, true);
    const last = reportOf(607).dispatches.slice(-1)[0];
    assertEq('st-override-recorded', last.capOverride && last.capOverride.answerNoteId, t.answerId);
  }

  // 8b. handoff_accept: the same gate, with handoff::done kept on a refusal.
  {
    const t = seedTask(610, ['kind::chore', 'status::review', 'handoff::done'], reviewLoopWith(2));
    const refused = await accept(610, 'status::impl', { role: 'coder', kind: 'rework' });
    assertTrue('ha-refused', refused.res.isError === true && /rework-cap/.test(refused.text), refused.text);
    assertTrue('ha-names-park', /status::awaiting-answer/.test(refused.text) && /park_ask/.test(refused.text), refused.text);
    assertEq('ha-no-label-put', refused.labelPuts, 0);
    assertEq('ha-no-report-write', refused.notePuts, 0);
    assertTrue('ha-handoff-done-kept', items.get(610).labels.has('handoff::done') && items.get(610).labels.has('status::review'), '');
    assertEq('ha-report-unchanged', reportOf(610).dispatches.length, 6);

    const ok = await accept(610, 'status::impl', { role: 'coder', kind: 'rework' }, { answerNoteId: t.answerId });
    assertTrue('ha-override-ok', ok.res.isError === false, ok.text);
    assertEq('ha-override-one-label-put', ok.labelPuts, 1);
    assertTrue('ha-override-moved', items.get(610).labels.has('status::impl') && !items.get(610).labels.has('handoff::done'), '');
    assertEq('ha-override-echo', JSON.parse(ok.text).reworkCap.overridden, true);
    const last = reportOf(610).dispatches.slice(-1)[0];
    assertEq('ha-override-recorded', last.capOverride && last.capOverride.answerNoteId, t.answerId);
  }

  // 9. notDispatching and initial rounds are never gated, even at the cap.
  {
    seedTask(608, ['kind::chore', 'status::review'], reviewLoopWith(2));
    const nd = await transition(608, 'status::impl', null);
    assertTrue('not-dispatching-not-gated', nd.res.isError === false, nd.text);
    seedTask(609, ['kind::chore', 'status::impl'], reviewLoopWith(2));
    const ini = await append(609, { role: 'coder', kind: 'initial' });
    assertTrue('initial-not-gated', ini.res.isError === false, ini.text);
  }

  // 10. the default cap is 3 when the config declares none.
  {
    const cfg = { reworkCap: { review: null, qa: null } };
    const three = reviewLoopWith(3);
    const two = reviewLoopWith(2);
    const entry = { role: 'coder', kind: 'rework' };
    const atTwo = reworkCap.evaluate({ taskIid: 1, dispatches: two, entry, notes: [], config: cfg });
    const atThree = reworkCap.evaluate({ taskIid: 1, dispatches: three, entry, notes: [], config: cfg });
    assertTrue('default-cap-allows-third', atTwo.ok === true && atTwo.cap === 3 && /vendored default/.test(atTwo.capFrom), JSON.stringify(atTwo));
    assertTrue('default-cap-refuses-fourth', atThree.ok === false && atThree.cap === 3 && atThree.count === 3, JSON.stringify(atThree));
  }

  // 11. (Task #751) the counter is per (loop, implementer role), same cap value for each role (review cap = 2).
  {
    const TW_REWORK = { role: 'tech-writer', kind: 'rework' };
    // Coder is AT the cap (2 rounds) and the tech-writer has none: the tech-writer's round is allowed.
    seedTask(620, ['kind::chore', 'status::impl'], reviewLoopWith(2));
    const twFirst = await append(620, TW_REWORK);
    assertTrue('role-coder-at-cap-tw-allowed', twFirst.res.isError === false && !('capOverride' in reportOf(620).dispatches.slice(-1)[0]), twFirst.text);

    // Tech-writer reaches ITS cap (a second round is still allowed, the third is refused) ...
    const twSecond = await append(620, TW_REWORK);
    assertTrue('role-tw-second-allowed', twSecond.res.isError === false, twSecond.text);
    const twThird = await append(620, TW_REWORK);
    assertTrue('role-tw-at-cap-refused', twThird.res.isError === true && /rework-cap/.test(twThird.text), twThird.text);
    assertTrue('role-refusal-names-role', /role "tech-writer"/.test(twThird.text), twThird.text);
    assertTrue('role-refusal-names-loop-count-cap', /"review" loop/.test(twThird.text) && /2 rework round\(s\) already recorded/.test(twThird.text) && /cap 2/.test(twThird.text), twThird.text);
    assertEq('role-tw-refused-no-write', twThird.puts, 0);
    // ... while the coder (also at its own cap) is judged on its own counter, not the tech-writer's.
    const coderAtCap = await append(620, CODER_REWORK);
    assertTrue('role-coder-own-counter', coderAtCap.res.isError === true && /role "coder"/.test(coderAtCap.text) && /2 rework round\(s\)/.test(coderAtCap.text), coderAtCap.text);

    // Tech-writer at the cap, coder under it: the coder's next round is allowed.
    const twLoop = reviewLoopWith(1); // coder: 1 counted round
    twLoop.push(mk(twLoop.length + 1, 'tech-writer', 'rework'), mk(twLoop.length + 2, 'tech-writer', 'rework'));
    seedTask(621, ['kind::chore', 'status::impl'], twLoop);
    const coderAllowed = await append(621, CODER_REWORK);
    assertTrue('role-tw-at-cap-coder-allowed', coderAllowed.res.isError === false, coderAllowed.text);
    const twRefused = await append(621, TW_REWORK);
    assertTrue('role-tw-at-cap-own-refused', twRefused.res.isError === true && /role "tech-writer"/.test(twRefused.text), twRefused.text);

    // mergeOnly tech-writer rounds never count against the tech-writer.
    const mo = reviewLoopWith(0);
    for (let i = 0; i < 4; i += 1) mo.push(mk(mo.length + 1, 'tech-writer', 'rework', { mergeOnly: true }));
    mo.push(mk(mo.length + 1, 'tech-writer', 'rework'));
    seedTask(622, ['kind::chore', 'status::impl'], mo);
    const moOk = await append(622, TW_REWORK);
    assertTrue('role-mergeonly-excluded', moOk.res.isError === false, moOk.text);

    // The override is per role and records the role it lifted; the coder's counter is unaffected by it.
    const t = seedTask(623, ['kind::chore', 'status::impl'], twLoop);
    const ov = await append(623, TW_REWORK, { answerNoteId: t.answerId });
    assertTrue('role-override-ok', ov.res.isError === false, ov.text);
    const ovEntry = reportOf(623).dispatches.slice(-1)[0];
    assertEq('role-override-fields', [ovEntry.capOverride.role, ovEntry.capOverride.loop, ovEntry.capOverride.priorRounds, ovEntry.capOverride.cap], ['tech-writer', 'review', 2, 2]);
    assertTrue('role-override-coder-still-under', (await append(623, CODER_REWORK)).res.isError === false, 'coder under its own cap must stay allowed');

    // Single-implementer Task: one role, one counter, exactly as before (pure decision, both sides of the cap).
    const cfg = { reworkCap: { review: 2, qa: 3 } };
    const e = { role: 'coder', kind: 'rework' };
    const one = reworkCap.evaluate({ taskIid: 1, dispatches: reviewLoopWith(1), entry: e, notes: [], config: cfg });
    const two = reworkCap.evaluate({ taskIid: 1, dispatches: reviewLoopWith(2), entry: e, notes: [], config: cfg });
    assertTrue('role-single-implementer-allowed', one.ok === true && one.count === 1 && one.role === 'coder', JSON.stringify(one));
    assertTrue('role-single-implementer-refused', two.ok === false && two.count === 2 && two.role === 'coder', JSON.stringify(two));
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
    'OK: all mcp-gitlab-rework-cap.test.sh cases passed (a rework round under the cap is recorded; at the cap it is ' +
      'refused naming count/cap/loop and the park step with nothing written; an override with a real park answer ' +
      'passes and is recorded on the entry; an override without an id, naming a missing comment, a free-prose ' +
      'comment, a question or the report note is refused; one answer authorises exactly its grantRounds; mergeOnly ' +
      'rounds are recorded but never counted and mergeOnly on an initial round is refused; review/qa/pipeline loops ' +
      'are counted apart and re-verification entries never count; status_transition and handoff_accept refuse with no label PUT and ' +
      'no report write and moves with a valid override; notDispatching and initial rounds are never gated; the ' +
      'default cap is 3; the counter is per (loop, implementer role): a coder at the cap does not block a ' +
      'tech-writer round, a tech-writer at the cap is refused naming its role while a coder round passes, mergeOnly ' +
      'rounds are excluded per role and the override records the role)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
  server.close();
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
