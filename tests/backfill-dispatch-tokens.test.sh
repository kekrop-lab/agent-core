#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TOKEN-10 - mined entries map onto dispatches by role, kind and order within the Task
#   REP-TOKEN-11 - a resumed agent's messages are partitioned across rounds by each round's recorded start
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/backfill-dispatch-tokens.cjs — see #247
# (the batch backfill runner) and #246/#245 (mine-dispatch-tokens.cjs and
# the dispatches[] token-field schema this runner backfills). Same shape and
# spirit as tests/mine-dispatch-tokens.test.sh (#246): mining/backfilling is
# a mechanical tool, this oracle is what lets it stay that way.
#
# Same shape and spirit as tests/closing-keyword-guard.test.sh,
# tests/hook-tokenizers.test.sh, tests/mine-severity.test.sh and
# tests/mine-dispatch-tokens.test.sh: deliberately at the repository ROOT,
# outside every vendored layer (core/, tooling/, stack/*) — consumers vendor
# the runner, never this repository's test of it; nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Runs
# against the WORKING TREE copy of tooling/backfill-dispatch-tokens.cjs (and
# the mine-dispatch-tokens.cjs it shells out to), not a vendored one.
#
# EVERY case here runs the tool in its OFFLINE mode (--reports-file /
# --write-out), NEVER its LIVE mode (--host/--project/GITLAB_TOKEN):
# self-contained, no token, no network, no GitLab API call, exactly like
# every other oracle in this repository. OFFLINE mode exercises the SAME
# compute path (mining, the (role, kind, order) mapping, the null-on-
# unattributed rule, the fence-splice/preserve-everything-else logic) LIVE
# mode uses — only the source/sink (a local JSON file / a local directory,
# instead of GitLab REST) differs, by design (see the tool's own header).
#
# Fixtures: tests/fixtures/backfill-dispatch-tokens/ — small, SYNTHETIC
# transcript + report files committed to the repository (never real session
# transcript or tracker data). transcripts/ holds FOUR sessions (session-a,
# session-b, session-c, session-d) so the cross-session ordering rule
# actually has something to prove: Task #200's two "rework" dispatches are
# mined from two DIFFERENT session files, and the tool must still pair them
# onto the report's own seq2/seq3 entries in true chronological order (by
# each dispatch's own `started` timestamp), never by which session happened
# to contain them. reports.json holds four Tasks' worth of pre-baked
# (offline) report bodies:
#   * Task #100 — one attributable dispatch (coder/initial) plus one entry
#     (reviewer/initial) with NO mined match anywhere: the null-on-
#     unattributed case. Its dispatches[] entries carry NO token fields at
#     all going in (the pre-#246 legacy shape) — the tool must ADD them.
#   * Task #200 — three dispatches: coder/initial (seq1, pre-populated with
#     explicit nulls the tool must overwrite with real values), plus TWO
#     coder/rework entries (seq2, seq3) that can only be told apart by the
#     (role, kind, order) rule, mined from session-a and session-b
#     respectively. Also carries non-trivial route/timing/review/qa/
#     pipelines/code fields and non-ASCII prose above AND after the fence,
#     to pin "everything else preserved unchanged".
#   * Task #300 (#466) — session-c/subagents/agent-e1.jsonl models a
#     RESUMED sub-agent (this project's own real Task #294's actual root
#     cause): one notification, subject never varying to "rework r<N>", so
#     its whole usage mines as a single coder/initial candidate. The
#     report's own two dispatches[] entries (seq1, seq2) already carry
#     COMPLETE, independently live-measured splits — protected entries the
#     tool must leave untouched even though seq1's cursor position DOES have
#     a (wrong, inflated) mined candidate available.
#   * Task #400 (#466, Reviewer round 1) — the MIXED case Task #300 alone
#     does not prove: seq1 (coder/initial) is already a complete,
#     protected split with no mined candidate at all; seq2 (coder/rework)
#     is genuinely incomplete (no token fields going in) and has a real
#     mined match in session-d/subagents/agent-f1.jsonl (tokens=13). Pins
#     that an otherwise-populated report's genuinely incomplete straggler
#     entry is still backfilled correctly while its protected sibling stays
#     untouched — the actual justification for gating per-entry rather than
#     per-report.
#   * Task #1000 (#473) — seq1 (coder/initial) protected (tokens=100),
#     seq2 (coder/rework) adjacent and genuinely incomplete. session-f/
#     subagents/agent-h1.jsonl carries one coder-role agentId with a message
#     inside EACH entry's own timeframe (m-h1=7 inside seq1's, m-h2=9 inside
#     seq2's). Before #473, buildWindowsFile() omitted the protected seq1
#     entirely, so seq2 — the file's only window — wrongly absorbed BOTH
#     messages (16). After #473, seq1 is included as an `excluded: true`
#     boundary, so seq2 gets ONLY its own m-h2 (9). Also the double-write
#     idempotency proof (#473's sharper half): a second --write pass over
#     the just-written, now fully-protected Task #1000 must propose nothing.
#   * Task #1100 (#475) — seq1 (devops/initial) is a LEGACY protected entry:
#     a complete six-field split, but `started`/`ended` are BOTH null
#     (pre-#349 report, before dispatches[] timestamps were server-stamped).
#     No transcript fixture needed — the entry is protected and has no
#     boundary either way, so nothing mines against it. Pins that this
#     shape never aborts the run (reproduced for real on
#     kekrop-lab/dnd-helper/back/core), stays untouched, and is reported
#     both in the per-entry line (`window: "unusable"` alongside
#     `protected: true`) and via its own SUMMARY count
#     (`entries_protected_unusable_window`) and address (`NOTE:` line).
#
# Usage: sh tests/backfill-dispatch-tokens.test.sh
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
SCRIPT="$REPO_ROOT/tooling/backfill-dispatch-tokens.cjs"
MINE_SCRIPT="$REPO_ROOT/tooling/mine-dispatch-tokens.cjs"
FIXTURES="$SCRIPT_DIR/fixtures/backfill-dispatch-tokens"
TRANSCRIPTS="$FIXTURES/transcripts"
REPORTS="$FIXTURES/reports.json"

[ -f "$SCRIPT" ] || { echo "ERROR: runner not found at $SCRIPT" >&2; exit 1; }
[ -f "$MINE_SCRIPT" ] || { echo "ERROR: mine-dispatch-tokens.cjs not found at $MINE_SCRIPT (backfill-dispatch-tokens.cjs shells out to it)" >&2; exit 1; }
[ -d "$TRANSCRIPTS" ] || { echo "ERROR: fixture transcripts dir not found at $TRANSCRIPTS" >&2; exit 1; }
[ -f "$REPORTS" ] || { echo "ERROR: fixture reports file not found at $REPORTS" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/backfill-dispatch-tokens-test.$$)"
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
# 1. Dry-run over Tasks #100/#200: pins the (role, kind, order) mapping
#    AND the null-on-unattributed rule, in one shot, via the tool's own
#    per-Task JSON line — the same exact-string-match idiom
#    tests/mine-dispatch-tokens.test.sh already uses for --agent-id.
#    Scoped to --task 100 --task 200 explicitly (never the bare, unfiltered
#    run) so this section's own exact SUMMARY counts stay correct
#    regardless of what other Task fixtures (#300, added for #466's
#    protected-entry case below) also live in reports.json/transcripts/.
# =====================================================================

DRYRUN_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 100 --task 200)"

