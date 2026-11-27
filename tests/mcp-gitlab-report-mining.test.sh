#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-MINE-1 - the six GitLab-side fields are computed from tracker data by pure mining functions
#   REP-MINE-6 - threads are bucketed into one round per dispatch window; finalizeUpperBound yields no round
#   REP-MINE-7 - pipelines is one record per run with kind mr or branch
#   REP-MINE-8 - code counts come from the branch diff; an unreadable diff is refused
#   REP-MINE-11 - timing is mined from label events and the closing instant is stamped
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/mcp-gitlab/tools/lib/report-mining.cjs
# (Task #477 — report_finalize mines route/timing/review/qa/pipelines/code
# from GitLab itself, rather than accepting them as caller-computed
# arguments). Deliberately at the repository ROOT, outside every vendored
# layer (core/, tooling/, stack/*) — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Runs
# against the WORKING TREE copy of tooling/mcp-gitlab/tools/lib/report-mining.cjs,
# never a vendored one. Picked up by the shared tests-core CI job with
# no further wiring — this Task adds no CI job and edits neither
# .gitlab-ci.yml nor .claude/project_params.md (the tests/mcp-gitlab-*.test.sh
# glob already covers it).
#
# Exercises ONLY the PURE functions this module exports (mineRoute,
# mineTiming, mineReviewQaRounds, minePipelines, countDiffLines, mineCode) —
# none of them takes a client or does network I/O, so this oracle feeds
# fixture JSON directly, exactly as `report-mining.cjs`'s own header
# describes, and needs no fake HTTP server (`http.createServer`) at all. The
# one function this module exports that DOES talk to GitLab
# (`mineReportFields`) is a thin orchestrator with no logic of its own to
# prove beyond "calls the right endpoint with the right args and feeds the
# result to the pure functions above" — left untested by this file, per
# this project's own coder/project_patterns.md "Test stack for new code".
#
# Self-contained: no token, no network, no live GitLab call — every case
# below is a hand-built fixture object, fed straight to the module's own
# exported functions inside one Node process (see run.cjs below), which
# does its own table-driven assert_eq and prints a single OK line on a
# clean run, or FAIL blocks (case name, expected vs. actual) and a non-zero
# exit otherwise — same shape and spirit as tests/mine-severity.test.sh.
#
# Usage: sh tests/mcp-gitlab-report-mining.test.sh
# Exit: 0 and one OK line on a clean run; non-zero with FAIL detail lines
# otherwise.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MODULE="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/report-mining.cjs"

