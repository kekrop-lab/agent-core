#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/restore-missing-dispatches.cjs (agent-core
# Task #544 rework r1, Issue #537's "27 Tasks that shipped commits but
# recorded no dispatches at all"). Pure-function cases for the two halves
# (RESTORE: deriveModelFromRawId/readFirstModelId/buildRestoredDispatches;
# MARK-UNAVAILABLE: exercised through validateDispatchesUnavailable directly,
# already covered by tests/mcp-gitlab-report.test.sh's own report-schema
# suite -- not re-tested here), then a CLI E2E against the SAME committed
# tests/fixtures/mine-dispatch-tokens/session-fixture this repository's own
# apply-measured-token-splits test already reuses (never a second fixture
# for the identical transcript shape) and a fake GitLab HTTP server, proving
# both modes end to end: RESTORE actually appends brand-new dispatches[]
# entries to a report that had none, MARK-UNAVAILABLE actually writes the new
# schema field, and neither mode is ever a silent fallback for the other.
#
# Task #544 rework r2 adds scanForMissingDispatches() coverage for the
# defect the first live --write run exposed: a session with no sibling
# subagents/ directory (the ordinary shape of a session that dispatched no
# sub-agent) must contribute zero dispatches and let the scan continue, the
# identical tolerance backfill-dispatch-tokens.cjs's own mineSession()
# already applies -- plus a companion case proving a GENUINE mining failure
# (mine-dispatch-tokens.cjs exiting non-zero for any other reason) still
# aborts the whole run, so the fix is never a blanket try/catch.
#
# Usage: sh tests/mcp-gitlab-restore-missing-dispatches.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/restore-missing-dispatches.cjs"
FIXTURE_DIR="$SCRIPT_DIR/fixtures/mine-dispatch-tokens"

