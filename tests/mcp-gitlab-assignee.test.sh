#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #566's own design: the assignee is DERIVED
# automatically, inside the server, from the SAME round declaration Task
# #558 already requires — no tool gains a new argument. EXTENDED by
# agent-core Task #582: the derivation is now OBSERVABLE too —
# status_transition/handoff_accept echo the assignee they just computed, and
# work_item_get reads it back. Covers:
#   tooling/mcp-gitlab/tools/lib/assignee.cjs       (deriveAssigneeRole/resolveAssigneeIds/assigneeEcho)
#   tooling/mcp-gitlab/tools/status-transition.cjs  (the derivation wired in, its result echoing it — #582)
#   tooling/mcp-gitlab/tools/handoff-accept.cjs     (the SAME derivation wired in, echoed the same way — #582)
#   tooling/mcp-gitlab/tools/work-item-get.cjs      (the READ side — #582)
#   tooling/mcp-gitlab/work-items.cjs               (patchIssue's own "assigneeIds" field; shapeWorkItem's own "assignee" field — #582)
#
# Deliberately at the repository ROOT, outside every vendored layer — nothing
# here is added to .claude/instructions.yml and the drift manifest does not
# grow. Picked up automatically by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own.
#
# Self-contained: NO real network call and NO real GitLab token — a small,
# purpose-built stub HTTP server (GraphQL workItemTypes/workItems, REST issue
# GET/PUT, REST notes GET/POST/PUT, and REST GET /projects/:id/users?search=
# — the one endpoint this Task's own module adds), on loopback, the same
# shape tests/mcp-gitlab-round-boundary.test.sh's own stub already uses,
# trimmed and extended to what assignee.cjs actually calls.
#
# TWO SEPARATE NODE PROCESSES, DELIBERATELY (not one): context.cjs's own
# project-config cache (loadAndCacheProjectConfig/getProjectConfig) is a
# process-lifetime singleton, loaded at most once per process — exactly like
# a real server.cjs's own main() loads it exactly once at startup. Scenarios
# 1-7 below run with MCP_GITLAB_PROJECT_CONFIG SET (a real config fixture);
# Scenario 8, below, used to run in a SEPARATE process with the env var
# unset, exercising the absent-config assignee degrade. Since agent-core
# Task #578 made absent config FATAL at server startup (reversing Task
# #566's original "no config means no assignee, the transition still
# succeeds" decision), that degrade is no longer reachable in a real
# server process at all — Scenario 8 now proves exactly that:
# loadAndCacheProjectConfig() throws, naming the env var, and this runner
# never goes on to call status_transition the way a real server never would
# either. It still runs as its own SEPARATE process, for the identical
# process-lifetime-cache reason the comment above already gives.
#
# Scenarios (RUNNER, config present):
#   1. "dispatch" declared entering a dispatchable stage -> the assignee
#      becomes that role's CONFIGURED username, resolved to a numeric id via
#      GET /projects/:id/users?search=<username> and sent as a single-element
#      assignee_ids array on the SAME PUT that carries add_labels/remove_labels
#      (never a second request). The RESULT ECHOES it (#582): {outcome: "set",
#      role, username, id}. A follow-up work_item_get reads the SAME fact
#      back off the item itself (the read side, never merely re-inferred from
#      the request body).
#   2. "notDispatching" declared entering a dispatchable stage -> the
#      assignee becomes the Architect's configured user, same single PUT,
#      echoed the same way (#582).
#   3. Entering the park state (status::awaiting-answer) -> the assignee
#      becomes the Architect's configured user, with NO declaration at all
#      (park needs none) — echoed the same way (#582).
#   4. A configured username that resolves to no exact project member ->
#      REFUSES THE WHOLE CALL (naming the username and the config's own
#      "roles" key) — no PUT sent at all, the label stays untouched too.
#   5. A non-dispatchable, non-park transition (status::backlog ->
#      status::planning) -> the assignee is left COMPLETELY UNTOUCHED: the
#      PUT carries no "assignee_ids" field at all, not even an empty one. The
#      RESULT ECHOES this as its own distinct outcome (#582): {outcome:
#      "untouched", role: null, username: null, id: null} — never confused
#      with Scenario 9's "role-not-configured" below, even though both leave
#      the PUT identically bare. work_item_get on the same, never-assigned
#      Task returns an EXPLICIT "assignee": null, not an absent key.
#   6. The username -> id resolution is CACHED per process: two separate
#      dispatch declarations naming the SAME role only ever trigger ONE
#      GET /projects/:id/users?search=... call for that username — both
#      results still echo the correct "set" outcome (#582).
#   7. handoff_accept: the IDENTICAL derivation, on its own coupled PUT
#      (handoff::done + old status:: removed, new status:: added, assignee
#      set, all together) — echoed the same way (#582).
#   9. (#582) A role RECOGNIZED by policy.cjs's own ROLES list ("devops") but
#      simply ABSENT from this config's own "roles" map -> the assignee is
#      left untouched exactly like Scenario 5 (no PUT field, no GET /users
#      call for it), but the echoed outcome is the THIRD, distinct value:
#      "role-not-configured", naming the role — proving this outcome is never
#      collapsed with "untouched" even though both produce an identical PUT.
#
# Scenario (RUNNER_ABSENT, no config at all — FATAL since agent-core Task
# #578, no longer the "degrade gracefully" path Task #566 originally chose):
#   8. MCP_GITLAB_PROJECT_CONFIG unset -> loadAndCacheProjectConfig() throws,
#      naming the env var — the identical fail-stop a real server.cjs would
#      hit at startup, before ever answering a "tools/call". status_transition
#      is never even invoked in this scenario any more.
#
# Usage: sh tests/mcp-gitlab-assignee.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts (docs/mcp) checked here:
#   MCPT-31 - work_item_get reports the assignee as {username, id} or null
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-assignee-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