TASK100_LINE="$(printf '%s\n' "$DRYRUN_OUT" | grep '^TASK 100: ')"
EXPECT_TASK100='TASK 100: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":true,"tokens":30},{"seq":2,"role":"reviewer","kind":"initial","matched":false,"tokens":null}],"changed":true}'
assert_eq "dry-run: task #100 line (1 matched + 1 null-on-unattributed)" "$EXPECT_TASK100" "$TASK100_LINE"

TASK200_LINE="$(printf '%s\n' "$DRYRUN_OUT" | grep '^TASK 200: ')"
# The mined "rework" dispatches deliberately do NOT sort chronologically in
# the order their sessions are read: agent-d2 (session-a, mined FIRST since
# session-a.jsonl precedes session-b.jsonl) has the LATER `started`
# timestamp (09:20), agent-d3 (session-b, mined SECOND) has the EARLIER one
# (09:10). A correct (role, kind, order) mapping sorts by `started` GLOBALLY
# before pairing, so seq2 (the first rework position in the report) must
# get d3's values (tokens=12) and seq3 must get d2's (tokens=8) — the
# REVERSE of file/mining order. A backfill runner that paired by mining
# order instead of chronological order would swap these two.
EXPECT_TASK200='TASK 200: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":true,"tokens":4},{"seq":2,"role":"coder","kind":"rework","matched":true,"tokens":12},{"seq":3,"role":"coder","kind":"rework","matched":true,"tokens":8}],"changed":true}'
assert_eq "dry-run: task #200 line ((role,kind,order) across 2 sessions, chronological NOT mining order: seq2=d3/session-b(earlier), seq3=d2/session-a(later))" "$EXPECT_TASK200" "$TASK200_LINE"

SUMMARY_LINE="$(printf '%s\n' "$DRYRUN_OUT" | grep '^SUMMARY: ')"
assert_contains "dry-run: summary — tasks covered" "tasks_covered=2" "$SUMMARY_LINE"
assert_contains "dry-run: summary — dispatch entries measured" "dispatch_entries_measured=5" "$SUMMARY_LINE"
assert_contains "dry-run: summary — entries left null" "entries_left_null=1" "$SUMMARY_LINE"
assert_contains "dry-run: summary — entries left protected" "entries_protected=0" "$SUMMARY_LINE"
assert_contains "dry-run: summary — write=false" "write=false" "$SUMMARY_LINE"
assert_contains "dry-run: summary — notes_updated=0" "notes_updated=0" "$SUMMARY_LINE"

# =====================================================================
# 2. Dry-run performs NO write, even when a write-out sink is given without
#    --write. The whole point of "dry-run is the default": passing every
#    other write-adjacent flag except --write itself must still write
#    nothing.
# =====================================================================

NOWRITE_DIR="$WORK_DIR/no-write-out"
mkdir -p "$NOWRITE_DIR"
node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --write-out "$NOWRITE_DIR" >/dev/null 2>&1
NOWRITE_FILE_COUNT="$(find "$NOWRITE_DIR" -type f | wc -l | tr -d ' ')"
assert_eq "dry-run + --write-out (no --write): writes nothing" "0" "$NOWRITE_FILE_COUNT"

# =====================================================================
# 3. --write --write-out: exercises the SAME compute path, this time
#    verifying the written file — non-token fields preserved unchanged
#    (deep-equal on the parsed JSON, minus the fields this tool is
#    SUPPOSED to touch) and the prose above/after the fence preserved
#    BYTE-FOR-BYTE (exact substring match against the original body).
# =====================================================================

WRITE_DIR="$WORK_DIR/write-out"
mkdir -p "$WRITE_DIR"
WRITE_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --write --write-out "$WRITE_DIR")"
assert_contains "write: reports task #100 written" "WROTE TASK 100:" "$WRITE_OUT"
assert_contains "write: reports task #200 written" "WROTE TASK 200:" "$WRITE_OUT"

[ -f "$WRITE_DIR/task-100.md" ] || { echo "ERROR: expected $WRITE_DIR/task-100.md to exist" >&2; exit 1; }
[ -f "$WRITE_DIR/task-200.md" ] || { echo "ERROR: expected $WRITE_DIR/task-200.md to exist" >&2; exit 1; }

# --- verifier: parses the ORIGINAL fixture body and the WRITTEN body for a
# given task, and prints one PASS/FAIL line per check. Written to a temp
# .cjs file (not `node -e`) since it needs to load and diff two JSON
# documents, not just tokenize one command string.
cat > "$WORK_DIR/verify.cjs" <<'VERIFYEOF'
'use strict';
const fs = require('fs');
const [, , reportsPath, writtenPath, taskArg] = process.argv;
const task = Number(taskArg);
const reports = JSON.parse(fs.readFileSync(reportsPath, 'utf8'));
const original = reports.find((r) => r.task === task).body;
const written = fs.readFileSync(writtenPath, 'utf8');

const FENCE_RE = /```json\r?\n([\s\S]*?)\r?\n```/;
const origMatch = FENCE_RE.exec(original);
const writtenMatch = FENCE_RE.exec(written);
if (!origMatch || !writtenMatch) {
  console.log('FAIL fence-present: original=' + Boolean(origMatch) + ' written=' + Boolean(writtenMatch));
  process.exit(0);
}

// Prose BEFORE the fence must be byte-identical.
const origPrefix = original.slice(0, origMatch.index);
const writtenPrefix = written.slice(0, writtenMatch.index);
console.log((origPrefix === writtenPrefix ? 'PASS' : 'FAIL') + ' prose-before-fence-byte-identical');

// Prose AFTER the closing fence must be byte-identical too.
const origSuffix = original.slice(origMatch.index + origMatch[0].length);
const writtenSuffix = written.slice(writtenMatch.index + writtenMatch[0].length);
console.log((origSuffix === writtenSuffix ? 'PASS' : 'FAIL') + ' prose-after-fence-byte-identical');

const origObj = JSON.parse(origMatch[1]);
const writtenObj = JSON.parse(writtenMatch[1]);

// Every field OTHER than dispatches[] must be deep-equal, unchanged.
for (const key of Object.keys(origObj)) {
  if (key === 'dispatches') continue;
  const same = JSON.stringify(origObj[key]) === JSON.stringify(writtenObj[key]);
  console.log((same ? 'PASS' : 'FAIL') + ' field-preserved:' + key);
}

// Every dispatches[] entry's non-token fields (seq/role/kind/model/started/
// ended) must be unchanged too — only the six token fields may differ.
const TOKEN_FIELDS = ['input', 'output', 'cache_read', 'cache_write', 'cache_write_1h', 'tokens'];
for (let i = 0; i < origObj.dispatches.length; i++) {
  const o = origObj.dispatches[i];
  const w = writtenObj.dispatches[i];
  for (const key of Object.keys(o)) {
    if (TOKEN_FIELDS.includes(key)) continue;
    const same = JSON.stringify(o[key]) === JSON.stringify(w[key]);
    console.log((same ? 'PASS' : 'FAIL') + ' dispatch[' + i + '].' + key + '-preserved');
  }
}

// Print every WRITTEN dispatch's own token-field values, explicitly, so
// the shell test can assert on them directly (not just trust the tool's
// own dry-run self-report) — this is what actually pins the
// null-on-unattributed rule: ALL SIX fields, not merely `tokens`.
for (let i = 0; i < writtenObj.dispatches.length; i++) {
  const w = writtenObj.dispatches[i];
  for (const key of TOKEN_FIELDS) {
    console.log('TOKENFIELD task=' + task + ' index=' + i + ' ' + key + '=' + JSON.stringify(w[key]));
  }
}
VERIFYEOF

