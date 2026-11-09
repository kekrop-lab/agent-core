#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TIME-7 - the role's signal bills its own earlier closed window exactly once (case A)
#   REP-TIME-8 - label-event evidence is scoped to the window's role (case A)
#   REP-TIME-13 - closeDelayed, autoClosed and finalizeUpperBound windows are never billed, on both paths (case B)
# tests/mcp-gitlab-time-billing.test.sh — agent-core Task #674 (Issue #671,
# Ask item 1): a dispatch window is billed AT MOST ONCE, and a window that
# was closed late is skipped with a recorded reason rather than billed at its
# wall-clock span.
#
# Targets tooling/mcp-gitlab/tools/handoff-signal.cjs (`recordSpentTime`, the
# role's own billing) and tooling/mcp-gitlab/tools/lib/close-time-backfill.cjs
# (`backfillUntrackedDispatchWindows`, the Architect's close-time fallback),
# run against the WORKING TREE copies. Lives at the repository root, outside
# every vendored layer, like every tests/mcp-gitlab-*.test.sh file; picked up
# automatically by the shared `tests-core` CI job's glob. Needs only
# `node` — no token, no network: the GitLab client is an in-process fake and
# the two context/work-item helpers handoff_signal reads are replaced on
# their own module objects (both are looked up at call time).
#
# Cases:
#   A. THE #164 SEQUENCE (consumer dnd-helper-back, 2026-09-29/30): a coder
#      window is closed BEFORE the coder's own handoff_signal lands (so the
#      signal's label event falls OUTSIDE the window's [started, ended] span);
#      a later round's handoff_signal and then the Architect's close-time
#      backfill both ran with no `timeLogged` marker placed yet. Before the
#      fix that window was billed three times; it must be billed exactly once
#      — and another role's genuinely dead window must STILL be backfilled
#      (the label-event evidence is scoped to the window's own role).
#   B. closeDelayed (any cause) and autoClosed windows: skipped with a
#      recorded reason, nothing billed — on BOTH paths.
#   C. Control: a plainly closed, never-signalled window is still billed once
#      (guards against the skips above passing trivially).
#
# Usage: sh tests/mcp-gitlab-time-billing.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-time-billing-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));
const wi = require(path.join(toolsDir, '..', 'work-items.cjs'));
const handoffSignal = require(path.join(toolsDir, 'handoff-signal.cjs'));
const { backfillUntrackedDispatchWindows } = require(path.join(toolsDir, 'lib', 'close-time-backfill.cjs'));
const { renderReportComment, findReportNote } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));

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

const PROJECT_ID = 1;
const USERNAMES = { coder: 'kekrop-coder', reviewer: 'kekrop-reviewer', architect: 'kekrop-architect' };

// ---- per-Task fake GitLab state -------------------------------------------
let state;
function newState(taskIid, dispatches) {
  state = {
    taskIid,
    labels: new Set(['status::impl']),
    labelEvents: [],
    spendPosts: [],
    note: {
      id: 5000 + taskIid,
      body: renderReportComment({
        schema: 'kekrop-task-report/1',
        task: taskIid,
        issue: null,
        branch: 'task/' + taskIid + '-time-billing-fixture',
        mr: null,
        dispatches,
        draft: true,
        adoptionEntryText: null,
        followUpsText: null,
      }),
    },
    currentRole: 'coder',
  };
}

function reportOf() {
  return findReportNote([state.note]).report;
}
function writeReport(report) {
  state.note.body = renderReportComment(report);
}
function mutateDispatches(fn) {
  const report = reportOf();
  report.dispatches = fn(report.dispatches);
  writeReport(report);
}

const fakeClient = {
  async rest(req) {
    const base = '/projects/' + PROJECT_ID + '/issues/' + state.taskIid;
    const lastPage = { 'x-next-page': '' };
    if (req.method === 'GET' && req.path === base + '/notes') return { json: [state.note], headers: lastPage };
    if (req.path === base + '/notes/' + state.note.id) {
      if (req.method === 'PUT') state.note.body = req.body.body;
      return { json: state.note, headers: {} };
    }
    if (req.method === 'GET' && req.path === base + '/resource_label_events') return { json: state.labelEvents, headers: lastPage };
    if (req.method === 'POST' && req.path === base + '/add_spent_time') {
      const m = /seq=(\d+)\]/.exec(String(req.body.summary || ''));
      state.spendPosts.push({ seq: m ? Number(m[1]) : null, duration: req.body.duration, summary: req.body.summary, byRole: state.currentRole });
      return { json: { total_time_spent: 1 }, headers: {} };
    }
    throw new Error('fake client: unexpected request ' + req.method + ' ' + req.path);
  },
};

