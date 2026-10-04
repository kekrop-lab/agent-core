#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TOKEN-8 - usage is attributed to an agent by the exact agentId join
#   REP-TOKEN-9 - each message counts once; an unattributable agent is reported, never merged
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/mine-dispatch-tokens.cjs — see #246 (the
# miner) and #245 (the dispatches[] token-field schema in
# REP-TOKEN-1 this miner feeds). Same shape and spirit as
# tests/mine-severity.test.sh (#219): mining is a mechanical tool, this
# oracle is what lets it stay that way.
#
# Same shape and spirit as tests/closing-keyword-guard.test.sh,
# tests/hook-tokenizers.test.sh and tests/mine-severity.test.sh: deliberately
# at the repository ROOT, outside every vendored layer (core/, tooling/,
# stack/*) — consumers vendor the miner, never this repository's test of it;
# nothing here is added to .claude/instructions.yml and the drift manifest
# does not grow. Runs against the WORKING TREE copy of
# tooling/mine-dispatch-tokens.cjs, not a vendored one.
#
# Fixtures: tests/fixtures/mine-dispatch-tokens/ — small, SYNTHETIC transcript
# files committed to the repository (never real session transcript data).
# They cover: the agentId join (parent notification -> sub-agent transcript),
# the message.id dedup (partial then final usage line for the same message),
# an unattributable agent (notification summary that does not match the
# "<role> · #<iid> · <subject>" shape), a "rework r1" label, the 5m/1h
# cache-write split, an OLD-FORMAT label with role recovered via its own
# tool-use-id (#492), and an old-format-SHAPED notification whose tool-use-id
# resolves to an untrusted subagent_type (stays unattributed, never
# fabricates a role).
#
# Self-contained: no token, no network, no GitLab API call, no real
# ~/.claude/projects data read.
#
# Usage: sh tests/mine-dispatch-tokens.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/mine-dispatch-tokens.cjs"
SESSION="$SCRIPT_DIR/fixtures/mine-dispatch-tokens/session-fixture.jsonl"

[ -f "$SCRIPT" ] || { echo "ERROR: miner script not found at $SCRIPT" >&2; exit 1; }
[ -f "$SESSION" ] || { echo "ERROR: fixture session transcript not found at $SESSION" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mine-dispatch-tokens-test.$$)"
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
  expected: $A_EXPECT
  actual:   $A_ACTUAL"
}

# assert_contains <label> <needle> <haystack>
assert_contains() {
  B_LABEL="$1"
  B_NEEDLE="$2"
  B_HAYSTACK="$3"

  case "$B_HAYSTACK" in
    *"$B_NEEDLE"*) return 0 ;;
  esac

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$B_LABEL]:
  expected haystack to contain: $B_NEEDLE
  actual haystack: $B_HAYSTACK"
}

# =====================================================================
# --agent-id — one dispatch at a time
# =====================================================================

# --- aaa111: agentId join + message.id dedup (partial output=1 then
# final output=50 for the same message.id must count once, as the final
# record: input=5+3=8, output=50+30=80, cache_read=0+100=100,
# cache_write=100+20=120, cache_write_1h=0, tokens=308)
OUT_AAA="$(node "$SCRIPT" --session "$SESSION" --agent-id aaa111)"
EXPECT_AAA='{"agentId":"aaa111","role":"coder","task":42,"kind":"initial","subject":"add widget","input":8,"output":80,"cache_read":100,"cache_write":120,"cache_write_1h":0,"tokens":308,"started":"2026-08-22T09:00:01.000Z","ended":"2026-08-22T09:00:03.000Z"}'
assert_eq "agent-id: aaa111 join + dedup" "$EXPECT_AAA" "$OUT_AAA"

