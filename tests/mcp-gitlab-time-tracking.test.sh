#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-ADM-5 — time_tracking_get returns timeStats and every timelog entry
#   MCP-ADM-6 — time_tracking_correct makes one correction per call and refuses an invalid one
#   MCP-ADM-7 — a correction succeeds only when the read-back shows exactly the expected change
#   MCP-SAFE-4 — the write is verified by reading state before and after
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/tools/time-tracking-get.cjs AND
# tooling/mcp-gitlab/tools/time-tracking-correct.cjs (Task #675, child of
# Issue #671, Ask item 2), plus their shared tooling/mcp-gitlab/tools/lib/
# time-tracking.cjs: before this, no tool in the family could read a Task's
# billed time entry by entry or correct it, and a consumer Architect could not
# tell whether a `/spend -Xh` quick action had landed.
#
# Lives at the repository ROOT under tests/, outside every vendored layer —
# nothing here is added to .claude/instructions.yml. Runs against the WORKING
# TREE copy of the tool modules, never a vendored one. Picked up by the shared
# tests-core CI job via its tests/mcp-gitlab-*.test.sh glob; this Task
# adds no CI job of its own.
#
# Self-contained: NO real network call and NO real GitLab token — a stub HTTP
# server (Node stdlib `http`, loopback, ephemeral port) stands in for GitLab's
# GraphQL endpoint (Issue.timelogs read, timelogDelete) and REST
# add_spent_time, and a throwaway PAT file lives in a scratch directory. Tool
# handlers are require()d and called directly (never through JSON-RPC).
#
# THE TWO-SIDED POINT (Task #675's own Verification): the stub has FAITHFUL
# Tasks and deliberately LYING Tasks — a delete that answers success but
# removes nothing, a delete that removes the entry but leaves the total stale,
# an adjust that answers 201 but stores nothing, an adjust that stores the
# wrong sign. Every lying case must come back isError:true from the read-back
# comparison; a tool that trusted the write's own response would report
# success there and go RED here. (Proven red by hand against a variant whose
# verifyDelete/verifyAdjust return silently — recorded in the Task's report.)
#
# Cases:
#   - schema sanity + role gating: both tools Architect-only (policy.cjs
#     checkToolPermission refuses every other role, allows the Architect, and
#     neither is in READ_TOOLS).
#   - time_tracking_get: exact output shape off a stub Task with a positive, a
#     negative and an author-less entry; cursor pagination past 100 entries;
#     an unresolvable Task refused; read-only (GraphQL queries only).
#   - time_tracking_correct argument refusals (no network call at all): both /
#     neither of the two operations, zero or fractional seconds, summary with
#     delete, empty summary.
#   - delete-by-id: faithful path (GET-read, delete, read-back; entry gone,
#     totals moved by exactly that entry); an id that is not one of THIS
#     Task's entries (unknown, or another Task's) refused before any write.
#   - signed adjust: faithful positive-with-summary and negative paths (REST
#     duration sent as "<N>s", exactly one new entry, totals moved); a
#     subtraction larger than the total refused before any write.
#   - read-back mismatches reported as FAILURE: delete-lies, delete leaves a
#     stale total, adjust-lies, adjust stores the wrong sign.
#
# Usage: sh tests/mcp-gitlab-time-tracking.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"
MCP_GITLAB_DIR="$REPO_ROOT/tooling/mcp-gitlab"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-time-tracking-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell expands nothing in the Node source below.
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const mcpGitlabDir = process.env.MCP_GITLAB_DIR;
const workDir = process.env.WORK_DIR;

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

const FULL_PATH = 'group/project';
const PROJECT_ID = 1;

// ---- stub GitLab state ------------------------------------------------------
let nextTimelogId = 1000;
function tl(seconds, summary, username) {
  nextTimelogId += 1;
  return {
    id: nextTimelogId,
    timeSpent: seconds,
    spentAt: '2026-10-01T05:30:00Z',
    summary: summary === undefined ? null : summary,
    user: username === null ? null : { username: username || 'kekrop-coder' },
    note: null,
  };
}

// mode: how the stub behaves for this Task's WRITES — 'faithful' or one of the lying modes.
const ISSUES = {};
function addIssue(iid, mode, timelogs) {
  ISSUES[iid] = { iid, id: 5000 + iid, mode, timelogs, totalOverride: null };
}
function total(issue) {
  return issue.totalOverride !== null ? issue.totalOverride : issue.timelogs.reduce((s, t) => s + t.timeSpent, 0);
}

