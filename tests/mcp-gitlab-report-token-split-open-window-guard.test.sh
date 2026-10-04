#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TOKEN-16 - an open or guess-bounded window is never a bucketing target, only a boundary
#   REP-TOKEN-15 - report_append_dispatch sweeps the report on every append
# ---------------------------------------------------------------------------
# Oracle for a Reviewer-caught correctness gap in
# tools/lib/token-split-resolve.cjs (MR !645 rework round 1, agent-core Task
# #602): Step 0.5 and Step 2 both built their own `windows` argument to
# `bucketAgentMessagesCached()` straight from a dispatches[] entry's
# {seq, role, kind, started, ended} — including a window whose own `ended`
# is still `null` (a genuinely still-open, in-progress dispatch). Since
# `mine-dispatch-tokens.cjs`'s own bucketing partitions PURELY by `started`
# (the BOUNDARY RULE — `ended` is carried for display, never an upper cut),
# a still-open window sitting chronologically last in its own (agent_id) or
# (role) group would silently absorb every message from its own `started`
# onward — including real usage already written by a dispatch that has not
# finished. Because a measured entry is NEVER re-measured, that wrong
# number would freeze PERMANENTLY: no later sweep, and no report_finalize,
# ever corrects it.
#
# THE DIRECT PATH THIS FILE PROVES CLOSED: report_append_dispatch appends an
# entry with "ended: null" BY CONSTRUCTION and then sweeps the SAME report
# in the SAME call (agent-core Task #602's own wiring) — so the newly
# appended entry's own window, still open, sits directly in front of the
# sweep this Task just added, on every single append.
#
# THE FIX PROVEN HERE: both steps now mark a window `excluded: true`
# whenever `tools/lib/window-usability.cjs`'s own shared `isUsableWindow`
# says it is not usable (started/ended both present, and not a GUESSED
# bound) — the SAME predicate `backfill-dispatch-tokens.cjs`/
# `apply-measured-token-splits.cjs` already share, reused rather than a
# third local `ended !== null` copy. An excluded window still fully
# participates in the partition walk as a BOUNDARY (so a still-running
# round's own real-time messages can never bleed backward into an earlier,
# already-closed round's own count either) — it is simply never a
# bucketing TARGET, so its own dispatches[] entry can never be measured
# from it.
#
# WHY THE MCP_GITLAB_CLAUDE_PROJECTS_DIR OVERRIDES ADDED ELSEWHERE ARE NOT
# ENOUGH ON THEIR OWN (the Reviewer's own point): those stop the sweep from
# finding ANY candidate transcript on the real machine those test files
# run on — they prove isolation, never this specific exclusion rule. This
# file instead builds a REAL synthetic project directory with a REAL
# sub-agent transcript carrying genuine usage lines straddling an open
# window's own `started`, and calls `resolveTokenSplit` directly (no MCP
# server, no HTTP stub needed — the function is pure, GitLab-independent).
#
# Deliberately at the repository ROOT, outside every vendored layer.
# Picked up automatically by the shared mcp-gitlab-test CI job's own
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own.
#
# Self-contained: no token, no network, no real GitLab call, no dependency
# on this machine's own real ~/.claude/projects history (MCP_GITLAB_CLAUDE_
# PROJECTS_DIR is pointed at this file's own scratch WORK_DIR throughout).
#
# Usage: sh tests/mcp-gitlab-report-token-split-open-window-guard.test.sh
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
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"
MODULE="$TOOLS_DIR/lib/token-split-resolve.cjs"

[ -f "$MODULE" ] || { echo "ERROR: module not found at $MODULE" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-token-split-open-window-guard-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"
  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]:
  expected [$A_EXPECT]
  got      [$A_ACTUAL]"
}

cat > "$WORK_DIR/module-cases.cjs" <<'CASESEOF'
'use strict';
const fs = require('fs');
const path = require('path');

const [, , modulePath, workDir] = process.argv;

function ok(name, cond, detail) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' ' + detail : ''));
}

// A synthetic "~/.claude/projects" root, entirely under this file's own
// WORK_DIR — never the real machine's own transcript history.
const projectsRoot = path.join(workDir, 'claude-projects');
const projectDir = path.join(projectsRoot, 'proj1');
fs.mkdirSync(projectDir, { recursive: true });
process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = projectsRoot;

// The report itself will be loaded from this env var AFTER it is set, so
// token-split-resolve.cjs's own module-level require() ordering never
// matters here (resolveProjectsRoot() reads the env var live, per call).
const { resolveTokenSplit } = require(modulePath);

const TASK_IID = 900;
const AGENT_ID = 'agent-open-window-guard';
const SESSION_ID = 'sess-open-window-guard';

// The sub-agent transcript both dispatches[] entries below share (a
// RESUMED sub-session, agent_id carried across both rounds) — real usage
// lines straddling seq2's own "started", the exact shape that used to let
// seq2 (still OPEN) silently absorb messages nobody has confirmed belong
// to a finished round.
const subagentsDir = path.join(projectDir, SESSION_ID, 'subagents');
fs.mkdirSync(subagentsDir, { recursive: true });
const transcriptPath = path.join(subagentsDir, `agent-${AGENT_ID}.jsonl`);

