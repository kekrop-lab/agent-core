#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TRDIR-1 - a token-split pool spanning more than one project directory is never trusted
# ---------------------------------------------------------------------------
# Oracle for the cross-project Task-iid collision Task #600 (Issue #595)
# fixed: `tools/lib/token-split-resolve.cjs` used to discover its
# candidates by bare Task IID across EVERY local Claude Code project
# directory under `~/.claude/projects`, on the false premise (its own
# former header text) that an iid is "a global, unambiguous key". It is
# unique only WITHIN one GitLab project — this machine routinely holds
# transcripts for several projects whose numbering overlaps (measured live:
# agent-core Task #320 and kekrop-framework-back Task #320 both existed at
# once) — and the bare-iid join could either (benign) strand a readable,
# present transcript as "dispatch-interrupted-unreadable" when two
# projects' candidates both survived, or (dangerous) silently fold a
# FOREIGN project's journal numbers onto THIS project's report when a
# coincidental per-role line-count match fooled the old GAP GUARD.
#
# This file is a SIBLING of tests/mcp-gitlab-report-token-split-refusal.test.sh
# (which already covers the single-project-directory shape exhaustively) —
# kept separate rather than folded in, since its own fixture genuinely needs
# a projects-root with MORE THAN ONE project directory, the one dimension
# that file's own fixture deliberately never has.
#
# Deliberately at the repository ROOT, outside every vendored layer —
# nothing here is added to .claude/instructions.yml and the drift manifest
# does not grow. Picked up by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own
# (`.claude/skills/coder/project_patterns.md`, "Wiring a new test file"),
# and check-tests-wired (execution-evidence, not text-scanning) stays green
# automatically once tests/lib/mark-ran.sh below has run — see this
# repository's own scripts/check-tests-wired.cjs header.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP server this file starts itself, on loopback (127.0.0.1, ephemeral
# port), using Node's stdlib `http` module (the same recipe
# tests/mcp-gitlab-report-token-split-refusal.test.sh already uses), a
# throwaway PAT file written into a scratch directory, AND a synthetic
# "~/.claude/projects" tree built entirely under this file's own WORK_DIR
# and pointed at via MCP_GITLAB_CLAUDE_PROJECTS_DIR
# (tools/lib/token-split-resolve.cjs's own override contract) — never the
# real local machine's own transcript history.
#
# Scenarios:
#   1. TWO local project directories ("projA", "projB") each dispatch the
#      SAME Task iid for the SAME role ("coder") — projA is this report's
#      own REAL dispatch (its own recorded agent_id, a resumed sub-session
#      whose local journal stopped MORE OFTEN than it has real rounds — the
#      exact "5 lines for 2 rounds" shape measured live on Task #600 — so
#      Step 0's own per-agent gap guard correctly defers); projB is a
#      FOREIGN dispatch of the identical iid+role, its own distinct
#      agent_id, with deliberately huge/distinguishable token numbers. The
#      fix (Step 0.5, keyed on the entry's own recorded agent_id alone,
#      never Task iid+role) must resolve the dispatch from projA's own real
#      transcript, via real per-message TIME windowing, and projB's numbers
#      must never appear anywhere in the result.
#   2. A LEGACY dispatches[] entry pair (no agent_id/session_id recorded at
#      all — the shape of every report finalized before agent-core Task
#      #551) whose bare-iid+role journal candidates are split ONE apiece
#      across projA and projB — a coincidental per-role COUNT MATCH against
#      this report's own two legacy entries, pooled across two different
#      project directories, is exactly the "dangerous half" Issue #595/Task
#      #600 describe: the OLD gap guard would have trusted it and folded
#      each foreign project's own numbers onto the wrong entry. The fix
#      must refuse (both entries stay honestly unmeasured, a recorded
#      reason) rather than guess through it.
#
# Usage: sh tests/mcp-gitlab-report-token-split-cross-project.test.sh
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

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-token-split-cross-project-test.$$)"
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

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-split-cross-project-1234567890\n', 'utf8');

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

// ---- synthetic "~/.claude/projects" tree, TWO project directories --------
// tools/lib/token-split-resolve.cjs's own MCP_GITLAB_CLAUDE_PROJECTS_DIR
// override (modeled on log-paths.cjs's identical contract) points it here
// instead of the real local machine's own transcript history. Unlike
// tests/mcp-gitlab-report-token-split-refusal.test.sh's own single-`proj1`
// fixture, THIS file's whole point is more than one project directory.
const projectsRoot = path.join(workDir, 'claude-projects');
const projA = path.join(projectsRoot, 'projA');
const projB = path.join(projectsRoot, 'projB');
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
    timestamp: '2026-09-11T09:00:00.000Z',
    sessionId: sessionName,
  };
  fs.writeFileSync(sessionPath, JSON.stringify(line) + '\n', 'utf8');
  return sessionPath;
}

