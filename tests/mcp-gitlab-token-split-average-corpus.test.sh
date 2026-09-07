#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tools/lib/token-split-average-corpus.cjs's own
# PURE functions (agent-core Task #552, Issue #537's closing pass) — no
# network, no GitLab call, no token. This module is the ONE shared
# definition of "the measured token-split corpus" both
# tooling/apply-token-split-averages.cjs and its new sibling
# tooling/apply-legacy-scalar-token-split.cjs build on, extracted out of the
# former's own original (Task #508) implementation so the two scripts can
# never compute two different answers for the same (project, role, kind)
# average.
#
# Exercises: groupKey/parseGroupKey round-trip; seqSetForMarker/
# syntheticSeqSet for BOTH markers (plain average, legacy-scalar ratio
# split) and their union; addReportToCorpus's exclusion of a seq either
# marker already covers (the Task #508 rework-r1 contamination fix,
# generalized to both markers); buildCorpusFromReports grouping by
# (role, kind) rather than role alone; computeGroupAverages's rounded-mean +
# recomputed-tokens + clamped-cache_write_1h arithmetic AND its
# MIN_SAMPLE_SIZE floor (Task #552's own small-sample rule); and
# splitKnownTotalByRatios's exact-reconstruction proportional split (the
# legacy-scalar script's own core arithmetic).
#
# Same shape and spirit as tests/mcp-gitlab-apply-token-split-averages.test.sh:
# deliberately at the repository ROOT, outside every vendored layer; runs
# against the WORKING TREE copy of the module, never a vendored one.
#
# Usage: sh tests/mcp-gitlab-token-split-average-corpus.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MODULE="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/token-split-average-corpus.cjs"

[ -f "$MODULE" ] || { echo "ERROR: module not found at $MODULE" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/token-split-average-corpus-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

cat > "$WORK_DIR/run.cjs" <<'EOF'
const mod = require(process.argv[2]);

let failCount = 0;
const failures = [];

function assertEq(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) {
    failCount++;
    failures.push(`FAIL [${label}]: expected ${e}, got ${a}`);
  }
}
function assertTrue(label, actual) {
  if (actual !== true) {
    failCount++;
    failures.push(`FAIL [${label}]: expected true, got ${JSON.stringify(actual)}`);
  }
}
function assertFalse(label, actual) {
  if (actual !== false) {
    failCount++;
    failures.push(`FAIL [${label}]: expected false, got ${JSON.stringify(actual)}`);
  }
}
function assertNull(label, actual) {
  if (actual !== null) {
    failCount++;
    failures.push(`FAIL [${label}]: expected null, got ${JSON.stringify(actual)}`);
  }
}

// --- groupKey / parseGroupKey ---
const key1 = mod.groupKey('coder', 'initial');
assertEq('groupKey/parseGroupKey round-trip', mod.parseGroupKey(key1), { role: 'coder', kind: 'initial' });
assertTrue('groupKey/distinct-for-different-kind', mod.groupKey('coder', 'initial') !== mod.groupKey('coder', 'rework'));
assertTrue('groupKey/distinct-for-different-role', mod.groupKey('coder', 'initial') !== mod.groupKey('reviewer', 'initial'));

// --- seqSetForMarker / syntheticSeqSet ---
const reportBothMarkers = {
  corrections: [
    { at: 'a', reason: 'unrelated mined-field correction', fields: { route: { from: null, to: 'x' } } },
    {
      at: 'b',
      reason: `seq 3 (role="coder", kind="initial"): ${mod.AVERAGE_MARKER} -- mean of 6 measured entries...`,
      fields: { 'dispatches[3].input': { from: null, to: 100 } },
    },
    {
      at: 'c',
      reason: `seq 5 (role="reviewer", kind="rework"): ${mod.LEGACY_SCALAR_RATIO_MARKER} -- known total 500 split by ratio...`,
      fields: { 'dispatches[5].input': { from: null, to: 50 } },
    },
  ],
};
assertEq('seqSetForMarker/average-only', Array.from(mod.seqSetForMarker(reportBothMarkers, mod.AVERAGE_MARKER)), [3]);
assertEq('seqSetForMarker/ratio-only', Array.from(mod.seqSetForMarker(reportBothMarkers, mod.LEGACY_SCALAR_RATIO_MARKER)), [5]);
assertEq('syntheticSeqSet/union-of-both-markers', Array.from(mod.syntheticSeqSet(reportBothMarkers)).sort(), [3, 5]);
assertEq('syntheticSeqSet/no-corrections', mod.syntheticSeqSet({}).size, 0);
assertEq(
  'syntheticSeqSet/unrelated-reason-ignored',
  mod.syntheticSeqSet({ corrections: [{ reason: 'ordinary mined correction', fields: { 'dispatches[9].input': { from: 1, to: 2 } } }] }).size,
  0,
);

