#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-DISP-8 - entering a dispatchable status requires a round declaration and an open report
#   REP-DISP-9 - report_append_dispatch auto-closes the open windows for an extra round (scenario 10)
#   REP-DISP-11 - notDispatched records each declared "nobody is dispatched" round (scenario 5)
#   REP-DISP-12 - a window auto-closed at a round open is marked autoClosed without finalizeUpperBound (scenario 7)
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #558's own design: "a round's boundaries are its
# status transitions" — entering a dispatchable Task status:: is mechanically
# impossible without a round declaration, and the previous round's own open
# window auto-closes rather than surviving silently. Covers:
#   tooling/mcp-gitlab/policy.cjs            (isDispatchableTaskStatus)
#   tooling/mcp-gitlab/tools/lib/round-boundary.cjs (validateRoundDeclaration/openRound)
#   tooling/mcp-gitlab/tools/status-transition.cjs  (the gate wired in)
#   tooling/mcp-gitlab/tools/handoff-accept.cjs     (the SAME gate wired in)
#   tooling/mcp-gitlab/tools/report-append-dispatch.cjs (auto-close, #555 absorption)
#
# Deliberately at the repository ROOT, outside every vendored layer — nothing
# here is added to .claude/instructions.yml and the drift manifest does not
# grow. Picked up automatically by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own.
#
# Self-contained: NO real network call and NO real GitLab token — a small,
# purpose-built stub HTTP server (GraphQL workItemTypes/workItems, REST issue
# GET/PUT, REST notes GET/POST/PUT), on loopback, the same shape
# tests/mcp-gitlab-status.test.sh's own stub already uses, trimmed to only
# what status_transition/handoff_accept/report_append_dispatch actually call.
#
# Scenarios:
#   1. policy.isDispatchableTaskStatus: true for impl/tests/review/verify,
#      false for backlog/planning/ready/the park label, and false for every
#      status when itemType is "issue" (Issue is never dispatched).
#   2. status_transition entering a dispatchable stage refuses with NEITHER
#      "dispatch" nor "notDispatching" — no PUT sent, label untouched.
#   3. status_transition entering a dispatchable stage refuses with BOTH
#      "dispatch" AND "notDispatching" — no PUT sent.
#   4. status_transition entering a dispatchable stage refuses when the Task
#      carries no report at all — naming report_open, no PUT and no note
#      write sent (Task #544's own shape: made impossible, not merely
#      discouraged).
#   5. status_transition entering a dispatchable stage with "notDispatching"
#      declared, and an already-OPEN report: succeeds — one label PUT, and
#      the report gains one report.notDispatched[] entry ({stage, reason,
#      at}); dispatches[] stays empty.
#   6. status_transition entering a dispatchable stage with "dispatch"
#      declared: succeeds — one label PUT, and the report gains one
#      dispatches[] entry (role/kind/model/agent_id/session_id persisted,
#      "started" server-stamped, "ended" null).
#   7. Auto-close on round-open (absorbing #555): a report already carries
#      ONE still-open dispatches[] entry (the previous round's own forgotten
#      close) when a NEW dispatch declaration opens the next dispatchable
#      stage — the old entry is auto-closed (autoClosed: true, WITHOUT
#      finalizeUpperBound, "ended" a real recent timestamp, never equal to
#      its own "started") and the new entry is appended open.
#   8. handoff_accept: the IDENTICAL gate — refuses entering a dispatchable
#      "to" without a declaration (handoff::done and status:: both stay
#      untouched, the refusal reads as part of the coupled-action refusal);
#      succeeds with "dispatch" declared — one coupled PUT (handoff::done +
#      old status:: removed, new status:: added) AND the report gains its
#      dispatches[] entry, in that order (report write before label PUT).
#   9. A transition into a NON-dispatchable stage (status::backlog ->
#      status::planning) needs no declaration and no report at all — proves
#      the gate is scoped to DISPATCHABLE_TASK_STATUSES, not every move.
#  10. report_append_dispatch's OWN auto-close (#555 absorption, independent
#      of any status transition): appending a second round's entry directly
#      auto-closes a still-open first entry, and reports the closed seq(s)
#      via the call's own "closedSeqs" result field ([] the ordinary case,
#      proven separately by mcp-gitlab-report.test.sh already).
#  11. handoff_accept stamps "ended" from the Task's own resource_label_events
#      feed, not this server's clock (agent-core Task #569): a Task carrying
#      a "handoff::done" add event at a known past instant closes its still-
#      open window with "ended" EQUAL to that event's own created_at, never
#      "now" — proven against a wall-clock window this test's own "now"
#      would otherwise fall inside. A sibling Task with NO matching label
#      event (the genuinely-missing-signal case) still closes, falling back
#      to this server's own clock exactly as before Task #569 — the fallback
#      this Task's own "Done when" requires stays intact.
#
# Usage: sh tests/mcp-gitlab-round-boundary.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REP-3 — report_append_dispatch auto-closes any other open window
#   MCP-STAT-2 — a dispatchable status needs a round declaration and an open report
#   MCP-STAT-3 — a new round closes an open window, report written before the label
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-round-boundary-test.$$)"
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-round-boundary-1234567890\n', 'utf8');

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

