#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Targets tooling/verified-tree-probe.sh and tooling/verified-tree-skip.sh (WORKING TREE copies),
# plus the verified-tree skip path of scripts/ci-run-test-group.sh and the wiring of
# stack/java/ci/qodana.yml and stack/java/ci/verified-tree-probe.yml (Task #1075).
# Docs facts this file checks, named by ID:
#   VEN-VTP-1 (one probe job, tag and release merge request pipelines only)
#   VEN-VTP-2 (verified only when all five conditions hold)
#   VEN-VTP-3 (never fails the pipeline, one-line reason)
#   VEN-VTP-4 (dotenv verdict with evidence pipeline id and nonce)
#   VEN-VTP-5 (a heavy job skips only on verified plus a matching nonce)
#   VEN-VTP-6 (release merge request case: same-sha push pipeline; no other pipeline affected)
#   VEN-VTP-7 (java-qodana uses the probe on the tag and release merge request cases)
#   VEN-VTP-8 (opt-in: only listed jobs, a consumer that does nothing sees no change)
#   VEN-VTP-9 (java-verify is on the default list and finishes early; each job is judged on its own)
# A local http.createServer stub plays GitLab (a scenario file read per request), so there is no
# token and no network. Lives at the repo root, outside every vendored layer.
# CI: job tests-core-curl (bash). Needs node, curl, bash.
# Usage: bash tests/verified-tree-probe.test.sh
# Exit:  0 all cases pass (prints one OK line); 1 otherwise.
# ---------------------------------------------------------------------------
# Execution-evidence marker: see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
PROBE="$REPO_ROOT/tooling/verified-tree-probe.sh"
SKIP="$REPO_ROOT/tooling/verified-tree-skip.sh"
WORK_DIR="$(mktemp -d)"
SERVER_PID=""
cleanup() { [ -z "$SERVER_PID" ] || kill "$SERVER_PID" 2>/dev/null || true; rm -rf "$WORK_DIR"; }
trap cleanup EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$2" = "$3" ] || fail "$1" "expected [$3] got [$2]"; }
assert_contains() { case "$2" in *"$3"*) ;; *) fail "$1" "expected [$2] to contain [$3]" ;; esac; }

# --- fake GitLab -----------------------------------------------------------------------------
# scenario.json: {mr, mrStatus, pipelines, pipelinesStatus, jobs, jobsStatus}.
# A missing status means 200; a missing body for an endpoint means 500 (an unexpected call fails
# loudly). The JOB-TOKEN header must carry "tok-secret", else 401. Every path is logged.
cat > "$WORK_DIR/fake.cjs" <<'JS'
const http = require('http'), fs = require('fs');
const [scenarioFile, portFile, logFile] = process.argv.slice(2);
http.createServer((req, res) => {
  const sc = JSON.parse(fs.readFileSync(scenarioFile, 'utf8'));
  const url = req.url;
  fs.appendFileSync(logFile, url + '\n');
  const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
  if (req.headers['job-token'] !== 'tok-secret') return send(401, { message: '401 Unauthorized' });
  let kind;
  if (url.includes('/merge_requests?')) kind = 'mr';
  else if (/\/pipelines\/\d+\/jobs/.test(url)) kind = 'jobs';
  else if (url.includes('/pipelines?')) kind = 'pipelines';
  if (!kind || sc[kind] === undefined) return send(500, { message: 'unexpected call ' + url });
  const status = sc[kind + 'Status'] || 200;
  send(status, sc[kind]);
}).listen(0, '127.0.0.1', function () { fs.writeFileSync(portFile, String(this.address().port)); });
JS
echo '{}' > "$WORK_DIR/scenario.json"
: > "$WORK_DIR/requests.log"
node "$WORK_DIR/fake.cjs" "$WORK_DIR/scenario.json" "$WORK_DIR/port" "$WORK_DIR/requests.log" &
SERVER_PID=$!
for _ in $(seq 1 100); do [ -s "$WORK_DIR/port" ] && break; sleep 0.1; done
[ -s "$WORK_DIR/port" ] || { echo "FAIL: fake GitLab did not start" >&2; exit 1; }
PORT="$(cat "$WORK_DIR/port")"

jobs_json() { # jobs_json <name:status>...
  local out="" sep="" a
  for a in "$@"; do
    out="$out$sep{\"id\":1,\"status\":\"${a#*:}\",\"stage\":\"verify\",\"name\":\"${a%%:*}\",\"pipeline\":{\"id\":777,\"status\":\"failed\"},\"user\":{\"name\":\"java-qodana\"}}"
    sep=","
  done
  printf '[%s]' "$out"
}

set_scenario() { # set_scenario <mr> <pipelines> <jobs> [extra-json-members]
  printf '{"mr":%s,"pipelines":%s,"jobs":%s%s}' "$1" "$2" "$3" "${4:+,$4}" > "$WORK_DIR/scenario.json"
}

# Git fixtures for the tree comparison (the compare API refuses a job token on the target instance,
# so the probe fetches the merge request head with git): SRC has main = A -> B (B has A's tree, an
# empty commit) and other = A -> C (a different tree). A job checkout is a depth-1 clone of the tag
# commit with origin = SRC, so the head A must be fetched by sha, as in CI.
SRC="$WORK_DIR/src"
git init -q "$SRC"
git -C "$SRC" config user.email t@example.local
git -C "$SRC" config user.name t
git -C "$SRC" config uploadpack.allowAnySHA1InWant true
git -C "$SRC" config core.autocrlf false
git -C "$SRC" checkout -q -b main
echo one > "$SRC/x"
git -C "$SRC" add x
git -C "$SRC" commit -q -m A
HEAD_SHA="$(git -C "$SRC" rev-parse HEAD)"
git -C "$SRC" commit -q --allow-empty -m B
TAG_SHA="$(git -C "$SRC" rev-parse HEAD)"
git -C "$SRC" checkout -q -b other "$HEAD_SHA"
echo two > "$SRC/x"
git -C "$SRC" commit -q -am C
DIFF_SHA="$(git -C "$SRC" rev-parse HEAD)"
git clone -q --depth=1 --branch main "file://$SRC" "$WORK_DIR/checkout-eq" 2>/dev/null
git clone -q --depth=1 --branch other "file://$SRC" "$WORK_DIR/checkout-diff" 2>/dev/null
mkdir "$WORK_DIR/not-a-repo"

