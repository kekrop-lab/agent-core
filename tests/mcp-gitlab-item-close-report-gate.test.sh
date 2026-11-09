#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-CLOSE-1 - item_close refuses a Task with no report, a draft, a shape-invalid or an incomplete report
#   REP-CLOSE-2 - the non-null check of route/timing/pipelines/code is repeated at close time (scenario 4b)
#   REP-CLOSE-3 - mr null without an outcome is refused at close time (scenario 4)
# ---------------------------------------------------------------------------
# Oracle for item-close.cjs's own Task-arm REPORT GATE (agent-core Task #486,
# "Completeness at close" pinned decision 7): "Closing a Task refuses when
# the Task carries no report at all, when its report is still draft: true,
# or when that report does not pass the finalized profile". Deliberately a
# NEW, standalone file rather than an addition to the already-large
# tests/mcp-gitlab-status.test.sh (which already exercises item_close's own
# status-transition/parent-sweep/handoff::done-sweep behavior end to end) —
# this file's whole subject is the ONE new gate #486 adds on top, and keeps
# its own stub minimal (no hierarchy widget, no parent-sweep fixtures) rather
# than growing that file's already-substantial stub further for an unrelated
# concern.
#
# Same shape and spirit as tests/mcp-gitlab-status.test.sh and
# tests/mcp-gitlab-report.test.sh: deliberately at the repository ROOT,
# outside every vendored layer (core/, tooling/, stack/*) — nothing here is
# added to .claude/instructions.yml and the drift manifest does not grow.
# Picked up by the shared tests-core CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server this file starts itself, on loopback (127.0.0.1, ephemeral
# port), speaks both the GraphQL surface (workItems(iids:...)) and the REST
# surface (project, issues GET/PUT, issues/:iid/notes GET-list) item-close.cjs
# and report-schema.cjs's own findReportNote/listNotes actually call. Every
# report note fixture is injected directly into the stub's own note store
# via renderReportComment, the same technique tests/mcp-gitlab-report.test.sh
# already uses for its own synthetic-shape fixtures — never driven through a
# real report_open/report_finalize call, since several of the fixtures below
# (a schema-invalid dispatches[] entry) are deliberately shapes the real
# write path (report-persist.cjs's own chokepoint) now refuses to produce.
#
# Scenarios (per pinned decision 7's own three named refusals, plus the
# success case and the Issue-arm-untouched control):
#   1. No report note at all -> refused "task-has-no-report", before any
#      mutation (no PUT sent).
#   2. A report note exists but is still a draft (draft: true) -> refused
#      "task-report-still-draft", before any mutation.
#   3. A report note exists, draft: false, but is SCHEMA-INVALID (a legacy
#      dispatches[] entry whose "model" is a bare string, never {family,id})
#      -> refused "task-report-invalid", naming the field path.
#   4. A report note exists, draft: false, schema-VALID, but INCOMPLETE per
#      the hand-coded completeness rules (mr: null with no "outcome") ->
#      refused "task-report-incomplete" — the concrete "shape-valid but
#      incomplete report cannot close" case the Task's own Done-when list
#      names explicitly.
#  4b. (rework r1) A report note exists, draft: false, mr/outcome/review/qa
#      all fine, but "route" is null -> refused "task-report-incomplete" /
#      "finalized-field-missing" naming "route" — the SAME independent
#      non-null check runs for EVERY one of route/timing/pipelines/code, not
#      only mr/review/qa, so a report_correct_mined_fields call that reset
#      one of those four back to null after finalize is still caught here.
#   5. A report note exists, draft: false, schema-valid AND complete -> the
#      Task closes normally (the gate is not a blanket refusal).
#   6. The Issue arm is UNTOUCHED by this gate: an Issue with NO report note
#      at all still closes normally.
#
# Usage: sh tests/mcp-gitlab-item-close-report-gate.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-WI-13 — item_close on a Task needs a complete, valid report
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-item-close-report-gate-test.$$)"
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-item-close-gate-1234567890\n', 'utf8');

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

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

const itemClose = loadTool('item-close.cjs');
const { renderReportComment } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));

function textOf(res) {
  return res.content[0].text;
}

// ---- stub GitLab: REST + GraphQL, one project, in-memory work items ------
const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };
function gidWI(iid) {
  return 'gid://gitlab/WorkItem/' + iid;
}