[ -f "$SCRIPT" ] || { echo "ERROR: script not found at $SCRIPT" >&2; exit 1; }
[ -f "$FIXTURE_DIR/session-fixture.jsonl" ] || { echo "ERROR: fixture session transcript not found at $FIXTURE_DIR/session-fixture.jsonl" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/restore-missing-dispatches-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# A private copy of the shared fixture in its OWN scratch transcripts
# directory -- same discipline tests/mcp-gitlab-apply-measured-token-splits.test.sh
# already uses, never the shared directory itself.
TRANSCRIPTS_DIR="$WORK_DIR/transcripts"
mkdir -p "$TRANSCRIPTS_DIR"
cp "$FIXTURE_DIR/session-fixture.jsonl" "$TRANSCRIPTS_DIR/"
cp -r "$FIXTURE_DIR/session-fixture" "$TRANSCRIPTS_DIR/"

# A session with NO sibling <session-id>/subagents/ directory at all -- the
# ordinary shape of a session that never dispatched a sub-agent (Task #544
# rework r2). Its own notification content does not matter; the point is
# that scanForMissingDispatches() must never even try to mine it, must count
# it as skipped, and must not abort the run.
NO_SUBAGENTS_DIR="$WORK_DIR/transcripts-no-subagents"
mkdir -p "$NO_SUBAGENTS_DIR"
cat > "$NO_SUBAGENTS_DIR/session-nosub.jsonl" <<'EOS'
{"parentUuid":"p1","isSidechain":false,"type":"user","message":{"role":"user","content":"<task-notification>\n<task-id>xyz001</task-id>\n<tool-use-id>toolu_x</tool-use-id>\n<status>completed</status>\n<summary>Agent \"coder · #8888 · nosub test\" finished</summary>\n<note>fixture note</note>\n</task-notification>"},"uuid":"u1","timestamp":"2026-08-22T09:00:00.000Z","sessionId":"session-nosub"}
EOS

# A session whose sibling subagents/ directory DOES exist, but whose own
# attributed agent transcript is (deliberately, for this test only) a
# DIRECTORY rather than a file -- forces mine-dispatch-tokens.cjs's own
# mineUsage() to hit an EISDIR read failure and exit non-zero, so a GENUINE
# mining failure (as opposed to the ordinary "no subagents/ at all" case
# above) can be proven to still abort the run, never silently swallowed.
MINING_FAILURE_DIR="$WORK_DIR/transcripts-mining-failure"
mkdir -p "$MINING_FAILURE_DIR"
cat > "$MINING_FAILURE_DIR/session-fail.jsonl" <<'EOS'
{"parentUuid":"p1","isSidechain":false,"type":"user","message":{"role":"user","content":"<task-notification>\n<task-id>zzz1</task-id>\n<tool-use-id>toolu_x</tool-use-id>\n<status>completed</status>\n<summary>Agent \"coder · #7777 · fail test\" finished</summary>\n<note>fixture note</note>\n</task-notification>"},"uuid":"u1","timestamp":"2026-08-22T09:00:00.000Z","sessionId":"session-fail"}
EOS
mkdir -p "$MINING_FAILURE_DIR/session-fail/subagents/agent-zzz1.jsonl"

# A wholly-foreign local project directory (agent-core Task #605, Issue
# #595): its own session carries a genuine, plausible attributed dispatch
# for a Task iid this test's own e2e restores below (so a run that skipped
# the new PROJECT-DIRECTORY MEMBERSHIP CHECK would silently accept it), PLUS
# a genuine GitLab MCP tool_result carrying a DIFFERENT project's own
# web_url -- exactly the evidence tools/lib/transcripts-dir-project-check.cjs
# looks for. Proves the new check is the thing rejecting it, not a
# coincidental absence of any candidate.
FOREIGN_DIR="$WORK_DIR/transcripts-foreign"
mkdir -p "$FOREIGN_DIR/session-foreign/subagents"
cat > "$FOREIGN_DIR/session-foreign.jsonl" <<'EOS'
{"parentUuid":"p1","isSidechain":false,"type":"user","message":{"role":"user","content":"<task-notification>\n<task-id>foreign007</task-id>\n<tool-use-id>toolu_x</tool-use-id>\n<status>completed</status>\n<summary>Agent \"coder · #7000 · foreign dispatch, would-be plausible\" finished</summary>\n<note>fixture note</note>\n</task-notification>"},"uuid":"u1","timestamp":"2026-09-11T09:00:00.000Z","sessionId":"session-foreign"}
{"parentUuid":"u1","isSidechain":false,"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_y","name":"mcp__mcp-gitlab-coder__mr_get","input":{}}]},"uuid":"u1b","timestamp":"2026-09-11T09:00:00.700Z","sessionId":"session-foreign"}
{"parentUuid":"u1b","isSidechain":false,"type":"user","message":{"role":"user","content":[{"tool_use_id":"toolu_y","type":"tool_result","content":[{"type":"text","text":"{\"id\":999,\"iid\":999,\"web_url\":\"http://127.0.0.1:1/kekrop-lab/other-project/-/merge_requests/999\"}"}]}]},"uuid":"u2","timestamp":"2026-09-11T09:00:01.000Z","sessionId":"session-foreign"}
EOS
cat > "$FOREIGN_DIR/session-foreign/subagents/agent-foreign007.jsonl" <<'EOS'
{"parentUuid":"x","isSidechain":true,"agentId":"foreign007","message":{"model":"claude-sonnet-5","id":"m-foreign-1","type":"message","role":"assistant","content":[],"usage":{"input_tokens":3,"output_tokens":4,"cache_read_input_tokens":5,"cache_creation_input_tokens":6,"cache_creation":{"ephemeral_1h_input_tokens":0}}},"timestamp":"2026-09-11T09:00:00.500Z"}
EOS