// handoff_signal looks all of these up at call time on the module objects, so
// replacing them here intercepts every GitLab touch it makes.
let nextEventAt = null;
ctxLib.resolveContext = () => ({ host: 'http://stub.invalid', role: state.currentRole, projectId: PROJECT_ID });
ctxLib.getClient = () => ({ client: fakeClient, projectId: PROJECT_ID });
ctxLib.getProjectConfig = () => ({ roles: Object.fromEntries(Object.entries(USERNAMES).map(([r, u]) => [r, { username: u }])) });
wi.fetchProjectFullPath = async () => 'stub/project';
wi.fetchWorkItemNodeByIid = async () => ({ workItemType: { name: 'Task' } });
wi.parseWidgets = () => ({ labelTitles: Array.from(state.labels) });
wi.patchIssue = async (_client, _projectId, _iid, patch) => {
  for (const label of patch.addLabels || []) {
    state.labels.add(label);
    // GitLab records the label add as a resource_label_events row, stamped by
    // the acting user — the evidence the reconciliation reads. The stamp is
    // set per step so the chronology of each case is exact.
    state.labelEvents.push({
      action: 'add',
      label: { name: label },
      created_at: nextEventAt,
      user: { username: USERNAMES[state.currentRole] },
    });
  }
  return {};
};

function entry(seq, role, started, ended, extra) {
  return Object.assign(
    {
      seq, role, kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started, ended,
      input: 1, output: 2, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 3,
    },
    extra || {},
  );
}

async function signal(role, kind, eventAt) {
  state.currentRole = role;
  nextEventAt = eventAt;
  const res = await handoffSignal.handler({ taskIid: state.taskIid, kind });
  if (res.isError !== false) fail('signal-' + role + '-' + kind, JSON.stringify(res));
  return JSON.parse(res.content[0].text);
}
// What handoff_accept does between rounds: clears the handoff label (the
// resource_label_events "add" row stays) — WITHOUT placing a timeLogged marker
// here, which is exactly the #164 gap (the marker lands later, if ever).
function acceptWithoutMarker(kind) {
  state.labels.delete('handoff::' + kind);
}
async function backfill() {
  state.currentRole = 'architect';
  return backfillUntrackedDispatchWindows(fakeClient, PROJECT_ID, state.taskIid, reportOf(), state.note.id);
}
function postsFor(seq) {
  return state.spendPosts.filter((p) => p.seq === seq);
}

