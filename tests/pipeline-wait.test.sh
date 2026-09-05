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
# Usage: sh tests/pipeline-wait.test.sh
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

echo "OK: all pipeline-wait.sh table-driven cases passed (success after a genuine still-running poll + failed/canceled terminal statuses + timeout distinct from both + --mr-iid head-pipeline resolution incl. no-head-pipeline refusal + unknown pipeline id + usage error makes no network call)"
