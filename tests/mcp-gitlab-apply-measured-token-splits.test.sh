#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/apply-measured-token-splits.cjs (agent-core
# Task #542, Issue #537) — no real GitLab call for the pure-function half;
# one minimal fake-GitLab + real-mine-dispatch-tokens.cjs subprocess E2E for
# the CLI half.
#
# Exercises: pickTokenFields/validateTokenSplitInvariants/sameSplit,
# buildWindowsForReport/buildWindowsFileObject, mergeWindowedContribution/
# finalizeWindowedMap, intervalsOverlap, knownSessionsForTask,
# classifyByWindow (phase 1 — attributed windowed matches), the JOINT
# nearest-start-gap assignment for entries with no parent-session
# notification at all (collectUnattributedPairs/greedyAssign/
# resolveUnattributedEntriesJointly — the exact three-way ambiguity this
# project's own live history produced, reproduced here as a fixture rather
# than only described in the script's own header), resolveAllTargets
# (the two-phase orchestrator), applyMeasuredSplitCorrection (the
# corrections[] shape, the tokensUnavailable-clearing rule, the
# already-correct/no-write case, and — agent-core Task #545 — the
# markUnresolvedReason merge for a MIXED report: one entry newly measured,
# another genuinely left unresolved, folded into ONE corrections[] entry,
# its idempotency, its refusal on a conflicting prior tokensUnavailable
# value, and its no-op once nothing remains unmeasured), isEntryUnmeasured
# (agent-core Task #550: widened to also recognize the legacy scalar-only
# shape, not only an all-null split);
# and — agent-core Task #549, reviewer-found on Task #545's own run — the
# OVERWRITE GUARD: finalizeDecision's own refusedOverwrite gate for an
# already-complete stored split, classifyByWindow threading --allow-overwrite
# per Task, applyMeasuredSplitCorrection's whole-target refusal naming the
# offending seq(s) and their stored values, and the computed conservation
# check (groupToWriteEntriesByAgentId/checkGroupConservation) proven against
# the REAL Task #313/#320 shape this project's own live tracker produced
# (report_get, 2026-09-06) — both its CONSERVING case and a synthetic
# NOT-CONSERVING one, distinguishable in the persisted reason without being a
# second refusal; resolveAllTargets's own allowOverwriteIids threading through
# BOTH phase 1 (windowed) and phase 2 (unattributed-time-match), combined,
# built on the same real #320 numbers (reviewer round 1, Task #549 — this
# glue, not the underlying math, was the actual gap that round named); and
# finally two CLI E2Es that spawn the REAL tooling/mine-dispatch-tokens.cjs
# against a committed transcript fixture, against a fake GitLab HTTP server:
# e2e() (--write, plus --mark-unresolved's and --allow-overwrite's own
# CLI-level argument refusals firing before any GitLab call is ever made) and
# e2eOverwrite() (reviewer round 1, Task #549 — a genuine authorized overwrite
# travelling the real argv -> resolveAllTargets -> applyMeasuredSplitCorrection
# -> persistReport path, its mirror refusal with no GitLab call at all, and a
# third run proving the gate never re-engages once the stored value agrees).
#
# Same shape and spirit as tests/mcp-gitlab-apply-token-split-averages.test.sh:
# deliberately at the repository ROOT, outside every vendored layer; runs
# against the WORKING TREE copy of the script, never a vendored one.
#
# Usage: sh tests/mcp-gitlab-apply-measured-token-splits.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/apply-measured-token-splits.cjs"
FIXTURE_DIR="$SCRIPT_DIR/fixtures/mine-dispatch-tokens"