for TASK_IID in 100 200; do
  VERIFY_OUT="$(node "$WORK_DIR/verify.cjs" "$REPORTS" "$WRITE_DIR/task-$TASK_IID.md" "$TASK_IID")"
  FAIL_LINES="$(printf '%s\n' "$VERIFY_OUT" | grep '^FAIL' || true)"
  assert_eq "write: task #$TASK_IID — every non-token field preserved (no FAIL lines)" "" "$FAIL_LINES"
done

# --- null-on-unattributed, pinned against the WRITTEN body itself (not the
# tool's own dry-run self-report): task #100's dispatches[1]
# (reviewer/initial) has no mined match anywhere in the fixture transcripts
# — ALL SIX token fields must read `null`, not merely `tokens`.
VERIFY_100="$(node "$WORK_DIR/verify.cjs" "$REPORTS" "$WRITE_DIR/task-100.md" "100")"
for FIELD in input output cache_read cache_write cache_write_1h tokens; do
  LINE="$(printf '%s\n' "$VERIFY_100" | grep "^TOKENFIELD task=100 index=1 $FIELD=")"
  assert_eq "null-on-unattributed: task #100 dispatches[1].$FIELD" "TOKENFIELD task=100 index=1 $FIELD=null" "$LINE"
done

# --- matched entry, pinned the same way: task #100's dispatches[0]
# (coder/initial) DOES have a mined match — every field must be the
# MEASURED value, never null and never the old value.
VERIFY_100_MATCHED_INPUT="$(printf '%s\n' "$VERIFY_100" | grep '^TOKENFIELD task=100 index=0 input=')"
assert_eq "matched entry: task #100 dispatches[0].input" "TOKENFIELD task=100 index=0 input=10" "$VERIFY_100_MATCHED_INPUT"
VERIFY_100_MATCHED_TOKENS="$(printf '%s\n' "$VERIFY_100" | grep '^TOKENFIELD task=100 index=0 tokens=')"
assert_eq "matched entry: task #100 dispatches[0].tokens" "TOKENFIELD task=100 index=0 tokens=30" "$VERIFY_100_MATCHED_TOKENS"

# =====================================================================
# 4. Idempotency / "changed" detection: feeding the just-written bodies
#    back in as the new source must recompute IDENTICAL values (this
#    repository's own real Task #246, mined live before this test's
#    fixtures were built, round-tripped this exact way — see the Coder's
#    dry-run proof of work) — `changed` must read false and NOTHING gets
#    written a second time, even with --write.
# =====================================================================

cat > "$WORK_DIR/reroll-reports.cjs" <<'REROLLEOF'
'use strict';
const fs = require('fs');
const path = require('path');
const [, , writeDir, out] = process.argv;
const b100 = fs.readFileSync(path.join(writeDir, 'task-100.md'), 'utf8');
const b200 = fs.readFileSync(path.join(writeDir, 'task-200.md'), 'utf8');
fs.writeFileSync(
  out,
  JSON.stringify([
    { task: 100, noteId: 'note-100', body: b100 },
    { task: 200, noteId: 'note-200', body: b200 },
  ]),
  'utf8',
);
REROLLEOF
node "$WORK_DIR/reroll-reports.cjs" "$WRITE_DIR" "$WORK_DIR/reports-reroll.json"

RE_WRITE_DIR="$WORK_DIR/write-out-reroll"
mkdir -p "$RE_WRITE_DIR"
REROLL_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$WORK_DIR/reports-reroll.json" --write --write-out "$RE_WRITE_DIR")"
assert_contains "idempotency: task #100 unchanged, skipped" "SKIP TASK 100: no change" "$REROLL_OUT"
assert_contains "idempotency: task #200 unchanged, skipped" "SKIP TASK 200: no change" "$REROLL_OUT"
RE_WRITE_FILE_COUNT="$(find "$RE_WRITE_DIR" -type f | wc -l | tr -d ' ')"
assert_eq "idempotency: no files written on the re-roll" "0" "$RE_WRITE_FILE_COUNT"

# =====================================================================
# 5. A report whose body carries no fenced JSON at all: reported as an
#    ERROR for that Task, not a crash — and the run exits non-zero, never
#    silently dropping the malformed Task from the count.
# =====================================================================

cat > "$WORK_DIR/reports-bad.json" <<'EOF'
[{"task": 999, "noteId": "n", "body": "no fence in this body at all"}]
EOF
if node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$WORK_DIR/reports-bad.json" >"$WORK_DIR/bad.out" 2>"$WORK_DIR/bad.err"; then
  BAD_EXIT=0
else
  BAD_EXIT=$?
fi
BAD_ERR="$(cat "$WORK_DIR/bad.err" 2>/dev/null || true)"
assert_eq "malformed report: exits non-zero" "1" "$BAD_EXIT"
assert_contains "malformed report: error names the task and the reason" "task #999: no \`\`\`json fence found" "$BAD_ERR"

# =====================================================================
# 5b. FINDING 2 (#469 round 2) — a note whose body matches the report
#    schema/draft markers (the exact substrings LIVE mode's own
#    loadReportsLive() uses to SELECT a candidate) but carries NO fenced
#    block at all: kekrop-lab/dashboards/dashboard's own Tasks #2/#3/#4/#6/#7
#    hit exactly this shape (Task #469 comment 21342). This must be a named,
#    counted, NON-FATAL skip — never folded into the fatal error count, and
#    the run must still exit 0 (a project with only legacy-shaped reports
#    among its candidates must be able to produce a clean run) — while a
#    note carrying no such markers at all (task #999 above) stays a hard,
#    fatal error, unchanged.
# =====================================================================

cat > "$WORK_DIR/reports-legacy.json" <<'EOF'
[{"task": 998, "noteId": "n", "body": "some prose mentioning \"schema\": \"kekrop-task-report/1\" and \"draft\": false as plain text, never inside a fenced code block at all"}]
EOF
if node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$WORK_DIR/reports-legacy.json" >"$WORK_DIR/legacy.out" 2>"$WORK_DIR/legacy.err"; then
  LEGACY_EXIT=0
else
  LEGACY_EXIT=$?