const items = new Map();
function seed(iid, type, labels) {
  items.set(iid, { iid, gid: gidWI(iid), type, state: 'opened', labels: new Set(labels) });
}

// ---- notes fixtures: one report note per Task iid that needs one, injected
// directly (never through report_open/report_finalize — see this file's own
// header for why some of these shapes could never survive that real path
// any more).
const notesByIssue = new Map();
let nextNoteId = 1;
function injectReportNote(iid, report) {
  const note = { id: nextNoteId, body: renderReportComment(report) };
  nextNoteId += 1;
  if (!notesByIssue.has(iid)) notesByIssue.set(iid, []);
  notesByIssue.get(iid).push(note);
  return note.id;
}

function baseReport(iid, overrides) {
  return Object.assign(
    {
      schema: 'kekrop-task-report/1',
      task: iid,
      issue: null,
      branch: 'task/' + iid + '-x',
      mr: null,
      route: null,
      timing: null,
      dispatches: [],
      review: null,
      qa: null,
      pipelines: null,
      code: null,
      draft: true,
    },
    overrides,
  );
}

// Case 1: Task with NO report note at all.
seed(500, 'Task', ['kind::chore', 'status::impl', 'repo::agent-core']);

// Case 2: Task with a report note still a draft.
seed(501, 'Task', ['kind::chore', 'status::impl', 'repo::agent-core']);
injectReportNote(501, baseReport(501, { draft: true }));

// Case 3: Task with a SCHEMA-INVALID finalized report — a legacy
// dispatches[] entry whose "model" is a bare string, never {family, id} (the
// exact shape tests/mcp-gitlab-report.test.sh's own "sweep-legacy" case also
// exercises, at the report_finalize write path rather than at item_close's
// own gate).
seed(502, 'Task', ['kind::chore', 'status::impl', 'repo::agent-core']);
injectReportNote(
  502,
  baseReport(502, {
    draft: false,
    mr: 900502,
    route: [],
    timing: {},
    pipelines: [],
    code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 },
    dispatches: [
      { seq: 1, role: 'coder', kind: 'initial', model: 'opus', started: '2026-01-01T00:00:00.000Z', ended: '2026-01-01T00:05:00.000Z' },
    ],
    adoptionEntryText: 'no adoption entry: test',
    followUpsText: 'no follow-ups',
  }),
);

// Case 4: Task with a SCHEMA-VALID but INCOMPLETE finalized report — "mr:
// null" with no "outcome" to explain the absence (pinned decision 4's own
// mr/outcome rule).
seed(503, 'Task', ['kind::chore', 'status::impl', 'repo::agent-core']);
injectReportNote(
  503,
  baseReport(503, {
    draft: false,
    mr: null,
    route: [],
    timing: {},
    pipelines: [],
    code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 },
    dispatches: [],
    adoptionEntryText: 'no adoption entry: test',
    followUpsText: 'no follow-ups',
  }),
);

// Case 4b: Task with a SCHEMA-VALID, otherwise-complete finalized report —
// "mr"/"outcome" both fine, dispatches[] empty (review/qa legitimately
// null) — but "route" is null (agent-core Task #486 rework r1: the SAME
// independent non-null check runs for EVERY one of route/timing/pipelines/
// code, not only "mr"/"review"/"qa", precisely so a report_correct_mined_
// fields call that set one of these four back to null after finalize is
// still caught HERE, at close time, regardless of how the report reached
// this shape).
seed(505, 'Task', ['kind::chore', 'status::impl', 'repo::agent-core']);
injectReportNote(
  505,
  baseReport(505, {
    draft: false,
    mr: 900505,
    route: null,
    timing: {},
    pipelines: [],
    code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 },
    dispatches: [],
    adoptionEntryText: 'no adoption entry: test',
    followUpsText: 'no follow-ups',
  }),
);

// Case 5: Task with a SCHEMA-VALID and COMPLETE finalized report — closes
// normally.
seed(504, 'Task', ['kind::chore', 'status::impl', 'repo::agent-core']);
injectReportNote(
  504,
  baseReport(504, {
    draft: false,
    mr: 900504,
    route: ['impl'],
    timing: { created: '2026-01-01T00:00:00.000Z' },
    pipelines: [],
    code: { commits: 1, files_changed: 1, loc_added: 1, loc_removed: 0, modules: [], tests_added: 0 },
    dispatches: [],
    adoptionEntryText: 'no adoption entry: test',
    followUpsText: 'no follow-ups',
  }),
);

