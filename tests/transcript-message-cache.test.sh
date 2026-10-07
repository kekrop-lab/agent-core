#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/transcript-message-cache.cjs (agent-core
# Task #602) — the incremental, append-only reader that makes the all-null
# dispatches[] sweep affordable once it runs on every report-touching MCP
# call instead of once at report_finalize. Proves the property tests the
# Task's own text demands, not merely a handful of anecdotes:
#
#   - ten consecutive warm sweeps over an unchanged fixture are
#     byte-identical to one;
#   - a run interleaved with real file appends matches one cold full read
#     performed at the very end;
#   - a warm sweep over an unchanged transcript performs NO open of that
#     file at all (asserted via the module's own test-only open counter,
#     never inferred from timing);
#   - cold and warm answers agree exactly;
#   - a shrunk/truncated transcript forces a full re-read rather than
#     trusting a stale offset;
#   - deleting the sidecar cache changes only cost, never the answer;
#   - bucketAgentMessagesCached() agrees, byte-for-byte, with mine-dispatch-
#     tokens.cjs's own uncached bucketAgentMessages() over the identical
#     transcript+windows.
#
# Every transcript/cache file lives under this file's own scratch WORK_DIR —
# never the real machine's own ~/.claude/projects, and never
# tests/fixtures/.
#
# Self-contained: no token, no network, no real GitLab call, no dependency
# on this machine's own local transcript history.
#
# Deliberately at the repository ROOT, outside every vendored layer —
# nothing here is added to .claude/instructions.yml and the drift manifest
# does not grow.
#
# Usage: sh tests/transcript-message-cache.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   REP-TOKEN-19 (the cache answers what a cold read would)
#   REP-TOKEN-20 (the cache changes only the cost)

# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MODULE="$REPO_ROOT/tooling/transcript-message-cache.cjs"
MINE_SCRIPT="$REPO_ROOT/tooling/mine-dispatch-tokens.cjs"

[ -f "$MODULE" ] || { echo "ERROR: module not found at $MODULE" >&2; exit 1; }
[ -f "$MINE_SCRIPT" ] || { echo "ERROR: mine-dispatch-tokens.cjs not found at $MINE_SCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/transcript-message-cache-test.$$)"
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

const [, , modulePath, mineScript, workDir] = process.argv;
const cache = require(modulePath);
const mdt = require(mineScript);

function ok(name, cond, detail) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + name + (detail ? ' ' + detail : ''));
}