fi
LEGACY_ERR="$(cat "$WORK_DIR/legacy.err" 2>/dev/null || true)"
LEGACY_OUT="$(cat "$WORK_DIR/legacy.out" 2>/dev/null || true)"
assert_eq "Finding 2: legacy/non-fenced report — run exits 0, never fatal" "0" "$LEGACY_EXIT"
case "$LEGACY_OUT" in
  *"TASK 998:"*)
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [Finding 2: task #998 is NOT reported as a TASK line (it was never parsed into a report)]:
  expected haystack NOT to contain: TASK 998:
  actual haystack: $LEGACY_OUT"
    ;;
esac
assert_contains "Finding 2: NOTE names the task and the reason, on stderr" "task #998: note body matches the report schema/draft markers but carries no" "$LEGACY_ERR"
LEGACY_SUMMARY="$(printf '%s\n' "$LEGACY_OUT" | grep '^SUMMARY: ')"
assert_contains "Finding 2: summary — entries_skipped_legacy=1" "entries_skipped_legacy=1" "$LEGACY_SUMMARY"
assert_contains "Finding 2: summary — tasks_covered=0 (task #998 excluded, never a fatal error either)" "tasks_covered=0" "$LEGACY_SUMMARY"

# =====================================================================
# 6. --task filter scopes the run to just the named Task(s).
# =====================================================================

SCOPED_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 100)"
assert_contains "scoped run: task #100 present" "TASK 100:" "$SCOPED_OUT"
case "$SCOPED_OUT" in
  *"TASK 200:"*)
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [scoped run: task #200 absent]:
  expected haystack NOT to contain: TASK 200:
  actual haystack: $SCOPED_OUT"
    ;;
esac

# =====================================================================
# 7. Protected entries (#466): a dispatches[] position that ALREADY carries
#    a complete six-field split must never be touched — neither nulled when
#    unmatched, nor overwritten when a mined candidate exists at that cursor
#    position. Task #300's fixture reproduces the actual root cause found
#    on this project's own Task #294: session-c/subagents/agent-e1.jsonl is
#    ONE resumed sub-agent transcript whose notification subject never
#    varies ("gadget", never "rework r<N>"), so its WHOLE usage (tokens=200)
#    mines as a single coder/initial candidate — a stand-in for #294's own
#    devops/reviewer sub-agents, each resumed across three real dispatch
#    rounds under one agentId. Task #300's report already carries TWO
#    genuinely separate, complete, live-measured entries (seq1 tokens=100,
#    seq2 tokens=50): seq1 is the one the mined candidate WOULD wrongly
#    overwrite if matching alone gated the write (100 -> 200, a live
#    measurement destroyed by a stale/misattributed one); seq2 is the one
#    that would be wrongly NULLED under the old policy, since no mined
#    "coder|rework" candidate exists for this Task at all. Both must survive
#    completely unchanged.
# =====================================================================

PROTECTED_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 300)"
EXPECT_TASK300='TASK 300: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":null,"tokens":100,"protected":true},{"seq":2,"role":"coder","kind":"rework","matched":null,"tokens":50,"protected":true}],"changed":false}'
TASK300_LINE="$(printf '%s\n' "$PROTECTED_OUT" | grep '^TASK 300: ')"
assert_eq "protected: task #300 line (both entries protected, values unchanged, changed=false)" "$EXPECT_TASK300" "$TASK300_LINE"

PROTECTED_SUMMARY="$(printf '%s\n' "$PROTECTED_OUT" | grep '^SUMMARY: ')"
assert_contains "protected: summary — entries_protected=2" "entries_protected=2" "$PROTECTED_SUMMARY"
assert_contains "protected: summary — entries_left_null=0 (seq2 protected, never nulled)" "entries_left_null=0" "$PROTECTED_SUMMARY"

# The disagreement itself is surfaced, not just silently swallowed — a
# human running this dry-run must be able to see WHY seq1 was left alone.
PROTECTED_ERR="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 300 2>&1 >/dev/null)"
assert_contains "protected: NOTE surfaces the mined disagreement for seq1" "stored tokens=100 vs mined candidate tokens=200" "$PROTECTED_ERR"

# --write must genuinely write nothing for a Task where every entry is
# protected (changed=false) — the exact same "no needless churn" guarantee
# section 4 already pins for a fully-idempotent re-roll, exercised here via
# the protection path instead.
PROTECTED_WRITE_DIR="$WORK_DIR/protected-write-out"
mkdir -p "$PROTECTED_WRITE_DIR"
PROTECTED_WRITE_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 300 --write --write-out "$PROTECTED_WRITE_DIR")"
assert_contains "protected: --write skips task #300 (no change)" "SKIP TASK 300: no change" "$PROTECTED_WRITE_OUT"
PROTECTED_WRITE_FILE_COUNT="$(find "$PROTECTED_WRITE_DIR" -type f | wc -l | tr -d ' ')"
assert_eq "protected: --write writes nothing for task #300" "0" "$PROTECTED_WRITE_FILE_COUNT"

# =====================================================================
# 8. Mixed report (Reviewer round 1, #466): a report whose dispatches[]
#    hold ONE already-complete/protected entry alongside ONE genuinely
#    incomplete entry, in the SAME report, where the incomplete entry has a
#    real mined candidate available. This is the exact scenario the tool's
#    own header and REP-TOKEN-14 cite as the reason the
#    protection gate is per-ENTRY rather than per-REPORT: an otherwise-
#    populated report must still be backfillable for a genuinely incomplete
#    straggler. Task #300 alone does not pin this (both its entries are
#    protected); this fixture is what actually proves the claim.
#    Task #400: seq1 (coder/initial) already carries a complete split
#    (tokens=60) with NO mined candidate at all for that (role,kind) pair —
#    protected, unaffected either way. seq2 (coder/rework) carries NO token
#    fields going in and has a real mined match
#    (session-d/subagents/agent-f1.jsonl, tokens=13) — it must be filled.
# =====================================================================

MIXED_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 400)"
EXPECT_TASK400='TASK 400: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":null,"tokens":60,"protected":true},{"seq":2,"role":"coder","kind":"rework","matched":true,"tokens":13}],"changed":true}'
TASK400_LINE="$(printf '%s\n' "$MIXED_OUT" | grep '^TASK 400: ')"
assert_eq "mixed: task #400 line (seq1 protected untouched, seq2 backfilled with real mined value)" "$EXPECT_TASK400" "$TASK400_LINE"

MIXED_SUMMARY="$(printf '%s\n' "$MIXED_OUT" | grep '^SUMMARY: ')"
assert_contains "mixed: summary — entries_protected=1 (only seq1)" "entries_protected=1" "$MIXED_SUMMARY"
assert_contains "mixed: summary — entries_left_null=0 (seq2 matched, not nulled)" "entries_left_null=0" "$MIXED_SUMMARY"

# --write: seq1 must survive byte-identical (still tokens=60, not nulled or
# overwritten), seq2 must be written with its real mined value (tokens=13,
# every one of the six fields populated) — verified against the WRITTEN
# body itself, not just the tool's own dry-run self-report.
MIXED_WRITE_DIR="$WORK_DIR/mixed-write-out"
mkdir -p "$MIXED_WRITE_DIR"
MIXED_WRITE_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 400 --write --write-out "$MIXED_WRITE_DIR")"
assert_contains "mixed: --write reports task #400 written" "WROTE TASK 400:" "$MIXED_WRITE_OUT"
[ -f "$MIXED_WRITE_DIR/task-400.md" ] || { echo "ERROR: expected $MIXED_WRITE_DIR/task-400.md to exist" >&2; exit 1; }

MIXED_VERIFY_OUT="$(node "$WORK_DIR/verify.cjs" "$REPORTS" "$MIXED_WRITE_DIR/task-400.md" "400")"
MIXED_FAIL_LINES="$(printf '%s\n' "$MIXED_VERIFY_OUT" | grep '^FAIL' || true)"
assert_eq "mixed: task #400 — every non-token field preserved (no FAIL lines)" "" "$MIXED_FAIL_LINES"

MIXED_SEQ1_TOKENS="$(printf '%s\n' "$MIXED_VERIFY_OUT" | grep '^TOKENFIELD task=400 index=0 tokens=')"
assert_eq "mixed: seq1 (protected) tokens unchanged" "TOKENFIELD task=400 index=0 tokens=60" "$MIXED_SEQ1_TOKENS"
MIXED_SEQ2_TOKENS="$(printf '%s\n' "$MIXED_VERIFY_OUT" | grep '^TOKENFIELD task=400 index=1 tokens=')"
assert_eq "mixed: seq2 (incomplete, matched) tokens backfilled" "TOKENFIELD task=400 index=1 tokens=13" "$MIXED_SEQ2_TOKENS"
for FIELD in input output cache_read cache_write cache_write_1h; do
  MIXED_SEQ2_FIELD="$(printf '%s\n' "$MIXED_VERIFY_OUT" | grep "^TOKENFIELD task=400 index=1 $FIELD=")"
  case "$MIXED_SEQ2_FIELD" in
    *"=null")
      FAIL_COUNT=$((FAIL_COUNT + 1))
      FAILURES="$FAILURES