// Case 6: an Issue, no report note at all — the gate never applies here.
seed(600, 'Issue', ['kind::chore', 'issue::backlog', 'repo::agent-core']);

// Case 7 (agent-core Task #514, Reviewer round 1 Major finding): a Task
// carrying TWO report-shaped notes. findReportNote (tools/lib/report-schema.cjs)
// now THROWS "report-note-duplicate" rather than silently picking one;
// item-close.cjs's own checkTaskReportGate is the ONE caller that does not
// go through tools/lib/handler-utils.cjs's withClient (which would catch
// this automatically for every other report_* tool) — it hand-rolls its own
// try/catch instead. This case proves that catch end-to-end: the thrown
// Error must surface as an ordinary refused item_close result (via
// ctxLib.refusedResult), never escape uncaught to server.cjs's own
// TOOL_HANDLER_ERROR transport-error path.
seed(506, 'Task', ['kind::chore', 'status::impl', 'repo::agent-core']);
const dupNoteIdA = injectReportNote(506, baseReport(506, { draft: true }));
const dupNoteIdB = injectReportNote(
  506,
  baseReport(506, {
    draft: false,
    mr: 900506,
    route: ['impl'],
    timing: { created: '2026-01-01T00:00:00.000Z' },
    pipelines: [],
    code: { commits: 1, files_changed: 1, loc_added: 1, loc_removed: 0, modules: [], tests_added: 0 },
    dispatches: [],
    adoptionEntryText: 'no adoption entry: test',
    followUpsText: 'no follow-ups',
  }),
);