function usageLine(id, inputTokens, ts) {
  return (
    JSON.stringify({
      message: {
        id,
        usage: {
          input_tokens: inputTokens,
          output_tokens: 1,
          cache_read_input_tokens: 0,
          cache_creation_input_tokens: 0,
          cache_creation: { ephemeral_1h_input_tokens: 0 },
        },
      },
      timestamp: ts,
    }) + '\n'
  );
}

const SEQ1_STARTED = '2026-09-11T10:00:00.000Z';
const SEQ1_ENDED = '2026-09-11T10:05:00.000Z';
const SEQ2_STARTED = '2026-09-11T10:05:00.000Z'; // seq2 opens exactly where seq1 closed

const transcript =
  // Belongs to seq1's own [SEQ1_STARTED, SEQ2_STARTED) window.
  usageLine('m1', 10, '2026-09-11T10:01:00.000Z') +
  usageLine('m2', 20, '2026-09-11T10:03:00.000Z') +
  // Produced AFTER seq2 opened — real, already-written usage for a round
  // that has NOT finished (seq2's own "ended" is still null). This is the
  // exact data a buggy resolveTokenSplit would fold into seq2.
  usageLine('m3', 999, '2026-09-11T10:06:00.000Z') +
  usageLine('m4', 888, '2026-09-11T10:07:00.000Z');
fs.writeFileSync(transcriptPath, transcript);

const dispatches = [
  {
    seq: 1,
    role: 'coder',
    kind: 'initial',
    model: { family: 'sonnet', id: 'sonnet-5' },
    agent_id: AGENT_ID,
    session_id: SESSION_ID,
    started: SEQ1_STARTED,
    ended: SEQ1_ENDED,
    input: null,
    output: null,
    cache_read: null,
    cache_write: null,
    cache_write_1h: null,
    tokens: null,
  },
  {
    seq: 2,
    role: 'coder',
    kind: 'rework',
    model: { family: 'sonnet', id: 'sonnet-5' },
    agent_id: AGENT_ID,
    session_id: SESSION_ID,
    started: SEQ2_STARTED,
    ended: null, // STILL OPEN — a genuinely in-progress dispatch.
    input: null,
    output: null,
    cache_read: null,
    cache_write: null,
    cache_write_1h: null,
    tokens: null,
  },
];

const { dispatches: resolved, resolvedSeqs } = resolveTokenSplit({ dispatches, taskIid: TASK_IID });

const seq1After = resolved.find((d) => d.seq === 1);
const seq2After = resolved.find((d) => d.seq === 2);

ok('closed-window-seq1-was-resolved', resolvedSeqs.includes(1), 'resolvedSeqs=' + JSON.stringify(resolvedSeqs));
ok('open-window-seq2-was-NOT-resolved', !resolvedSeqs.includes(2), 'resolvedSeqs=' + JSON.stringify(resolvedSeqs));

ok('seq1-input-measured-from-its-own-window-only', seq1After.input === 30, 'got=' + seq1After.input + ' (m1=10 + m2=20, NEVER m3/m4)');
ok('seq1-tokens-excludes-open-window-messages', seq1After.tokens !== null && seq1After.tokens < 900, 'got=' + seq1After.tokens);

ok('seq2-stays-all-null-input', seq2After.input === null, 'got=' + JSON.stringify(seq2After.input));
ok('seq2-stays-all-null-output', seq2After.output === null, 'got=' + JSON.stringify(seq2After.output));
ok('seq2-stays-all-null-cache-read', seq2After.cache_read === null, 'got=' + JSON.stringify(seq2After.cache_read));
ok('seq2-stays-all-null-cache-write', seq2After.cache_write === null, 'got=' + JSON.stringify(seq2After.cache_write));
ok('seq2-stays-all-null-tokens', seq2After.tokens === null, 'got=' + JSON.stringify(seq2After.tokens));

// The open window's own real usage (m3=999, m4=888) must never surface
// ANYWHERE in the result — neither on seq1 (which would be a backward
// bleed across the boundary) nor on seq2 (the defect this file exists to
// prove closed).
const anyEntryCarries999 = resolved.some((d) => d.input === 999 || d.tokens === 999 || d.input === 1887 || d.tokens === 1887);
ok('open-window-usage-never-surfaces-on-any-entry', !anyEntryCarries999, JSON.stringify(resolved));
CASESEOF

CASES_OUT="$(TOOLS_DIR="$TOOLS_DIR" node "$WORK_DIR/module-cases.cjs" "$MODULE" "$WORK_DIR")"
FAIL_LINES="$(printf '%s\n' "$CASES_OUT" | grep '^FAIL' || true)"
assert_eq "module cases: no FAIL lines (full output below on failure)" "" "$FAIL_LINES"
if [ -n "$FAIL_LINES" ]; then
  FAILURES="$FAILURES
--- full harness output ---
$CASES_OUT"
fi

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: tools/lib/token-split-resolve.cjs never resolves a still-open (ended: null) dispatches[] window even when its own resumed-agent transcript already carries real, already-written usage lines past its own 'started' (MR !645 rework round 1) — a closed sibling window in the SAME agent group still resolves normally, from ONLY its own bounded slice, and the open window's own real usage never bleeds backward into it either, proven via a real sub-agent transcript and a direct resolveTokenSplit call, never merely an isolation override"
  exit 0
fi

echo "$FAIL_COUNT case(s) failed:" >&2
printf '%s\n' "$FAILURES" >&2
exit 1