# --- bbb222: 5m/1h cache-write split (ephemeral_1h_input_tokens=50 must
# surface as cache_write_1h, while cache_write stays the FULL
# cache_creation_input_tokens=200, not just the 5m half)
OUT_BBB="$(node "$SCRIPT" --session "$SESSION" --agent-id bbb222)"
EXPECT_BBB='{"agentId":"bbb222","role":"reviewer","task":42,"kind":"initial","subject":"review","input":10,"output":40,"cache_read":50,"cache_write":200,"cache_write_1h":50,"tokens":300,"started":"2026-08-22T09:05:01.000Z","ended":"2026-08-22T09:05:01.000Z"}'
assert_eq "agent-id: bbb222 5m/1h split" "$EXPECT_BBB" "$OUT_BBB"

# --- ddd444: rework rN label
OUT_DDD="$(node "$SCRIPT" --session "$SESSION" --agent-id ddd444)"
EXPECT_DDD='{"agentId":"ddd444","role":"coder","task":42,"kind":"rework","subject":"rework r1","input":2,"output":5,"cache_read":500,"cache_write":0,"cache_write_1h":0,"tokens":507,"started":"2026-08-22T09:10:01.000Z","ended":"2026-08-22T09:10:01.000Z"}'
assert_eq "agent-id: ddd444 rework label" "$EXPECT_DDD" "$OUT_DDD"

# --- ccc333: an unattributable agent (notification summary "Verify docs
# mechanics" does not match "<role> · #<iid> · <subject>") — usage is
# still mined, role/task/kind/subject are null, never dropped.
OUT_CCC="$(node "$SCRIPT" --session "$SESSION" --agent-id ccc333)"
EXPECT_CCC='{"agentId":"ccc333","role":null,"task":null,"kind":null,"subject":null,"input":1,"output":1,"cache_read":1,"cache_write":1,"cache_write_1h":0,"tokens":4,"started":"2026-08-22T09:15:01.000Z","ended":"2026-08-22T09:15:01.000Z"}'
assert_eq "agent-id: ccc333 unattributed, not dropped" "$EXPECT_CCC" "$OUT_CCC"

# --- eee555: OLD FORMAT (#492) — summary "Implement #77 widget fix" carries
# no role of its own; role "coder" is recovered from the preceding
# "tool_use"/"Agent" block's own input.subagent_type, joined by tool-use-id.
OUT_EEE="$(node "$SCRIPT" --session "$SESSION" --agent-id eee555)"
EXPECT_EEE='{"agentId":"eee555","role":"coder","task":77,"kind":"initial","subject":"widget fix","input":7,"output":9,"cache_read":0,"cache_write":0,"cache_write_1h":0,"tokens":16,"started":"2026-08-22T09:20:01.000Z","ended":"2026-08-22T09:20:01.000Z"}'
assert_eq "agent-id: eee555 old-format label, role recovered via tool-use-id" "$EXPECT_EEE" "$OUT_EEE"

# --- fff666: OLD FORMAT text-shaped ("Move #99 back to impl") but its own
# tool-use-id resolves to subagent_type "general-purpose" — not one of
# OLD_FORMAT_ROLES, so it stays UNATTRIBUTED (an Architect housekeeping
# sub-agent call, never a real Task dispatch) rather than fabricating a role.
OUT_FFF="$(node "$SCRIPT" --session "$SESSION" --agent-id fff666)"
EXPECT_FFF='{"agentId":"fff666","role":null,"task":null,"kind":null,"subject":null,"input":2,"output":3,"cache_read":0,"cache_write":0,"cache_write_1h":0,"tokens":5,"started":"2026-08-22T09:25:01.000Z","ended":"2026-08-22T09:25:01.000Z"}'
assert_eq "agent-id: fff666 old-format-shaped but untrusted subagent_type stays unattributed" "$EXPECT_FFF" "$OUT_FFF"

# --- unknown agentId with no sub-agent transcript at all: ERROR + non-zero
if node "$SCRIPT" --session "$SESSION" --agent-id nope999 >"$WORK_DIR/out" 2>"$WORK_DIR/err"; then
  UNKNOWN_EXIT=0
