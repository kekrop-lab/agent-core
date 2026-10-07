#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/pipeline-wait.sh (#497: the pipeline-wait script that
# gives a live agent a wake-up source between "merged the branch" and "the
# pipeline went green"). Deliberately at the repository ROOT, outside every
# vendored layer (core/, tooling/, stack/*) — the same way every sibling
# oracle in this directory is: consumers vendor pipeline-wait.sh itself,
# never this repository's test of it, so nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow.
#
# Self-contained: NO real network call and NO real GitLab token. The REAL
# tooling/pipeline-wait.sh runs end-to-end, as a genuine child process, with
# its own real `sleep`-driven polling loop intact — but its two GET calls
# (curl_auth: "curl -K - -sS -o <file> -w '%{http_code}' <url>") are
# intercepted by a stub `curl` placed first on PATH, keyed on the URL's own
# pipeline/MR id, exactly the technique tests/merge-gate-legs.test.sh already
# uses for this same script family (the same curl_auth()/-K - idiom). This
# is a deliberate CHANGE from this file's first version (#497 review round
# 1): that version drove a real Node http.createServer(...) fake GitLab
# instead, which needs a real `curl` binary on PATH to actually reach it —
# but `agent-core-ci:1` (Dockerfile.ci) deliberately does NOT carry curl
# (reserved for the publish stage), so the job failed on every CI run with
# "curl: not found" despite passing locally on a dev machine that happens to
# have curl installed. The stub-curl technique needs no real curl at all, so
# the CI image's own documented policy stays untouched. A per-pipeline-id
# poll counter lives in a WORK_DIR file (never in-process state) because the
# stub is a fresh `curl` process on every single poll, unlike a script-scoped
# Node fake that can just close over a variable.
#
# Cases (the Task's own "Done when" line: success, failure and timeout
# against a faked GitLab, including that it does NOT return early on a
# still-running pipeline):
#   - --pipeline-id, polled while "running" for two polls before "success":
#     exit 0, and the stub's own poll-count file proves at least three
#     polls actually happened (never a return on the first "running" read).
#   - --pipeline-id immediately "failed": exit 1 on the very first poll.
#   - --pipeline-id immediately "canceled": exit 1 (the other non-success
#     terminal status this script's own header names).
#   - --pipeline-id that never leaves "running": exit 2 (timeout) once
#     --timeout elapses, never exit 0 or 1 — a DISTINCT code from the
#     failure exit code above, asserted by checking the two cases never
#     share an exit code.
#   - --mr-iid resolved to its own head pipeline (a DIFFERENT pipeline id
#     than a literal --pipeline-id case), which then reaches "success".
#   - --mr-iid whose MR reports "head_pipeline":null: exit 4, no pipeline
#     endpoint ever hit.
#   - an unknown --pipeline-id (fake 404): exit 4.
#   - --host and --project both omitted: exit 3 (usage), no network call at
#     all — asserted via the stub's own call-log file staying unwritten.
#
# Plus agent-core Task #638 (child of Issue #636): "manual"/"blocked" are
# TERMINAL for waiting purposes, a THIRD kind of answer distinct from 0/1/2 —
#   - --pipeline-id "manual": exit 5 immediately (well under --timeout),
#     naming the one job actually sitting "manual" ("web-e2e") and NOT
#     naming an already-"success" job in the same list ("unit-tests").
#   - --pipeline-id "blocked": exit 5, empty job list — no crash, no
#     collision with the timeout(2)/failure(1) exit codes.
#   - --pipeline-id "scheduled" (the "delayed" group): NOT terminal, still
#     waited on exactly like "running" until --timeout (exit 2), but the
#     timeout message names the group as "delayed".
#   - rework r1 (Reviewer findings on !683): --pipeline-id reporting an
#     UNRECOGNIZED future status waits until --timeout exactly like
#     "running", never exit 5; --pipeline-id "manual" whose own jobs GET
#     genuinely FAILS (500) still exits 5, never an error; a genuine
#     mechanical cross-check — never a comment-vs-comment comparison — that
#     derives one side from a real `require()` of pipeline-poll.cjs's own
#     live STATUS_GROUPS object and the other from this script's own real
#     `case "$STATUS" in` arms (proven to fail on real drift by mutating
#     each side in turn, with only that side's own comment left untouched);
#     and a direct unit check of classifyPipelineStatus() itself proving an
#     unrecognized status returns "running".
#
# Usage: sh tests/pipeline-wait.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts (docs/tooling) checked here:
#   TLS-12 - pipeline-wait.sh blocks until one pipeline is terminal and reports it through its exit code
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TARGET_SCRIPT="$REPO_ROOT/tooling/pipeline-wait.sh"