function sortedEntries(map) {
  return JSON.stringify([...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
}

function line(id, inputTokens, ts) {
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

// --- Case set 1: cold read, warm read (no open), ten consecutive sweeps ---
const tp1 = path.join(workDir, 'agent-case1.jsonl');
fs.writeFileSync(tp1, line('m1', 10, '2026-09-11T00:00:01.000Z') + line('m2', 20, '2026-09-11T00:00:02.000Z'));

cache._resetDebugOpenCountForTests();
const cold1 = cache.getMessagesIncremental(tp1);
ok('cold-read-opens-file-once', cache._getDebugOpenCountForTests() === 1, 'got=' + cache._getDebugOpenCountForTests());
ok('cold-read-message-count', cold1.size === 2, 'got=' + cold1.size);
ok('cold-read-m1-input', cold1.get('m1').usage.input_tokens === 10);
ok('cold-read-m2-input', cold1.get('m2').usage.input_tokens === 20);

cache._resetDebugOpenCountForTests();
const warm1 = cache.getMessagesIncremental(tp1);
ok('warm-read-performs-no-open', cache._getDebugOpenCountForTests() === 0, 'got=' + cache._getDebugOpenCountForTests());
ok('warm-read-matches-cold-read', sortedEntries(warm1) === sortedEntries(cold1));

let tenSweepsIdentical = true;
for (let i = 0; i < 10; i++) {
  const swept = cache.getMessagesIncremental(tp1);
  if (sortedEntries(swept) !== sortedEntries(cold1)) tenSweepsIdentical = false;
}
ok('ten-consecutive-sweeps-byte-identical-to-one', tenSweepsIdentical);

// --- Case set 2: interleaved appends match one cold full read at the end -
const tp2 = path.join(workDir, 'agent-case2.jsonl');
fs.writeFileSync(tp2, line('a1', 5, '2026-09-11T01:00:01.000Z'));
cache.getMessagesIncremental(tp2); // warm the cache on the first line

fs.appendFileSync(tp2, line('a2', 7, '2026-09-11T01:00:02.000Z'));
cache.getMessagesIncremental(tp2); // incremental tail read #1

fs.appendFileSync(tp2, line('a3', 9, '2026-09-11T01:00:03.000Z'));
const interleaved = cache.getMessagesIncremental(tp2); // incremental tail read #2

// Supersede a1 with a later checkpoint value (the streaming-checkpoint-then-
// final case this module's own header describes) — a later read of the SAME
// message.id must overwrite, never sum.
fs.appendFileSync(tp2, line('a1', 55, '2026-09-11T01:00:04.000Z'));
const interleavedFinal = cache.getMessagesIncremental(tp2);

const coldFinal = mdt.dedupMessages(tp2);
ok(
  'interleaved-appends-equal-one-cold-full-read-at-the-end',
  sortedEntries(interleavedFinal) === sortedEntries(coldFinal),
  'interleaved=' + sortedEntries(interleavedFinal) + ' cold=' + sortedEntries(coldFinal),
);
ok('interleaved-supersede-overwrites-not-sums', interleavedFinal.get('a1').usage.input_tokens === 55, 'got=' + interleavedFinal.get('a1').usage.input_tokens);
void interleaved; // read above only to exercise the intermediate incremental step

// --- Case set 3: a partial trailing line (still being written) is never
// counted until it grows a full trailing newline -----------------------
const tp3 = path.join(workDir, 'agent-case3.jsonl');
fs.writeFileSync(tp3, line('p1', 1, '2026-09-11T02:00:01.000Z'));
// Append a line with NO trailing newline yet (still "being written").
fs.appendFileSync(tp3, JSON.stringify({ message: { id: 'p2', usage: { input_tokens: 2, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }, timestamp: '2026-09-11T02:00:02.000Z' }));
const partial = cache.getMessagesIncremental(tp3);
ok('partial-trailing-line-not-yet-counted', partial.size === 1 && !partial.has('p2'), 'got size=' + partial.size);
// Now the writer finishes the line.
fs.appendFileSync(tp3, '\n');
const completed = cache.getMessagesIncremental(tp3);
ok('completed-trailing-line-now-counted', completed.size === 2 && completed.has('p2'), 'got size=' + completed.size);

// --- Case set 4: shrink/truncation forces a full re-read, never a stale
// offset -------------------------------------------------------------------
const tp4 = path.join(workDir, 'agent-case4.jsonl');
fs.writeFileSync(tp4, line('s1', 1, '2026-09-11T03:00:01.000Z') + line('s2', 2, '2026-09-11T03:00:02.000Z') + line('s3', 3, '2026-09-11T03:00:03.000Z'));
cache.getMessagesIncremental(tp4); // warm the cache at 3 lines
fs.writeFileSync(tp4, line('t1', 9, '2026-09-11T03:01:01.000Z')); // shrink + replace content entirely
const afterShrink = cache.getMessagesIncremental(tp4);
ok('shrunk-file-drops-stale-entries', !afterShrink.has('s1') && !afterShrink.has('s2') && !afterShrink.has('s3'), JSON.stringify([...afterShrink.keys()]));
ok('shrunk-file-full-reread-picks-up-new-content', afterShrink.has('t1') && afterShrink.get('t1').usage.input_tokens === 9);

// --- Case set 5: deleting the sidecar cache changes only cost, never the
// answer --------------------------------------------------------------------
const tp5 = path.join(workDir, 'agent-case5.jsonl');
fs.writeFileSync(tp5, line('d1', 11, '2026-09-11T04:00:01.000Z') + line('d2', 22, '2026-09-11T04:00:02.000Z'));
const withCache = cache.getMessagesIncremental(tp5);
const cachePath5 = cache.cachePathForTranscript(tp5);
ok('sidecar-cache-file-created', fs.existsSync(cachePath5));
fs.rmSync(cachePath5);
cache._resetDebugOpenCountForTests();
const afterDelete = cache.getMessagesIncremental(tp5);
ok('deleted-cache-still-answers-correctly', sortedEntries(afterDelete) === sortedEntries(withCache));
ok('deleted-cache-costs-a-real-open-again', cache._getDebugOpenCountForTests() === 1, 'got=' + cache._getDebugOpenCountForTests());

// --- Case set 6: bucketAgentMessagesCached() agrees with mine-dispatch-
// tokens.cjs's own uncached bucketAgentMessages() over identical windows --
const tp6 = path.join(workDir, 'agent-case6.jsonl');
fs.writeFileSync(
  tp6,
  line('w1', 10, '2026-09-11T05:00:01.000Z') +
    line('w2', 20, '2026-09-11T05:00:05.000Z') +
    line('w3', 30, '2026-09-11T05:00:09.000Z'),
);
const windows = [
  { seq: 1, role: 'coder', kind: 'initial', started: '2026-09-11T05:00:00.000Z', ended: '2026-09-11T05:00:04.000Z' },
  { seq: 2, role: 'coder', kind: 'rework', started: '2026-09-11T05:00:04.000Z', ended: null },
];
const uncached = mdt.bucketAgentMessages(tp6, windows);
const viaCache = cache.bucketAgentMessagesCached(tp6, windows);
const flatten = (byWindow) => JSON.stringify([...byWindow.entries()].sort((a, b) => a[0] - b[0]));
ok('bucketAgentMessagesCached-matches-uncached-byWindow', flatten(viaCache.byWindow) === flatten(uncached.byWindow), 'cached=' + flatten(viaCache.byWindow) + ' uncached=' + flatten(uncached.byWindow));
ok('bucketAgentMessagesCached-matches-uncached-unbucketed', JSON.stringify(viaCache.unbucketed) === JSON.stringify(uncached.unbucketed));

// --- Case set 7: getMessagesIncremental() throws on a genuinely absent
// transcript (never invents a "found nothing, but why" answer) -----------
let threwOnMissing = false;
try {
  cache.getMessagesIncremental(path.join(workDir, 'does-not-exist.jsonl'));
} catch {
  threwOnMissing = true;
}
ok('missing-transcript-throws-rather-than-guesses', threwOnMissing);
CASESEOF

CASES_OUT="$(node "$WORK_DIR/module-cases.cjs" "$MODULE" "$MINE_SCRIPT" "$WORK_DIR")"
FAIL_LINES="$(printf '%s\n' "$CASES_OUT" | grep '^FAIL' || true)"
assert_eq "module cases: no FAIL lines (full output below on failure)" "" "$FAIL_LINES"
if [ -n "$FAIL_LINES" ]; then
  FAILURES="$FAILURES
--- full harness output ---
$CASES_OUT"
fi

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: tooling/transcript-message-cache.cjs — cold read (one real open) vs. warm read (zero opens, identical answer), ten consecutive sweeps byte-identical to one, appends interleaved with reads matching one cold full read at the end (including a checkpoint-then-final message.id overwrite, never a sum), a partial trailing line withheld until it grows a real newline, a shrunk/truncated file forcing a full re-read rather than a stale offset, a deleted sidecar cache costing a real re-open but never changing the answer, bucketAgentMessagesCached() agreeing byte-for-byte with mine-dispatch-tokens.cjs's own uncached bucketAgentMessages(), and a genuinely missing transcript throwing rather than guessing"
  exit 0
fi

echo "$FAIL_COUNT case(s) failed:" >&2
printf '%s\n' "$FAILURES" >&2
exit 1