[ -f "$MODULE" ] || { echo "ERROR: report-mining.cjs not found at $MODULE" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-mining-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/run.cjs" <<'RUNEOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const modulePath = process.argv[2];
const rm = require(modulePath);

let FAIL_COUNT = 0;
const FAILURES = [];

function assertEq(label, expected, actual) {
  const e = JSON.stringify(expected);
  const a = JSON.stringify(actual);
  if (e === a) return;
  FAIL_COUNT += 1;
  FAILURES.push(`FAIL [${label}]:\n  expected ${e}\n  got      ${a}`);
}

// ===== mineRoute =====

assertEq('route: empty feed -> null', null, rm.mineRoute([]));

assertEq(
  'route: sequence with a rework loop, remove events and non-status labels ignored',
  ['backlog', 'ready', 'impl', 'review', 'impl', 'review'],
  rm.mineRoute([
    { action: 'add', label: { name: 'repo::agent-core' }, created_at: '2026-01-01T00:00:00.000Z' },
    { action: 'add', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:00:00.000Z' },
    { action: 'add', label: { name: 'status::ready' }, created_at: '2026-01-01T00:01:00.000Z' },
    { action: 'remove', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:01:00.000Z' },
    { action: 'add', label: { name: 'status::impl' }, created_at: '2026-01-01T00:02:00.000Z' },
    { action: 'remove', label: { name: 'status::ready' }, created_at: '2026-01-01T00:02:00.000Z' },
    { action: 'add', label: { name: 'handoff::done' }, created_at: '2026-01-01T00:05:00.000Z' },
    { action: 'add', label: { name: 'status::review' }, created_at: '2026-01-01T00:06:00.000Z' },
    { action: 'remove', label: { name: 'status::impl' }, created_at: '2026-01-01T00:06:00.000Z' },
    { action: 'add', label: { name: 'status::impl' }, created_at: '2026-01-01T00:10:00.000Z' },
    { action: 'remove', label: { name: 'status::review' }, created_at: '2026-01-01T00:10:00.000Z' },
    { action: 'add', label: { name: 'status::review' }, created_at: '2026-01-01T00:15:00.000Z' },
    { action: 'remove', label: { name: 'status::impl' }, created_at: '2026-01-01T00:15:00.000Z' },
  ]),
);

// The contrast agent-core Task #559 names on the record: the OLD
// self-loop-shaped bounce (status::review -> status::impl -> status::review,
// used purely to shed handoff::done, with no genuine rework behind it) is
// legal per tooling/check-status-transitions.cjs's own ALLOWED_TRANSITIONS
// table (review -> impl is a real edge), so that checker reports it clean —
// but it still POLLUTES the mined route with a spurious "impl" segment that
// carries no round behind it, exactly the property #559's own chosen answer
// (accepting the handoff at the close instead) avoids entirely. Kept as a
// fixture so this is a measurement, not only a paragraph in the Task's own
// text.
assertEq(
  'route: agent-core Task #559 contrast -- the old review->impl->review bounce pollutes the route with a bare impl segment',
  ['review', 'impl', 'review'],
  rm.mineRoute([
    { action: 'add', label: { name: 'status::review' }, created_at: '2026-09-01T12:00:00.000Z' },
    { action: 'add', label: { name: 'handoff::done' }, created_at: '2026-09-01T12:01:00.000Z' },
    { action: 'add', label: { name: 'status::impl' }, created_at: '2026-09-01T12:02:00.000Z' },
    { action: 'remove', label: { name: 'status::review' }, created_at: '2026-09-01T12:02:00.000Z' },
    { action: 'remove', label: { name: 'handoff::done' }, created_at: '2026-09-01T12:02:00.000Z' },
    { action: 'add', label: { name: 'status::review' }, created_at: '2026-09-01T12:03:00.000Z' },
    { action: 'remove', label: { name: 'status::impl' }, created_at: '2026-09-01T12:03:00.000Z' },
    { action: 'add', label: { name: 'handoff::done' }, created_at: '2026-09-01T12:04:00.000Z' },
  ]),
);

// ===== mineTiming =====

assertEq('timing: empty feed -> null', null, rm.mineTiming([]));

const TIMING_EVENTS = [
  { action: 'add', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:00:00.000Z' },
  { action: 'add', label: { name: 'status::ready' }, created_at: '2026-01-01T00:03:00.000Z' },
  { action: 'remove', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:03:00.000Z' },
  { action: 'add', label: { name: 'status::impl' }, created_at: '2026-01-01T00:04:00.000Z' },
  { action: 'remove', label: { name: 'status::ready' }, created_at: '2026-01-01T00:04:00.000Z' },
  // one closed awaiting-answer park inside impl
  { action: 'add', label: { name: 'status::awaiting-answer' }, created_at: '2026-01-01T00:05:00.000Z' },
  { action: 'remove', label: { name: 'status::impl' }, created_at: '2026-01-01T00:05:00.000Z' },
  { action: 'add', label: { name: 'status::impl' }, created_at: '2026-01-01T00:15:00.000Z' },
  { action: 'remove', label: { name: 'status::awaiting-answer' }, created_at: '2026-01-01T00:15:00.000Z' },
  { action: 'add', label: { name: 'status::review' }, created_at: '2026-01-01T00:20:00.000Z' },
  { action: 'remove', label: { name: 'status::impl' }, created_at: '2026-01-01T00:20:00.000Z' },
  // status::review is still open — no matching remove event
];

const timing = rm.mineTiming(TIMING_EVENTS);
assertEq('timing: created is the earliest event timestamp', '2026-01-01T00:00:00.000Z', timing.created);
assertEq(
  'timing: stage_seconds sums closed segments (impl split across the park), omits the still-open one',
  { backlog: 180, ready: 60, impl: 360, 'awaiting-answer': 600 },
  timing.stage_seconds,
);
assertEq('timing: awaiting_answer parks/seconds from the one closed park', { parks: 1, seconds: 600 }, timing.awaiting_answer);

assertEq(
  'timing: an open (unresumed) park still counts toward parks, never toward seconds',
  { parks: 1, seconds: 0 },
  rm.mineTiming([
    { action: 'add', label: { name: 'status::impl' }, created_at: '2026-01-01T00:00:00.000Z' },
    { action: 'add', label: { name: 'status::awaiting-answer' }, created_at: '2026-01-01T00:10:00.000Z' },
    { action: 'remove', label: { name: 'status::impl' }, created_at: '2026-01-01T00:10:00.000Z' },
  ]).awaiting_answer,
);

// ===== mineTiming — closedAt (Task #478) =====
// Backward compatibility already exercised above: every one of those calls
// omits the second argument entirely and keeps behaving exactly as before
// this Task (no `closed` key, a still-open segment contributes nothing).

const timingClosed = rm.mineTiming(TIMING_EVENTS, '2026-01-01T00:30:00.000Z');
assertEq('timing+closedAt: closed is set to the resolved instant verbatim', '2026-01-01T00:30:00.000Z', timingClosed.closed);
assertEq(
  'timing+closedAt: the still-open final segment (status::review) is now closed at closedAt too',
  { backlog: 180, ready: 60, impl: 360, 'awaiting-answer': 600, review: 600 },
  timingClosed.stage_seconds,
);
assertEq(
  'timing+closedAt: a fully-elapsed segment already closed by a real remove event is untouched',
  60,
  timingClosed.stage_seconds.ready,
);

assertEq(
  'timing+closedAt: a still-open (unresumed) park is closed at closedAt too, no longer stuck at 0 seconds',
  { parks: 1, seconds: 300 },
  rm.mineTiming(
    [
      { action: 'add', label: { name: 'status::impl' }, created_at: '2026-01-01T00:00:00.000Z' },
      { action: 'add', label: { name: 'status::awaiting-answer' }, created_at: '2026-01-01T00:10:00.000Z' },
      { action: 'remove', label: { name: 'status::impl' }, created_at: '2026-01-01T00:10:00.000Z' },
    ],
    '2026-01-01T00:15:00.000Z',
  ).awaiting_answer,
);

assertEq('timing: empty feed -> null even when closedAt is given (nothing to mine at all)', null, rm.mineTiming([], '2026-01-01T00:30:00.000Z'));

// ===== mineReviewQaRounds =====

assertEq(
  'review-qa: role never dispatched -> null',
  null,
  rm.mineReviewQaRounds([], [{ role: 'coder', kind: 'initial', started: '2026-01-01T00:00:00.000Z', ended: '2026-01-01T00:10:00.000Z' }], 'reviewer'),
);

// agent-core Task #558: the exclusion is keyed on
// report-schema.cjs's shared isGuessedBoundEntry predicate now, never a
// re-derived check here — see that function's own header for the two
// guessed-bound shapes it recognizes.
assertEq(
  'review-qa: a finalizeUpperBound dispatch of the role -> null, not a guessed-bound round',
  null,
  rm.mineReviewQaRounds(
    [],
    [
      {
        role: 'reviewer',
        kind: 'initial',
        started: '2026-01-01T00:00:00.000Z',
        ended: '2026-01-01T00:05:00.000Z',
        autoClosed: true,
        finalizeUpperBound: true,
      },
    ],
    'reviewer',
  ),
);

// rework r1 (Reviewer-caught, Blocker): the LEGACY zero-length shape — an
// entry predating "finalizeUpperBound" entirely (autoClosed: true,
// ended === started, NO finalizeUpperBound key at all) — the ONLY shape
// every report finalized before this Task could ever carry. This is the
// exact case the original fix's "finalizeUpperBound !== true" filter
// silently stopped excluding (undefined !== true -> true -> included),
// reinterpreting an already-finalized report's stored history as a live
// round it never was. This case would have FAILED before this rework.
assertEq(
  'review-qa: a LEGACY zero-length autoClosed dispatch (no finalizeUpperBound key) -> null, not a guessed-bound round',
  null,
  rm.mineReviewQaRounds(
    [],
    [
      {
        role: 'reviewer',
        kind: 'initial',
        started: '2026-01-01T00:00:00.000Z',
        ended: '2026-01-01T00:00:00.000Z',
        autoClosed: true,
      },
    ],
    'reviewer',
  ),
);

// #558: the OTHER autoClosed shape — closed because the NEXT round opened
// (tools/lib/report-schema.cjs's autoCloseOpenWindowsForNewRound) — is a
// REAL, measured round and must still count, unlike either shape above.
assertEq(
  'review-qa: an autoClosed-but-not-finalizeUpperBound dispatch of the role still counts as a real round',
  [{ round: 1, threads: 0, by_severity: { blocker: 0, critical: 0, major: 0, minor: 0 } }],
  rm.mineReviewQaRounds(
    [],
    [{ role: 'reviewer', kind: 'initial', started: '2026-01-01T00:00:00.000Z', ended: '2026-01-01T00:05:00.000Z', autoClosed: true }],
    'reviewer',
  ),
);

const DISPATCHES = [
  { role: 'coder', kind: 'initial', started: '2026-01-01T00:00:00.000Z', ended: '2026-01-01T00:10:00.000Z' },
  { role: 'reviewer', kind: 'initial', started: '2026-01-01T00:10:00.000Z', ended: '2026-01-01T00:20:00.000Z' },
  { role: 'coder', kind: 'rework', started: '2026-01-01T00:20:00.000Z', ended: '2026-01-01T00:25:00.000Z' },
  { role: 'reviewer', kind: 'rework', started: '2026-01-01T00:25:00.000Z', ended: '2026-01-01T00:28:00.000Z' },
];

const DISCUSSIONS = [
  // round 1: two threads, one Major (canonical form), one Minor (bare form)
  { id: 'd1', notes: [{ created_at: '2026-01-01T00:12:00.000Z', body: '**[Severity: Major]** needs a fix' }] },
  { id: 'd2', notes: [{ created_at: '2026-01-01T00:15:00.000Z', body: '**[Minor]** nit' }] },
  // round 2: one Blocker, case-insensitively tagged, plus one untagged thread
  { id: 'd3', notes: [{ created_at: '2026-01-01T00:26:00.000Z', body: '**[SEVERITY: Blocker]** breaks the build' }] },
  { id: 'd4', notes: [{ created_at: '2026-01-01T00:27:00.000Z', body: 'just a comment, no tag' }] },
  // created during the CODER's own window — belongs to no reviewer round
  { id: 'd5', notes: [{ created_at: '2026-01-01T00:05:00.000Z', body: '**[Critical]** should not be counted' }] },
];

assertEq(
  'review: two rounds, threads and by_severity bucketed by dispatch window',
  [
    { round: 1, threads: 2, by_severity: { blocker: 0, critical: 0, major: 1, minor: 1 } },
    { round: 2, threads: 2, by_severity: { blocker: 1, critical: 0, major: 0, minor: 0 } },
  ],
  rm.mineReviewQaRounds(DISCUSSIONS, DISPATCHES, 'reviewer'),
);

assertEq('qa: role never dispatched on this Task -> null', null, rm.mineReviewQaRounds(DISCUSSIONS, DISPATCHES, 'qa'));

assertEq(
  'qa: round shape omits "threads" (qa.rounds[] schema carries no such key, unlike review.rounds[])',
  [{ round: 1, by_severity: { blocker: 0, critical: 0, major: 0, minor: 1 } }],
  rm.mineReviewQaRounds(
    [{ id: 'q1', notes: [{ created_at: '2026-01-01T00:12:00.000Z', body: '**[bug][Minor]** flaky assertion' }] }],
    [{ role: 'qa', kind: 'initial', started: '2026-01-01T00:10:00.000Z', ended: '2026-01-01T00:20:00.000Z' }],
    'qa',
  ),
);

// ===== minePipelines =====

assertEq(
  'pipelines: source->kind mapping, seconds omitted when duration is not a number, sorted by id',
  [
    { id: 1, kind: 'branch', status: 'success', seconds: 59 },
    { id: 2, kind: 'mr', status: 'running' },
    { id: 3, kind: 'mr', status: 'success', seconds: 63 },
  ],
  rm.minePipelines(
    [
      { id: 3, source: 'merge_request_event' },
      { id: 1, source: 'push' },
      { id: 2, source: 'merge_request_event' },
    ],
    new Map([
      [1, { status: 'success', duration: 59 }],
      [2, { status: 'running', duration: null }],
      [3, { status: 'success', duration: 63 }],
    ]),
  ),
);

assertEq('pipelines: no entries -> empty array', [], rm.minePipelines([], new Map()));

// ===== countDiffLines =====

assertEq('countDiffLines: empty/absent diff text -> zeros', { added: 0, removed: 0 }, rm.countDiffLines(undefined));
assertEq(
  'countDiffLines: +/- hunk lines counted, file-header +++/--- lines excluded',
  { added: 2, removed: 1 },
  rm.countDiffLines('--- a/f.txt\n+++ b/f.txt\n@@ -1,2 +1,3 @@\n-old line\n+new line one\n+new line two\n context\n'),
);

// ===== mineCode =====

assertEq(
  'code: equal refs -> shaped zero object, never omitted or null',
  { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], loc_unmeasured_reason: null },
  rm.mineCode({ commits: [], diffs: [] }),
);

assertEq(
  'code: commits/files_changed/loc/modules mined from a real compare response, no omitted diff',
  {
    commits: 2,
    files_changed: 2,
    loc_added: 3,
    loc_removed: 2,
    modules: ['tooling'],
    loc_unmeasured_reason: null,
  },
  rm.mineCode({
    commits: [{ id: 'a' }, { id: 'b' }],
    diffs: [
      {
        old_path: 'tooling/x.cjs',
        new_path: 'tooling/x.cjs',
        diff: '--- a/tooling/x.cjs\n+++ b/tooling/x.cjs\n@@ -1,1 +1,2 @@\n-old\n+new one\n+new two\n',
      },
      {
        old_path: 'README.md',
        new_path: 'README.md',
        diff: '--- a/README.md\n+++ b/README.md\n@@ -1,1 +1,1 @@\n-old readme\n+new readme\n',
      },
    ],
  }),
);

// ===== diffBodyOmitted / mineCode — Task #524, the actual defect this Task
// fixes: a diff entry GitLab collapsed/too_large'd server-side must never
// contribute a silent {added:0, removed:0} indistinguishable from a
// genuinely empty change. The "bad" fixture below reproduces the LIVE
// response measured directly against #523's own merge range
// (e59707f939de2d80880a444c1f7f511bb811667e ..
// 950817371f9a1b0c7f4a8164d19da4eb3461babd, agent-core project 3): three
// diffs, the third entry's own body collapsed (`collapsed: true, diff: ""`)
// even though the file genuinely changed (704 added lines the real
// `git diff --numstat` confirms) — a fixture a "good-only" test could never
// flag, since a merely-empty-string diff is legitimate on its own.

assertEq('diffBodyOmitted: neither flag set -> false', false, rm.diffBodyOmitted({ collapsed: false, too_large: false, diff: '' }));
assertEq('diffBodyOmitted: collapsed true -> true', true, rm.diffBodyOmitted({ collapsed: true, too_large: false, diff: '' }));
assertEq('diffBodyOmitted: too_large true -> true', true, rm.diffBodyOmitted({ collapsed: false, too_large: true, diff: '' }));
assertEq('diffBodyOmitted: absent entry -> false', false, rm.diffBodyOmitted(undefined));

const LIVE_523_RANGE_COMPARE_FIXTURE = {
  // Trimmed to what mineCode actually reads — the two real diff bodies are
  // shortened from their measured 9543/2863-char originals to short
  // equivalents carrying the SAME +/- line counts the live response
  // produced, so this fixture stays readable while still proving the exact
  // numbers (.claude/project_params.md: 89 added/1 removed; .gitlab-ci.yml:
  // 33 added/0 removed) GitLab itself reported for those two files.
  commits: [{ id: 'commit-a' }, { id: 'commit-b' }],
  diffs: [
    {
      old_path: '.claude/project_params.md',
      new_path: '.claude/project_params.md',
      collapsed: false,
      too_large: false,
      diff:
        '--- a/.claude/project_params.md\n+++ b/.claude/project_params.md\n@@ -1,1 +1,1 @@\n' +
        Array.from({ length: 89 }, (_, i) => `+added line ${i}\n`).join('') +
        '-removed line\n',
    },
    {
      old_path: '.gitlab-ci.yml',
      new_path: '.gitlab-ci.yml',
      collapsed: false,
      too_large: false,
      diff:
        '--- a/.gitlab-ci.yml\n+++ b/.gitlab-ci.yml\n@@ -1,1 +1,1 @@\n' +
        Array.from({ length: 33 }, (_, i) => `+added line ${i}\n`).join(''),
    },
    {
      // The measured omission: entry present (new_file, real path), body
      // empty, collapsed:true — GitLab's real signal, not an assumption.
      old_path: 'scripts/check-merge-gate-legs.cjs',
      new_path: 'scripts/check-merge-gate-legs.cjs',
      new_file: true,
      collapsed: true,
      too_large: false,
      diff: '',
    },
  ],
};

const liveRangeResult = rm.mineCode(LIVE_523_RANGE_COMPARE_FIXTURE);
assertEq('code: #523 range fixture — files_changed/modules unaffected by the omission', 3, liveRangeResult.files_changed);
assertEq(
  'code: #523 range fixture — modules still includes the omitted file\'s own directory',
  ['.claude', 'scripts'],
  liveRangeResult.modules,
);
assertEq('code: #523 range fixture — loc_added/loc_removed count ONLY the two measurable files, never a silent zero for the third', 122, liveRangeResult.loc_added);
assertEq('code: #523 range fixture — loc_removed likewise excludes the omitted file', 1, liveRangeResult.loc_removed);
assertEq(
  'code: #523 range fixture — loc_unmeasured_reason names the omitted path, never silently null',
  true,
  typeof liveRangeResult.loc_unmeasured_reason === 'string' &&
    liveRangeResult.loc_unmeasured_reason.includes('scripts/check-merge-gate-legs.cjs'),
);

// A genuinely-empty diff (no collapsed/too_large flag at all — a rename
// with no content change, or a binary file, the two cases countDiffLines's
// own doc comment already names) must still contribute an honest zero and
// leave loc_unmeasured_reason null — this fix must never turn every empty
// diff into a false "unmeasured" report.
assertEq(
  'code: a genuinely empty (non-collapsed) diff stays a real, silent-free zero — no false positive',
  { commits: 0, files_changed: 1, loc_added: 0, loc_removed: 0, modules: [], loc_unmeasured_reason: null },
  rm.mineCode({
    commits: [],
    diffs: [{ old_path: 'a.png', new_path: 'b.png', renamed_file: true, collapsed: false, too_large: false, diff: '' }],
  }),
);

// ===== mineReportFields orchestrator: `code` mining cases — a fake
// client/restPaginated, no real HTTP. Task #487's original three "Done
// when" cases (deleted source branch still mines a real diff; two refs that
// genuinely compare equal mine as real zeros; an unreadable diff is
// refused, never mined as zero) still hold, updated for Task #526's own
// change to WHICH endpoint the MR-backed path reads:
//   1. an MR exists — mining now reads the MR's own `/diffs`+`/commits`
//      (never `/repository/compare`, even against the MR's immutable
//      diff_refs #487 introduced), so a DELETED source branch (the exact
//      scenario that produced Task #487 — the merge gate deletes the
//      branch on an ordinary merge) still mines the real commits/files/loc,
//      never a masqueraded zero, AND `/repository/compare` is never called
//      at all for this path (request-log assertion, Task #526's own
//      required proof: a fixture that fails without the change, since the
//      pre-#526 code always called `/repository/compare` for the MR path);
//   2. an MR whose diffs/commits both come back empty (an honest "no diff
//      shipped") still mines as real, accepted zeros;
//   3. an unreadable diff (a 404 against the MR's own `/diffs`/`/commits`)
//      is REFUSED and named — a thrown Error — never silently mined as
//      zero; there is no more "MR with no diff_refs" case to cover, since
//      the MR-backed path no longer reads `diff_refs` at all;
//   4. the mr-less fallback path is UNCHANGED (Task #526's scope keeps it
//      on `/repository/compare`) — cases 3c/4 below cover it exactly as
//      #487 left them, both re-asserting it is the ONE remaining caller of
//      that endpoint.
const nodePath = require('path');
const { GitlabRequestError } = require(nodePath.join(nodePath.dirname(modulePath), '..', '..', 'gitlab.cjs'));

function fakeRestPaginated(pagesByPath) {
  return async (client, reqPath) => pagesByPath[reqPath] || [];
}

// Same shape as fakeRestPaginated above, plus a shared `calls` log (every
// path this fake restPaginated was asked for, in call order) — the vehicle
// for Task #526's own required "the MR path never calls
// /repository/compare" proof. `pagesByPath[reqPath]` may be a plain
// array/value (returned as-is) or a zero-arg function (invoked, so it can
// throw a fake 404 the way a real client.rest/restPaginated call would).
function loggedRestPaginated(pagesByPath) {
  const calls = [];
  const restPaginated = async (client, reqPath, query) => {
    calls.push(reqPath);
    const entry = Object.prototype.hasOwnProperty.call(pagesByPath, reqPath) ? pagesByPath[reqPath] : [];
    return typeof entry === 'function' ? entry() : entry;
  };
  return { restPaginated, calls };
}

async function runOrchestratorCases() {
  // ----- Case 1: MR exists, source branch already deleted by the merge
  // gate — mining goes through the MR's own /diffs+/commits (Task #526),
  // never a branch-name or diff_refs-based /repository/compare call, so it
  // never even asks GitLab to compare the deleted branch and never sees a
  // 404 at all.
  // Task #1168: mining reads the MR resource (changes_count) and, through the shared reader, /diffs by client.rest; only
  // /commits still goes through the injected restPaginated.
  const case1Diffs = [
    {
      old_path: 'tooling/x.cjs',
      new_path: 'tooling/x.cjs',
      diff: '--- a/tooling/x.cjs\n+++ b/tooling/x.cjs\n@@ -1,1 +1,2 @@\n-old\n+new one\n+new two\n',
    },
  ];
  const deletedBranchIssueClient = {
    async rest({ method, path: reqPath }) {
      if (method === 'GET' && reqPath === '/projects/1/issues/1') {
        return { json: { state: 'opened', closed_at: null } };
      }
      if (method === 'GET' && reqPath === '/projects/1/merge_requests/10') {
        return { json: { sha: 'h', changes_count: '1', diff_refs: { base_sha: 'b', head_sha: 'h' } } };
      }
      if (method === 'GET' && reqPath === '/projects/1/merge_requests/10/diffs') {
        return { json: case1Diffs, headers: { 'x-next-page': '' } };
      }
      throw new Error('deletedBranchIssueClient: no handler for ' + method + ' ' + reqPath);
    },
  };
  const case1 = loggedRestPaginated({
    '/projects/1/merge_requests/10/commits': [{ id: 'c1' }, { id: 'c2' }],
  });
  const resultDeletedBranch = await rm.mineReportFields(deletedBranchIssueClient, case1.restPaginated, 1, {
    taskIid: 1,
    branch: 'task/1-deleted-branch',
    mr: 10,
    dispatches: [],
  });
  assertEq(
    'mineReportFields: an MR\'s own /diffs+/commits mine the real diff even though the Task\'s source branch is gone',
    { commits: 2, files_changed: 1, loc_added: 2, loc_removed: 1, modules: ['tooling'], loc_unmeasured_reason: null },
    resultDeletedBranch.code,
  );
  assertTrueLocal(
    'mineReportFields: the MR-backed code path never calls /repository/compare (Task #526)',
    !case1.calls.some((p) => p.endsWith('/repository/compare')),
    JSON.stringify(case1.calls),
  );

  // ----- Case 2: a Task that genuinely shipped no diff — the MR's own
  // /diffs+/commits both come back empty, mined as honest zeros.
  const noDiffIssueClient = {
    async rest({ method, path: reqPath }) {
      if (method === 'GET' && reqPath === '/projects/1/issues/1') {
        return { json: { state: 'opened', closed_at: null } };
      }
      if (method === 'GET' && reqPath === '/projects/1/merge_requests/11') {
        return { json: { sha: 'h', changes_count: '0', diff_refs: { base_sha: 'b', head_sha: 'h' } } };
      }
      if (method === 'GET' && reqPath === '/projects/1/merge_requests/11/diffs') {
        return { json: [], headers: { 'x-next-page': '' } };
      }
      throw new Error('noDiffIssueClient: no handler for ' + method + ' ' + reqPath);
    },
  };
  const case2 = loggedRestPaginated({
    '/projects/1/merge_requests/11/commits': [],
  });
  const resultNoDiff = await rm.mineReportFields(noDiffIssueClient, case2.restPaginated, 1, {
    taskIid: 1,
    branch: 'task/1-no-diff',
    mr: 11,
    dispatches: [],
  });
  assertEq(
    'mineReportFields: an MR whose /diffs+/commits both come back empty still mines as real, accepted zeros',
    { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], loc_unmeasured_reason: null },
    resultNoDiff.code,
  );
  assertTrueLocal(
    'mineReportFields: the no-diff MR case also never calls /repository/compare (Task #526)',
    !case2.calls.some((p) => p.endsWith('/repository/compare')),
    JSON.stringify(case2.calls),
  );

  // ----- Case 3: the diff is genuinely unreadable — a 404 from the MR's
  // own /diffs endpoint — refused and named, never mined as zero. There is
  // no more "MR with no diff_refs" case (Task #526 removed that
  // precondition along with the diff_refs read itself).
  const unreadableIssueClient = {
    async rest({ method, path: reqPath }) {
      if (method === 'GET' && reqPath === '/projects/1/issues/1') {
        return { json: { state: 'opened', closed_at: null } };
      }
      if (method === 'GET' && reqPath === '/projects/1/merge_requests/12') {
        throw new GitlabRequestError('GitLab REST GET /projects/1/merge_requests/12 failed: HTTP 404', { statusCode: 404 });
      }
      throw new Error('unreadableIssueClient: no handler for ' + method + ' ' + reqPath);
    },
  };
  const case3 = loggedRestPaginated({});
  let unreadableMessage = null;
  try {
    await rm.mineReportFields(unreadableIssueClient, case3.restPaginated, 1, {
      taskIid: 1,
      branch: 'task/1-unreadable',
      mr: 12,
      dispatches: [],
    });
  } catch (e) {
    unreadableMessage = e.message;
  }
  assertTrueLocal(
    'mineReportFields: an unreadable diff (404 against the MR\'s own /diffs) is refused and named, never mined as zero',
    typeof unreadableMessage === 'string' && unreadableMessage.startsWith('code-diff-unreadable:'),
    JSON.stringify(unreadableMessage),
  );

  // ----- Case 3c: the no-MR fallback (mr: null) also refuses rather than
  // mines zero on a 404 comparing the project's default branch against the
  // Task's own branch name.
  const fallback404Client = {
    async rest({ method, path: reqPath }) {
      if (method === 'GET' && reqPath === '/projects/1/issues/1') {
        return { json: { state: 'opened', closed_at: null } };
      }
      if (method === 'GET' && reqPath === '/projects/1') {
        return { json: { default_branch: 'master' } };
      }
      if (method === 'GET' && reqPath === '/projects/1/repository/compare') {
        throw new GitlabRequestError('GitLab REST GET /projects/1/repository/compare failed: HTTP 404', { statusCode: 404 });
      }
      throw new Error('fallback404Client: no handler for ' + method + ' ' + reqPath);
    },
  };
  let fallback404Message = null;
  try {
    await rm.mineReportFields(fallback404Client, fakeRestPaginated({}), 1, {
      taskIid: 1,
      branch: 'task/1-deleted-branch-no-mr',
      mr: null,
      dispatches: [],
    });
  } catch (e) {
    fallback404Message = e.message;
  }
  assertTrueLocal(
    'mineReportFields: the no-MR fallback also refuses a 404 rather than mining zero',
    typeof fallback404Message === 'string' && fallback404Message.startsWith('code-diff-unreadable:'),
    JSON.stringify(fallback404Message),
  );

  const otherErrorClient = {
    async rest({ method, path: reqPath }) {
      if (method === 'GET' && reqPath === '/projects/1/issues/1') {
        return { json: { state: 'opened', closed_at: null } };
      }
      if (method === 'GET' && reqPath === '/projects/1') {
        return { json: { default_branch: 'master' } };
      }
      if (method === 'GET' && reqPath === '/projects/1/repository/compare') {
        throw new GitlabRequestError('GitLab REST GET /projects/1/repository/compare failed: HTTP 500', { statusCode: 500 });
      }
      throw new Error('otherErrorClient: no handler for ' + method + ' ' + reqPath);
    },
  };
  let threw = false;
  try {
    await rm.mineReportFields(otherErrorClient, fakeRestPaginated({}), 1, {
      taskIid: 1,
      branch: 'task/1-x',
      mr: null,
      dispatches: [],
    });
  } catch (e) {
    threw = e instanceof GitlabRequestError && e.statusCode === 500;
  }
  assertEq('mineReportFields: a NON-404 error (genuine infra failure) still propagates, never silently mined as zero', true, threw);

  // ===== mineReportFields: timing.closed resolution (Task #478) ===========
  // A single label-events fixture (one add, never removed — the item's
  // currently-active status) reused for both branches below; only the
  // issue's own state/closed_at differ.
  const OPEN_SEGMENT_EVENTS = { '/projects/1/issues/2/resource_label_events': [
    { action: 'add', label: { name: 'status::impl' }, created_at: '2026-01-01T00:00:00.000Z' },
  ] };

  const closedItemClient = {
    async rest({ method, path: reqPath }) {
      if (method === 'GET' && reqPath === '/projects/1/issues/2') {
        return { json: { state: 'closed', closed_at: '2026-01-01T00:10:00.000Z' } };
      }
      if (method === 'GET' && reqPath === '/projects/1') {
        return { json: { default_branch: 'master' } };
      }
      if (method === 'GET' && reqPath === '/projects/1/repository/compare') {
        return { json: { commits: [], diffs: [] } };
      }
      // Task #1168: the mr-less path reads the changed paths from the trees (an empty range here).
      if (method === 'GET' && reqPath.startsWith('/projects/1/repository/merge_base')) return { json: { id: 'b' } };
      if (method === 'GET' && reqPath.startsWith('/projects/1/repository/commits/')) return { json: { id: 'h' } };
      if (method === 'GET' && reqPath === '/projects/1/repository/tree') return { json: [], headers: {} };
      throw new Error('closedItemClient: no handler for ' + method + ' ' + reqPath);
    },
  };
  const resultClosed = await rm.mineReportFields(closedItemClient, fakeRestPaginated(OPEN_SEGMENT_EVENTS), 1, {
    taskIid: 2,
    branch: 'task/2-x',
    mr: null,
    dispatches: [],
  });
  assertEq(
    'mineReportFields: timing.closed reads the item\'s own REAL closed_at when GitLab already reports it closed',
    '2026-01-01T00:10:00.000Z',
    resultClosed.timing.closed,
  );
  assertEq(
    'mineReportFields: the same real closed_at also closes the still-open final segment for stage_seconds',
    600,
    resultClosed.timing.stage_seconds.impl,
  );

  const openItemClient = {
    async rest({ method, path: reqPath }) {
      if (method === 'GET' && reqPath === '/projects/1/issues/2') {
        return { json: { state: 'opened', closed_at: null } };
      }
      if (method === 'GET' && reqPath === '/projects/1') {
        return { json: { default_branch: 'master' } };
      }
      if (method === 'GET' && reqPath === '/projects/1/repository/compare') {
        return { json: { commits: [], diffs: [] } };
      }
      if (method === 'GET' && reqPath.startsWith('/projects/1/repository/merge_base')) return { json: { id: 'b' } };
      if (method === 'GET' && reqPath.startsWith('/projects/1/repository/commits/')) return { json: { id: 'h' } };
      if (method === 'GET' && reqPath === '/projects/1/repository/tree') return { json: [], headers: {} };
      throw new Error('openItemClient: no handler for ' + method + ' ' + reqPath);
    },
  };
  const before = Date.now();
  const resultOpen = await rm.mineReportFields(openItemClient, fakeRestPaginated(OPEN_SEGMENT_EVENTS), 1, {
    taskIid: 2,
    branch: 'task/2-x',
    mr: null,
    dispatches: [],
  });
  const after = Date.now();
  const closedMs = Date.parse(resultOpen.timing.closed);
  assertTrueLocal(
    'mineReportFields: timing.closed stamps this call\'s own clock when the item is not yet closed',
    Number.isFinite(closedMs) && closedMs >= before && closedMs <= after,
    JSON.stringify({ before, after, closed: resultOpen.timing.closed }),
  );
}

function assertTrueLocal(label, condition, detail) {
  if (condition) return;
  FAIL_COUNT += 1;
  FAILURES.push(`FAIL [${label}]:\n  ${detail}`);
}

runOrchestratorCases()
  .then(() => {
    if (FAIL_COUNT > 0) {
      process.stderr.write(FAILURES.join('\n\n') + '\n');
      process.stderr.write(`\n${FAIL_COUNT} case(s) failed.\n`);
      process.exit(1);
    }
    caseGuard.reached();
    process.stdout.write('OK: all report-mining.cjs table-driven cases passed\n');
  })
  .catch((e) => {
    process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
    process.exit(1);
  });
RUNEOF

node "$WORK_DIR/run.cjs" "$MODULE"
