#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TRDIR-1 - a (task, seq) match spanning more than one transcripts directory is never trusted
#   REP-TRDIR-2 - a transcripts directory of another project is refused; each directory is verified alone
#   REP-TRDIR-3 - only web_url in an mcp-gitlab tool result counts as membership evidence
#   REP-TRDIR-4 - no evidence passes as unverified, and every directory is described VERIFIED or UNVERIFIED
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #601 (Issue #595): the SAME bare-Task-iid
# cross-project collision agent-core Task #600 measured and fixed in
# tools/lib/token-split-resolve.cjs (a Task iid is unique only WITHIN one
# GitLab project; this machine routinely holds transcripts for several
# projects whose numbering overlaps — agent-core Task #320 and
# kekrop-framework-back Task #320 both existed at once, measured live),
# reproduced against the two sibling local-transcript tools Task #601's own
# audit found carrying the identical hole and fixed the same way:
# tooling/apply-measured-token-splits.cjs (mergeWindowedContribution/
# classifyByWindow's own PHASE 1 windowed match, keyed by bare "<task>|<seq>")
# and tooling/restore-missing-dispatches.cjs (scanForMissingDispatches's own
# bare `d.task === <target>` match). Both now carry a PROJECT-DIRECTORY SPAN
# GUARD reusing agent-core Task #600's own rule verbatim: a match whose own
# candidates trace back to MORE THAN ONE distinct --transcripts-dir is never
# trusted — deferred/refused, never pooled or guessed through.
#
# SAME TWO-PROJECT-DIRECTORY COLLISION FIXTURE SHAPE as
# tests/mcp-gitlab-report-token-split-cross-project.test.sh (Task #600's own
# oracle) — reused rather than re-invented, per this Task's own "Done when":
# TWO local project directories ("projA", "projB"), each holding a session
# that dispatches the SAME Task iid, the SAME role ("coder"), a DIFFERENT
# agentId, and deliberately huge/distinguishable token numbers on the
# projB/decoy side. Unlike Task #600's own oracle (which exercises the LIVE
# report_finalize path via report-open/report-append-dispatch/report-finalize),
# this file exercises the two BATCH/CLI tools' own exported pure functions
# directly, real mining included (mine-dispatch-tokens.cjs is spawned for
# real against each fixture session) — no fake GitLab server needed for
# either tool's own new guard logic, which is exactly what this file pins.
#
# AGENT-CORE TASK #605 ADDENDUM (Issue #595): the PROJECT-DIRECTORY SPAN
# GUARD above only fires when candidates for ONE (task, seq)/iid trace back
# to MORE than one distinct --transcripts-dir — a SINGLE directory belonging
# wholly to a DIFFERENT GitLab project has span 1 and is never caught. The
# second half of this file pins tools/lib/transcripts-dir-project-check.cjs
# directly — the shared module all three token-split tools now call before
# ever scanning a --transcripts-dir — proving it: (a) accepts a directory
# whose own genuine GitLab MCP tool_result evidence matches --project; (b)
# refuses a directory whose own evidence names a DIFFERENT project, naming
# the mismatch; (c) treats a directory with NO such evidence as a pass, not
# proof (this module can only catch a directory red-handed, never warrant
# one it never heard from — see that module's own header); and (d) still
# permits the legitimate multi-directory merge backfill-dispatch-tokens.cjs
# exists to serve, when every directory's own evidence agrees with
# --project.
#
# Deliberately at the repository ROOT, outside every vendored layer —
# nothing here is added to .claude/instructions.yml and the drift manifest
# does not grow. Every other *.test.sh file in this family follows this
# same placement rule (see any sibling's own header) for the identical
# reason. Picked up by the shared mcp-gitlab-test CI job via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own.
#
# Usage: sh tests/mcp-gitlab-token-split-tools-cross-project.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
APPLY_SCRIPT="$REPO_ROOT/tooling/apply-measured-token-splits.cjs"
RESTORE_SCRIPT="$REPO_ROOT/tooling/restore-missing-dispatches.cjs"
MINE_SCRIPT="$REPO_ROOT/tooling/mine-dispatch-tokens.cjs"

