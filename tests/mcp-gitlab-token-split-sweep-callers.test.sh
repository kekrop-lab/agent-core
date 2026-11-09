#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TOKEN-15 - handoff_signal and the round-open step sweep the report as a side effect
# ---------------------------------------------------------------------------
# Oracle for the call sites of REP-TOKEN-15 (docs/report/tokens.md): the
# all-null token-split sweep runs on every report-touching call, not once at
# close. report_append_dispatch is pinned by
# tests/mcp-gitlab-report-token-split-open-window-guard.test.sh and
# report_patch_dispatch by tests/mcp-gitlab-report-token-split-cross-entry-copy
# .test.sh; this file pins the other two call sites:
#   1. handoff_signal (a genuinely newly added label): sweeps the Task's
#      report through resolveTokenSplit, fills a resolvable all-null entry from
#      the local dispatch-token journal, persists it, and names the resolved
#      seq in its result ("tokenSplitSweep.resolvedSeqs").
#   2. handoff_signal repeated while the label is already present: makes no
#      request of any kind (no report read, no report write).
#   3. The round-open step shared by status_transition and handoff_accept
#      (round-boundary.cjs openRound): sweeps the report as a side effect of
#      the round declaration and persists the resolved split with it
#      ("tokenSplitResolvedSeqs").
#
# Deliberately at the repository ROOT, outside every vendored layer; picked up
# by the shared tests-core CI job's tests/mcp-gitlab-*.test.sh glob.
# Self-contained: an in-process fake GitLab client and a synthetic
# "~/.claude/projects" tree under this file's own scratch directory
# (MCP_GITLAB_CLAUDE_PROJECTS_DIR), never this machine's real transcripts.
#
# Usage: sh tests/mcp-gitlab-token-split-sweep-callers.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-token-split-sweep-callers-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell expands nothing in the Node source below.
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

// The synthetic projects tree must be set before the resolver reads it.
const projectsRoot = path.join(workDir, 'claude-projects');
const projDir = path.join(projectsRoot, 'proj1');
fs.mkdirSync(projDir, { recursive: true });
process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = projectsRoot;

const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));
const wi = require(path.join(toolsDir, '..', 'work-items.cjs'));
const handoffSignal = require(path.join(toolsDir, 'handoff-signal.cjs'));
const { openRound } = require(path.join(toolsDir, 'lib', 'round-boundary.cjs'));
const { renderReportComment, findReportNote } = require(path.join(toolsDir, 'lib', 'report-schema.cjs'));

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

const PROJECT_ID = 1;

// One journal line, keyed on the (session_id, agent_id) pair the fixture
// entry records: the durable measurement a SubagentStop hook would have left.
fs.writeFileSync(
  path.join(projDir, 'dispatch-token-journal.jsonl'),
  JSON.stringify({
    schema: 'dispatch-token-journal/1',
    ts: '2026-09-06T10:00:00.000Z',
    session_id: 's1',
    agent_id: 'a1',
    agent_type: 'coder',
    description: null,
    task: null,
    role: null,
    kind: null,
    started: '2026-09-06T09:59:00.000Z',
    ended: '2026-09-06T10:00:00.000Z',
    input: 11,
    output: 22,
    cache_read: 33,
    cache_write: 44,
    cache_write_1h: 5,
    agent_transcript_path: null,
  }) + '\n',
  'utf8',
);

let state;
let requestCount;
function newState(taskIid) {
  requestCount = 0;
  state = {
    taskIid,
    labels: new Set(['status::impl']),
    note: {
      id: 9000 + taskIid,
      body: renderReportComment({
        schema: 'kekrop-task-report/1',
        task: taskIid,
        issue: null,
        branch: 'task/' + taskIid + '-sweep-callers',
        mr: null,
        dispatches: [
          {
            seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
            agent_id: 'a1', session_id: 's1',
            started: '2026-09-06T09:59:00.000Z', ended: '2026-09-06T10:00:00.000Z',
            input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null,
          },
        ],
        draft: true,
        adoptionEntryText: null,
        followUpsText: null,
      }),
    },
  };
}
function reportOf() {
  return findReportNote([state.note]).report;
}