else
  UNKNOWN_EXIT=$?
fi
UNKNOWN_ERR="$(cat "$WORK_DIR/err" 2>/dev/null || true)"
rm -f "$WORK_DIR/out" "$WORK_DIR/err"
assert_eq "agent-id: unknown agentId exits non-zero" "1" "$UNKNOWN_EXIT"
assert_contains "agent-id: unknown agentId error names the path" "nope999" "$UNKNOWN_ERR"

# =====================================================================
# --task — by Task iid, plus --seq ordering
# =====================================================================

# --- task 42 with no --seq: 3 attributed dispatches exist -> ambiguous,
# must error rather than guess.
if node "$SCRIPT" --session "$SESSION" --task 42 >"$WORK_DIR/out" 2>"$WORK_DIR/err"; then
  AMBIG_EXIT=0
else
  AMBIG_EXIT=$?
fi
AMBIG_ERR="$(cat "$WORK_DIR/err" 2>/dev/null || true)"
rm -f "$WORK_DIR/out" "$WORK_DIR/err"
assert_eq "task: ambiguous (no --seq) exits non-zero" "1" "$AMBIG_EXIT"
assert_contains "task: ambiguous error names the count" "3 dispatches" "$AMBIG_ERR"

# --- task 42 --seq 1/2/3: chronological order = aaa111 (initial),
# bbb222 (initial, reviewer), ddd444 (rework r1) — the notification's own
# position in the parent transcript.
OUT_SEQ1="$(node "$SCRIPT" --session "$SESSION" --task 42 --seq 1)"
assert_eq "task: --seq 1 == aaa111" "$EXPECT_AAA" "$OUT_SEQ1"

OUT_SEQ2="$(node "$SCRIPT" --session "$SESSION" --task 42 --seq 2)"
assert_eq "task: --seq 2 == bbb222" "$EXPECT_BBB" "$OUT_SEQ2"

OUT_SEQ3="$(node "$SCRIPT" --session "$SESSION" --task 42 --seq 3)"
assert_eq "task: --seq 3 == ddd444 (rework)" "$EXPECT_DDD" "$OUT_SEQ3"

# --- task 42 --seq out of range: error, never silently clamp
if node "$SCRIPT" --session "$SESSION" --task 42 --seq 4 >"$WORK_DIR/out" 2>"$WORK_DIR/err"; then
  OOR_EXIT=0
else
  OOR_EXIT=$?
fi
OOR_ERR="$(cat "$WORK_DIR/err" 2>/dev/null || true)"
rm -f "$WORK_DIR/out" "$WORK_DIR/err"
assert_eq "task: --seq out of range exits non-zero" "1" "$OOR_EXIT"
assert_contains "task: --seq out of range error names it" "out of range" "$OOR_ERR"

# --- task with no attributed dispatch at all
if node "$SCRIPT" --session "$SESSION" --task 999 >"$WORK_DIR/out" 2>"$WORK_DIR/err"; then
  NONE_EXIT=0
else
  NONE_EXIT=$?
fi
NONE_ERR="$(cat "$WORK_DIR/err" 2>/dev/null || true)"
rm -f "$WORK_DIR/out" "$WORK_DIR/err"
assert_eq "task: no attributed dispatch exits non-zero" "1" "$NONE_EXIT"
assert_contains "task: no attributed dispatch error names task" "task #999" "$NONE_ERR"

# =====================================================================
# --all — every sub-agent transcript found, unattributed reported as a
# count, never silently dropped
# =====================================================================

