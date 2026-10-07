#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/hooks/subagent-token-journal.cjs (Task #539, extended
# by Task #548's own delta fix) — the `SubagentStop` hook that mines a
# just-finished dispatch's own five token numbers and appends one line to
# the durable local journal (tooling/dispatch-token-journal.cjs, tested
# separately by tests/dispatch-token-journal.test.sh).
#
# Case 7 below reproduces Task #548's own measured DEFECT 2 directly: a
# resumed agent's SECOND `SubagentStop` payload, over the SAME growing
# transcript, must journal only that round's own delta usage — never the
# whole-transcript-to-date cumulative total a real dispatch was measured
# writing before this fix. Case 7's own payloads also carry no `description`
# at all (never a string) — the measured real harness shape (DEFECT 1, this
# project's own dispatch-token-journal.cjs) — proving the hook journals
# correctly even without one.
#
# Every case feeds the REAL hook script a `SubagentStop`-shaped JSON payload
# on stdin (built with `JSON.stringify()`, matching the convention every
# sibling hook oracle in this family already uses) and asserts on: the exit
# code (must always be 0 — "the hook never fails a dispatch", Task #539
# item 5), whether stderr carries any output (must always be empty — same
# item), and whether/what the journal file ends up holding. One case
# additionally cross-checks the journal's own mined numbers against a real
# `tooling/mine-dispatch-tokens.cjs` CLI run over the SAME committed fixture
# transcript (tests/fixtures/mine-dispatch-tokens/session-fixture/subagents/
# agent-aaa111.jsonl), the same cross-check discipline
# tests/dispatch-token-journal.test.sh already applies at the module level —
# proving the hook's own end-to-end numbers agree with the existing
# measurement path, not merely with a hand-typed expectation.
#
# Every payload's `agent_transcript_path` points into a scratch copy of the
# fixture under this file's own WORK_DIR — never the committed fixtures tree
# itself — so the journal this hook writes never lands inside tests/
# fixtures/.
#
# Usage: sh tests/subagent-token-journal-hook.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   TOOL-HOOKS-23 (one journal line per finished dispatch)
#   TOOL-HOOKS-24 (never fails a dispatch)
#   TOOL-HOOKS-25 (a resumed agent journals only its own round)

# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
HOOK="$REPO_ROOT/tooling/hooks/subagent-token-journal.cjs"
MINE_SCRIPT="$REPO_ROOT/tooling/mine-dispatch-tokens.cjs"
FIXTURE_SESSION="$REPO_ROOT/tests/fixtures/mine-dispatch-tokens/session-fixture.jsonl"
FIXTURE_TRANSCRIPT="$REPO_ROOT/tests/fixtures/mine-dispatch-tokens/session-fixture/subagents/agent-aaa111.jsonl"