# Nested objects deliberately carry the same keys as the fields the probe reads (a head_pipeline with
# status failed, a user named like a job): the probe must read only the top-level keys.
MR_OK='[{"id":5,"iid":9,"title":"chore: release v1.2.3","state":"merged","sha":"'"$HEAD_SHA"'","merge_commit_sha":"'"$TAG_SHA"'","author":{"id":1,"name":"java-qodana"},"head_pipeline":{"id":999,"status":"failed","sha":"'"$HEAD_SHA"'"},"source_branch":"chore/release-v1.2.3"}]'
PIPE_OK='[{"id":777,"iid":5,"project_id":3,"status":"success","source":"merge_request_event","ref":"refs/merge-requests/9/head","sha":"'"$HEAD_SHA"'"}]'

# run_probe: runs the probe against the fake; sets PROBE_RC, PROBE_OUT, ENV_FILE content in PROBE_ENV.
run_probe() { # run_probe [VAR=value ...] (overrides)
  rm -f "$WORK_DIR/out.env"
  : > "$WORK_DIR/requests.log"
  PROBE_RC=0
  # The probe runs inside a job checkout: PROBE_CWD picks which fixture checkout (default: tag tree
  # equal to the head's).
  PROBE_OUT="$(cd "${PROBE_CWD:-$WORK_DIR/checkout-eq}" && env -i PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" HOME="$WORK_DIR" \
    CI_JOB_TOKEN=tok-secret CI_PROJECT_ID=3 CI_COMMIT_TAG=v1.2.3 CI_COMMIT_SHA="$TAG_SHA" \
    CI_DEFAULT_BRANCH=master CI_PIPELINE_ID=4242 VERIFIED_TREE_API_URL="http://127.0.0.1:$PORT/api/v4" \
    VERIFIED_TREE_JOBS="java-qodana java-qodana-freeze" "$@" \
    sh "$PROBE" --out "$WORK_DIR/out.env" 2>&1)" || PROBE_RC=$?
  PROBE_ENV="$(cat "$WORK_DIR/out.env" 2>/dev/null || true)"
}
envval() { printf '%s\n' "$PROBE_ENV" | sed -n "s/^$1=//p"; }

GREEN_JOBS="$(jobs_json java-qodana:success java-qodana-freeze:success java-verify:failed)"

# 1. verified: green pipeline, equal tree, named jobs green (VEN-VTP-2, VEN-VTP-4)
set_scenario "$MR_OK" "$PIPE_OK" "$GREEN_JOBS"
run_probe
assert_eq "verified/rc" "$PROBE_RC" "0"
assert_eq "verified/verdict" "$(envval VERIFIED_TREE_VERDICT)" "verified"
assert_eq "verified/evidence" "$(envval VERIFIED_TREE_EVIDENCE_PIPELINE)" "777"
assert_eq "verified/nonce" "$(envval VERIFIED_TREE_NONCE)" "4242"
assert_eq "verified/jobs" "$(envval VERIFIED_TREE_JOBS_VERIFIED)" "java-qodana java-qodana-freeze"
assert_contains "verified/line" "$PROBE_OUT" "verified-tree-probe: verified: tree already verified at pipeline 777"
assert_contains "verified/query" "$(cat "$WORK_DIR/requests.log")" "source_branch=chore/release-v1.2.3&target_branch=master"

# 1b. the tag commit IS the merge request head: trivially equal, git is never consulted (a directory
# that is no repository proves it) (VEN-VTP-2)
PROBE_CWD="$WORK_DIR/not-a-repo" run_probe CI_COMMIT_SHA="$HEAD_SHA"
assert_eq "same-sha/verdict" "$(envval VERIFIED_TREE_VERDICT)" "verified"

# not-verified cases: <name> <expected reason fragment>; all exit 0 (VEN-VTP-3), no nonce and no evidence in the file (VEN-VTP-4)
expect_not_verified() { # expect_not_verified <name> <reason fragment>
  assert_eq "$1/rc" "$PROBE_RC" "0"
  assert_eq "$1/verdict" "$(envval VERIFIED_TREE_VERDICT)" "not-verified"
  assert_eq "$1/nonce" "$(envval VERIFIED_TREE_NONCE)" ""
  assert_eq "$1/jobs" "$(envval VERIFIED_TREE_JOBS_VERIFIED)" ""
  assert_eq "$1/evidence" "$(envval VERIFIED_TREE_EVIDENCE_PIPELINE)" ""
  assert_contains "$1/reason-in-file" "$(envval VERIFIED_TREE_REASON)" "$2"
  assert_contains "$1/reason" "$PROBE_OUT" "verified-tree-probe: not-verified: $2"
  assert_eq "$1/one-line" "$(printf '%s\n' "$PROBE_OUT" | wc -l | tr -d ' ')" "1"
}

# assert_partial <name> <verified list> <text naming the jobs left out> (VEN-VTP-2, VEN-VTP-3, VEN-VTP-4)
assert_partial() {
  assert_eq "$1/rc" "$PROBE_RC" "0"
  assert_eq "$1/verdict" "$(envval VERIFIED_TREE_VERDICT)" "verified"
  assert_eq "$1/jobs" "$(envval VERIFIED_TREE_JOBS_VERIFIED)" "$2"
  assert_contains "$1/line" "$PROBE_OUT" "not succeeded there, run in full: $3"
  assert_eq "$1/one-line" "$(printf '%s\n' "$PROBE_OUT" | wc -l | tr -d ' ')" "1"
}