addIssue(10, 'faithful', [tl(600, 'first window'), tl(-120, 'correction', 'kekrop-architect'), tl(60, null, null)]);
addIssue(11, 'delete-lies', [tl(300, 'a'), tl(200, 'b')]);
addIssue(12, 'adjust-lies', [tl(300, 'a')]);
addIssue(13, 'adjust-wrong-sign', [tl(900, 'a')]);
addIssue(14, 'delete-stale-total', [tl(300, 'a'), tl(200, 'b')]);
addIssue(15, 'faithful', Array.from({ length: 150 }, () => tl(10, 'bulk')));
addIssue(16, 'faithful', [tl(45, 'other task entry')]);

const requestLog = []; // { method, path, kind }

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;
    let body = {};
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    } catch (e) {
      body = {};
    }
    const send = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'POST' && p === '/api/graphql') {
      const q = String(body.query || '');
      const v = body.variables || {};
      if (q.indexOf('timelogDelete') !== -1) {
        requestLog.push({ method: 'POST', path: p, kind: 'gql-delete' });
        const gid = String(v.id || '');
        for (const issue of Object.values(ISSUES)) {
          const idx = issue.timelogs.findIndex((t) => 'gid://gitlab/Timelog/' + t.id === gid);
          if (idx === -1) continue;
          const entry = issue.timelogs[idx];
          if (issue.mode === 'delete-lies') {
            // Answers success, removes nothing.
          } else if (issue.mode === 'delete-stale-total') {
            issue.totalOverride = total(issue); // freeze the total at its pre-delete value
            issue.timelogs.splice(idx, 1);
          } else {
            issue.timelogs.splice(idx, 1);
          }
          return send(200, { data: { timelogDelete: { errors: [], timelog: { id: gid, timeSpent: entry.timeSpent } } } });
        }
        return send(200, { errors: [{ message: 'The resource that you are attempting to access does not exist or you don\'t have permission to perform this action' }] });
      }
      requestLog.push({ method: 'POST', path: p, kind: 'gql-read' });
      if (v.fullPath !== FULL_PATH) return send(200, { data: { project: null } });
      const issue = ISSUES[Number(v.iid)];
      if (!issue) return send(200, { data: { project: { issue: null } } });
      const offset = v.after ? Number(v.after) : 0;
      const page = issue.timelogs.slice(offset, offset + 100);
      const hasNext = offset + 100 < issue.timelogs.length;
      return send(200, {
        data: {
          project: {
            issue: {
              id: 'gid://gitlab/Issue/' + issue.id,
              iid: String(issue.iid),
              timeEstimate: 3600,
              totalTimeSpent: total(issue),
              timelogs: {
                count: issue.timelogs.length,
                totalSpentTime: String(total(issue)),
                pageInfo: { hasNextPage: hasNext, endCursor: hasNext ? String(offset + 100) : null },
                nodes: page.map((t) => ({
                  id: 'gid://gitlab/Timelog/' + t.id,
                  timeSpent: t.timeSpent,
                  spentAt: t.spentAt,
                  summary: t.summary,
                  user: t.user,
                  note: t.note,
                })),
              },
            },
          },
        },
      });
    }

    const spend = /^\/api\/v4\/projects\/(\d+)\/issues\/(\d+)\/add_spent_time$/.exec(p);
    if (req.method === 'POST' && spend) {
      requestLog.push({ method: 'POST', path: p, kind: 'rest-add-spent-time', body });
      const issue = ISSUES[Number(spend[2])];
      if (!issue) return send(404, { message: '404 Not found' });
      const m = /^(-?\d+)s$/.exec(String(body.duration || ''));
      if (!m) return send(400, { message: 'stub: duration must be "<N>s", got ' + JSON.stringify(body.duration) });
      const secs = Number(m[1]);
      if (total(issue) + secs < 0) return send(400, { message: { base: ['Time to subtract exceeds the total time spent'] } });
      if (issue.mode === 'adjust-lies') {
        // 201, stores nothing.
      } else if (issue.mode === 'adjust-wrong-sign') {
        issue.timelogs.push(tl(Math.abs(secs), body.summary));
      } else {
        issue.timelogs.push(tl(secs, body.summary, 'kekrop-architect'));
      }
      return send(201, { time_estimate: 3600, total_time_spent: total(issue) });
    }

    requestLog.push({ method: req.method, path: p, kind: 'unexpected' });
    return send(404, { message: 'not found in stub: ' + req.method + ' ' + p });
  });
});