(async () => {
  // ===== Case A: the #164 sequence ==========================================
  // seq 1 (coder) is CLOSED before the coder ever signals; the coder's own
  // signal therefore stamps its label event AFTER the window's `ended`.
  newState(164, [
    entry(1, 'coder', '2026-09-28T15:00:00.000Z', '2026-09-29T04:30:00.000Z'),
    // seq 2: a different role's genuinely dead window — no reviewer signal
    // ever lands, so only the Architect's close-time backfill can recover it.
    entry(2, 'reviewer', '2026-09-29T04:30:00.000Z', '2026-09-29T05:00:00.000Z'),
  ]);

  // Step 1: the coder's own signal — bills seq 1 (closed, never billed).
  const step1 = await signal('coder', 'done', '2026-09-29T04:51:00.000Z');
  assertEq('A-step1-seq1-billed-once', postsFor(1).length, 1);
  assertTrue('A-step1-logged', (step1.spentTime.loggedWindows || []).some((w) => w.seq === 1), JSON.stringify(step1.spentTime));
  // #753: the hand-off of loggedWindows/failedWindows to handoff_accept is named in the result's nextSteps (it left
  // the length-capped tool description).
  assertTrue(
    'A-step1-nextSteps-names-handoff-accept-handoff',
    Array.isArray(step1.nextSteps) && step1.nextSteps.length === 1 && step1.nextSteps[0].includes('spentTime.loggedWindows') &&
      step1.nextSteps[0].includes('"failedWindows"') && step1.nextSteps[0].includes('handoff_accept'),
    JSON.stringify(step1.nextSteps),
  );
  acceptWithoutMarker('done');

  // Step 2: a later coder round opens (seq 3, still open) and signals. No
  // marker was ever placed on seq 1.
  mutateDispatches((d) => d.concat([entry(3, 'coder', '2026-09-30T00:00:00.000Z', null)]));
  await signal('coder', 'done', '2026-09-30T12:02:00.000Z');
  assertEq('A-step2-seq1-still-billed-once', postsFor(1).length, 1);
  assertEq('A-step2-seq3-billed-once', postsFor(3).length, 1);
  acceptWithoutMarker('done');

  // Step 3: round 3's window is closed (a real, undelayed close), and the
  // Architect closes the Task — close-time backfill runs over the report.
  mutateDispatches((d) => d.map((x) => (x.seq === 3 ? Object.assign({}, x, { ended: '2026-09-30T12:00:00.000Z' }) : x)));
  const closeBackfill = await backfill();

  assertEq('A-final-seq1-billed-exactly-once', postsFor(1).length, 1);
  assertEq('A-final-seq3-billed-exactly-once', postsFor(3).length, 1);
  // The reviewer's dead window is NOT collateral damage of the coder's events.
  assertEq('A-final-other-roles-dead-window-still-backfilled', postsFor(2).length, 1);
  assertTrue(
    'A-final-seq1-recorded-as-unconfirmed-not-silently-dropped',
    closeBackfill.windows.some((w) => w.seq === 1 && w.attempted === false && w.unconfirmed === true && typeof w.reason === 'string' && w.reason !== ''),
    JSON.stringify(closeBackfill.windows),
  );

  // ===== Case B: late-closed windows are skipped with a reason ==============
  const lateShapes = [
    ['closeDelayed-orchestrator-delay', { closeDelayed: { cause: 'orchestrator-delay', reason: 'Architect returned a day later' } }, /closeDelayed/],
    ['closeDelayed-channel-outage', { closeDelayed: { cause: 'channel-outage', reason: 'MCP channel was down' } }, /closeDelayed/],
    ['closeDelayed-other', { closeDelayed: { cause: 'other', reason: 'unspecified' } }, /closeDelayed/],
    ['autoClosed', { autoClosed: true }, /autoClosed/],
  ];
  let iid = 700;
  for (const [name, flags, reasonRe] of lateShapes) {
    iid += 1;
    // 29.6 h of wall-clock for a window that was really worked for minutes —
    // the #159 seq 3 shape.
    const lateWindow = () => entry(1, 'coder', '2026-09-29T00:00:00.000Z', '2026-09-30T05:36:00.000Z', flags);

    // B1: the role's own signal path.
    newState(iid, [lateWindow()]);
    const sig = await signal('coder', 'done', '2026-09-30T06:00:00.000Z');
    assertEq('B1-' + name + '-nothing-billed', state.spendPosts.length, 0);
    const w1 = (sig.spentTime.windows || []).find((w) => w.seq === 1);
    assertTrue(
      'B1-' + name + '-skip-recorded-with-reason',
      !!w1 && w1.attempted === false && w1.lateClosed === true && reasonRe.test(String(w1.reason)),
      JSON.stringify(sig.spentTime),
    );
    assertEq('B1-' + name + '-handoff-still-succeeds', sig.alreadySignalled, false);

    // B2: the Architect's close-time backfill path (fresh Task, no events).
    iid += 100;
    newState(iid, [lateWindow()]);
    const bf = await backfill();
    assertEq('B2-' + name + '-nothing-billed', state.spendPosts.length, 0);
    const w2 = bf.windows.find((w) => w.seq === 1);
    assertTrue(
      'B2-' + name + '-skip-recorded-with-reason',
      !!w2 && w2.attempted === false && w2.lateClosed === true && reasonRe.test(String(w2.reason)),
      JSON.stringify(bf.windows),
    );
    assertEq('B2-' + name + '-nothing-marked', bf.backfilledSeqs.length, 0);
    iid -= 100;
  }

  // ===== Case C: control — a plain closed, never-signalled window bills once
  iid = 900;
  newState(iid, [entry(1, 'coder', '2026-09-29T00:00:00.000Z', '2026-09-29T00:20:00.000Z')]);
  await signal('coder', 'done', '2026-09-29T00:21:00.000Z');
  assertEq('C-control-signal-bills-once', postsFor(1).length, 1);
  assertEq('C-control-duration-is-the-window-span', postsFor(1).length === 1 ? postsFor(1)[0].duration : null, '1200s');
  iid = 901;
  newState(iid, [entry(1, 'coder', '2026-09-29T00:00:00.000Z', '2026-09-29T00:20:00.000Z')]);
  const controlBackfill = await backfill();
  assertEq('C-control-backfill-bills-once', postsFor(1).length, 1);
  assertEq('C-control-backfill-marks-it', controlBackfill.backfilledSeqs.length, 1);

  if (failCount > 0) {
    process.stdout.write(failures.join('\n') + '\n');
    process.stdout.write(failCount + ' case(s) failed\n');
    process.exit(1);
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: time billing — the #164 sequence bills the window exactly once across signal, a later signal and close-time backfill (another role\'s dead window still backfilled); closeDelayed (3 causes) and autoClosed windows are skipped with a reason on both paths; a plain closed window still bills once\n',
  );
})().catch((e) => {
  process.stdout.write('FAIL [harness]: ' + (e && e.stack ? e.stack : e) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" MCP_GITLAB_CLAUDE_PROJECTS_DIR="$WORK_DIR/no-such-claude-projects" node "$RUNNER"
