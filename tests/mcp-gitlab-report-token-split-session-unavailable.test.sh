#!/bin/sh
# ---------------------------------------------------------------------------
# Regression oracle for agent-core Task #613 rework round 1 (Reviewer-caught,
# Blocker): a `dispatches[]` entry whose `session_id` is `null` because THIS
# SERVER could not derive one (`CLAUDE_CODE_SESSION_ID` genuinely absent from
# its own process environment) must never widen `tools/lib/token-split-
# resolve.cjs`'s Step 0/0.5 search into "scan every local session file this
# machine holds" — that permissive branch was written for the LEGITIMATE
# pre-#551 "this field never existed at all" shape (which never actually
# carries `agent_id` either, so it never reaches Step 0/0.5's own
# agent-scoped grouping in the first place), not for a genuinely-unavailable
# `session_id` on an `agent_id`-carrying entry — a combination that could
# never occur before Task #613 (session_id was REQUIRED, non-empty, caller
# input until then).
#
# THE EXACT SHAPE THE REVIEWER MEASURED: a TWO-ROUND agent (the same
# `agent_id` behind both `seq 1` and `seq 2`) with the identifier genuinely
# unavailable — reusing `tests/fixtures/token-split-cross-entry-copy/`,
# THE SAME real, committed capture (kekrop-framework-back Task #351, Issue
# #611) `tests/mcp-gitlab-report-token-split-cross-entry-copy.test.sh`
# already uses for its own (unrelated, MISMATCHED-STRING-shaped) case —
# reused rather than duplicated, and that SIBLING FILE IS NEVER EDITED OR
# WEAKENED by this one: this file adds its own separate case, driving the
# SAME real fixture data through a DIFFERENT session_id shape (the server's
# own env-derived null, forced deterministically via `env -u
# CLAUDE_CODE_SESSION_ID` below — never left to whatever this machine's own
# ambient environment happens to carry, which is exactly the source of the
# non-determinism the Reviewer's own report named).
#
# WHY THIS FAILS ON THE PRE-FIX CODE, PROVEN, NOT ASSERTED: Before this
# Task's own fix (`report-schema.cjs`'s `buildDispatchEntry` marking
# `session_id_unavailable: true`, and `token-split-resolve.cjs`'s Step
# 0/0.5 grouping excluding any entry carrying it), a `null` `session_id`
# made `transcriptPathsForAgent()` scan EVERY local session file under
# `MCP_GITLAB_CLAUDE_PROJECTS_DIR` — with only ONE real session directory on
# disk (this fixture's own `aeb83567-...`, containing both seq 1's and seq
# 2's real transcript), that scan finds it regardless of round and buckets
# BOTH rounds' real usage into whichever window it is asked to measure first
# — seq 1 ends up carrying its own real split PLUS seq 2's, summing to
# 16,118,672 instead of staying at its own real 12,050,647 (the Reviewer's
# own measured numbers, reproduced here byte for byte). This file's own
# Case 1 below fails exactly that way if either half of the fix (the
# marker, or the resolver-side exclusion) is reverted — see this file's own
# "mutation-proof" case comment further down.
#
# REWORK ROUND 2 (Reviewer-caught, Case 11 of `tests/mcp-gitlab-report-
# token-split-refusal.test.sh` — a PRE-EXISTING, unmodified test): rework
# round 1's own fix was ITSELF too broad — it skipped Step 0/0.5's
# agent-scoped grouping ENTIRELY for any marked entry, which threw away a
# real, precise, SAFE match (`journalEntriesForAgent()` carries none of
# `transcriptPathsForAgent()`'s own risk — a `null` `sessionId` there only
# ever matches a JOURNAL LINE whose own recorded `session_id` is ALSO
# `null`, a per-line fact, never a directory scan) and fell through to the
# weaker role/task join instead, which can itself land on the WRONG
# dispatch when a same-role decoy exists for the same Task — the identical
# "silently wrong answer" failure shape, reached by the OTHER road. THE
# INVARIANT: an unavailable identifier may only ever make resolution DEFER,
# never make it WRONG, and never make it LESS PRECISE than with the
# identifier present. Case 2 below pins the CORRECTED, narrower predicate's
# own boundary — the point where a marked entry's SAFE (journal-derived,
# never filesystem-scanned) candidate search itself finds more than one
# distinct candidate, which must still defer, exactly as it always did —
# proving the round 2 fix (skip ONLY the filesystem-scan half, never the
# journal-derived half) does not accidentally let genuine ambiguity through
# either.
#
# Deliberately at the repository ROOT, outside every vendored layer — never
# added to .claude/instructions.yml, the drift manifest does not grow.
# Picked up by the shared tests-core CI job via its own
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# touches neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server this file starts itself, on loopback, the same recipe its
# sibling already uses, plus a synthetic "~/.claude/projects" tree built
# entirely under this file's own WORK_DIR.
#
# Scenario:
#   1. The REAL production tool chain — report_open, then
#      report_append_dispatch + report_patch_dispatch(close:true) per round,
#      each round in its OWN separate pair of calls, exactly like the
#      sibling file — but run with CLAUDE_CODE_SESSION_ID GENUINELY UNSET
#      (env -u, not merely blank), so every appended entry's own persisted
#      "session_id" is null and "session_id_unavailable" is true (proven
#      directly, not merely inferred from the outcome). Step 0/0.5 must
#      defer on every one of the four entries — the identical outcome the
#      sibling file's own mismatched-string case already proves — and
#      Step 1/2 (role/task-scoped, session_id-blind) must resolve each of
#      seq 1/2/3/4 to its OWN real value: seq 1 and seq 2 share ONE agent_id
#      (the exact two-round shape), and seq 1 must never carry seq 2's
#      tokens folded in (or vice versa).
#   2. THE BOUNDARY (rework round 2): a marked entry (session_id_unavailable:
#      true) whose own agent_id names TWO real, distinct, still-existing
#      local transcript files — discovered via the SAFE, journal-derived
#      route alone (two dispatch-token-journal lines for that one agent_id,
#      each with session_id: null matching the marked entry, each naming a
#      DIFFERENT agent_transcript_path) — never via the filesystem-scan
#      route round 2 disabled for a marked entry. A direct resolveTokenSplit
#      call (no MCP tools, no HTTP stub — mirroring tests/mcp-gitlab-report-
#      token-split-open-window-guard.test.sh's own "direct call" discipline)
#      must still defer (stay honestly unmeasured) rather than guessing
#      between the two candidates — proving the round 2 narrowing (skip only
#      the widening scan, keep the journal-derived union) did not also
#      accidentally let a genuine multi-candidate ambiguity slip through.
#