OUT_ALL="$(node "$SCRIPT" --session "$SESSION" --all)"
EXPECT_ALL='{"dispatches":[{"agentId":"aaa111","role":"coder","task":42,"kind":"initial","subject":"add widget","input":8,"output":80,"cache_read":100,"cache_write":120,"cache_write_1h":0,"tokens":308,"started":"2026-08-22T09:00:01.000Z","ended":"2026-08-22T09:00:03.000Z"},{"agentId":"bbb222","role":"reviewer","task":42,"kind":"initial","subject":"review","input":10,"output":40,"cache_read":50,"cache_write":200,"cache_write_1h":50,"tokens":300,"started":"2026-08-22T09:05:01.000Z","ended":"2026-08-22T09:05:01.000Z"},{"agentId":"ddd444","role":"coder","task":42,"kind":"rework","subject":"rework r1","input":2,"output":5,"cache_read":500,"cache_write":0,"cache_write_1h":0,"tokens":507,"started":"2026-08-22T09:10:01.000Z","ended":"2026-08-22T09:10:01.000Z"},{"agentId":"eee555","role":"coder","task":77,"kind":"initial","subject":"widget fix","input":7,"output":9,"cache_read":0,"cache_write":0,"cache_write_1h":0,"tokens":16,"started":"2026-08-22T09:20:01.000Z","ended":"2026-08-22T09:20:01.000Z"}],"unattributed":2,"unattributed_agent_ids":["ccc333","fff666"],"windowed":[],"unbucketed":0,"unbucketed_messages":[],"overlaps":[],"conservation":[]}'
assert_eq "all: dispatches ordered (old-format eee555 included via tool-use-id role recovery, #492) + unattributed counted (fff666's untrusted subagent_type stays unattributed) (no --windows-file: windowed/unbucketed/overlaps/conservation all empty, #469)" "$EXPECT_ALL" "$OUT_ALL"