const fakeClient = {
  async rest(req) {
    requestCount += 1;
    const base = '/projects/' + PROJECT_ID + '/issues/' + state.taskIid;
    const lastPage = { 'x-next-page': '' };
    if (req.method === 'GET' && req.path === base + '/notes') return { json: [state.note], headers: lastPage };
    if (req.path === base + '/notes/' + state.note.id) {
      if (req.method === 'PUT') state.note.body = req.body.body;
      return { json: state.note, headers: {} };
    }
    if (req.method === 'GET' && req.path === base + '/resource_label_events') return { json: [], headers: lastPage };
    throw new Error('fake client: unexpected request ' + req.method + ' ' + req.path);
  },
};

ctxLib.resolveContext = () => ({ host: 'http://stub.invalid', role: 'coder', projectId: PROJECT_ID });
ctxLib.getClient = () => ({ client: fakeClient, projectId: PROJECT_ID });
ctxLib.getProjectConfig = () => ({ roles: { coder: { username: 'kekrop-coder' } } });
wi.fetchProjectFullPath = async () => 'stub/project';
wi.fetchWorkItemNodeByIid = async () => ({ workItemType: { name: 'Task' } });
wi.parseWidgets = () => ({ labelTitles: Array.from(state.labels) });
wi.patchIssue = async (_client, _projectId, _iid, patch) => {
  requestCount += 1;
  for (const label of patch.addLabels || []) state.labels.add(label);
  return {};
};

async function signal() {
  const res = await handoffSignal.handler({ taskIid: state.taskIid, kind: 'done' });
  if (res.isError !== false) fail('signal-not-an-error', JSON.stringify(res));
  return JSON.parse(res.content[0].text);
}

(async () => {
  // Case 1: handoff_signal sweeps and persists.
  newState(101);
  assertEq('before-sweep-entry-is-all-null', reportOf().dispatches[0].input, null);
  const first = await signal();
  assertEq('case1-signal-added-the-label', first.alreadySignalled, false);
  assertTrue('case1-sweep-attempted', first.tokenSplitSweep && first.tokenSplitSweep.attempted === true, JSON.stringify(first.tokenSplitSweep));
  assertEq('case1-sweep-resolved-seq-1', JSON.stringify(first.tokenSplitSweep.resolvedSeqs), JSON.stringify([1]));
  const swept = reportOf().dispatches[0];
  assertEq('case1-persisted-input', swept.input, 11);
  assertEq('case1-persisted-output', swept.output, 22);
  assertEq('case1-persisted-cache-read', swept.cache_read, 33);
  assertEq('case1-persisted-cache-write', swept.cache_write, 44);
  assertEq('case1-persisted-cache-write-1h', swept.cache_write_1h, 5);
  assertEq('case1-persisted-tokens-is-the-sum', swept.tokens, 11 + 22 + 33 + 44);

  // Case 2: a repeated signal (label already present) touches nothing.
  const bodyBefore = state.note.body;
  const requestsBefore = requestCount;
  const second = await signal();
  assertEq('case2-repeat-is-already-signalled', second.alreadySignalled, true);
  assertEq('case2-repeat-makes-no-request', requestCount - requestsBefore, 0);
  assertEq('case2-repeat-leaves-the-report-untouched', state.note.body, bodyBefore);

  // Case 3: the round-open step sweeps as a side effect of the declaration.
  newState(102);
  const opened = await openRound(fakeClient, PROJECT_ID, 102, 'status::review', {
    dispatch: { role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'a2' },
  });
  assertTrue('case3-round-opened', opened.ok === true, JSON.stringify(opened));
  assertEq('case3-sweep-resolved-seq-1', JSON.stringify(opened.tokenSplitResolvedSeqs), JSON.stringify([1]));
  const afterRound = reportOf();
  assertEq('case3-persisted-seq-1-input', afterRound.dispatches[0].input, 11);
  assertEq('case3-persisted-seq-1-tokens', afterRound.dispatches[0].tokens, 11 + 22 + 33 + 44);
  assertEq('case3-new-round-appended', afterRound.dispatches.length, 2);

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stdout.write('FAIL: ' + failCount + ' case(s) failed\n');
    process.exit(1);
  }
  caseGuard.reached();
  process.stdout.write('OK: token-split sweep call sites (handoff_signal, round-open): all cases passed\n');
})().catch((err) => {
  process.stderr.write('UNEXPECTED ERROR: ' + (err && err.stack ? err.stack : err) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