# Usage: sh tests/mcp-gitlab-report-token-split-session-unavailable.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   REP-DISP-7 (session_id_unavailable never widens the search to a scan of local sessions)
#   REP-DISP-6 (the server derives session_id, null when unavailable)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"
FIXTURE_DIR="$REPO_ROOT/tests/fixtures/token-split-cross-entry-copy"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
[ -d "$FIXTURE_DIR" ] || { echo "ERROR: fixture directory not found at $FIXTURE_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-token-split-session-unavailable-test.$$)"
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
const workDir = process.env.WORK_DIR;
const fixtureDir = process.env.FIXTURE_DIR;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-split-session-unavailable-1234567890\n', 'utf8');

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
// Case 2 (rework round 2) calls this directly — no MCP tool, no HTTP stub,
// the same "direct resolveTokenSplit call" discipline tests/mcp-gitlab-
// report-token-split-open-window-guard.test.sh's own header already names.
const { resolveTokenSplit } = require(path.join(toolsDir, 'lib', 'token-split-resolve.cjs'));

// ---- the committed fixture (SHARED with the sibling file — read-only) ----
const reference = JSON.parse(fs.readFileSync(path.join(fixtureDir, 'reference.json'), 'utf8'));
const journalLines = fs
  .readFileSync(path.join(fixtureDir, 'journal.jsonl'), 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l));