[ -f "$TARGET_SCRIPT" ] || { echo "ERROR: target script not found at $TARGET_SCRIPT" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/pipeline-wait-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# ===========================================================================
# Stub curl: intercepts pipeline-wait.sh's two GET calls (merge_requests/:iid
# and pipelines/:id) and answers from canned bodies keyed on the URL's own
# trailing id — never a real network call. A per-pipeline-id poll count is
# tracked in a WORK_DIR file (STUB_STATE_DIR), since each poll is a fresh
# `curl` process with no memory of the one before it; a call-log file records
# that ANY invocation happened at all, for the "usage error makes no network
# call" case below.
# ===========================================================================

STUB_BIN_DIR="$WORK_DIR/stub-bin"
mkdir -p "$STUB_BIN_DIR"
cat > "$STUB_BIN_DIR/curl" <<'STUB'
#!/bin/sh
# Fake curl for pipeline-wait.test.sh: see that file's own header for why
# this exists instead of a real fake-GitLab HTTP server.
set -eu
OUT_FILE=""
URL=""
while [ $# -gt 0 ]; do
  case "$1" in
    -o) OUT_FILE="$2"; shift 2 ;;
    -w) shift 2 ;;
    -K) shift 2 ;;
    -sS) shift ;;
    *) URL="$1"; shift ;;
  esac
done
# Drain the "-K -" config the real call pipes on stdin — the fake header
# line is not consulted, since there is no real server to authenticate to.
cat >/dev/null
[ -n "$OUT_FILE" ] || { echo "stub curl: no -o target given" >&2; exit 1; }

echo "1" >> "$STUB_STATE_DIR/call.log"

case "$URL" in
  *"/merge_requests/50")
    BODY='{"iid":50,"head_pipeline":{"id":104,"status":"running"}}'
    CODE=200
    ;;
  *"/merge_requests/51")
    BODY='{"iid":51,"head_pipeline":null}'
    CODE=200
    ;;
  *"/pipelines/100")
    # Running for the first two polls, success from the third poll onward —
    # proves the script does NOT return on the first (or second) still-
    # running read.
    COUNT_FILE="$STUB_STATE_DIR/poll-100.count"
    N="$(cat "$COUNT_FILE" 2>/dev/null || echo 0)"
    N=$((N + 1))
    printf '%s' "$N" > "$COUNT_FILE"
    if [ "$N" -lt 3 ]; then
      BODY='{"id":100,"status":"running"}'
    else
      BODY='{"id":100,"status":"success"}'
    fi
    CODE=200
    ;;
  *"/pipelines/101")
    BODY='{"id":101,"status":"failed"}'
    CODE=200
    ;;
  *"/pipelines/102")
    BODY='{"id":102,"status":"canceled"}'
    CODE=200
    ;;
  *"/pipelines/103")
    # Always running — never reaches a terminal status, so the script's own
    # --timeout must be what ends the wait.
    BODY='{"id":103,"status":"running"}'
    CODE=200
    ;;
  *"/pipelines/104")
    BODY='{"id":104,"status":"success"}'
    CODE=200
    ;;
  *"/pipelines/105/jobs")
    # Named job list for pipeline 105's own "manual" case below — "id",
    # "status", "stage", "name" in GitLab's own real field order, the shape
    # extract_waiting_job_names relies on.
    BODY='[{"id":501,"status":"manual","stage":"deploy","name":"web-e2e"},{"id":502,"status":"success","stage":"test","name":"unit-tests"}]'
    CODE=200
    ;;
  *"/pipelines/105")
    # agent-core Task #638: "manual" is TERMINAL for waiting purposes — exit
    # 5 immediately, never exit 2 (timeout) or exit 0/1.
    BODY='{"id":105,"status":"manual"}'
    CODE=200
    ;;
  *"/pipelines/106/jobs")
    BODY='[]'
    CODE=200
    ;;
  *"/pipelines/106")
    # "blocked" — the other awaiting-action status, exit 5, no job names
    # available (empty job list) — the message still names "no names",
    # never an error.
    BODY='{"id":106,"status":"blocked"}'
    CODE=200
    ;;
  *"/pipelines/107")
    # "scheduled" — the "delayed" group: NOT terminal, kept waiting exactly
    # like "running" until --timeout, but the timeout message names the
    # group as "delayed", not "running".
    BODY='{"id":107,"status":"scheduled"}'
    CODE=200
    ;;
  *"/pipelines/108")
    # An UNRECOGNIZED future status — must land in "running", never treated
    # as terminal: kept waiting exactly like an ordinary "running" pipeline,
    # never exit 5 and never a crash (agent-core Task #638 rework r1,
    # Reviewer Major finding).
    BODY='{"id":108,"status":"totally-unknown-future-status"}'
    CODE=200
    ;;
  *"/pipelines/109/jobs")
    # The jobs-list GET itself genuinely fails (500) — see pipeline 109
    # below.
    BODY='{"message":"stub: jobs list transport failure"}'
    CODE=500
    ;;
  *"/pipelines/109")
    # "manual" too, but its own jobs GET fails — still exit 5, message
    # degrades gracefully (no job names), never an error exit (agent-core
    # Task #638 rework r1, Reviewer Major finding: this degrade-gracefully
    # path was previously exercised only via an empty-but-successful job
    # list, never a genuinely FAILED jobs read).
    BODY='{"id":109,"status":"manual"}'
    CODE=200
    ;;
  *)
    # Anything else (e.g. the unknown-pipeline-id case, pipeline 999): a
    # genuine 404, the same shape GitLab itself returns for an unknown id.
    BODY='{"message":"404 Not found"}'
    CODE=404
    ;;
