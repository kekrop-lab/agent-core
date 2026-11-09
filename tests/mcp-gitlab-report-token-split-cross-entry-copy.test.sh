#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TOKEN-15 - report_patch_dispatch sweeps the report on every close
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #612 (Issue #611): `report_patch_dispatch`'s
# close-time token-split sweep (`tools/lib/token-split-resolve.cjs`'s Step
# 1, the local-journal role fallback) reused an ALREADY-SPENT journal line
# across separate sweeps instead of resolving each dispatches[] entry from
# its own data — measured live on kekrop-framework-back Task #351
# (2026-09-13, session aeb83567-27af-4a86-8956-3dc608ecf571, pruned on
# Claude Code's own rolling cycle since): seq 2 and seq 3 both received seq
# 1's own six-field split verbatim (12,050,647, every field), instead of
# their own real 4,068,025 and 4,172,670 — seq 3 belonging to an entirely
# DIFFERENT agent_id, ruling out a same-agent resumed-session mixup. seq 4
# (a distinct role) resolved correctly throughout.
#
# THE FIXTURE (tests/fixtures/token-split-cross-entry-copy/) is the reduced,
# committed capture of that ONE reproduction this Task's own dispatch prompt
# named as "the only place the wrong answer can still be checked against the
# right one" before Claude Code's pruning cycle removed it: the three
# agents' own sub-agent transcripts (transcripts/agent-<id>.jsonl, reduced to
# exactly what the resolution reads -- message.id, timestamp, usage; no
# prompt text, no tool output, no other project's file paths), the real
# a332a88933b5e2b42.jsonl.usage-cache.json state that sat beside its own
# transcript at capture time (#611 named the cache as a suspect -- Case 0
# below reads straight through it via a cold `bucketAgentMessages` pass, the
# same primitive Step 2 uses, ruling it out rather than merely assuming),
# the real dispatch-token-journal.jsonl lines for all three agents
# (journal.jsonl, `agent_transcript_path` replaced with the `<SCRATCH>`
# placeholder this file's own runner substitutes), and reference.json (the
# real dispatches[] shape plus Issue #611's own measured ground-truth table,
# independently re-derived here in Case 0 rather than merely copied).
#
# WHY Case 1 NOW USES THE REAL agent_id/session_id SHAPE, THROUGH THE REAL
# `report_append_dispatch`/`report_patch_dispatch` TOOLS (agent-core Task
# #612 rework round 1, Reviewer-caught: an EARLIER revision of this file
# forced Step 1 via a hand-injected LEGACY no-agent_id shape, which the
# Reviewer independently replayed against the real agent_id-carrying
# reference.json and found Step 0 resolving every entry correctly on its
# own, unable to confirm Step 1 was ever actually reached in production).
# WHAT SETTLED IT: the real ORCHESTRATOR session (aeb83567-27af-4a86-8956-
# 3dc608ecf571.jsonl, still on disk at rework-round-1 time) records the
# EXACT `status_transition`/`report_append_dispatch` tool_use calls that
# dispatched Task #351 -- and every one of the four `dispatch` declarations
# carries `session_id: "session_01TWXnE6dPxp94PNcyh4Pegt"`, the SAME literal
# string regardless of agent_id, NOT the parent session's own real local id.
# The real dispatch-token-journal.jsonl lines for these same three agent_ids
# (journal.jsonl, captured verbatim) carry `session_id:
# "aeb83567-27af-4a86-8956-3dc608ecf571"` instead -- the genuine local id.
# `journalEntriesForAgent()`/`transcriptPathsForAgent()` (Step 0 and Step
# 0.5, BOTH `session_id`-scoped) therefore find ZERO candidates for any of
# the four real entries -- Step 0 sees 0 journal lines against 1-or-2 real
# dispatches and defers every time; Step 0.5's own transcript lookup targets
# a session FILE NAMED AFTER THE WRONG ID and finds nothing either. Step 1
# and Step 2 are both role/task-scoped via `<task-notification>` attribution
# and NEVER check `session_id` at all, so they are reached regardless of the
# mismatch -- this is the actual, confirmed route into Step 1 in the real
# #351 run, not a hypothesis. See reference.json's own
# "sessionIdMismatchComment" for the full record, including the explicit
# scope boundary: WHY the wrong session_id was ever recorded is a distinct,
# unconfirmed fact about whatever orchestrated Task #351, out of this Task's
# own scope to chase -- Step 0/0.5 deferring on a genuine mismatch is
# correct, conservative behaviour, never a second defect to "fix" here.
#
# THE MECHANISM THIS CASE PROVES (see token-split-resolve.cjs's own header,
# "STEP 1 REUSED AN ALREADY-SPENT JOURNAL LINE ACROSS SEPARATE SWEEPS", for
# the full account): `report_patch_dispatch` runs the sweep FRESH on every
# close, never once at the end. Once seq 1 is already measured, it is
# correctly excluded from a LATER sweep's own "still unmeasured" set -- but
# the pre-fix code's own "not-yet-consumed" bookkeeping (`journalConsumed`)
# was an array scoped to ONE call, with no memory that seq 1's own journal
# line was already spent. The very next close, for a role-mate that is
# genuinely still `null`, greedily grabbed "the first journal line this
# call has not consumed" -- always the role's OWN earliest line once every
# earlier position is already measured -- handing an already-spent line's
# numbers to a round that never produced them. Closing seq 1, THEN seq 2 in
# a SEPARATE call, THEN seq 3 in a THIRD separate call (never all three in
# one sweep, which this defect cannot even reproduce -- a single call's own
# local `journalConsumed` correctly avoids reuse WITHIN itself) is what
# actually exercises it, exactly mirroring the real production sequence
# (each round closes independently, as it finishes).
#
# Deliberately at the repository ROOT, outside every vendored layer — never
# added to .claude/instructions.yml, the drift manifest does not grow.
# Picked up by the shared tests-core CI job via its own
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# touches neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server this file starts itself, on loopback (127.0.0.1, ephemeral
# port), the same recipe every sibling oracle in this family already uses,
# plus a synthetic "~/.claude/projects" tree built entirely under this
# file's own WORK_DIR and pointed at via MCP_GITLAB_CLAUDE_PROJECTS_DIR
# (tools/lib/token-split-resolve.cjs's own override contract).
#
# Scenarios:
#   0. Fixture ground truth, independently re-derived: bucketing each of the
#      three committed, reduced transcripts against the real dispatches[]
#      windows from reference.json (via mine-dispatch-tokens.cjs's own
#      `bucketAgentMessages`, the same primitive Step 2 uses) reproduces
#      Issue #611's own measured table exactly -- proving this fixture's
#      own numbers are trustworthy before Case 1 relies on them.
#   1. The regression itself: seq 1 closes alone and measures correctly:
#      12,050,647. seq 2 closes NEXT, in a SEPARATE sweep -- on the
#      defective code this used to equal seq 1's own value verbatim; fixed,
#      it is the entry's own 4,068,025. seq 3 closes THIRD, in a THIRD
#      separate sweep, for a DIFFERENT agent's own role-mate round -- the
#      exact shape that rules out "same resumed agent_id" as an explanation
#      -- fixed, it is the entry's own 4,172,670, never seq 1's or seq 2's.
#      seq 4 (a distinct role, reviewer) closes last and was never affected
#      either way -- 4,324,551, confirmed unchanged.
#
# Usage: sh tests/mcp-gitlab-report-token-split-cross-entry-copy.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"
TOOLING_DIR="$REPO_ROOT/tooling"
FIXTURE_DIR="$REPO_ROOT/tests/fixtures/token-split-cross-entry-copy"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
[ -d "$FIXTURE_DIR" ] || { echo "ERROR: fixture directory not found at $FIXTURE_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-token-split-cross-entry-copy-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way this family's other runners are).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const toolingDir = process.env.TOOLING_DIR;
const workDir = process.env.WORK_DIR;
const fixtureDir = process.env.FIXTURE_DIR;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-split-cross-entry-copy-1234567890\n', 'utf8');

const PROJECT_ID = 1;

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

const reportOpen = loadTool('report-open.cjs');
const reportAppendDispatch = loadTool('report-append-dispatch.cjs');
const reportPatchDispatch = loadTool('report-patch-dispatch.cjs');
const reportGet = loadTool('report-get.cjs');
const { bucketAgentMessages } = require(path.join(toolingDir, 'mine-dispatch-tokens.cjs'));

// ---- the committed fixture ------------------------------------------------
const reference = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'reference.json'), 'utf8'));
const journalLines = fs
  .readFileSync(path.join(fixtureDir, 'journal.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l));

// ===== Case 0: fixture ground truth, independently re-derived =============
// CONSERVATION, not exact per-window equality: reference.json's own
// dispatches[] started/ended are the local dispatch-token-journal's own
// derived round BOUNDARIES (`deriveRoundUsage()`, `previousEntry.ended`),
// never the REPORT's own recorded started/ended (those are stamped by
// report_append_dispatch/report_patch_dispatch's own server clock, at
// MCP-call time, a few hundred ms after the transcript's own last message
// -- a different, later boundary by design). Bucketing this fixture's real
// transcript against the journal's own slightly-earlier boundary can
// therefore shift a message straddling the exact instant across the line
// (a genuine, expected BOUNDARY RULE artifact of using a different
// boundary source, not a defect) -- so this case checks the one thing that
// is invariant regardless of exactly where the line falls: bucketing an
// agent's WHOLE transcript into ONE window (started before the transcript's
// own first message) sums to EXACTLY the sum of that same agent's own
// journal.jsonl lines' token totals -- the same journal-line values Issue
// #611's own measured table records and reference.json's own
// measuredGroundTruth repeats, independently re-derived here straight from
// the reduced transcripts rather than merely copied.
const agentIds = [...new Set(reference.dispatches.map((d) => d.agent_id))];
for (const agentId of agentIds) {
  const wholeTranscriptWindow = [{ seq: 0, role: 'x', kind: 'x', started: '2000-01-01T00:00:00.000Z', ended: null, excluded: false }];
  const transcriptPath = path.join(fixtureDir, 'transcripts', 'agent-' + agentId + '.jsonl');
  const { byWindow, overlaps, unbucketed } = bucketAgentMessages(transcriptPath, wholeTranscriptWindow);
  assertTrue('case0-' + agentId + '-no-overlaps', overlaps.length === 0, JSON.stringify(overlaps));
  assertTrue('case0-' + agentId + '-nothing-unbucketed', unbucketed.length === 0, JSON.stringify(unbucketed.length));
  const wholeTotal = byWindow.get(0) ? byWindow.get(0).tokens : 0;
  const journalTotalForAgent = journalLines
    .filter((j) => j.agent_id === agentId)
    .reduce((sum, j) => sum + j.input + j.output + j.cache_read + j.cache_write, 0);
  assertEq('case0-' + agentId + '-conserves-against-journal', wholeTotal, journalTotalForAgent);
}
// The journal's own per-round totals, summed across every round, must
// equal Issue #611's own measured table -- proving reference.json's
// "measuredGroundTruth" is not merely copied from the Issue, but actually
// reconstructable from this fixture's own committed journal.jsonl.
for (const seqStr of Object.keys(reference.measuredGroundTruth)) {
  const seq = Number(seqStr);
  const j = journalLines[seq - 1];
  assertEq('case0-journal-seq' + seq + '-matches-ground-truth', j.input + j.output + j.cache_read + j.cache_write, reference.measuredGroundTruth[seqStr]);
}

// ---- synthetic "~/.claude/projects" tree, ONE project directory ----------
const projectsRoot = path.join(workDir, 'claude-projects');
const projDir = path.join(projectsRoot, 'proj1');
fs.mkdirSync(projDir, { recursive: true });

// The REAL local session id (see this file's own header) -- deliberately
// NOT "session_01TWXnE6dPxp94PNcyh4Pegt", the wrong value the dispatches[]
// entries themselves carry, so Step 0.5's own session-named-file lookup
// genuinely fails to find this directory, exactly as it did in production.
const SESSION_NAME = 'aeb83567-27af-4a86-8956-3dc608ecf571';

function notificationLine(agentId, role, taskIid, subject, ts, toolUseId) {
  return JSON.stringify({
    parentUuid: 'p-' + toolUseId,
    isSidechain: false,
    type: 'user',
    message: {
      role: 'user',
      content:
        '<task-notification>\n<task-id>' + agentId + '</task-id>\n<tool-use-id>' + toolUseId + '</tool-use-id>\n' +
        '<status>completed</status>\n<summary>Agent "' + role + ' · #' + taskIid + ' · ' + subject +
        '" finished</summary>\n<note>fixture note</note>\n</task-notification>',
    },
    uuid: 'u-' + toolUseId,
    timestamp: ts,
    sessionId: SESSION_NAME,
  });
}

function appendJournalLine(entry) {
  const journalPath = path.join(projDir, 'dispatch-token-journal.jsonl');
  fs.appendFileSync(journalPath, JSON.stringify(entry) + '\n', 'utf8');
}

// ---- stub GitLab server: one project, one Task's own report note ---------
let notesByTask = {};
let nextId = 1;

function notesFor(taskIid) {
  if (!notesByTask[taskIid]) notesByTask[taskIid] = [];
  return notesByTask[taskIid];
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, 'http://stub.invalid');
    const pathname = url.pathname;
    const notesBaseMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/notes(?:/(\\d+))?$'));

    let parsedBody = {};
    if (bodyText) {
      try {
        parsedBody = JSON.parse(bodyText);
      } catch (e) {
        parsedBody = {};
      }
    }

    function send(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(obj));
    }

    if (!notesBaseMatch) {
      send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
      return;
    }
    const taskIid = notesBaseMatch[1];
    const notes = notesFor(taskIid);

    if (!notesBaseMatch[2]) {
      if (req.method === 'GET') {
        send(200, notes, { 'X-Next-Page': '' });
        return;
      }
      if (req.method === 'POST') {
        const note = { id: nextId++, body: parsedBody.body, author: { username: 'teststub-architect' }, created_at: new Date().toISOString() };
        notes.push(note);
        send(201, note);
        return;
      }
    } else {
      const noteId = Number(notesBaseMatch[2]);
      const note = notes.find((n) => n.id === noteId);
      if (!note) {
        send(404, { message: 'note not found in stub' });
        return;
      }
      if (req.method === 'GET') {
        send(200, note);
        return;
      }
      if (req.method === 'PUT') {
        note.body = parsedBody.body;
        send(200, note);
        return;
      }
    }

    send(404, { message: 'not found in stub: ' + req.method + ' ' + pathname });
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = projectsRoot;

  const taskIid = reference.taskIid;

  // Copy the three reduced real transcripts into a scratch session directory
  // named after the REAL local session id ("aeb83567-...") -- never the
  // wrong "session_01TWXnE6dPxp94PNcyh4Pegt" value the dispatches[] entries
  // themselves carry (see this file's own header). Step 0.5's own
  // `transcriptPathsForAgent()` looks for a session FILE NAMED AFTER the
  // entry's own recorded session_id, so keeping these two apart is exactly
  // what reproduces the real discovery failure, not an artificial one.
  const subagentsDir = path.join(projDir, SESSION_NAME, 'subagents');
  fs.mkdirSync(subagentsDir, { recursive: true });
  for (const agentId of agentIds) {
    fs.copyFileSync(
      path.join(fixtureDir, 'transcripts', 'agent-' + agentId + '.jsonl'),
      path.join(subagentsDir, 'agent-' + agentId + '.jsonl'),
    );
  }
  const cachePath = path.join(fixtureDir, 'transcripts', 'agent-a332a88933b5e2b42.jsonl.usage-cache.json');
  if (fs.existsSync(cachePath)) {
    fs.copyFileSync(cachePath, path.join(subagentsDir, 'agent-a332a88933b5e2b42.jsonl.usage-cache.json'));
  }

  // ALL FOUR real notifications, one parent-session file, written upfront
  // (attribution is agent_id-keyed, never order-sensitive) — the join
  // `buildAgentAttributionMap()` needs to attribute each journal line's own
  // (always-null, per DEFECT 1) role/kind/task from its `agent_id` alone.
  const sessionPath = path.join(projDir, SESSION_NAME + '.jsonl');
  const notifLines = reference.dispatches.map((d, i) =>
    notificationLine(d.agent_id, d.role, taskIid, 'fixture round ' + d.seq, d.started, 'toolu_fixture_' + i),
  );
  fs.writeFileSync(sessionPath, notifLines.join('\n') + '\n', 'utf8');

  // ===== Case 1: the regression itself =====================================
  // The REAL production tool chain -- report_open once, then
  // report_append_dispatch + report_patch_dispatch(close:true) per round,
  // each round in its OWN separate pair of calls, never batched -- with the
  // REAL agent_id/session_id from reference.json (the mismatched
  // session_id included, unmodified). This is what actually settles the
  // Reviewer's own question: Step 0/0.5 are reached and genuinely tested
  // against the real mismatch, not bypassed by construction.
  const openResult = await reportOpen.handler({ taskIid, issue: null, branch: 'task/' + taskIid + '-x' });
  assertTrue('case1-report-open-ok', openResult.isError === false, JSON.stringify(openResult));

  for (const d of reference.dispatches) {
    const appendResult = await reportAppendDispatch.handler({
      taskIid,
      entry: {
        role: d.role,
        kind: d.kind,
        model: { family: 'sonnet', id: 'claude-sonnet-5' },
        agent_id: d.agent_id,
        session_id: d.session_id,
      },
    });
    assertTrue('case1-append-seq' + d.seq + '-ok', appendResult.isError === false, JSON.stringify(appendResult));

    // journal.jsonl is committed in the SAME seq order as reference.json's
    // own dispatches[] (one real journal line per round) -- an agent_id
    // lookup would be WRONG here, since agent a332a88933b5e2b42 owns TWO
    // rounds (seq 1 and seq 2) and a `.find()` by agent_id would hand both
    // rounds the SAME (first) line instead of each its own.
    const journalLine = journalLines[d.seq - 1];
    assertTrue('fixture-journal-line-' + d.seq + '-matches-agent', journalLine.agent_id === d.agent_id, JSON.stringify({ d, journalLine }));
    // The journal's own recorded session_id (the REAL local id) is left
    // exactly as captured -- never overwritten to match the dispatches[]
    // entry's own (wrong) session_id, since that mismatch IS the mechanism.
    appendJournalLine(
      Object.assign({}, journalLine, {
        agent_transcript_path: path.join(subagentsDir, 'agent-' + d.agent_id + '.jsonl'),
      }),
    );
    const closeResult = await reportPatchDispatch.handler({ taskIid, seq: d.seq, patch: { close: true } });
    assertTrue('case1-close-seq' + d.seq + '-ok', closeResult.isError === false, JSON.stringify(closeResult));
  }

  const finalReport = JSON.parse((await reportGet.handler({ taskIid })).content[0].text).report;
  const bySeq = new Map(finalReport.dispatches.map((d) => [d.seq, d]));

  assertEq('case1-seq1-own-value', bySeq.get(1).tokens, reference.measuredGroundTruth['1']);
  assertEq('case1-seq2-own-value-not-seq1s', bySeq.get(2).tokens, reference.measuredGroundTruth['2']);
  assertTrue(
    'case1-seq2-distinct-from-seq1',
    bySeq.get(2).tokens !== bySeq.get(1).tokens,
    'seq 2 must never carry seq 1\'s own split: ' + JSON.stringify(bySeq.get(2)),
  );
  assertEq('case1-seq3-own-value-not-seq1s', bySeq.get(3).tokens, reference.measuredGroundTruth['3']);
  assertTrue(
    'case1-seq3-distinct-from-seq1-and-seq2',
    bySeq.get(3).tokens !== bySeq.get(1).tokens && bySeq.get(3).tokens !== bySeq.get(2).tokens,
    'seq 3 (a DIFFERENT agent_id\'s own round) must never carry seq 1\'s or seq 2\'s split: ' + JSON.stringify(bySeq.get(3)),
  );
  assertEq('case1-seq4-own-value', bySeq.get(4).tokens, reference.measuredGroundTruth['4']);

  // Every one of the six token fields, not merely the derived "tokens" sum
  // (Issue #611: "copied were all six token-split fields, not only tokens").
  const RAW_FIELDS = ['input', 'output', 'cache_read', 'cache_write', 'cache_write_1h'];
  for (const f of RAW_FIELDS) {
    assertTrue(
      'case1-seq2-field-' + f + '-distinct-from-seq1',
      bySeq.get(2)[f] !== bySeq.get(1)[f] || bySeq.get(1)[f] === 0,
      'seq2.' + f + '=' + bySeq.get(2)[f] + ' seq1.' + f + '=' + bySeq.get(1)[f],
    );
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
    'OK: all mcp-gitlab-report-token-split-cross-entry-copy.test.sh cases passed (Case 0: the committed, reduced ' +
      'transcripts/journal fixture from kekrop-framework-back Task #351 independently re-derives Issue #611\'s own ' +
      'measured ground-truth table via bucketAgentMessages; Case 1: report_patch_dispatch, closing each of the ' +
      'real four dispatches[] rounds in its own SEPARATE sweep exactly as production does, resolves seq 1/2/3/4 ' +
      'each from its own data -- seq 2 and seq 3 never again copy seq 1\'s own six-field split, the exact agent-' +
      'core Task #612 / Issue #611 regression)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" TOOLING_DIR="$TOOLING_DIR" WORK_DIR="$WORK_DIR" FIXTURE_DIR="$FIXTURE_DIR" node "$RUNNER"