[ -f "$SCRIPT" ] || { echo "ERROR: script not found at $SCRIPT" >&2; exit 1; }
[ -f "$FIXTURE_DIR/session-fixture.jsonl" ] || { echo "ERROR: fixture session transcript not found at $FIXTURE_DIR/session-fixture.jsonl" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/apply-measured-token-splits-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# A private copy of just the fixture this test needs, in its OWN scratch
# transcripts directory — never the shared tests/fixtures/mine-dispatch-tokens/
# directory itself, which also carries windows-session.jsonl's own unrelated
# agents and would make the CLI E2E's own candidate-pool counts depend on
# fixtures this test does not otherwise touch.
TRANSCRIPTS_DIR="$WORK_DIR/transcripts"
mkdir -p "$TRANSCRIPTS_DIR"
cp "$FIXTURE_DIR/session-fixture.jsonl" "$TRANSCRIPTS_DIR/"
cp -r "$FIXTURE_DIR/session-fixture" "$TRANSCRIPTS_DIR/"

cat > "$WORK_DIR/run.cjs" <<'EOF'
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');
const script = process.argv[2];
const transcriptsDir = process.argv[3];
const REPO_ROOT = path.resolve(path.dirname(script), '..');
const mod = require(script);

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

const FULL_SPLIT = { input: 10, output: 20, cache_read: 30, cache_write: 40, cache_write_1h: 5, tokens: 100 };
const NULL_SPLIT = { input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null };
// The legacy scalar-only shape (agent-core Task #550, Issue #537): a real
// "tokens" grand total with the five-way split never recorded — the exact
// shape 37 already-closed entries on two sibling projects carry, none of
// them recoverable (see tools/lib/token-split-completeness.cjs's own
// isLegacyScalarOnly header).
const LEGACY_SCALAR_SPLIT = { input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: 165 };

// --- pickTokenFields ---
assertEq('pickTokenFields/full-entry', mod.pickTokenFields(Object.assign({ seq: 1, role: 'coder' }, FULL_SPLIT)), FULL_SPLIT);
assertEq('pickTokenFields/absent-fields-become-null', mod.pickTokenFields({ seq: 1 }), NULL_SPLIT);

// --- validateTokenSplitInvariants ---
assertTrue('validateTokenSplitInvariants/valid', mod.validateTokenSplitInvariants(FULL_SPLIT).ok);
assertFalse('validateTokenSplitInvariants/tokens-mismatch', mod.validateTokenSplitInvariants(Object.assign({}, FULL_SPLIT, { tokens: 999 })).ok);
assertFalse('validateTokenSplitInvariants/cache_write_1h-exceeds-cache_write', mod.validateTokenSplitInvariants(Object.assign({}, FULL_SPLIT, { cache_write_1h: 41 })).ok);
assertFalse('validateTokenSplitInvariants/non-number-field', mod.validateTokenSplitInvariants(Object.assign({}, FULL_SPLIT, { input: null })).ok);

// --- sameSplit ---
assertTrue('sameSplit/identical', mod.sameSplit(Object.assign({ seq: 1 }, FULL_SPLIT), FULL_SPLIT));
assertFalse('sameSplit/different', mod.sameSplit(Object.assign({ seq: 1 }, NULL_SPLIT), FULL_SPLIT));

// --- buildWindowsForReport / buildWindowsFileObject ---
// seq3 (agent-core Task #545 rework round 1, the exact defect this project's
// own #450/#451/#454/#456/#457/#458/#463 reproduced): a zero-length
// `autoClosed` sweep artifact must be sent as `excluded: true` -- a real
// completed timespan (seq1) and a completed-but-open-ended entry (seq2, no
// stored "ended") are NOT excluded/are excluded respectively per
// tools/lib/window-usability.cjs's own isUsableWindow() rule, reused here
// rather than re-derived.
const reportA = {
  dispatches: [
    Object.assign({ seq: 1, role: 'coder', kind: 'initial', started: '2026-01-01T00:00:00.000Z', ended: '2026-01-01T00:05:00.000Z' }, NULL_SPLIT),
    Object.assign({ seq: 2, role: 'reviewer', kind: 'initial', started: '2026-01-01T00:10:00.000Z' }, NULL_SPLIT), // no "ended" -- still finalized-shape-legal for this pure function
    Object.assign({ seq: 3, role: 'reviewer', kind: 'rework', started: '2026-01-01T00:20:00.000Z', ended: '2026-01-01T00:20:00.000Z', autoClosed: true }, NULL_SPLIT),
  ],
};
const windowsA = mod.buildWindowsForReport(reportA);
assertEq('buildWindowsForReport/count', windowsA.length, 3);
assertEq('buildWindowsForReport/seq1-shape', windowsA[0], { seq: 1, role: 'coder', kind: 'initial', started: '2026-01-01T00:00:00.000Z', ended: '2026-01-01T00:05:00.000Z', excluded: false });
assertEq('buildWindowsForReport/seq2-ended-null', windowsA[1].ended, null);
assertTrue('buildWindowsForReport/seq2-no-ended-is-excluded', windowsA[1].excluded);
assertTrue('buildWindowsForReport/seq3-zero-length-autoClosed-is-excluded', windowsA[2].excluded);

const reportsByIidForWindows = new Map([[900, { report: reportA }], [901, { report: { dispatches: [] } }]]);
const windowsFileObj = mod.buildWindowsFileObject(reportsByIidForWindows);
assertTrue('buildWindowsFileObject/has-900', Object.prototype.hasOwnProperty.call(windowsFileObj, '900'));
assertFalse('buildWindowsFileObject/empty-dispatches-omitted', Object.prototype.hasOwnProperty.call(windowsFileObj, '901'));

// --- mergeWindowedContribution / finalizeWindowedMap ---
const windowedMap = new Map();
mod.mergeWindowedContribution(windowedMap, { task: 900, seq: 1, agentId: 'a1', input: 10, output: 20, cache_read: 30, cache_write: 40, cache_write_1h: 5 }, 'session-x');
mod.mergeWindowedContribution(windowedMap, { task: 900, seq: 1, agentId: 'a2', input: 1, output: 2, cache_read: 3, cache_write: 4, cache_write_1h: 0 }, 'session-y');
mod.finalizeWindowedMap(windowedMap);
const merged = windowedMap.get('900|1');
assertEq('mergeWindowedContribution/summed-input', merged.values.input, 11);
assertEq('mergeWindowedContribution/summed-cache_write', merged.values.cache_write, 44);
assertEq('finalizeWindowedMap/tokens-recomputed', merged.values.tokens, 11 + 22 + 33 + 44);
assertEq('mergeWindowedContribution/provenance-both-sessions', merged.provenance.length, 2);

// --- intervalsOverlap ---
assertTrue('intervalsOverlap/overlapping', mod.intervalsOverlap('2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z', '2026-01-01T00:05:00Z', '2026-01-01T00:15:00Z'));
assertFalse('intervalsOverlap/disjoint', mod.intervalsOverlap('2026-01-01T00:00:00Z', '2026-01-01T00:05:00Z', '2026-01-01T00:10:00Z', '2026-01-01T00:15:00Z'));
assertFalse('intervalsOverlap/missing-timestamp', mod.intervalsOverlap(null, '2026-01-01T00:05:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z'));
assertFalse('intervalsOverlap/unparseable', mod.intervalsOverlap('not-a-date', '2026-01-01T00:05:00Z', '2026-01-01T00:00:00Z', '2026-01-01T00:10:00Z'));

// --- knownSessionsForTask ---
const wMap = new Map([
  ['900|1', { values: FULL_SPLIT, provenance: [{ sessionId: 'sess-a', agentId: 'x' }] }],
  ['900|2', { values: FULL_SPLIT, provenance: [{ sessionId: 'sess-b', agentId: 'y' }] }],
  ['901|1', { values: FULL_SPLIT, provenance: [{ sessionId: 'sess-c', agentId: 'z' }] }],
]);
const known900 = mod.knownSessionsForTask(wMap, 900);
assertEq('knownSessionsForTask/union-of-both-sessions', known900.size, 2);
assertTrue('knownSessionsForTask/has-sess-a', known900.has('sess-a'));
assertTrue('knownSessionsForTask/has-sess-b', known900.has('sess-b'));
assertFalse('knownSessionsForTask/does-not-leak-901', known900.has('sess-c'));
assertEq('knownSessionsForTask/unknown-task-empty', mod.knownSessionsForTask(wMap, 999).size, 0);

// --- classifyByWindow (phase 1) ---
const reportB = {
  dispatches: [
    Object.assign({ seq: 1, role: 'coder', kind: 'initial', started: '2026-02-01T00:00:00.000Z', ended: '2026-02-01T00:05:00.000Z' }, NULL_SPLIT),
    Object.assign({ seq: 2, role: 'coder', kind: 'rework', started: '2026-02-01T01:00:00.000Z', ended: '2026-02-01T01:05:00.000Z' }, NULL_SPLIT),
    Object.assign({ seq: 3, role: 'coder', kind: 'rework', started: '2026-02-01T02:00:00.000Z', ended: '2026-02-01T02:05:00.000Z' }, FULL_SPLIT), // already fully measured, matches nothing new below
  ],
};
const windowedForB = new Map([['902|1', { values: FULL_SPLIT, provenance: [{ sessionId: 'sess-b1', agentId: 'b1' }] }]]);
const classified = mod.classifyByWindow(reportB, 902, windowedForB);
assertEq('classifyByWindow/seq1-toWrite', classified.bySeq.get(1).status, 'toWrite');
assertEq('classifyByWindow/seq1-values', classified.bySeq.get(1).values, FULL_SPLIT);
assertEq('classifyByWindow/pending-has-seq2-and-3', classified.pending.map((p) => p.seq).sort(), [2, 3]);
assertEq('classifyByWindow/pending-carries-entry', classified.pending[0].entry.seq, classified.pending[0].seq);

// --- collectUnattributedPairs / greedyAssign / resolveUnattributedEntriesJointly:
// the REAL three-way ambiguity this project's own live history produced
// (agent-core Task #542) -- three near-simultaneous dispatch entries across
// TWO different Tasks, three unattributed candidate transcripts all
// overlapping ALL three windows, resolved correctly only by nearest-start
// gap, never by plain overlap.
const entryX = { iid: 700, seq: 1, entry: { started: '2026-03-01T10:00:00.000Z', ended: '2026-03-01T10:06:00.000Z' } };
const entryY = { iid: 700, seq: 2, entry: { started: '2026-03-01T10:00:30.000Z', ended: '2026-03-01T10:06:30.000Z' } };
const entryZ = { iid: 701, seq: 1, entry: { started: '2026-03-01T10:01:00.000Z', ended: '2026-03-01T10:07:00.000Z' } };
// entryW: a FOURTH entry that overlaps ONLY candX (never candY/candZ) and
// loses candX to entryX's own much closer gap (5s vs entryW's own 65s) --
// the exact "candidate overlapped this window but was claimed by a
// nearer-matching entry" refusal (reviewer finding, MR !578): the ORIGINAL
// 3-way fixture below is deliberately constructed so every entry wins,
// which means a regression that makes this function ASSIGN on a LOSS
// instead of refusing would have passed this file green. entryW closes
// that gap by proving the LOSING side of the same assignment explicitly.
const entryW = { iid: 702, seq: 1, entry: { started: '2026-03-01T09:59:00.000Z', ended: '2026-03-01T10:00:10.000Z' } };
const pending3 = [entryX, entryY, entryZ, entryW];

const candX = { sessionId: 'sess-batch', agentId: 'candX', started: '2026-03-01T10:00:05.000Z', ended: '2026-03-01T10:05:00.000Z', values: FULL_SPLIT }; // closest to entryX (5s gap) -- and entryW's ONLY overlap (65s gap, loses)
const candY = { sessionId: 'sess-batch', agentId: 'candY', started: '2026-03-01T10:00:40.000Z', ended: '2026-03-01T10:05:30.000Z', values: FULL_SPLIT }; // closest to entryY (10s gap)
const candZ = { sessionId: 'sess-batch', agentId: 'candZ', started: '2026-03-01T10:01:08.000Z', ended: '2026-03-01T10:06:00.000Z', values: FULL_SPLIT }; // closest to entryZ (8s gap)
const candidatePool3 = [candX, candY, candZ]; // every one of the three overlaps every one of the three windows; entryW overlaps only candX

// entryW's own window ends before candY/candZ ever start, so it overlaps
// NEITHER of them -- its only possible candidate is candX, already claimed.
assertFalse('fixture-sanity/entryW-does-not-overlap-candY', mod.intervalsOverlap(entryW.entry.started, entryW.entry.ended, candY.started, candY.ended));
assertFalse('fixture-sanity/entryW-does-not-overlap-candZ', mod.intervalsOverlap(entryW.entry.started, entryW.entry.ended, candZ.started, candZ.ended));
assertTrue('fixture-sanity/entryW-does-overlap-candX', mod.intervalsOverlap(entryW.entry.started, entryW.entry.ended, candX.started, candX.ended));

const pairs3 = mod.collectUnattributedPairs(pending3, candidatePool3, new Map());
assertTrue('collectUnattributedPairs/every-pair-considered', pairs3.length === 10); // 3 entries x 3 overlapping candidates each, plus entryW's own single (entryW, candX) pair

const assignment3 = mod.greedyAssign(pairs3);
assertEq('greedyAssign/entryX-gets-candX', assignment3.get('700|1').candidate.agentId, 'candX');
assertEq('greedyAssign/entryY-gets-candY', assignment3.get('700|2').candidate.agentId, 'candY');
assertEq('greedyAssign/entryZ-gets-candZ', assignment3.get('701|1').candidate.agentId, 'candZ');
assertFalse('greedyAssign/entryW-gets-nothing-candX-already-claimed', assignment3.has('702|1'));

const joint3 = mod.resolveUnattributedEntriesJointly(pending3, candidatePool3, new Map());
assertEq('resolveUnattributedEntriesJointly/entryX-toWrite', joint3.get('700|1').status, 'toWrite');
assertEq('resolveUnattributedEntriesJointly/entryX-provenance', joint3.get('700|1').provenance.agentId, 'candX');
assertEq('resolveUnattributedEntriesJointly/entryY-provenance', joint3.get('700|2').provenance.agentId, 'candY');
assertEq('resolveUnattributedEntriesJointly/entryZ-provenance', joint3.get('701|1').provenance.agentId, 'candZ');
// The regression this thread names explicitly: entryW's own candidate WAS
// overlapping, not absent -- it must come back "unresolved" with a reason
// naming the nearer-entry claim, never silently paired with candX just
// because candX is the only thing that ever overlapped it.
assertEq('resolveUnattributedEntriesJointly/entryW-unresolved-not-assigned', joint3.get('702|1').status, 'unresolved');
assertTrue(
  'resolveUnattributedEntriesJointly/entryW-reason-names-claimed-by-nearer-entry',
  joint3.get('702|1').reason.includes('claimed by a nearer-matching entry'),
);

// A per-entry "exactly one overlap or refuse" rule would have called every
// one of these three ambiguous -- proving the fix actually changes the
// outcome, not merely that the assignment function computes SOMETHING.
const wouldBeAmbiguousUnderOldRule = candidatePool3.filter((c) => mod.intervalsOverlap(entryX.entry.started, entryX.entry.ended, c.started, c.ended)).length;
assertTrue('regression-check/old-per-entry-rule-would-have-seen-3-overlaps', wouldBeAmbiguousUnderOldRule === 3);

// --- collectUnattributedPairs: known-session scoping + per-entry fallback
// (agent-core Task #542 rework: a Task whose every OTHER attributed entry
// sits in session "later", but whose one unattributed entry's true
// candidate sits in session "earlier" -- the exact shape that regressed
// when the scope was applied unconditionally instead of per-entry).
const entryScoped = { iid: 800, seq: 1, entry: { started: '2026-04-01T00:00:00.000Z', ended: '2026-04-01T00:05:00.000Z' } };
const candInEarlierSession = { sessionId: 'earlier', agentId: 'true-match', started: '2026-04-01T00:00:02.000Z', ended: '2026-04-01T00:04:00.000Z', values: FULL_SPLIT };
const candInWrongSessionButKnown = { sessionId: 'later', agentId: 'decoy-in-known-session', started: '2026-06-01T00:00:00.000Z', ended: '2026-06-01T00:01:00.000Z', values: FULL_SPLIT }; // does NOT overlap entryScoped at all
const knownSessionsMapScoped = new Map([[800, new Set(['later'])]]); // Task 800's OTHER entries were all attributed in "later", never "earlier"
const pairsScoped = mod.collectUnattributedPairs([entryScoped], [candInEarlierSession, candInWrongSessionButKnown], knownSessionsMapScoped);
assertEq('collectUnattributedPairs/falls-back-to-full-pool-when-scoped-has-no-overlap', pairsScoped.length, 1);
assertEq('collectUnattributedPairs/fallback-finds-the-true-match', pairsScoped[0].candidate.agentId, 'true-match');

// --- resolveAllTargets: the two-phase orchestrator, two reports sharing the candidate pool ---
const reportC = { dispatches: [Object.assign({ seq: 1, role: 'coder', kind: 'initial', started: '2026-05-01T00:00:00.000Z', ended: '2026-05-01T00:05:00.000Z' }, NULL_SPLIT)] };
const reportD = { dispatches: [Object.assign({ seq: 1, role: 'coder', kind: 'initial', started: '2026-05-01T00:00:10.000Z', ended: '2026-05-01T00:05:10.000Z' }, NULL_SPLIT)] };
const reportsByIidForAll = new Map([[600, { report: reportC }], [601, { report: reportD }]]);
const candC = { sessionId: 's', agentId: 'c1', started: '2026-05-01T00:00:01.000Z', ended: '2026-05-01T00:04:00.000Z', values: FULL_SPLIT };
const candD = { sessionId: 's', agentId: 'c2', started: '2026-05-01T00:00:12.000Z', ended: '2026-05-01T00:04:10.000Z', values: FULL_SPLIT };
const bySeqByIid = mod.resolveAllTargets(reportsByIidForAll, new Map(), [candC, candD]);
assertEq('resolveAllTargets/600-gets-c1', bySeqByIid.get(600).get(1).provenance.agentId, 'c1');
assertEq('resolveAllTargets/601-gets-c2', bySeqByIid.get(601).get(1).provenance.agentId, 'c2');

// --- applyMeasuredSplitCorrection ---
const reportE = {
  dispatches: [Object.assign({ seq: 1, role: 'coder', kind: 'initial' }, NULL_SPLIT), Object.assign({ seq: 2, role: 'coder', kind: 'rework' }, FULL_SPLIT)],
  tokensUnavailable: 'The harness never provides a token split, allegedly.',
};
const bySeqE = new Map([
  [1, { status: 'toWrite', values: FULL_SPLIT, from: NULL_SPLIT, via: 'windowed', provenance: [{ sessionId: 'sess-e', agentId: 'e1' }] }],
  [2, { status: 'alreadyCorrect', values: FULL_SPLIT }],
]);
const correctedE = mod.applyMeasuredSplitCorrection(reportE, 950, bySeqE, '2026-09-06T00:00:00.000Z');
assertEq('applyMeasuredSplitCorrection/wroteSeqs', correctedE.wroteSeqs, [1]);
assertEq('applyMeasuredSplitCorrection/seq1-input-written', correctedE.report.dispatches[0].input, FULL_SPLIT.input);
assertEq('applyMeasuredSplitCorrection/seq2-untouched', correctedE.report.dispatches[1], Object.assign({ seq: 2, role: 'coder', kind: 'rework' }, FULL_SPLIT));
assertEq('applyMeasuredSplitCorrection/tokensUnavailable-cleared', correctedE.report.tokensUnavailable, null);
assertTrue('applyMeasuredSplitCorrection/reason-names-the-mining-mechanism', correctedE.entry.reason.includes('tooling/mine-dispatch-tokens.cjs'));
assertTrue('applyMeasuredSplitCorrection/reason-carries-no-project-specific-iid', !/#\d+/.test(correctedE.entry.reason));
assertTrue('applyMeasuredSplitCorrection/reason-quotes-superseded-claim', correctedE.entry.reason.includes('The harness never provides a token split, allegedly.'));
assertTrue('applyMeasuredSplitCorrection/fields-has-dispatches1-input', Object.prototype.hasOwnProperty.call(correctedE.entry.fields, 'dispatches[1].input'));
assertTrue('applyMeasuredSplitCorrection/fields-has-tokensUnavailable', Object.prototype.hasOwnProperty.call(correctedE.entry.fields, 'tokensUnavailable'));
assertEq('applyMeasuredSplitCorrection/fields-tokensUnavailable-to-null', correctedE.entry.fields.tokensUnavailable.to, null);

// nothing-to-write case: every entry already correct or unresolved -> entry is null, report untouched
const bySeqNothing = new Map([[1, { status: 'alreadyCorrect', values: FULL_SPLIT }], [2, { status: 'unresolved', reason: 'no candidate' }]]);
const correctedNothing = mod.applyMeasuredSplitCorrection(reportE, 951, bySeqNothing, '2026-09-06T00:00:00.000Z');
assertEq('applyMeasuredSplitCorrection/nothing-to-write-entry-null', correctedNothing.entry, null);
assertEq('applyMeasuredSplitCorrection/nothing-to-write-report-unchanged', correctedNothing.report, reportE);

// --- isEntryUnmeasured ---
assertTrue('isEntryUnmeasured/all-null', mod.isEntryUnmeasured(Object.assign({ seq: 1 }, NULL_SPLIT)));
assertFalse('isEntryUnmeasured/measured', mod.isEntryUnmeasured(Object.assign({ seq: 1 }, FULL_SPLIT)));
// Task #550: the legacy scalar-only shape counts as unmeasured too, so
// --mark-unresolved can annotate a report whose own residual gap is
// entirely this shape (before this Task it silently never counted).
assertTrue('isEntryUnmeasured/legacy-scalar-only', mod.isEntryUnmeasured(Object.assign({ seq: 1 }, LEGACY_SCALAR_SPLIT)));

// --- applyMeasuredSplitCorrection + markUnresolvedReason (agent-core Task
// #545, Issue #537's own "MIXED report" residual): seq1 has NO candidate at
// all this run (stays unresolved), seq2 IS newly measured -- the exact
// shape a 15-mixed-report population produces.
const reportF = {
  dispatches: [
    Object.assign({ seq: 1, role: 'coder', kind: 'initial' }, NULL_SPLIT), // never resolved by mining
    Object.assign({ seq: 2, role: 'coder', kind: 'rework' }, NULL_SPLIT), // resolved by mining below
  ],
  tokensUnavailable: null,
};
const bySeqF = new Map([
  [1, { status: 'unresolved', reason: 'no unattributed candidate transcript overlaps this entry\'s window' }],
  [2, { status: 'toWrite', values: FULL_SPLIT, from: NULL_SPLIT, via: 'windowed', provenance: [{ sessionId: 'sess-f', agentId: 'f1' }] }],
]);

// markUnresolvedReason + the residual entry stays unresolved -> writes BOTH
// the measured seq2 split AND the tokensUnavailable reason, in ONE entry.
const correctedF = mod.applyMeasuredSplitCorrection(reportF, 960, bySeqF, '2026-09-06T00:00:00.000Z', 'attribution-unresolvable');
assertEq('markUnresolved/mixed-wroteSeqs', correctedF.wroteSeqs, [2]);
assertEq('markUnresolved/mixed-seq2-measured', correctedF.report.dispatches[1].input, FULL_SPLIT.input);
assertEq('markUnresolved/mixed-seq1-still-null', correctedF.report.dispatches[0].input, null);
assertEq('markUnresolved/mixed-tokensUnavailable-set', correctedF.report.tokensUnavailable, 'attribution-unresolvable');
assertEq('markUnresolved/mixed-fields-tokensUnavailable-from', correctedF.entry.fields.tokensUnavailable, { from: null, to: 'attribution-unresolvable' });
assertTrue('markUnresolved/mixed-reason-names-seq1', correctedF.entry.reason.includes('[1]'));
assertTrue('markUnresolved/mixed-reason-names-value', correctedF.entry.reason.includes('attribution-unresolvable'));
assertTrue('markUnresolved/mixed-single-corrections-entry', Array.isArray(correctedF.report.corrections) && correctedF.report.corrections.length === 1);

// idempotent: a second run against the ALREADY-corrected report (seq2
// measured, tokensUnavailable already == the same reason) has nothing left
// to do -- no redundant corrections[] entry for a value that would not change.
const correctedFAgainBySeq = new Map([
  [1, { status: 'unresolved', reason: 'still no candidate' }],
  [2, { status: 'alreadyCorrect', values: FULL_SPLIT }],
]);
const correctedFAgain = mod.applyMeasuredSplitCorrection(correctedF.report, 960, correctedFAgainBySeq, '2026-09-06T00:00:01.000Z', 'attribution-unresolvable');
assertEq('markUnresolved/idempotent-entry-null', correctedFAgain.entry, null);
assertEq('markUnresolved/idempotent-report-unchanged', correctedFAgain.report, correctedF.report);

// a DIFFERENT existing tokensUnavailable value on the SAME residual entry ->
// the whole target is refused, never silently overwritten.
const reportFConflict = Object.assign({}, reportF, { tokensUnavailable: 'transcript-gone' });
const correctedFConflict = mod.applyMeasuredSplitCorrection(reportFConflict, 961, bySeqF, '2026-09-06T00:00:00.000Z', 'attribution-unresolvable');
assertTrue('markUnresolved/conflict-error-set', typeof correctedFConflict.error === 'string' && correctedFConflict.error.length > 0);
assertTrue('markUnresolved/conflict-error-names-existing-value', correctedFConflict.error.includes('transcript-gone'));
assertEq('markUnresolved/conflict-entry-null', correctedFConflict.entry, null);
assertEq('markUnresolved/conflict-report-unchanged', correctedFConflict.report, reportFConflict);

// zero entries remain unmeasured after mining -> markUnresolvedReason is a
// silent no-op (nothing left for it to explain), and the ORIGINAL
// stale-claim-clearing behaviour (Task #542) still applies untouched.
const reportG = {
  dispatches: [Object.assign({ seq: 1, role: 'coder', kind: 'initial' }, NULL_SPLIT)],
  tokensUnavailable: 'stale claim, about to be repaired',
};
const bySeqG = new Map([[1, { status: 'toWrite', values: FULL_SPLIT, from: NULL_SPLIT, via: 'windowed', provenance: [{ sessionId: 'sess-g', agentId: 'g1' }] }]]);
const correctedG = mod.applyMeasuredSplitCorrection(reportG, 962, bySeqG, '2026-09-06T00:00:00.000Z', 'attribution-unresolvable');
assertEq('markUnresolved/fully-resolved-ignores-flag-clears-stale-claim', correctedG.report.tokensUnavailable, null);
assertFalse('markUnresolved/fully-resolved-reason-does-not-mention-mark-flag-value', correctedG.entry.reason.includes('on this run\'s own explicit --mark-unresolved instruction'));

// ===========================================================================
// OVERWRITE GUARD (agent-core Task #549) — reviewer-found on Task #545's own
// run: this script used to silently overwrite a dispatches[] entry that
// already carried a complete measured split, the exact case
// backfill-dispatch-tokens.cjs's own isCompleteSplit() PROTECTS
// unconditionally (Task #466). Proven here against the REAL shape this
// project's own live Tasks #313/#315/#320 produced (fetched via report_get,
// 2026-09-06) rather than only an invented fixture -- #313/#320 below carry
// their exact superseded/corrected numbers; #315 is the same shape as #313
// (two resumed-session pairs) and is exercised via the shared group helpers.
// ===========================================================================

const COMPLETE_A = { input: 10, output: 20, cache_read: 30, cache_write: 40, cache_write_1h: 5, tokens: 100 };
const DIFFERENT_A = { input: 1, output: 2, cache_read: 3, cache_write: 4, cache_write_1h: 0, tokens: 10 };

// --- finalizeDecision: the gate itself ---
assertEq(
  'finalizeDecision/complete-and-different-without-allowOverwrite-refuses',
  mod.finalizeDecision(Object.assign({ seq: 1 }, COMPLETE_A), DIFFERENT_A, 'windowed', [{ sessionId: 's', agentId: 'a' }], false).status,
  'refusedOverwrite',
);
assertEq(
  'finalizeDecision/refusedOverwrite-carries-stored-value',
  mod.finalizeDecision(Object.assign({ seq: 1 }, COMPLETE_A), DIFFERENT_A, 'windowed', [{ sessionId: 's', agentId: 'a' }], false).from,
  COMPLETE_A,
);
assertEq(
  'finalizeDecision/complete-and-different-with-allowOverwrite-writes',
  mod.finalizeDecision(Object.assign({ seq: 1 }, COMPLETE_A), DIFFERENT_A, 'windowed', [{ sessionId: 's', agentId: 'a' }], true).status,
  'toWrite',
);
assertTrue(
  'finalizeDecision/allowOverwrite-marks-overwrite-true',
  mod.finalizeDecision(Object.assign({ seq: 1 }, COMPLETE_A), DIFFERENT_A, 'windowed', [{ sessionId: 's', agentId: 'a' }], true).overwrite === true,
);
assertEq(
  'finalizeDecision/complete-but-same-value-stays-alreadyCorrect-regardless-of-flag',
  mod.finalizeDecision(Object.assign({ seq: 1 }, COMPLETE_A), COMPLETE_A, 'windowed', [{ sessionId: 's', agentId: 'a' }], false).status,
  'alreadyCorrect',
);
assertEq(
  'finalizeDecision/incomplete-entry-writes-plain-toWrite-even-without-flag',
  mod.finalizeDecision(Object.assign({ seq: 1 }, NULL_SPLIT), COMPLETE_A, 'windowed', [{ sessionId: 's', agentId: 'a' }], false).status,
  'toWrite',
);
assertFalse(
  'finalizeDecision/incomplete-entry-never-marked-overwrite',
  Boolean(mod.finalizeDecision(Object.assign({ seq: 1 }, NULL_SPLIT), COMPLETE_A, 'windowed', [{ sessionId: 's', agentId: 'a' }], false).overwrite),
);

// --- classifyByWindow threads allowOverwrite through, per-Task ---
const reportOverwrite = {
  dispatches: [
    Object.assign({ seq: 1, role: 'coder', kind: 'initial', started: '2026-08-27T07:20:00.000Z' }, COMPLETE_A),
  ],
};
const windowedOverwrite = new Map([['963|1', { values: DIFFERENT_A, provenance: [{ sessionId: 's', agentId: 'a' }] }]]);
assertEq('classifyByWindow/no-allowOverwrite-refuses', mod.classifyByWindow(reportOverwrite, 963, windowedOverwrite, false).bySeq.get(1).status, 'refusedOverwrite');
assertEq('classifyByWindow/allowOverwrite-true-writes', mod.classifyByWindow(reportOverwrite, 963, windowedOverwrite, true).bySeq.get(1).status, 'toWrite');
assertEq('classifyByWindow/allowOverwrite-omitted-defaults-to-refuse', mod.classifyByWindow(reportOverwrite, 963, windowedOverwrite).bySeq.get(1).status, 'refusedOverwrite');

// --- applyMeasuredSplitCorrection: the whole-target refusal, naming the entry and its stored value ---
const reportRefuse = {
  dispatches: [
    Object.assign({ seq: 1, role: 'coder', kind: 'initial' }, COMPLETE_A),
    Object.assign({ seq: 2, role: 'coder', kind: 'rework' }, NULL_SPLIT), // a genuinely writable sibling entry -- must NOT be written either
  ],
};
const bySeqRefuse = new Map([
  [1, { status: 'refusedOverwrite', from: COMPLETE_A, via: 'windowed', provenance: [{ sessionId: 's', agentId: 'a' }] }],
  [2, { status: 'toWrite', values: DIFFERENT_A, from: NULL_SPLIT, via: 'windowed', provenance: [{ sessionId: 's', agentId: 'b' }] }],
]);
const correctedRefuse = mod.applyMeasuredSplitCorrection(reportRefuse, 964, bySeqRefuse, '2026-09-06T00:00:00.000Z');
assertTrue('applyMeasuredSplitCorrection/refusedOverwrite-sets-error', typeof correctedRefuse.error === 'string' && correctedRefuse.error.length > 0);
assertTrue('applyMeasuredSplitCorrection/refusedOverwrite-names-the-seq', correctedRefuse.error.includes('seq 1'));
assertTrue('applyMeasuredSplitCorrection/refusedOverwrite-names-the-stored-value', correctedRefuse.error.includes(JSON.stringify(COMPLETE_A)));
assertTrue('applyMeasuredSplitCorrection/refusedOverwrite-names-the-flag', correctedRefuse.error.includes('--allow-overwrite'));
assertEq('applyMeasuredSplitCorrection/refusedOverwrite-entry-null', correctedRefuse.entry, null);
assertEq('applyMeasuredSplitCorrection/refusedOverwrite-wroteSeqs-empty', correctedRefuse.wroteSeqs, []);
assertEq('applyMeasuredSplitCorrection/refusedOverwrite-report-unchanged', correctedRefuse.report, reportRefuse);

// --- applyMeasuredSplitCorrection: the CONSERVATION check, against the REAL
// Task #313 shape (report_get, 2026-09-06) -- two resumed-session pairs, each
// summing exactly to its own superseded seq's stored total. ---
const T313_SEQ1_OLD = { input: 156, output: 581, cache_read: 9721367, cache_write: 262121, cache_write_1h: 0, tokens: 9984225 };
const T313_SEQ1_NEW = { input: 68, output: 229, cache_read: 3002829, cache_write: 212533, cache_write_1h: 0, tokens: 3215659 };
const T313_SEQ2_OLD = { input: 74, output: 284, cache_read: 3132451, cache_write: 192421, cache_write_1h: 0, tokens: 3325230 };
const T313_SEQ2_NEW = { input: 66, output: 198, cache_read: 2670397, cache_write: 188456, cache_write_1h: 0, tokens: 2859117 };
const T313_SEQ3_NEW = { input: 88, output: 352, cache_read: 6718538, cache_write: 49588, cache_write_1h: 0, tokens: 6768566 };
const T313_SEQ4_NEW = { input: 8, output: 86, cache_read: 462054, cache_write: 3965, cache_write_1h: 0, tokens: 466113 };

const report313 = {
  dispatches: [
    Object.assign({ seq: 1, role: 'coder', kind: 'initial' }, T313_SEQ1_OLD),
    Object.assign({ seq: 2, role: 'reviewer', kind: 'initial' }, T313_SEQ2_OLD),
    Object.assign({ seq: 3, role: 'coder', kind: 'rework' }, NULL_SPLIT),
    Object.assign({ seq: 4, role: 'reviewer', kind: 'rework' }, NULL_SPLIT),
  ],
};
const bySeq313 = new Map([
  [1, { status: 'toWrite', values: T313_SEQ1_NEW, from: T313_SEQ1_OLD, via: 'windowed', provenance: [{ sessionId: '18f92abf', agentId: 'a6ea42a77613a69c4' }], overwrite: true }],
  [2, { status: 'toWrite', values: T313_SEQ2_NEW, from: T313_SEQ2_OLD, via: 'windowed', provenance: [{ sessionId: '18f92abf', agentId: 'a8389635bbcc23bea' }], overwrite: true }],
  [3, { status: 'toWrite', values: T313_SEQ3_NEW, from: NULL_SPLIT, via: 'windowed', provenance: [{ sessionId: '18f92abf', agentId: 'a6ea42a77613a69c4' }] }],
  [4, { status: 'toWrite', values: T313_SEQ4_NEW, from: NULL_SPLIT, via: 'windowed', provenance: [{ sessionId: '18f92abf', agentId: 'a8389635bbcc23bea' }] }],
]);

// groupToWriteEntriesByAgentId/checkGroupConservation directly, against the
// real numbers, before proving the same thing end-to-end via
// applyMeasuredSplitCorrection's own reason text below.
const groups313 = mod.groupToWriteEntriesByAgentId(bySeq313).map((g) => g.slice().sort((a, b) => a - b)).sort((a, b) => a[0] - b[0]);
assertEq('groupToWriteEntriesByAgentId/313-two-groups', groups313, [[1, 3], [2, 4]]);
const conservation313Group1 = mod.checkGroupConservation([1, 3], bySeq313);
assertTrue('checkGroupConservation/313-seq1+seq3-conserves', conservation313Group1.conserving);
assertEq('checkGroupConservation/313-seq1+seq3-before-tokens', conservation313Group1.before.tokens, 9984225);
assertEq('checkGroupConservation/313-seq1+seq3-after-tokens', conservation313Group1.after.tokens, 9984225);
const conservation313Group2 = mod.checkGroupConservation([2, 4], bySeq313);
assertTrue('checkGroupConservation/313-seq2+seq4-conserves', conservation313Group2.conserving);
assertEq('checkGroupConservation/313-seq2+seq4-before-tokens', conservation313Group2.before.tokens, 3325230);
assertEq('checkGroupConservation/313-seq2+seq4-after-tokens', conservation313Group2.after.tokens, 3325230);

const corrected313 = mod.applyMeasuredSplitCorrection(report313, 313, bySeq313, '2026-09-06T15:28:38.517Z');
assertEq('applyMeasuredSplitCorrection/313-wroteSeqs', corrected313.wroteSeqs, [1, 2, 3, 4]);
assertTrue('applyMeasuredSplitCorrection/313-no-error', corrected313.error === undefined);
assertTrue('applyMeasuredSplitCorrection/313-reason-names-overwrite-authorization', corrected313.entry.reason.includes('--allow-overwrite authorization'));
assertTrue('applyMeasuredSplitCorrection/313-reason-reports-conserving-group1', corrected313.entry.reason.includes('seq(s) [1,3]') && corrected313.entry.reason.includes('— CONSERVING ('));
assertTrue('applyMeasuredSplitCorrection/313-reason-reports-conserving-group2', corrected313.entry.reason.includes('seq(s) [2,4]') && corrected313.entry.reason.includes('— CONSERVING ('));
assertFalse('applyMeasuredSplitCorrection/313-reason-never-says-not-conserving', corrected313.entry.reason.includes('NOT CONSERVING'));

// --- the REAL Task #320 shape: one pair, one overwrite + one previously-null sibling ---
const T320_SEQ1_OLD = { input: 80, output: 1330, cache_read: 3538791, cache_write: 203110, cache_write_1h: 0, tokens: 3743311 };
const T320_SEQ1_NEW = { input: 58, output: 868, cache_read: 2342000, cache_write: 109599, cache_write_1h: 0, tokens: 2452525 };
const T320_SEQ2_NEW = { input: 22, output: 462, cache_read: 1196791, cache_write: 93511, cache_write_1h: 0, tokens: 1290786 };
const report320 = {
  dispatches: [
    Object.assign({ seq: 1, role: 'coder', kind: 'initial' }, T320_SEQ1_OLD),
    Object.assign({ seq: 2, role: 'coder', kind: 'rework' }, NULL_SPLIT),
  ],
};
const bySeq320 = new Map([
  [1, { status: 'toWrite', values: T320_SEQ1_NEW, from: T320_SEQ1_OLD, via: 'windowed', provenance: [{ sessionId: '18f92abf', agentId: 'a68e38e004514a9e7' }], overwrite: true }],
  [2, { status: 'toWrite', values: T320_SEQ2_NEW, from: NULL_SPLIT, via: 'windowed', provenance: [{ sessionId: '18f92abf', agentId: 'a68e38e004514a9e7' }] }],
]);
const corrected320 = mod.applyMeasuredSplitCorrection(report320, 320, bySeq320, '2026-09-06T15:28:38.921Z');
assertEq('applyMeasuredSplitCorrection/320-wroteSeqs', corrected320.wroteSeqs, [1, 2]);
assertTrue('applyMeasuredSplitCorrection/320-reason-reports-conserving', corrected320.entry.reason.includes('seq(s) [1,2]') && corrected320.entry.reason.includes('— CONSERVING ('));

// --- resolveAllTargets's own allowOverwriteIids threading (reviewer round 1,
// Task #549) -- untested before this round for BOTH phase 1 (windowed) and
// phase 2 (unattributed-time-match), and the two combined. Built on the SAME
// real Task #320 numbers above rather than a new synthetic fixture: seq1 is
// resolved via a windowed match (phase 1, the overwrite candidate), seq2 via
// NO windowed match at all -- forced into phase 2, resolved only through a
// time-window-overlapping unattributed candidate -- so ONE resolveAllTargets
// call exercises both phases, and the SAME allowOverwriteIids Set threading
// through classifyByWindow (phase 1) and every `pending` descriptor phase 2
// consumes (see classifyByWindow's own header).
const report320Glue = {
  dispatches: [
    Object.assign({ seq: 1, role: 'coder', kind: 'initial', started: '2026-08-27T12:02:00.000Z', ended: '2026-08-27T12:07:00.000Z' }, T320_SEQ1_OLD),
    Object.assign({ seq: 2, role: 'coder', kind: 'rework', started: '2026-08-27T12:08:00.000Z', ended: '2026-08-27T12:15:00.000Z' }, NULL_SPLIT),
  ],
};
const windowed320Phase1Only = new Map([
  ['320|1', { values: T320_SEQ1_NEW, provenance: [{ sessionId: '18f92abf', agentId: 'a68e38e004514a9e7' }] }],
  // deliberately NO '320|2' entry -- seq2 has no windowed match at all, so
  // classifyByWindow must route it to `pending` for phase 2 to resolve.
]);
const candidatePool320Glue = [
  { sessionId: '18f92abf', agentId: 'a68e38e004514a9e7', started: '2026-08-27T12:08:05.000Z', ended: '2026-08-27T12:14:00.000Z', values: T320_SEQ2_NEW },
];
const reportsByIid320Glue = new Map([[320, { report: report320Glue }]]);

const bySeqByIid320NoAllow = mod.resolveAllTargets(reportsByIid320Glue, windowed320Phase1Only, candidatePool320Glue, new Set());
assertEq('resolveAllTargets/320-phase1-no-allow-refuses', bySeqByIid320NoAllow.get(320).get(1).status, 'refusedOverwrite');
assertEq('resolveAllTargets/320-phase2-no-allow-still-plain-toWrite', bySeqByIid320NoAllow.get(320).get(2).status, 'toWrite');
assertEq('resolveAllTargets/320-phase2-resolved-via-unattributed-time-match', bySeqByIid320NoAllow.get(320).get(2).via, 'unattributed-time-match');
assertFalse('resolveAllTargets/320-phase2-never-marked-overwrite-when-previously-null', Boolean(bySeqByIid320NoAllow.get(320).get(2).overwrite));

const bySeqByIid320Allow = mod.resolveAllTargets(reportsByIid320Glue, windowed320Phase1Only, candidatePool320Glue, new Set([320]));
assertEq('resolveAllTargets/320-phase1-with-allow-writes', bySeqByIid320Allow.get(320).get(1).status, 'toWrite');
assertTrue('resolveAllTargets/320-phase1-with-allow-marks-overwrite', bySeqByIid320Allow.get(320).get(1).overwrite === true);
assertEq('resolveAllTargets/320-phase2-with-allow-still-plain-toWrite', bySeqByIid320Allow.get(320).get(2).status, 'toWrite');
assertFalse('resolveAllTargets/320-phase2-with-allow-never-marked-overwrite', Boolean(bySeqByIid320Allow.get(320).get(2).overwrite));

// Default (3-arg call, no allowOverwriteIids at all) keeps its old,
// no-overwrite-ever behaviour -- an existing caller is never silently
// widened by this parameter's mere existence.
const bySeqByIid320Default = mod.resolveAllTargets(reportsByIid320Glue, windowed320Phase1Only, candidatePool320Glue);
assertEq('resolveAllTargets/320-omitted-allowOverwriteIids-still-refuses', bySeqByIid320Default.get(320).get(1).status, 'refusedOverwrite');

// Feed the AUTHORIZED result straight into applyMeasuredSplitCorrection --
// the full glue path (resolveAllTargets -> applyMeasuredSplitCorrection),
// proving the real #320 numbers still conserve end to end through both
// phases combined, not merely when hand-assembled directly into bySeq.
const corrected320ViaGlue = mod.applyMeasuredSplitCorrection(report320Glue, 320, bySeqByIid320Allow.get(320), '2026-09-06T15:28:38.921Z');
assertEq('resolveAllTargets->applyMeasuredSplitCorrection/320-wroteSeqs', corrected320ViaGlue.wroteSeqs, [1, 2]);
assertTrue('resolveAllTargets->applyMeasuredSplitCorrection/320-conserving', corrected320ViaGlue.entry.reason.includes('— CONSERVING ('));

// --- a NON-conserving overwrite: reported distinctly, write still proceeds
// (a genuinely wrong stored value need not conserve anything -- this is
// never itself a second refusal). ---
const bySeqNonConserving = new Map([
  [1, { status: 'toWrite', values: DIFFERENT_A, from: COMPLETE_A, via: 'windowed', provenance: [{ sessionId: 's', agentId: 'lonely-agent' }], overwrite: true }],
]);
const reportNonConserving = { dispatches: [Object.assign({ seq: 1, role: 'coder', kind: 'initial' }, COMPLETE_A)] };
const correctedNonConserving = mod.applyMeasuredSplitCorrection(reportNonConserving, 965, bySeqNonConserving, '2026-09-06T00:00:00.000Z');
assertEq('applyMeasuredSplitCorrection/non-conserving-still-writes', correctedNonConserving.wroteSeqs, [1]);
assertTrue('applyMeasuredSplitCorrection/non-conserving-no-error', correctedNonConserving.error === undefined);
assertTrue('applyMeasuredSplitCorrection/non-conserving-reason-says-not-conserving', correctedNonConserving.entry.reason.includes('— NOT CONSERVING ('));

// --- a non-overwrite run (no entry ever complete-and-different) never
// mentions conservation at all -- the ordinary #542-shape run stays silent
// on a question that never arose. ---
assertFalse('applyMeasuredSplitCorrection/ordinary-run-never-mentions-conservation', correctedE.entry.reason.includes('Overwrite conservation'));

// ===========================================================================
// CLI E2E — real tooling/mine-dispatch-tokens.cjs subprocess, real fake-GitLab
// HTTP fixture. Uses the committed tests/fixtures/mine-dispatch-tokens/
// session-fixture (agentId "aaa111" -> task 42, coder/initial), copied into
// this test's own private --transcripts-dir. Proves: subprocess mining
// actually runs and its numbers actually land in the persisted report, the
// default --out/--log land OUTSIDE the repo tree, and a non-empty
// tokensUnavailable is cleared on a report this run actually repaired.
// ===========================================================================

const PROJECT = 'kekrop-lab%2Ffake-project';
const ARCHITECT_TOKEN = 'architect-token-value';

function baseReport(overrides) {
  return Object.assign(
    {
      schema: 'kekrop-task-report/1',
      task: 0,
      issue: null,
      branch: 'task/0-fixture',
      mr: null,
      route: ['backlog', 'ready'],
      timing: { created: 'x', stage_seconds: {}, awaiting_answer: { parks: 0, seconds: 0 } },
      dispatches: [],
      review: null,
      qa: null,
      pipelines: [],
      code: { commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [], tests_added: 0 },
      draft: false,
    },
    overrides,
  );
}

function noteBody(report) {
  return '```json\n' + JSON.stringify(report, null, 2) + '\n```';
}

function startFakeGitlab(state) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      const send = (status, bodyObj, headers) => {
        const text = JSON.stringify(bodyObj);
        res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}));
        res.end(text);
      };
      const paginatedSend = (status, arr) => send(status, arr, { 'X-Next-Page': '' });

      if (req.headers['private-token'] !== ARCHITECT_TOKEN) {
        send(401, { message: 'fake 401: unexpected PRIVATE-TOKEN' });
        return;
      }

      const prefix = `/api/v4/projects/${PROJECT}`;
      if (!url.pathname.startsWith(prefix)) {
        send(404, { message: `no fake route for ${req.method} ${url.pathname}` });
        return;
      }
      const rest = url.pathname.slice(prefix.length);

      // GET /projects/:id -- agent-core Task #605's own PROJECT-DIRECTORY
      // MEMBERSHIP CHECK reads this project's own canonical web_url before
      // any mining happens; every e2e case below needs this route answered
      // truthfully or the CLI refuses before it ever reaches its own logic.
      if (rest === '' && req.method === 'GET') {
        send(200, { id: 3, path_with_namespace: 'kekrop-lab/fake-project', web_url: `http://${req.headers.host}/kekrop-lab/fake-project` });
        return;
      }

      let m;
      if ((m = /^\/issues\/(\d+)\/notes$/.exec(rest)) && req.method === 'GET') {
        const iid = Number(m[1]);
        paginatedSend(200, state.notesByTask.get(iid) || []);
        return;
      }
      if ((m = /^\/issues\/(\d+)\/notes\/(\d+)$/.exec(rest))) {
        const iid = Number(m[1]);
        const noteId = Number(m[2]);
        const notes = state.notesByTask.get(iid) || [];
        const idx = notes.findIndex((n) => n.id === noteId);
        if (req.method === 'GET') {
          if (idx === -1) {
            send(404, { message: 'note not found' });
          } else {
            send(200, notes[idx]);
          }
          return;
        }
        if (req.method === 'PUT') {
          state.putCount += 1;
          const chunks = [];
          req.on('data', (c) => chunks.push(c));
          req.on('end', () => {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (idx === -1) {
              send(404, { message: 'note not found' });
              return;
            }
            notes[idx] = Object.assign({}, notes[idx], { body: payload.body });
            state.lastPutBody = payload.body;
            send(200, notes[idx]);
          });
          return;
        }
      }
      send(404, { message: `no fake route for ${req.method} ${url.pathname}` });
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ baseUrl: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

function makeSecretsDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-measured-token-splits-secrets-'));
  fs.writeFileSync(path.join(dir, 'architect.pat'), ARCHITECT_TOKEN + '\n', 'utf8');
  return dir;
}

function runCli(args, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { cwd });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function extractReportFromBody(body) {
  const m = /```json\n([\s\S]*?)\n```/.exec(body);
  return m ? JSON.parse(m[1]) : null;
}

async function e2e() {
  // TWO entries, deliberately -- not one. The fixture session also carries
  // "ddd444" (role coder, kind rework, at 09:10:01), and mine-dispatch-
  // tokens.cjs's own windowed partition is HALF-OPEN and UNBOUNDED on the
  // right for the LAST window of a given role (this file's own header,
  // "BOUNDARY RULE"): a report supplying only ONE "coder" window would let
  // that window's bucket run forever rightward and silently absorb ddd444's
  // usage into seq1's own total (measured directly while building this
  // test: 8/80/100/120 became a contaminated 10/85/600/120). Naming BOTH
  // rounds, the same way a real Task's own dispatches[] always does, bounds
  // seq1's window at seq2's own "started" and keeps the two cleanly apart --
  // exactly the shape a genuine multi-round report already has.
  const unmeasuredInitial = Object.assign(
    { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'fixture-model' }, started: '2026-08-22T09:00:00.000Z', ended: '2026-08-22T09:00:05.000Z' },
    NULL_SPLIT,
  );
  const unmeasuredRework = Object.assign(
    { seq: 2, role: 'coder', kind: 'rework', model: { family: 'sonnet', id: 'fixture-model' }, started: '2026-08-22T09:10:00.000Z', ended: '2026-08-22T09:10:05.000Z' },
    NULL_SPLIT,
  );
  const targetReport = baseReport({
    task: 42,
    dispatches: [unmeasuredInitial, unmeasuredRework],
    tokensUnavailable: 'fixture claim: the harness never provides a token split.',
  });

  const state = { notesByTask: new Map([[42, [{ id: 7, body: noteBody(targetReport) }]]]), putCount: 0, lastPutBody: null };
  const fake = await startFakeGitlab(state);
  const secretsDir = makeSecretsDir();

  const legacyOut = path.join(REPO_ROOT, 'apply-measured-token-splits.out.json');
  const legacyLog = path.join(REPO_ROOT, 'apply-measured-token-splits.log.json');
  try { fs.unlinkSync(legacyOut); } catch (e) { /* fine — it shouldn't exist */ }
  try { fs.unlinkSync(legacyLog); } catch (e) { /* fine — it shouldn't exist */ }

  const r = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--target', '42', '--transcripts-dir', transcriptsDir, '--secrets-dir', secretsDir, '--write'],
    REPO_ROOT,
  );

  if (r.status !== 0) failures.push(`e2e run failed: ${JSON.stringify(r)}`);
  assertEq('e2e: --write run exits 0', r.status, 0);
  assertEq('e2e: exactly one PUT was made', state.putCount, 1);

  const written = extractReportFromBody(state.lastPutBody);
  assertTrue('e2e: written report parses', written !== null);
  if (written) {
    // seq1 (aaa111, coder/initial) -- the "message.id dedup" fixture case.
    assertEq('e2e: seq1 input measured from the real miner', written.dispatches[0].input, 8);
    assertEq('e2e: seq1 output measured from the real miner', written.dispatches[0].output, 80);
    assertEq('e2e: seq1 cache_read measured from the real miner', written.dispatches[0].cache_read, 100);
    assertEq('e2e: seq1 cache_write measured from the real miner', written.dispatches[0].cache_write, 120);
    assertEq('e2e: seq1 tokens recomputed by the miner', written.dispatches[0].tokens, 308);
    // seq2 (ddd444, coder/rework) -- proves the two windows stayed cleanly
    // apart rather than one bleeding into the other (see this function's
    // own header comment on the fixture's ORIGINAL, contaminated result).
    assertEq('e2e: seq2 input measured from the real miner', written.dispatches[1].input, 2);
    assertEq('e2e: seq2 output measured from the real miner', written.dispatches[1].output, 5);
    assertEq('e2e: seq2 cache_read measured from the real miner', written.dispatches[1].cache_read, 500);
    assertEq('e2e: seq2 cache_write measured from the real miner', written.dispatches[1].cache_write, 0);
    assertEq('e2e: seq2 tokens recomputed by the miner', written.dispatches[1].tokens, 507);
    assertEq('e2e: tokensUnavailable cleared on the repaired report', written.tokensUnavailable, null);
    assertEq('e2e: exactly one corrections[] entry appended', written.corrections.length, 1);
    assertTrue('e2e: corrections[] reason names the source session', written.corrections[0].reason.includes('session-fixture'));
    assertTrue('e2e: corrections[] reason names seq1 source agentId', written.corrections[0].reason.includes('aaa111'));
    assertTrue('e2e: corrections[] reason names seq2 source agentId', written.corrections[0].reason.includes('ddd444'));
  }

  assertFalse('e2e: does NOT write the legacy repo-root-relative .out.json', fs.existsSync(legacyOut));
  assertFalse('e2e: does NOT write the legacy repo-root-relative .log.json', fs.existsSync(legacyLog));
  const outMatch = /out=(.+)$/m.exec(r.stdout);
  assertTrue('e2e: stdout names the actual --out path used', Boolean(outMatch));
  if (outMatch) {
    const wroteOut = outMatch[1].trim();
    assertTrue('e2e: the reported --out path actually exists', fs.existsSync(wroteOut));
    assertTrue('e2e: the reported --out path is OUTSIDE the repository working tree', !isInside(REPO_ROOT, wroteOut));
    const wroteLog = path.join(path.dirname(wroteOut), 'apply-measured-token-splits.log.json');
    assertTrue('e2e: the sibling default --log path also exists', fs.existsSync(wroteLog));
    try { fs.rmSync(path.dirname(wroteOut), { recursive: true, force: true }); } catch (e) { /* best-effort */ }
  }

  // A second --write run against the NOW-CORRECT report must find nothing
  // left to do (already-correct, no redundant corrections[] entry) --
  // idempotency, proven against the real CLI, not merely asserted.
  state.putCount = 0;
  const r2 = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--target', '42', '--transcripts-dir', transcriptsDir, '--secrets-dir', secretsDir, '--write'],
    REPO_ROOT,
  );
  assertEq('e2e/idempotent: second --write run exits 0', r2.status, 0);
  assertEq('e2e/idempotent: no further PUT once already correct', state.putCount, 0);

  // --mark-unresolved CLI-level argument validation (agent-core Task #545):
  // both refusals fire during argument validation, BEFORE any GitLab call —
  // proven here by the fact neither one bumps state.putCount at all.
  state.putCount = 0;
  const rBadReason = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--target', '42', '--transcripts-dir', transcriptsDir, '--secrets-dir', secretsDir, '--mark-unresolved', '42=not-a-real-reason', '--write'],
    REPO_ROOT,
  );
  assertTrue('e2e/mark-unresolved: unknown reason value exits non-zero', rBadReason.status !== 0);
  assertTrue('e2e/mark-unresolved: unknown reason value names the closed set', rBadReason.stderr.includes("closed set"));
  assertEq('e2e/mark-unresolved: unknown reason value makes no GitLab call', state.putCount, 0);

  const rBadTarget = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--target', '42', '--transcripts-dir', transcriptsDir, '--secrets-dir', secretsDir, '--mark-unresolved', '999=attribution-unresolvable', '--write'],
    REPO_ROOT,
  );
  assertTrue('e2e/mark-unresolved: iid outside --target exits non-zero', rBadTarget.status !== 0);
  assertTrue('e2e/mark-unresolved: iid outside --target names the offending iid', rBadTarget.stderr.includes('#999'));
  assertEq('e2e/mark-unresolved: iid outside --target makes no GitLab call', state.putCount, 0);

  // --allow-overwrite CLI-level argument validation (agent-core Task #549):
  // an iid outside this run's own --target list refuses before any GitLab
  // call, the identical shape --mark-unresolved's own refusal above proves.
  state.putCount = 0;
  const rBadAllowOverwrite = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--target', '42', '--transcripts-dir', transcriptsDir, '--secrets-dir', secretsDir, '--allow-overwrite', '999', '--write'],
    REPO_ROOT,
  );
  assertTrue('e2e/allow-overwrite: iid outside --target exits non-zero', rBadAllowOverwrite.status !== 0);
  assertTrue('e2e/allow-overwrite: iid outside --target names the offending iid', rBadAllowOverwrite.stderr.includes('#999'));
  assertEq('e2e/allow-overwrite: iid outside --target makes no GitLab call', state.putCount, 0);

  await fake.close();
  try { fs.rmSync(secretsDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
}

// ===========================================================================
// OVERWRITE GUARD — CLI E2E (reviewer round 1, Task #549). The pure-function
// calls above already prove the math (checkGroupConservation) against the
// real #313/#320 numbers; this proves the GLUE those calls cannot reach: a
// real argv --allow-overwrite travelling all the way through resolveAllTargets
// and applyMeasuredSplitCorrection to an actual GitLab PUT, and its mirror --
// the IDENTICAL invocation withOUT the flag refusing whole and touching
// nothing. Reuses Task 42's own committed fixture (the only task iid the
// committed session transcript's notifications name) with seq1 seeded as an
// already-COMPLETE, deliberately STALE stored split, so the real miner's own
// output (measured directly by e2e() above: aaa111 -> 8/80/100/120/308)
// genuinely disagrees with it.
// ===========================================================================

async function e2eOverwrite() {
  const staleSeq1 = { input: 999, output: 999, cache_read: 999, cache_write: 999, cache_write_1h: 0, tokens: 3996 };
  const overwriteReport = baseReport({
    task: 42,
    dispatches: [
      Object.assign({ seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'fixture-model' }, started: '2026-08-22T09:00:00.000Z', ended: '2026-08-22T09:00:05.000Z' }, staleSeq1),
      Object.assign({ seq: 2, role: 'coder', kind: 'rework', model: { family: 'sonnet', id: 'fixture-model' }, started: '2026-08-22T09:10:00.000Z', ended: '2026-08-22T09:10:05.000Z' }, NULL_SPLIT),
    ],
  });

  const state = { notesByTask: new Map([[42, [{ id: 88, body: noteBody(overwriteReport) }]]]), putCount: 0, lastPutBody: null };
  const fake = await startFakeGitlab(state);
  const secretsDir = makeSecretsDir();
  const scratchOut = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-measured-overwrite-test-'));
  const outPathNoFlag = path.join(scratchOut, 'no-flag.out.json');

  // Mirror FIRST: the identical invocation withOUT --allow-overwrite must
  // refuse the WHOLE target and touch nothing -- proven against the actual
  // GitLab PUT count, not merely the exit code, and against the persisted
  // --out record naming the offending seq and its stored value.
  const rNoFlag = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--target', '42', '--transcripts-dir', transcriptsDir, '--secrets-dir', secretsDir, '--out', outPathNoFlag, '--write'],
    REPO_ROOT,
  );
  assertTrue('e2e/overwrite-guard: no --allow-overwrite exits non-zero', rNoFlag.status !== 0);
  assertEq('e2e/overwrite-guard: no --allow-overwrite makes no GitLab PUT at all', state.putCount, 0);
  const outNoFlag = JSON.parse(fs.readFileSync(outPathNoFlag, 'utf8'));
  const resultNoFlag = outNoFlag.results.find((r) => r.iid === 42);
  assertTrue('e2e/overwrite-guard: --out record names seq 1', Boolean(resultNoFlag) && resultNoFlag.reason.includes('seq 1'));
  assertTrue('e2e/overwrite-guard: --out record names the stored stale value', Boolean(resultNoFlag) && resultNoFlag.reason.includes('999'));
  assertTrue('e2e/overwrite-guard: --out record names the flag itself', Boolean(resultNoFlag) && resultNoFlag.reason.includes('--allow-overwrite'));
  const stillStale = extractReportFromBody(state.notesByTask.get(42)[0].body);
  assertEq('e2e/overwrite-guard: stored seq1 value genuinely untouched', stillStale.dispatches[0].input, 999);

  // Now WITH --allow-overwrite 42: the same target, the same stale entry --
  // the write must actually happen this time, travelling the real argv ->
  // resolveAllTargets -> applyMeasuredSplitCorrection -> persistReport path.
  const rWithFlag = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--target', '42', '--transcripts-dir', transcriptsDir, '--secrets-dir', secretsDir, '--allow-overwrite', '42', '--write'],
    REPO_ROOT,
  );
  assertEq('e2e/overwrite-guard: --allow-overwrite run exits 0', rWithFlag.status, 0);
  assertEq('e2e/overwrite-guard: --allow-overwrite makes exactly one PUT', state.putCount, 1);

  const writtenOverwrite = extractReportFromBody(state.lastPutBody);
  assertTrue('e2e/overwrite-guard: written report parses', writtenOverwrite !== null);
  if (writtenOverwrite) {
    assertEq('e2e/overwrite-guard: seq1 actually changed from the stale value', writtenOverwrite.dispatches[0].input, 8);
    assertEq('e2e/overwrite-guard: seq1 now holds the real miner output', writtenOverwrite.dispatches[0].tokens, 308);
    assertEq('e2e/overwrite-guard: seq2 still measured normally alongside it', writtenOverwrite.dispatches[1].tokens, 507);
    assertEq('e2e/overwrite-guard: exactly one corrections[] entry', writtenOverwrite.corrections.length, 1);
    assertTrue('e2e/overwrite-guard: corrections[] names the overwrite authorization', writtenOverwrite.corrections[0].reason.includes('--allow-overwrite authorization'));
    // seq1 has no sibling sharing its own agentId in this report (ddd444 is
    // a distinct agent for seq2) -- a solo overwritten entry can never sum
    // to anything but itself, so this specific real-CLI case is
    // deterministically NOT CONSERVING; asserted explicitly, not merely
    // "carries one of the two verdicts".
    assertTrue('e2e/overwrite-guard: corrections[] carries the NOT-CONSERVING verdict', writtenOverwrite.corrections[0].reason.includes('— NOT CONSERVING ('));
    assertFalse('e2e/overwrite-guard: corrections[] never claims CONSERVING here', writtenOverwrite.corrections[0].reason.includes('— CONSERVING ('));
  }

  // A THIRD run, back withOUT --allow-overwrite, against the NOW-CORRECT
  // report: seq1 is complete again, but now agrees with the miner -- the
  // overwrite gate never even engages (sameSplit short-circuits before
  // isCompleteSplit is ever consulted), so this succeeds with no flag at all.
  state.putCount = 0;
  const rAfterRepair = await runCli(
    ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--target', '42', '--transcripts-dir', transcriptsDir, '--secrets-dir', secretsDir, '--write'],
    REPO_ROOT,
  );
  assertEq('e2e/overwrite-guard: post-repair run exits 0 with no flag needed', rAfterRepair.status, 0);
  assertEq('e2e/overwrite-guard: post-repair run makes no further PUT (already correct)', state.putCount, 0);

  await fake.close();
  try { fs.rmSync(secretsDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
  try { fs.rmSync(scratchOut, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
}

e2e()
  .then(() => e2eOverwrite())
  .then(() => {
    if (failCount > 0) {
      process.stderr.write(failures.join('\n') + '\n');
      process.exit(1);
    }
    process.stdout.write('OK: all apply-measured-token-splits.cjs table-driven cases passed (pure functions incl. the joint nearest-start assignment + markUnresolvedReason merge/idempotency/conflict-refusal (Task #545) + the overwrite guard and its conservation check proven against the real #313/#320 shape, incl. resolveAllTargets\'s own phase1+phase2 allowOverwriteIids threading (Task #549) + CLI E2E via the real mine-dispatch-tokens.cjs (Task #542) + the overwrite guard\'s own authorized/refused/re-agreed CLI E2E (Task #549 reviewer round 1))\n');
  })
  .catch((e) => {
    process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    process.exit(1);
  });
EOF

node "$WORK_DIR/run.cjs" "$SCRIPT" "$TRANSCRIPTS_DIR"