FAIL [mixed: seq2.$FIELD backfilled, not null]:
  actual: $MIXED_SEQ2_FIELD"
      ;;
  esac
done

# =====================================================================
# 9. DEFECT 2 regression (#469) — a report whose fence is COMPACT,
#    SINGLE-LINE JSON (renderReportComment's own real shape,
#    `JSON.stringify(report)` with no indent argument), fully protected. The
#    old detectIndent() found no second line to inspect and fell back to its
#    2-space default, reserializing every such report as multi-line and
#    reporting `changed:true` even though nothing was touched — the exact
#    false positive the maintainer's 2026-09-03 dry run hit on 113 real
#    Tasks (Task #294 named as one). Task #600's fixture reproduces the real
#    shape directly; `changed` must read false.
# =====================================================================

TASK600_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 600)"
TASK600_LINE="$(printf '%s\n' "$TASK600_OUT" | grep '^TASK 600: ')"
EXPECT_TASK600='TASK 600: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":null,"tokens":40,"protected":true}],"changed":false}'
assert_eq "Defect 2: compact single-line fence, fully protected -> changed:false (not the old spurious true)" "$EXPECT_TASK600" "$TASK600_LINE"

TASK600_SUMMARY="$(printf '%s\n' "$TASK600_OUT" | grep '^SUMMARY: ')"
assert_contains "Defect 2: summary — entries_protected=1" "entries_protected=1" "$TASK600_SUMMARY"

# --write must genuinely write nothing for task #600 (changed:false) — same
# "no needless churn" guarantee as every other untouched-report case.
DEFECT2_WRITE_DIR="$WORK_DIR/defect2-write-out"
mkdir -p "$DEFECT2_WRITE_DIR"
DEFECT2_WRITE_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 600 --write --write-out "$DEFECT2_WRITE_DIR")"
assert_contains "Defect 2: --write skips task #600 (no change)" "SKIP TASK 600: no change" "$DEFECT2_WRITE_OUT"
DEFECT2_WRITE_FILE_COUNT="$(find "$DEFECT2_WRITE_DIR" -type f | wc -l | tr -d ' ')"
assert_eq "Defect 2: --write writes nothing for task #600" "0" "$DEFECT2_WRITE_FILE_COUNT"

# =====================================================================
# 10. Unusable window (#469) — Task #700's seq1 is missing `ended` entirely,
#    seq2 is a zero-length `autoClosed` window. Neither entry is a complete
#    six-field split (nothing PROTECTED here), so under the old rule both
#    would simply have fallen into the same null-on-unattributed bucket as a
#    genuinely-searched-but-unmatched entry, with no way to tell the two
#    apart from this tool's own output. #469 requires both counted
#    separately (`entries_unusable_window`) and marked in the per-entry line
#    (`window: "unusable"`), never silently handled by the old cursor/
#    summing rule.
# =====================================================================

TASK700_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 700)"
TASK700_LINE="$(printf '%s\n' "$TASK700_OUT" | grep '^TASK 700: ')"
EXPECT_TASK700='TASK 700: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":false,"tokens":null,"window":"unusable"},{"seq":2,"role":"coder","kind":"rework","matched":false,"tokens":null,"window":"unusable"}],"changed":true}'
assert_eq "unusable window: task #700 (missing ended + zero-length autoClosed), both marked window:unusable" "$EXPECT_TASK700" "$TASK700_LINE"

TASK700_SUMMARY="$(printf '%s\n' "$TASK700_OUT" | grep '^SUMMARY: ')"
assert_contains "unusable window: summary — entries_unusable_window=2" "entries_unusable_window=2" "$TASK700_SUMMARY"
assert_contains "unusable window: summary — entries_left_null=2 (both null too, just also separately counted)" "entries_left_null=2" "$TASK700_SUMMARY"

# =====================================================================
# 10b. Mix of USABLE and UNUSABLE windows on the SAME (Task, role), under
#    the round-3 partition rule (#469 round 3, replacing round 2's own
#    SILENT-ABSORPTION defect — reviewer-reproduced on !510) — session-e/
#    subagents/agent-g1.jsonl. Task #900's seq2 (coder/rework) has no
#    `ended` at all (unusable). Under round 3, seq2 is no longer OMITTED
#    from the windows-file — it is INCLUDED, marked `excluded: true`, so it
#    still cuts its NEIGHBOURS at its own `started` (00:10) but is never
#    itself a bucketing target. seq1 and seq3 (both usable) are the only
#    windows a message can actually land IN; seq2 is a boundary only.
#    agentId g1's three messages:
#      - m-g1 at 00:00:00 (tokens=10): inside seq1's own original span.
#      - m-g2 at 00:12:00 (tokens=5): its own applicable window (the LAST
#        one whose `started` is `<= 00:12:00`) is seq2 (00:10) — excluded —
#        never seq1 (00:00, superseded by seq2's own later `started`) and
#        never seq3 (00:20, still in the future). Under round 3 this lands
#        in `unbucketed`, never absorbed into seq1 the way round 2's own
#        defect let it (round 2's own wrong expectation was seq1=15,
#        m-g1+m-g2 blended together — exactly the plausible-but-wrong
#        number #469 exists to remove).
#      - m-g3 at 00:22:00 (tokens=8): past seq3's own `started` (00:20).
#    Expected: seq1 = 10 (m-g1 alone), seq2 stays null/unusable (never a
#    bucketing target either way), seq3 = 8 (m-g3 alone), m-g2 (5 tokens)
#    lands in `unbucketed`.
# =====================================================================

TASK900_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 900)"
TASK900_LINE="$(printf '%s\n' "$TASK900_OUT" | grep '^TASK 900: ')"
EXPECT_TASK900='TASK 900: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":true,"tokens":10},{"seq":2,"role":"coder","kind":"rework","matched":false,"tokens":null,"window":"unusable"},{"seq":3,"role":"coder","kind":"rework","matched":true,"tokens":8}],"changed":true}'
assert_eq "mixed usable/unusable windows: task #900 (seq2 unusable+excluded-but-a-boundary, m-g2 goes unbucketed, never absorbed into seq1)" "$EXPECT_TASK900" "$TASK900_LINE"

TASK900_SUMMARY="$(printf '%s\n' "$TASK900_OUT" | grep '^SUMMARY: ')"
assert_contains "mixed usable/unusable: summary — entries_unusable_window=1 (only seq2)" "entries_unusable_window=1" "$TASK900_SUMMARY"
# NOTE: not asserting an exact unbucketed_messages= count here — a
# --task-scoped run's windows-file only covers task 900, so every OTHER
# agent in the shared transcripts fixture (unrelated to this case) also
# falls into "no usable window for this Task" and inflates the same
# summary total; the per-entry TASK900 assertion above is the precise,
# task-scoped proof that m-g2 landed in unbucketed rather than seq1.