[ -f "$HOOK" ] || { echo "ERROR: hook not found at $HOOK" >&2; exit 1; }
[ -f "$FIXTURE_TRANSCRIPT" ] || { echo "ERROR: fixture transcript not found at $FIXTURE_TRANSCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/subagent-token-journal-hook-test.$$)"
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

# run_hook <payload-file>
# Sets RUN_EXIT, RUN_STDOUT, RUN_STDERR.
run_hook() {
  RH_PAYLOAD="$1"
  RUN_STDOUT_FILE="$WORK_DIR/last-stdout.txt"
  RUN_STDERR_FILE="$WORK_DIR/last-stderr.txt"
  set +e
  node "$HOOK" < "$RH_PAYLOAD" >"$RUN_STDOUT_FILE" 2>"$RUN_STDERR_FILE"
  RUN_EXIT="$?"
  set -e
  RUN_STDOUT="$(cat "$RUN_STDOUT_FILE")"
  RUN_STDERR="$(cat "$RUN_STDERR_FILE")"
}

# ---------------------------------------------------------------------------
# Case 1: a genuine, well-formed SubagentStop payload — the hook mines the
# transcript, appends exactly one journal line, and the numbers match the
# real mine-dispatch-tokens.cjs CLI over the same transcript.
# ---------------------------------------------------------------------------
GOOD_DIR="$WORK_DIR/good/session-fixture/subagents"
mkdir -p "$GOOD_DIR"
cp "$FIXTURE_TRANSCRIPT" "$GOOD_DIR/agent-aaa111.jsonl"
GOOD_TRANSCRIPT="$GOOD_DIR/agent-aaa111.jsonl"
GOOD_JOURNAL="$WORK_DIR/good/dispatch-token-journal.jsonl"

node -e "console.log(JSON.stringify({session_id:'session-fixture', agent_id:'aaa111', agent_type:'coder', description:'coder · #539 · Capture the dispatch token split', agent_transcript_path: process.argv[1]}))" "$GOOD_TRANSCRIPT" > "$WORK_DIR/good-payload.json"

run_hook "$WORK_DIR/good-payload.json"
assert_eq "good-payload: exit code" "0" "$RUN_EXIT"
assert_eq "good-payload: no stderr" "" "$RUN_STDERR"
assert_eq "good-payload: no stdout" "" "$RUN_STDOUT"
[ -f "$GOOD_JOURNAL" ] || { echo "ERROR: expected journal at $GOOD_JOURNAL after good-payload case" >&2; exit 1; }
GOOD_LINE_COUNT="$(wc -l < "$GOOD_JOURNAL" | tr -d ' ')"
assert_eq "good-payload: exactly one journal line" "1" "$GOOD_LINE_COUNT"

cat > "$WORK_DIR/verify-good.cjs" <<'VERIFYEOF'
'use strict';
const fs = require('fs');
const { execFileSync } = require('child_process');
const [, , journalPath, mineScript, sessionFile] = process.argv;
const line = fs.readFileSync(journalPath, 'utf8').trim();
const entry = JSON.parse(line);
const cli = JSON.parse(execFileSync(process.execPath, [mineScript, '--session', sessionFile, '--agent-id', 'aaa111'], { encoding: 'utf8' }).trim());
console.log((entry.schema === 'dispatch-token-journal/1' ? 'PASS' : 'FAIL') + ' schema');
console.log((entry.task === 539 ? 'PASS' : 'FAIL') + ' task=' + entry.task);
console.log((entry.role === 'coder' ? 'PASS' : 'FAIL') + ' role=' + entry.role);
console.log((entry.kind === 'initial' ? 'PASS' : 'FAIL') + ' kind=' + entry.kind);
const numbersMatch = ['input', 'output', 'cache_read', 'cache_write', 'cache_write_1h'].every((f) => entry[f] === cli[f]);
console.log((numbersMatch ? 'PASS' : 'FAIL') + ' numbers-match-cli entry=' + JSON.stringify(entry) + ' cli=' + JSON.stringify(cli));
console.log((entry.started === cli.started && entry.ended === cli.ended ? 'PASS' : 'FAIL') + ' started-ended-match-cli');
console.log((entry.agent_transcript_path === process.argv[5] ? 'PASS' : 'FAIL') + ' provenance-path');
VERIFYEOF
VERIFY_OUT="$(node "$WORK_DIR/verify-good.cjs" "$GOOD_JOURNAL" "$MINE_SCRIPT" "$FIXTURE_SESSION" "$GOOD_TRANSCRIPT")"
VERIFY_FAIL="$(printf '%s\n' "$VERIFY_OUT" | grep '^FAIL' || true)"
assert_eq "good-payload: journal entry shape/numbers (no FAIL lines; $VERIFY_OUT)" "" "$VERIFY_FAIL"

# ---------------------------------------------------------------------------
# Case 2: malformed stdin (not JSON at all) — never fails, never journals.
# ---------------------------------------------------------------------------
printf 'not json at all' > "$WORK_DIR/bad-json-payload.txt"
run_hook "$WORK_DIR/bad-json-payload.txt"
assert_eq "malformed-stdin: exit code" "0" "$RUN_EXIT"
assert_eq "malformed-stdin: no stderr" "" "$RUN_STDERR"

# ---------------------------------------------------------------------------
# Case 3: valid JSON, but no agent_transcript_path at all — never fails,
# never journals.
# ---------------------------------------------------------------------------
echo '{"session_id":"x","agent_id":"y"}' > "$WORK_DIR/no-path-payload.json"
run_hook "$WORK_DIR/no-path-payload.json"
assert_eq "no-agent-transcript-path: exit code" "0" "$RUN_EXIT"
assert_eq "no-agent-transcript-path: no stderr" "" "$RUN_STDERR"

# ---------------------------------------------------------------------------
# Case 4: agent_transcript_path names a file that does not exist (deleted
# mid-run) — never fails, no journal file is created at all.
# ---------------------------------------------------------------------------
MISSING_TRANSCRIPT="$WORK_DIR/missing/session-x/subagents/agent-gone.jsonl"
MISSING_JOURNAL="$WORK_DIR/missing/dispatch-token-journal.jsonl"
node -e "console.log(JSON.stringify({agent_transcript_path: process.argv[1]}))" "$MISSING_TRANSCRIPT" > "$WORK_DIR/missing-payload.json"
run_hook "$WORK_DIR/missing-payload.json"
assert_eq "missing-transcript-file: exit code" "0" "$RUN_EXIT"
assert_eq "missing-transcript-file: no stderr" "" "$RUN_STDERR"
if [ -f "$MISSING_JOURNAL" ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [missing-transcript-file: no journal written]: found $MISSING_JOURNAL"
fi

# ---------------------------------------------------------------------------
# Case 5: transcript exists but its FIRST line is truncated/corrupt — the
# hook never fails, and still journals a partial-but-honest measurement
# (the corrupted line contributes nothing, the still-parseable lines still
# count — exactly mineUsage()'s own per-line try/catch, inherited unchanged
# from mine-dispatch-tokens.cjs).
# ---------------------------------------------------------------------------
TRUNC_DIR="$WORK_DIR/truncated/session-fixture/subagents"
mkdir -p "$TRUNC_DIR"
TRUNC_TRANSCRIPT="$TRUNC_DIR/agent-aaa111.jsonl"
TRUNC_JOURNAL="$WORK_DIR/truncated/dispatch-token-journal.jsonl"
# First line intact, second line truncated mid-JSON, third line intact —
# reproduces "corruption mid-write", never "file simply shorter".
sed -n '1p' "$FIXTURE_TRANSCRIPT" > "$TRUNC_TRANSCRIPT"
sed -n '2p' "$FIXTURE_TRANSCRIPT" | head -c 40 >> "$TRUNC_TRANSCRIPT"
printf '\n' >> "$TRUNC_TRANSCRIPT"
sed -n '3p' "$FIXTURE_TRANSCRIPT" >> "$TRUNC_TRANSCRIPT"
node -e "console.log(JSON.stringify({session_id:'session-fixture', agent_id:'aaa111', description:'coder · #539 · Capture the dispatch token split', agent_transcript_path: process.argv[1]}))" "$TRUNC_TRANSCRIPT" > "$WORK_DIR/truncated-payload.json"
run_hook "$WORK_DIR/truncated-payload.json"
assert_eq "truncated-transcript: exit code" "0" "$RUN_EXIT"
assert_eq "truncated-transcript: no stderr" "" "$RUN_STDERR"
[ -f "$TRUNC_JOURNAL" ] || { echo "ERROR: expected a partial journal at $TRUNC_JOURNAL" >&2; exit 1; }
TRUNC_LINE_COUNT="$(wc -l < "$TRUNC_JOURNAL" | tr -d ' ')"
assert_eq "truncated-transcript: exactly one journal line despite corruption" "1" "$TRUNC_LINE_COUNT"

# ---------------------------------------------------------------------------
# Case 6: the journal's own target path is blocked — a DIRECTORY sits where
# the journal FILE needs to go (simulates an unwritable/blocked journal
# target: fs.appendFileSync throws EISDIR). The hook still never fails.
# ---------------------------------------------------------------------------
BLOCKED_DIR="$WORK_DIR/blocked/session-fixture/subagents"
mkdir -p "$BLOCKED_DIR"
cp "$FIXTURE_TRANSCRIPT" "$BLOCKED_DIR/agent-aaa111.jsonl"
mkdir -p "$WORK_DIR/blocked/dispatch-token-journal.jsonl"
node -e "console.log(JSON.stringify({session_id:'session-fixture', agent_id:'aaa111', agent_transcript_path: process.argv[1]}))" "$BLOCKED_DIR/agent-aaa111.jsonl" > "$WORK_DIR/blocked-payload.json"
run_hook "$WORK_DIR/blocked-payload.json"
assert_eq "blocked-journal-target: exit code" "0" "$RUN_EXIT"
assert_eq "blocked-journal-target: no stderr" "" "$RUN_STDERR"

# ---------------------------------------------------------------------------
# Case 7 (Task #548, "DEFECT 2" fix): TWO consecutive SubagentStop payloads
# for the SAME agent_id, its transcript growing between them (a resumed
# sub-session) — the SECOND journal line must carry only that round's own
# DELTA usage, not the whole-transcript-to-date cumulative total, and its
# own `started` must equal the first line's own `ended` (the real round
# boundary), never the transcript's very first message. Also `description`
# genuinely absent (never a string) on both payloads — the measured real
# harness shape (this file's own header, and dispatch-token-journal.cjs's
# own "DEFECT 1") — proving the hook journals correctly even so.
# ---------------------------------------------------------------------------
RESUME_DIR="$WORK_DIR/resume/session-fixture/subagents"
mkdir -p "$RESUME_DIR"
RESUME_TRANSCRIPT="$RESUME_DIR/agent-resume1.jsonl"
RESUME_JOURNAL="$WORK_DIR/resume/dispatch-token-journal.jsonl"
cp "$FIXTURE_TRANSCRIPT" "$RESUME_TRANSCRIPT"

node -e "console.log(JSON.stringify({session_id:'session-fixture', agent_id:'resume1', agent_type:'coder', agent_transcript_path: process.argv[1]}))" "$RESUME_TRANSCRIPT" > "$WORK_DIR/resume-payload-1.json"
run_hook "$WORK_DIR/resume-payload-1.json"
assert_eq "resumed-agent stop 1: exit code" "0" "$RUN_EXIT"
assert_eq "resumed-agent stop 1: no stderr" "" "$RUN_STDERR"
[ -f "$RESUME_JOURNAL" ] || { echo "ERROR: expected journal at $RESUME_JOURNAL after resumed-agent stop 1" >&2; exit 1; }

# Grow the SAME transcript file — a new message.id, a later timestamp —
# reproducing a real resumed sub-session picking up where it left off.
node -e "console.log(JSON.stringify({parentUuid:'x',isSidechain:true,agentId:'resume1',message:{model:'claude-sonnet-5',id:'m3',type:'message',role:'assistant',content:[],usage:{input_tokens:11,cache_creation_input_tokens:7,cache_read_input_tokens:2,output_tokens:9,cache_creation:{ephemeral_5m_input_tokens:7,ephemeral_1h_input_tokens:0}}},timestamp:'2026-08-22T09:05:00.000Z'}))" >> "$RESUME_TRANSCRIPT"

node -e "console.log(JSON.stringify({session_id:'session-fixture', agent_id:'resume1', agent_type:'coder', agent_transcript_path: process.argv[1]}))" "$RESUME_TRANSCRIPT" > "$WORK_DIR/resume-payload-2.json"
run_hook "$WORK_DIR/resume-payload-2.json"
assert_eq "resumed-agent stop 2: exit code" "0" "$RUN_EXIT"
assert_eq "resumed-agent stop 2: no stderr" "" "$RUN_STDERR"
RESUME_LINE_COUNT="$(wc -l < "$RESUME_JOURNAL" | tr -d ' ')"
assert_eq "resumed-agent: exactly two journal lines" "2" "$RESUME_LINE_COUNT"

cat > "$WORK_DIR/verify-resume.cjs" <<'VERIFYRESUMEEOF'
'use strict';
const fs = require('fs');
const [, , journalPath] = process.argv;
const lines = fs.readFileSync(journalPath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const [first, second] = lines;
console.log((first.description === null ? 'PASS' : 'FAIL') + ' first-description-null description=' + first.description);
console.log((second.description === null ? 'PASS' : 'FAIL') + ' second-description-null description=' + second.description);
console.log((second.task === null && second.role === null && second.kind === null ? 'PASS' : 'FAIL') + ' second-task-role-kind-null');
// The second stop's own transcript mines to input=8+11=19, output=80+9=89,
// cache_read=100+2=102, cache_write=120+7=127 (see the fixture's own three
// lines plus the appended m3 line) -- the DELTA against the first stop's
// own numbers must equal exactly the freshly-appended m3 line's own usage.
console.log((second.input === 11 ? 'PASS' : 'FAIL') + ' second-input-is-delta-not-cumulative got=' + second.input);
console.log((second.output === 9 ? 'PASS' : 'FAIL') + ' second-output-is-delta-not-cumulative got=' + second.output);
console.log((second.cache_read === 2 ? 'PASS' : 'FAIL') + ' second-cache-read-is-delta-not-cumulative got=' + second.cache_read);
console.log((second.cache_write === 7 ? 'PASS' : 'FAIL') + ' second-cache-write-is-delta-not-cumulative got=' + second.cache_write);
console.log((second.started === first.ended ? 'PASS' : 'FAIL') + ' second-started-is-first-ended first.ended=' + first.ended + ' second.started=' + second.started);
VERIFYRESUMEEOF
VERIFY_RESUME_OUT="$(node "$WORK_DIR/verify-resume.cjs" "$RESUME_JOURNAL")"
VERIFY_RESUME_FAIL="$(printf '%s\n' "$VERIFY_RESUME_OUT" | grep '^FAIL' || true)"
assert_eq "resumed-agent: journal delta shape (no FAIL lines; $VERIFY_RESUME_OUT)" "" "$VERIFY_RESUME_FAIL"

if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: tooling/hooks/subagent-token-journal.cjs — a good SubagentStop payload journals exactly one entry (numbers cross-checked against mine-dispatch-tokens.cjs), malformed stdin / no agent_transcript_path / a deleted transcript / a corrupted transcript line / a blocked journal target all leave the hook exiting 0 with no stderr, and a resumed agent's second stop over the same growing transcript journals only that round's own delta usage with started equal to the first stop's own ended"
  exit 0
fi

echo "$FAIL_COUNT case(s) failed:" >&2
printf '%s\n' "$FAILURES" >&2
exit 1
