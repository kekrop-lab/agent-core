#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the all-null-token-split refusal report_finalize gained under
# #479 (`#476`'s third and last Task) — the one case this whole tool family
# cannot mine the data for itself: the split lives in a LOCAL Claude Code
# session transcript, and this MCP server has no session awareness at all
# (`tooling/mine-dispatch-tokens.cjs`'s own header, `core/task-close.md`'s
# "the token fields are not part of that live capture" bullet). Same shape
# and spirit as tests/mcp-gitlab-report-outcome.test.sh, deliberately a
# SEPARATE file rather than an addition to tests/mcp-gitlab-report.test.sh:
# #479 and two sibling Tasks (#477, #478) touch the report tooling
# concurrently, and a narrowly-scoped file here never collides with edits
# the siblings make to the existing one. Deliberately at the repository
# ROOT, outside every vendored layer — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Picked up
# by the shared mcp-gitlab-test CI job via its tests/mcp-gitlab-*.test.sh
# glob — this file adds no CI job of its own.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server this file starts itself, on loopback (127.0.0.1, ephemeral
# port), using Node's stdlib `http` module (the same recipe
# tests/mcp-gitlab-report.test.sh/-report-outcome.test.sh already use), and
# a throwaway PAT file written into a scratch directory. Invoked directly
# under `node`/`sh`, never through the harness's own MCP tool dispatch
# (.claude/field-notes.md §12 — a live MCP server process caches its
# tool modules at startup, so exercising the CHANGE this way would silently
# prove nothing about code edited after that process last started).
#
# Scenarios:
#   1. report_finalize refuses a non-empty dispatches[] whose every entry
#      carries an all-null token split (all six fields null/absent),
#      naming both tooling/mine-dispatch-tokens.cjs and report_patch_dispatch
#      in the refusal text, rule "token-split-unmeasured".
#   2. The same refusal fires when there is more than one dispatches[]
#      entry and EVERY one of them is unmeasured — not merely the first.
#   3. The refusal above leaves the report untouched (still draft, no
#      tokensUnavailable persisted) — the same "nothing mutated on refusal"
#      discipline every other oracle in this family already proves.
#   4. report_finalize does NOT refuse when at least one dispatches[] entry
#      already carries a measured split, even if another entry on the same
#      report is still unmeasured.
#   5. report_finalize does NOT refuse an EMPTY dispatches[] (a pure tracker
#      chore, never dispatched to an execution role) — nothing to demand a
#      split for.
#   6. The escape: a non-empty "tokensUnavailable" reason string is accepted
#      in place of a measured split on an all-null dispatches[], finalizes
#      successfully, and is persisted on the report — round-tripped
#      byte-for-byte via report_get.
#   7. tokensUnavailable, when supplied, must itself be a non-empty string —
#      an empty/whitespace-only string is refused (rule
#      "token-split-unavailable-reason"), and mutates nothing, exactly like
#      case 3.
#   8. tokensUnavailable omitted entirely (the ordinary case, split already
#      measured) persists as null — backward-compatible with every report
#      finalized before this field existed.
#   9. tokensUnavailable, when supplied even though the split IS already
#      measured (not strictly needed to pass the refusal), is still
#      persisted as given rather than silently dropped.
#
# Usage: sh tests/mcp-gitlab-report-token-split-refusal.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-token-split-refusal-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (field-notes.md §3's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way tests/mcp-gitlab-report.test.sh's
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-split-refusal-1234567890\n', 'utf8');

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
const reportAppendDispatch = loadTool('report-append-dispatch.cjs');
const reportFinalize = loadTool('report-finalize.cjs');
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
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/compare' && req.method === 'GET') {
      const from = url.searchParams.get('from');
      const to = url.searchParams.get('to');
      const cmp = compareOverrideByKey[from + '|' + to] || { commits: [], diffs: [] };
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