# =====================================================================
# 11. Repeatable --transcripts-dir (#469 part E) — Task #800's seq1 is only
#    minable from transcripts-dir-a, seq2 only from transcripts-dir-b (a
#    stand-in for one GitLab project whose local transcripts are split
#    across two Claude Code project-transcript directories, e.g. a checkout
#    path change). Passing BOTH directories in one run must merge them into
#    ONE attribution set: neither entry is left null. Passing only ONE
#    directory demonstrates the hazard `--transcripts-dir` being
#    single-valued used to create: the OTHER entry comes back null — proof
#    that running this tool once per directory (instead of once with both)
#    would have each run null out what the other had just found.
# =====================================================================

TRANSCRIPTS_A="$FIXTURES/transcripts-dir-a"
TRANSCRIPTS_B="$FIXTURES/transcripts-dir-b"
[ -d "$TRANSCRIPTS_A" ] || { echo "ERROR: fixture transcripts-dir-a not found at $TRANSCRIPTS_A" >&2; exit 1; }
[ -d "$TRANSCRIPTS_B" ] || { echo "ERROR: fixture transcripts-dir-b not found at $TRANSCRIPTS_B" >&2; exit 1; }

TASK800_BOTH_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS_A" --transcripts-dir "$TRANSCRIPTS_B" --reports-file "$REPORTS" --task 800)"
TASK800_BOTH_LINE="$(printf '%s\n' "$TASK800_BOTH_OUT" | grep '^TASK 800: ')"
EXPECT_TASK800_BOTH='TASK 800: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":true,"tokens":40},{"seq":2,"role":"coder","kind":"rework","matched":true,"tokens":28}],"changed":true}'
assert_eq "repeatable --transcripts-dir: BOTH dirs together -> neither entry null (seq1 from dir A, seq2 from dir B)" "$EXPECT_TASK800_BOTH" "$TASK800_BOTH_LINE"

TASK800_A_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS_A" --reports-file "$REPORTS" --task 800)"
TASK800_A_LINE="$(printf '%s\n' "$TASK800_A_OUT" | grep '^TASK 800: ')"
EXPECT_TASK800_A='TASK 800: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":true,"tokens":40},{"seq":2,"role":"coder","kind":"rework","matched":false,"tokens":null}],"changed":true}'
assert_eq "repeatable --transcripts-dir: dir A ALONE -> seq2 (dir B's own) comes back null (the hazard)" "$EXPECT_TASK800_A" "$TASK800_A_LINE"

TASK800_B_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS_B" --reports-file "$REPORTS" --task 800)"
TASK800_B_LINE="$(printf '%s\n' "$TASK800_B_OUT" | grep '^TASK 800: ')"
EXPECT_TASK800_B='TASK 800: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":false,"tokens":null},{"seq":2,"role":"coder","kind":"rework","matched":true,"tokens":28}],"changed":true}'
assert_eq "repeatable --transcripts-dir: dir B ALONE -> seq1 (dir A's own) comes back null (the hazard, mirrored)" "$EXPECT_TASK800_B" "$TASK800_B_LINE"

# =====================================================================
# 11c. PROTECTED ENTRY IS A BOUNDARY, NEVER OMITTED (#473) — Task #1000's
#    seq1 (coder/initial) is a complete, protected six-field split
#    (tokens=100); seq2 (coder/rework), adjacent and genuinely incomplete
#    (no token fields going in), starts 10 minutes later. session-f/
#    subagents/agent-h1.jsonl models a single coder-role agentId with two
#    messages: m-h1 (tokens=7) at 00:02, inside seq1's OWN timeframe
#    (00:00-00:05); m-h2 (tokens=9) at 00:12, inside seq2's own timeframe
#    (00:10-00:15).
#
#    Before #473, buildWindowsFile() OMITTED the protected seq1 entirely, so
#    the windows-file for this Task held only seq2 — the SOLE window. Under
#    the partition's own "a message earlier than every window's own
#    `started` falls back to the FIRST window" rule, m-h1 (00:02, before
#    seq2's own 00:10) fell back to that lone window too, so seq2 wrongly
#    absorbed BOTH messages: 7+9=16. Verified directly against the pre-#473
#    code (this project's own HEAD~ before this fix, run standalone
#    alongside the unmodified mine-dispatch-tokens.cjs so `require`-relative
#    paths still resolved): `TASK 1000: ...,"seq":2,...,"tokens":16...` —
#    the exact absorbed total, byte-for-byte.
#
#    After #473, seq1 is included in the windows-file marked `excluded:
#    true`, exactly like an unusable-window entry already was — it still
#    cuts the partition boundary at its own `started` (00:00), so m-h1's
#    applicable window is now seq1 itself (excluded -> unbucketed), never
#    seq2. seq2 must come back with ONLY m-h2's own total: tokens=9.
# =====================================================================

TASK1000_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 1000)"
TASK1000_LINE="$(printf '%s\n' "$TASK1000_OUT" | grep '^TASK 1000: ')"
EXPECT_TASK1000='TASK 1000: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":null,"tokens":100,"protected":true},{"seq":2,"role":"coder","kind":"rework","matched":true,"tokens":9}],"changed":true}'
assert_eq "protected-entry-excluded (#473): task #1000 seq2 gets ONLY its own message (tokens=9), never seq1's absorbed 16" "$EXPECT_TASK1000" "$TASK1000_LINE"

TASK1000_SUMMARY="$(printf '%s\n' "$TASK1000_OUT" | grep '^SUMMARY: ')"
assert_contains "protected-entry-excluded: summary — entries_protected=1 (seq1 only, seq2 genuinely filled)" "entries_protected=1" "$TASK1000_SUMMARY"

# =====================================================================
# 11d. IDEMPOTENCY (#473, the sharper half) — running the SAME compute path
#    a SECOND time over the just-written, now-correct Task #1000 body must
#    propose NOTHING: seq2 (tokens=9, written by the first --write pass
#    below) becomes a COMPLETE six-field split and is therefore PROTECTED on
#    this second run, exactly like seq1 already was — so the second run's
#    windows-file marks BOTH entries `excluded: true`, m-h1 and m-h2 both
#    land in `unbucketed`, and neither entry is touched. Before #473 this
#    diverged instead: a correct first run made every filled entry
#    protected, and a second `--write` pass re-proposed the SAME absorbed
#    values for whatever was still null, corrupting what the first run got
#    right (see #472's own account of hitting this on a real Task).
# =====================================================================

IDEMPOTENT_WRITE_DIR="$WORK_DIR/idempotent-write-out"
mkdir -p "$IDEMPOTENT_WRITE_DIR"
node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 1000 --write --write-out "$IDEMPOTENT_WRITE_DIR" >/dev/null
[ -f "$IDEMPOTENT_WRITE_DIR/task-1000.md" ] || { echo "ERROR: expected $IDEMPOTENT_WRITE_DIR/task-1000.md to exist" >&2; exit 1; }

cat > "$WORK_DIR/reroll-1000.cjs" <<'REROLL1000EOF'
'use strict';
const fs = require('fs');
const path = require('path');
const [, , writeDir, out] = process.argv;
const b1000 = fs.readFileSync(path.join(writeDir, 'task-1000.md'), 'utf8');
fs.writeFileSync(out, JSON.stringify([{ task: 1000, noteId: 'note-1000', body: b1000 }]), 'utf8');
REROLL1000EOF
node "$WORK_DIR/reroll-1000.cjs" "$IDEMPOTENT_WRITE_DIR" "$WORK_DIR/reports-reroll-1000.json"

