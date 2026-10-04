#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/dispatch-token-journal.cjs (Task #539,
# extended by Task #548's own `deriveRoundUsage()` fix) — the ONE shared
# implementation of the durable local dispatch-token-journal format both the
# `SubagentStop` hook (tests/subagent-token-journal-hook.test.sh) and
# report_finalize's own read side (tools/lib/token-split-resolve.cjs) reuse.
#
# `deriveRoundUsage()`'s own cases below cross-check against a REAL measured
# sequence of five consecutive stops from Task #545's own live run (recorded
# in Task #548's own description) — proving the derived per-round deltas sum
# back to the exact same cumulative total the raw journal data carried, not
# merely a hand-typed expectation.
#
# Every assertion below runs against the REAL working-tree module, via a
# small Node harness (module-cases.cjs, written under this file's own
# WORK_DIR) that requires it directly and prints one PASS/FAIL line per
# check — the same idiom tests/backfill-dispatch-tokens.test.sh already
# uses for a check that needs to load and compare JSON, not just tokenize
# one command string. The harness ALSO cross-checks
# mineTranscriptUsage()'s own output against tooling/mine-dispatch-tokens.
# cjs's real CLI, run as a real subprocess against the SAME committed
# fixture transcript (tests/fixtures/mine-dispatch-tokens/session-fixture/
# subagents/agent-aaa111.jsonl) — proving the two agree by construction
# (mineTranscriptUsage is a thin wrapper over the SAME exported mineUsage()),
# not merely by two independently-typed expected numbers.
#
# Self-contained: no token, no network, no GitLab API call, no real
# ~/.claude/projects data read. Every journal write happens under this
# file's own scratch WORK_DIR, never inside the fixtures tree.
#
# Usage: sh tests/dispatch-token-journal.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REP-7 — the local dispatch-token journal feeds report_finalize
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MODULE="$REPO_ROOT/tooling/dispatch-token-journal.cjs"
MINE_SCRIPT="$REPO_ROOT/tooling/mine-dispatch-tokens.cjs"
FIXTURE_SESSION="$REPO_ROOT/tests/fixtures/mine-dispatch-tokens/session-fixture.jsonl"
FIXTURE_TRANSCRIPT="$REPO_ROOT/tests/fixtures/mine-dispatch-tokens/session-fixture/subagents/agent-aaa111.jsonl"

[ -f "$MODULE" ] || { echo "ERROR: module not found at $MODULE" >&2; exit 1; }
[ -f "$MINE_SCRIPT" ] || { echo "ERROR: mine-dispatch-tokens.cjs not found at $MINE_SCRIPT" >&2; exit 1; }
[ -f "$FIXTURE_TRANSCRIPT" ] || { echo "ERROR: fixture transcript not found at $FIXTURE_TRANSCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/dispatch-token-journal-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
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
const { execFileSync } = require('child_process');

const [, , modulePath, usageTranscript, workDir, mineScript, sessionFile] = process.argv;
const journal = require(modulePath);

function ok(name, cond, detail) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' ' + detail : ''));
}

// --- journalPathForTranscript ------------------------------------------
const p1 = journal.journalPathForTranscript(path.join(path.sep, 'a', 'b', 'session-x', 'subagents', 'agent-y.jsonl'));
ok('journalPathForTranscript-three-levels-up', p1 === path.join(path.sep, 'a', 'b', 'dispatch-token-journal.jsonl'), 'got=' + p1);

let threwEmpty = false;
try { journal.journalPathForTranscript(''); } catch { threwEmpty = true; }
ok('journalPathForTranscript-throws-on-empty', threwEmpty);

let threwNull = false;
try { journal.journalPathForTranscript(null); } catch { threwNull = true; }
ok('journalPathForTranscript-throws-on-null', threwNull);

// --- parseDispatchLabel --------------------------------------------------
const l1 = journal.parseDispatchLabel('coder · #539 · Capture the dispatch token split');
ok('parseDispatchLabel-role', l1.role === 'coder', 'got=' + l1.role);
ok('parseDispatchLabel-task', l1.task === 539, 'got=' + l1.task);
ok('parseDispatchLabel-kind-initial', l1.kind === 'initial', 'got=' + l1.kind);

const l2 = journal.parseDispatchLabel('coder · #539 · rework r1 fix the thing');
ok('parseDispatchLabel-kind-rework', l2.kind === 'rework', 'got=' + l2.kind);

const l3 = journal.parseDispatchLabel('not a label at all');
ok('parseDispatchLabel-unmatched-all-null', l3.role === null && l3.task === null && l3.kind === null);

const l4 = journal.parseDispatchLabel(undefined);
ok('parseDispatchLabel-non-string-all-null', l4.role === null && l4.task === null && l4.kind === null);