# 2. pipeline failed
set_scenario "$MR_OK" '[{"id":778,"status":"failed","source":"merge_request_event","ref":"refs/merge-requests/9/head","sha":"'"$HEAD_SHA"'"}]' "$GREEN_JOBS"
run_probe
expect_not_verified "pipeline-failed" "pipeline 778 has status failed, not success"

# 3. tree differs
set_scenario "$MR_OK" "$PIPE_OK" "$GREEN_JOBS"
PROBE_CWD="$WORK_DIR/checkout-diff" run_probe CI_COMMIT_SHA="$DIFF_SHA"
expect_not_verified "tree-differs" "tree differs"
# the head cannot be fetched (an unknown commit, no merge request ref): not verified, never an error
set_scenario "${MR_OK//$HEAD_SHA/9999999999999999999999999999999999999999}" "$PIPE_OK" "$GREEN_JOBS"
run_probe
expect_not_verified "head-unfetchable" "git fetch of the release merge request head"
# no git checkout at all
set_scenario "$MR_OK" "$PIPE_OK" "$GREEN_JOBS"
PROBE_CWD="$WORK_DIR/not-a-repo" run_probe
expect_not_verified "no-checkout" "git fetch of the release merge request head"

# 4. a named job missing / failed / skipped: the others stay verified (VEN-VTP-2, VEN-VTP-4)
set_scenario "$MR_OK" "$PIPE_OK" "$(jobs_json java-qodana:success java-verify:success)"
run_probe
assert_partial "job-missing" java-qodana "java-qodana-freeze (did not run)"
set_scenario "$MR_OK" "$PIPE_OK" "$(jobs_json java-qodana:failed java-qodana-freeze:success)"
run_probe
assert_partial "job-failed" java-qodana-freeze "java-qodana (status failed)"
set_scenario "$MR_OK" "$PIPE_OK" "$(jobs_json java-qodana:skipped java-qodana-freeze:success)"
run_probe
assert_partial "job-skipped" java-qodana-freeze "java-qodana (status skipped)"

# 5. merge request not found
set_scenario '[]' "$PIPE_OK" "$GREEN_JOBS"
run_probe
expect_not_verified "mr-not-found" "no merged merge request from chore/release-v1.2.3 into master"
set_scenario "$MR_OK" '[]' "$GREEN_JOBS"
run_probe
expect_not_verified "no-pipeline" "no merge request pipeline of the release merge request !9 found"

# 5b. the evidence is the release merge request's OWN pipeline: a newer pipeline with the same sha on
# another ref or source (a diff-selected run) is never taken, even when it is green (VEN-VTP-2)
OTHER='{"id":900,"status":"success","source":"merge_request_event","ref":"refs/merge-requests/77/head","sha":"'"$HEAD_SHA"'"},{"id":901,"status":"success","source":"push","ref":"refs/merge-requests/9/head","sha":"'"$HEAD_SHA"'"}'
set_scenario "$MR_OK" "[$OTHER]" "$GREEN_JOBS"
run_probe
expect_not_verified "foreign-pipelines-only" "no merge request pipeline of the release merge request !9 found"
set_scenario "$MR_OK" "[$OTHER,${PIPE_OK#[}" "$GREEN_JOBS"
run_probe
assert_eq "own-pipeline-among-others/evidence" "$(envval VERIFIED_TREE_EVIDENCE_PIPELINE)" "777"
assert_eq "own-pipeline-among-others/verdict" "$(envval VERIFIED_TREE_VERDICT)" "verified"

# 6. API error
set_scenario "$MR_OK" "$PIPE_OK" "$GREEN_JOBS" '"mrStatus":500'
run_probe
expect_not_verified "api-error-mr" "API error: GET /merge_requests returned HTTP 500"
set_scenario "$MR_OK" "$PIPE_OK" "$GREEN_JOBS" '"jobsStatus":403'
run_probe
expect_not_verified "api-error-jobs" "API error: GET /pipelines/777/jobs returned HTTP 403"
set_scenario "$MR_OK" "$PIPE_OK" "$GREEN_JOBS"
run_probe CI_JOB_TOKEN=wrong
expect_not_verified "bad-token" "API error: GET /merge_requests returned HTTP 401"
run_probe VERIFIED_TREE_API_URL=http://127.0.0.1:1/api/v4
expect_not_verified "unreachable" "API error: GET /merge_requests returned HTTP 000"

# 7. inputs the probe cannot decide with are verdicts, never errors (VEN-VTP-3)
run_probe CI_COMMIT_SHA=
expect_not_verified "missing-sha" "required variable CI_COMMIT_SHA is not set"
run_probe CI_COMMIT_TAG=
expect_not_verified "not-a-tag" "not a tag pipeline"

# 8. no secret in the log line or the dotenv
case "$PROBE_OUT$PROBE_ENV" in *tok-secret*) fail "no-token-leak" "the token reached the output" ;; esac