// ---- synthetic "~/.claude/projects" tree, ONE project directory ----------
const projectsRoot = path.join(workDir, 'claude-projects');
const projDir = path.join(projectsRoot, 'proj1');
fs.mkdirSync(projDir, { recursive: true });

// The real local session directory this fixture's own transcripts live
// under — irrelevant to how it is NAMED for this file's own case (unlike
// the sibling, which deliberately picks a name that mismatches the
// dispatches[] entries' own session_id): this case's whole point is that
// the persisted session_id is null, not any particular string, so
// Step 0.5's "look for a file named after session_id" narrowing never even
// applies — what matters is that this is the ONLY session directory this
// machine holds, exactly the shape that made the pre-fix "scan everything"
// branch find it regardless of round.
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
  // Assert-first: this whole case is meaningless unless the environment
  // this process actually runs under genuinely lacks the variable — proven,
  // not assumed, exactly like tests/mcp-gitlab-dispatch-session-id.test.sh's
  // own "absent" mode does.
  assertEq('fixture-env-var-actually-unset', process.env.CLAUDE_CODE_SESSION_ID, undefined);

  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = projectsRoot;

  const taskIid = reference.taskIid;
  const agentIds = [...new Set(reference.dispatches.map((d) => d.agent_id))];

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

  // ALL FOUR real notifications, one parent-session file, written upfront —
  // identical setup to the sibling file's own Case 1 (attribution is
  // agent_id-keyed, never order-sensitive; Step 1/2 read this, never
  // session_id).
  const sessionPath = path.join(projDir, SESSION_NAME + '.jsonl');
  const notifLines = reference.dispatches.map((d, i) =>
    notificationLine(d.agent_id, d.role, taskIid, 'fixture round ' + d.seq, d.started, 'toolu_fixture_' + i),
  );
  fs.writeFileSync(sessionPath, notifLines.join('\n') + '\n', 'utf8');

  // ===== Case 1: the genuinely-unavailable-identifier regression ==========
  // Never pass "session_id" at all on append — it is ignored on the wire
  // regardless (agent-core Task #613), and this case's whole point is the
  // SERVER's own derivation, genuinely failing because the environment
  // variable is genuinely absent from THIS process (asserted above).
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
      },
    });
    assertTrue('case1-append-seq' + d.seq + '-ok', appendResult.isError === false, JSON.stringify(appendResult));

    // Every freshly appended entry must genuinely carry the marker this
    // Task's own fix relies on — proven directly against the append call's
    // OWN result, not inferred later from the final resolved values.
    const appendedReport = JSON.parse(appendResult.content[0].text).report;
    const appendedEntry = appendedReport.dispatches[appendedReport.dispatches.length - 1];
    assertEq('case1-append-seq' + d.seq + '-session-id-null', appendedEntry.session_id, null);
    assertEq('case1-append-seq' + d.seq + '-session-id-unavailable-marked', appendedEntry.session_id_unavailable, true);

    const journalLine = journalLines[d.seq - 1];
    assertTrue('fixture-journal-line-' + d.seq + '-matches-agent', journalLine.agent_id === d.agent_id, JSON.stringify({ d, journalLine }));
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

  // The exact regression the Reviewer measured: seq 1 and seq 2 share ONE
  // agent_id (a332a88933b5e2b42) — on the pre-fix code, the permissive
  // "scan every session" branch this Task's own marker+exclusion now
  // blocks would fold BOTH rounds' real usage into whichever window it
  // measured first, landing seq 1 at 16,118,672 (12,050,647 + 4,068,025)
  // instead of its own real value. This is the mutation-proof assertion:
  // reverting either half of the fix (the marker, or the resolver-side
  // exclusion) flips this case back to a false pass on the WRONG number.
  assertEq('case1-seq1-own-value-never-absorbs-seq2', bySeq.get(1).tokens, reference.measuredGroundTruth['1']);
  assertEq('case1-seq2-own-value', bySeq.get(2).tokens, reference.measuredGroundTruth['2']);
  assertTrue(
    'case1-seq2-distinct-from-seq1',
    bySeq.get(2).tokens !== bySeq.get(1).tokens,
    'seq 2 must never carry seq 1\'s own split, and seq 1 must never carry seq 2\'s: ' + JSON.stringify([bySeq.get(1), bySeq.get(2)]),
  );
  assertEq('case1-seq3-own-value', bySeq.get(3).tokens, reference.measuredGroundTruth['3']);
  assertEq('case1-seq4-own-value', bySeq.get(4).tokens, reference.measuredGroundTruth['4']);

  // ===== Case 2 (rework round 2): the boundary itself — a marked entry
  // whose own SAFE (journal-derived, never filesystem-scanned) candidate
  // search finds MORE THAN ONE distinct real transcript, and must still
  // defer, exactly as an unmarked entry always did. No MCP tool, no HTTP
  // stub — a direct resolveTokenSplit() call and a hand-built dispatches[]
  // array, the same "direct call" discipline tests/mcp-gitlab-report-
  // token-split-open-window-guard.test.sh already uses. A SEPARATE project
  // directory under the SAME MCP_GITLAB_CLAUDE_PROJECTS_DIR root Case 1
  // already pointed at (still in effect here), so both cases' own fixtures
  // stay isolated from each other while both are genuinely scanned.
  const BOUNDARY_TASK_IID = 99999;
  const BOUNDARY_AGENT_ID = 'agent-boundary-ambiguous';
  const boundaryProjDir = path.join(projectsRoot, 'proj-boundary');
  fs.mkdirSync(boundaryProjDir, { recursive: true });

  // TWO distinct local sessions, each holding its OWN real transcript file
  // for the SAME agent_id — an anomalous shape (agent_id is otherwise
  // trusted as the global key throughout this module), deliberately
  // constructed here purely to prove the DEFER behavior at the boundary,
  // never asserted to be a realistic production shape.
  const sessionADir = path.join(boundaryProjDir, 'boundary-session-a', 'subagents');
  const sessionBDir = path.join(boundaryProjDir, 'boundary-session-b', 'subagents');
  fs.mkdirSync(sessionADir, { recursive: true });
  fs.mkdirSync(sessionBDir, { recursive: true });
  const transcriptA = path.join(sessionADir, 'agent-' + BOUNDARY_AGENT_ID + '.jsonl');
  const transcriptB = path.join(sessionBDir, 'agent-' + BOUNDARY_AGENT_ID + '.jsonl');
  fs.writeFileSync(
    transcriptA,
    JSON.stringify({ message: { id: 'a1', usage: { input_tokens: 5, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }, timestamp: '2026-09-13T10:00:00.000Z' }) + '\n',
  );
  fs.writeFileSync(
    transcriptB,
    JSON.stringify({ message: { id: 'b1', usage: { input_tokens: 9, output_tokens: 9, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }, timestamp: '2026-09-13T10:00:00.000Z' }) + '\n',
  );

  // TWO journal lines for the SAME agent_id, BOTH recording session_id:
  // null (matching the marked dispatch entry below) — the SAFE, per-line
  // match this round's own fix keeps unconditional — each naming a
  // DIFFERENT agent_transcript_path. The per-agent count guard (Step 0)
  // already defers here too (1 dispatch vs. 2 journal lines), so this
  // reaches Step 0.5 regardless of the ambiguity below being the intended
  // boundary.
  const boundaryJournalPath = path.join(boundaryProjDir, 'dispatch-token-journal.jsonl');
  fs.writeFileSync(
    boundaryJournalPath,
    [
      JSON.stringify({
        schema: 'dispatch-token-journal/1',
        ts: '2026-09-13T10:00:00.000Z',
        session_id: null,
        agent_id: BOUNDARY_AGENT_ID,
        agent_type: 'coder',
        description: null,
        task: null,
        role: null,
        kind: null,
        started: '2026-09-13T09:59:00.000Z',
        ended: '2026-09-13T10:00:00.000Z',
        input: 5,
        output: 5,
        cache_read: 0,
        cache_write: 0,
        cache_write_1h: 0,
        agent_transcript_path: transcriptA,
      }),
      JSON.stringify({
        schema: 'dispatch-token-journal/1',
        ts: '2026-09-13T10:05:00.000Z',
        session_id: null,
        agent_id: BOUNDARY_AGENT_ID,
        agent_type: 'coder',
        description: null,
        task: null,
        role: null,
        kind: null,
        started: '2026-09-13T10:04:00.000Z',
        ended: '2026-09-13T10:05:00.000Z',
        input: 9,
        output: 9,
        cache_read: 0,
        cache_write: 0,
        cache_write_1h: 0,
        agent_transcript_path: transcriptB,
      }),
    ].join('\n') + '\n',
  );

  const boundaryDispatches = [
    {
      seq: 1,
      role: 'coder',
      kind: 'initial',
      model: { family: 'sonnet', id: 'sonnet-5' },
      agent_id: BOUNDARY_AGENT_ID,
      session_id: null,
      session_id_unavailable: true,
      started: '2026-09-13T09:58:00.000Z',
      ended: '2026-09-13T10:01:00.000Z',
      input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null,
    },
  ];
  const { dispatches: boundaryResolved, resolvedSeqs: boundaryResolvedSeqs } = resolveTokenSplit({
    dispatches: boundaryDispatches,
    taskIid: BOUNDARY_TASK_IID,
  });
  const boundaryEntry = boundaryResolved.find((d) => d.seq === 1);
  assertTrue(
    'case2-boundary-ambiguous-entry-stays-unmeasured',
    !boundaryResolvedSeqs.includes(1) && boundaryEntry.input === null && boundaryEntry.tokens === null,
    JSON.stringify({ boundaryResolvedSeqs, boundaryEntry }),
  );
  // Neither candidate's own real numbers (5+5=10, or 9+9=18) may surface —
  // proving this is a genuine, honest DEFER, never a silent "pick one".
  assertTrue(
    'case2-boundary-neither-candidates-numbers-surface',
    boundaryEntry.tokens !== 10 && boundaryEntry.tokens !== 18,
    JSON.stringify(boundaryEntry),
  );

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-report-token-split-session-unavailable.test.sh cases passed (Case 1: a genuinely-unavailable ' +
      'CLAUDE_CODE_SESSION_ID, forced deterministically, persists session_id: null + session_id_unavailable: true ' +
      'on every freshly appended dispatches[] entry; Step 0/0.5 defer on every one of them rather than scanning ' +
      'every local session file this machine holds, and Step 1/2 resolve seq 1/2 -- a genuine TWO-ROUND SAME-AGENT ' +
      'shape, the exact one the Reviewer measured -- to their own distinct real values, never seq 1 absorbing ' +
      'seq 2\'s tokens, reproducing agent-core Task #613 rework round 1\'s own regression against the SAME real ' +
      'kekrop-framework-back Task #351 fixture its sibling file already uses, unedited; Case 2 (rework round 2): a ' +
      'marked entry whose own SAFE, journal-derived-only candidate search finds TWO distinct real transcripts for ' +
      'one agent_id still defers honestly -- neither candidate\'s own numbers ever surface -- pinning the corrected, ' +
      'narrower predicate\'s own ambiguity boundary directly via resolveTokenSplit)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

# `env -u` genuinely DELETES the variable from this child's own environment
# — deterministic, never left to whatever this machine's own ambient
# environment happens to carry (this repository's own established
# precedent for this exact shape: tests/mcp-gitlab-project-config.test.sh).
env -u CLAUDE_CODE_SESSION_ID TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" FIXTURE_DIR="$FIXTURE_DIR" node "$RUNNER"