[ -f "$APPLY_SCRIPT" ] || { echo "ERROR: script not found at $APPLY_SCRIPT" >&2; exit 1; }
[ -f "$RESTORE_SCRIPT" ] || { echo "ERROR: script not found at $RESTORE_SCRIPT" >&2; exit 1; }
[ -f "$MINE_SCRIPT" ] || { echo "ERROR: script not found at $MINE_SCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-token-split-tools-cross-project-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way this family's other runners are).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const fs = require('fs');
const path = require('path');

const applyScript = process.env.APPLY_SCRIPT;
const restoreScript = process.env.RESTORE_SCRIPT;
const workDir = process.env.WORK_DIR;

const applyMod = require(applyScript);
const restoreMod = require(restoreScript);
const checkMod = require(path.join(path.dirname(applyScript), 'mcp-gitlab', 'tools', 'lib', 'transcripts-dir-project-check.cjs'));

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertEq(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) fail(label, 'expected ' + e + ', got ' + a);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

// ---- synthetic TWO project directories -----------------------------------
// Same shape as tests/mcp-gitlab-report-token-split-cross-project.test.sh's
// own projA/projB fixture — reused rather than re-invented.
const projA = path.join(workDir, 'projA');
const projB = path.join(workDir, 'projB');
fs.mkdirSync(projA, { recursive: true });
fs.mkdirSync(projB, { recursive: true });

function writeSession(projDir, sessionName, agentId, taskIid, role, subject) {
  const sessionPath = path.join(projDir, sessionName + '.jsonl');
  const line = {
    parentUuid: 'p1',
    isSidechain: false,
    type: 'user',
    message: {
      role: 'user',
      content:
        '<task-notification>\n<task-id>' + agentId + '</task-id>\n<tool-use-id>toolu_x</tool-use-id>\n' +
        '<status>completed</status>\n<summary>Agent "' + role + ' · #' + taskIid + ' · ' + subject +
        '" finished</summary>\n<note>fixture note</note>\n</task-notification>',
    },
    uuid: 'u1',
    timestamp: '2026-09-11T08:55:00.000Z',
    sessionId: sessionName,
  };
  fs.writeFileSync(sessionPath, JSON.stringify(line) + '\n', 'utf8');
  return sessionPath;
}

function writeSubagentTranscript(projDir, sessionName, agentId, messages) {
  const dir = path.join(projDir, sessionName, 'subagents');
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, 'agent-' + agentId + '.jsonl');
  const lines = messages.map((m) =>
    JSON.stringify({
      parentUuid: 'x',
      isSidechain: true,
      agentId,
      message: {
        model: 'claude-sonnet-5',
        id: m.id,
        type: 'message',
        role: 'assistant',
        content: [],
        usage: {
          input_tokens: m.usage.input,
          output_tokens: m.usage.output,
          cache_read_input_tokens: m.usage.cache_read,
          cache_creation_input_tokens: m.usage.cache_write,
          cache_creation: { ephemeral_1h_input_tokens: m.usage.cache_write_1h || 0 },
        },
      },
      timestamp: m.ts,
    }),
  );
  fs.writeFileSync(filePath, lines.join('\n') + '\n', 'utf8');
}

const TASK_IID = 9001;
const WINDOW_STARTED = '2026-09-11T09:00:00.000Z';
const WINDOW_ENDED = '2026-09-11T09:10:00.000Z';

// projA: the REAL dispatch — its own agentId, small/plain numbers.
const realAgentId = 'realagent-601';
const realSession = 'session-601-real';
writeSession(projA, realSession, realAgentId, TASK_IID, 'coder', 'real dispatch');
const realUsage = { input: 3, output: 4, cache_read: 5, cache_write: 6, cache_write_1h: 0 };
writeSubagentTranscript(projA, realSession, realAgentId, [{ id: 'm1', ts: '2026-09-11T09:00:05.000Z', usage: realUsage }]);