# =====================================================================
# --all --windows-file — time-window PARTITION attribution (#469 round 2).
# Fixtures: tests/fixtures/mine-dispatch-tokens/windows-session.jsonl +
# windows-session/subagents/{agent-res1,agent-ov1,agent-adj1,agent-dedup1,
# agent-early1}.jsonl + windows-fixture.json.
#
# BOUNDARY RULE, round 2: a message belongs to the LAST window whose own
# `started` is `<= message.timestamp` (never bounded above by `ended`); a
# message earlier than every window's own `started` falls back to the
# FIRST window. This replaces round 1's strict `[started, ended]` interval
# rule, which dropped every message produced in the GAP between one round's
# `ended` and the next round's own `started` — the defect #469 round 2 was
# opened to close (see this project's own Task #469 comment 21342: 3436
# unbucketed messages on this project's own history alone, up to 61% of a
# comparable Task's mined total lost on a neighbouring project).
#
# agentId "res1" (task #500, role coder) is RESUMED across two windows of
# the SAME role — seq1 "initial" 00:00:00-00:05:00, seq2 "rework"
# 00:10:00-00:15:00 — the #468 shape: one continuous sub-agent transcript,
# notification subject never relabeled to "rework r1". Its four messages:
#   - m-r1 at ts EXACTLY == seq1's own `started` (00:00:00): the first
#     window's own catch-all edge.
#   - m-r2 at ts == 00:05:00 (seq1's own `ended`, now irrelevant to
#     attribution): still lands in seq1, since seq2's own `started`
#     (00:10:00) is still later than this ts.
#   - m-r4 at 00:07:00 — THE GAP MESSAGE (round 1's own defect): produced
#     strictly between seq1's `ended` and seq2's `started`. Round 1 left it
#     `unbucketed`; round 2 assigns it to seq1 (the LAST window whose own
#     `started` is `<= 00:07:00`) — this is the case Finding 1 exists to fix.
#   - m-r3 at ts == seq2's own `started` (00:10:00): lands in the SECOND
#     window of the SAME resumed agentId — the actual #468 shape.
#   - seq3 (00:20:00-00:25:00) receives NO message from res1 at all: a
#     window that genuinely matched nothing simply never appears in
#     `windowed` (the caller, backfill-dispatch-tokens.cjs, then leaves that
#     report entry null rather than guessing).
#   Expected: seq1 tokens = 4 (m-r1) + 8 (m-r2) + 36 (m-r4) = 48; seq2
#   tokens = 12 (m-r3 alone); seq3 absent; nothing of res1's own unbucketed.
#
# agentId "ov1" (task #501, role coder) pins the ONLY remaining OVERLAP
# case under the partition rule: two windows sharing the IDENTICAL
# `started` (00:00:00) — genuinely malformed input, on purpose, for this
# test only, since the partition rule can only ever be ambiguous on an
# exact tie, never on a merely-overlapping-but-different pair of `started`
# values any more (see task502 below for that case, which is NOT an
# overlap under round 2). ov1's one message at 00:07:00 is `<=` both
# windows' own `started`, tied at the maximum — the rule (lowest `seq`
# wins) must assign it to seq1 and surface the collision in `overlaps`
# naming both the chosen and the conflicting seq.
#
# agentId "adj1" (task #502, role coder) pins the LITERAL-adjacency case
# (round 1's own blocking review finding on !508), RE-POINTED for round 2's
# semantics: seq1 "initial" 00:00:00-00:05:00 and seq2 "rework"
# 00:05:00-00:10:00 TOUCH — seq1's own `ended` equals seq2's own `started`.
# Its one message (m-a1) sits at ts EXACTLY 00:05:00. Round 1 treated this
# as a tie (both windows' `[started,ended]` covered it) and resolved it to
# the EARLIER window, seq1. Round 2's half-open partition makes this NOT a
# tie at all: seq1's own effective interval is `[00:00, 00:05)`, excluding
# its own right edge, so ts=00:05:00 falls unambiguously into seq2's own
# `[00:05, +inf)` — the round that was actually live at that instant. No
# `overlaps` entry is produced here any more (`started` values 00:00 and
# 00:05 are NOT identical) — this is the stated-reason update the Task
# dispatch asked for, not a silently different fixture.
#
# agentId "dedup1" (task #503, role coder) pins the dedup+boundary-straddle
# interaction (non-blocking review finding on !508) — UNCHANGED by round 2,
# since neither message ever sits in the gap between these two windows.
# message.id "m-d0" is a single line, solidly inside seq1 (00:00:00-
# 00:05:00). message.id "m-d1" appears TWICE — a large partial usage
# (tokens=200) at 00:02:30, also inside seq1's own timeframe, then the
# final/kept record (tokens=14) at 00:11:00, past seq2's own `started`
# (00:10:00:00). Bucketing must use the KEPT (final) record's own timestamp
# AND usage, so m-d1 must land ONLY in seq2, with seq2's tokens equal to
# the final record's own 14 — never folded into seq1 (which would mean the
# partial's stale timestamp or inflated usage leaked through), never
# counted in both windows, and never dropped from either.
#
# agentId "early1" (task #504, role coder) pins the FIRST-WINDOW CATCH-ALL
# (explicitly required by the Task #469 round-2 dispatch): one window,
# seq1 00:00:00-00:05:00 (May), and one message at 2026-04-30T23:50:00 —
# BEFORE the window's own `started`. The rule's own fallback ("a message
# earlier than every window's own `started` goes to the first window")
# must place it in seq1 rather than leaving it unbucketed.
#
# agentId "noagent1" (task #505, role coder) pins the NO-WINDOW-AT-ALL case
# (this file's own "unbucketed" header paragraph, case 2 — reviewer's own
# non-blocking finding on !510, resolved: the earlier fixture set exercised
# this case only as an unasserted side effect of the offline backfill
# fixtures, never with a concrete asserted number here). Task #505 carries
# NO entry in windows-fixture.json at all — `roleWindows.length === 0` for
# this agentId's own role, so its whole transcript (one message, m-n1,
# input=6 + output=3 = 9 tokens) is explicitly counted into `unbucketed`
# rather than silently skipped (round 1's own failure mode this case
# guards against).
#
# CONSERVATION INVARIANT: every one of the six agentIds above must have a
# `conservation` entry with `residual === 0` — this is the mechanical
# assertion Finding 1 requires, not merely a coincidental sum match.
# =====================================================================