function listen() {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function resultJson(res) {
  return JSON.parse(res.content[0].text);
}
function kindsSince(mark) {
  return requestLog.slice(mark).map((r) => r.kind);
}

async function main() {
  const port = await listen();

  const secretsDir = path.join(workDir, 'secrets');
  fs.mkdirSync(secretsDir, { recursive: true });
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');

  const configPath = path.join(workDir, 'project-config.json');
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
    }),
    'utf8',
  );

  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_PROJECT_CONFIG = configPath;
  require(path.join(mcpGitlabDir, 'context.cjs')).loadAndCacheProjectConfig();

  const getTool = require(path.join(toolsDir, 'time-tracking-get.cjs'));
  const correctTool = require(path.join(toolsDir, 'time-tracking-correct.cjs'));
  const schemaValidate = require(path.join(mcpGitlabDir, 'schema-validate.cjs'));
  const policy = require(path.join(mcpGitlabDir, 'policy.cjs'));

  // ---- schema sanity ----------------------------------------------------------
  assertEq('get-name', getTool.name, 'time_tracking_get');
  assertEq('correct-name', correctTool.name, 'time_tracking_correct');
  for (const t of [getTool, correctTool]) {
    assertTrue('schema-no-additional-props-' + t.name, t.inputSchema.additionalProperties === false, 'must refuse unknown properties');
    assertEq('schema-required-' + t.name, t.inputSchema.required, ['taskIid']);
    try {
      schemaValidate.assertSchemaSupported(t.inputSchema, t.name, '');
    } catch (e) {
      fail('schema-supported-' + t.name, e && e.message);
    }
    assertTrue('schema-extra-arg-refused-' + t.name, schemaValidate.validateToolArgs(t, { taskIid: 1, bogus: 1 }).ok === false, 'unknown arg must be refused');
    assertTrue('schema-missing-taskIid-refused-' + t.name, schemaValidate.validateToolArgs(t, {}).ok === false, 'missing taskIid must be refused');
  }

  // ---- role gating: Architect-only -------------------------------------------
  for (const toolName of ['time_tracking_get', 'time_tracking_correct']) {
    assertTrue('architect-only-listed-' + toolName, policy.ARCHITECT_ONLY_TOOLS.includes(toolName), 'not in ARCHITECT_ONLY_TOOLS');
    assertTrue('not-in-read-tools-' + toolName, !policy.READ_TOOLS.includes(toolName), 'must not be a READ_TOOL');
    assertTrue('architect-allowed-' + toolName, policy.checkToolPermission('architect', toolName, { taskIid: 10 }, {}).ok === true, 'the Architect must be allowed');
    for (const role of policy.ROLES.filter((r) => r !== 'architect')) {
      const r = policy.checkToolPermission(role, toolName, { taskIid: 10 }, {});
      assertTrue('non-architect-refused-' + toolName + '-' + role, r.ok === false, role + ' must be refused ' + toolName + ', got ' + JSON.stringify(r));
    }
  }

  // ---- get: shape --------------------------------------------------------------
  let mark = requestLog.length;
  const g = await getTool.handler({ taskIid: 10 });
  assertTrue('get-not-error', g.isError === false, JSON.stringify(g));
  const gj = resultJson(g);
  assertEq('get-time-stats', gj.timeStats, { timeEstimateSeconds: 3600, totalSpentSeconds: 540 });
  assertEq('get-task-iid', gj.taskIid, 10);
  assertEq('get-count', gj.timelogCount, 3);
  assertEq('get-entry-keys', Object.keys(gj.timelogs[0]).sort(), ['gid', 'id', 'noteId', 'seconds', 'spentAt', 'summary', 'username']);
  assertEq('get-entry-0', [gj.timelogs[0].id, gj.timelogs[0].seconds, gj.timelogs[0].summary, gj.timelogs[0].username], [ISSUES[10].timelogs[0].id, 600, 'first window', 'kekrop-coder']);
  assertEq('get-negative-entry', [gj.timelogs[1].seconds, gj.timelogs[1].username], [-120, 'kekrop-architect']);
  assertEq('get-authorless-entry', [gj.timelogs[2].username, gj.timelogs[2].summary], [null, null]);
  assertTrue('get-numeric-id', Number.isInteger(gj.timelogs[0].id) && gj.timelogs[0].gid === 'gid://gitlab/Timelog/' + gj.timelogs[0].id, JSON.stringify(gj.timelogs[0]));
  assertEq('get-read-only', kindsSince(mark), ['gql-read']);

  // pagination
  mark = requestLog.length;
  const gp = resultJson(await getTool.handler({ taskIid: 15 }));
  assertEq('get-paginated-count', [gp.timelogCount, gp.timelogs.length, gp.timeStats.totalSpentSeconds], [150, 150, 1500]);
  assertEq('get-paginated-two-pages', kindsSince(mark), ['gql-read', 'gql-read']);

  // unresolvable
  const gu = await getTool.handler({ taskIid: 99 });
  assertTrue('get-unresolvable-refused', gu.isError === true, JSON.stringify(gu));

  // ---- correct: argument refusals (no network at all) --------------------------
  mark = requestLog.length;
  const badArgs = [
    ['neither', { taskIid: 10 }],
    ['both', { taskIid: 10, deleteTimelogId: 1, adjustSeconds: 5 }],
    ['zero-adjust', { taskIid: 10, adjustSeconds: 0 }],
    ['fractional-adjust', { taskIid: 10, adjustSeconds: 1.5 }],
    ['summary-with-delete', { taskIid: 10, deleteTimelogId: 1, summary: 'x' }],
    ['empty-summary', { taskIid: 10, adjustSeconds: 5, summary: '  ' }],
    ['bad-task-iid', { taskIid: 0, adjustSeconds: 5 }],
  ];
  for (const [label, args] of badArgs) {
    const r = await correctTool.handler(args);
    assertTrue('args-refused-' + label, r.isError === true, JSON.stringify(r));
  }
  assertEq('args-refusals-no-network', kindsSince(mark), []);

  // ---- delete: faithful path -----------------------------------------------------
  const victim = ISSUES[10].timelogs[1]; // the -120 entry
  mark = requestLog.length;
  const d = await correctTool.handler({ taskIid: 10, deleteTimelogId: victim.id });
  assertTrue('delete-ok', d.isError === false, JSON.stringify(d));
  const dj = resultJson(d);
  assertEq('delete-before', dj.before, { totalSpentSeconds: 540, timelogCount: 3 });
  assertEq('delete-after', dj.after, { totalSpentSeconds: 660, timelogCount: 2 });
  assertEq('delete-removed', [dj.removed.id, dj.removed.seconds], [victim.id, -120]);
  assertEq('delete-request-shape', kindsSince(mark), ['gql-read', 'gql-delete', 'gql-read']);
  assertTrue('delete-really-gone', !ISSUES[10].timelogs.some((t) => t.id === victim.id), 'stub still holds the entry');

  // delete: id not on THIS task -> refused before any write
  mark = requestLog.length;
  const otherTaskEntry = ISSUES[16].timelogs[0];
  const dOther = await correctTool.handler({ taskIid: 10, deleteTimelogId: otherTaskEntry.id });
  assertTrue('delete-other-task-refused', dOther.isError === true, JSON.stringify(dOther));
  assertTrue('delete-other-task-untouched', ISSUES[16].timelogs.length === 1, 'another Task\'s entry was deleted');
  const dUnknown = await correctTool.handler({ taskIid: 10, deleteTimelogId: 999999 });
  assertTrue('delete-unknown-refused', dUnknown.isError === true, JSON.stringify(dUnknown));
  assertEq('delete-refusals-read-only', kindsSince(mark), ['gql-read', 'gql-read']);

  // delete: unresolvable task
  const dNoTask = await correctTool.handler({ taskIid: 99, deleteTimelogId: 1 });
  assertTrue('delete-unresolvable-task-refused', dNoTask.isError === true, JSON.stringify(dNoTask));

  // ---- adjust: faithful paths -------------------------------------------------------
  mark = requestLog.length;
  const aPos = await correctTool.handler({ taskIid: 10, adjustSeconds: 300, summary: 'late bill' });
  assertTrue('adjust-pos-ok', aPos.isError === false, JSON.stringify(aPos));
  const apj = resultJson(aPos);
  assertEq('adjust-pos-before-after', [apj.before, apj.after], [{ totalSpentSeconds: 660, timelogCount: 2 }, { totalSpentSeconds: 960, timelogCount: 3 }]);
  assertEq('adjust-pos-added', [apj.added.seconds, apj.added.summary], [300, 'late bill']);
  assertEq('adjust-pos-request-shape', kindsSince(mark), ['gql-read', 'rest-add-spent-time', 'gql-read']);
  const restCall = requestLog.slice(mark).find((r) => r.kind === 'rest-add-spent-time');
  assertEq('adjust-pos-duration-has-explicit-unit', [restCall.body.duration, restCall.body.summary], ['300s', 'late bill']);

  const aNeg = await correctTool.handler({ taskIid: 10, adjustSeconds: -900 });
  assertTrue('adjust-neg-ok', aNeg.isError === false, JSON.stringify(aNeg));
  const anj = resultJson(aNeg);
  assertEq('adjust-neg-after', anj.after, { totalSpentSeconds: 60, timelogCount: 4 });
  assertEq('adjust-neg-added', anj.added.seconds, -900);
  const negCall = requestLog.filter((r) => r.kind === 'rest-add-spent-time').pop();
  assertEq('adjust-neg-duration', negCall.body.duration, '-900s');
  assertTrue('adjust-neg-no-summary-key', !('summary' in negCall.body), JSON.stringify(negCall.body));

  // subtraction larger than the total: refused before any write
  mark = requestLog.length;
  const aOver = await correctTool.handler({ taskIid: 10, adjustSeconds: -61 });
  assertTrue('adjust-over-subtract-refused', aOver.isError === true, JSON.stringify(aOver));
  assertEq('adjust-over-subtract-no-write', kindsSince(mark), ['gql-read']);

  // ---- read-back mismatches are FAILURES (the two-sided half) ---------------------------
  mark = requestLog.length;
  const lieDelete = await correctTool.handler({ taskIid: 11, deleteTimelogId: ISSUES[11].timelogs[0].id });
  assertTrue('delete-lies-reported-as-failure', lieDelete.isError === true, 'a delete the read-back does not confirm was reported as success: ' + JSON.stringify(lieDelete));
  assertTrue('delete-lies-names-cause', /still present/.test(lieDelete.content[0].text) && /before=/.test(lieDelete.content[0].text) && /after=/.test(lieDelete.content[0].text), lieDelete.content[0].text);
  assertEq('delete-lies-did-attempt-write', kindsSince(mark), ['gql-read', 'gql-delete', 'gql-read']);

  const staleDelete = await correctTool.handler({ taskIid: 14, deleteTimelogId: ISSUES[14].timelogs[0].id });
  assertTrue('delete-stale-total-reported-as-failure', staleDelete.isError === true, JSON.stringify(staleDelete));
  assertTrue('delete-stale-total-names-totals', /do not show exactly its removal/.test(staleDelete.content[0].text), staleDelete.content[0].text);

  const lieAdjust = await correctTool.handler({ taskIid: 12, adjustSeconds: 120, summary: 'x' });
  assertTrue('adjust-lies-reported-as-failure', lieAdjust.isError === true, 'an adjust the read-back does not confirm was reported as success: ' + JSON.stringify(lieAdjust));
  assertTrue('adjust-lies-names-cause', /exactly one new timelog entry/.test(lieAdjust.content[0].text), lieAdjust.content[0].text);

  const signAdjust = await correctTool.handler({ taskIid: 13, adjustSeconds: -100 });
  assertTrue('adjust-wrong-sign-reported-as-failure', signAdjust.isError === true, JSON.stringify(signAdjust));
  assertTrue('adjust-wrong-sign-names-cause', /does not carry what was sent/.test(signAdjust.content[0].text), signAdjust.content[0].text);

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-time-tracking.test.sh cases passed (both tools Architect-only; time_tracking_get exact ' +
      'shape incl. negative/author-less entries, pagination past 100, unresolvable Task refused, GraphQL reads only; ' +
      'time_tracking_correct argument refusals with no network call, delete-by-id and signed adjust each verified by ' +
      'read-back, foreign/unknown timelog ids and over-subtraction refused before any write, and four lying-GitLab ' +
      'cases (delete removes nothing, delete leaves a stale total, adjust stores nothing, adjust stores the wrong ' +
      'sign) all reported as failure rather than success)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" MCP_GITLAB_DIR="$MCP_GITLAB_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