const MEASURED_SPLIT = { input: 100, output: 50, cache_read: 10, cache_write: 5, cache_write_1h: 2, tokens: 165 };
const NULL_SPLIT = { input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null };
const VALID_FIELDS = { code: { commits: 1, files_changed: 1, loc_added: 1, loc_removed: 0, modules: ['tooling'], tests_added: 0 } };

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  let taskIid = 200;
  async function freshTask() {
    taskIid += 1;
    const open = await reportOpen.handler({ taskIid, issue: null, branch: 'task/' + taskIid + '-x' });
    assertTrue('setup-report-open-' + taskIid, open.isError === false, JSON.stringify(open));
    return taskIid;
  }

  async function appendEntry(iid, split) {
    const res = await reportAppendDispatch.handler({
      taskIid: iid,
      entry: Object.assign({ role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'claude-sonnet-5' } }, split),
    });
    assertTrue('setup-append-' + iid, res.isError === false, JSON.stringify(res));
  }

  function finalizeArgs(iid, extra) {
    return Object.assign(
      {
        taskIid: iid,
        mr: null,
        adoptionEntryText: 'no adoption entry: test',
        followUpsText: 'no follow-ups',
        fields: VALID_FIELDS,
      },
      extra || {},
    );
  }

  // ===== Case 1: refused — single entry, all-null split, no escape ======
  const t1 = await freshTask();
  await appendEntry(t1, NULL_SPLIT);
  const r1 = await reportFinalize.handler(finalizeArgs(t1));
  assertTrue(
    'case1-refused',
    r1.isError === true && /token-split-unmeasured/.test(r1.content[0].text),
    JSON.stringify(r1),
  );
  assertTrue(
    'case1-names-miner-and-patch-tool',
    /mine-dispatch-tokens\.cjs/.test(r1.content[0].text) && /report_patch_dispatch/.test(r1.content[0].text),
    JSON.stringify(r1),
  );

  // ===== Case 2: refused — several entries, EVERY one unmeasured ========
  const t2 = await freshTask();
  await appendEntry(t2, NULL_SPLIT);
  await appendEntry(t2, {}); // omitted entirely, same as explicit null
  const r2 = await reportFinalize.handler(finalizeArgs(t2));
  assertTrue(
    'case2-refused-multi-entry-all-null',
    r2.isError === true && /token-split-unmeasured/.test(r2.content[0].text),
    JSON.stringify(r2),
  );

  // ===== Case 3: refusal leaves the report untouched =====================
  const t1After = JSON.parse((await reportGet.handler({ taskIid: t1 })).content[0].text).report;
  assertTrue('case3-still-draft', t1After.draft === true, JSON.stringify(t1After));
  assertTrue('case3-no-tokens-unavailable', t1After.tokensUnavailable == null, JSON.stringify(t1After));

  // ===== Case 4: NOT refused — at least one entry already measured ======
  const t4 = await freshTask();
  await appendEntry(t4, MEASURED_SPLIT);
  await appendEntry(t4, NULL_SPLIT);
  const r4 = await reportFinalize.handler(finalizeArgs(t4));
  assertTrue('case4-not-refused-mixed-entries', r4.isError === false, JSON.stringify(r4));
  const t4After = JSON.parse((await reportGet.handler({ taskIid: t4 })).content[0].text).report;
  assertTrue('case4-finalized', t4After.draft === false, JSON.stringify(t4After));

  // ===== Case 5: NOT refused — dispatches[] genuinely empty ==============
  const t5 = await freshTask();
  const r5 = await reportFinalize.handler(finalizeArgs(t5));
  assertTrue('case5-not-refused-empty-dispatches', r5.isError === false, JSON.stringify(r5));

  // ===== Case 6: the escape — tokensUnavailable accepted, persisted, =====
  // round-tripped via report_get.
  const t6 = await freshTask();
  await appendEntry(t6, NULL_SPLIT);
  const r6 = await reportFinalize.handler(
    finalizeArgs(t6, { tokensUnavailable: 'transcript rotated away before it could be mined' }),
  );
  assertTrue('case6-escape-accepted', r6.isError === false, JSON.stringify(r6));
  const t6After = JSON.parse((await reportGet.handler({ taskIid: t6 })).content[0].text).report;
  assertTrue('case6-finalized', t6After.draft === false, JSON.stringify(t6After));
  assertEq('case6-reason-round-trip', t6After.tokensUnavailable, 'transcript rotated away before it could be mined');

  // ===== Case 7: tokensUnavailable, when supplied, must be non-empty =====
  const t7 = await freshTask();
  await appendEntry(t7, NULL_SPLIT);
  const r7empty = await reportFinalize.handler(finalizeArgs(t7, { tokensUnavailable: '' }));
  assertTrue(
    'case7-empty-reason-refused',
    r7empty.isError === true && /token-split-unavailable-reason/.test(r7empty.content[0].text),
    JSON.stringify(r7empty),
  );
  const r7whitespace = await reportFinalize.handler(finalizeArgs(t7, { tokensUnavailable: '   ' }));
  assertTrue(
    'case7-whitespace-reason-refused',
    r7whitespace.isError === true && /token-split-unavailable-reason/.test(r7whitespace.content[0].text),
    JSON.stringify(r7whitespace),
  );
  const t7After = JSON.parse((await reportGet.handler({ taskIid: t7 })).content[0].text).report;
  assertTrue('case7-still-draft', t7After.draft === true, JSON.stringify(t7After));

  // ===== Case 8: tokensUnavailable omitted -> persists as null ===========
  const t8 = await freshTask();
  await appendEntry(t8, MEASURED_SPLIT);
  const r8 = await reportFinalize.handler(finalizeArgs(t8));
  assertTrue('case8-finalize-ok', r8.isError === false, JSON.stringify(r8));
  const t8After = JSON.parse((await reportGet.handler({ taskIid: t8 })).content[0].text).report;
  assertTrue('case8-tokens-unavailable-null', t8After.tokensUnavailable === null, JSON.stringify(t8After));

  // ===== Case 9: tokensUnavailable supplied though not strictly needed ===
  const t9 = await freshTask();
  await appendEntry(t9, MEASURED_SPLIT);
  const r9 = await reportFinalize.handler(finalizeArgs(t9, { tokensUnavailable: 'supplied even though unneeded' }));
  assertTrue('case9-finalize-ok', r9.isError === false, JSON.stringify(r9));
  const t9After = JSON.parse((await reportGet.handler({ taskIid: t9 })).content[0].text).report;
  assertEq('case9-reason-still-persisted', t9After.tokensUnavailable, 'supplied even though unneeded');

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    'OK: all mcp-gitlab-report-token-split-refusal.test.sh cases passed (report_finalize refuses a non-empty ' +
      'dispatches[] whose every entry carries an all-null token split, naming mine-dispatch-tokens.cjs and ' +
      'report_patch_dispatch, incl. the multi-entry-all-null case; never refuses when at least one entry is ' +
      'measured or dispatches[] is empty; every refusal mutates nothing; the tokensUnavailable escape is ' +
      'accepted, persisted and round-tripped via report_get, refused itself when empty/whitespace, omitted ' +
      'persists as null, and supplied-but-unneeded still persists)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