CONFIG_FILE="$WORK_DIR/project-config.json"
cat > "$CONFIG_FILE" <<'EOF'
{
  "schema": "kekrop-mcp-gitlab-config/1",
  "host": "http://example.invalid",
  "projectPath": "kekrop-lab/agent-core/instructions",
  "projectId": 1,
  "defaultBranch": "master",
  "labels": { "repo": "repo::agent-core" },
  "roles": {
    "architect": { "username": "stub-architect", "patFile": ".claude/secrets/gitlab/architect.pat" },
    "coder": { "username": "stub-coder", "patFile": ".claude/secrets/gitlab/coder.pat" },
    "reviewer": { "username": "stub-reviewer", "patFile": ".claude/secrets/gitlab/reviewer.pat" },
    "qa": { "username": "stub-qa-ghost", "patFile": ".claude/secrets/gitlab/qa.pat" }
  },
  "naming": { "task-branch": "task/<iid>-<slug>", "release-branch": "chore/release-v<version>" }
}
EOF

RUNNER="$WORK_DIR/run.cjs"
RUNNER_ABSENT="$WORK_DIR/run-absent.cjs"

# ===========================================================================
# Shared stub-server builder — a factory both runner scripts require(), so
# neither one duplicates the HTTP fixture. Single-quoted heredoc: the shell
# performs NO expansion on this Node source (the python-c-backtick hint's "a python -c
# inside double quotes eats backtick syntax" trap, sidestepped the same way
# every sibling oracle's own runner already is).
# ===========================================================================
STUB_LIB="$WORK_DIR/stub-lib.cjs"
cat > "$STUB_LIB" <<'NODE_EOF'
'use strict';

const http = require('http');

const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };

function gidWI(iid) {
  return 'gid://gitlab/WorkItem/' + iid;
}

// GitLab project members this stub knows about — deliberately WITHOUT
// "stub-qa-ghost" (the config names it, but no such project member exists),
// so Scenario 4's unresolvable-username refusal has something real to fail
// against.
const PROJECT_USERS = [
  { id: 501, username: 'stub-architect' },
  { id: 502, username: 'stub-coder' },
  { id: 503, username: 'stub-reviewer' },
];