cat > "$WORK_DIR/run.cjs" <<'EOF'
const path = require('path');
const fs = require('fs');
const os = require('os');
const http = require('http');
const { spawn } = require('child_process');
const script = process.argv[2];
const transcriptsDir = process.argv[3];
const noSubagentsDir = process.argv[4];
const miningFailureDir = process.argv[5];
const foreignDir = process.argv[6];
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

// --- deriveModelFromRawId ---
assertEq('deriveModelFromRawId/sonnet', mod.deriveModelFromRawId('claude-sonnet-5'), { family: 'sonnet', id: 'claude-sonnet-5' });
assertEq('deriveModelFromRawId/opus', mod.deriveModelFromRawId('claude-opus-5'), { family: 'opus', id: 'claude-opus-5' });
assertEq('deriveModelFromRawId/unrecognized-family-is-null', mod.deriveModelFromRawId('some-future-model-9'), null);
assertEq('deriveModelFromRawId/null-input-is-null', mod.deriveModelFromRawId(null), null);
assertEq('deriveModelFromRawId/empty-string-is-null', mod.deriveModelFromRawId(''), null);

// --- readFirstModelId / subagentTranscriptPath, against the real fixture ---
const aaa111Path = mod.subagentTranscriptPath(path.join(transcriptsDir, 'session-fixture.jsonl'), 'aaa111');
assertTrue('subagentTranscriptPath/points-at-real-fixture-file', fs.existsSync(aaa111Path));
assertEq('readFirstModelId/reads-real-fixture-model', mod.readFirstModelId(aaa111Path), 'claude-sonnet-5');
assertEq('readFirstModelId/missing-file-is-null', mod.readFirstModelId(path.join(transcriptsDir, 'session-fixture', 'subagents', 'agent-does-not-exist.jsonl')), null);

// --- buildRestoredDispatches: pure, hand-built candidates (no subprocess) ---
const FULL_SPLIT = { input: 10, output: 20, cache_read: 30, cache_write: 40, cache_write_1h: 5, tokens: 100 };
const fixtureSessionPath = path.join(transcriptsDir, 'session-fixture.jsonl');
function candidate(overrides) {
  return Object.assign(
    { sessionPath: fixtureSessionPath, agentId: 'aaa111', role: 'coder', kind: 'initial', subject: 's', started: '2026-01-01T00:00:00.000Z', ended: '2026-01-01T00:01:00.000Z' },
    FULL_SPLIT,
    overrides,
  );
}

// Ordering: two candidates out of chronological order in the input array
// must come back seq-numbered by "started", never by array order.
const outOfOrder = [
  candidate({ agentId: 'aaa111', role: 'reviewer', kind: 'initial', started: '2026-01-01T00:10:00.000Z', ended: '2026-01-01T00:11:00.000Z' }),
  candidate({ agentId: 'aaa111', role: 'coder', kind: 'initial', started: '2026-01-01T00:00:00.000Z', ended: '2026-01-01T00:01:00.000Z' }),
];
const builtOrdered = mod.buildRestoredDispatches(outOfOrder);
assertTrue('buildRestoredDispatches/ordering-succeeds', builtOrdered.ok);
if (builtOrdered.ok) {
  assertEq('buildRestoredDispatches/seq1-is-the-earlier-started-one', builtOrdered.dispatches[0].role, 'coder');
  assertEq('buildRestoredDispatches/seq1-number', builtOrdered.dispatches[0].seq, 1);
  assertEq('buildRestoredDispatches/seq2-is-the-later-started-one', builtOrdered.dispatches[1].role, 'reviewer');
  assertEq('buildRestoredDispatches/seq2-number', builtOrdered.dispatches[1].seq, 2);
  assertEq('buildRestoredDispatches/model-resolved-from-real-fixture-transcript', builtOrdered.dispatches[0].model, { family: 'sonnet', id: 'claude-sonnet-5' });
}