# --- the heavy-job side: skip only on a verified FILE with a matching nonce (VEN-VTP-5, VEN-VTP-8) ----
# The verdict is read from a file only; the job environment may hold anything (VEN-VTP-4/5).
write_verdict() { # write_verdict <file> <verdict> <nonce> <evidence> <jobs>
  {
    printf 'VERIFIED_TREE_VERDICT=%s\n' "$2"
    [ -z "$3" ] || printf 'VERIFIED_TREE_NONCE=%s\n' "$3"
    [ -z "$4" ] || printf 'VERIFIED_TREE_EVIDENCE_PIPELINE=%s\n' "$4"
    [ -z "$5" ] || printf 'VERIFIED_TREE_JOBS_VERIFIED=%s\n' "$5"
  } > "$1"
}
run_skip() { # run_skip <job> <file> [VAR=value ...]
  local job="$1" file="$2"; shift 2
  SKIP_RC=0
  SKIP_OUT="$(env -i PATH="$PATH" CI_PIPELINE_ID=4242 "$@" sh "$SKIP" "$job" "$file" 2>&1)" || SKIP_RC=$?
}
VF="$WORK_DIR/verdict.env"
write_verdict "$VF" verified 4242 777 java-qodana
run_skip java-qodana "$VF"
assert_eq "skip/rc" "$SKIP_RC" "0"
assert_eq "skip/line" "$SKIP_OUT" "tree already verified at pipeline 777 (job java-qodana)"
# a CRLF file (a Windows runner artifact) still parses
printf 'VERIFIED_TREE_VERDICT=verified\r\nVERIFIED_TREE_NONCE=4242\r\nVERIFIED_TREE_EVIDENCE_PIPELINE=777\r\nVERIFIED_TREE_JOBS_VERIFIED=java-qodana\r\n' > "$WORK_DIR/crlf.env"
run_skip java-qodana "$WORK_DIR/crlf.env"
assert_eq "crlf/rc" "$SKIP_RC" "0"
write_verdict "$VF" verified 1 777 java-qodana
run_skip java-qodana "$VF"
assert_eq "wrong-nonce/rc" "$SKIP_RC" "1"
assert_contains "wrong-nonce/msg" "$SKIP_OUT" "runs in full"
write_verdict "$VF" verified "" 777 java-qodana
run_skip java-qodana "$VF"
assert_eq "no-nonce/rc" "$SKIP_RC" "1"
write_verdict "$VF" verified 4242 none java-qodana
run_skip java-qodana "$VF"
assert_eq "non-numeric-evidence/rc" "$SKIP_RC" "1"
write_verdict "$VF" verified 4242 "" java-qodana
run_skip java-qodana "$VF"
assert_eq "no-evidence/rc" "$SKIP_RC" "1"
write_verdict "$VF" not-verified 4242 777 java-qodana
run_skip java-qodana "$VF"
assert_eq "not-verified/rc" "$SKIP_RC" "1"
write_verdict "$VF" verified 4242 777 java-qodana
run_skip java-other "$VF"
assert_eq "unlisted-job/rc" "$SKIP_RC" "1"
assert_contains "unlisted-job/msg" "$SKIP_OUT" "not in the probe's verified list"
run_skip "java" "$VF"
assert_eq "name-prefix/rc" "$SKIP_RC" "1"
run_skip java-qodana "$WORK_DIR/does-not-exist.env"
assert_eq "missing-file/rc" "$SKIP_RC" "1"
assert_contains "missing-file/msg" "$SKIP_OUT" "no verdict file"
SKIP_RC=0; (env -i PATH="$PATH" sh "$SKIP" >/dev/null 2>&1) || SKIP_RC=$?
assert_eq "no-arg/rc" "$SKIP_RC" "2"
# force-full switches turn the skip off, only off
run_skip java-qodana "$VF" FORCE_FULL_TESTS=1
assert_eq "force-full-tests/rc" "$SKIP_RC" "1"
run_skip java-qodana "$VF" VERIFIED_TREE_FORCE_FULL=yes
assert_eq "force-full/rc" "$SKIP_RC" "1"
run_skip java-qodana "$VF" FORCE_FULL_TESTS=0 VERIFIED_TREE_FORCE_FULL=
assert_eq "force-full-zero/rc" "$SKIP_RC" "0"

# THE forged-variable case (the reviewed blocker): the job environment says verified with a matching
# nonce and a listed job - exactly what a project or pipeline variable could do - but the file says
# not-verified, or does not exist: the job runs in full.
FORGED="VERIFIED_TREE_VERDICT=verified VERIFIED_TREE_NONCE=4242 VERIFIED_TREE_EVIDENCE_PIPELINE=777 VERIFIED_TREE_JOBS_VERIFIED=java-qodana"
write_verdict "$VF" not-verified "" "" ""
# shellcheck disable=SC2086
run_skip java-qodana "$VF" $FORGED
assert_eq "forged-env-notverified-file/rc" "$SKIP_RC" "1"
# shellcheck disable=SC2086
run_skip java-qodana "$WORK_DIR/does-not-exist.env" $FORGED
assert_eq "forged-env-missing-file/rc" "$SKIP_RC" "1"

# probe -> skip round trip through the real verdict file; the probe's file is NOT a dotenv report
set_scenario "$MR_OK" "$PIPE_OK" "$GREEN_JOBS"
run_probe
run_skip java-qodana-freeze "$WORK_DIR/out.env"
assert_eq "roundtrip/rc" "$SKIP_RC" "0"
assert_contains "roundtrip/line" "$SKIP_OUT" "tree already verified at pipeline 777 (job java-qodana-freeze)"
run_skip java-qodana "$WORK_DIR/out.env" CI_PIPELINE_ID=9999
assert_eq "roundtrip-other-pipeline/rc" "$SKIP_RC" "1"
# the not-verified probe file carries no nonce, no evidence and no list, only verdict and reason
set_scenario '[]' "$PIPE_OK" "$GREEN_JOBS"
run_probe
assert_eq "nv-file/verdict" "$(envval VERIFIED_TREE_VERDICT)" "not-verified"
assert_eq "nv-file/nonce" "$(envval VERIFIED_TREE_NONCE)" ""
assert_eq "nv-file/evidence" "$(envval VERIFIED_TREE_EVIDENCE_PIPELINE)" ""
assert_eq "nv-file/jobs" "$(envval VERIFIED_TREE_JOBS_VERIFIED)" ""
assert_contains "nv-file/reason" "$(envval VERIFIED_TREE_REASON)" "no merged merge request"
# forged variables on top of that honest not-verified probe file still run the job in full
# shellcheck disable=SC2086
run_skip java-qodana "$WORK_DIR/out.env" $FORGED
assert_eq "forged-env-honest-notverified/rc" "$SKIP_RC" "1"