function buildStub({ projectId, fullPath, renderReportComment }) {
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
      // agent-core Task #582: the assignee this stub's own PUT handler
      // stores whenever a request body carries "assignee_ids" — null means
      // genuinely unassigned, the same shape work_item_get's own "assignee"
      // field distinguishes from "not read".
      assigneeId: null,
    });
  }

  function shapeNode(item) {
    // agent-core Task #582: WorkItemWidgetAssignees — a single-element
    // nodes array when assigned (GitLab CE has at most one), empty when not.
    // The username is looked up from the SAME PROJECT_USERS roster
    // resolveUserId itself resolves ids against, so a round trip through
    // status_transition/handoff_accept's own PUT and back through
    // work_item_get proves the real id, not a value this stub invents.
    const assignedUser = item.assigneeId ? PROJECT_USERS.find((u) => u.id === item.assigneeId) : null;
    return {
      id: item.gid,
      iid: String(item.iid),
      title: item.title,
      state: item.state === 'closed' ? 'CLOSED' : 'OPEN',
      workItemType: { name: item.type },
      widgets: [
        { description: item.description },
        { labels: { nodes: Array.from(item.labels).map((t) => ({ title: t })) } },
        { assignees: { nodes: assignedUser ? [{ id: 'gid://gitlab/User/' + assignedUser.id, username: assignedUser.username }] : [] } },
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

      requestLog.push({ method: req.method, pathname, search: url.searchParams.get('search'), body: parsedBody });

      function send(status, obj, extraHeaders) {
        res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
        res.end(JSON.stringify(obj));
      }

      if (req.method === 'POST' && pathname === '/api/graphql') {
        send(200, handleGraphQL(parsedBody));
        return;
      }

      const projectBase = '/api/v4/projects/' + projectId;

      if (req.method === 'GET' && pathname === projectBase) {
        send(200, { id: projectId, path_with_namespace: fullPath, default_branch: 'master' });
        return;
      }

      if (req.method === 'GET' && pathname === projectBase + '/users') {
        const search = url.searchParams.get('search') || '';
        const matches = PROJECT_USERS.filter((u) => u.username.indexOf(search) !== -1);
        send(200, matches);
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
          // agent-core Task #582: mirrors real GitLab's own assignee_ids
          // field — stored so a follow-up work_item_get (via the GraphQL
          // stub above) can prove the ACTUAL assignee this PUT just set,
          // never merely infer it from the request body a second time.
          if (Array.isArray(parsedBody.assignee_ids)) {
            item.assigneeId = parsedBody.assignee_ids.length > 0 ? parsedBody.assignee_ids[0] : null;
          }
          send(200, { iid: item.iid, title: item.title, state: item.state, labels: Array.from(item.labels) });
          return;
        }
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

  return { server, listen, items, seed, seedOpenReport, requestLog, requestsMatching, reportOf };
}

module.exports = { buildStub };
NODE_EOF

# ===========================================================================
# RUNNER — config PRESENT (Scenarios 1-7).
# ===========================================================================
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-assignee-1234567890\n', 'utf8');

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
// agent-core Task #582: work_item_get is the READ side proving the SAME
// assignee status_transition/handoff_accept just set — loaded here too so
// this file can round-trip a transition's own PUT through a follow-up read,
// never merely inferring the stored value from the request body a second
// time.
const workItemGet = loadTool('work-item-get.cjs');
const { renderReportComment } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));
const { buildStub } = require(path.join(workDir, 'stub-lib.cjs'));

function textOf(res) {
  return res.content[0].text;
}
function jsonOf(res) {
  return JSON.parse(textOf(res));
}

const { server, listen, items, seed, seedOpenReport, requestLog, requestsMatching } = buildStub({
  projectId: PROJECT_ID,
  fullPath: FULL_PATH,
  renderReportComment,
});