const statusTransition = loadTool('status-transition.cjs');
const handoffAccept = loadTool('handoff-accept.cjs');
const reportAppendDispatch = loadTool('report-append-dispatch.cjs');

const policy = require(path.join(toolsDir, '..', 'policy.cjs'));
const { renderReportComment } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  return JSON.parse(textOf(res));
}

// ---- stub GitLab: REST + GraphQL, one project, in-memory work items ------
const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };

function gidWI(iid) {
  return 'gid://gitlab/WorkItem/' + iid;
}

const items = new Map();

function seed(iid, type, title, labels) {
  items.set(iid, {
    iid,
    gid: gidWI(iid),
    type,
    title,
    state: 'opened',
    // #704: a Task's first start now needs a readable depends-on; an
    // explicit empty list is the "depends on nothing" shape.
    description: 'fixture\n\n```kekrop-depends-on/1\n[]\n```',
    labels: new Set(labels),
  });
}

// ---- Task fixtures -------------------------------------------------------
// 2/3/4: refusal cases — none needs a working report, since each refuses
// BEFORE round-boundary.cjs ever reads notes (declaration-shape refusals,
// #2/#3) or is refused BY that very read (#4, deliberately no report seeded
// for this iid).
// status::ready -> status::impl is a legal TASK_GRAPH edge (status::backlog
// is not — it only reaches status::planning/status::ready); these fixtures
// start at status::ready so the graph-legality check itself never fires
// ahead of the round-declaration gate this file actually targets.
seed(200, 'Task', 'no declaration at all -> refused', ['kind::chore', 'status::ready', 'repo::agent-core']);
seed(201, 'Task', 'both dispatch and notDispatching -> refused', ['kind::chore', 'status::ready', 'repo::agent-core']);
seed(202, 'Task', 'no report at all -> refused, naming report_open', ['kind::chore', 'status::ready', 'repo::agent-core']);
// 5/6: happy paths, each needs its own OPEN report.
seed(203, 'Task', 'notDispatching declared -> succeeds, notDispatched[] recorded', ['kind::chore', 'status::ready', 'repo::agent-core']);
seed(204, 'Task', 'dispatch declared -> succeeds, dispatches[] recorded', ['kind::chore', 'status::ready', 'repo::agent-core']);
// 7: auto-close on round-open — report seeded with one already-open entry.
seed(205, 'Task', 'auto-close on round-open (#555 absorption)', ['kind::chore', 'status::impl', 'repo::agent-core']);
// 8: handoff_accept — refusal + happy path, each its own Task.
seed(206, 'Task', 'handoff_accept: no declaration -> refused, coupled action untouched', ['kind::chore', 'status::impl', 'repo::agent-core', 'handoff::done']);
seed(207, 'Task', 'handoff_accept: dispatch declared -> succeeds, report written before label PUT', ['kind::chore', 'status::impl', 'repo::agent-core', 'handoff::done']);
// 9: non-dispatchable transition — no report needed at all.
seed(208, 'Task', 'non-dispatchable transition needs no declaration', ['kind::chore', 'status::backlog', 'repo::agent-core']);
// 10: report_append_dispatch's own auto-close, independent of any transition.
seed(209, 'Task', 'report_append_dispatch auto-close (#555)', ['kind::chore', 'status::impl', 'repo::agent-core']);
// 11: handoff_accept ended-from-label-event (#569) — one Task WITH a matching
// handoff::done label event at a known past instant, one WITHOUT (fallback).
seed(210, 'Task', 'handoff_accept: ended stamped from handoff::done label event', ['kind::chore', 'status::impl', 'repo::agent-core', 'handoff::done']);
seed(211, 'Task', 'handoff_accept: no matching label event -> falls back to server clock', ['kind::chore', 'status::impl', 'repo::agent-core', 'handoff::done']);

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