# --- the release merge request case (Task #1074): the newest PUSH pipeline of the branch for exactly
# $CI_COMMIT_SHA, green with the named jobs green (VEN-VTP-6, VEN-VTP-2, VEN-VTP-3, VEN-VTP-4, VEN-VTP-7) ---
MR_BRANCH="chore/release-v1.2.3"
PUSH_OK='{"id":810,"status":"success","source":"push","ref":"'"$MR_BRANCH"'","sha":"'"$HEAD_SHA"'"}'
run_mr_probe() { # run_mr_probe [VAR=value ...] - a merge_request_event pipeline of the release branch at HEAD_SHA
  run_probe CI_COMMIT_TAG= CI_PIPELINE_SOURCE=merge_request_event CI_MERGE_REQUEST_SOURCE_BRANCH_NAME="$MR_BRANCH" CI_COMMIT_SHA="$HEAD_SHA" "$@"
}
set_scenario '[]' "[$PUSH_OK]" "$GREEN_JOBS"
run_mr_probe
assert_eq "mr-verified/rc" "$PROBE_RC" "0"
assert_eq "mr-verified/verdict" "$(envval VERIFIED_TREE_VERDICT)" "verified"
assert_eq "mr-verified/evidence" "$(envval VERIFIED_TREE_EVIDENCE_PIPELINE)" "810"
assert_eq "mr-verified/nonce" "$(envval VERIFIED_TREE_NONCE)" "4242"
assert_eq "mr-verified/jobs" "$(envval VERIFIED_TREE_JOBS_VERIFIED)" "java-qodana java-qodana-freeze"
assert_contains "mr-verified/line" "$PROBE_OUT" "verified-tree-probe: verified: tree already verified at pipeline 810"
assert_contains "mr-verified/query" "$(cat "$WORK_DIR/requests.log")" "/pipelines?sha=$HEAD_SHA&ref=$MR_BRANCH"
# no checkout is consulted (the commit is the same by construction): a directory that is no repository
PROBE_CWD="$WORK_DIR/not-a-repo" run_mr_probe
assert_eq "mr-verified-no-checkout/verdict" "$(envval VERIFIED_TREE_VERDICT)" "verified"
# the newest matching push pipeline wins; a merge request pipeline, another ref and another sha are never taken
NOISE='{"id":950,"status":"success","source":"merge_request_event","ref":"refs/merge-requests/9/head","sha":"'"$HEAD_SHA"'"},{"id":951,"status":"success","source":"push","ref":"chore/release-v9.9.9","sha":"'"$HEAD_SHA"'"},{"id":952,"status":"success","source":"push","ref":"'"$MR_BRANCH"'","sha":"'"$TAG_SHA"'"}'
set_scenario '[]' "[$NOISE,$PUSH_OK,{\"id\":805,\"status\":\"failed\",\"source\":\"push\",\"ref\":\"$MR_BRANCH\",\"sha\":\"$HEAD_SHA\"}]" "$GREEN_JOBS"
run_mr_probe
assert_eq "mr-newest-push/evidence" "$(envval VERIFIED_TREE_EVIDENCE_PIPELINE)" "810"
# the server's row order never decides which pipeline is the newest: an older green and a newer failed
# push pipeline of the same sha is not verified in ascending, descending and mixed order (the newest
# is the highest id, chosen client-side)
OLD_GREEN='{"id":820,"status":"success","source":"push","ref":"'"$MR_BRANCH"'","sha":"'"$HEAD_SHA"'"}'
NEW_FAILED='{"id":830,"status":"failed","source":"push","ref":"'"$MR_BRANCH"'","sha":"'"$HEAD_SHA"'"}'
for order in "$OLD_GREEN,$NEW_FAILED" "$NEW_FAILED,$OLD_GREEN"; do
  set_scenario '[]' "[$order]" "$GREEN_JOBS"
  run_mr_probe
  expect_not_verified "mr-order-independent-failed-${order%%,*}" "pipeline 830 has status failed, not success"
done
# and the mirror: an older failed and a newer green one is verified, in either order
OLD_FAILED='{"id":821,"status":"failed","source":"push","ref":"'"$MR_BRANCH"'","sha":"'"$HEAD_SHA"'"}'
NEW_GREEN='{"id":831,"status":"success","source":"push","ref":"'"$MR_BRANCH"'","sha":"'"$HEAD_SHA"'"}'
for order in "$OLD_FAILED,$NEW_GREEN" "$NEW_GREEN,$OLD_FAILED"; do
  set_scenario '[]' "[$order]" "$GREEN_JOBS"
  run_mr_probe
  assert_eq "mr-order-independent-green/evidence" "$(envval VERIFIED_TREE_EVIDENCE_PIPELINE)" "831"
done
# the tag case alike: the release merge request's own pipelines, an older green and a newer failed one
T_OLD='{"id":840,"status":"success","source":"merge_request_event","ref":"refs/merge-requests/9/head","sha":"'"$HEAD_SHA"'"}'
T_NEW='{"id":850,"status":"failed","source":"merge_request_event","ref":"refs/merge-requests/9/head","sha":"'"$HEAD_SHA"'"}'
for order in "$T_OLD,$T_NEW" "$T_NEW,$T_OLD"; do
  set_scenario "$MR_OK" "[$order]" "$GREEN_JOBS"
  run_probe
  expect_not_verified "tag-order-independent-${order%%,*}" "pipeline 850 has status failed, not success"
done
# ids across a digit boundary (999 vs 1000): "newest" is the highest NUMERIC id; a lexical compare would
# pick 999 and let an older pipeline decide. Both server orders, the release merge request case ...
row() { # row <id> <status> <source> <ref>
  printf '{"id":%s,"status":"%s","source":"%s","ref":"%s","sha":"%s"}' "$1" "$2" "$3" "$4" "$HEAD_SHA"
}
for order in "$(row 999 success push "$MR_BRANCH"),$(row 1000 failed push "$MR_BRANCH")" "$(row 1000 failed push "$MR_BRANCH"),$(row 999 success push "$MR_BRANCH")"; do
  set_scenario '[]' "[$order]" "$GREEN_JOBS"
  run_mr_probe
  expect_not_verified "mr-digit-boundary-failed-${order:0:12}" "pipeline 1000 has status failed, not success"