// ---- Task fixtures --------------------------------------------------------
seed(300, 'Task', '1: dispatch declared -> assignee is that role\'s configured user', ['kind::chore', 'status::ready', 'repo::agent-core']);
seed(301, 'Task', '2: notDispatching declared -> assignee is the Architect', ['kind::chore', 'status::ready', 'repo::agent-core']);
seed(302, 'Task', '3: entering park -> assignee is the Architect, no declaration needed', ['kind::chore', 'status::impl', 'repo::agent-core']);
seed(303, 'Task', '4: unresolvable configured username -> refuses the whole call', ['kind::chore', 'status::ready', 'repo::agent-core']);
seed(304, 'Task', '5: non-dispatchable transition -> assignee left untouched', ['kind::chore', 'status::backlog', 'repo::agent-core']);
seed(305, 'Task', '6a: cache probe, first call', ['kind::chore', 'status::ready', 'repo::agent-core']);
seed(306, 'Task', '6b: cache probe, second call, same role', ['kind::chore', 'status::ready', 'repo::agent-core']);
seed(307, 'Task', '7: handoff_accept derives the assignee too', ['kind::chore', 'status::impl', 'repo::agent-core', 'handoff::done']);
// agent-core Task #582: a role RECOGNIZED by ROLES (policy.cjs) but simply
// absent from THIS config's own "roles" map (which only names architect/
// coder/reviewer/qa) — the "role-not-configured" outcome, distinct from
// both Scenario 4 (a configured username that fails to resolve) and
// Scenario 5 (no role derived at all).
seed(308, 'Task', '9: role recognized but not in the config\'s roles map -> role-not-configured', ['kind::chore', 'status::ready', 'repo::agent-core']);

seedOpenReport(300, []);
seedOpenReport(301, []);
seedOpenReport(303, []);
seedOpenReport(305, []);
seedOpenReport(306, []);
seedOpenReport(307, []);
seedOpenReport(308, []);
// 302 (park) and 304 (non-dispatchable) deliberately get no report — neither
// needs one (round-boundary.cjs's own gate is scoped to DISPATCHABLE_TASK_STATUSES,
// and park is handled specially, outside that gate entirely).

