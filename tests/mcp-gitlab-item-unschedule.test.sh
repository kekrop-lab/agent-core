#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tools/item-unschedule.cjs's own `item_unschedule` (agent-core
# Task #592) — the one coupled route out of a milestone. Same shape and
# spirit as tests/mcp-gitlab-item-close-handoff-terminal.test.sh (same
# stub-server technique, same in-memory work-item store): deliberately at
# the repository ROOT, outside every vendored layer (core/, tooling/,
# stack/*) — nothing here is added to .claude/instructions.yml and the
# drift manifest does not grow. Picked up by the shared tests-core CI
# job (#250) via its tests/mcp-gitlab-*.test.sh glob — this file adds no CI
# job of its own and edits neither .gitlab-ci.yml nor
# .claude/project_params.md.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server this file starts itself, on loopback (127.0.0.1, ephemeral
# port), speaks both the GraphQL surface (workItems(iids:...), including the
# Milestone widget) and the REST surface (project, issues GET/PUT)
# item-unschedule.cjs and status-transition.cjs actually call.
#
# Scenarios (per #592's own four decided input rows, plus both refusals its
# dispatch names explicitly):
#   1. Task carrying a milestone: milestone cleared, status::* untouched,
#      exactly ONE PUT carrying milestone_id: 0 and no label fields at all.
#   2. Issue at issue::planned: milestone cleared AND the classifier moves
#      to issue::backlog, in the SAME single PUT (milestone_id: 0,
#      add_labels=issue::backlog, remove_labels=issue::planned together).
#   3. Issue at issue::backlog: milestone cleared only — no label fields
#      ride the PUT, since the classifier is already correct.
#   4. Issue at issue::resolved: refused before any GitLab call — terminal
#      state, no back edge exists or is ever added. Zero PUTs sent.
#  4a. Issue carrying no recognized issue::* classifier at all (Reviewer,
#      MR !636, Minor finding — rework round 1): the fifth defensive refusal
#      branch, refused before any GitLab call, milestone untouched, zero
#      PUTs sent.
#   5. status_transition STILL refuses issue::planned -> issue::backlog —
#      the deliberate divergence from the original request (#592's own
#      header): ISSUE_GRAPH never grows that edge, so the coupling stays
#      structural rather than a caller convention. Zero PUTs sent.
#   6. Self-verification: a live PUT response that (per a simulated GitLab
#      defect) still carries a milestone after milestone_id: 0 was sent is
#      caught and refused, never reported as a false success — the concrete
#      proof that item-unschedule.cjs's own "verify against the live
#      instance, not the documentation" check actually fires.
#
# Usage: sh tests/mcp-gitlab-item-unschedule.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts (docs/mcp) checked here:
#   MCPT-12 - item_unschedule clears an item's milestone and de-plans an Issue in the same request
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-item-unschedule-test.$$)"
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
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-item-unschedule-1234567890\n', 'utf8');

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

const itemUnschedule = loadTool('item-unschedule.cjs');
const statusTransition = loadTool('status-transition.cjs');

function textOf(res) {
  return res.content[0].text;
}

// ---- stub GitLab: REST + GraphQL, one project, in-memory work items ------
const TYPE_GIDS = { Issue: 'gid://gitlab/WorkItems::Type/8', Task: 'gid://gitlab/WorkItems::Type/1' };
function gidWI(iid) {
  return 'gid://gitlab/WorkItem/' + iid;
}

const items = new Map();
// `milestone`: null, or { id, iid, title, state } (REST-numeric id — the
// same shape a live GitLab issue's own "milestone" field carries).
// `buggyMilestoneClear`: when true, the stub's own PUT handler applies
// every OTHER field change (labels) but deliberately leaves `milestone`
// untouched — simulating a live instance that does NOT honour
// milestone_id: 0, so scenario 6 can prove item-unschedule.cjs's own
// post-write self-check actually catches the disagreement.
function seed(iid, type, labels, milestone, buggyMilestoneClear) {
  items.set(iid, {
    iid,
    gid: gidWI(iid),
    type,
    state: 'opened',
    labels: new Set(labels),
    milestone: milestone || null,
    buggyMilestoneClear: !!buggyMilestoneClear,
  });
}