done
for order in "$(row 999 failed push "$MR_BRANCH"),$(row 1000 success push "$MR_BRANCH")" "$(row 1000 success push "$MR_BRANCH"),$(row 999 failed push "$MR_BRANCH")"; do
  set_scenario '[]' "[$order]" "$GREEN_JOBS"
  run_mr_probe
  assert_eq "mr-digit-boundary-green/evidence-${order:0:12}" "$(envval VERIFIED_TREE_EVIDENCE_PIPELINE)" "1000"
done
# ... and the tag case
for order in "$(row 999 success merge_request_event refs/merge-requests/9/head),$(row 1000 failed merge_request_event refs/merge-requests/9/head)" "$(row 1000 failed merge_request_event refs/merge-requests/9/head),$(row 999 success merge_request_event refs/merge-requests/9/head)"; do
  set_scenario "$MR_OK" "[$order]" "$GREEN_JOBS"
  run_probe
  expect_not_verified "tag-digit-boundary-failed-${order:0:12}" "pipeline 1000 has status failed, not success"
done
for order in "$(row 999 failed merge_request_event refs/merge-requests/9/head),$(row 1000 success merge_request_event refs/merge-requests/9/head)" "$(row 1000 success merge_request_event refs/merge-requests/9/head),$(row 999 failed merge_request_event refs/merge-requests/9/head)"; do
  set_scenario "$MR_OK" "[$order]" "$GREEN_JOBS"
  run_probe
  assert_eq "tag-digit-boundary-green/evidence-${order:0:12}" "$(envval VERIFIED_TREE_EVIDENCE_PIPELINE)" "1000"
done
# not verified, with the reason, never an error
set_scenario '[]' "[$NOISE]" "$GREEN_JOBS"
run_mr_probe
expect_not_verified "mr-no-push-pipeline" "no push pipeline of $MR_BRANCH found for commit $HEAD_SHA"
set_scenario '[]' '[]' "$GREEN_JOBS"
run_mr_probe
expect_not_verified "mr-no-pipelines-at-all" "no push pipeline of $MR_BRANCH found for commit $HEAD_SHA"
# a push pipeline of ANOTHER commit only (a push after the merge request opened leaves none for this sha)
set_scenario '[]' '[{"id":811,"status":"success","source":"push","ref":"'"$MR_BRANCH"'","sha":"'"$TAG_SHA"'"}]' "$GREEN_JOBS"
run_mr_probe
expect_not_verified "mr-other-sha" "no push pipeline of $MR_BRANCH found for commit $HEAD_SHA"
for st in running pending failed canceled; do
  set_scenario '[]' '[{"id":812,"status":"'"$st"'","source":"push","ref":"'"$MR_BRANCH"'","sha":"'"$HEAD_SHA"'"}]' "$GREEN_JOBS"
  run_mr_probe
  expect_not_verified "mr-push-$st" "pipeline 812 has status $st, not success"
done
set_scenario '[]' "[$PUSH_OK]" "$(jobs_json java-qodana:success java-verify:success)"
run_mr_probe
assert_partial "mr-job-missing" java-qodana "java-qodana-freeze (did not run)"
set_scenario '[]' "[$PUSH_OK]" "$(jobs_json java-qodana:failed java-qodana-freeze:success)"
run_mr_probe
assert_partial "mr-job-failed" java-qodana-freeze "java-qodana (status failed)"
set_scenario '[]' "[$PUSH_OK]" "$GREEN_JOBS" '"pipelinesStatus":500'
run_mr_probe
expect_not_verified "mr-api-error" "API error: GET /pipelines returned HTTP 500"
# a task-branch merge request pipeline, a lookalike branch, a push pipeline: no lookup at all
set_scenario '[]' "[$PUSH_OK]" "$GREEN_JOBS"
run_mr_probe CI_MERGE_REQUEST_SOURCE_BRANCH_NAME=task/1074-release-mr-at-cut
expect_not_verified "mr-task-branch" "not a tag pipeline or a release merge request pipeline"
[ ! -s "$WORK_DIR/requests.log" ] || fail "mr-task-branch/no-api-call" "a task-branch merge request pipeline queried the API"
run_mr_probe CI_MERGE_REQUEST_SOURCE_BRANCH_NAME=chore/release-v1.2.3-fix
expect_not_verified "mr-lookalike-branch" "not a tag pipeline or a release merge request pipeline"
run_mr_probe CI_PIPELINE_SOURCE=push
expect_not_verified "release-branch-push" "not a tag pipeline or a release merge request pipeline"
run_mr_probe CI_MERGE_REQUEST_SOURCE_BRANCH_NAME=
expect_not_verified "mr-no-branch" "not a tag pipeline or a release merge request pipeline"
# the verdict file feeds the skip wrapper like the tag case (nonce = this pipeline)
set_scenario '[]' "[$PUSH_OK]" "$GREEN_JOBS"
run_mr_probe
run_skip java-qodana "$WORK_DIR/out.env"
assert_eq "mr-roundtrip/rc" "$SKIP_RC" "0"
assert_contains "mr-roundtrip/line" "$SKIP_OUT" "tree already verified at pipeline 810 (job java-qodana)"