const DISPATCH_DECL = (role, agentId) => ({
  role,
  kind: 'initial',
  model: { family: 'sonnet', id: 'sonnet-5' },
  agent_id: agentId,
  session_id: 'session-assignee-test',
});

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_PROJECT_CONFIG = path.join(workDir, 'project-config.json');
  // agent-core Task #602: status_transition's own round-open now ALSO sweeps
  // dispatches[]'s all-null entries via tools/lib/token-split-resolve.cjs —
  // see tests/mcp-gitlab-report.test.sh's own identical override for why
  // this must never scan this machine's real "~/.claude/projects" history.
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');

  // Mirrors server.cjs's own main(): load the project config exactly ONCE,
  // before any "tools/call" — context.cjs's getProjectConfig() throws if
  // called before this, the same fail-stop a real server would hit.
  const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));
  ctxLib.loadAndCacheProjectConfig();

  // =====================================================================
  // 1. "dispatch" declared -> assignee is that role's configured user.
  // =====================================================================
  const dispatchOk = await statusTransition.handler({
    iid: 300,
    to: 'status::impl',
    dispatch: DISPATCH_DECL('coder', 'agent-300'),
  });
  assertTrue('dispatch-ok', dispatchOk.isError === false, JSON.stringify(dispatchOk));
  const put300 = requestsMatching('PUT', /\/issues\/300$/);
  assertEq('dispatch-exactly-one-put', put300.length, 1);
  if (put300[0]) {
    assertEq('dispatch-assignee-is-coder', JSON.stringify(put300[0].body.assignee_ids), JSON.stringify([502]));
  }
  const usersReq300 = requestsMatching('GET', /\/users$/).filter((r) => r.search === 'stub-coder');
  assertEq('dispatch-queried-coder-username', usersReq300.length, 1);
  // #582: the result ECHOES the assignee it just set — "set", naming the
  // role/username/id, never collapsed into a bare null.
  const dispatchJson = jsonOf(dispatchOk);
  assertEq('dispatch-echo-outcome', dispatchJson.assignee && dispatchJson.assignee.outcome, 'set');
  assertEq('dispatch-echo-role', dispatchJson.assignee && dispatchJson.assignee.role, 'coder');
  assertEq('dispatch-echo-username', dispatchJson.assignee && dispatchJson.assignee.username, 'stub-coder');
  assertEq('dispatch-echo-id', dispatchJson.assignee && dispatchJson.assignee.id, 502);
  // #582: re-reading the Task through work_item_get confirms, BY READING
  // rather than by inference, the exact fact #579 could only infer.
  const get300 = jsonOf(await workItemGet.handler({ iid: 300 }));
  assertTrue('dispatch-readback-assignee', !!get300.assignee, JSON.stringify(get300.assignee));
  if (get300.assignee) {
    assertEq('dispatch-readback-username', get300.assignee.username, 'stub-coder');
    assertEq('dispatch-readback-id', get300.assignee.id, 502);
  }

  // =====================================================================
  // 2. "notDispatching" declared -> assignee is the Architect.
  // =====================================================================
  const notDispatchingOk = await statusTransition.handler({
    iid: 301,
    to: 'status::impl',
    notDispatching: 'fixture: nobody dispatched this round',
  });
  assertTrue('not-dispatching-ok', notDispatchingOk.isError === false, JSON.stringify(notDispatchingOk));
  const put301 = requestsMatching('PUT', /\/issues\/301$/);
  assertEq('not-dispatching-exactly-one-put', put301.length, 1);
  if (put301[0]) {
    assertEq('not-dispatching-assignee-is-architect', JSON.stringify(put301[0].body.assignee_ids), JSON.stringify([501]));
  }
  const notDispatchingJson = jsonOf(notDispatchingOk);
  assertEq('not-dispatching-echo-outcome', notDispatchingJson.assignee && notDispatchingJson.assignee.outcome, 'set');
  assertEq('not-dispatching-echo-role', notDispatchingJson.assignee && notDispatchingJson.assignee.role, 'architect');
  assertEq('not-dispatching-echo-username', notDispatchingJson.assignee && notDispatchingJson.assignee.username, 'stub-architect');
  assertEq('not-dispatching-echo-id', notDispatchingJson.assignee && notDispatchingJson.assignee.id, 501);

  // =====================================================================
  // 3. Entering park -> assignee is the Architect, no declaration at all.
  // =====================================================================
  const parkOk = await statusTransition.handler({ iid: 302, to: 'status::awaiting-answer' });
  assertTrue('park-ok', parkOk.isError === false, JSON.stringify(parkOk));
  const put302 = requestsMatching('PUT', /\/issues\/302$/);
  assertEq('park-exactly-one-put', put302.length, 1);
  if (put302[0]) {
    assertEq('park-assignee-is-architect', JSON.stringify(put302[0].body.assignee_ids), JSON.stringify([501]));
  }
  const parkJson = jsonOf(parkOk);
  assertEq('park-echo-outcome', parkJson.assignee && parkJson.assignee.outcome, 'set');
  assertEq('park-echo-role', parkJson.assignee && parkJson.assignee.role, 'architect');
  assertEq('park-echo-username', parkJson.assignee && parkJson.assignee.username, 'stub-architect');
  assertEq('park-echo-id', parkJson.assignee && parkJson.assignee.id, 501);

  // =====================================================================
  // 4. Unresolvable configured username ("qa" -> "stub-qa-ghost", not a
  // real project member) -> refuses the WHOLE call. No PUT, label untouched.
  // =====================================================================
  let refusal4 = null;
  try {
    await statusTransition.handler({
      iid: 303,
      to: 'status::impl',
      dispatch: DISPATCH_DECL('qa', 'agent-303'),
    });
  } catch (e) {
    refusal4 = e;
  }
  assertTrue('unresolvable-username-throws', refusal4 instanceof Error, 'expected the call to throw, it did not');
  if (refusal4) {
    assertTrue('unresolvable-username-names-username', /stub-qa-ghost/.test(refusal4.message), refusal4.message);
    assertTrue('unresolvable-username-names-config-key', /roles\.qa\.username/.test(refusal4.message), refusal4.message);
  }
  assertEq('unresolvable-username-no-put-sent', requestsMatching('PUT', /\/issues\/303$/).length, 0);
  assertTrue('unresolvable-username-still-ready', items.get(303).labels.has('status::ready'), '');

  // =====================================================================
  // 5. Non-dispatchable, non-park transition -> assignee field absent from
  // the PUT body entirely (not even an empty array) — left completely
  // untouched.
  // =====================================================================
  const nonDispatchableOk = await statusTransition.handler({ iid: 304, to: 'status::planning' });
  assertTrue('non-dispatchable-ok', nonDispatchableOk.isError === false, JSON.stringify(nonDispatchableOk));
  const put304 = requestsMatching('PUT', /\/issues\/304$/);
  assertEq('non-dispatchable-exactly-one-put', put304.length, 1);
  if (put304[0]) {
    assertTrue('non-dispatchable-no-assignee-field', !('assignee_ids' in put304[0].body), JSON.stringify(put304[0].body));
  }
  // #582: "untouched" — no role derived at all — is its own DISTINCT
  // outcome, never collapsed with "role-not-configured" (Scenario 9 below)
  // even though both leave assignee_ids absent from the PUT.
  const nonDispatchableJson = jsonOf(nonDispatchableOk);
  assertEq('non-dispatchable-echo-outcome', nonDispatchableJson.assignee && nonDispatchableJson.assignee.outcome, 'untouched');
  assertEq('non-dispatchable-echo-role', nonDispatchableJson.assignee && nonDispatchableJson.assignee.role, null);
  assertEq('non-dispatchable-echo-username', nonDispatchableJson.assignee && nonDispatchableJson.assignee.username, null);
  assertEq('non-dispatchable-echo-id', nonDispatchableJson.assignee && nonDispatchableJson.assignee.id, null);
  // #582: work_item_get on a Task that was never assigned returns an
  // EXPLICIT null, distinguishable from "field absent" (JSON.stringify
  // would drop an absent key silently; this checks the parsed value itself).
  const get304 = jsonOf(await workItemGet.handler({ iid: 304 }));
  assertTrue('non-dispatchable-readback-has-assignee-key', Object.prototype.hasOwnProperty.call(get304, 'assignee'), JSON.stringify(get304));
  assertEq('non-dispatchable-readback-assignee-null', get304.assignee, null);

  // =====================================================================
  // 6. Caching: two dispatch declarations naming the SAME role only ever
  // trigger ONE GET /users?search=... call for that username.
  // =====================================================================
  const beforeCacheProbeUsersCalls = requestsMatching('GET', /\/users$/).filter((r) => r.search === 'stub-reviewer').length;
  const cacheFirst = await statusTransition.handler({
    iid: 305,
    to: 'status::impl',
    dispatch: DISPATCH_DECL('reviewer', 'agent-305'),
  });
  assertTrue('cache-first-ok', cacheFirst.isError === false, JSON.stringify(cacheFirst));
  const cacheSecond = await statusTransition.handler({
    iid: 306,
    to: 'status::impl',
    dispatch: DISPATCH_DECL('reviewer', 'agent-306'),
  });
  assertTrue('cache-second-ok', cacheSecond.isError === false, JSON.stringify(cacheSecond));
  const afterCacheProbeUsersCalls = requestsMatching('GET', /\/users$/).filter((r) => r.search === 'stub-reviewer').length;
  assertEq('cache-only-one-users-lookup-total', afterCacheProbeUsersCalls - beforeCacheProbeUsersCalls, 1);
  const put305 = requestsMatching('PUT', /\/issues\/305$/);
  const put306 = requestsMatching('PUT', /\/issues\/306$/);
  if (put305[0]) assertEq('cache-first-assignee', JSON.stringify(put305[0].body.assignee_ids), JSON.stringify([503]));
  if (put306[0]) assertEq('cache-second-assignee', JSON.stringify(put306[0].body.assignee_ids), JSON.stringify([503]));
  const cacheFirstJson = jsonOf(cacheFirst);
  const cacheSecondJson = jsonOf(cacheSecond);
  assertEq('cache-first-echo-outcome', cacheFirstJson.assignee && cacheFirstJson.assignee.outcome, 'set');
  assertEq('cache-first-echo-username', cacheFirstJson.assignee && cacheFirstJson.assignee.username, 'stub-reviewer');
  assertEq('cache-second-echo-outcome', cacheSecondJson.assignee && cacheSecondJson.assignee.outcome, 'set');
  assertEq('cache-second-echo-username', cacheSecondJson.assignee && cacheSecondJson.assignee.username, 'stub-reviewer');

  // =====================================================================
  // 7. handoff_accept: the identical derivation, on its own coupled PUT.
  // =====================================================================
  const handoffOk = await handoffAccept.handler({
    iid: 307,
    to: 'status::review',
    dispatch: DISPATCH_DECL('reviewer', 'agent-307'),
  });
  assertTrue('handoff-accept-ok', handoffOk.isError === false, JSON.stringify(handoffOk));
  const put307 = requestsMatching('PUT', /\/issues\/307$/);
  assertEq('handoff-accept-exactly-one-put', put307.length, 1);
  if (put307[0]) {
    assertEq('handoff-accept-assignee-is-reviewer', JSON.stringify(put307[0].body.assignee_ids), JSON.stringify([503]));
    assertTrue('handoff-accept-labels-also-changed', typeof put307[0].body.add_labels === 'string' && put307[0].body.add_labels.indexOf('status::review') !== -1, JSON.stringify(put307[0].body));
  }
  const handoffJson = jsonOf(handoffOk);
  assertEq('handoff-accept-echo-outcome', handoffJson.assignee && handoffJson.assignee.outcome, 'set');
  assertEq('handoff-accept-echo-role', handoffJson.assignee && handoffJson.assignee.role, 'reviewer');
  assertEq('handoff-accept-echo-username', handoffJson.assignee && handoffJson.assignee.username, 'stub-reviewer');
  assertEq('handoff-accept-echo-id', handoffJson.assignee && handoffJson.assignee.id, 503);

  // =====================================================================
  // 9 (#582): a role RECOGNIZED by policy.cjs's own ROLES list ("devops")
  // but simply ABSENT from this config's own "roles" map -> the assignee is
  // left untouched (no GET /users call, no "assignee_ids" field on the PUT
  // at all — the SAME degrade this module's own "Absent config" doctrine
  // has always applied), and the echoed outcome is "role-not-configured" —
  // distinct from Scenario 4's throw (a configured username that fails to
  // resolve) and Scenario 5's "untouched" (no role derived at all).
  // =====================================================================
  const beforeDevopsUsersCalls = requestsMatching('GET', /\/users$/).filter((r) => r.search === 'stub-devops').length;
  const roleNotConfiguredOk = await statusTransition.handler({
    iid: 308,
    to: 'status::impl',
    dispatch: DISPATCH_DECL('devops', 'agent-308'),
  });
  assertTrue('role-not-configured-ok', roleNotConfiguredOk.isError === false, JSON.stringify(roleNotConfiguredOk));
  const put308 = requestsMatching('PUT', /\/issues\/308$/);
  assertEq('role-not-configured-exactly-one-put', put308.length, 1);
  if (put308[0]) {
    assertTrue('role-not-configured-no-assignee-field', !('assignee_ids' in put308[0].body), JSON.stringify(put308[0].body));
  }
  const afterDevopsUsersCalls = requestsMatching('GET', /\/users$/).filter((r) => r.search === 'stub-devops').length;
  assertEq('role-not-configured-no-users-lookup', afterDevopsUsersCalls - beforeDevopsUsersCalls, 0);
  const roleNotConfiguredJson = jsonOf(roleNotConfiguredOk);
  assertEq('role-not-configured-echo-outcome', roleNotConfiguredJson.assignee && roleNotConfiguredJson.assignee.outcome, 'role-not-configured');
  assertEq('role-not-configured-echo-role', roleNotConfiguredJson.assignee && roleNotConfiguredJson.assignee.role, 'devops');
  assertEq('role-not-configured-echo-username', roleNotConfiguredJson.assignee && roleNotConfiguredJson.assignee.username, null);
  assertEq('role-not-configured-echo-id', roleNotConfiguredJson.assignee && roleNotConfiguredJson.assignee.id, null);
  // #753: what this outcome means moved out of the (length-capped) tool description into the result itself.
  assertTrue(
    'role-not-configured-echo-note',
    !!roleNotConfiguredJson.assignee && typeof roleNotConfiguredJson.assignee.note === 'string' &&
      roleNotConfiguredJson.assignee.note.includes('names no username') && roleNotConfiguredJson.assignee.note.includes('"devops"'),
    JSON.stringify(roleNotConfiguredJson.assignee),
  );
  const get308 = jsonOf(await workItemGet.handler({ iid: 308 }));
  assertEq('role-not-configured-readback-assignee-null', get308.assignee, null);

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s) (config-present runner)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write('OK: config-present runner passed\n');
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in config-present runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
  server.close();
});
NODE_EOF