// Model unresolvable: a candidate whose own agentId's sub-agent transcript
// carries no recognizable model family fails the WHOLE target closed --
// never a partial dispatches[] with one entry missing its model.
const unresolvableModel = [candidate({ agentId: 'does-not-exist-in-fixture' })];
const builtUnresolvable = mod.buildRestoredDispatches(unresolvableModel);
assertFalse('buildRestoredDispatches/unresolvable-model-fails-closed', builtUnresolvable.ok);
assertTrue('buildRestoredDispatches/unresolvable-model-reason-names-it', builtUnresolvable.reason.includes('could not resolve a recognized model family'));

// Invariant failure: tokens != input+output+cache_read+cache_write fails
// closed the same way, never silently recomputed or dropped.
const badInvariant = [candidate({ tokens: 999999 })];
const builtBadInvariant = mod.buildRestoredDispatches(badInvariant);
assertFalse('buildRestoredDispatches/invariant-failure-fails-closed', builtBadInvariant.ok);
assertTrue('buildRestoredDispatches/invariant-failure-reason-names-it', builtBadInvariant.reason.includes('invariant check'));

// --- scanForMissingDispatches: real mine-dispatch-tokens.cjs subprocess against the shared fixture ---
const scanned = mod.scanForMissingDispatches([transcriptsDir], new Set([42, 77, 12345]));
assertEq('scanForMissingDispatches/sessions-scanned', scanned.sessionsScanned, 1);
assertEq('scanForMissingDispatches/task42-three-dispatches', (scanned.byIid.get(42) || []).length, 3);
assertEq('scanForMissingDispatches/task77-one-dispatch', (scanned.byIid.get(77) || []).length, 1);
assertFalse('scanForMissingDispatches/task-not-in-fixture-absent', scanned.byIid.has(12345));

const built42 = mod.buildRestoredDispatches(scanned.byIid.get(42));
assertTrue('buildRestoredDispatches/task42-from-real-scan-succeeds', built42.ok);
if (built42.ok) {
  assertEq('buildRestoredDispatches/task42-three-entries', built42.dispatches.length, 3);
  assertEq('buildRestoredDispatches/task42-seq1-role', built42.dispatches[0].role, 'coder');
  assertEq('buildRestoredDispatches/task42-seq1-kind', built42.dispatches[0].kind, 'initial');
  assertEq('buildRestoredDispatches/task42-seq2-role', built42.dispatches[1].role, 'reviewer');
  assertEq('buildRestoredDispatches/task42-seq3-kind-rework', built42.dispatches[2].kind, 'rework');
  assertEq('buildRestoredDispatches/task42-seq1-tokens-measured', built42.dispatches[0].tokens, 308);
  assertEq('buildRestoredDispatches/task42-seq3-cache_read-measured', built42.dispatches[2].cache_read, 500);
}

// --- scanForMissingDispatches: a session with NO sibling subagents/ dir at
// all contributes zero dispatches and is counted as skipped, never fatal
// (Task #544 rework r2 -- the actual defect this rework fixes: the tool used
// to abort the WHOLE run on the first such session it met). ---
const scannedNoSubagents = mod.scanForMissingDispatches([noSubagentsDir], new Set([8888]));
assertEq('scanForMissingDispatches/no-subagents-dir/sessions-scanned', scannedNoSubagents.sessionsScanned, 1);
assertEq('scanForMissingDispatches/no-subagents-dir/skipped-count', scannedNoSubagents.sessionsSkippedNoSubagents, 1);
assertFalse('scanForMissingDispatches/no-subagents-dir/target-not-found', scannedNoSubagents.byIid.has(8888));

// Mixing a no-subagents session alongside the real fixture in the SAME run
// must still find the fixture's own attributed dispatches, and must count
// exactly one of the two sessions as skipped -- proving the skip is scoped
// to the individual session, never bleeding into the rest of the scan.
const scannedMixed = mod.scanForMissingDispatches([transcriptsDir, noSubagentsDir], new Set([42, 8888]));
assertEq('scanForMissingDispatches/mixed/sessions-scanned', scannedMixed.sessionsScanned, 2);
assertEq('scanForMissingDispatches/mixed/skipped-count', scannedMixed.sessionsSkippedNoSubagents, 1);
assertEq('scanForMissingDispatches/mixed/task42-still-found', (scannedMixed.byIid.get(42) || []).length, 3);