# --- the shipped default list, each job judged on its own (VEN-VTP-9, VEN-VTP-2), on the tag and the release
# merge request case: the job left out runs in full, the listed one skips
DEFAULT_JOBS="$(sed -n 's/^    VERIFIED_TREE_JOBS: "\(.*\)"$/\1/p' "$REPO_ROOT/stack/java/ci/verified-tree-probe.yml")"
assert_eq "default-list" "$DEFAULT_JOBS" "java-qodana java-verify"
skip_rc() { run_skip "$1" "$WORK_DIR/out.env"; printf '%s' "$SKIP_RC"; }
for kind in tag mr; do
  if [ "$kind" = tag ]; then pipes="$PIPE_OK"; mr="$MR_OK"; probe=run_probe; else pipes="[$PUSH_OK]"; mr='[]'; probe=run_mr_probe; fi
  set_scenario "$mr" "$pipes" "$(jobs_json java-qodana:success java-verify:success)"
  "$probe" VERIFIED_TREE_JOBS="$DEFAULT_JOBS"
  assert_eq "default-$kind-all/jobs" "$(envval VERIFIED_TREE_JOBS_VERIFIED)" "java-qodana java-verify"
  assert_eq "default-$kind-all/skips" "$(skip_rc java-qodana) $(skip_rc java-verify)" "0 0"
  case "$PROBE_OUT" in *"run in full"*) fail "default-$kind-all/line" "a job is named as run in full: $PROBE_OUT" ;; esac
  for state in missing skipped failed; do
    for left in java-qodana java-verify; do
      if [ "$left" = java-qodana ]; then kept=java-verify; else kept=java-qodana; fi
      if [ "$state" = missing ]; then
        jobs="$(jobs_json "$kept:success")"; why="$left (did not run)"
      else
        jobs="$(jobs_json "$kept:success" "$left:$state")"; why="$left (status $state)"
      fi
      set_scenario "$mr" "$pipes" "$jobs"
      "$probe" VERIFIED_TREE_JOBS="$DEFAULT_JOBS"
      assert_partial "default-$kind-$left-$state" "$kept" "$why"
      assert_eq "default-$kind-$left-$state/skips" "$(skip_rc "$kept") $(skip_rc "$left")" "0 1"
    done
  done
  set_scenario "$mr" "$pipes" "$(jobs_json java-qodana:failed)"
  "$probe" VERIFIED_TREE_JOBS="$DEFAULT_JOBS"
  assert_eq "default-$kind-none/verdict" "$(envval VERIFIED_TREE_VERDICT)" "not-verified"
  assert_eq "default-$kind-none/jobs" "$(envval VERIFIED_TREE_JOBS_VERIFIED)" ""
  assert_contains "default-$kind-none/reason" "$(envval VERIFIED_TREE_REASON)" "no declared job succeeded in pipeline"
  assert_contains "default-$kind-none/named" "$(envval VERIFIED_TREE_REASON)" "java-qodana (status failed), java-verify (did not run)"
done

# --- the group runner's verified-tree skip (this repository's own tag wiring) ---------------------
RUNNER="$REPO_ROOT/scripts/ci-run-test-group.sh"
printf '#!/bin/sh\necho ran > "%s/ran-marker"\n' "$WORK_DIR" > "$WORK_DIR/dummy.test.sh"
printf 'sh %s\n' "$WORK_DIR/dummy.test.sh" > "$WORK_DIR/group.list"
run_group() { # run_group <verdict-file> [VAR=value ...]
  local vf="$1"; shift
  rm -f "$WORK_DIR/ran-marker"
  rm -rf "$WORK_DIR/markers"
  GROUP_RC=0
  GROUP_OUT="$(cd "$REPO_ROOT" && env -i PATH="$PATH" TMPDIR="${TMPDIR:-/tmp}" TEST_GROUP_MARKERS_DIR="$WORK_DIR/markers" \
    TEST_GROUP_JUNIT="$WORK_DIR/junit.xml" TEST_SELECTION_FILE="$WORK_DIR/none.txt" \
    TEST_GROUP_VERIFIED_TREE_FILE="$vf" CI_PIPELINE_ID=4242 "$@" \
    bash "$RUNNER" tests-core "$WORK_DIR/group.list" 2>&1)" || GROUP_RC=$?
}
write_verdict "$VF" verified 4242 777 "tests-core tests-alpine"
run_group "$VF"
assert_eq "group-skip/rc" "$GROUP_RC" "0"
assert_contains "group-skip/line" "$GROUP_OUT" "tree already verified at pipeline 777 (job tests-core)"
[ ! -f "$WORK_DIR/ran-marker" ] || fail "group-skip/not-run" "the test ran despite a verified tree"
[ -f "$WORK_DIR/markers/dummy.test.sh.skipped" ] || fail "group-skip/marker" "no .skipped marker written"
write_verdict "$VF" verified 1 777 "tests-core"
run_group "$VF"
assert_eq "group-wrong-nonce/rc" "$GROUP_RC" "0"
[ -f "$WORK_DIR/ran-marker" ] || fail "group-wrong-nonce/ran" "the test did not run despite a wrong nonce"
run_group "$WORK_DIR/does-not-exist.env"
[ -f "$WORK_DIR/ran-marker" ] || fail "group-no-verdict/ran" "the test did not run without a verdict file"
# a force-full switch disables the skip (FORCE_FULL_TESTS, and the consumer-side switch)
write_verdict "$VF" verified 4242 777 "tests-core"
run_group "$VF" FORCE_FULL_TESTS=1
[ -f "$WORK_DIR/ran-marker" ] || fail "group-force-full/ran" "FORCE_FULL_TESTS=1 did not disable the skip"
run_group "$VF" VERIFIED_TREE_FORCE_FULL=1
[ -f "$WORK_DIR/ran-marker" ] || fail "group-force-full-2/ran" "VERIFIED_TREE_FORCE_FULL=1 did not disable the skip"
# forged variables with a not-verified file: the group runs in full
write_verdict "$VF" not-verified "" "" ""
# shellcheck disable=SC2086
run_group "$VF" $FORGED
[ -f "$WORK_DIR/ran-marker" ] || fail "group-forged-env/ran" "forged variables skipped a group despite a not-verified file"

