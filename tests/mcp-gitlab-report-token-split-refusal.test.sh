#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TOKEN-3 - report_finalize measures the split from the journal first, a transcript second
#   REP-TOKEN-4 - tokensUnavailable is server-chosen from a closed set; the caller argument is refused
#   REP-TOKEN-6 - finalize never refuses over an unrecoverable split and records a reason instead
#   REP-TOKEN-17 - a vanished notified transcript classifies as transcript-gone
# ---------------------------------------------------------------------------
# Oracle for report_finalize's OWN token-split resolution (Task #540, the
# consuming half of Issue #537's SETTLED design; extended by Task #548's own
# agent_id-attribution + role-only-matching fix) — superseding #479's own
# caller-escape design this file used to test. That design's whole contract
# changed: `report_finalize` no longer refuses on an all-null dispatches[]
# split, and the `tokensUnavailable` ARGUMENT is gone outright — the server
# resolves the split itself, in order: (1) the local dispatch-token-journal
# (Task #539, attributed by `agent_id` since Task #548 — a real journal
# line's own task/role/kind are almost always null, see
# tooling/dispatch-token-journal.cjs's own "DEFECT 1"); (2) no journal line
# -> the local sub-agent transcript directly; (3) neither -> the server
# writes a machine-readable reason onto the SAME `tokensUnavailable` FIELD
# (never argument any more), from tools/lib/token-split-reason.cjs's own
# closed set, and finalizes anyway. Cases 8-9 below are Task #548's own
# additions, reproducing the exact real-harness journal shape (null
# task/role/kind) and the exact historical multi-round failure it measured;
# case 10 is Task #548 rework r1's own addition, proving the GAP GUARD a
# review round found missing from the first fix.
#
# This file keeps its original name (it is still the oracle for this exact
# report field/behaviour, and tests/mcp-gitlab-*.test.sh's own CI glob does
# not care about the name) rather than being renamed and re-wired.
#
# Deliberately at the repository ROOT, outside every vendored layer —
# nothing here is added to .claude/instructions.yml and the drift manifest
# does not grow. Picked up by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server this file starts itself, on loopback (127.0.0.1, ephemeral
# port), using Node's stdlib `http` module (the same recipe
# tests/mcp-gitlab-report.test.sh/-report-outcome.test.sh already use), a
# throwaway PAT file written into a scratch directory, AND a synthetic
# "~/.claude/projects" tree built entirely under this file's own WORK_DIR
# and pointed at via MCP_GITLAB_CLAUDE_PROJECTS_DIR
# (tools/lib/token-split-resolve.cjs's own override contract) — never the
# real local machine's own transcript history. Invoked directly under
# `node`/`sh`, never through the harness's own MCP tool dispatch
# (TOOL-HOOKRT-6 — a live MCP server process caches its tool
# modules at startup, so exercising the CHANGE this way would silently
# prove nothing about code edited after that process last started).
#
# Scenarios:
#   1. A journal line for this Task/role/kind (tooling/dispatch-token-
#      journal.cjs's own format) resolves an all-null dispatches[] entry
#      with NO caller input at all — the report finalizes with the journal's
#      own five numbers plus the derived "tokens" sum, and "tokensUnavailable"
#      stays null.
#   2. No journal line, but a local session transcript attributes a dispatch
#      to this Task/role/kind (the SAME attribution `tooling/mine-dispatch-
#      tokens.cjs` already performs) — the split is mined from THAT
#      transcript instead, and the numbers this call wrote are cross-checked
#      against `tooling/mine-dispatch-tokens.cjs`'s own CLI run directly
#      against the identical fixture file (the Task's own oracle
#      requirement: "the numbers match mine-dispatch-tokens.cjs for the same
#      dispatches").
#   3. A notification attributes a dispatch to this Task/role/kind, but its
#      own sub-agent transcript file no longer exists on disk — finalizes
#      anyway, "tokensUnavailable" is written as the closed-set value
#      "transcript-gone".
#   4. NEITHER a journal line NOR any local notification exists for this
#      Task at all — finalizes anyway, "tokensUnavailable" is written as
#      "dispatch-interrupted-unreadable".
#   5. An EMPTY dispatches[] still needs no reason at all — "tokensUnavailable"
#      stays null, unchanged from #479's own original exemption.
#   6. A dispatches[] entry that is ALREADY measured is left completely
#      untouched by resolution — "tokensUnavailable" stays null.
#   7. A call still passing the (now-removed) "tokensUnavailable" ARGUMENT is
#      REFUSED outright — rule "token-split-unavailable-argument-removed",
#      naming Task #540/#539 as the replacement — and mutates nothing
#      (report stays draft). Passing an explicit `null` is refused the exact
#      same way as any other value.
#   8. (Task #548) A REAL-harness-shaped journal line — its own
#      description/task/role/kind all null, exactly what a live
#      SubagentStop payload journals — resolves an unmeasured entry via
#      agent_id joined against a local notification, with NO sub-agent
#      transcript file existing anywhere for that agent_id: the journal
#      alone is enough, even once the underlying transcript is gone.
#   9. (Task #548) A resumed agent's TWO real-shaped journal lines, sharing
#      one agent_id whose single local notification freezes "kind: initial"
#      for both — reproducing Task #545's own measured historical failure —
#      still correctly resolve BOTH dispatches[] entries (one "initial", one
#      "rework"), proving the role-only positional match fix (this module no
#      longer requires an exact `kind` match, which used to strand exactly
#      this shape of round).
#   10. (Task #548 rework r1) The GAP GUARD: a role with TWO dispatches[]
#      entries but only ONE local journal line attributed to it (a
#      lost/skipped append for the other round) resolves NEITHER entry from
#      that surviving line — the journal-entry-count vs. dispatches[]-count
#      mismatch is the detectable signature of a fold, and both entries stay
#      honestly unmeasured (a closed-set reason recorded) rather than one of
#      them silently receiving the surviving line's numbers.
#   11. (agent-core Task #551) A dispatches[] entry carrying its OWN recorded
#      (session_id, agent_id) — "Step 0" — resolves DIRECTLY from a journal
#      line keyed on that exact pair, with no <task-notification> ever
#      written for it, and is PREFERRED over a decoy role-based journal line
#      the OLD (Task #548) fallback would otherwise have matched — proving
#      preference, not mere availability.
#   12. (agent-core Task #551) A dispatches[] entry with NEITHER agent_id
#      NOR session_id recorded at all — the exact shape of every report
#      finalized before this field existed, injected directly since
#      report_append_dispatch now refuses to construct it — still resolves
#      exactly as before, via the unchanged role/notification-join fallback.
#   13. (Task #554) A sub-session that stops MORE OFTEN than it has rounds —
#      5 local journal lines for 3 real dispatch rounds of the same role,
#      the exact shape measured live on Task #551's own report. The GAP
#      GUARD correctly refuses the journal (5 != 3); a single resumed
#      agent's transcript carries three genuinely distinct messages, one
#      per round's own real time window. The fix resolves all three rounds
#      to their own distinct, correct values (never the whole-transcript
#      cumulative total landing on round 1 alone, which is what this same
#      fixture proves the FORMER positional fallback did).
#   14. (Task #554) Genuine ambiguity: a role's journal-entry count still
#      does not match its dispatches[] count, and TWO DISTINCT, both still
#      existing, local transcripts are discoverable for that same role (no
#      way to tell which dispatches[] entry belongs to which). Both entries
#      stay honestly unmeasured with a recorded reason — never resolved by
#      guessing one of the two.
#
# Usage: sh tests/mcp-gitlab-report-token-split-refusal.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REP-7 — token split resolved from local journals, otherwise a reason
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
MINE_SCRIPT="$REPO_ROOT/tooling/mine-dispatch-tokens.cjs"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
[ -f "$MINE_SCRIPT" ] || { echo "ERROR: mine-dispatch-tokens.cjs not found at $MINE_SCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-token-split-refusal-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way tests/mcp-gitlab-report.test.sh's
# own runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;
const mineScript = process.env.MINE_SCRIPT;

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-split-resolve-1234567890\n', 'utf8');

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
const reportFinalize = loadTool('report-finalize.cjs');
const reportGet = loadTool('report-get.cjs');
const { renderReportComment } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));