// --- addReportToCorpus / buildCorpusFromReports: grouped by (role, kind), never role alone ---
const measuredCoderInitial = { input: 100, output: 200, cache_read: 1000, cache_write: 300, cache_write_1h: 100, tokens: 1600 };
const measuredCoderRework = { input: 10, output: 20, cache_read: 30, cache_write: 5, cache_write_1h: 0, tokens: 65 };
const reportA = {
  dispatches: [
    Object.assign({ seq: 1, role: 'coder', kind: 'initial' }, measuredCoderInitial),
    Object.assign({ seq: 2, role: 'coder', kind: 'rework' }, measuredCoderRework),
  ],
};
const corpus = mod.buildCorpusFromReports([reportA]);
assertTrue('buildCorpusFromReports/has-coder-initial-group', corpus.has(mod.groupKey('coder', 'initial')));
assertTrue('buildCorpusFromReports/has-coder-rework-group-SEPARATELY', corpus.has(mod.groupKey('coder', 'rework')));
assertEq('buildCorpusFromReports/coder-initial-group-size', corpus.get(mod.groupKey('coder', 'initial')).length, 1);
assertEq('buildCorpusFromReports/coder-rework-group-size', corpus.get(mod.groupKey('coder', 'rework')).length, 1);

// A seq already marked by EITHER computed-fill marker is excluded from the
// corpus outright (Task #508 rework-r1 fix, generalized to both markers).
const syntheticValue = { input: 9999, output: 9999, cache_read: 9999, cache_write: 9999, cache_write_1h: 9999, tokens: 39996 };
const reportWithSyntheticAverage = {
  dispatches: [Object.assign({ seq: 7, role: 'coder', kind: 'initial' }, syntheticValue)],
  corrections: [
    {
      at: 'x',
      reason: `seq 7 (role="coder", kind="initial"): ${mod.AVERAGE_MARKER} -- mean of 5 measured entries...`,
      fields: { 'dispatches[7].input': { from: null, to: 9999 } },
    },
  ],
};
const corpusExcludingAverage = mod.buildCorpusFromReports([reportA, reportWithSyntheticAverage]);
assertEq(
  'buildCorpusFromReports/synthetic-average-excluded',
  corpusExcludingAverage.get(mod.groupKey('coder', 'initial')).length,
  1,
);
const reportWithSyntheticRatio = {
  dispatches: [Object.assign({ seq: 9, role: 'coder', kind: 'initial' }, syntheticValue)],
  corrections: [
    {
      at: 'y',
      reason: `seq 9 (role="coder", kind="initial"): ${mod.LEGACY_SCALAR_RATIO_MARKER} -- known total preserved...`,
      fields: { 'dispatches[9].input': { from: null, to: 9999 } },
    },
  ],
};
const corpusExcludingRatio = mod.buildCorpusFromReports([reportA, reportWithSyntheticRatio]);
assertEq(
  'buildCorpusFromReports/synthetic-ratio-split-excluded',
  corpusExcludingRatio.get(mod.groupKey('coder', 'initial')).length,
  1,
);

// A genuinely INCOMPLETE entry (not a computed fill, just partial/null) is
// never admitted to the corpus either -- isCompleteSplit's own job.
const reportWithUnmeasured = {
  dispatches: [
    Object.assign({ seq: 1, role: 'coder', kind: 'initial' }, { input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null }),
  ],
};
assertEq('buildCorpusFromReports/unmeasured-entry-never-admitted', mod.buildCorpusFromReports([reportWithUnmeasured]).size, 0);

// --- computeGroupAverages: arithmetic + MIN_SAMPLE_SIZE floor ---
assertEq('MIN_SAMPLE_SIZE is 5 (this file documents and defends this exact value)', mod.MIN_SAMPLE_SIZE, 5);

const bigCorpus = new Map();
bigCorpus.set(
  mod.groupKey('coder', 'initial'),
  [
    { input: 100, output: 200, cache_read: 1000, cache_write: 300, cache_write_1h: 100 },
    { input: 200, output: 400, cache_read: 3000, cache_write: 500, cache_write_1h: 500 },
    { input: 150, output: 300, cache_read: 2000, cache_write: 400, cache_write_1h: 300 },
    { input: 150, output: 300, cache_read: 2000, cache_write: 400, cache_write_1h: 300 },
    { input: 150, output: 300, cache_read: 2000, cache_write: 400, cache_write_1h: 300 },
  ],
);
// A too-small (n=2) group -- below MIN_SAMPLE_SIZE -- gets no average, ever.
bigCorpus.set(
  mod.groupKey('runner', 'rework'),
  [
    { input: 10, output: 10, cache_read: 10, cache_write: 10, cache_write_1h: 90 },
    { input: 10, output: 10, cache_read: 10, cache_write: 10, cache_write_1h: 90 },
  ],
);
const { averages, smallSamples } = mod.computeGroupAverages(bigCorpus);
assertTrue('computeGroupAverages/n=5-group-gets-an-average', averages.has(mod.groupKey('coder', 'initial')));
assertFalse('computeGroupAverages/n=2-group-withheld-from-averages', averages.has(mod.groupKey('runner', 'rework')));
assertTrue('computeGroupAverages/n=2-group-named-in-smallSamples', smallSamples.has(mod.groupKey('runner', 'rework')));
assertEq('computeGroupAverages/smallSamples-records-actual-n', smallSamples.get(mod.groupKey('runner', 'rework')).n, 2);
assertEq('computeGroupAverages/smallSamples-records-role', smallSamples.get(mod.groupKey('runner', 'rework')).role, 'runner');
assertEq('computeGroupAverages/smallSamples-records-kind', smallSamples.get(mod.groupKey('runner', 'rework')).kind, 'rework');