// --- mineTranscriptUsage, cross-checked against the real mine-dispatch-
// tokens.cjs CLI over the SAME committed fixture transcript -------------
const usage = journal.mineTranscriptUsage(usageTranscript);
const cliOut = execFileSync(process.execPath, [mineScript, '--session', sessionFile, '--agent-id', 'aaa111'], { encoding: 'utf8' });
const cli = JSON.parse(cliOut.trim());
const numbersMatch = ['input', 'output', 'cache_read', 'cache_write', 'cache_write_1h'].every((f) => usage[f] === cli[f]);
ok('mineTranscriptUsage-matches-mine-dispatch-tokens-cli-numbers', numbersMatch, 'usage=' + JSON.stringify(usage) + ' cli=' + JSON.stringify(cli));
ok('mineTranscriptUsage-matches-cli-started', usage.started === cli.started, 'usage=' + usage.started + ' cli=' + cli.started);
ok('mineTranscriptUsage-matches-cli-ended', usage.ended === cli.ended, 'usage=' + usage.ended + ' cli=' + cli.ended);

// --- buildJournalEntry ----------------------------------------------------
const entry = journal.buildJournalEntry({
  sessionId: 'sess-1',
  agentId: 'agent-1',
  agentType: 'coder',
  description: 'coder · #539 · Capture the dispatch token split',
  agentTranscriptPath: usageTranscript,
  usage,
});
ok('buildJournalEntry-schema', entry.schema === 'dispatch-token-journal/1', 'got=' + entry.schema);
ok('buildJournalEntry-task', entry.task === 539, 'got=' + entry.task);
ok('buildJournalEntry-role', entry.role === 'coder', 'got=' + entry.role);
ok('buildJournalEntry-kind', entry.kind === 'initial', 'got=' + entry.kind);
ok(
  'buildJournalEntry-numbers-match-usage',
  entry.input === usage.input &&
    entry.output === usage.output &&
    entry.cache_read === usage.cache_read &&
    entry.cache_write === usage.cache_write &&
    entry.cache_write_1h === usage.cache_write_1h,
);
ok('buildJournalEntry-started-ended', entry.started === usage.started && entry.ended === usage.ended);
ok('buildJournalEntry-provenance-path', entry.agent_transcript_path === usageTranscript);

const entryNoUsage = journal.buildJournalEntry({ description: 'not a label' });
ok('buildJournalEntry-defaults-zero-numbers', [entryNoUsage.input, entryNoUsage.output, entryNoUsage.cache_read, entryNoUsage.cache_write, entryNoUsage.cache_write_1h].every((n) => n === 0));
ok('buildJournalEntry-defaults-null-started-ended', entryNoUsage.started === null && entryNoUsage.ended === null);
ok('buildJournalEntry-defaults-null-task-role-kind', entryNoUsage.task === null && entryNoUsage.role === null && entryNoUsage.kind === null);

// --- appendJournalLine / readJournalEntries round trip --------------------
const journalPath = path.join(workDir, 'roundtrip-journal.jsonl');
const beforeAppend = journal.readJournalEntries(journalPath);
ok('readJournalEntries-absent-file-empty-array', Array.isArray(beforeAppend) && beforeAppend.length === 0);

journal.appendJournalLine(journalPath, entry);
journal.appendJournalLine(journalPath, entryNoUsage);
const readBack = journal.readJournalEntries(journalPath);
ok('readJournalEntries-count-after-two-appends', readBack.length === 2, 'got=' + readBack.length);
ok('readJournalEntries-first-entry-task', readBack[0].task === 539, 'got=' + readBack[0].task);
ok('readJournalEntries-second-entry-task-null', readBack[1].task === null, 'got=' + readBack[1].task);

// Malformed-line tolerance: a corrupted line never crashes the reader and
// never masks a later, valid line.
fs.appendFileSync(journalPath, '{not valid json\n');
fs.appendFileSync(journalPath, JSON.stringify({ schema: 'dispatch-token-journal/1', task: 999 }) + '\n');
const readBack2 = journal.readJournalEntries(journalPath);
ok('readJournalEntries-skips-malformed-line', readBack2.length === 3, 'got=' + readBack2.length);
ok('readJournalEntries-last-entry-after-corruption', readBack2[2].task === 999, 'got=' + JSON.stringify(readBack2[2]));

// --- appendJournalLine error cases ----------------------------------------
let threwPath = false;
try { journal.appendJournalLine('', {}); } catch { threwPath = true; }
ok('appendJournalLine-throws-on-empty-path', threwPath);

let threwEntry = false;
try { journal.appendJournalLine(path.join(workDir, 'x.jsonl'), null); } catch { threwEntry = true; }
ok('appendJournalLine-throws-on-null-entry', threwEntry);

// --- deriveRoundUsage (Task #548, "DEFECT 2" fix) -------------------------
// An agent's very first stop: no previous entry, round usage equals the
// freshly-mined cumulative total as-is.
const firstStopUsage = { input: 100, output: 20, cache_read: 5, cache_write: 3, cache_write_1h: 1, started: '2026-09-06T10:00:00.000Z', ended: '2026-09-06T10:05:00.000Z' };
const round1 = journal.deriveRoundUsage(null, firstStopUsage);
ok('deriveRoundUsage-first-stop-numbers-unchanged', round1.input === 100 && round1.output === 20 && round1.cache_read === 5 && round1.cache_write === 3 && round1.cache_write_1h === 1, JSON.stringify(round1));
ok('deriveRoundUsage-first-stop-started-from-usage', round1.started === firstStopUsage.started);
ok('deriveRoundUsage-first-stop-ended-from-usage', round1.ended === firstStopUsage.ended);

