#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TOKEN-17 - a journal-only vanished transcript classifies as transcript-gone
# ---------------------------------------------------------------------------
# Oracle for REP-TOKEN-17 (docs/report/tokens.md): residual all-null entries
# are classified by whether any known transcript is gone. A transcript known
# only through the dispatch-token journal's `agent_transcript_path` (no
# <task-notification> anywhere) and since deleted classifies the entry as
# `transcript-gone`, not `dispatch-interrupted-unreadable`.
#
# Cases (resolveTokenSplit called directly, a synthetic projects tree):
#   1. Agent-scoped route: two rounds of one agent but ONE journal line (the
#      gap guard defers the journal match) whose transcript path does not
#      exist -> nothing measured, reason "transcript-gone".
#   2. Role-scoped route: two coder rounds, no agent_id on the entries, one
#      role-attributed journal line naming a vanished transcript ->
#      nothing measured, "transcript-gone".
#   3. Control: no journal line and no notification at all -> the entry stays
#      unmeasured with "dispatch-interrupted-unreadable" (the distinction is
#      real, not a blanket relabelling).
#
# Deliberately at the repository ROOT, outside every vendored layer; picked up
# by the shared mcp-gitlab-test CI job's tests/mcp-gitlab-*.test.sh glob.
# Self-contained: no token, no network, no real transcript history
# (MCP_GITLAB_CLAUDE_PROJECTS_DIR points into this file's scratch directory).
#
# Usage: sh tests/mcp-gitlab-token-split-residual-classification.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-token-split-residual-classification-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell expands nothing in the Node source below.
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

function freshRoot(name) {
  const root = path.join(workDir, name);
  fs.mkdirSync(path.join(root, 'proj1'), { recursive: true });
  process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = root;
  return path.join(root, 'proj1');
}

const { resolveTokenSplit } = require(path.join(toolsDir, 'lib', 'token-split-resolve.cjs'));

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertEq(label, actual, expected) {
  if (actual !== expected) fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}

function entry(extra) {
  return Object.assign(
    {
      seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: '2026-09-06T09:59:00.000Z', ended: '2026-09-06T10:00:00.000Z',
      input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null,
    },
    extra,
  );
}

function journalLine(extra) {
  return JSON.stringify(Object.assign(
    {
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
      input: null,
      output: null,
      cache_read: null,
      cache_write: null,
      cache_write_1h: null,
      agent_transcript_path: null,
    },
    extra,
  )) + '\n';
}

// Case 1: agent-scoped route. Two rounds of one agent against ONE journal line: the gap guard defers
// the journal match, so the entries stay unmeasured and the only trace left is the vanished path.
{
  const projDir = freshRoot('case1');
  const gone = path.join(projDir, 's1', 'subagents', 'agent-a1.jsonl');
  fs.writeFileSync(path.join(projDir, 'dispatch-token-journal.jsonl'), journalLine({ input: 1, output: 2, cache_read: 3, cache_write: 4, cache_write_1h: 0, agent_transcript_path: gone }), 'utf8');
  const res = resolveTokenSplit({ dispatches: [entry({ agent_id: 'a1', session_id: 's1' }), entry({ seq: 2, kind: 'rework', agent_id: 'a1', session_id: 's1', started: '2026-09-06T10:00:00.000Z', ended: '2026-09-06T10:05:00.000Z' })], taskIid: 4101 });
  assertEq('case1-nothing-measured', res.resolvedSeqs.length, 0);
  assertEq('case1-reason-transcript-gone', res.reason, 'transcript-gone');
}

// Case 2: role-scoped route (the entry records no agent_id).
{
  const projDir = freshRoot('case2');
  const gone = path.join(projDir, 's2', 'subagents', 'agent-a2.jsonl');
  fs.writeFileSync(
    path.join(projDir, 'dispatch-token-journal.jsonl'),
    journalLine({ session_id: 's2', agent_id: 'a2', task: 4102, role: 'coder', kind: 'initial', input: 1, output: 2, cache_read: 3, cache_write: 4, cache_write_1h: 0, agent_transcript_path: gone }),
    'utf8',
  );
  const res = resolveTokenSplit({ dispatches: [entry({}), entry({ seq: 2, kind: 'rework', started: '2026-09-06T10:00:00.000Z', ended: '2026-09-06T10:05:00.000Z' })], taskIid: 4102 });
  assertEq('case2-nothing-measured', res.resolvedSeqs.length, 0);
  assertEq('case2-reason-transcript-gone', res.reason, 'transcript-gone');
}

// Case 3: control — nothing was ever found for this dispatch.
{
  freshRoot('case3');
  const res = resolveTokenSplit({ dispatches: [entry({ agent_id: 'a9', session_id: 's9' })], taskIid: 4103 });
  assertEq('case3-nothing-measured', res.resolvedSeqs.length, 0);
  assertEq('case3-reason-interrupted-unreadable', res.reason, 'dispatch-interrupted-unreadable');
}

if (failCount > 0) {
  process.stderr.write(failures.join('\n') + '\n');
  process.stdout.write('FAIL: ' + failCount + ' case(s) failed\n');
  process.exit(1);
}
process.stdout.write('OK: token-split residual classification: all cases passed\n');
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