const coderInitialAvg = averages.get(mod.groupKey('coder', 'initial'));
assertEq('computeGroupAverages/n', coderInitialAvg.n, 5);
assertEq('computeGroupAverages/input-mean', coderInitialAvg.values.input, 150);
assertEq('computeGroupAverages/output-mean', coderInitialAvg.values.output, 300);
assertEq('computeGroupAverages/cache_read-mean', coderInitialAvg.values.cache_read, 2000);
assertEq('computeGroupAverages/cache_write-mean', coderInitialAvg.values.cache_write, 400);
assertEq('computeGroupAverages/cache_write_1h-mean', coderInitialAvg.values.cache_write_1h, 300);
assertEq('computeGroupAverages/tokens-recomputed', coderInitialAvg.values.tokens, 150 + 300 + 2000 + 400);

// A ZERO-size group (never even added to the corpus map) is absent from
// BOTH averages and smallSamples -- there is nothing to name as "small"
// about a sample that does not exist at all.
assertFalse('computeGroupAverages/zero-size-group-not-in-averages', averages.has(mod.groupKey('tech-writer', 'initial')));
assertFalse('computeGroupAverages/zero-size-group-not-in-smallSamples', smallSamples.has(mod.groupKey('tech-writer', 'initial')));

// clamp case: cache_write_1h mean would exceed cache_write mean
const clampCorpus = new Map();
clampCorpus.set(mod.groupKey('qa', 'initial'), [
  { input: 10, output: 10, cache_read: 10, cache_write: 10, cache_write_1h: 90 },
  { input: 10, output: 10, cache_read: 10, cache_write: 10, cache_write_1h: 90 },
  { input: 10, output: 10, cache_read: 10, cache_write: 10, cache_write_1h: 90 },
  { input: 10, output: 10, cache_read: 10, cache_write: 10, cache_write_1h: 90 },
  { input: 10, output: 10, cache_read: 10, cache_write: 10, cache_write_1h: 90 },
]);
const clampAvg = mod.computeGroupAverages(clampCorpus).averages.get(mod.groupKey('qa', 'initial'));
assertEq('computeGroupAverages/clamp-cache_write_1h', clampAvg.values.cache_write_1h, clampAvg.values.cache_write);

// --- splitKnownTotalByRatios: exact reconstruction, largest-remainder rounding ---
const avgValues = { input: 100, output: 200, cache_read: 300, cache_write: 400, cache_write_1h: 100 };
const split1000 = mod.splitKnownTotalByRatios(1000, avgValues);
assertEq(
  'splitKnownTotalByRatios/exact-reconstruction-1000',
  split1000.input + split1000.output + split1000.cache_read + split1000.cache_write,
  1000,
);
// A total NOT evenly divisible by the ratio proportions (forces the
// largest-remainder rounding path to actually redistribute a leftover unit)
// must still reconstruct EXACTLY.
const split777 = mod.splitKnownTotalByRatios(777, avgValues);
assertEq(
  'splitKnownTotalByRatios/exact-reconstruction-777-odd-total',
  split777.input + split777.output + split777.cache_read + split777.cache_write,
  777,
);
assertTrue('splitKnownTotalByRatios/cache_write_1h-never-exceeds-cache_write', split777.cache_write_1h <= split777.cache_write);
assertTrue('splitKnownTotalByRatios/cache_write_1h-non-negative', split777.cache_write_1h >= 0);

// Degenerate corpus (all four additive fields zero) -- nothing to derive a
// ratio from -- returns null, never a zero-valued guess.
assertNull(
  'splitKnownTotalByRatios/degenerate-zero-corpus-returns-null',
  mod.splitKnownTotalByRatios(500, { input: 0, output: 0, cache_read: 0, cache_write: 0, cache_write_1h: 0 }),
);

// A large batch of small, uneven totals -- proves exact reconstruction
// holds generally, not only for the two hand-picked totals above.
let allExact = true;
for (let t = 1; t <= 50; t++) {
  const s = mod.splitKnownTotalByRatios(t, avgValues);
  if (s.input + s.output + s.cache_read + s.cache_write !== t) {
    allExact = false;
    break;
  }
}
assertTrue('splitKnownTotalByRatios/exact-reconstruction-holds-for-totals-1..50', allExact);

if (failCount > 0) {
  process.stderr.write(failures.join('\n') + '\n');
  process.exit(1);
}
process.stdout.write(
  'OK: all tools/lib/token-split-average-corpus.cjs table-driven cases passed (grouping, marker detection, ' +
    'MIN_SAMPLE_SIZE floor, exact-reconstruction ratio split)\n',
);
EOF

node "$WORK_DIR/run.cjs" "$MODULE"