// ---- synthetic "~/.claude/projects" tree, built fresh under WORK_DIR -----
// tools/lib/token-split-resolve.cjs's own MCP_GITLAB_CLAUDE_PROJECTS_DIR
// override (modeled on log-paths.cjs's identical contract) points it here
// instead of the real local machine's own transcript history.
const projectsRoot = path.join(workDir, 'claude-projects');
const projDir = path.join(projectsRoot, 'proj1');
fs.mkdirSync(projDir, { recursive: true });

function writeSession(sessionName, agentId, taskIid, role, subject) {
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
    timestamp: '2026-09-06T09:00:00.000Z',
    sessionId: sessionName,
  };
  fs.writeFileSync(sessionPath, JSON.stringify(line) + '\n', 'utf8');
  return sessionPath;
}

function writeSubagentTranscript(sessionName, agentId, usage) {
  const dir = path.join(projDir, sessionName, 'subagents');
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, 'agent-' + agentId + '.jsonl');
  const line = {
    parentUuid: 'x',
    isSidechain: true,
    agentId,
    message: {
      model: 'claude-sonnet-5',
      id: 'm1',
      type: 'message',
      role: 'assistant',
      content: [],
      usage: {
        input_tokens: usage.input,
        output_tokens: usage.output,
        cache_read_input_tokens: usage.cache_read,
        cache_creation_input_tokens: usage.cache_write,
        cache_creation: { ephemeral_1h_input_tokens: usage.cache_write_1h },
      },
    },
    timestamp: '2026-09-06T09:00:01.000Z',
  };
  fs.writeFileSync(filePath, JSON.stringify(line) + '\n', 'utf8');
  return { sessionPath: path.join(projDir, sessionName + '.jsonl'), filePath };
}

