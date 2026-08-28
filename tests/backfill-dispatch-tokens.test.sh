#!/bin/sh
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
# transcript or tracker data). transcripts/ holds TWO sessions (session-a,
# session-b) so the cross-session ordering rule actually has something to
# prove: Task #200's two "rework" dispatches are mined from two DIFFERENT
# session files, and the tool must still pair them onto the report's own
# seq2/seq3 entries in true chronological order (by each dispatch's own
# `started` timestamp), never by which session happened to contain them.
# reports.json holds two Tasks' worth of pre-baked (offline) report bodies:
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
# 1. Dry-run over both fixture Tasks: pins the (role, kind, order) mapping
#    AND the null-on-unattributed rule, in one shot, via the tool's own
#    per-Task JSON line — the same exact-string-match idiom
#    tests/mine-dispatch-tokens.test.sh already uses for --agent-id.
# =====================================================================

DRYRUN_OUT="$(node "$SCRIPT" --transcripts-dir "$TRANSCRIPTS" --reports-file "$REPORTS")"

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
# 7. --help / usage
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
