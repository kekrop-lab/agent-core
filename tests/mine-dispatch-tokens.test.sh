#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/mine-dispatch-tokens.cjs — see #246 (the
# miner) and #245 (the dispatches[] token-field schema in
# core/task-close.md this miner feeds). Same shape and spirit as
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
# "<role> · #<iid> · <subject>" shape), a "rework r1" label, and the 5m/1h
# cache-write split.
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
EXPECT_ALL='{"dispatches":[{"agentId":"aaa111","role":"coder","task":42,"kind":"initial","subject":"add widget","input":8,"output":80,"cache_read":100,"cache_write":120,"cache_write_1h":0,"tokens":308,"started":"2026-08-22T09:00:01.000Z","ended":"2026-08-22T09:00:03.000Z"},{"agentId":"bbb222","role":"reviewer","task":42,"kind":"initial","subject":"review","input":10,"output":40,"cache_read":50,"cache_write":200,"cache_write_1h":50,"tokens":300,"started":"2026-08-22T09:05:01.000Z","ended":"2026-08-22T09:05:01.000Z"},{"agentId":"ddd444","role":"coder","task":42,"kind":"rework","subject":"rework r1","input":2,"output":5,"cache_read":500,"cache_write":0,"cache_write_1h":0,"tokens":507,"started":"2026-08-22T09:10:01.000Z","ended":"2026-08-22T09:10:01.000Z"}],"unattributed":1,"unattributed_agent_ids":["ccc333"]}'
assert_eq "all: dispatches ordered + unattributed counted" "$EXPECT_ALL" "$OUT_ALL"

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