seed(800, 'Task', ['kind::chore', 'status::impl', 'repo::agent-core'], { id: 50, iid: 5, title: 'v1.0', state: 'active' });
seed(801, 'Issue', ['kind::feature', 'issue::planned', 'repo::agent-core'], { id: 51, iid: 6, title: 'v1.1', state: 'active' });
seed(802, 'Issue', ['kind::feature', 'issue::backlog', 'repo::agent-core'], { id: 52, iid: 7, title: 'v1.2', state: 'active' });
seed(803, 'Issue', ['kind::feature', 'issue::resolved', 'repo::agent-core'], { id: 53, iid: 8, title: 'v1.3', state: 'active' });
seed(804, 'Issue', ['kind::feature', 'issue::planned', 'repo::agent-core'], { id: 54, iid: 9, title: 'v1.4', state: 'active' }, true);
seed(805, 'Issue', ['kind::feature', 'issue::planned', 'repo::agent-core'], null);
seed(806, 'Issue', ['kind::feature', 'repo::agent-core'], { id: 55, iid: 10, title: 'v1.5', state: 'active' });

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
      item.milestone
        ? { milestone: { id: 'gid://gitlab/Milestone/' + item.milestone.id, iid: String(item.milestone.iid), title: item.milestone.title, state: item.milestone.state } }
        : { milestone: null },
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
        if (Object.prototype.hasOwnProperty.call(parsedBody, 'milestone_id')) {
          if (!item.buggyMilestoneClear && parsedBody.milestone_id === 0) {
            item.milestone = null;
          }
          // buggyMilestoneClear: deliberately leaves item.milestone
          // untouched — see seed()'s own comment, scenario 6.
        }
        send(200, {
          iid: item.iid,
          state: item.state,
          labels: Array.from(item.labels),
          milestone: item.milestone,
        });
        return;
      }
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

  // ---- Scenario 1: Task, milestone cleared, status::* untouched --------
  {
    const res = await itemUnschedule.handler({ iid: 800 });
    assertTrue('task-succeeds', res.isError === false, textOf(res));
    assertTrue('task-milestone-cleared-in-store', items.get(800).milestone === null, JSON.stringify(items.get(800)));
    assertTrue('task-status-untouched', items.get(800).labels.has('status::impl'), JSON.stringify(Array.from(items.get(800).labels)));

    const puts = putRequestsFor(800);
    assertTrue('task-exactly-one-put', puts.length === 1, JSON.stringify(puts));
    if (puts.length === 1) {
      const body = puts[0].body;
      assertTrue('task-put-milestone-id-zero', body.milestone_id === 0, JSON.stringify(body));
      assertTrue(
        'task-put-carries-no-label-fields',
        body.add_labels === undefined && body.remove_labels === undefined,
        JSON.stringify(body),
      );
    }

    const parsed = JSON.parse(textOf(res));
    assertTrue('task-result-itemtype', parsed.itemType === 'Task', JSON.stringify(parsed));
    assertTrue('task-result-milestone-from', parsed.milestone && parsed.milestone.from && parsed.milestone.from.id === 50, JSON.stringify(parsed));
    assertTrue('task-result-no-status-key', parsed.status === undefined, JSON.stringify(parsed));
  }

  // ---- Scenario 2: Issue at issue::planned -> milestone cleared AND
  // de-planned to issue::backlog, in the SAME single PUT ------------------
  {
    const res = await itemUnschedule.handler({ iid: 801 });
    assertTrue('planned-succeeds', res.isError === false, textOf(res));
    assertTrue('planned-milestone-cleared', items.get(801).milestone === null, JSON.stringify(items.get(801)));
    assertTrue('planned-now-backlog', items.get(801).labels.has('issue::backlog'), JSON.stringify(Array.from(items.get(801).labels)));
    assertTrue('planned-label-removed', !items.get(801).labels.has('issue::planned'), JSON.stringify(Array.from(items.get(801).labels)));

    const puts = putRequestsFor(801);
    assertTrue('planned-exactly-one-put', puts.length === 1, JSON.stringify(puts));
    if (puts.length === 1) {
      const body = puts[0].body;
      assertTrue('planned-put-milestone-id-zero', body.milestone_id === 0, JSON.stringify(body));
      assertTrue('planned-put-add-labels', body.add_labels === 'issue::backlog', JSON.stringify(body));
      assertTrue('planned-put-remove-labels', body.remove_labels === 'issue::planned', JSON.stringify(body));
    }

    const parsed = JSON.parse(textOf(res));
    assertTrue('planned-result-status', parsed.status && parsed.status.from === 'issue::planned' && parsed.status.to === 'issue::backlog', JSON.stringify(parsed));
  }

  // ---- Scenario 3: Issue at issue::backlog -> milestone cleared only ---
  {
    const res = await itemUnschedule.handler({ iid: 802 });
    assertTrue('backlog-succeeds', res.isError === false, textOf(res));
    assertTrue('backlog-milestone-cleared', items.get(802).milestone === null, JSON.stringify(items.get(802)));
    assertTrue('backlog-still-backlog', items.get(802).labels.has('issue::backlog'), JSON.stringify(Array.from(items.get(802).labels)));

    const puts = putRequestsFor(802);
    assertTrue('backlog-exactly-one-put', puts.length === 1, JSON.stringify(puts));
    if (puts.length === 1) {
      const body = puts[0].body;
      assertTrue('backlog-put-milestone-id-zero', body.milestone_id === 0, JSON.stringify(body));
      assertTrue(
        'backlog-put-carries-no-label-fields',
        body.add_labels === undefined && body.remove_labels === undefined,
        JSON.stringify(body),
      );
    }
  }

  // ---- Scenario 4: Issue at issue::resolved -> refused, no GitLab PUT --
  {
    const res = await itemUnschedule.handler({ iid: 803 });
    assertTrue('resolved-refused', res.isError === true, textOf(res));
    assertTrue('resolved-refusal-names-terminal', textOf(res).indexOf('terminal') !== -1, textOf(res));
    assertTrue('resolved-milestone-untouched', items.get(803).milestone !== null, JSON.stringify(items.get(803)));

    const puts = putRequestsFor(803);
    assertTrue('resolved-zero-puts', puts.length === 0, JSON.stringify(puts));
  }

  // ---- Scenario 4a: Issue carrying no recognized issue::* classifier at
  // all (neither issue::backlog, issue::planned nor issue::resolved) ->
  // refused, no GitLab PUT, milestone untouched -- the fifth defensive
  // refusal branch (Reviewer, MR !636, Minor finding) --------------------
  {
    const res = await itemUnschedule.handler({ iid: 806 });
    assertTrue('unrecognized-refused', res.isError === true, textOf(res));
    assertTrue('unrecognized-refusal-names-none-found', textOf(res).indexOf('found: none') !== -1, textOf(res));
    assertTrue('unrecognized-milestone-untouched', items.get(806).milestone !== null, JSON.stringify(items.get(806)));

    const puts = putRequestsFor(806);
    assertTrue('unrecognized-zero-puts', puts.length === 0, JSON.stringify(puts));
  }

  // ---- Scenario 5: status_transition still refuses the de-planning edge,
  // even after ISSUE_GRAPH's own transitions table is consulted for a
  // freshly-planned Issue -------------------------------------------------
  {
    const res = await statusTransition.handler({ iid: 805, to: 'issue::backlog' });
    assertTrue('status-transition-still-refuses', res.isError === true, textOf(res));

    const puts = putRequestsFor(805);
    assertTrue('status-transition-zero-puts', puts.length === 0, JSON.stringify(puts));
  }

  // ---- Scenario 6: self-verification catches a live PUT response that
  // still carries a milestone after milestone_id: 0 was sent --------------
  {
    const res = await itemUnschedule.handler({ iid: 804 });
    assertTrue('buggy-clear-refused', res.isError === true, textOf(res));
    assertTrue(
      'buggy-clear-refusal-names-verification',
      textOf(res).indexOf('milestone_id: 0') !== -1,
      textOf(res),
    );
    // The PUT itself WAS sent (the stub's own defect is in what it did with
    // it, not that item_unschedule failed to call it) — one PUT, caught
    // afterward by the response-shape check, never silently trusted.
    const puts = putRequestsFor(804);
    assertTrue('buggy-clear-one-put-sent', puts.length === 1, JSON.stringify(puts));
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
    'OK: item_unschedule clears a milestone (Task and Issue), couples the issue::planned -> issue::backlog ' +
      're-classification into the SAME PUT, refuses at issue::resolved AND at an unrecognized/missing issue::* ' +
      'classifier (both defensive refusal branches, neither sending a PUT), status_transition still refuses the ' +
      'de-planning edge on its own, and a live PUT response that fails to actually clear the milestone is caught ' +
      'by self-verification rather than reported as success\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