SECOND_WRITE_DIR="$WORK_DIR/idempotent-write-out-2"
mkdir -p "$SECOND_WRITE_DIR"
SECOND_RUN_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$WORK_DIR/reports-reroll-1000.json" --write --write-out "$SECOND_WRITE_DIR")"
SECOND_RUN_LINE="$(printf '%s\n' "$SECOND_RUN_OUT" | grep '^TASK 1000: ')"
EXPECT_SECOND_RUN='TASK 1000: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":null,"tokens":100,"protected":true},{"seq":2,"role":"coder","kind":"rework","matched":null,"tokens":9,"protected":true}],"changed":false}'
assert_eq "idempotency (#473): second pass over the already-correct Task #1000 proposes nothing (both entries now protected, changed=false)" "$EXPECT_SECOND_RUN" "$SECOND_RUN_LINE"
assert_contains "idempotency (#473): second pass skips the write" "SKIP TASK 1000: no change" "$SECOND_RUN_OUT"
SECOND_WRITE_FILE_COUNT="$(find "$SECOND_WRITE_DIR" -type f | wc -l | tr -d ' ')"
assert_eq "idempotency (#473): second --write writes nothing for task #1000" "0" "$SECOND_WRITE_FILE_COUNT"

# =====================================================================
# 12b. FENCE SELECTION (#469 round 3) — reviewer's own reproduction on !510:
#    a note whose free-prose "Follow-ups" text carries its OWN fenced
#    ```bash block BEFORE the real JSON fence. renderReportComment always
#    renders the JSON fence LAST; the old non-global FENCE_RE.exec() took
#    the LEFTMOST fence in the whole body instead (the bash block),
#    JSON.parse'd "echo hi", threw, and hard-errored the ENTIRE run even
#    though this report is perfectly valid and finalized. Task #950's
#    dispatches[1] is a fully PROTECTED six-field split (no mining needed,
#    isolating this case to fence selection alone) — the real report must
#    still be found and parsed, `changed` must read false (nothing to
#    rewrite, same "no needless churn" guarantee DEFECT 2's own task #600
#    case established).
# =====================================================================

cat > "$WORK_DIR/build-fence-fixture.cjs" <<'BUILDEOF'
'use strict';
const fs = require('fs');
const reportObj = {
  schema: 'kekrop-task-report/1',
  draft: false,
  task: 950,
  issue: null,
  branch: 'task/950-slug',
  mr: 95,
  route: ['impl'],
  dispatches: [
    {
      seq: 1,
      role: 'coder',
      kind: 'initial',
      model: { family: 'sonnet', id: 'claude-sonnet-5' },
      started: '2026-07-01T00:00:00.000Z',
      ended: '2026-07-01T00:05:00.000Z',
      input: 10,
      output: 5,
      cache_read: 0,
      cache_write: 0,
      cache_write_1h: 0,
      tokens: 15,
    },
  ],
  timing: { created: '2026-07-01T00:00:00.000Z', closed: '2026-07-01T00:10:00.000Z' },
  review: { cap: 3, rounds: [] },
  qa: null,
  pipelines: [],
  code: { commits: 1, files_changed: 1, loc_added: 3, loc_removed: 0, modules: [], tests_added: 0 },
};
const body = [
  'Execution report for Task #950 closed (fence-selection regression fixture, #469 round 3).',
  '',
  '**Adoption entry:** no adoption entry: internal tooling change.',
  '',
  '**Follow-ups:** run this locally to verify:',
  '```bash',
  'echo hi',
  '```',
  'then check the output.',
  '',
  '```json',
  JSON.stringify(reportObj),
  '```',
  '',
].join('\n');
fs.writeFileSync(process.argv[2], JSON.stringify([{ task: 950, noteId: 'note-950', body }]));
BUILDEOF

node "$WORK_DIR/build-fence-fixture.cjs" "$WORK_DIR/reports-fence950.json"

# A single call, stderr captured to a file — reaching the assert_eq below at
# all is itself proof the run exited 0 (this whole test file runs under
# `set -eu`; a non-zero exit here would abort the script before that line).
FENCE950_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$WORK_DIR/reports-fence950.json" --task 950 2>"$WORK_DIR/fence950.err")"
FENCE950_LINE="$(printf '%s\n' "$FENCE950_OUT" | grep '^TASK 950: ')"
FENCE950_ERR="$(cat "$WORK_DIR/fence950.err" 2>/dev/null || true)"
rm -f "$WORK_DIR/fence950.err"
EXPECT_FENCE950='TASK 950: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":null,"tokens":15,"protected":true}],"changed":false}'
assert_eq "fence selection: real JSON report parsed even though Follow-ups carries its own \`\`\`bash block before it (never the leftmost fence)" "$EXPECT_FENCE950" "$FENCE950_LINE"
case "$FENCE950_ERR" in
  *"does not parse"*)
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [fence selection: no \"does not parse\" error printed for task #950]:
  actual stderr: $FENCE950_ERR"
    ;;
esac

# =====================================================================
# 12c. FENCE SELECTION — JSON-TAGGED FENCE AS PRIMARY (#469 round 4).
#    Reproduces the real note shape measured on this project's own live
#    Tasks #278/#187/#154/#152/#145 (Task #469 comment 21381): a
#    pre-#350 report whose "Follow-ups" prose sits OUTSIDE the JSON fence
#    (report-schema.cjs's own #350 decision record) and quotes an example
#    command transcript inside a BARE ``` block that is never explicitly
#    re-closed with its own matching ``` before the real ```json fence
#    begins further down. Round 3's any-tag-only `g` regex treats that bare
#    opener as a fence candidate (the tag class accepts an EMPTY tag) and,
#    finding no nearby closer, its non-greedy capture keeps scanning until
#    it reaches the real fence's OWN closing marker — one bogus match,
#    content starting with the quoted prose, "fence 1/1", "does not parse".
#    Verified this exact fixture reproduces that byte-for-byte against the
#    merged round-3 code (master @ 1afb2ee) before this fix: "fences
#    found: 1", content "> git clon...", "Unexpected token '>'" — the
#    identical signature comment 21381 reports from the live sweep. The
#    json-TAGGED pattern never treats the bare opener as a candidate at
#    all (no "json" text follows those three backticks), so it correctly
#    finds and closes only the real fence — this is what this round
#    restores as the PRIMARY selector. Task #951's own dispatches[1] is a
#    fully PROTECTED six-field split, same isolation discipline as #950.
# =====================================================================

cat > "$WORK_DIR/build-fence951-fixture.cjs" <<'BUILDEOF'
'use strict';
const fs = require('fs');
const reportObj = {
  schema: 'kekrop-task-report/1',
  draft: false,
  task: 951,
  issue: null,
  branch: 'task/951-slug',
  mr: 96,
  route: ['impl'],
  dispatches: [
    {
      seq: 1,
      role: 'coder',
      kind: 'initial',
      model: { family: 'sonnet', id: 'claude-sonnet-5' },
      started: '2026-07-01T00:00:00.000Z',
      ended: '2026-07-01T00:05:00.000Z',
      input: 10,
      output: 5,
      cache_read: 0,
      cache_write: 0,
      cache_write_1h: 0,
      tokens: 15,
    },
  ],
  timing: { created: '2026-07-01T00:00:00.000Z', closed: '2026-07-01T00:10:00.000Z' },
  review: { cap: 3, rounds: [] },
  qa: null,
  pipelines: [],
  code: { commits: 1, files_changed: 1, loc_added: 3, loc_removed: 0, modules: [], tests_added: 0 },
};
// Pre-#350 shape: "Follow-ups" prose OUTSIDE the fence, quoting a command
// transcript in a BARE ``` block that never gets its own closing ``` before
// the real ```json fence begins — see this test's own header for why that
// (not merely "prose carries a fence at all", which #950 already covers)
// is the shape round 3's any-tag regex mis-recognizes.
const body = [
  'Execution report for Task #951 closed (fence-selection regression fixture, #469 round 4).',
  '',
  '**Follow-ups:** proof of the fix, session transcript:',
  '```',
  '> git clone https://gitlab.example/kekrop-lab/agent-core/instructions.git',
  '> cd instructions',
  '',
  'the block above never closes with its own ``` marker before the real fence below',
  '',
  '```json',
  JSON.stringify(reportObj),
  '```',
  '',
].join('\n');
fs.writeFileSync(process.argv[2], JSON.stringify([{ task: 951, noteId: 'note-951', body }]));
BUILDEOF

node "$WORK_DIR/build-fence951-fixture.cjs" "$WORK_DIR/reports-fence951.json"

FENCE951_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$WORK_DIR/reports-fence951.json" --task 951 2>"$WORK_DIR/fence951.err")"
FENCE951_LINE="$(printf '%s\n' "$FENCE951_OUT" | grep '^TASK 951: ')"
FENCE951_ERR="$(cat "$WORK_DIR/fence951.err" 2>/dev/null || true)"
rm -f "$WORK_DIR/fence951.err"
EXPECT_FENCE951='TASK 951: {"entries":[{"seq":1,"role":"coder","kind":"initial","matched":null,"tokens":15,"protected":true}],"changed":false}'
assert_eq "fence selection (round 4): real JSON report parsed even though Follow-ups carries its OWN never-reclosed bare \`\`\` block before it" "$EXPECT_FENCE951" "$FENCE951_LINE"
case "$FENCE951_ERR" in
  *"does not parse"*)
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [fence selection (round 4): no \"does not parse\" error printed for task #951]:
  actual stderr: $FENCE951_ERR"
    ;;
esac

# =====================================================================
# 13. LEGACY PROTECTED ENTRY WITH NO TIMESTAMPS (#475) — Task #1100's seq1
#    is a pre-#349 report shape: a COMPLETE six-field split (protected,
#    #466) whose `started`/`ended` are BOTH null, because it predates
#    server-stamped dispatches[] timestamps entirely. #473 sent this shape
#    straight into the windows-file as `{"excluded":true,"started":null,...}`
#    — the exact malformed-window shape mine-dispatch-tokens.cjs's own
#    loadWindows() refuses outright, aborting the WHOLE run (reproduced
#    for real on kekrop-lab/dnd-helper/back/core, a devops|initial entry).
#    This case must: (a) never abort the run; (b) leave seq1's own stored
#    value completely untouched (still protected); (c) mark it
#    `window: "unusable"` in the per-entry output, same word an ordinary
#    unusable-window entry uses, but distinguishable by `protected: true`
#    sitting alongside it; (d) count it separately, in its own SUMMARY
#    field `entries_protected_unusable_window`, never folded into the
#    ordinary `entries_unusable_window` (that one nulls the value, this one
#    never does — different facts); (e) name the affected address (Task
#    iid, seq) in a `NOTE:` line, since a neighbouring window may have
#    absorbed messages that genuinely belonged to it and that risk must be
#    surfaced, not swallowed.
# =====================================================================

if LEGACY1100_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 1100 2>"$WORK_DIR/legacy1100.err")"; then
  LEGACY1100_EXIT=0