WINDOWS_SESSION="$SCRIPT_DIR/fixtures/mine-dispatch-tokens/windows-session.jsonl"
WINDOWS_FILE="$SCRIPT_DIR/fixtures/mine-dispatch-tokens/windows-fixture.json"
[ -f "$WINDOWS_SESSION" ] || { echo "ERROR: fixture windows-session not found at $WINDOWS_SESSION" >&2; exit 1; }
[ -f "$WINDOWS_FILE" ] || { echo "ERROR: fixture windows-file not found at $WINDOWS_FILE" >&2; exit 1; }

OUT_WINDOWED="$(node "$SCRIPT" --session "$WINDOWS_SESSION" --all --windows-file "$WINDOWS_FILE")"

cat > "$WORK_DIR/verify-windowed.cjs" <<'VERIFYEOF'
'use strict';
const o = JSON.parse(process.argv[2]);
const byTaskSeq = new Map(o.windowed.map((w) => [`${w.task}|${w.seq}`, w]));

function report(label, cond) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + label);
}

// --- task500: the GAP MESSAGE case (Finding 1's own reason for existing).
const seq1 = byTaskSeq.get('500|1');
report('task500 seq1 present', Boolean(seq1));
report(
  'task500 seq1 tokens == 48 (m-r1=4 + m-r2=8 + m-r4=36 — the GAP message m-r4 now lands in the EARLIER window, never dropped)',
  seq1 && seq1.tokens === 48,
);

const seq2 = byTaskSeq.get('500|2');
report('task500 seq2 present (resumed agentId, SECOND window, #468 shape)', Boolean(seq2));
report('task500 seq2 tokens == 12 (m-r3 alone)', seq2 && seq2.tokens === 12);

report('task500 seq3 absent (no message ever landed there — stays null downstream, never a zero entry)', !byTaskSeq.has('500|3'));

report('task500: nothing of res1s own left unbucketed (the whole point of the partition rule)', !o.unbucketed_messages.some((v) => v.task === 500));

// --- task501: the ONLY remaining overlap shape — two windows with an
// IDENTICAL `started` (a malformed windows-file, deliberately, for this
// test only).
const seq1_501 = byTaskSeq.get('501|1');
report('task501 seq1 present (tie on identical `started` resolved to the LOWER seq)', Boolean(seq1_501));
report('task501 seq1 tokens == 20 (ov1s one message)', seq1_501 && seq1_501.tokens === 20);
report('task501 seq2 absent (tie loser gets nothing)', !byTaskSeq.has('501|2'));

const overlap501 = o.overlaps.find((v) => v.task === 501);
report(
  'task501 overlap names the collision: chosenSeq=1, conflictSeqs=[2]',
  Boolean(overlap501) && overlap501.chosenSeq === 1 && JSON.stringify(overlap501.conflictSeqs) === '[2]',
);

// --- task502: LITERAL adjacency (windowA.ended === windowB.started) —
// round 2's own re-pointed semantics: a message exactly at the shared
// instant now belongs to the LATER window (seq2), never seq1, and this is
// NOT an overlap any more (the two windows' own `started` values differ).
const seq2_502 = byTaskSeq.get('502|2');
report('task502 seq2 present (adjacent-boundary message now resolved to the LATER-started window)', Boolean(seq2_502));
report('task502 seq2 tokens == 24 (m-a1 alone)', seq2_502 && seq2_502.tokens === 24);
report('task502 seq1 absent (the earlier window gets nothing — round 2 flips round 1s own tie-break)', !byTaskSeq.has('502|1'));
report('task502: no overlap reported any more (started values 00:00 and 00:05 are not identical, so this is not a tie under round 2)', !o.overlaps.some((v) => v.task === 502));