// A resumed agent's SECOND stop: the previous entry's own cumulative
// numbers are subtracted out, and `started` becomes the previous entry's
// own `ended` (the real round boundary), never the transcript's first
// message.
const previousEntry = { input: 100, output: 20, cache_read: 5, cache_write: 3, cache_write_1h: 1, started: '2026-09-06T10:00:00.000Z', ended: '2026-09-06T10:05:00.000Z' };
const secondStopUsage = { input: 150, output: 35, cache_read: 9, cache_write: 4, cache_write_1h: 2, started: '2026-09-06T10:00:00.000Z', ended: '2026-09-06T10:12:00.000Z' };
const round2 = journal.deriveRoundUsage(previousEntry, secondStopUsage);
ok('deriveRoundUsage-second-stop-input-delta', round2.input === 50, 'got=' + round2.input);
ok('deriveRoundUsage-second-stop-output-delta', round2.output === 15, 'got=' + round2.output);
ok('deriveRoundUsage-second-stop-cache-read-delta', round2.cache_read === 4, 'got=' + round2.cache_read);
ok('deriveRoundUsage-second-stop-cache-write-delta', round2.cache_write === 1, 'got=' + round2.cache_write);
ok('deriveRoundUsage-second-stop-cache-write-1h-delta', round2.cache_write_1h === 1, 'got=' + round2.cache_write_1h);
ok('deriveRoundUsage-second-stop-started-is-previous-ended', round2.started === previousEntry.ended, 'got=' + round2.started);
ok('deriveRoundUsage-second-stop-ended-is-fresh', round2.ended === secondStopUsage.ended);

// Cross-checked against a real measured sequence (Task #548's own report):
// five consecutive stops of the same agent must derive round totals that
// sum back to the last (cumulative) stop's own total, exactly.
const realStops = [27051338, 59639032, 79159601, 90003683, 100102863];
let prevReal = null;
let realSum = 0;
for (const cumulative of realStops) {
  const stopUsage = { input: cumulative, output: 0, cache_read: 0, cache_write: 0, cache_write_1h: 0, started: 's', ended: 'e' };
  const derived = journal.deriveRoundUsage(prevReal, stopUsage);
  realSum += derived.input;
  prevReal = stopUsage;
}
ok('deriveRoundUsage-real-sequence-sums-to-last-cumulative-total', realSum === realStops[realStops.length - 1], 'got=' + realSum);

// A per-field decrease (never measured on a real dispatch, but never
// trusted uncritically either) is clamped at zero, never propagated
// negative.
const decreasing = journal.deriveRoundUsage({ input: 50, output: 0, cache_read: 0, cache_write: 0, cache_write_1h: 0, ended: 'e1' }, { input: 40, output: 0, cache_read: 0, cache_write: 0, cache_write_1h: 0, started: 's2', ended: 'e2' });
ok('deriveRoundUsage-decrease-clamped-at-zero', decreasing.input === 0, 'got=' + decreasing.input);

// No previous entry at all AND no usage at all: still a well-formed,
// all-null/zero shape, never a crash.
const emptyRound = journal.deriveRoundUsage(null, undefined);
ok('deriveRoundUsage-no-usage-no-previous-all-zero', [emptyRound.input, emptyRound.output, emptyRound.cache_read, emptyRound.cache_write, emptyRound.cache_write_1h].every((n) => n === 0));
ok('deriveRoundUsage-no-usage-no-previous-null-started-ended', emptyRound.started === null && emptyRound.ended === null);
CASESEOF

CASES_OUT="$(node "$WORK_DIR/module-cases.cjs" "$MODULE" "$FIXTURE_TRANSCRIPT" "$WORK_DIR" "$MINE_SCRIPT" "$FIXTURE_SESSION")"
FAIL_LINES="$(printf '%s\n' "$CASES_OUT" | grep '^FAIL' || true)"
assert_eq "module cases: no FAIL lines (full output below on failure)" "" "$FAIL_LINES"
if [ -n "$FAIL_LINES" ]; then
  FAILURES="$FAILURES
--- full harness output ---
$CASES_OUT"
fi

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: tooling/dispatch-token-journal.cjs — journalPathForTranscript, parseDispatchLabel, mineTranscriptUsage (cross-checked against mine-dispatch-tokens.cjs), buildJournalEntry, appendJournalLine/readJournalEntries round-trip and malformed-line tolerance, deriveRoundUsage (first-stop passthrough, second-stop delta, a real measured five-stop sequence summing back to its own last cumulative total, and a decrease clamped at zero), and every documented error case all verified"
  exit 0
fi

echo "$FAIL_COUNT case(s) failed:" >&2
printf '%s\n' "$FAILURES" >&2
exit 1