else
  LEGACY1100_EXIT=$?
fi
LEGACY1100_ERR="$(cat "$WORK_DIR/legacy1100.err" 2>/dev/null || true)"
rm -f "$WORK_DIR/legacy1100.err"

assert_eq "legacy protected, no timestamps (#475): run does NOT abort" "0" "$LEGACY1100_EXIT"

LEGACY1100_LINE="$(printf '%s\n' "$LEGACY1100_OUT" | grep '^TASK 1100: ')"
EXPECT_LEGACY1100='TASK 1100: {"entries":[{"seq":1,"role":"devops","kind":"initial","matched":null,"tokens":50,"protected":true,"window":"unusable"}],"changed":false}'
assert_eq "legacy protected, no timestamps (#475): seq1 stays protected+untouched (tokens=50), marked window:unusable" "$EXPECT_LEGACY1100" "$LEGACY1100_LINE"

assert_contains "legacy protected, no timestamps (#475): address reported by NOTE" "task #1100: devops|initial seq 1" "$LEGACY1100_ERR"
assert_contains "legacy protected, no timestamps (#475): NOTE names the reason" "no started timestamp" "$LEGACY1100_ERR"

LEGACY1100_SUMMARY="$(printf '%s\n' "$LEGACY1100_OUT" | grep '^SUMMARY: ')"
assert_contains "legacy protected, no timestamps (#475): summary — entries_protected=1" "entries_protected=1" "$LEGACY1100_SUMMARY"
assert_contains "legacy protected, no timestamps (#475): summary — entries_protected_unusable_window=1" "entries_protected_unusable_window=1" "$LEGACY1100_SUMMARY"
assert_contains "legacy protected, no timestamps (#475): summary — entries_unusable_window=0 (not the ordinary nulled case)" "entries_unusable_window=0" "$LEGACY1100_SUMMARY"
assert_contains "legacy protected, no timestamps (#475): summary — entries_left_null=0 (never nulled, still protected)" "entries_left_null=0" "$LEGACY1100_SUMMARY"

# --write must genuinely write nothing for task #1100 (changed:false, value
# untouched) — same "no needless churn" guarantee as every other
# fully-protected/untouched-report case.
LEGACY1100_WRITE_DIR="$WORK_DIR/legacy1100-write-out"
mkdir -p "$LEGACY1100_WRITE_DIR"
LEGACY1100_WRITE_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS" --task 1100 --write --write-out "$LEGACY1100_WRITE_DIR")"
assert_contains "legacy protected, no timestamps (#475): --write skips task #1100 (no change)" "SKIP TASK 1100: no change" "$LEGACY1100_WRITE_OUT"
LEGACY1100_WRITE_FILE_COUNT="$(find "$LEGACY1100_WRITE_DIR" -type f | wc -l | tr -d ' ')"
assert_eq "legacy protected, no timestamps (#475): --write writes nothing for task #1100" "0" "$LEGACY1100_WRITE_FILE_COUNT"

# =====================================================================
# 12. --help / usage
# =====================================================================

if node "$SCRIPT" --help >"$WORK_DIR/out" 2>"$WORK_DIR/err"; then
  HELP_EXIT=0
else
  HELP_EXIT=$?
fi
HELP_ERR="$(cat "$WORK_DIR/err" 2>/dev/null || true)"
rm -f "$WORK_DIR/out" "$WORK_DIR/err"
assert_eq "help: exits 2" "2" "$HELP_EXIT"
assert_contains "help: mentions --transcripts-dir" "--transcripts-dir" "$HELP_ERR"

# --- no source mode given at all (neither --host/--project nor --reports-file)
if node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" >"$WORK_DIR/out" 2>"$WORK_DIR/err"; then
  NOMODE_EXIT=0
else
  NOMODE_EXIT=$?
fi
rm -f "$WORK_DIR/out" "$WORK_DIR/err"
assert_eq "no source mode given: exits 2 (usage)" "2" "$NOMODE_EXIT"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all backfill-dispatch-tokens.cjs table-driven cases passed"