esac

printf '%s' "$BODY" > "$OUT_FILE"
printf '%s' "$CODE"
STUB
chmod +x "$STUB_BIN_DIR/curl"

# run_wait <extra pipeline-wait.sh args...>
# Runs the REAL pipeline-wait.sh (--host/--project are dummy values, never
# reaching a real host thanks to the stub curl above) and stashes rc/output
# in WAIT_RC / WAIT_OUTPUT.
run_wait() {
  set +e
  WAIT_OUTPUT="$(PATH="$STUB_BIN_DIR:$PATH" \
    STUB_STATE_DIR="$WORK_DIR" \
    GITLAB_TOKEN="dummy-token" \
    sh "$TARGET_SCRIPT" --host "http://fake-gitlab.invalid" --project "1" "$@" 2>&1)"
  WAIT_RC=$?
  set -e
}

# run_wait_no_args
# Same as run_wait, but passes NO arguments at all — the usage-error case,
# which must never reach the stub curl (nothing to key on if it did).
run_wait_no_args() {
  set +e
  WAIT_OUTPUT="$(PATH="$STUB_BIN_DIR:$PATH" \
    STUB_STATE_DIR="$WORK_DIR" \
    GITLAB_TOKEN="dummy-token" \
    sh "$TARGET_SCRIPT" 2>&1)"
  WAIT_RC=$?
  set -e
}

# assert_wait <label> <expected-rc> <substring that must appear>
assert_wait() {
  AW_LABEL="$1"
  AW_EXPECT_RC="$2"
  AW_SUBSTR="$3"
  if [ "$WAIT_RC" -eq "$AW_EXPECT_RC" ] && printf '%s' "$WAIT_OUTPUT" | grep -qF "$AW_SUBSTR"; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$AW_LABEL]: expected rc=$AW_EXPECT_RC and output containing [$AW_SUBSTR], got rc=$WAIT_RC:
$(printf '%s\n' "$WAIT_OUTPUT" | sed 's/^/    /')"
}