// projB: a FOREIGN local project directory dispatching the IDENTICAL Task
// iid, the IDENTICAL role, its own DIFFERENT agentId, deliberately huge,
// unmistakable numbers.
const decoyAgentId = 'decoyagent-601';
const decoySession = 'session-601-decoy';
writeSession(projB, decoySession, decoyAgentId, TASK_IID, 'coder', 'foreign dispatch, same iid+role');
const decoyUsage = { input: 111111, output: 222222, cache_read: 333333, cache_write: 444444, cache_write_1h: 0 };
writeSubagentTranscript(projB, decoySession, decoyAgentId, [{ id: 'd1', ts: '2026-09-11T09:00:03.000Z', usage: decoyUsage }]);

// ===========================================================================
// restore-missing-dispatches.cjs — scanForMissingDispatches + candidateProjectDirs
// ===========================================================================

const targetIids = new Set([TASK_IID]);
const scanResult = restoreMod.scanForMissingDispatches([projA, projB], targetIids);
const candidates = scanResult.byIid.get(TASK_IID) || [];
assertEq('restore/candidates-found-both-dirs', candidates.length, 2);

const spanningDirs = restoreMod.candidateProjectDirs(candidates);
assertEq('restore/span-guard-detects-two-directories', spanningDirs.size, 2);
assertTrue(
  'restore/span-guard-names-both-directories',
  spanningDirs.has(projA) && spanningDirs.has(projB),
  'expected both projA and projB in the span set, got ' + JSON.stringify([...spanningDirs]),
);

// Single-directory case (projA alone) stays a normal, trustable candidate
// set — the guard must never fire on the ordinary, non-colliding shape.
const scanSingle = restoreMod.scanForMissingDispatches([projA], targetIids);
const candidatesSingle = scanSingle.byIid.get(TASK_IID) || [];
assertEq('restore/single-dir-one-candidate', candidatesSingle.length, 1);
assertEq('restore/single-dir-span-is-one', restoreMod.candidateProjectDirs(candidatesSingle).size, 1);

// The foreign project's own huge numbers must never appear anywhere in the
// real dispatch's own candidate — sanity check the fixture itself is wired
// the way this test's own header claims.
const realCandidate = candidates.find((c) => c.agentId === realAgentId);
assertTrue('restore/fixture-real-candidate-present', Boolean(realCandidate), JSON.stringify(candidates));
if (realCandidate) {
  assertEq('restore/fixture-real-candidate-input', realCandidate.input, realUsage.input);
}

// ===========================================================================
// apply-measured-token-splits.cjs — mergeWindowedContribution + classifyByWindow
// ===========================================================================

const report = {
  dispatches: [
    { seq: 1, role: 'coder', kind: 'initial', started: WINDOW_STARTED, ended: WINDOW_ENDED, input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null },
  ],
};
const windows = { seq: 1, role: 'coder', kind: 'initial', started: WINDOW_STARTED, ended: WINDOW_ENDED, excluded: false };
const windowsFileObj = { [String(TASK_IID)]: [windows] };
const windowsFilePath = path.join(workDir, 'windows-file.json');
fs.writeFileSync(windowsFilePath, JSON.stringify(windowsFileObj), 'utf8');