function handleGraphQL(body) {
  const q = String(body.query || '');
  const variables = body.variables || {};

  if (q.indexOf('workItemTypes') !== -1) {
    return {
      data: { project: { workItemTypes: { nodes: [{ id: TYPE_GIDS.Issue, name: 'Issue' }, { id: TYPE_GIDS.Task, name: 'Task' }] } } },
    };
  }

  if (q.indexOf('workItems(iids') !== -1) {
    const iids = (variables.iids || []).map(Number);
    const nodes = iids.map((iid) => items.get(iid)).filter(Boolean).map(shapeNode);
    return { data: { project: { workItems: { nodes } } } };
  }

  return { errors: [{ message: 'stub: unrecognized GraphQL query' }] };
}

// ---- Label events store, keyed by issue iid (#569) — GET-only, the raw
// GitLab resource_label_events shape (id/action/label/created_at/user).
// A Task with no entry here answers with an empty list — the
// genuinely-missing-signal fallback path, exercised by 211 below.
const SIGNAL_ENDED_AT = '2026-01-01T00:05:00.000Z';
const labelEventsByIssue = new Map();
let nextLabelEventId = 1;
function seedLabelEvent(iid, action, labelName, createdAt) {
  if (!labelEventsByIssue.has(iid)) labelEventsByIssue.set(iid, []);
  labelEventsByIssue.get(iid).push({
    id: nextLabelEventId,
    action,
    label: { name: labelName },
    created_at: createdAt,
    user: { id: 99 },
  });
  nextLabelEventId += 1;
}
// 210: a real "handoff::done" add event at SIGNAL_ENDED_AT, well before this
// test's own wall-clock "now" — the exact instant handoff_accept must stamp.
seedLabelEvent(210, 'add', 'handoff::done', SIGNAL_ENDED_AT);
// 211: deliberately NO label event seeded at all — the genuinely-missing-
// signal case; labelEventsByIssue.get(211) stays undefined, answering the
// stub GET with an empty list.

// ---- Notes store, keyed by issue iid — same shape every sibling oracle in
// this family already uses (GET collection/GET item/POST/PUT, byte-verified
// on the client side by re-fetching what was just written).
const notesByIssue = new Map();
let nextNoteId = 1;

function seedOpenReport(iid, dispatches) {
  const note = {
    id: nextNoteId,
    body: renderReportComment({
      schema: 'kekrop-task-report/1',
      task: iid,
      issue: null,
      branch: 'task/' + iid + '-fixture',
      mr: null,
      dispatches: dispatches || [],
      draft: true,
      adoptionEntryText: null,
      followUpsText: null,
    }),
  };
  nextNoteId += 1;
  notesByIssue.set(iid, [note]);
}
seedOpenReport(203, []);
seedOpenReport(204, []);
seedOpenReport(205, [
  {
    seq: 1,
    role: 'coder',
    kind: 'initial',
    model: { family: 'sonnet', id: 'sonnet-5' },
    agent_id: 'agent-round-1',
    session_id: 'session-round-boundary',
    started: '2026-01-01T00:00:00.000Z',
    ended: null,
    input: null,
    output: null,
    cache_read: null,
    cache_write: null,
    cache_write_1h: null,
    tokens: null,
  },
]);
seedOpenReport(207, []);
seedOpenReport(210, [
  {
    seq: 1,
    role: 'coder',
    kind: 'initial',
    model: { family: 'sonnet', id: 'sonnet-5' },
    agent_id: 'agent-signal-210',
    session_id: 'session-round-boundary',
    started: '2026-01-01T00:00:00.000Z',
    ended: null,
    input: null,
    output: null,
    cache_read: null,
    cache_write: null,
    cache_write_1h: null,
    tokens: null,
  },
]);
seedOpenReport(211, [
  {
    seq: 1,
    role: 'coder',
    kind: 'initial',
    model: { family: 'sonnet', id: 'sonnet-5' },
    agent_id: 'agent-signal-211',
    session_id: 'session-round-boundary',
    started: '2026-01-01T00:00:00.000Z',
    ended: null,
    input: null,
    output: null,
    cache_read: null,
    cache_write: null,
    cache_write_1h: null,
    tokens: null,
  },
]);
seedOpenReport(209, [
  {
    seq: 1,
    role: 'coder',
    kind: 'initial',
    model: { family: 'sonnet', id: 'sonnet-5' },
    agent_id: 'agent-append-round-1',
    session_id: 'session-append-round-boundary',
    started: '2026-01-01T00:00:00.000Z',
    ended: null,
    input: null,
    output: null,
    cache_read: null,
    cache_write: null,
    cache_write_1h: null,
    tokens: null,
  },
]);
// 202/206/208 deliberately get no report seeded — 202 tests the refusal,
// 206 tests the pre-declaration refusal for a Task with a real handoff to
// accept (its own gate fires before any report read since the declaration
// itself is missing), 208 proves a non-dispatchable move needs none at all.