// Same shape as writeSubagentTranscript() above, but ONE file carrying
// SEVERAL usage-bearing messages, each with its own id/timestamp/usage —
// what Case 13 below needs to prove per-round TIME-windowed attribution
// (Task #554) against a single resumed agent's transcript, the same shape
// `bucketAgentMessages()` buckets in production.
function writeSubagentTranscriptMulti(sessionName, agentId, messages) {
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
  return { sessionPath: path.join(projDir, sessionName + '.jsonl'), filePath };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function addMillis(iso, ms) {
  return new Date(Date.parse(iso) + ms).toISOString();
}

function appendJournalLine(entry) {
  const journalPath = path.join(projDir, 'dispatch-token-journal.jsonl');
  fs.appendFileSync(journalPath, JSON.stringify(entry) + '\n', 'utf8');
}

// ---- stub GitLab server: one project, notes keyed per Task iid, in memory
let notesByTask = {};
let nextId = 1;

function notesFor(taskIid) {
  if (!notesByTask[taskIid]) notesByTask[taskIid] = [];
  return notesByTask[taskIid];
}
function findNote(id) {
  for (const taskIid of Object.keys(notesByTask)) {
    const found = notesByTask[taskIid].find((n) => n.id === id);
    if (found) return found;
  }
  return undefined;
}

// Task #477: report_finalize mines route/timing/review/qa/pipelines/code
// itself, directly from GitLab -- this stub must therefore also answer
// resource_label_events, MR discussions, the pipelines list + per-id
// detail, the MR/project resource (target_branch/default_branch), and
// repository/compare. Every default below is EMPTY/ZERO -- the mechanically
// correct mined answer for a synthetic fixture task this stub genuinely
// never gave any label/discussion/pipeline/commit history.
const DEFAULT_BRANCH = 'master';
const DEFAULT_LABEL_EVENTS = [{ action: 'add', label: { name: 'status::backlog' }, created_at: '2026-01-01T00:00:00.000Z' }];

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

    const labelEventsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/resource_label_events$'));
    if (labelEventsMatch && req.method === 'GET') {
      send(200, DEFAULT_LABEL_EVENTS, { 'X-Next-Page': '' });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/pipelines' && req.method === 'GET') {
      send(200, [], { 'X-Next-Page': '' });
      return;
    }
    const pipelineDetailMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/pipelines/(\\d+)$'));
    if (pipelineDetailMatch && req.method === 'GET') {
      send(200, { id: Number(pipelineDetailMatch[1]), status: 'success', duration: 0 });
      return;
    }
    const mrDiscussionsMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)/discussions$'));
    if (mrDiscussionsMatch && req.method === 'GET') {
      send(200, [], { 'X-Next-Page': '' });
      return;
    }
    const mrResourceMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)$'));
    if (mrResourceMatch && req.method === 'GET') {
      send(200, { target_branch: DEFAULT_BRANCH });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID && req.method === 'GET') {
      send(200, { default_branch: DEFAULT_BRANCH });
      return;
    }
    const lastCompareAnswer = null; // this stub always compares to an empty diff
    // Task #1168: the mr-less path reads the changed paths from the trees of the merge base and the branch head. The base
    // is empty and the head holds exactly the paths of the last compare answer, so every changed path was served.
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/merge_base' && req.method === 'GET') {
      send(200, { id: 'stub-base-sha' });
      return;
    }
    if (pathname.startsWith('/api/v4/projects/' + PROJECT_ID + '/repository/commits/') && req.method === 'GET') {
      send(200, { id: 'stub-head-sha' });
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/tree' && req.method === 'GET') {
      const rows = url.searchParams.get('ref') === 'stub-head-sha'
        ? ((lastCompareAnswer && lastCompareAnswer.diffs) || []).map((d) => ({ id: 'h-' + d.new_path, name: d.new_path, type: 'blob', path: d.new_path, mode: '100644' }))
        : [];
      send(200, rows);
      return;
    }
    if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/compare' && req.method === 'GET') {
      send(200, { commits: [], diffs: [] });
      return;
    }
    const issueStateMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)$'));
    if (issueStateMatch && req.method === 'GET') {
      send(200, { state: 'opened', closed_at: null });
      return;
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
        const note = {
          id: nextId++,
          body: parsedBody.body,
          author: { username: 'teststub-architect' },
          created_at: new Date().toISOString(),
        };
        notes.push(note);
        send(201, note);
        return;
      }
    } else {
      const noteId = Number(notesBaseMatch[2]);
      const note = findNote(noteId);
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

const NULL_SPLIT = { input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null };
const MEASURED_SPLIT = { input: 100, output: 50, cache_read: 10, cache_write: 5, cache_write_1h: 2, tokens: 165 };
const VALID_FIELDS = { code: { commits: 1, files_changed: 1, loc_added: 1, loc_removed: 0, modules: ['tooling'], tests_added: 0 } };

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = projectsRoot;

  let taskIid = 9000;
  async function freshTask() {
    taskIid += 1;
    const open = await reportOpen.handler({ taskIid, issue: null, branch: 'task/' + taskIid + '-x' });
    assertTrue('setup-report-open-' + taskIid, open.isError === false, JSON.stringify(open));
    return taskIid;
  }

  // #551: agent_id/session_id are now REQUIRED at append time. Every
  // existing case in this file exercises the OLDER role/notification-join
  // fallback deliberately (Task #548's own mechanism) — the dummy pair
  // below (`report-entry-<iid>` / `report-session-<iid>`) never coincides
  // with any of this file's OWN journal/notification fixture agent ids
  // ("a1", "agentt2", ... below), so Step 0 (agent-core Task #551) always
  // finds zero local journal lines for it, defers via its own gap guard,
  // and every case still resolves exactly through the fallback path it
  // always did — proving that path is untouched, never merely assuming it.
  async function appendEntry(iid, role, kind, split) {
    const res = await reportAppendDispatch.handler({
      taskIid: iid,
      entry: Object.assign(
        { role, kind, model: { family: 'sonnet', id: 'claude-sonnet-5' }, agent_id: 'report-entry-' + iid, session_id: 'report-session-' + iid },
        split,
      ),
    });
    assertTrue('setup-append-' + iid, res.isError === false, JSON.stringify(res));
  }

  function finalizeArgs(iid, extra) {
    return Object.assign(
      {
        taskIid: iid,
        mr: null,
        adoptionEntryText: 'no adoption entry: test',
        followUpsText: 'no follow-ups',
        fields: VALID_FIELDS,
      },
      extra || {},
    );
  }

  // ===== Case 1: journal line resolves an all-null entry, no caller input =
  const t1 = await freshTask();
  await appendEntry(t1, 'coder', 'initial', NULL_SPLIT);
  appendJournalLine({
    schema: 'dispatch-token-journal/1',
    ts: '2026-09-06T10:00:00.000Z',
    session_id: 's1',
    agent_id: 'a1',
    agent_type: 'Explore',
    description: 'coder · #' + t1 + ' · do thing',
    task: t1,
    role: 'coder',
    kind: 'initial',
    started: '2026-09-06T09:59:00.000Z',
    ended: '2026-09-06T10:00:00.000Z',
    input: 11,
    output: 22,
    cache_read: 33,
    cache_write: 44,
    cache_write_1h: 5,
    agent_transcript_path: '/nowhere/agent-a1.jsonl',
  });
  const r1 = await reportFinalize.handler(finalizeArgs(t1));
  assertTrue('case1-finalize-ok', r1.isError === false, JSON.stringify(r1));
  const t1After = JSON.parse((await reportGet.handler({ taskIid: t1 })).content[0].text).report;
  assertTrue('case1-finalized', t1After.draft === false, JSON.stringify(t1After));
  assertEq('case1-input', t1After.dispatches[0].input, 11);
  assertEq('case1-output', t1After.dispatches[0].output, 22);
  assertEq('case1-cache-read', t1After.dispatches[0].cache_read, 33);
  assertEq('case1-cache-write', t1After.dispatches[0].cache_write, 44);
  assertEq('case1-cache-write-1h', t1After.dispatches[0].cache_write_1h, 5);
  assertEq('case1-tokens', t1After.dispatches[0].tokens, 11 + 22 + 33 + 44);
  assertEq('case1-tokens-unavailable-null', t1After.tokensUnavailable, null);

  // ===== Case 2: no journal, transcript fallback -- cross-checked against
  // mine-dispatch-tokens.cjs's own CLI on the identical fixture file =====
  const t2 = await freshTask();
  await appendEntry(t2, 'coder', 'initial', NULL_SPLIT);
  const t2Usage = { input: 7, output: 13, cache_read: 2, cache_write: 9, cache_write_1h: 1 };
  const t2SessionName = 'session-t2';
  const t2AgentId = 'agentt2';
  writeSession(t2SessionName, t2AgentId, t2, 'coder', 'do the thing');
  const t2Files = writeSubagentTranscript(t2SessionName, t2AgentId, t2Usage);
  // MR !645 rework round 1 (Reviewer-caught): the disciplined shape closes
  // a round explicitly the instant its dispatch returns — an entry still
  // carrying "ended: null" is a genuinely IN-PROGRESS window and is no
  // longer a usable bucketing target at all (tools/lib/window-usability.cjs's
  // own isUsableWindow, now applied inside token-split-resolve.cjs's own
  // Step 0.5/Step 2). This case is about the JOURNAL/TRANSCRIPT resolution
  // itself, not about that guard, so it closes the round first, the same as
  // production always should.
  const t2Close = await reportPatchDispatch.handler({ taskIid: t2, seq: 1, patch: { close: true } });
  assertTrue('setup-close-' + t2, t2Close.isError === false, JSON.stringify(t2Close));
  const r2 = await reportFinalize.handler(finalizeArgs(t2));
  assertTrue('case2-finalize-ok', r2.isError === false, JSON.stringify(r2));
  const t2After = JSON.parse((await reportGet.handler({ taskIid: t2 })).content[0].text).report;
  assertTrue('case2-finalized', t2After.draft === false, JSON.stringify(t2After));
  assertEq('case2-tokens-unavailable-null', t2After.tokensUnavailable, null);
  // Cross-check: run the REAL oracle directly against the same fixture file.
  const oracleOut = execFileSync(
    process.execPath,
    [mineScript, '--session', t2Files.sessionPath, '--agent-id', t2AgentId],
    { encoding: 'utf8' },
  );
  const oracle = JSON.parse(oracleOut);
  assertEq('case2-matches-oracle-input', t2After.dispatches[0].input, oracle.input);
  assertEq('case2-matches-oracle-output', t2After.dispatches[0].output, oracle.output);
  assertEq('case2-matches-oracle-cache-read', t2After.dispatches[0].cache_read, oracle.cache_read);
  assertEq('case2-matches-oracle-cache-write', t2After.dispatches[0].cache_write, oracle.cache_write);
  assertEq('case2-matches-oracle-cache-write-1h', t2After.dispatches[0].cache_write_1h, oracle.cache_write_1h);
  assertEq('case2-matches-oracle-tokens', t2After.dispatches[0].tokens, oracle.tokens);
  assertEq('case2-input-value', t2After.dispatches[0].input, t2Usage.input);

  // ===== Case 3: notification found, transcript file itself is gone ======
  const t3 = await freshTask();
  await appendEntry(t3, 'coder', 'initial', NULL_SPLIT);
  writeSession('session-t3', 'agentt3', t3, 'coder', 'do the thing'); // no matching subagents file written
  const r3 = await reportFinalize.handler(finalizeArgs(t3));
  assertTrue('case3-finalize-ok', r3.isError === false, JSON.stringify(r3));
  const t3After = JSON.parse((await reportGet.handler({ taskIid: t3 })).content[0].text).report;
  assertTrue('case3-finalized', t3After.draft === false, JSON.stringify(t3After));
  assertEq('case3-reason-transcript-gone', t3After.tokensUnavailable, 'transcript-gone');
  assertTrue('case3-still-null-split', t3After.dispatches[0].input === null, JSON.stringify(t3After.dispatches[0]));

  // ===== Case 4: neither journal nor any local notification exists =======
  const t4 = await freshTask();
  await appendEntry(t4, 'coder', 'initial', NULL_SPLIT);
  const r4 = await reportFinalize.handler(finalizeArgs(t4));
  assertTrue('case4-finalize-ok', r4.isError === false, JSON.stringify(r4));
  const t4After = JSON.parse((await reportGet.handler({ taskIid: t4 })).content[0].text).report;
  assertTrue('case4-finalized', t4After.draft === false, JSON.stringify(t4After));
  assertEq('case4-reason-interrupted', t4After.tokensUnavailable, 'dispatch-interrupted-unreadable');

  // ===== Case 5: empty dispatches[] still needs no reason at all =========
  const t5 = await freshTask();
  const r5 = await reportFinalize.handler(finalizeArgs(t5));
  assertTrue('case5-finalize-ok', r5.isError === false, JSON.stringify(r5));
  const t5After = JSON.parse((await reportGet.handler({ taskIid: t5 })).content[0].text).report;
  assertEq('case5-tokens-unavailable-null', t5After.tokensUnavailable, null);

  // ===== Case 6: an already-measured entry is left completely untouched ==
  const t6 = await freshTask();
  await appendEntry(t6, 'coder', 'initial', MEASURED_SPLIT);
  const r6 = await reportFinalize.handler(finalizeArgs(t6));
  assertTrue('case6-finalize-ok', r6.isError === false, JSON.stringify(r6));
  const t6After = JSON.parse((await reportGet.handler({ taskIid: t6 })).content[0].text).report;
  assertEq('case6-input-untouched', t6After.dispatches[0].input, MEASURED_SPLIT.input);
  assertEq('case6-tokens-unavailable-null', t6After.tokensUnavailable, null);

  // ===== Case 7: the removed "tokensUnavailable" ARGUMENT is refused ======
  const t7 = await freshTask();
  await appendEntry(t7, 'coder', 'initial', NULL_SPLIT);
  const r7 = await reportFinalize.handler(finalizeArgs(t7, { tokensUnavailable: 'transcript rotated away' }));
  assertTrue(
    'case7-argument-refused',
    r7.isError === true && /token-split-unavailable-argument-removed/.test(r7.content[0].text),
    JSON.stringify(r7),
  );
  assertTrue('case7-names-replacement', /dispatch-token-journal/.test(r7.content[0].text) && /sub-agent transcript/.test(r7.content[0].text) && /token-split-reason\.cjs/.test(r7.content[0].text), JSON.stringify(r7));
  const t7After = JSON.parse((await reportGet.handler({ taskIid: t7 })).content[0].text).report;
  assertTrue('case7-still-draft', t7After.draft === true, JSON.stringify(t7After));

  const r7null = await reportFinalize.handler(finalizeArgs(t7, { tokensUnavailable: null }));
  assertTrue(
    'case7-null-also-refused',
    r7null.isError === true && /token-split-unavailable-argument-removed/.test(r7null.content[0].text),
    JSON.stringify(r7null),
  );

  // ===== Case 8 (Task #548): a REAL-harness-shaped journal line -- its own
  // description/task/role/kind all null, exactly what a live SubagentStop
  // payload journals (Task #548's own measurement) -- attributed ONLY via
  // agent_id joined against a local <task-notification>, never against the
  // journal entry's own (always-null) task field. No sub-agent transcript
  // file exists anywhere for this agentId, proving the fix resolves the
  // split from the journal ALONE, even after the underlying transcript is
  // gone.
  const t8 = await freshTask();
  await appendEntry(t8, 'coder', 'initial', NULL_SPLIT);
  const t8AgentId = 'agentt8';
  writeSession('session-t8', t8AgentId, t8, 'coder', 'do the thing');
  appendJournalLine({
    schema: 'dispatch-token-journal/1',
    ts: '2026-09-06T10:00:00.000Z',
    session_id: 'session-t8',
    agent_id: t8AgentId,
    agent_type: 'coder',
    description: null,
    task: null,
    role: null,
    kind: null,
    started: '2026-09-06T09:59:00.000Z',
    ended: '2026-09-06T10:00:00.000Z',
    input: 21,
    output: 32,
    cache_read: 3,
    cache_write: 4,
    cache_write_1h: 0,
    agent_transcript_path: '/nowhere/agent-agentt8.jsonl',
  });
  const r8 = await reportFinalize.handler(finalizeArgs(t8));
  assertTrue('case8-finalize-ok', r8.isError === false, JSON.stringify(r8));
  const t8After = JSON.parse((await reportGet.handler({ taskIid: t8 })).content[0].text).report;
  assertEq('case8-tokens-unavailable-null', t8After.tokensUnavailable, null);
  assertEq('case8-input', t8After.dispatches[0].input, 21);
  assertEq('case8-output', t8After.dispatches[0].output, 32);
  assertEq('case8-cache-read', t8After.dispatches[0].cache_read, 3);
  assertEq('case8-cache-write', t8After.dispatches[0].cache_write, 4);
  assertEq('case8-tokens', t8After.dispatches[0].tokens, 21 + 32 + 3 + 4);

  // ===== Case 9 (Task #548): a RESUMED agent across TWO rounds of DIFFERENT
  // kind ("initial" then "rework r1") -- reproducing Task #545's own
  // measured historical failure directly. TWO real-shaped journal lines
  // (task/role/kind/description all null) share the SAME agent_id, whose
  // ONE local notification (parseNotifications() keeps only the LAST) names
  // "kind: initial" for BOTH -- proving the fix's role-only positional
  // match still correctly resolves the SECOND (rework) dispatches[] entry,
  // which the OLD (role, kind) matching rule would have stranded exactly
  // the way #545's own rework rounds were measured to strand.
  const t9 = await freshTask();
  await appendEntry(t9, 'coder', 'initial', NULL_SPLIT);
  await appendEntry(t9, 'coder', 'rework', NULL_SPLIT);
  const t9AgentId = 'agentt9';
  // The LAST notification's own subject carries no "rework r<N>" prefix --
  // parseNotifications() therefore attributes kind:"initial" to this WHOLE
  // agent_id, even though the report's own second dispatch is "rework".
  writeSession('session-t9', t9AgentId, t9, 'coder', 'residual splits');
  appendJournalLine({
    schema: 'dispatch-token-journal/1',
    ts: '2026-09-06T11:00:00.000Z',
    session_id: 'session-t9',
    agent_id: t9AgentId,
    agent_type: 'coder',
    description: null,
    task: null,
    role: null,
    kind: null,
    started: '2026-09-06T10:59:00.000Z',
    ended: '2026-09-06T11:00:00.000Z',
    input: 100,
    output: 20,
    cache_read: 5,
    cache_write: 3,
    cache_write_1h: 0,
    agent_transcript_path: '/nowhere/agent-agentt9.jsonl',
  });
  appendJournalLine({
    schema: 'dispatch-token-journal/1',
    ts: '2026-09-06T11:10:00.000Z',
    session_id: 'session-t9',
    agent_id: t9AgentId,
    agent_type: 'coder',
    description: null,
    task: null,
    role: null,
    kind: null,
    started: '2026-09-06T11:00:00.000Z',
    ended: '2026-09-06T11:10:00.000Z',
    input: 50,
    output: 12,
    cache_read: 2,
    cache_write: 1,
    cache_write_1h: 0,
    agent_transcript_path: '/nowhere/agent-agentt9.jsonl',
  });
  const r9 = await reportFinalize.handler(finalizeArgs(t9));
  assertTrue('case9-finalize-ok', r9.isError === false, JSON.stringify(r9));
  const t9After = JSON.parse((await reportGet.handler({ taskIid: t9 })).content[0].text).report;
  assertEq('case9-tokens-unavailable-null', t9After.tokensUnavailable, null);
  assertTrue('case9-both-entries-still-role-coder', t9After.dispatches[0].role === 'coder' && t9After.dispatches[1].role === 'coder', JSON.stringify(t9After.dispatches));
  assertTrue('case9-kind-preserved-from-report-not-notification', t9After.dispatches[0].kind === 'initial' && t9After.dispatches[1].kind === 'rework', JSON.stringify(t9After.dispatches));
  assertEq('case9-first-round-input', t9After.dispatches[0].input, 100);
  assertEq('case9-second-round-rework-input', t9After.dispatches[1].input, 50);
  assertEq('case9-second-round-rework-output', t9After.dispatches[1].output, 12);
  assertEq('case9-second-round-rework-tokens', t9After.dispatches[1].tokens, 50 + 12 + 2 + 1);

  // ===== Case 10 (Task #548 rework r1): the GAP GUARD -- a role with TWO
  // dispatches[] entries but only ONE local journal line attributed to it
  // (simulating a lost/skipped append for the other round) must NOT resolve
  // either entry from that single journal line -- a count mismatch is the
  // detectable signature of a fold, and this call must leave both entries
  // honestly unmeasured rather than apply the surviving line's numbers to
  // whichever entry the positional match would otherwise have reached.
  const t10 = await freshTask();
  await appendEntry(t10, 'coder', 'initial', NULL_SPLIT);
  await appendEntry(t10, 'coder', 'rework', NULL_SPLIT);
  const t10AgentId = 'agentt10';
  writeSession('session-t10', t10AgentId, t10, 'coder', 'residual splits');
  // Only ONE journal line for a role that genuinely has TWO rounds -- the
  // count mismatch this guard exists to catch. No sub-agent transcript file
  // is written either, so step 2 cannot rescue anything -- isolating the
  // guard itself.
  appendJournalLine({
    schema: 'dispatch-token-journal/1',
    ts: '2026-09-06T12:00:00.000Z',
    session_id: 'session-t10',
    agent_id: t10AgentId,
    agent_type: 'coder',
    description: null,
    task: null,
    role: null,
    kind: null,
    started: '2026-09-06T11:59:00.000Z',
    ended: '2026-09-06T12:00:00.000Z',
    input: 999,
    output: 999,
    cache_read: 999,
    cache_write: 999,
    cache_write_1h: 0,
    agent_transcript_path: '/nowhere/agent-agentt10.jsonl',
  });
  const r10 = await reportFinalize.handler(finalizeArgs(t10));
  assertTrue('case10-finalize-ok', r10.isError === false, JSON.stringify(r10));
  const t10After = JSON.parse((await reportGet.handler({ taskIid: t10 })).content[0].text).report;
  assertTrue('case10-first-round-still-unmeasured', t10After.dispatches[0].input === null, JSON.stringify(t10After.dispatches[0]));
  assertTrue('case10-second-round-still-unmeasured', t10After.dispatches[1].input === null, JSON.stringify(t10After.dispatches[1]));
  assertTrue(
    'case10-honest-reason-recorded',
    t10After.tokensUnavailable === 'transcript-gone' || t10After.tokensUnavailable === 'dispatch-interrupted-unreadable',
    JSON.stringify(t10After.tokensUnavailable),
  );

  // ===== Case 11 (agent-core Task #551): Step 0 resolves DIRECTLY from the
  // entry's own recorded (session_id, agent_id) -- no <task-notification>
  // ever written for that agent_id at all -- and is PREFERRED over a decoy
  // role-based journal line that the OLD (Task #548) fallback would
  // otherwise have picked up, proving preference rather than mere
  // availability.
  const t11 = await freshTask();
  await appendEntry(t11, 'coder', 'initial', NULL_SPLIT);
  const t11Report = JSON.parse((await reportGet.handler({ taskIid: t11 })).content[0].text).report;
  const t11Entry = t11Report.dispatches[0];
  // agent-core Task #613: "session_id" is no longer caller-supplied input at
  // append time -- the MCP server derives it itself from its own
  // CLAUDE_CODE_SESSION_ID process environment variable. agent-core Task
  // #614: that variable is forced absent for THIS RUNNER PROCESS, explicitly,
  // by the `env -u CLAUDE_CODE_SESSION_ID` this file's own final `node`
  // invocation is launched under (the same spelling every sibling in this
  // family already uses) -- never merely assumed absent from whatever
  // ambient environment happens to run this test, which broke the moment a
  // dispatched Claude Code session (itself carrying the variable) ran it. So
  // the entry's own persisted "session_id" is deterministically null, together
  // with "session_id_unavailable: true" (the server's own honest "tried and
  // could not derive one" marker, report-schema.cjs's buildDispatchEntry) --
  // never the old "always a caller-supplied non-empty string" shape this
  // assertion used to check, a rule Task #613 deliberately abolishes.
  // "agent_id" stays genuine caller input, unaffected, still a non-empty
  // string.
  assertTrue(
    'case11-entry-has-recorded-key',
    typeof t11Entry.agent_id === 'string' && t11Entry.agent_id !== '' &&
      t11Entry.session_id === null && t11Entry.session_id_unavailable === true,
    JSON.stringify(t11Entry),
  );
  // The DECOY: a real <task-notification> + journal line for a DIFFERENT
  // agent_id, same role, same Task -- exactly the shape the OLD role-based
  // fallback (Task #548) would resolve from if Step 0 did not run first.
  const t11DecoyAgentId = 'decoy-agent-t11';
  writeSession('session-t11-decoy', t11DecoyAgentId, t11, 'coder', 'decoy dispatch');
  appendJournalLine({
    schema: 'dispatch-token-journal/1',
    ts: '2026-09-06T08:00:00.000Z',
    session_id: 'session-t11-decoy',
    agent_id: t11DecoyAgentId,
    agent_type: 'coder',
    description: 'coder · #' + t11 + ' · decoy dispatch',
    task: t11,
    role: 'coder',
    kind: 'initial',
    started: '2026-09-06T07:59:00.000Z',
    ended: '2026-09-06T08:00:00.000Z',
    input: 111111,
    output: 222222,
    cache_read: 333333,
    cache_write: 444444,
    cache_write_1h: 0,
    agent_transcript_path: '/nowhere/agent-decoy.jsonl',
  });
  // The REAL line, keyed on the entry's OWN recorded (session_id, agent_id)
  // -- real-harness-shaped (task/role/kind/description all null), and no
  // <task-notification> exists anywhere for THIS agent_id.
  appendJournalLine({
    schema: 'dispatch-token-journal/1',
    ts: '2026-09-06T09:00:00.000Z',
    session_id: t11Entry.session_id,
    agent_id: t11Entry.agent_id,
    agent_type: 'coder',
    description: null,
    task: null,
    role: null,
    kind: null,
    started: '2026-09-06T08:59:00.000Z',
    ended: '2026-09-06T09:00:00.000Z',
    input: 7,
    output: 8,
    cache_read: 9,
    cache_write: 10,
    cache_write_1h: 0,
    agent_transcript_path: '/nowhere/agent-' + t11Entry.agent_id + '.jsonl',
  });
  const r11 = await reportFinalize.handler(finalizeArgs(t11));
  assertTrue('case11-finalize-ok', r11.isError === false, JSON.stringify(r11));
  const t11After = JSON.parse((await reportGet.handler({ taskIid: t11 })).content[0].text).report;
  assertEq('case11-tokens-unavailable-null', t11After.tokensUnavailable, null);
  assertEq('case11-resolved-via-recorded-key-input', t11After.dispatches[0].input, 7);
  assertEq('case11-resolved-via-recorded-key-output', t11After.dispatches[0].output, 8);
  assertEq('case11-resolved-via-recorded-key-tokens', t11After.dispatches[0].tokens, 7 + 8 + 9 + 10);
  assertTrue(
    'case11-not-resolved-via-decoy-role-match',
    t11After.dispatches[0].input !== 111111,
    'Step 0 (the recorded agent_id/session_id key) must be preferred over the role-based decoy: ' + JSON.stringify(t11After.dispatches[0]),
  );

  // ===== Case 12 (agent-core Task #551): a dispatches[] entry with NO
  // recorded agent_id/session_id at all -- the exact shape of every report
  // finalized BEFORE this field existed -- must still resolve exactly as it
  // did before this Task, via the OLD role/notification-join fallback.
  // report_append_dispatch itself now REFUSES an entry missing either
  // field, so this pre-#551 shape is injected directly into the stub's own
  // note store, the same technique tests/mcp-gitlab-report.test.sh's own
  // "Case 22" sweep tests already use for a shape report_append_dispatch's
  // own validation refuses to construct. Deliberately NOT `freshTask()` —
  // that calls report_open, which would ALREADY mint a note for this Task,
  // and injecting a second one directly (below) would then leave TWO
  // report-shaped notes on the same Task, refused outright by
  // findReportNote's own "report-note-duplicate" guard (#514) as soon as
  // anything tries to read it back.
  taskIid += 1;
  const t12 = taskIid;
  const t12Report = {
    schema: 'kekrop-task-report/1',
    task: t12,
    issue: null,
    branch: 'task/' + t12 + '-legacy-no-agent-id',
    mr: null,
    dispatches: [
      {
        seq: 1,
        role: 'coder',
        kind: 'initial',
        model: { family: 'sonnet', id: 'sonnet-5' },
        // No agent_id/session_id keys at all -- additive/optional on the
        // document (this file's own header, and REP-TOKEN-1).
        started: '2026-09-06T09:59:00.000Z',
        ended: '2026-09-06T10:00:00.000Z',
        input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null,
      },
    ],
    draft: true,
    adoptionEntryText: null,
    followUpsText: null,
  };
  notesFor(String(t12)).push({
    id: nextId++,
    body: renderReportComment(t12Report),
    author: { username: 'teststub-architect' },
    created_at: new Date().toISOString(),
  });
  writeSession('session-t12', 'agentt12', t12, 'coder', 'do the thing (legacy shape)');
  appendJournalLine({
    schema: 'dispatch-token-journal/1',
    ts: '2026-09-06T10:00:00.000Z',
    session_id: 'session-t12',
    agent_id: 'agentt12',
    agent_type: 'coder',
    description: 'coder · #' + t12 + ' · do the thing (legacy shape)',
    task: t12,
    role: 'coder',
    kind: 'initial',
    started: '2026-09-06T09:59:00.000Z',
    ended: '2026-09-06T10:00:00.000Z',
    input: 41,
    output: 52,
    cache_read: 6,
    cache_write: 7,
    cache_write_1h: 0,
    agent_transcript_path: '/nowhere/agent-agentt12.jsonl',
  });
  const r12 = await reportFinalize.handler(finalizeArgs(t12));
  assertTrue('case12-finalize-ok', r12.isError === false, JSON.stringify(r12));
  const t12After = JSON.parse((await reportGet.handler({ taskIid: t12 })).content[0].text).report;
  assertEq('case12-tokens-unavailable-null', t12After.tokensUnavailable, null);
  assertEq('case12-resolved-via-fallback-input', t12After.dispatches[0].input, 41);
  assertEq('case12-resolved-via-fallback-output', t12After.dispatches[0].output, 52);
  assertEq('case12-resolved-via-fallback-tokens', t12After.dispatches[0].tokens, 41 + 52 + 6 + 7);

  // ===== Case 13 (Task #554): a sub-session stops MORE OFTEN than it has
  // rounds — 5 local journal lines for 3 real dispatch rounds of the same
  // role, the exact shape measured live on Task #551's own report. The GAP
  // GUARD correctly refuses to trust the journal for this role (5 != 3);
  // resolution must fall through to the transcript, and the fix must split
  // that ONE resumed agent's transcript by real per-message TIME against
  // each round's own window, never by count or position. The three
  // messages below are deliberately placed relative to each round's own
  // server-stamped "started" such that a POSITIONAL match (the defect this
  // Task replaces) would land the WHOLE-TRANSCRIPT total (10 + 20 + 30 =
  // 60) on round 1 alone and leave rounds 2/3 null — exactly what this test
  // would see if that fallback were reintroduced.
  const t13 = await freshTask();
  await appendEntry(t13, 'coder', 'initial', NULL_SPLIT);
  await sleep(50);
  await appendEntry(t13, 'coder', 'rework', NULL_SPLIT);
  await sleep(50);
  await appendEntry(t13, 'coder', 'rework', NULL_SPLIT);
  const t13Before = JSON.parse((await reportGet.handler({ taskIid: t13 })).content[0].text).report;
  const t13Round1Started = t13Before.dispatches[0].started;
  const t13Round2Started = t13Before.dispatches[1].started;
  const t13Round3Started = t13Before.dispatches[2].started;

  const t13AgentId = 'agentt13';
  writeSession('session-t13', t13AgentId, t13, 'coder', 'residual splits');
  writeSubagentTranscriptMulti('session-t13', t13AgentId, [
    { id: 'm1', ts: addMillis(t13Round1Started, 5), usage: { input: 1, output: 2, cache_read: 3, cache_write: 4, cache_write_1h: 0 } },
    { id: 'm2', ts: addMillis(t13Round2Started, 5), usage: { input: 5, output: 5, cache_read: 5, cache_write: 5, cache_write_1h: 0 } },
    { id: 'm3', ts: addMillis(t13Round3Started, 5), usage: { input: 10, output: 10, cache_read: 5, cache_write: 5, cache_write_1h: 0 } },
  ]);
  // 5 journal lines for a role with only 3 real rounds — the count mismatch
  // itself, values deliberately irrelevant/bogus (never trusted once the
  // GAP GUARD refuses this role). Each line's own agent_id ('agentt13')
  // deliberately never coincides with the dispatches[] entries' own dummy
  // recorded agent_id ('report-entry-<iid>', appendEntry()'s own fixture
  // pair) -- Step 0 (Task #551) therefore always finds zero matches here
  // and defers, exactly as intended; this case exercises step 1/2 only.
  for (let i = 0; i < 5; i += 1) {
    appendJournalLine({
      schema: 'dispatch-token-journal/1',
      ts: '2026-09-06T13:0' + i + ':00.000Z',
      session_id: 'session-t13',
      agent_id: t13AgentId,
      agent_type: 'coder',
      description: null,
      task: t13,
      role: 'coder',
      kind: 'initial',
      started: '2026-09-06T12:59:00.000Z',
      ended: '2026-09-06T13:0' + i + ':00.000Z',
      input: 999999,
      output: 999999,
      cache_read: 999999,
      cache_write: 999999,
      cache_write_1h: 0,
      agent_transcript_path: path.join(projDir, 'session-t13', 'subagents', 'agent-' + t13AgentId + '.jsonl'),
    });
  }
  // MR !645 rework round 1 (Reviewer-caught): rounds 1/2 were already closed
  // by round-2/round-3's own auto-close (report_append_dispatch's own
  // "AUTO-CLOSES ANY DISPATCH WINDOW STILL OPEN" — see that file's header);
  // round 3 is the LAST one appended and nothing ever closes it. An entry
  // still carrying "ended: null" is a genuinely IN-PROGRESS window and is no
  // longer a usable bucketing target (tools/lib/window-usability.cjs's own
  // isUsableWindow, now applied inside Step 0.5/Step 2) — this case is about
  // per-round TIME-windowed attribution, not that guard, so it closes round
  // 3 explicitly, the same as production always should.
  const t13Close = await reportPatchDispatch.handler({ taskIid: t13, seq: 3, patch: { close: true } });
  assertTrue('setup-close-' + t13, t13Close.isError === false, JSON.stringify(t13Close));
  const r13 = await reportFinalize.handler(finalizeArgs(t13));
  assertTrue('case13-finalize-ok', r13.isError === false, JSON.stringify(r13));
  const t13After = JSON.parse((await reportGet.handler({ taskIid: t13 })).content[0].text).report;
  assertEq('case13-tokens-unavailable-null', t13After.tokensUnavailable, null);
  assertEq('case13-round1-tokens', t13After.dispatches[0].tokens, 10);
  assertEq('case13-round2-tokens', t13After.dispatches[1].tokens, 20);
  assertEq('case13-round3-tokens', t13After.dispatches[2].tokens, 30);
  assertTrue(
    'case13-no-cumulative-total-on-round1',
    t13After.dispatches[0].tokens !== 60,
    'round 1 must never carry the whole-transcript cumulative total: ' + JSON.stringify(t13After.dispatches[0]),
  );

  // ===== Case 14 (Task #554): genuine ambiguity — the journal-entry count
  // still does not match the dispatches[] count for this role, AND two
  // DISTINCT, both still-existing, local transcripts are discoverable for
  // it. There is no way to tell which dispatches[] entry belongs to which
  // agent without guessing — both entries must stay honestly unmeasured,
  // with a recorded reason, rather than one of the two transcripts being
  // picked arbitrarily.
  const t14 = await freshTask();
  await appendEntry(t14, 'coder', 'initial', NULL_SPLIT);
  await appendEntry(t14, 'coder', 'rework', NULL_SPLIT);
  const t14AgentA = 'agentt14a';
  const t14AgentB = 'agentt14b';
  writeSubagentTranscript('session-t14a', t14AgentA, { input: 1, output: 1, cache_read: 1, cache_write: 1, cache_write_1h: 0 });
  writeSubagentTranscript('session-t14b', t14AgentB, { input: 2, output: 2, cache_read: 2, cache_write: 2, cache_write_1h: 0 });
  // THREE journal lines against only TWO dispatches[] entries (the count
  // mismatch), split across the two distinct agent transcripts above.
  appendJournalLine({
    schema: 'dispatch-token-journal/1', ts: '2026-09-06T14:00:00.000Z', session_id: 'session-t14a', agent_id: t14AgentA,
    agent_type: 'coder', description: null, task: t14, role: 'coder', kind: 'initial',
    started: '2026-09-06T13:59:00.000Z', ended: '2026-09-06T14:00:00.000Z',
    input: 1, output: 1, cache_read: 1, cache_write: 1, cache_write_1h: 0,
    agent_transcript_path: path.join(projDir, 'session-t14a', 'subagents', 'agent-' + t14AgentA + '.jsonl'),
  });
  appendJournalLine({
    schema: 'dispatch-token-journal/1', ts: '2026-09-06T14:05:00.000Z', session_id: 'session-t14a', agent_id: t14AgentA,
    agent_type: 'coder', description: null, task: t14, role: 'coder', kind: 'initial',
    started: '2026-09-06T14:00:00.000Z', ended: '2026-09-06T14:05:00.000Z',
    input: 1, output: 1, cache_read: 1, cache_write: 1, cache_write_1h: 0,
    agent_transcript_path: path.join(projDir, 'session-t14a', 'subagents', 'agent-' + t14AgentA + '.jsonl'),
  });
  appendJournalLine({
    schema: 'dispatch-token-journal/1', ts: '2026-09-06T14:10:00.000Z', session_id: 'session-t14b', agent_id: t14AgentB,
    agent_type: 'coder', description: null, task: t14, role: 'coder', kind: 'rework',
    started: '2026-09-06T14:05:00.000Z', ended: '2026-09-06T14:10:00.000Z',
    input: 2, output: 2, cache_read: 2, cache_write: 2, cache_write_1h: 0,
    agent_transcript_path: path.join(projDir, 'session-t14b', 'subagents', 'agent-' + t14AgentB + '.jsonl'),
  });
  const r14 = await reportFinalize.handler(finalizeArgs(t14));
  assertTrue('case14-finalize-ok', r14.isError === false, JSON.stringify(r14));
  const t14After = JSON.parse((await reportGet.handler({ taskIid: t14 })).content[0].text).report;
  assertTrue('case14-round1-still-unmeasured', t14After.dispatches[0].input === null, JSON.stringify(t14After.dispatches[0]));
  assertTrue('case14-round2-still-unmeasured', t14After.dispatches[1].input === null, JSON.stringify(t14After.dispatches[1]));
  assertTrue(
    'case14-honest-reason-recorded',
    t14After.tokensUnavailable === 'transcript-gone' || t14After.tokensUnavailable === 'dispatch-interrupted-unreadable',
    JSON.stringify(t14After.tokensUnavailable),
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
    'OK: all mcp-gitlab-report-token-split-refusal.test.sh cases passed (report_finalize resolves an ' +
      'unmeasured dispatches[] entry\'s token split itself -- journal, then transcript, cross-checked against ' +
      'mine-dispatch-tokens.cjs\'s own CLI, then a machine-readable reason it writes itself when neither has ' +
      'data; an empty dispatches[] and an already-measured entry both stay exactly as before; the removed ' +
      '"tokensUnavailable" argument is refused outright, including an explicit null; a real-harness-shaped ' +
      '(null task/role/kind) journal line resolves via agent_id alone with no transcript file needed, a ' +
      'resumed agent\'s initial+rework rounds sharing one frozen-kind notification both resolve via the ' +
      'role-only positional match, and the GAP GUARD leaves BOTH of a role\'s entries honestly unmeasured ' +
      'when its own journal-entry count does not match its own dispatches[] count, never folding a ' +
      'surviving line\'s numbers onto the wrong round; agent-core Task #551: a dispatches[] entry carrying ' +
      'its own recorded agent_id/session_id resolves DIRECTLY from that key, preferred over a role-based ' +
      'decoy journal line, with no <task-notification> needed at all, and a pre-#551 entry with neither ' +
      'field still resolves exactly as before, via the unchanged notification-join fallback; Task #554: a ' +
      'sub-session that stops more often than it has rounds still resolves every round to its own correct, ' +
      'distinct value via real per-message TIME windowing rather than the whole-transcript cumulative total ' +
      'landing on round 1 alone, and a genuinely ambiguous multi-transcript role stays honestly unmeasured ' +
      'with a recorded reason rather than guessing one of the two)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

env -u CLAUDE_CODE_SESSION_ID TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" MINE_SCRIPT="$MINE_SCRIPT" node "$RUNNER"