function shapeNode(item) {
  return {
    id: item.gid,
    iid: String(item.iid),
    title: 'fixture #' + item.iid,
    state: item.state === 'closed' ? 'CLOSED' : 'OPEN',
    workItemType: { name: item.type },
    widgets: [
      { description: '' },
      { labels: { nodes: Array.from(item.labels).map((t) => ({ title: t })) } },
      // Hierarchy widget: no parent/children in any fixture here — this
      // file's own subject is the report gate, not the Parent-Issue
      // Closure Sweep (already covered by tests/mcp-gitlab-status.test.sh).
      { parent: null, children: { nodes: [] } },
    ],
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

    const notesCollectionMatch = pathname.match(
      new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes$'),
    );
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

  // The Issue arm reads the requirements layer at the project's default branch (MCP-WI-22), so the project config
  // must be loaded like the live server loads it; this stub serves no repository file, so the layer reads as off.
  const configPath = path.join(workDir, 'report-gate-project-config.json');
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

  // ===== Case 1: no report note at all =====================================
  const res1 = await itemClose.handler({ iid: 500 });
  assertTrue('no-report-refused', res1.isError === true && /task-has-no-report/.test(textOf(res1)), textOf(res1));
  assertTrue('no-report-no-mutation', putRequestsFor(500).length === 0, JSON.stringify(putRequestsFor(500)));

  // ===== Case 2: report still a draft =======================================
  const res2 = await itemClose.handler({ iid: 501 });
  assertTrue('draft-report-refused', res2.isError === true && /task-report-still-draft/.test(textOf(res2)), textOf(res2));
  assertTrue('draft-report-no-mutation', putRequestsFor(501).length === 0, JSON.stringify(putRequestsFor(501)));

  // ===== Case 3: schema-invalid finalized report ============================
  const res3 = await itemClose.handler({ iid: 502 });
  assertTrue(
    'invalid-report-refused',
    res3.isError === true && /task-report-invalid/.test(textOf(res3)) && /dispatches\[0\]\.model/.test(textOf(res3)),
    textOf(res3),
  );
  assertTrue('invalid-report-no-mutation', putRequestsFor(502).length === 0, JSON.stringify(putRequestsFor(502)));

  // ===== Case 4: schema-valid but incomplete finalized report ===============
  // (the Task's own Done-when: "a Task whose report is missing a required
  // datum cannot be closed either").
  const res4 = await itemClose.handler({ iid: 503 });
  assertTrue(
    'incomplete-report-refused',
    res4.isError === true && /task-report-incomplete/.test(textOf(res4)) && /finalized-mr-null/.test(textOf(res4)),
    textOf(res4),
  );
  assertTrue('incomplete-report-no-mutation', putRequestsFor(503).length === 0, JSON.stringify(putRequestsFor(503)));

  // ===== Case 4b: schema-valid, mr/outcome/review/qa all fine, but "route"
  // is null (agent-core Task #486 rework r1) — the SAME independent
  // non-null check runs for route/timing/pipelines/code, not only
  // mr/review/qa, so a report_correct_mined_fields call that reset one of
  // those four back to null after finalize is still caught HERE.
  const res4b = await itemClose.handler({ iid: 505 });
  assertTrue(
    'assertable-field-null-refused',
    res4b.isError === true && /task-report-incomplete/.test(textOf(res4b)) && /finalized-field-missing/.test(textOf(res4b)) && /route/.test(textOf(res4b)),
    textOf(res4b),
  );
  assertTrue('assertable-field-null-no-mutation', putRequestsFor(505).length === 0, JSON.stringify(putRequestsFor(505)));

  // ===== Case 5: schema-valid AND complete finalized report -> closes ======
  const res5 = await itemClose.handler({ iid: 504 });
  assertTrue('complete-report-closes-ok', res5.isError === false, textOf(res5));
  assertTrue('complete-report-item-closed', items.get(504).state === 'closed', JSON.stringify(items.get(504)));
  const closePuts504 = putRequestsFor(504);
  assertTrue('complete-report-exactly-one-put', closePuts504.length === 1, JSON.stringify(closePuts504));
  assertTrue('complete-report-put-closes', closePuts504[0].body.state_event === 'close', JSON.stringify(closePuts504[0]));

  // ===== Case 6: Issue arm untouched by this gate ===========================
  const res6 = await itemClose.handler({ iid: 600 });
  assertTrue('issue-arm-closes-with-no-report', res6.isError === false, textOf(res6));
  assertTrue('issue-arm-item-closed', items.get(600).state === 'closed', JSON.stringify(items.get(600)));

  // ===== Case 7: Task with two report-shaped notes -> item_close surfaces
  // findReportNote's own "report-note-duplicate" refusal as an ordinary
  // tool result, naming both note ids, with no mutation attempted — the
  // end-to-end proof that checkTaskReportGate's own try/catch (item-close.cjs)
  // is genuinely reached, not merely that findReportNote throws in isolation
  // (already covered separately by tests/mcp-gitlab-report-note-finder.test.sh).
  const res7 = await itemClose.handler({ iid: 506 });
  assertTrue(
    'duplicate-report-notes-refused-not-thrown',
    res7 && res7.isError === true,
    'item_close threw or returned no result at all instead of a refused tool result: ' + JSON.stringify(res7),
  );
  assertTrue('duplicate-report-notes-names-rule', /report-note-duplicate/.test(textOf(res7)), textOf(res7));
  assertTrue(
    'duplicate-report-notes-names-note-id-a',
    new RegExp('\\b' + dupNoteIdA + '\\b').test(textOf(res7)),
    textOf(res7),
  );
  assertTrue(
    'duplicate-report-notes-names-note-id-b',
    new RegExp('\\b' + dupNoteIdB + '\\b').test(textOf(res7)),
    textOf(res7),
  );
  assertTrue('duplicate-report-notes-no-mutation', putRequestsFor(506).length === 0, JSON.stringify(putRequestsFor(506)));
  assertTrue('duplicate-report-notes-item-still-open', items.get(506).state === 'opened', JSON.stringify(items.get(506)));

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-item-close-report-gate.test.sh cases passed (item_close\'s Task-arm report gate, ' +
      'agent-core Task #486: refused with no mutation when the Task carries no report at all, a still-draft ' +
      'one, a schema-invalid finalized one (a legacy dispatches[].model bare string), a schema-valid but ' +
      'incomplete one (mr: null with no outcome), or one where route/timing/pipelines/code is null despite ' +
      'mr/review/qa all being fine (rework r1: the SAME independent non-null check for every one of those ' +
      'four, not only mr/review/qa); closes normally once the report is schema-valid AND complete; the ' +
      'Issue arm closes with no report check at all; and (Task #514 rework r1) a Task carrying two ' +
      'report-shaped notes surfaces findReportNote\'s own "report-note-duplicate" refusal as an ordinary, ' +
      'unmutated tool result naming both note ids -- proving checkTaskReportGate\'s own hand-rolled ' +
      'try/catch end-to-end, not merely that findReportNote throws in isolation)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
  // An uncaught failure must end the run: the listening stub would otherwise keep the process alive until a CI timeout.
  server.close();
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
