#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/detect-timing-closed-drop.cjs's own pure,
# network-free detector (Task #531). Deliberately at the repository ROOT,
# outside every vendored layer (core/, tooling/, stack/*) — consumers vendor
# the tool, never this repository's test of it; nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Runs
# against the WORKING TREE copy of tooling/detect-timing-closed-drop.cjs,
# never a vendored one. Picked up by the shared mcp-gitlab-test CI job with
# no further wiring — this Task adds no CI job and edits neither
# .gitlab-ci.yml nor this repository's own CI parameters (the
# tests/mcp-gitlab-*.test.sh glob already covers it).
#
# Exercises ONLY findTimingClosedRegressions(report) — the ONE pure function
# this module exports with logic of its own to prove. The async sweep
# (sweepProject/listTasks/resolveClient) is a thin orchestrator with nothing
# beyond "calls the right endpoints and feeds the result to this function",
# the identical split tests/mcp-gitlab-report-mining.test.sh's own header
# already draws for mineReportFields vs. its sibling pure functions — left
# untested here, per this project's own coder/project_patterns.md "Test
# stack for new code".
#
# Self-contained: no token, no network, no live GitLab call — every case
# below is a hand-built report-shaped fixture object, fed straight to the
# module's own exported function inside one Node process (see run.cjs
# below), which does its own table-driven assert_eq and prints a single OK
# line on a clean run, or FAIL blocks (case name, expected vs. actual) and a
# non-zero exit otherwise — same shape and spirit as
# tests/mcp-gitlab-report-mining.test.sh.
#
# Usage: sh tests/mcp-gitlab-detect-timing-closed-drop.test.sh
# Exit: 0 and one OK line on a clean run; non-zero with FAIL detail lines
# otherwise.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MODULE="$REPO_ROOT/tooling/detect-timing-closed-drop.cjs"