// --- task503: dedup+boundary-straddle interaction — a message.id whose
// partial and final records fall in DIFFERENT windows must be counted
// exactly once, in the window of the KEPT (final) record, using the kept
// record's own usage — never the partial's inflated one, never split
// across both windows, never dropped. UNCHANGED by round 2.
const seq1_503 = byTaskSeq.get('503|1');
report('task503 seq1 present (m-d0, unrelated to the straddling message)', Boolean(seq1_503));
report(
  'task503 seq1 tokens == 3 (m-d0 only — m-d1s partial (tokens=200) never leaks in, even though its partial ts also sits in seq1)',
  seq1_503 && seq1_503.tokens === 3,
);

const seq2_503 = byTaskSeq.get('503|2');
report('task503 seq2 present (m-d1s FINAL/kept record, whose own ts falls here)', Boolean(seq2_503));
report(
  'task503 seq2 tokens == 14 (the kept records own usage, not the partials 200, counted exactly once)',
  seq2_503 && seq2_503.tokens === 14,
);

report('task503: no overlap reported (the two windows own `started` differ, this is dedup behaviour, not a collision)', !o.overlaps.some((v) => v.task === 503));
report('task503: nothing unbucketed (both m-d0 and m-d1s kept record land inside a window)', !o.unbucketed_messages.some((v) => v.task === 503));

// --- task504: FIRST-WINDOW CATCH-ALL — a message strictly before the
// only window's own `started` must still be placed there, never left
// unbucketed.
const seq1_504 = byTaskSeq.get('504|1');
report('task504 seq1 present (message BEFORE the window even started, caught by the first-window fallback)', Boolean(seq1_504));
report('task504 seq1 tokens == 14 (m-e1 alone)', seq1_504 && seq1_504.tokens === 14);
report('task504: nothing unbucketed', !o.unbucketed_messages.some((v) => v.task === 504));

// --- task505: NO WINDOW AT ALL for this agent's own Task (agentId
// "noagent1", windows-fixture.json carries no "505" key whatsoever) — the
// round-2 case named in this file's own header ("unbucketed" paragraph,
// case 2), pinned here with a concrete asserted number rather than left as
// an unasserted side effect of the offline backfill fixture (reviewer's own
// non-blocking finding on !510). Its one message (m-n1, 6+3=9 tokens) must
// be explicitly counted in `unbucketed_messages`, never silently dropped.
const noagent1Unbucketed = o.unbucketed_messages.filter((v) => v.task === 505);
report('task505 (no window for this Task at all): exactly ONE unbucketed message recorded, naming agentId "noagent1"', noagent1Unbucketed.length === 1 && noagent1Unbucketed[0].agentId === 'noagent1');
report('task505: no windowed entry exists for it at all (there is no window to have matched)', !o.windowed.some((w) => w.task === 505));

// --- overall: with the partition rule, the ONLY unbucketed message left in
// this whole fixture set is task505's own no-window case above — every
// OTHER message belongs to SOME round (round 1's own gap defect stays
// closed).
report('overall: unbucketed count == 1 across the entire fixture (only task505s own no-window message, round 1s own gap defect stays closed)', o.unbucketed === 1);

// --- CONSERVATION INVARIANT: every processed agentId's own windowed +
// unbucketed total must equal its own mined total, exactly — the
// mechanical assertion Finding 1 requires, not a coincidental sum match.
const byAgent = new Map(o.conservation.map((c) => [c.agentId, c]));
for (const [agentId, expectedMined] of [
  ['res1', 60],
  ['ov1', 20],
  ['adj1', 24],
  ['dedup1', 17],
  ['early1', 14],
  ['noagent1', 9],
]) {
  const c = byAgent.get(agentId);
  report(`conservation: ${agentId} present`, Boolean(c));
  report(`conservation: ${agentId} mined == ${expectedMined}`, c && c.mined === expectedMined);
  report(`conservation: ${agentId} residual == 0 (windowed + unbucketed == mined, exactly)`, c && c.residual === 0);
  report(`conservation: ${agentId} windowed + unbucketed == mined (recomputed independently of the residual field)`, c && c.windowed + c.unbucketed === c.mined);
}
report('conservation: noagent1 windowed == 0, unbucketed == 9 (the whole no-window case, not merely a matching sum)', byAgent.get('noagent1') && byAgent.get('noagent1').windowed === 0 && byAgent.get('noagent1').unbucketed === 9);
VERIFYEOF