function runMineAll(sessionPath) {
  const { spawnSync } = require('child_process');
  const r = spawnSync(process.execPath, [process.env.MINE_SCRIPT, '--session', sessionPath, '--all', '--windows-file', windowsFilePath], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error('mine-dispatch-tokens.cjs failed: ' + r.stderr);
  return JSON.parse(r.stdout);
}

const minedA = runMineAll(path.join(projA, realSession + '.jsonl'));
const minedB = runMineAll(path.join(projB, decoySession + '.jsonl'));

// Both sessions' own windowed contribution for seq 1 pooled together, TAGGED
// with their own distinct transcriptsDir — the exact shape scanTranscripts()
// builds in the real CLI loop.
const pooledMap = new Map();
for (const w of minedA.windowed || []) applyMod.mergeWindowedContribution(pooledMap, w, realSession, projA);
for (const w of minedB.windowed || []) applyMod.mergeWindowedContribution(pooledMap, w, decoySession, projB);
applyMod.finalizeWindowedMap(pooledMap);

const pooledAcc = pooledMap.get(TASK_IID + '|1');
assertTrue('apply/pooled-key-exists', Boolean(pooledAcc), JSON.stringify([...pooledMap.keys()]));
if (pooledAcc) {
  assertEq('apply/span-guard-detects-two-directories', applyMod.distinctProjectDirsForWindowed(pooledAcc).size, 2);
}

const { bySeq: pooledBySeq, pending: pooledPending } = applyMod.classifyByWindow(report, TASK_IID, pooledMap, false);
assertEq('apply/pooled-entry-not-finalized', pooledBySeq.size, 0);
assertEq('apply/pooled-entry-deferred-to-pending', pooledPending.length, 1);

// Single-directory case (projA's own contribution alone) DOES finalize, with
// the REAL measured values — the guard must never fire on the ordinary,
// non-colliding shape, and the foreign project's numbers must never leak in.
const singleMap = new Map();
for (const w of minedA.windowed || []) applyMod.mergeWindowedContribution(singleMap, w, realSession, projA);
applyMod.finalizeWindowedMap(singleMap);
const { bySeq: singleBySeq, pending: singlePending } = applyMod.classifyByWindow(report, TASK_IID, singleMap, false);
assertEq('apply/single-dir-entry-finalized', singleBySeq.size, 1);
assertEq('apply/single-dir-entry-no-pending', singlePending.length, 0);
const decision = singleBySeq.get(1);
if (decision && decision.status === 'toWrite') {
  assertEq('apply/single-dir-values-are-real-not-decoy', decision.values.input, realUsage.input);
  assertTrue(
    'apply/single-dir-decoy-numbers-absent',
    decision.values.input !== decoyUsage.input && decision.values.cache_read !== decoyUsage.cache_read,
    'the decoy project\'s own numbers must never appear: ' + JSON.stringify(decision.values),
  );
} else {
  fail('apply/single-dir-decision-shape', 'expected status toWrite, got ' + JSON.stringify(decision));
}

// ===========================================================================
// tools/lib/transcripts-dir-project-check.cjs — agent-core Task #605
// ===========================================================================

const REAL_PROJECT_WEB_URL = 'http://127.0.0.1:8929/kekrop-lab/real-project';
const FOREIGN_PROJECT_WEB_URL = 'http://127.0.0.1:8929/kekrop-lab/other-project';

// --- projectPrefixFromResourceWebUrl -------------------------------------
assertEq(
  'check/prefix-from-resource-url',
  checkMod.projectPrefixFromResourceWebUrl('http://h/g/p/-/merge_requests/6'),
  'http://h/g/p',
);
assertEq(
  'check/prefix-null-for-a-projects-own-web_url-no-dash-marker',
  checkMod.projectPrefixFromResourceWebUrl('http://h/g/p'),
  null,
);
assertEq(
  'check/prefix-null-for-a-user-profile-web_url',
  checkMod.projectPrefixFromResourceWebUrl('http://h/some-username'),
  null,
);
assertEq('check/prefix-null-for-non-string', checkMod.projectPrefixFromResourceWebUrl(null), null);

// --- toolResultText: both real content shapes ------------------------------
assertEq('check/tool-result-text-plain-string', checkMod.toolResultText('plain text result'), 'plain text result');
assertEq(
  'check/tool-result-text-block-array',
  checkMod.toolResultText([{ type: 'text', text: '{"web_url":"http://h/g/p/-/pipelines/1"}' }]),
  '{"web_url":"http://h/g/p/-/pipelines/1"}',
);
assertEq('check/tool-result-text-unrecognized-shape', checkMod.toolResultText(42), '');

// --- fixture builders -------------------------------------------------------
// Writes a genuine `tool_use` line (default name `mcp__mcp-gitlab-coder__
// mr_get`) FOLLOWED by its own correlated `tool_result` line carrying
// `webUrls` — the real two-line shape a genuine MCP call produces.
// `opts.toolName: null` omits the `tool_use` line entirely (an ORPHAN
// tool_result, correlating to nothing); `opts.toolName: '<name>'` names a
// NON-mcp-gitlab tool (e.g. 'Read') to prove a correlated-but-wrong-tool
// result is still never treated as evidence.
function writeToolResultSession(dir, sessionName, webUrls, opts) {
  fs.mkdirSync(dir, { recursive: true });
  opts = opts || {};
  const toolUseId = 'toolu_check';
  const toolName = opts.toolName === undefined ? 'mcp__mcp-gitlab-coder__mr_get' : opts.toolName;
  const blocks = webUrls.map((u) => ({ type: 'text', text: JSON.stringify({ id: 1, iid: 1, web_url: u }) }));
  const lines = [];
  if (toolName !== null) {
    lines.push({
      parentUuid: 'p0',
      isSidechain: false,
      type: 'assistant',
      message: { role: 'assistant', content: [{ type: 'tool_use', id: toolUseId, name: toolName, input: {} }] },
      uuid: 'u0',
      timestamp: '2026-09-11T08:59:59.000Z',
      sessionId: sessionName,
    });
  }
  lines.push({
    parentUuid: 'p1',
    isSidechain: false,
    type: 'user',
    message: {
      role: 'user',
      content: [{ tool_use_id: toolUseId, type: 'tool_result', content: blocks }],
    },
    uuid: 'u1',
    timestamp: '2026-09-11T09:00:00.000Z',
    sessionId: sessionName,
  });
  const text = lines.map((l) => JSON.stringify(l)).join('\n') + '\n';
  fs.writeFileSync(path.join(dir, sessionName + '.jsonl'), text, 'utf8');
  if (opts.inSubagent) {
    const subDir = path.join(dir, sessionName, 'subagents');
    fs.mkdirSync(subDir, { recursive: true });
    fs.writeFileSync(path.join(subDir, 'agent-check1.jsonl'), text, 'utf8');
  }
}

function writeEmptySession(dir, sessionName) {
  fs.mkdirSync(dir, { recursive: true });
  const line = {
    parentUuid: 'p1',
    isSidechain: false,
    type: 'user',
    message: { role: 'user', content: [{ tool_use_id: 'toolu_x', type: 'tool_result', content: 'no web_url here at all' }] },
    uuid: 'u1',
    timestamp: '2026-09-11T09:00:00.000Z',
    sessionId: sessionName,
  };
  fs.writeFileSync(path.join(dir, sessionName + '.jsonl'), JSON.stringify(line) + '\n', 'utf8');
}

const dirMatching = path.join(workDir, 'check-dir-matching');
writeToolResultSession(dirMatching, 'session-match', [REAL_PROJECT_WEB_URL + '/-/merge_requests/1']);

const dirForeign = path.join(workDir, 'check-dir-foreign');
writeToolResultSession(dirForeign, 'session-foreign', [FOREIGN_PROJECT_WEB_URL + '/-/pipelines/9']);

const dirNoEvidence = path.join(workDir, 'check-dir-no-evidence');
writeEmptySession(dirNoEvidence, 'session-empty');

const dirMatchingSubagent = path.join(workDir, 'check-dir-matching-subagent');
writeToolResultSession(dirMatchingSubagent, 'session-sub', [], {}); // top-level session carries no evidence
fs.mkdirSync(path.join(dirMatchingSubagent, 'session-sub', 'subagents'), { recursive: true });
writeToolResultSession(
  path.join(dirMatchingSubagent, 'session-sub', 'subagents'),
  'agent-checksub1',
  [REAL_PROJECT_WEB_URL + '/-/jobs/5'],
);

// --- verifyTranscriptsDirBelongsToProject: one directory at a time ---------
const matchResult = checkMod.verifyTranscriptsDirBelongsToProject(dirMatching, REAL_PROJECT_WEB_URL);
assertTrue('check/matching-dir-passes', matchResult.ok, JSON.stringify(matchResult));
if (matchResult.ok) assertEq('check/matching-dir-evidence-count', matchResult.evidenceCount, 1);

const foreignResult = checkMod.verifyTranscriptsDirBelongsToProject(dirForeign, REAL_PROJECT_WEB_URL);
assertTrue('check/foreign-dir-fails', foreignResult.ok === false, JSON.stringify(foreignResult));
if (!foreignResult.ok) {
  assertEq('check/foreign-dir-names-the-foreign-prefix', foreignResult.foreignPrefix, FOREIGN_PROJECT_WEB_URL);
  assertEq('check/foreign-dir-names-the-full-evidence-url', foreignResult.foreignUrl, FOREIGN_PROJECT_WEB_URL + '/-/pipelines/9');
}

const noEvidenceResult = checkMod.verifyTranscriptsDirBelongsToProject(dirNoEvidence, REAL_PROJECT_WEB_URL);
assertTrue('check/no-evidence-dir-is-a-pass-not-proof', noEvidenceResult.ok, JSON.stringify(noEvidenceResult));
if (noEvidenceResult.ok) assertEq('check/no-evidence-dir-evidence-count-is-zero', noEvidenceResult.evidenceCount, 0);

// A sub-agent transcript's own evidence counts exactly like the top-level
// session's own would — a dispatched role's MCP calls live only there.
const subagentResult = checkMod.verifyTranscriptsDirBelongsToProject(dirMatchingSubagent, REAL_PROJECT_WEB_URL);
assertTrue('check/subagent-evidence-counts-too', subagentResult.ok, JSON.stringify(subagentResult));
if (subagentResult.ok) assertEq('check/subagent-evidence-count', subagentResult.evidenceCount, 1);

// --- reviewer round 1 (MR !647), Major finding: a tool_result is only
// evidence when correlated back to a genuine mcp-gitlab tool_use --------

// buildToolUseIndex(): the tool_use_id -> name join itself, pure.
const idxDir = path.join(workDir, 'check-dir-index-only');
writeToolResultSession(idxDir, 'session-index', [REAL_PROJECT_WEB_URL + '/-/merge_requests/2']);
const idx = checkMod.buildToolUseIndex(path.join(idxDir, 'session-index.jsonl'));
assertEq('check/tool-use-index-resolves-the-real-name', idx.get('toolu_check'), 'mcp__mcp-gitlab-coder__mr_get');

// An UNCORRELATED tool_result (no preceding tool_use line at all) quoting a
// FOREIGN web_url must NOT be treated as evidence -- it must neither refuse
// the directory nor count toward evidenceCount, exactly like a directory
// with no web_url-shaped text anywhere.
const dirOrphanForeign = path.join(workDir, 'check-dir-orphan-foreign');
writeToolResultSession(dirOrphanForeign, 'session-orphan', [FOREIGN_PROJECT_WEB_URL + '/-/pipelines/99'], { toolName: null });
const orphanResult = checkMod.verifyTranscriptsDirBelongsToProject(dirOrphanForeign, REAL_PROJECT_WEB_URL);
assertTrue('check/orphan-tool-result-never-refuses', orphanResult.ok, JSON.stringify(orphanResult));
if (orphanResult.ok) assertEq('check/orphan-tool-result-contributes-no-evidence', orphanResult.evidenceCount, 0);

// A tool_result CORRELATED to a genuine tool_use, but a NON-mcp-gitlab one
// (e.g. Read echoing a doc/fixture that quotes a FOREIGN web_url) must be
// treated identically -- never evidence, never a refusal. This is the exact
// false-positive shape named in the reviewer finding: a Read result
// quoting a foreign web_url must not manufacture a mismatch.
const dirReadForeign = path.join(workDir, 'check-dir-read-foreign');
writeToolResultSession(dirReadForeign, 'session-read', [FOREIGN_PROJECT_WEB_URL + '/-/merge_requests/3'], { toolName: 'Read' });
const readResult = checkMod.verifyTranscriptsDirBelongsToProject(dirReadForeign, REAL_PROJECT_WEB_URL);
assertTrue('check/non-mcp-tool-result-never-refuses', readResult.ok, JSON.stringify(readResult));
if (readResult.ok) assertEq('check/non-mcp-tool-result-contributes-no-evidence', readResult.evidenceCount, 0);

// And the SAME non-mcp-tool text can never manufacture a false PASS either:
// a Read result quoting THIS project's own web_url contributes no evidence
// (evidenceCount stays 0), it is never counted toward a "verified" total.
const dirReadMatching = path.join(workDir, 'check-dir-read-matching');
writeToolResultSession(dirReadMatching, 'session-read-match', [REAL_PROJECT_WEB_URL + '/-/merge_requests/4'], { toolName: 'Read' });
const readMatchResult = checkMod.verifyTranscriptsDirBelongsToProject(dirReadMatching, REAL_PROJECT_WEB_URL);
assertTrue('check/non-mcp-tool-result-matching-text-still-uncounted', readMatchResult.ok, JSON.stringify(readMatchResult));
if (readMatchResult.ok) assertEq('check/non-mcp-tool-result-matching-text-evidence-count-zero', readMatchResult.evidenceCount, 0);

// --- verifyTranscriptsDirsBelongToProject: the legitimate multi-directory
// merge (backfill-dispatch-tokens.cjs's own documented purpose) must still
// pass when every directory's own evidence agrees with --project. ---------
const dirMatchingTwo = path.join(workDir, 'check-dir-matching-two');
writeToolResultSession(dirMatchingTwo, 'session-match-two', [REAL_PROJECT_WEB_URL + '/-/milestones/3']);
const multiOk = checkMod.verifyTranscriptsDirsBelongToProject([dirMatching, dirMatchingTwo], REAL_PROJECT_WEB_URL);
assertTrue('check/multi-dir-legitimate-merge-passes', multiOk.ok, JSON.stringify(multiOk));

// One matching directory alongside one foreign directory: refused, naming
// the FOREIGN one specifically — never silently pooled, and the matching
// directory's own evidence is never what gets blamed.
const multiMismatch = checkMod.verifyTranscriptsDirsBelongToProject([dirMatching, dirForeign], REAL_PROJECT_WEB_URL);
assertTrue('check/multi-dir-one-foreign-fails', multiMismatch.ok === false, JSON.stringify(multiMismatch));
if (!multiMismatch.ok) {
  assertEq('check/multi-dir-names-the-offending-directory', multiMismatch.dir, dirForeign);
}

// --- describeTranscriptsDirEvidence: Blocker 1, reviewer round 1 (MR !647)
// -- a zero-evidence directory must never print identically to a genuinely
// verified one. -------------------------------------------------------------
const describedMixed = checkMod.describeTranscriptsDirEvidence({
  [dirMatching]: 1,
  [dirNoEvidence]: 0,
});
assertTrue(
  'check/describe-verified-directory-says-VERIFIED',
  describedMixed.some((l) => l.startsWith('VERIFIED:') && l.includes(dirMatching)),
  JSON.stringify(describedMixed),
);
assertTrue(
  'check/describe-zero-evidence-directory-says-UNVERIFIED',
  describedMixed.some((l) => l.includes(dirNoEvidence) && l.includes('UNVERIFIED')),
  JSON.stringify(describedMixed),
);
assertTrue(
  'check/describe-verified-and-unverified-lines-are-distinct',
  describedMixed[0] !== describedMixed[1],
  JSON.stringify(describedMixed),
);

if (failCount > 0) {
  process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
  process.exitCode = 1;
} else {
  process.stdout.write(
    'OK: all mcp-gitlab-token-split-tools-cross-project.test.sh cases passed (both ' +
      'apply-measured-token-splits.cjs\'s classifyByWindow and restore-missing-dispatches.cjs\'s ' +
      'scanForMissingDispatches/candidateProjectDirs refuse to pool two distinct local project ' +
      'directories\' own candidates for the identical Task iid+role, deferring/refusing rather than ' +
      'silently merging a foreign project\'s numbers in, while a genuine single-directory match still ' +
      'resolves normally with the real measured values, PLUS tools/lib/transcripts-dir-project-check.cjs ' +
      '(agent-core Task #605) rejects a SINGLE directory whose own genuine GitLab MCP tool_result evidence ' +
      'names a DIFFERENT project -- top-level session or sub-agent transcript alike -- treats a directory ' +
      'with no such evidence as a pass rather than proof, and still permits a legitimate multi-directory ' +
      'merge when every directory\'s own evidence agrees with --project)\n',
  );
}
NODE_EOF

APPLY_SCRIPT="$APPLY_SCRIPT" RESTORE_SCRIPT="$RESTORE_SCRIPT" MINE_SCRIPT="$MINE_SCRIPT" WORK_DIR="$WORK_DIR" node "$RUNNER"