# --- the CI wiring (static) -----------------------------------------------------------------------
FRAG="$REPO_ROOT/stack/java/ci/verified-tree-probe.yml"
QOD="$REPO_ROOT/stack/java/ci/qodana.yml"
frag_rules="$(sed -n '/^java-verified-tree-probe:/,$p' "$FRAG")"
# VEN-VTP-1 / VEN-VTP-6: one probe job, the tag rule only
assert_eq "frag/one-job" "$(grep -c '^java-verified-tree-probe:' "$FRAG")" "1"
EXCLUDE_IF="    - if: '\$CI_PIPELINE_SOURCE == \"api\" && \$ONDEMAND_JOB'"
# The rules of the probe job: the exclusion rule of the on-demand API pipeline first (UI-WEB-142), exactly, then exactly two: the tag rule and the release merge request rule
assert_eq "frag/exclusion-first" "$(printf '%s\n' "$frag_rules" | grep '^    - if:' | sed -n 1p)" "$EXCLUDE_IF"
assert_eq "frag/one-rule" "$(printf '%s\n' "$frag_rules" | grep -c '^    - if:')" "3"
assert_contains "frag/tag-rule" "$frag_rules" '$CI_COMMIT_TAG =~ /^v[0-9]+\.[0-9]+\.[0-9]+$/'
# the merge request rule names the release branch pattern, so a task-branch merge request never gets the job
assert_contains "frag/mr-rule" "$frag_rules" '$CI_PIPELINE_SOURCE == "merge_request_event" && $CI_MERGE_REQUEST_SOURCE_BRANCH_NAME =~ /^chore\/release-v[0-9]+\.[0-9]+\.[0-9]+$/'
case "$frag_rules" in *CI_COMMIT_BRANCH*|*'!~'*) fail "frag/no-branch-rule" "the probe has a branch-push rule or a negated rule" ;; esac
assert_contains "frag/never-fails" "$frag_rules" "allow_failure: true"
# the verdict is a plain file artifact, never a dotenv report
assert_contains "frag/file-artifact" "$frag_rules" "- verified-tree.env"
case "$frag_rules" in *dotenv*) fail "frag/no-dotenv" "the probe publishes a dotenv report" ;; esac
# VEN-VTP-7 / VEN-VTP-6: java-qodana takes the skip rule as its first script line and gains NO needs:
# or dependencies: (ordering and artifacts on every other pipeline stay as they were)
qod_job="$(sed -n '/^java-qodana:/,$p' "$QOD")"
assert_contains "qodana/skip" "$qod_job" 'if sh .claude/tooling/verified-tree-skip.sh "$CI_JOB_NAME"; then exit 0; fi'
first_script="$(printf '%s\n' "$qod_job" | sed -n '/^  script:/,/^    - |/p' | grep -c 'verified-tree-skip.sh')"
assert_eq "qodana/skip-first" "$first_script" "1"
assert_eq "qodana/no-needs" "$(printf '%s\n' "$qod_job" | grep -c '^  needs:')" "0"
assert_eq "qodana/no-dependencies" "$(printf '%s\n' "$qod_job" | grep -c '^  dependencies:')" "0"
# this repository's own test-group jobs gain no needs: either
# The one exception is ordering after an image build, in two shapes and no other. (1) This repository's own `.pre`
# jobs that run on a built image (the probe on agent-core-own-curl, test-selection on agent-core-ci) name that image's
# build job `build-image-*` with `optional: true` (a pipeline that changes no Dockerfile has no build job). (2) The jobs
# of the managed block on the base image carry the inline `needs: [<name>-image-build]`, non-optional by
# design, on the build job the block itself generates. Every needs: is one of the two; no test-group job has one.
own_needs="$(grep -c '^  needs:$' "$REPO_ROOT/.gitlab-ci.yml")"
managed_needs="$(grep -c '^  needs: \[[a-z-]*-image-build\]$' "$REPO_ROOT/.gitlab-ci.yml")"
assert_eq "ci/no-needs" "$(grep -c '^  needs:' "$REPO_ROOT/.gitlab-ci.yml")" "$(( $(grep -c '^    - job: build-image-[a-z-]*$' "$REPO_ROOT/.gitlab-ci.yml") + managed_needs ))"
assert_eq "ci/needs-only-optional-build" "$(grep -A2 '^  needs:$' "$REPO_ROOT/.gitlab-ci.yml" | grep -c '^      optional: true$')" "$own_needs"
assert_eq "ci/test-groups-no-needs" "$(sed -n '/^tests-[a-z-]*:/,/^[a-z]/p' "$REPO_ROOT/.gitlab-ci.yml" | grep -c '^  needs:')" "0"
# the probe's default list names java-qodana and java-verify (VEN-VTP-9; VEN-VTP-8: only named jobs are ever skipped)
assert_contains "frag/list" "$(cat "$FRAG")" 'VERIFIED_TREE_JOBS: "java-qodana java-verify"'
# VEN-VTP-9: java-verify takes the skip rule as its first script line and gains no needs:; the layers
# check job that shares its hook has no skip rule
ver_job="$(sed -n '/^java-verify:/,$p' "$REPO_ROOT/stack/java/ci/java-verify.yml")"
assert_eq "verify/skip-first" "$(printf '%s\n' "$ver_job" | sed -n '/^  script:/{n;p;}')" '    - if sh .claude/tooling/verified-tree-skip.sh "$CI_JOB_NAME"; then exit 0; fi'
assert_eq "verify/no-needs" "$(printf '%s\n' "$ver_job" | grep -c '^  needs:\|^  dependencies:')" "0"
assert_eq "layers-check/no-skip" "$(grep -c 'verified-tree' "$REPO_ROOT/stack/java/ci/agent-layers-sync.yml" || true)" "0"
# the three qodana rules cases are unchanged (VEN-VTP-6/7): branch push, release MR, tag
assert_eq "qodana/exclusion-first" "$(printf '%s\n' "$qod_job" | sed -n '/^  rules:/,/^  environment:/p' | grep "^    - if:" | sed -n 1p)" "$EXCLUDE_IF"
assert_eq "qodana/rules" "$(printf '%s\n' "$qod_job" | sed -n '/^  rules:/,/^  environment:/p' | grep -c "^    - if:")" "4"

if [ "$FAIL_COUNT" -ne 0 ]; then
  echo "verified-tree-probe.test.sh: $FAIL_COUNT failure(s)$FAILURES" >&2
  exit 1
fi
echo "OK: verified-tree-probe.test.sh - probe verdict file (verified, not-verified reasons, own-MR pipeline), skip wrapper (file only, forged variables, nonce, evidence, list, force-full), group runner skip, CI wiring"