// ---- Request log: every request the stub receives, in order --------------
const requestLog = [];
function requestsMatching(method, pathnameSuffixRe) {
  return requestLog.filter((r) => r.method === method && pathnameSuffixRe.test(r.pathname));
}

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

    if (req.method === 'GET' && pathname === projectBase) {
      send(200, { id: PROJECT_ID, path_with_namespace: FULL_PATH, default_branch: 'master' });
      return;
    }

    const issueMatch = pathname.match(new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)$'));
    if (issueMatch) {
      const iid = Number(issueMatch[1]);
      const item = items.get(iid);
      if (req.method === 'GET') {
        if (!item) {
          send(404, { message: '404 Issue Not Found' });
        } else {
          send(200, { iid: item.iid, title: item.title, state: item.state });
        }
        return;
      }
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
        send(200, { iid: item.iid, title: item.title, state: item.state, labels: Array.from(item.labels) });
        return;
      }
    }

    const labelEventsMatch = pathname.match(
      new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/resource_label_events$'),
    );
    if (labelEventsMatch && req.method === 'GET') {
      const iid = Number(labelEventsMatch[1]);
      const list = labelEventsByIssue.get(iid) || [];
      send(200, list, { 'X-Next-Page': '' });
      return;
    }

    const notesCollectionMatch = pathname.match(
      new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes$'),
    );
    if (notesCollectionMatch && req.method === 'GET') {
      const iid = Number(notesCollectionMatch[1]);
      const notes = notesByIssue.get(iid) || [];
      send(200, notes, { 'X-Next-Page': '' });
      return;
    }
    if (notesCollectionMatch && req.method === 'POST') {
      const iid = Number(notesCollectionMatch[1]);
      const note = { id: nextNoteId, body: parsedBody.body };
      nextNoteId += 1;
      if (!notesByIssue.has(iid)) notesByIssue.set(iid, []);
      notesByIssue.get(iid).push(note);
      send(201, note);
      return;
    }

    const noteItemMatch = pathname.match(
      new RegExp('^' + projectBase.replace(/\//g, '\\/') + '\\/issues\\/(\\d+)\\/notes\\/(\\d+)$'),
    );
    if (noteItemMatch && req.method === 'GET') {
      const iid = Number(noteItemMatch[1]);
      const noteId = Number(noteItemMatch[2]);
      const note = (notesByIssue.get(iid) || []).find((n) => n.id === noteId);
      if (!note) {
        send(404, { message: '404 Note Not Found' });
        return;
      }
      send(200, note);
      return;
    }
    if (noteItemMatch && req.method === 'PUT') {
      const iid = Number(noteItemMatch[1]);
      const noteId = Number(noteItemMatch[2]);
      const note = (notesByIssue.get(iid) || []).find((n) => n.id === noteId);
      if (!note) {
        send(404, { message: '404 Note Not Found' });
        return;
      }
      note.body = parsedBody.body;
      send(200, note);
      return;
    }

    send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

function reportOf(iid) {
  const notes = notesByIssue.get(iid) || [];
  const withReport = notes
    .slice()
    .reverse()
    .map((n) => {
      try {
        return JSON.parse(n.body.match(/```json\n([\s\S]*?)\n```/)[1]);
      } catch (e) {
        return null;
      }
    })
    .find((r) => r && r.schema === 'kekrop-task-report/1');
  return withReport;
}

const DISPATCH_DECL = (agentId) => ({
  role: 'coder',
  kind: 'initial',
  model: { family: 'sonnet', id: 'sonnet-5' },
  agent_id: agentId,
  session_id: 'session-round-boundary-test',
});

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  // agent-core Task #602: report_append_dispatch and status_transition's own
  // round-open (this file's own subject) now ALSO sweep dispatches[]'s
  // all-null entries via tools/lib/token-split-resolve.cjs — see
  // tests/mcp-gitlab-report.test.sh's own identical override for why this
  // must never scan this machine's real "~/.claude/projects" history.
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');

  // #566: status_transition/handoff_accept now derive the assignee via
  // tools/lib/assignee.cjs, which reads context.cjs's own cached project
  // config — a real server.cjs loads it exactly once at startup (main()),
  // before answering any "tools/call"; this test mirrors that ONE priming
  // call. Since agent-core Task #578, an absent MCP_GITLAB_PROJECT_CONFIG is
  // FATAL at that priming call, so this file — which is about the
  // round-declaration gate, not assignee derivation (its own dedicated
  // oracle, tests/mcp-gitlab-assignee.test.sh) — now points it at a minimal
  // config with an EMPTY "roles" map: this still exercises the narrower,
  // still-untouched "role missing from roles" degrade (no assignee is ever
  // set), while letting the mandatory-config load itself succeed.
  const roundBoundaryConfigPath = path.join(workDir, 'round-boundary-project-config.json');
  fs.writeFileSync(
    roundBoundaryConfigPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: FULL_PATH,
      projectId: PROJECT_ID,
      defaultBranch: 'main',
      labels: { repo: 'repo::example' },
      roles: {},
      naming: {},
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = roundBoundaryConfigPath;
  const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));
  ctxLib.loadAndCacheProjectConfig();

  // =====================================================================
  // 1. policy.isDispatchableTaskStatus.
  // =====================================================================
  assertTrue('dispatchable-impl', policy.isDispatchableTaskStatus('task', 'status::impl') === true, '');
  assertTrue('dispatchable-tests', policy.isDispatchableTaskStatus('task', 'status::tests') === true, '');
  assertTrue('dispatchable-review', policy.isDispatchableTaskStatus('task', 'status::review') === true, '');
  assertTrue('dispatchable-verify', policy.isDispatchableTaskStatus('task', 'status::verify') === true, '');
  assertTrue('not-dispatchable-backlog', policy.isDispatchableTaskStatus('task', 'status::backlog') === false, '');
  assertTrue('not-dispatchable-planning', policy.isDispatchableTaskStatus('task', 'status::planning') === false, '');
  assertTrue('not-dispatchable-ready', policy.isDispatchableTaskStatus('task', 'status::ready') === false, '');
  assertTrue(
    'not-dispatchable-park',
    policy.isDispatchableTaskStatus('task', 'status::awaiting-answer') === false,
    '',
  );
  assertTrue(
    'not-dispatchable-for-issue-regardless-of-status',
    policy.isDispatchableTaskStatus('issue', 'status::impl') === false,
    '',
  );

  // =====================================================================
  // 2. Neither "dispatch" nor "notDispatching" -> refused, no PUT.
  // =====================================================================
  const neither = await statusTransition.handler({ iid: 200, to: 'status::impl' });
  assertTrue('neither-declaration-refused', neither.isError === true, JSON.stringify(neither));
  assertTrue('neither-declaration-names-rule', /round-declaration-required/.test(textOf(neither)), textOf(neither));
  assertEq('neither-declaration-no-put-sent', requestsMatching('PUT', /\/issues\/200$/).length, 0);
  assertTrue('neither-declaration-still-ready', items.get(200).labels.has('status::ready'), '');

  // =====================================================================
  // 3. BOTH "dispatch" and "notDispatching" -> refused, no PUT.
  // =====================================================================
  const both = await statusTransition.handler({
    iid: 201,
    to: 'status::impl',
    dispatch: DISPATCH_DECL('agent-both'),
    notDispatching: 'both supplied, ambiguous',
  });
  assertTrue('both-declaration-refused', both.isError === true, JSON.stringify(both));
  assertTrue('both-declaration-names-rule', /round-declaration-ambiguous/.test(textOf(both)), textOf(both));
  assertEq('both-declaration-no-put-sent', requestsMatching('PUT', /\/issues\/201$/).length, 0);

  // =====================================================================
  // 4. No report at all -> refused, naming report_open. No PUT, no note
  // write (Task #544's own shape made mechanically impossible).
  // =====================================================================
  requestLog.length = 0;
  const noReport = await statusTransition.handler({
    iid: 202,
    to: 'status::impl',
    notDispatching: 'fixture only',
  });
  assertTrue('no-report-refused', noReport.isError === true, JSON.stringify(noReport));
  assertTrue('no-report-names-report-open', /report_open/.test(textOf(noReport)), textOf(noReport));
  assertEq('no-report-no-put-sent', requestsMatching('PUT', /\/issues\/202$/).length, 0);
  assertEq('no-report-no-note-post', requestsMatching('POST', /\/issues\/202\/notes$/).length, 0);
  assertTrue('no-report-still-ready', items.get(202).labels.has('status::ready'), '');

  // =====================================================================
  // 5. "notDispatching" declared, report already open -> succeeds. One
  // label PUT; report.notDispatched gains one entry; dispatches[] empty.
  // =====================================================================
  requestLog.length = 0;
  const notDispatchingOk = await statusTransition.handler({
    iid: 203,
    to: 'status::impl',
    notDispatching: 'Coder writes tests directly during impl, no separate dispatch this round',
  });
  assertTrue('not-dispatching-ok', notDispatchingOk.isError === false, JSON.stringify(notDispatchingOk));
  assertEq('not-dispatching-exactly-one-label-put', requestsMatching('PUT', /\/issues\/203$/).length, 1);
  assertTrue('not-dispatching-now-impl', items.get(203).labels.has('status::impl'), '');
  const report203 = reportOf(203);
  assertTrue('not-dispatching-report-exists', !!report203, JSON.stringify(report203));
  assertEq('not-dispatching-dispatches-empty', (report203.dispatches || []).length, 0);
  const notDispatchedEntry = (report203.notDispatched || [])[0];
  assertTrue('not-dispatching-recorded', !!notDispatchedEntry, JSON.stringify(report203));
  if (notDispatchedEntry) {
    assertEq('not-dispatching-stage', notDispatchedEntry.stage, 'status::impl');
    assertEq(
      'not-dispatching-reason',
      notDispatchedEntry.reason,
      'Coder writes tests directly during impl, no separate dispatch this round',
    );
    assertTrue('not-dispatching-at-stamped', typeof notDispatchedEntry.at === 'string' && /Z$/.test(notDispatchedEntry.at), JSON.stringify(notDispatchedEntry));
  }

  // =====================================================================
  // 6. "dispatch" declared, report already open -> succeeds. One label
  // PUT; report.dispatches[] gains one entry, "ended" null.
  // =====================================================================
  requestLog.length = 0;
  const dispatchOk = await statusTransition.handler({
    iid: 204,
    to: 'status::impl',
    dispatch: DISPATCH_DECL('agent-204'),
  });
  assertTrue('dispatch-declared-ok', dispatchOk.isError === false, JSON.stringify(dispatchOk));
  assertEq('dispatch-declared-exactly-one-label-put', requestsMatching('PUT', /\/issues\/204$/).length, 1);
  assertTrue('dispatch-declared-now-impl', items.get(204).labels.has('status::impl'), '');
  const report204 = reportOf(204);
  assertEq('dispatch-declared-dispatches-length', (report204.dispatches || []).length, 1);
  const entry204 = (report204.dispatches || [])[0];
  if (entry204) {
    assertEq('dispatch-declared-role', entry204.role, 'coder');
    assertEq('dispatch-declared-agent-id', entry204.agent_id, 'agent-204');
    assertTrue('dispatch-declared-ended-null', entry204.ended === null, JSON.stringify(entry204));
    assertTrue('dispatch-declared-started-stamped', typeof entry204.started === 'string' && /Z$/.test(entry204.started), JSON.stringify(entry204));
  }

  // =====================================================================
  // 7. Auto-close on round-open (#555 absorption): seq 1 already open when
  // a new dispatchable stage opens with a NEW dispatch declaration.
  // =====================================================================
  requestLog.length = 0;
  const beforeAutoClose = Date.now();
  const autoCloseOk = await statusTransition.handler({
    iid: 205,
    to: 'status::review',
    dispatch: { role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'agent-round-2', session_id: 'session-round-boundary' },
  });
  const afterAutoClose = Date.now();
  assertTrue('auto-close-ok', autoCloseOk.isError === false, JSON.stringify(autoCloseOk));
  const report205 = reportOf(205);
  assertEq('auto-close-dispatches-length', (report205.dispatches || []).length, 2);
  const closedEntry = (report205.dispatches || []).find((d) => d.seq === 1);
  assertTrue('auto-close-old-entry-closed', !!closedEntry && closedEntry.ended !== null, JSON.stringify(closedEntry));
  if (closedEntry) {
    const closedMs = Date.parse(closedEntry.ended);
    assertTrue(
      'auto-close-old-entry-real-recent-timestamp',
      closedEntry.ended !== closedEntry.started && closedMs >= beforeAutoClose && closedMs <= afterAutoClose,
      JSON.stringify(closedEntry),
    );
    assertTrue('auto-close-old-entry-marked', closedEntry.autoClosed === true, JSON.stringify(closedEntry));
    assertTrue(
      'auto-close-old-entry-not-finalize-upper-bound',
      closedEntry.finalizeUpperBound === undefined,
      JSON.stringify(closedEntry),
    );
  }
  const newEntry205 = (report205.dispatches || []).find((d) => d.seq === 2);
  assertTrue('auto-close-new-entry-open', !!newEntry205 && newEntry205.ended === null, JSON.stringify(newEntry205));
  assertTrue('auto-close-now-review', items.get(205).labels.has('status::review'), '');

  // =====================================================================
  // 8. handoff_accept: same gate. Refusal first (no report seeded for 206
  // — the declaration itself is missing, so the refusal fires before any
  // report read is even attempted), then the happy path (207, its own open
  // report).
  // =====================================================================
  requestLog.length = 0;
  const handoffRefused = await handoffAccept.handler({ iid: 206, to: 'status::review' });
  assertTrue('handoff-accept-no-declaration-refused', handoffRefused.isError === true, JSON.stringify(handoffRefused));
  assertTrue(
    'handoff-accept-no-declaration-names-coupled',
    /refusing the whole coupled action/.test(textOf(handoffRefused)),
    textOf(handoffRefused),
  );
  assertEq('handoff-accept-no-declaration-no-put', requestsMatching('PUT', /\/issues\/206$/).length, 0);
  assertTrue('handoff-accept-no-declaration-handoff-still-there', items.get(206).labels.has('handoff::done'), '');
  assertTrue('handoff-accept-no-declaration-status-still-impl', items.get(206).labels.has('status::impl'), '');

  requestLog.length = 0;
  const handoffOk = await handoffAccept.handler({
    iid: 207,
    to: 'status::review',
    dispatch: { role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'agent-207', session_id: 'session-round-boundary' },
  });
  assertTrue('handoff-accept-dispatch-ok', handoffOk.isError === false, JSON.stringify(handoffOk));
  assertEq('handoff-accept-dispatch-exactly-one-put', requestsMatching('PUT', /\/issues\/207$/).length, 1);
  assertTrue('handoff-accept-dispatch-now-review', items.get(207).labels.has('status::review'), '');
  assertTrue('handoff-accept-dispatch-handoff-gone', !items.get(207).labels.has('handoff::done'), '');
  const report207 = reportOf(207);
  assertEq('handoff-accept-dispatch-recorded', (report207.dispatches || []).length, 1);

  // =====================================================================
  // 9. A non-dispatchable transition needs no declaration and no report.
  // =====================================================================
  requestLog.length = 0;
  const nonDispatchable = await statusTransition.handler({ iid: 208, to: 'status::planning' });
  assertTrue('non-dispatchable-ok', nonDispatchable.isError === false, JSON.stringify(nonDispatchable));
  assertEq('non-dispatchable-exactly-one-put', requestsMatching('PUT', /\/issues\/208$/).length, 1);
  assertTrue('non-dispatchable-now-planning', items.get(208).labels.has('status::planning'), '');

  // =====================================================================
  // 10. report_append_dispatch's OWN auto-close (#555 absorption),
  // independent of any status transition.
  // =====================================================================
  const beforeAppendAutoClose = Date.now();
  const appendAutoClose = await reportAppendDispatch.handler({
    taskIid: 209,
    entry: {
      role: 'coder',
      kind: 'rework',
      model: { family: 'sonnet', id: 'sonnet-5' },
      agent_id: 'agent-append-round-2',
      session_id: 'session-append-round-boundary',
    },
  });
  const afterAppendAutoClose = Date.now();
  assertTrue('append-auto-close-ok', appendAutoClose.isError === false, JSON.stringify(appendAutoClose));
  const appendParsed = jsonOf(appendAutoClose);
  assertEq('append-auto-close-closed-seqs', JSON.stringify(appendParsed.closedSeqs), JSON.stringify([1]));
  const appendClosed = appendParsed.report.dispatches.find((d) => d.seq === 1);
  const appendClosedMs = Date.parse(appendClosed.ended);
  assertTrue(
    'append-auto-close-old-entry-real-recent-timestamp',
    appendClosed.ended !== appendClosed.started && appendClosedMs >= beforeAppendAutoClose && appendClosedMs <= afterAppendAutoClose,
    JSON.stringify(appendClosed),
  );
  assertTrue('append-auto-close-old-entry-marked', appendClosed.autoClosed === true, JSON.stringify(appendClosed));
  const appendNew = appendParsed.report.dispatches.find((d) => d.seq === 2);
  assertTrue('append-auto-close-new-entry-open', !!appendNew && appendNew.ended === null, JSON.stringify(appendNew));

  // =====================================================================
  // 11. handoff_accept stamps "ended" from resource_label_events (#569).
  // 210: a real handoff::done add event at SIGNAL_ENDED_AT (well in the
  // past relative to this test's own wall clock) -> the closed entry's
  // "ended" equals that event's own created_at exactly, never "now".
  // =====================================================================
  requestLog.length = 0;
  const beforeSignalAccept = Date.now();
  const signalOk = await handoffAccept.handler({
    iid: 210,
    to: 'status::review',
    dispatch: { role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'agent-210-round-2', session_id: 'session-round-boundary' },
  });
  assertTrue('signal-ended-ok', signalOk.isError === false, JSON.stringify(signalOk));
  assertEq('signal-ended-exactly-one-label-events-get', requestsMatching('GET', /\/issues\/210\/resource_label_events$/).length, 1);
  const report210 = reportOf(210);
  const closedEntry210 = (report210.dispatches || []).find((d) => d.seq === 1);
  assertTrue('signal-ended-old-entry-closed', !!closedEntry210, JSON.stringify(report210));
  if (closedEntry210) {
    assertEq('signal-ended-equals-label-event-created-at', closedEntry210.ended, SIGNAL_ENDED_AT);
    assertTrue(
      'signal-ended-not-wall-clock-now',
      Date.parse(closedEntry210.ended) < beforeSignalAccept,
      JSON.stringify(closedEntry210),
    );
    assertTrue('signal-ended-old-entry-marked', closedEntry210.autoClosed === true, JSON.stringify(closedEntry210));
    assertTrue(
      'signal-ended-old-entry-not-finalize-upper-bound',
      closedEntry210.finalizeUpperBound === undefined,
      JSON.stringify(closedEntry210),
    );
  }

  // 211: NO matching label event seeded at all — the genuinely-missing-
  // signal case still closes the window, falling back to this server's own
  // clock exactly as before Task #569 (the "Done when" fallback guarantee).
  requestLog.length = 0;
  const beforeFallbackAccept = Date.now();
  const fallbackOk = await handoffAccept.handler({
    iid: 211,
    to: 'status::review',
    dispatch: { role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'agent-211-round-2', session_id: 'session-round-boundary' },
  });
  const afterFallbackAccept = Date.now();
  assertTrue('fallback-ended-ok', fallbackOk.isError === false, JSON.stringify(fallbackOk));
  const report211 = reportOf(211);
  const closedEntry211 = (report211.dispatches || []).find((d) => d.seq === 1);
  assertTrue('fallback-ended-old-entry-closed', !!closedEntry211, JSON.stringify(report211));
  if (closedEntry211) {
    const closedMs211 = Date.parse(closedEntry211.ended);
    assertTrue(
      'fallback-ended-real-recent-timestamp',
      closedMs211 >= beforeFallbackAccept && closedMs211 <= afterFallbackAccept,
      JSON.stringify(closedEntry211),
    );
    assertTrue('fallback-ended-old-entry-marked', closedEntry211.autoClosed === true, JSON.stringify(closedEntry211));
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
    'OK: all mcp-gitlab-round-boundary.test.sh cases passed (policy.isDispatchableTaskStatus per Task ' +
      'status/Issue exemption; status_transition/handoff_accept both refuse entering a dispatchable stage ' +
      'with neither declaration, with both, or with no open report at all (Task #544 made mechanically ' +
      'impossible, naming report_open); both succeed with "notDispatching" (recorded into ' +
      'report.notDispatched[]) or "dispatch" (recorded into dispatches[], started stamped, ended null); ' +
      'round-open auto-closes a still-open previous entry (#555 absorption) with a REAL, non-guessed ' +
      '"ended" and no finalizeUpperBound marker; a non-dispatchable transition needs neither declaration ' +
      'nor report; report_append_dispatch performs the identical auto-close on its own, reporting the ' +
      'closed seq(s) via its own "closedSeqs" result field; and handoff_accept stamps "ended" from the ' +
      'Task\'s own resource_label_events feed (agent-core Task #569) when a matching handoff::done add ' +
      'event exists, falling back to this server\'s own clock exactly as before when none does)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
  server.close();
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