// --- scanForMissingDispatches: a GENUINE mining failure (mine-dispatch-
// tokens.cjs exiting non-zero for a reason OTHER than "no subagents
// directory") must still abort -- never absorbed into the same tolerance as
// an ordinary no-subagents session. ---
let miningFailureThrew = false;
let miningFailureMessage = '';
try {
  mod.scanForMissingDispatches([miningFailureDir], new Set([7777]));
} catch (e) {
  miningFailureThrew = true;
  miningFailureMessage = e.message;
}
assertTrue('scanForMissingDispatches/genuine-mining-failure/throws', miningFailureThrew);
assertTrue('scanForMissingDispatches/genuine-mining-failure/names-the-mine-script', miningFailureMessage.includes('mine-dispatch-tokens.cjs exited'));

// ===========================================================================
// CLI E2E — real subprocess mining + fake GitLab HTTP server.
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
      // any --restore scan happens; every e2e case below needs this route
      // answered truthfully or the CLI refuses before it ever reaches its
      // own logic.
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
          if (idx === -1) { send(404, { message: 'note not found' }); } else { send(200, notes[idx]); }
          return;
        }
        if (req.method === 'PUT') {
          state.putCount += 1;
          const chunks = [];
          req.on('data', (c) => chunks.push(c));
          req.on('end', () => {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (idx === -1) { send(404, { message: 'note not found' }); return; }
            notes[idx] = Object.assign({}, notes[idx], { body: payload.body });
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'restore-missing-dispatches-secrets-'));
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

function extractReportFromBody(body) {
  const m = /```json\n([\s\S]*?)\n```/.exec(body);
  return m ? JSON.parse(m[1]) : null;
}

async function e2e() {
  const secretsDir = makeSecretsDir();
  const state = {
    putCount: 0,
    notesByTask: new Map([
      // Task 42: zero dispatches[], real diff -- the RESTORE target, matches
      // the shared fixture's own Task 42 (coder/initial, reviewer/initial,
      // coder/rework).
      // review non-null: the fixture's own Task 42 dispatches carry a
      // "reviewer" entry, and validateFinalizedCompleteness correctly
      // refuses a live reviewer dispatch alongside a null "review" -- the
      // real 12 recoverable Tasks all mine `review` independently, at
      // ORIGINAL finalize time, from MR discussion threads, never from
      // dispatches[] itself, so this is never actually null on any of
      // them (e.g. Task #305's own real report: `review:{cap:3,rounds:...}`
      // even with zero threads).
      [42, [{ id: 4200, body: noteBody(baseReport({ task: 42, branch: 'task/42-widget', mr: 4242, review: { cap: 3, rounds: [{ round: 1, threads: 0, rejected: 0, by_severity: { blocker: 0, critical: 0, major: 0, minor: 0 } }] } })) }]],
      // Task 999999: zero dispatches[], real diff, but NOT in the fixture --
      // the RESTORE-finds-nothing target.
      [999999, [{ id: 999900, body: noteBody(baseReport({ task: 999999, branch: 'task/999999-nothing-here' })) }]],
      // Task 5000: already carries real dispatches[] -- RESTORE must refuse,
      // never touch an already-populated array.
      [5000, [{ id: 500000, body: noteBody(baseReport({ task: 5000, dispatches: [{ seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'claude-sonnet-5' }, started: '2026-01-01T00:00:00Z', ended: '2026-01-01T00:01:00Z', input: 1, output: 1, cache_read: 1, cache_write: 1, cache_write_1h: 0, tokens: 4 }] })) }]],
      // Task 6000: zero dispatches[], real diff -- the MARK-UNAVAILABLE target.
      [6000, [{ id: 600000, body: noteBody(baseReport({ task: 6000, branch: 'task/6000-lost' })) }]],
      // Task 6001: zero dispatches[], real diff -- the fourth closed-set
      // value's own MARK-UNAVAILABLE target (Task #544: a transcript that
      // survives but was never attributed to this Task).
      [6001, [{ id: 600100, body: noteBody(baseReport({ task: 6001, branch: 'task/6001-lost' })) }]],
      // Task 7000: zero dispatches[], real diff -- the PROJECT-DIRECTORY
      // MEMBERSHIP CHECK target (agent-core Task #605): --restore against
      // ONLY the wholly-foreign transcripts dir, which carries a plausible
      // attributed dispatch for this exact iid.
      [7000, [{ id: 700000, body: noteBody(baseReport({ task: 7000, branch: 'task/7000-foreign-dir', mr: 700 })) }]],
    ]),
  };
  const fake = await startFakeGitlab(state);

  // --- RESTORE success: Task 42 gets its 3 real dispatches back ---
  {
    const r = await runCli(
      ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--restore', '42', '--transcripts-dir', transcriptsDir, '--secrets-dir', secretsDir, '--write'],
      REPO_ROOT,
    );
    assertEq('e2e/restore-42: CLI exits 0', r.status, 0);
    assertEq('e2e/restore-42: exactly one PUT', state.putCount, 1);
    const notes42 = state.notesByTask.get(42);
    const written = extractReportFromBody(notes42[0].body);
    assertEq('e2e/restore-42: three dispatches written', written.dispatches.length, 3);
    assertEq('e2e/restore-42: seq1 role', written.dispatches[0].role, 'coder');
    assertEq('e2e/restore-42: seq1 kind', written.dispatches[0].kind, 'initial');
    assertEq('e2e/restore-42: seq1 model', written.dispatches[0].model, { family: 'sonnet', id: 'claude-sonnet-5' });
    assertEq('e2e/restore-42: seq1 tokens measured by the real miner', written.dispatches[0].tokens, 308);
    assertEq('e2e/restore-42: seq2 role reviewer', written.dispatches[1].role, 'reviewer');
    assertEq('e2e/restore-42: seq3 kind rework', written.dispatches[2].kind, 'rework');
    assertEq('e2e/restore-42: exactly one corrections[] entry', written.corrections.length, 1);
    assertTrue('e2e/restore-42: reason names the mining mechanism', written.corrections[0].reason.includes('tooling/mine-dispatch-tokens.cjs'));
    assertTrue('e2e/restore-42: reason carries no project-specific iid', !/#\d+/.test(written.corrections[0].reason));
    // Blocker 1 (reviewer round 1, MR !647): the shared fixture transcript
    // carries no genuine mcp-gitlab tool-result evidence at all -- the
    // PROJECT-DIRECTORY MEMBERSHIP CHECK must say so explicitly (UNVERIFIED,
    // never silently indistinguishable from a genuine pass), even though
    // the run still proceeds and writes.
    assertTrue('e2e/restore-42: stderr names the transcripts dir as UNVERIFIED (no mcp-gitlab evidence in this fixture)', r.stderr.includes('UNVERIFIED'));
    assertTrue('e2e/restore-42: UNVERIFIED note names the actual directory', r.stderr.includes(transcriptsDir));
  }

  // --- RESTORE finds nothing: dry-run, no write, names the escape hatch ---
  {
    state.putCount = 0;
    const r = await runCli(
      ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--restore', '999999', '--transcripts-dir', transcriptsDir, '--secrets-dir', secretsDir],
      REPO_ROOT,
    );
    assertEq('e2e/restore-nothing-found: CLI exits 0 (reported, non-fatal, matching sibling convention)', r.status, 0);
    assertEq('e2e/restore-nothing-found: no PUT (dry-run anyway)', state.putCount, 0);
    const outMatch = /out=(.+)$/m.exec(r.stdout);
    assertTrue('e2e/restore-nothing-found: stdout names --out path', Boolean(outMatch));
    if (outMatch) {
      const result = JSON.parse(fs.readFileSync(outMatch[1].trim(), 'utf8'));
      const rec = result.results.find((x) => x.iid === 999999);
      assertTrue('e2e/restore-nothing-found: result names --mark-unavailable as the alternative', Boolean(rec) && rec.reason.includes('--mark-unavailable'));
    }
  }

  // --- RESTORE refuses an already-populated report ---
  {
    state.putCount = 0;
    const r = await runCli(
      ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--restore', '5000', '--transcripts-dir', transcriptsDir, '--secrets-dir', secretsDir, '--write'],
      REPO_ROOT,
    );
    assertEq('e2e/restore-already-populated: CLI exits 0 (reported, non-fatal)', r.status, 0);
    assertEq('e2e/restore-already-populated: no PUT', state.putCount, 0);
  }

  // --- MARK-UNAVAILABLE success ---
  {
    const r = await runCli(
      ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--mark-unavailable', '6000=dispatch-interrupted-unreadable', '--secrets-dir', secretsDir, '--write'],
      REPO_ROOT,
    );
    assertEq('e2e/mark-unavailable: CLI exits 0', r.status, 0);
    const written = extractReportFromBody(state.notesByTask.get(6000)[0].body);
    assertEq('e2e/mark-unavailable: dispatchesUnavailable written', written.dispatchesUnavailable, { reason: 'dispatch-interrupted-unreadable' });
    assertEq('e2e/mark-unavailable: dispatches[] left empty', written.dispatches, []);
    assertEq('e2e/mark-unavailable: one corrections[] entry', written.corrections.length, 1);
    assertTrue('e2e/mark-unavailable: reason names the mining mechanism', written.corrections[0].reason.includes('tooling/mine-dispatch-tokens.cjs'));
    assertTrue('e2e/mark-unavailable: reason carries no project-specific iid', !/#\d+/.test(written.corrections[0].reason));
  }

  // --- MARK-UNAVAILABLE accepts the fourth closed-set value (Task #544:
  // a transcript that survives but was never attributed to this Task) ---
  {
    const r = await runCli(
      ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--mark-unavailable', '6001=attribution-unresolvable', '--secrets-dir', secretsDir, '--write'],
      REPO_ROOT,
    );
    assertEq('e2e/mark-unavailable-attribution-unresolvable: CLI exits 0', r.status, 0);
    const written = extractReportFromBody(state.notesByTask.get(6001)[0].body);
    assertEq('e2e/mark-unavailable-attribution-unresolvable: dispatchesUnavailable written', written.dispatchesUnavailable, { reason: 'attribution-unresolvable' });
    assertEq('e2e/mark-unavailable-attribution-unresolvable: dispatches[] left empty', written.dispatches, []);
    assertEq('e2e/mark-unavailable-attribution-unresolvable: one corrections[] entry', written.corrections.length, 1);
  }

  // --- MARK-UNAVAILABLE idempotent: same reason again -> no-op, no PUT ---
  {
    state.putCount = 0;
    const r = await runCli(
      ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--mark-unavailable', '6000=dispatch-interrupted-unreadable', '--secrets-dir', secretsDir, '--write'],
      REPO_ROOT,
    );
    assertEq('e2e/mark-unavailable-idempotent: CLI exits 0', r.status, 0);
    assertEq('e2e/mark-unavailable-idempotent: no PUT once already correct', state.putCount, 0);
  }

  // --- MARK-UNAVAILABLE refuses a DIFFERENT reason once one is already set ---
  {
    state.putCount = 0;
    const r = await runCli(
      ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--mark-unavailable', '6000=transcript-gone', '--secrets-dir', secretsDir, '--write'],
      REPO_ROOT,
    );
    assertEq('e2e/mark-unavailable-mismatch: CLI exits 0 (reported, non-fatal)', r.status, 0);
    assertEq('e2e/mark-unavailable-mismatch: no PUT', state.putCount, 0);
  }

  // --- MARK-UNAVAILABLE rejects an unrecognized reason before any network call ---
  {
    const r = await runCli(
      ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--mark-unavailable', '6000=made-up-reason', '--secrets-dir', secretsDir],
      REPO_ROOT,
    );
    assertEq('e2e/mark-unavailable-unknown-reason: CLI exits 1', r.status, 1);
    assertTrue('e2e/mark-unavailable-unknown-reason: stderr names the closed set', r.stderr.includes('closed set'));
  }

  // --- PROJECT-DIRECTORY MEMBERSHIP CHECK (agent-core Task #605, Issue
  // #595): --restore against a SINGLE wholly-foreign --transcripts-dir,
  // whose own contents would otherwise produce a plausible bare-iid match
  // for Task 7000 (its own genuine <task-notification> + a real,
  // measurable subagent transcript) -- proving this is not merely "no
  // candidate found", but a directory this run actually caught red-handed
  // via its own genuine GitLab MCP tool_result evidence of a DIFFERENT
  // project, and refused BEFORE ever reaching the scan. ---
  {
    state.putCount = 0;
    const r = await runCli(
      ['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--restore', '7000', '--transcripts-dir', foreignDir, '--secrets-dir', secretsDir, '--write'],
      REPO_ROOT,
    );
    assertEq('e2e/foreign-dir-refused: CLI exits non-zero', r.status !== 0, true);
    assertEq('e2e/foreign-dir-refused: no PUT -- refused before any scan', state.putCount, 0);
    assertTrue('e2e/foreign-dir-refused: stderr names the foreign directory', r.stderr.includes(foreignDir));
    assertTrue('e2e/foreign-dir-refused: stderr names the DIFFERENT project it found', r.stderr.includes('other-project'));
    assertTrue('e2e/foreign-dir-refused: stderr names --project\'s own identity', r.stderr.includes('fake-project'));
    const notes7000 = state.notesByTask.get(7000);
    assertEq('e2e/foreign-dir-refused: report note left completely untouched', notes7000[0].body, noteBody(baseReport({ task: 7000, branch: 'task/7000-foreign-dir', mr: 700 })));
  }

  // --- argument validation: --restore without --transcripts-dir ---
  {
    const r = await runCli(['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--restore', '42'], REPO_ROOT);
    assertEq('e2e/restore-without-transcripts-dir: CLI exits 2 (usage)', r.status, 2);
  }

  // --- argument validation: neither --restore nor --mark-unavailable ---
  {
    const r = await runCli(['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project'], REPO_ROOT);
    assertEq('e2e/no-targets-at-all: CLI exits 2 (usage)', r.status, 2);
  }

  await fake.close();
  try { fs.rmSync(secretsDir, { recursive: true, force: true }); } catch (e) { /* best-effort */ }
}

e2e()
  .then(() => {
    if (failCount > 0) {
      process.stderr.write(failures.join('\n') + '\n');
      process.exit(1);
    }
    process.stdout.write('OK: all restore-missing-dispatches.cjs table-driven cases passed (pure functions + CLI E2E for both RESTORE and MARK-UNAVAILABLE modes, plus the no-subagents-dir tolerance and genuine-mining-failure abort, Task #544 rework r2)\n');
  })
  .catch((e) => {
    process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    process.exit(1);
  });
EOF

node "$WORK_DIR/run.cjs" "$SCRIPT" "$TRANSCRIPTS_DIR" "$NO_SUBAGENTS_DIR" "$MINING_FAILURE_DIR" "$FOREIGN_DIR"