[ -f "$MODULE" ] || { echo "ERROR: detect-timing-closed-drop.cjs not found at $MODULE" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-detect-timing-closed-drop-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/run.cjs" <<'RUNEOF'
'use strict';

const modulePath = process.argv[2];
const m = require(modulePath);

let FAIL_COUNT = 0;
const FAILURES = [];

function assertEq(label, expected, actual) {
  const e = JSON.stringify(expected);
  const a = JSON.stringify(actual);
  if (e === a) return;
  FAIL_COUNT += 1;
  FAILURES.push(`FAIL [${label}]:\n  expected ${e}\n  got      ${a}`);
}

// ===== the honest baseline: nothing ever corrected timing =====

assertEq(
  'no corrections at all, timing null -> no regression (nothing to lose, remine-report-fields.cjs\'s own gate)',
  [],
  m.findTimingClosedRegressions({ timing: null, corrections: [] }),
);

assertEq(
  'no corrections at all, timing already carries closed -> no regression',
  [],
  m.findTimingClosedRegressions({
    timing: { created: '2026-01-01T00:00:00.000Z', closed: '2026-01-02T00:00:00.000Z', stage_seconds: {}, awaiting_answer: { parks: 0, seconds: 0 } },
    corrections: [],
  }),
);

assertEq(
  'corrections exist but none touch timing -> no regression',
  [],
  m.findTimingClosedRegressions({
    timing: { created: '2026-01-01T00:00:00.000Z' },
    corrections: [{ at: '2026-01-03T00:00:00.000Z', reason: 'code fix', fields: { code: { from: { commits: 1 }, to: { commits: 2 } } } }],
  }),
);

// ===== a correction touched timing, but never dropped closed =====

assertEq(
  'from lacked closed to begin with (pre-#478 report), to fills it in for the first time -> no regression',
  [],
  m.findTimingClosedRegressions({
    timing: { created: '2026-01-01T00:00:00.000Z', closed: '2026-01-02T00:00:00.000Z' },
    corrections: [
      {
        at: '2026-01-03T00:00:00.000Z',
        reason: 'Task #493 re-mine',
        fields: {
          timing: {
            from: { created: '2026-01-01T00:00:00.000Z' },
            to: { created: '2026-01-01T00:00:00.000Z', closed: '2026-01-02T00:00:00.000Z' },
          },
        },
      },
    ],
  }),
);

assertEq(
  'from had closed, to has a genuinely DIFFERENT closed value -> no regression (a revised value is never a drop)',
  [],
  m.findTimingClosedRegressions({
    timing: { created: '2026-01-01T00:00:00.000Z', closed: '2026-01-02T12:00:00.000Z' },
    corrections: [
      {
        at: '2026-01-03T00:00:00.000Z',
        reason: 'closed_at was wrong the first time, re-mined',
        fields: {
          timing: {
            from: { created: '2026-01-01T00:00:00.000Z', closed: '2026-01-02T00:00:00.000Z' },
            to: { created: '2026-01-01T00:00:00.000Z', closed: '2026-01-02T12:00:00.000Z' },
          },
        },
      },
    ],
  }),
);

// ===== the actual regression shape Task #531 was raised to size =====

assertEq(
  'from had closed, to omits it, and current timing still omits it -> ONE flagged regression',
  [
    {
      at: '2026-01-03T00:00:00.000Z',
      reason: 'hand-authored correction that dropped closed',
      fromClosed: '2026-01-02T00:00:00.000Z',
      droppedByThisCorrection: true,
    },
  ],
  m.findTimingClosedRegressions({
    timing: { created: '2026-01-01T00:00:00.000Z' },
    corrections: [
      {
        at: '2026-01-03T00:00:00.000Z',
        reason: 'hand-authored correction that dropped closed',
        fields: {
          timing: {
            from: { created: '2026-01-01T00:00:00.000Z', closed: '2026-01-02T00:00:00.000Z' },
            to: { created: '2026-01-01T00:00:00.000Z' },
          },
        },
      },
    ],
  }),
);

assertEq(
  'the drop happened but a LATER correction restored closed -> current state is healthy, no regression',
  [],
  m.findTimingClosedRegressions({
    timing: { created: '2026-01-01T00:00:00.000Z', closed: '2026-01-04T00:00:00.000Z' },
    corrections: [
      {
        at: '2026-01-03T00:00:00.000Z',
        reason: 'dropped it once',
        fields: {
          timing: {
            from: { created: '2026-01-01T00:00:00.000Z', closed: '2026-01-02T00:00:00.000Z' },
            to: { created: '2026-01-01T00:00:00.000Z' },
          },
        },
      },
      {
        at: '2026-01-04T00:00:00.000Z',
        reason: 'restored it',
        fields: {
          timing: {
            from: { created: '2026-01-01T00:00:00.000Z' },
            to: { created: '2026-01-01T00:00:00.000Z', closed: '2026-01-04T00:00:00.000Z' },
          },
        },
      },
    ],
  }),
);

assertEq(
  'two corrections over history, each carrying a KNOWN prior closed in "from", current still missing -> both flagged',
  [
    { at: '2026-01-03T00:00:00.000Z', reason: 'first drop', fromClosed: '2026-01-02T00:00:00.000Z', droppedByThisCorrection: false },
    { at: '2026-01-05T00:00:00.000Z', reason: 'second drop', fromClosed: '2026-01-04T00:00:00.000Z', droppedByThisCorrection: true },
  ],
  m.findTimingClosedRegressions({
    timing: { created: '2026-01-01T00:00:00.000Z' },
    corrections: [
      {
        at: '2026-01-03T00:00:00.000Z',
        reason: 'first drop',
        fields: {
          timing: {
            from: { created: '2026-01-01T00:00:00.000Z', closed: '2026-01-02T00:00:00.000Z' },
            to: { created: '2026-01-01T00:00:00.000Z', closed: '2026-01-04T00:00:00.000Z' },
          },
        },
      },
      {
        at: '2026-01-05T00:00:00.000Z',
        reason: 'second drop',
        fields: {
          timing: {
            from: { created: '2026-01-01T00:00:00.000Z', closed: '2026-01-04T00:00:00.000Z' },
            to: { created: '2026-01-01T00:00:00.000Z' },
          },
        },
      },
    ],
  }),
);

// ===== hasOwnKey — the shared own-property guard both branches rely on =====

assertEq('hasOwnKey: a real value present -> true', true, m.hasOwnKey({ closed: 'x' }, 'closed'));
assertEq('hasOwnKey: key absent -> false', false, m.hasOwnKey({ created: 'x' }, 'closed'));
assertEq('hasOwnKey: null value -> false, never throws', false, m.hasOwnKey(null, 'closed'));
assertEq('hasOwnKey: an array is never treated as the object this schema means -> false', false, m.hasOwnKey(['closed'], 'closed'));

if (FAIL_COUNT > 0) {
  process.stderr.write(FAILURES.join('\n\n') + '\n');
  process.stderr.write(`\n${FAIL_COUNT} case(s) failed.\n`);
  process.exit(1);
}
process.stdout.write('OK: all detect-timing-closed-drop.cjs table-driven cases passed (findTimingClosedRegressions baseline/no-drop/regression/restored/multi + hasOwnKey)\n');
RUNEOF

node "$WORK_DIR/run.cjs" "$MODULE"