# ---- success, after genuinely polling a still-running pipeline ------------
run_wait --pipeline-id 100 --poll-interval 1 --timeout 30
assert_wait "still-running pipeline eventually succeeds" 0 'reached terminal status "success"'
POLL_100="$(cat "$WORK_DIR/poll-100.count" 2>/dev/null || echo 0)"
if [ "$POLL_100" -lt 3 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [still-running pipeline eventually succeeds]: expected at least 3 polls (never returning on the first \"running\" read), stub curl saw $POLL_100"
fi

# ---- failed / canceled terminal statuses -----------------------------------
run_wait --pipeline-id 101 --poll-interval 1 --timeout 30
assert_wait "immediately failed" 1 'reached terminal status "failed"'

run_wait --pipeline-id 102 --poll-interval 1 --timeout 30
assert_wait "immediately canceled" 1 'reached terminal status "canceled"'

# ---- timeout, never returning 0 or 1 for a pipeline that never becomes
# terminal — a DISTINCT exit code (2) from the failure exit code (1) above --
run_wait --pipeline-id 103 --poll-interval 1 --timeout 2
assert_wait "timeout on a pipeline that never leaves running" 2 "TIMEOUT"
if [ "$WAIT_RC" -eq 1 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [timeout exit code stays distinct from failure]: timeout case returned rc=1, the same code as a genuine terminal failure"
fi

# ---- --mr-iid resolution to its own head pipeline --------------------------
run_wait --mr-iid 50 --poll-interval 1 --timeout 30
assert_wait "mr-iid resolves to its own head pipeline, which succeeds" 0 "pipeline 104"

run_wait --mr-iid 51 --poll-interval 1 --timeout 30
assert_wait "mr-iid with no head pipeline at all is refused" 4 "no head pipeline reported"

# ---- unknown pipeline id (fake 404) ----------------------------------------
run_wait --pipeline-id 999 --poll-interval 1 --timeout 30
assert_wait "unknown pipeline id" 4 "HTTP 404"

# ---- awaiting-action (agent-core Task #638): "manual"/"blocked" are
# TERMINAL for waiting purposes, exit 5, distinct from 0/1/2 -----------------
run_wait --pipeline-id 105 --poll-interval 1 --timeout 30
assert_wait "manual pipeline exits 5 immediately, naming the waiting job" 5 "AWAITING-ACTION"
if ! printf '%s' "$WAIT_OUTPUT" | grep -qF "web-e2e"; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [manual pipeline names the waiting job]: expected output to name \"web-e2e\", got: $WAIT_OUTPUT"
fi
if printf '%s' "$WAIT_OUTPUT" | grep -qF "unit-tests"; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [manual pipeline names only the manual job]: output wrongly named the already-\"success\" job \"unit-tests\": $WAIT_OUTPUT"
fi

run_wait --pipeline-id 106 --poll-interval 1 --timeout 30
assert_wait "blocked pipeline exits 5 immediately, no job names available" 5 "AWAITING-ACTION"
if [ "$WAIT_RC" -eq 2 ] || [ "$WAIT_RC" -eq 1 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [awaiting-action exit code stays distinct]: blocked-pipeline case returned rc=$WAIT_RC, sharing a code with timeout(2) or failure(1)"
fi

# ---- delayed group (scheduled/waiting_for_resource): NOT terminal, still
# waited on like "running" until --timeout, but the group is named ----------
run_wait --pipeline-id 107 --poll-interval 1 --timeout 2
assert_wait "scheduled pipeline is delayed, not awaiting-action - waits until timeout" 2 "TIMEOUT"
if ! printf '%s' "$WAIT_OUTPUT" | grep -qF "delayed"; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [delayed group named on timeout]: expected the timeout message to name the \"delayed\" group, got: $WAIT_OUTPUT"
fi

# ---- unrecognized status: must land in "running", never treated as
# terminal (agent-core Task #638 rework r1, Reviewer Major finding) --------
run_wait --pipeline-id 108 --poll-interval 1 --timeout 2
assert_wait "unrecognized status is classified as running, not awaiting-action" 2 "TIMEOUT"
if [ "$WAIT_RC" -eq 5 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [unrecognized status never terminal]: an unrecognized future status wrongly exited 5 (awaiting-action) instead of waiting until --timeout"
fi

# ---- awaiting-action whose own jobs GET genuinely fails: still exit 5,
# never an error, message degrades gracefully (agent-core Task #638 rework
# r1, Reviewer Major finding — the previous "blocked" case only exercised a
# genuinely empty but SUCCESSFUL job list, never a failed read) ------------
run_wait --pipeline-id 109 --poll-interval 1 --timeout 30
assert_wait "manual pipeline exits 5 even when its own jobs read fails" 5 "AWAITING-ACTION"

# ---- STATUS-GROUPS cross-check (agent-core Task #638's own §3 — REWORKED,
# rework r1, Reviewer Critical finding on !683): the ORIGINAL version of this
# case compared the two files' own hand-typed "STATUS-GROUPS:" marker
# COMMENTS against each other, which can never catch real drift between the
# two IMPLEMENTATIONS — a status added to the live STATUS_GROUPS object (or
# to a live `case` arm) with the marker comment left untouched sailed
# through unnoticed (verified empirically by the Reviewer: adding 'stale' to
# pipeline-poll.cjs's own STATUS_GROUPS.failed array, marker comment
# untouched, still passed this test). BOTH sides below are now derived from
# the REAL, LIVE code instead — the cjs side via a genuine `require()` of
# pipeline-poll.cjs's own STATUS_GROUPS object (never that file's own
# comment), and the sh side via grep against THIS SCRIPT's own real `case
# "$STATUS" in` arms (never this file's own header comment) — so a change to
# either real implementation that is not mirrored into the other is caught,
# not merely a change to either comment. The header's own "STATUS-GROUPS:"
# marker lines stay as human-facing documentation only; neither is read by
# this case any more.
POLL_CJS="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/pipeline-poll.cjs"

# Canonical "group=a,b,c ..." string built from the REAL, LIVE STATUS_GROUPS
# object in pipeline-poll.cjs, via an actual `require()` — never that
# module's own comment text.
CJS_REAL="$(node -e '
const m = require(process.argv[1]);
const order = ["success", "failed", "awaiting-action", "delayed"];
process.stdout.write(order.map((g) => g + "=" + m.STATUS_GROUPS[g].slice().join(",")).join(" "));
' "$POLL_CJS" 2>/dev/null || true)"

# The SAME canonical string, built from THIS SCRIPT's own REAL `case` arms —
# each extracted by matching the WHOLE, trimmed case-pattern line (never a
# substring match, which would also hit extract_waiting_job_names' own
# regex literal a few lines above the real "manual|blocked)" arm) — so this
# reads the actual branch the interpreter dispatches on, never a comment.
sh_case_statuses() {
  # $1: a pipe-escaped case-pattern regex (e.g. 'manual\|blocked') expected
  # to appear as an entire, whitespace-trimmed line ending in ")".
  grep -oE "^[[:space:]]*$1\\)[[:space:]]*\$" "$TARGET_SCRIPT" \
    | head -1 | sed 's/^[[:space:]]*//; s/)[[:space:]]*$//' | tr '|' ','
}
SH_SUCCESS="$(sh_case_statuses 'success')"
SH_FAILED="$(sh_case_statuses 'failed\|canceled\|skipped')"
SH_AWAITING="$(sh_case_statuses 'manual\|blocked')"
# The "delayed" group is not its own case ARM (delayed keeps polling, it
# never exits on its own) — it is the one status pair that flips
# STATUS_GROUP to "delayed" inside the post-loop classification. Matched via
# the unique "STATUS_GROUP=\"delayed\"" substring on its own real line, not
# a comment.
SH_DELAYED="$(grep -F 'STATUS_GROUP="delayed"' "$TARGET_SCRIPT" \
  | head -1 | sed 's/^[[:space:]]*//; s/)[[:space:]].*$//' | tr '|' ',')"
SH_REAL="success=$SH_SUCCESS failed=$SH_FAILED awaiting-action=$SH_AWAITING delayed=$SH_DELAYED"

if [ -z "$CJS_REAL" ] || [ -z "$SH_SUCCESS" ] || [ -z "$SH_FAILED" ] || [ -z "$SH_AWAITING" ] || [ -z "$SH_DELAYED" ] || [ "$CJS_REAL" != "$SH_REAL" ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [status-groups-match-cjs]: $TARGET_SCRIPT's own REAL case arms disagree with $POLL_CJS's REAL, live STATUS_GROUPS object (or extraction failed - an empty side is itself a failure):
    cjs (live object):    [$CJS_REAL]
    sh  (live case arms): [$SH_REAL]"
fi

# ---- direct unit check: classifyPipelineStatus() itself, on the REAL
# module (agent-core Task #638 rework r1, Reviewer Major finding) — an
# unrecognized status must return "running", never any other group.
CLASSIFY_UNKNOWN="$(node -e '
const m = require(process.argv[1]);
process.stdout.write(m.classifyPipelineStatus("totally-unknown-future-status"));
' "$POLL_CJS" 2>/dev/null || true)"
if [ "$CLASSIFY_UNKNOWN" != "running" ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [classify-unknown-status-is-running]: classifyPipelineStatus(\"totally-unknown-future-status\") returned [$CLASSIFY_UNKNOWN], expected \"running\""
fi

# ---- usage error: no network call at all -----------------------------------
rm -f "$WORK_DIR/call.log"
run_wait_no_args
assert_wait "missing --host/--project is a usage error" 3 "ERROR: --host and --project are both required"
if [ -f "$WORK_DIR/call.log" ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [missing --host/--project is a usage error]: expected zero network calls, but the stub curl call log was written"
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all pipeline-wait.sh table-driven cases passed (success after a genuine still-running poll + failed/canceled terminal statuses + timeout distinct from both + --mr-iid head-pipeline resolution incl. no-head-pipeline refusal + unknown pipeline id + usage error makes no network call + manual/blocked awaiting-action exit 5 naming the waiting job + scheduled delayed group still waits until timeout + unrecognized status still waits until timeout + manual pipeline with a failed jobs GET still exits 5 + STATUS_GROUPS cross-checked against pipeline-poll.cjs's own real, live object and this script's own real case arms, proven to fail on real drift by mutation + classifyPipelineStatus direct unit check)"