function writeSubagentTranscriptMulti(projDir, sessionName, agentId, messages) {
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

function addMillis(iso, ms) {
  return new Date(Date.parse(iso) + ms).toISOString();
}

function appendJournalLine(projDir, entry) {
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

function finalizeArgs(iid, extra) {
  return Object.assign(
    {
      taskIid: iid,
      mr: null,
      adoptionEntryText: 'no adoption entry: test',
      followUpsText: 'no follow-ups',
      fields: { code: { commits: 1, files_changed: 1, loc_added: 1, loc_removed: 0, modules: ['tooling'], tests_added: 0 } },
    },
    extra || {},
  );
}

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

  // ===== Case 1: cross-project Task-iid+role collision, entry HAS its own
  // recorded agent_id — the real shape measured on Task #600. projA is the
  // REAL dispatch: its own agent_id, whose local journal stopped MORE OFTEN
  // than it has rounds (2 raw lines for 1 real round), so Step 0's own
  // per-agent gap guard correctly defers. projB dispatches the SAME Task
  // iid, the SAME role, a DIFFERENT agent_id, with deliberately huge,
  // unmistakable numbers — if the old bare-iid+role join were still in
  // play, this is exactly the shape that could strand the entry (two
  // existing transcripts) or, worse, leak projB's own numbers in. The fix
  // (Step 0.5) must resolve strictly from projA's own real transcript.
  const t1 = await freshTask();
  const t1AgentId = 'realagent-t1';
  const t1SessionName = 'session-t1-real';
  // agent-core Task #613: "session_id" is server-derived now, never caller
  // input — report_append_dispatch below ignores whatever this call's own
  // "entry.session_id" says and stamps CLAUDE_CODE_SESSION_ID instead. This
  // case is about Step 0.5's cross-project agent_id-scoped resolution, not
  // about #613 at all, so the fixture sets the ACTUAL env var this process
  // will be read from to the SAME name the on-disk fixture below uses —
  // exactly modeling a real dispatch whose orchestrating session really is
  // "session-t1-real" — rather than leaving the persisted value to whatever
  // this test runner process's own inherited environment happens to carry.
  const previousSessionIdEnv = process.env.CLAUDE_CODE_SESSION_ID;
  process.env.CLAUDE_CODE_SESSION_ID = t1SessionName;
  const appendReal = await reportAppendDispatch.handler({
    taskIid: t1,
    entry: Object.assign(
      { role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'claude-sonnet-5' }, agent_id: t1AgentId, session_id: t1SessionName },
      NULL_SPLIT,
    ),
  });
  assertTrue('case1-setup-append', appendReal.isError === false, JSON.stringify(appendReal));
  // Restore immediately — never leave this test's own fixture value sitting
  // in the environment for anything that runs afterward in this same
  // process (case 2's own dispatches[] entries below are injected as a raw
  // report note, never through report_append_dispatch, so nothing else in
  // this file actually reads this variable again, but restoring it is the
  // honest thing to do regardless).
  if (previousSessionIdEnv === undefined) delete process.env.CLAUDE_CODE_SESSION_ID;
  else process.env.CLAUDE_CODE_SESSION_ID = previousSessionIdEnv;
  const t1Report = JSON.parse((await reportGet.handler({ taskIid: t1 })).content[0].text).report;
  const t1Started = t1Report.dispatches[0].started;

  // projA: the REAL local project directory for this dispatch.
  writeSession(projA, t1SessionName, t1AgentId, t1, 'coder', 'real dispatch');
  const t1RealUsage = { input: 3, output: 4, cache_read: 5, cache_write: 6, cache_write_1h: 0 };
  writeSubagentTranscriptMulti(projA, t1SessionName, t1AgentId, [
    { id: 'm1', ts: addMillis(t1Started, 5), usage: t1RealUsage },
  ]);
  // 2 raw journal lines for the SAME agent_id (a resumed sub-session that
  // stopped twice for its one real round) -- the exact mismatch that makes
  // Step 0's own per-agent gap guard defer (1 dispatches[] round != 2 raw
  // journal lines for that same agent_id).
  for (let i = 0; i < 2; i += 1) {
    appendJournalLine(projA, {
      schema: 'dispatch-token-journal/1',
      ts: '2026-09-11T09:0' + i + ':00.000Z',
      session_id: t1SessionName,
      agent_id: t1AgentId,
      agent_type: 'coder',
      description: null,
      task: null,
      role: null,
      kind: null,
      started: '2026-09-11T08:59:00.000Z',
      ended: '2026-09-11T09:0' + i + ':00.000Z',
      input: 999999,
      output: 999999,
      cache_read: 999999,
      cache_write: 999999,
      cache_write_1h: 0,
      agent_transcript_path: path.join(projA, t1SessionName, 'subagents', 'agent-' + t1AgentId + '.jsonl'),
    });
  }

  // projB: a FOREIGN local project directory whose own session dispatched
  // the IDENTICAL Task iid, the IDENTICAL role, for its own DIFFERENT
  // agent_id -- the cross-project collision itself.
  const t1DecoyAgentId = 'decoyagent-t1';
  const t1DecoySession = 'session-t1-decoy';
  writeSession(projB, t1DecoySession, t1DecoyAgentId, t1, 'coder', 'foreign dispatch, same iid+role');
  writeSubagentTranscriptMulti(projB, t1DecoySession, t1DecoyAgentId, [
    { id: 'd1', ts: '2026-09-11T09:00:05.000Z', usage: { input: 111111, output: 222222, cache_read: 333333, cache_write: 444444, cache_write_1h: 0 } },
  ]);
  appendJournalLine(projB, {
    schema: 'dispatch-token-journal/1',
    ts: '2026-09-11T09:00:00.000Z',
    session_id: t1DecoySession,
    agent_id: t1DecoyAgentId,
    agent_type: 'coder',
    description: null,
    task: null,
    role: null,
    kind: null,
    started: '2026-09-11T08:59:00.000Z',
    ended: '2026-09-11T09:00:00.000Z',
    input: 111111,
    output: 222222,
    cache_read: 333333,
    cache_write: 444444,
    cache_write_1h: 0,
    agent_transcript_path: path.join(projB, t1DecoySession, 'subagents', 'agent-' + t1DecoyAgentId + '.jsonl'),
  });

  // MR !645 rework round 1 (Reviewer-caught): a round still carrying
  // "ended: null" is a genuinely IN-PROGRESS window and is no longer a
  // usable bucketing target at all (tools/lib/window-usability.cjs's own
  // isUsableWindow, now applied inside Step 0.5/Step 2) — this case is
  // about the cross-project agent_id join itself, not that guard, so it
  // closes the round first, the same as production always should.
  const t1Close = await reportPatchDispatch.handler({ taskIid: t1, seq: 1, patch: { close: true } });
  assertTrue('case1-setup-close', t1Close.isError === false, JSON.stringify(t1Close));

  const r1 = await reportFinalize.handler(finalizeArgs(t1));
  assertTrue('case1-finalize-ok', r1.isError === false, JSON.stringify(r1));
  const t1After = JSON.parse((await reportGet.handler({ taskIid: t1 })).content[0].text).report;
  assertEq('case1-tokens-unavailable-null', t1After.tokensUnavailable, null);
  assertEq('case1-input', t1After.dispatches[0].input, t1RealUsage.input);
  assertEq('case1-output', t1After.dispatches[0].output, t1RealUsage.output);
  assertEq('case1-cache-read', t1After.dispatches[0].cache_read, t1RealUsage.cache_read);
  assertEq('case1-cache-write', t1After.dispatches[0].cache_write, t1RealUsage.cache_write);
  assertEq('case1-tokens', t1After.dispatches[0].tokens, t1RealUsage.input + t1RealUsage.output + t1RealUsage.cache_read + t1RealUsage.cache_write);
  assertTrue(
    'case1-foreign-project-contributes-zero',
    t1After.dispatches[0].cache_read !== 333333 && t1After.dispatches[0].input !== 111111,
    'projB\'s own foreign numbers must never appear on this report\'s entry: ' + JSON.stringify(t1After.dispatches[0]),
  );

  // ===== Case 2: the DANGEROUS half -- a LEGACY entry pair (no agent_id at
  // all) whose bare-iid+role journal candidates split ONE apiece across
  // projA and projB, coincidentally summing to this report's own count of
  // two "coder" entries. The OLD gap guard had no notion of "project" at
  // all and would have trusted this pooled count and positionally folded
  // each foreign project's own numbers onto the wrong entry. The fix must
  // refuse -- both entries stay honestly unmeasured.
  taskIid += 1;
  const t2 = taskIid;
  const t2Report = {
    schema: 'kekrop-task-report/1',
    task: t2,
    issue: null,
    branch: 'task/' + t2 + '-legacy-cross-project',
    mr: null,
    dispatches: [
      {
        seq: 1,
        role: 'coder',
        kind: 'initial',
        model: { family: 'sonnet', id: 'sonnet-5' },
        started: '2026-09-11T09:59:00.000Z',
        ended: '2026-09-11T10:00:00.000Z',
        input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null,
      },
      {
        seq: 2,
        role: 'coder',
        kind: 'rework',
        model: { family: 'sonnet', id: 'sonnet-5' },
        started: '2026-09-11T10:00:00.000Z',
        ended: '2026-09-11T10:05:00.000Z',
        input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null,
      },
    ],
    draft: true,
    adoptionEntryText: null,
    followUpsText: null,
  };
  notesFor(String(t2)).push({
    id: nextId++,
    body: renderReportComment(t2Report),
    author: { username: 'teststub-architect' },
    created_at: new Date().toISOString(),
  });

  const t2AgentA = 'legacydecoy-t2-a';
  const t2AgentB = 'legacydecoy-t2-b';
  writeSession(projA, 'session-t2-a', t2AgentA, t2, 'coder', 'legacy decoy A');
  writeSession(projB, 'session-t2-b', t2AgentB, t2, 'coder', 'legacy decoy B');
  // ONE journal line apiece, in DIFFERENT project directories -- pooled
  // (1 + 1 = 2) exactly equals this report's own two "coder" entries, the
  // literal coincidental-count-match this Task exists to close.
  appendJournalLine(projA, {
    schema: 'dispatch-token-journal/1',
    ts: '2026-09-11T10:00:00.000Z',
    session_id: 'session-t2-a',
    agent_id: t2AgentA,
    agent_type: 'coder',
    description: null,
    task: null,
    role: null,
    kind: null,
    started: '2026-09-11T09:59:00.000Z',
    ended: '2026-09-11T10:00:00.000Z',
    input: 100, output: 100, cache_read: 100, cache_write: 100, cache_write_1h: 0,
    agent_transcript_path: '/nowhere/agent-' + t2AgentA + '.jsonl',
  });
  appendJournalLine(projB, {
    schema: 'dispatch-token-journal/1',
    ts: '2026-09-11T10:05:00.000Z',
    session_id: 'session-t2-b',
    agent_id: t2AgentB,
    agent_type: 'coder',
    description: null,
    task: null,
    role: null,
    kind: null,
    started: '2026-09-11T10:00:00.000Z',
    ended: '2026-09-11T10:05:00.000Z',
    input: 200, output: 200, cache_read: 200, cache_write: 200, cache_write_1h: 0,
    agent_transcript_path: '/nowhere/agent-' + t2AgentB + '.jsonl',
  });

  const r2 = await reportFinalize.handler(finalizeArgs(t2));
  assertTrue('case2-finalize-ok', r2.isError === false, JSON.stringify(r2));
  const t2After = JSON.parse((await reportGet.handler({ taskIid: t2 })).content[0].text).report;
  assertTrue('case2-entry1-still-unmeasured', t2After.dispatches[0].input === null, JSON.stringify(t2After.dispatches[0]));
  assertTrue('case2-entry2-still-unmeasured', t2After.dispatches[1].input === null, JSON.stringify(t2After.dispatches[1]));
  assertTrue(
    'case2-honest-reason-recorded',
    t2After.tokensUnavailable === 'transcript-gone' || t2After.tokensUnavailable === 'dispatch-interrupted-unreadable',
    JSON.stringify(t2After.tokensUnavailable),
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
    'OK: all mcp-gitlab-report-token-split-cross-project.test.sh cases passed (a dispatches[] entry ' +
      'carrying its own recorded agent_id resolves strictly from ITS OWN local project directory\'s ' +
      'transcript, via real per-message TIME windowing, even when a DIFFERENT local project directory ' +
      'holds a dispatch of the identical Task iid and role -- that foreign project\'s numbers never ' +
      'appear in the result; and a legacy entry pair with no agent_id at all, whose bare-iid+role journal ' +
      'candidates coincidentally sum to the right count ONLY when pooled across two different project ' +
      'directories, is refused rather than guessed through, both entries staying honestly unmeasured)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