# ===========================================================================
# RUNNER_ABSENT — no MCP_GITLAB_PROJECT_CONFIG at all (Scenario 8). Since
# agent-core Task #578, absent config is FATAL at the same priming call a
# real server.cjs's own main() makes at startup — this runner proves exactly
# that (loadAndCacheProjectConfig() throws, naming the env var) and stops
# there, never going on to call status_transition.handler the way it used to:
# a real server never reaches a "tools/call" past this point either, so
# there is no assignee-degrade behaviour left to exercise here any more (the
# assignee.cjs "ABSENT CONFIG" degrade is now provably dead code — see that
# module's own header comment).
# ===========================================================================
cat > "$RUNNER_ABSENT" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const secretsDir = path.join(workDir, 'secrets-absent');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-assignee-absent-1234567890\n', 'utf8');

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

const { renderReportComment } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));
const { buildStub } = require(path.join(workDir, 'stub-lib.cjs'));

// The stub server is still built (unused connection facts included) purely
// so this runner's own shape stays close to RUNNER above and to every other
// tests/mcp-gitlab-*.test.sh file's own harness convention — nothing here
// actually calls it, since a real server would never reach a "tools/call"
// with no project config loaded either.
const { server, listen } = buildStub({
  projectId: PROJECT_ID,
  fullPath: FULL_PATH,
  renderReportComment,
});

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  delete process.env.MCP_GITLAB_PROJECT_CONFIG;

  const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));
  let threw = null;
  try {
    ctxLib.loadAndCacheProjectConfig();
  } catch (e) {
    threw = e;
  }
  assertTrue(
    'absent-config-throws',
    threw instanceof Error,
    'expected loadAndCacheProjectConfig() to throw when MCP_GITLAB_PROJECT_CONFIG is unset, it did not',
  );
  if (threw) {
    assertTrue('absent-config-names-env-var', /MCP_GITLAB_PROJECT_CONFIG/.test(threw.message), threw.message);
  }

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s) (absent-config runner)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write('OK: absent-config runner passed\n');
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in absent-config runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
  server.close();
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER_ABSENT"

echo "OK: all mcp-gitlab-assignee.test.sh cases passed (dispatch declared -> that role's configured user; notDispatching declared -> the Architect; entering park -> the Architect with no declaration; an unresolvable configured username refuses the whole call, naming the username and the config key, with no PUT sent; a non-dispatchable/non-park transition leaves the assignee field completely absent from the PUT; username -> id resolution is cached per process; handoff_accept derives the identical assignee on its own coupled PUT; a role recognized by policy.cjs but absent from the config's own roles map leaves the assignee untouched too, distinctly from a non-dispatchable move (#582); status_transition/handoff_accept now ECHO the assignee outcome they just computed (set/untouched/role-not-configured, #582), and work_item_get reads the same fact back off the item, an explicit null when genuinely unassigned; and (since agent-core Task #578) an absent project config makes loadAndCacheProjectConfig() throw, naming the env var, before status_transition is ever invoked at all)"