VERIFY_WINDOWED_OUT="$(node "$WORK_DIR/verify-windowed.cjs" "$OUT_WINDOWED")"
WINDOWED_FAIL_LINES="$(printf '%s\n' "$VERIFY_WINDOWED_OUT" | grep '^FAIL' || true)"
assert_eq "windows-file: every windowed-attribution case (gap message, tie overlap, adjacency flip, dedup-straddle, first-window catch-all, conservation)" "" "$WINDOWED_FAIL_LINES"

# --- --windows-file without --all: refused, not silently ignored.
if node "$SCRIPT" --session "$WINDOWS_SESSION" --task 500 --windows-file "$WINDOWS_FILE" >"$WORK_DIR/out" 2>"$WORK_DIR/err"; then
  WF_MISUSE_EXIT=0
else
  WF_MISUSE_EXIT=$?
fi
WF_MISUSE_ERR="$(cat "$WORK_DIR/err" 2>/dev/null || true)"
rm -f "$WORK_DIR/out" "$WORK_DIR/err"
assert_eq "windows-file: --windows-file without --all exits non-zero" "2" "$WF_MISUSE_EXIT"
assert_contains "windows-file: --windows-file without --all names the rule" "only valid together with --all" "$WF_MISUSE_ERR"

# --- malformed windows-file: refused outright, never silently skipped.
cat > "$WORK_DIR/windows-bad.json" <<'EOF'
{"500": [{"seq": 1, "role": "coder", "kind": "initial", "started": "2026-01-01T00:00:00.000Z"}]}
EOF
if node "$SCRIPT" --session "$WINDOWS_SESSION" --all --windows-file "$WORK_DIR/windows-bad.json" >"$WORK_DIR/out" 2>"$WORK_DIR/err"; then
  WF_BAD_EXIT=0
else
  WF_BAD_EXIT=$?
fi
WF_BAD_ERR="$(cat "$WORK_DIR/err" 2>/dev/null || true)"
rm -f "$WORK_DIR/out" "$WORK_DIR/err"
assert_eq "windows-file: missing \"ended\" on a window exits non-zero" "1" "$WF_BAD_EXIT"
assert_contains "windows-file: missing \"ended\" error names the task" "task 500" "$WF_BAD_ERR"

# =====================================================================
# --help / usage
# =====================================================================

if node "$SCRIPT" --help >"$WORK_DIR/out" 2>"$WORK_DIR/err"; then
  HELP_EXIT=0
else
  HELP_EXIT=$?
fi
HELP_ERR="$(cat "$WORK_DIR/err" 2>/dev/null || true)"
rm -f "$WORK_DIR/out" "$WORK_DIR/err"
assert_eq "help: exits 2" "2" "$HELP_EXIT"
assert_contains "help: mentions --agent-id" "--agent-id" "$HELP_ERR"

# --- no mode flag given at all: usage + non-zero
if node "$SCRIPT" --session "$SESSION" >"$WORK_DIR/out" 2>"$WORK_DIR/err"; then
  NOMODE_EXIT=0
else
  NOMODE_EXIT=$?
fi
rm -f "$WORK_DIR/out" "$WORK_DIR/err"
assert_eq "no mode flag exits non-zero" "2" "$NOMODE_EXIT"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all mine-dispatch-tokens.cjs table-driven cases passed"
