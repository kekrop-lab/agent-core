#!/bin/sh
# VENDORED from agent-core@v2.67.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# pipeline-wait — blocks until ONE pipeline reaches a terminal state, then
# exits. Its EXIT is meant to be the wake-up event an orchestrated run
# otherwise lacks between "merged the branch" and "the pipeline went green":
# `pipeline_get` (the MCP tool) answers instantly from whatever state the
# pipeline is in right now, so polling it inside a turn never actually
# waits for anything — it only spends round trips. Launching this script as
# a background process and waiting for ITS exit gives a live agent a real
# wake-up source instead of handing the turn back to a human to watch a
# clock (the incident that motivated this script: the Architect reached a
# CI wait with nothing to wake it, and stalled the run for the pipeline's
# own duration until a human spoke next).
#
# What it does NOT do: it never merges anything, never mutates the
# tracker, and never retries a pipeline. It waits and reports — those other
# actions stay MCP-tool calls with their own gates (mr_merge,
# pipeline_retry, ...).
#
# Usage:
#   sh tooling/pipeline-wait.sh --host <base-url> --project <full-path-or-id> \
#       (--pipeline-id <id> | --mr-iid <iid>) \
#       [--timeout <seconds>] [--poll-interval <seconds>]
#
# Arguments:
#   --host          required. Base GitLab URL, no trailing /api (e.g.
#                   http://localhost:8929).
#   --project       required. Full path (e.g. group/subgroup/project) or
#                   numeric id — same convention as this directory's other
#                   scripts (merge-gate-legs.sh, milestone-reconcile.sh).
#   --pipeline-id   the pipeline to wait on, by numeric id. Mutually
#                   exclusive with --mr-iid; exactly one of the two is
#                   required.
#   --mr-iid        resolve the pipeline to wait on as that MR's OWN head
#                   pipeline (GET .../merge_requests/:iid, its
#                   "head_pipeline" field) — read ONCE, at start, never
#                   re-resolved mid-wait even if the MR's head pipeline
#                   later changes out from under it. Refuses if the MR
#                   carries no head pipeline at all.
#   --timeout       optional, default 900 (15 minutes). Total seconds this
#                   script may block, the MR read included, before giving up and exiting with the
#                   timeout code below — a waiter that can hang forever
#                   replaces one stall with a worse one. Overridable per
#                   call for a pipeline known to run long.
#   --poll-interval optional, default 20 (seconds). How often the pipeline
#                   is re-read while it stays non-terminal — deliberately
#                   not sub-second: hammering the host gains nothing (a
#                   pipeline run is measured in tens of seconds to minutes,
#                   never less), and this value is the one a caller on a
#                   slower or faster instance should actually tune.
#
#   GITLAB_TOKEN — a PAT with at least read/`api` scope on the target
#   project. Keeps top priority: when a caller already exports it, that
#   value is always used and the fallback below is never entered. When it
#   is UNSET — the local slash-command path — this script resolves a PAT
#   file itself, the SAME fallback tooling/merge-gate-legs.sh and
#   tooling/milestone-reconcile.sh already use, and in the SAME order —
#   deliberately NOT widened to try a different role's PAT first (a prior
#   attempt to widen this exact resolution order was tried and reverted as
#   a defect; this script is the Architect's own tool, the same as its two
#   siblings just named, so it resolves architect.pat, never coder.pat):
#   <main-worktree-root>/.claude/secrets/gitlab/architect.pat, falling back
#   to agent.pat, with the main-worktree root found via `git rev-parse
#   --path-format=absolute --git-common-dir` so a role dispatched into a
#   linked worktree needs no PAT file copied into it either
#   (field-notes.md §7). The fallback additionally fires ONLY when --host
#   names the exact same GitLab instance as this checkout's own `origin`
#   remote (scheme+host[:port]) — a PAT belongs to one instance, and
#   reading one off disk to send at an arbitrary --host argument would leak
#   it to a host it was never scoped for. Still fails fast with a clear
#   message when neither an env var nor a same-host PAT file yields a
#   token. Never pass it on the command line; export it, or inline it in
#   front of the call. Sent as an HTTP header via a curl -K config read
#   from stdin, never as a curl argument — argv is world-readable on the
#   host (field-notes.md §7 — same mechanic as every other script in this
#   directory).
#
# Read-only. Makes GET requests only.
#
# Temporary failures (a curl transport error, HTTP 429 or 5xx) on the MR or
# pipeline read are retried every --poll-interval: before the first good read
# for 120 s of failures (a wrong --host must not cost the whole --timeout),
# afterwards until --timeout. One request gets at most 30 s, never more than is
# left; so that the last poll before a deadline stays usable it gets at least
# 5 s (1 s while failing). One stderr line at the first failure of a series, one
# at the recovery. Any other unexpected status ends the script at once.
#
# WAITING ON AN MR YOU INTEND TO MERGE? USE mr_merge, NOT THIS SCRIPT
# (agent-core Task #638, child of Issue #636). `mr_merge` already waits on
# its own pipeline-status and declared-barrier-jobs legs internally, on a
# repeat-call loop that correctly handles a pipeline resting in "manual"
# (this project's own merge-barrier convention parks every task-MR pipeline
# there) — this script has no such barrier awareness and, before this Task,
# polled a "manual"/"blocked" pipeline until --timeout with no way to tell
# the caller anything more useful than "still not known". Reach for this
# script only when the wait itself is the point, never as a step toward a
# merge: a release/tag pipeline watched for findings, someone else's
# pipeline, CI on a branch nobody is about to merge.
#
# Kept byte-for-byte in sync with
# tooling/mcp-gitlab/tools/lib/pipeline-poll.cjs's own marker line below
# (this script cannot `require()` that file, so it keeps its own copy of the
# same lists) — mechanically cross-checked by tests/pipeline-wait.test.sh's
# own "status-groups-match-cjs" case, never merely asserted to match by
# comment alone:
# STATUS-GROUPS: success=success failed=failed,canceled,skipped awaiting-action=manual,blocked delayed=scheduled,waiting_for_resource
#
# Exit code carries the outcome, and only the outcome — a caller that only
# sees the exit code must be able to act correctly on it:
#   0 - the pipeline reached the terminal status "success".
#   1 - the pipeline reached a terminal status that is NOT "success"
#       (failed, canceled, or skipped).
#   2 - --timeout elapsed before the pipeline reached any terminal status
#       at all (a DISTINCT code from 1: "still not known" is a different
#       fact than "known and bad"). The final message names whether the
#       pipeline was "delayed" (scheduled/waiting_for_resource) or plain
#       "running" at the last read.
#   3 - a usage error (bad or missing arguments) — nothing was ever
#       queried.
#   4 - a transport/API error (credential missing, MR carries no head
#       pipeline, an unexpected HTTP status, temporary failures that outlasted
#       the limits above, ...) — the outcome itself could not be determined at
#       all. curl's own exit code is never the exit code of this script.
#   5 - the pipeline is resting in "manual" or "blocked" (agent-core Task
#       #638) — TERMINAL for waiting purposes, a DISTINCT code from every
#       other one above: the pipeline has finished everything it will ever
#       do on its own and is parked awaiting a deliberate act (playing a
#       manual job, unblocking it). This is NEVER "still running" (exit 2)
#       and NEVER a failure (exit 1) — it is its own, third kind of answer.
#       The final message names the job(s) actually waiting on a deliberate
#       act, best-effort: a job list that could not be read/parsed still
#       exits 5, just without names (see extract_waiting_job_names below).
# One meaningful line is printed at exit either way, naming the pipeline,
# its terminal status (or "TIMEOUT"/"AWAITING-ACTION"/the error) and the
# elapsed time — the caller reads a notification, not a log.
#
# Classified agent-facing, Task #497 — launched as a background process by
# the Architect (or a dispatched role acting on its behalf) between a merge
# and the head pipeline it started; architect.pat/agent.pat local
# slash-command resolution above; not wired into any CI job.
# ---------------------------------------------------------------------------
set -eu

HOST=""
PROJECT=""
PIPELINE_ID=""
MR_IID=""
TIMEOUT=900
POLL_INTERVAL=20

usage() {
  sed -n '/^# Usage:/,/^# Read-only\. Makes GET/p' "$0" | sed '$d' | sed 's/^# \{0,1\}//'
  exit 3
}

while [ $# -gt 0 ]; do
  case "$1" in
    --host) HOST="$2"; shift 2 ;;
    --project) PROJECT="$2"; shift 2 ;;
    --pipeline-id) PIPELINE_ID="$2"; shift 2 ;;
    --mr-iid) MR_IID="$2"; shift 2 ;;
    --timeout) TIMEOUT="$2"; shift 2 ;;
    --poll-interval) POLL_INTERVAL="$2"; shift 2 ;;
    -h|--help) usage ;;
    *) echo "ERROR: unrecognized argument '$1'" >&2; usage ;;
  esac
done

if [ -z "$HOST" ] || [ -z "$PROJECT" ]; then
  echo "ERROR: --host and --project are both required" >&2
  usage
fi

if [ -n "$PIPELINE_ID" ] && [ -n "$MR_IID" ]; then
  echo "ERROR: --pipeline-id and --mr-iid are mutually exclusive - pass exactly one" >&2
  usage
fi
if [ -z "$PIPELINE_ID" ] && [ -z "$MR_IID" ]; then
  echo "ERROR: exactly one of --pipeline-id or --mr-iid is required" >&2
  usage
fi

# Each numeric argument is validated as "digits only, then >0" rather than
# handed straight to a numeric `-gt` test: an unquoted non-numeric value
# (e.g. a typo) would otherwise fail `[ ... -gt ... ]` with a bare shell
# syntax error instead of this script's own named ERROR message.
if [ -n "$PIPELINE_ID" ]; then
  case "$PIPELINE_ID" in
    *[!0-9]*) echo "ERROR: --pipeline-id must be a positive integer, got '$PIPELINE_ID'" >&2; usage ;;
  esac
  [ "$PIPELINE_ID" -gt 0 ] || { echo "ERROR: --pipeline-id must be a positive integer, got '$PIPELINE_ID'" >&2; usage; }
fi
if [ -n "$MR_IID" ]; then
  case "$MR_IID" in
    *[!0-9]*) echo "ERROR: --mr-iid must be a positive integer, got '$MR_IID'" >&2; usage ;;
  esac
  [ "$MR_IID" -gt 0 ] || { echo "ERROR: --mr-iid must be a positive integer, got '$MR_IID'" >&2; usage; }
fi
case "$TIMEOUT" in
  *[!0-9]*|'') echo "ERROR: --timeout must be a positive integer (seconds), got '$TIMEOUT'" >&2; usage ;;
esac
case "$POLL_INTERVAL" in
  *[!0-9]*|'') echo "ERROR: --poll-interval must be a positive integer (seconds), got '$POLL_INTERVAL'" >&2; usage ;;
esac
# Leading zeros are dropped: $(( )) reads "09" as broken octal, "0100" as 64.
while [ "${TIMEOUT#0}" != "$TIMEOUT" ]; do TIMEOUT="${TIMEOUT#0}"; done
while [ "${POLL_INTERVAL#0}" != "$POLL_INTERVAL" ]; do POLL_INTERVAL="${POLL_INTERVAL#0}"; done
TIMEOUT="${TIMEOUT:-0}"
POLL_INTERVAL="${POLL_INTERVAL:-0}"
if [ "$TIMEOUT" -le 0 ] || [ "$POLL_INTERVAL" -le 0 ]; then
  echo "ERROR: --timeout and --poll-interval must both be greater than zero" >&2
  usage
fi

if [ -z "${GITLAB_TOKEN:-}" ]; then
  # No env var - the local slash-command path. Resolve a PAT file ourselves,
  # the same fallback and same same-host gate tooling/merge-gate-legs.sh
  # already uses (see this file's own header, "GITLAB_TOKEN"): a PAT
  # belongs to exactly one GitLab instance, so reading one off disk and
  # sending it to an arbitrary --host argument would leak a
  # this-instance-only credential to a host it was never scoped for.
  host_of() {
    case "$1" in
      http://*|https://*) : ;;
      *) return 1 ;;
    esac
    _ho_scheme="${1%%://*}"
    _ho_rest="${1#*://}"
    case "$_ho_rest" in
      */*) _ho_authority="${_ho_rest%%/*}" ;;
      *) _ho_authority="$_ho_rest" ;;
    esac
    _ho_authority="${_ho_authority#*@}"
    printf '%s://%s' "$_ho_scheme" "$_ho_authority"
  }

  GIT_COMMON_DIR="$(git rev-parse --path-format=absolute --git-common-dir 2>/dev/null || true)"
  if [ -n "$GIT_COMMON_DIR" ]; then
    ORIGIN_URL="$(git remote get-url origin 2>/dev/null || true)"
    TARGET_HOST_ID="$(host_of "$HOST" 2>/dev/null || true)"
    ORIGIN_HOST_ID="$(host_of "$ORIGIN_URL" 2>/dev/null || true)"
    if [ -n "$ORIGIN_HOST_ID" ] && [ -n "$TARGET_HOST_ID" ] && [ "$ORIGIN_HOST_ID" = "$TARGET_HOST_ID" ]; then
      SECRETS_DIR="$(dirname "$GIT_COMMON_DIR")/.claude/secrets/gitlab"
      if [ -f "$SECRETS_DIR/architect.pat" ]; then
        GITLAB_TOKEN="$(tr -d '\r\n' < "$SECRETS_DIR/architect.pat")"
      elif [ -f "$SECRETS_DIR/agent.pat" ]; then
        GITLAB_TOKEN="$(tr -d '\r\n' < "$SECRETS_DIR/agent.pat")"
      fi
    fi
  fi
fi

TOKEN="${GITLAB_TOKEN:-}"
[ -n "$TOKEN" ] || {
  echo "ERROR: GITLAB_TOKEN is not set, and no PAT file was found." >&2
  echo "       CI: export GITLAB_TOKEN (a PAT with at least read/api scope)." >&2
  echo "       Local: place a PAT with the same scope at" >&2
  echo "       <main-worktree-root>/.claude/secrets/gitlab/architect.pat (or agent.pat)," >&2
  echo "       or export GITLAB_TOKEN yourself before running this script." >&2
  exit 4
}

HOST_TRIMMED="${HOST%/}"
PROJECT_ENC="$(printf '%s' "$PROJECT" | sed 's#/#%2F#g')"

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/pipeline-wait.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT
MR_BODY_FILE="$WORK_DIR/mr.json"
PIPELINE_BODY_FILE="$WORK_DIR/pipeline.json"
JOBS_BODY_FILE="$WORK_DIR/jobs.json"
CURL_ERR_FILE="$WORK_DIR/curl.err"

# The PAT is handed to curl through a config read from STDIN, never as an
# argument: argv is world-readable on the host (`ps -ef`,
# /proc/<pid>/cmdline). Same rule and same mechanic as every other script in
# this directory (e.g. tooling/milestone-reconcile.sh's curl_auth()).
curl_auth() {
  printf 'header = "PRIVATE-TOKEN: %s"\n' "$TOKEN" | curl -K - "$@"
}

# Extracts a top-level "key":"..." JSON string value, respecting embedded
# escaped quotes/backslashes. Prints "" when the key is absent or null.
extract_json_str() {
  KEY="$2"
  printf '%s' "$1" | grep -oE "\"${KEY}\":\"(\\\\.|[^\"\\\\])*\"" | head -1 \
    | sed "s/^\"${KEY}\"://; s/^\"//; s/\"\$//"
}

# Resolves the head pipeline id off a merge_requests/:iid response body,
# never re-derived from anything else. GitLab reports "head_pipeline":null
# (never an absent key) when the MR has no pipeline of its own - that shape
# is checked for explicitly rather than treated the same as a malformed
# response.
resolve_head_pipeline_id() {
  case "$1" in
    *'"head_pipeline":null'*) return 1 ;;
  esac
  HP_BLOCK="$(printf '%s' "$1" | grep -oE '"head_pipeline":\{[^}]*\}' || true)"
  [ -n "$HP_BLOCK" ] || return 1
  printf '%s' "$HP_BLOCK" | grep -oE '"id":[0-9]+' | head -1 | sed 's/^"id"://'
}

# Best-effort: names the jobs sitting in "manual"/"blocked" status inside a
# GET pipelines/:id/jobs response body (agent-core Task #638). Relies on
# GitLab's own job-list shape carrying "status" immediately before "name"
# among a job object's own top-level (never a nested "user"/"commit"/
# "pipeline" sub-object's) fields — verified against this instance's own API
# responses, the same "top-level key, fixed nearby order" assumption
# extract_json_str above already leans on for a single object. A response
# that does not match this shape (a reordered API, a genuinely unparseable
# body) simply yields no names, NEVER an error — the caller (the "manual"/
# "blocked" case below) still exits 5 either way, just without a job list;
# see this file's own header, exit code 5.
extract_waiting_job_names() {
  printf '%s' "$1" \
    | grep -oE '"status":"(manual|blocked)","stage":"[^"]*","name":"[^"]*"' \
    | grep -oE '"name":"[^"]*"$' \
    | sed 's/^"name":"//; s/"$//' \
    | tr '\n' ',' | sed 's/,$//'
}

START_EPOCH="$(date +%s)"
GOOD_READ=0
FAIL_SINCE=""

# Prints the time limit of the next request, in seconds (see the header).
request_limit() {
  _now="$(date +%s)"
  _limit=$((TIMEOUT - (_now - START_EPOCH)))
  _floor=5
  if [ -n "$FAIL_SINCE" ]; then
    _floor=1
    if [ "$GOOD_READ" -eq 0 ] && [ $((120 - (_now - FAIL_SINCE))) -lt "$_limit" ]; then
      _limit=$((120 - (_now - FAIL_SINCE)))
    fi
  fi
  [ "$_limit" -le 30 ] || _limit=30
  [ "$_limit" -ge "$_floor" ] || _limit=$_floor
  printf '%s' "$_limit"
}

# read_api <url> <body-file> <name>: returns once the GET answered 200, retrying
# temporary failures; exits 4 on any other status or when it gives up.
read_api() {
  while :; do
    REQUEST_START="$(date +%s)"
    CURL_RC=0
    # "||" keeps set -e from ending the script with curl's own exit code.
    HTTP_CODE="$(curl_auth -sS --max-time "$(request_limit)" -o "$2" -w '%{http_code}' "$1" 2>"$CURL_ERR_FILE")" || CURL_RC=$?
    NOW_EPOCH="$(date +%s)"
    if [ "$CURL_RC" -ne 0 ]; then
      LAST_ERROR="curl error $CURL_RC: $(head -n 1 "$CURL_ERR_FILE")"
    else
      case "$HTTP_CODE" in
        200)
          if [ -n "$FAIL_SINCE" ]; then
            echo "RECOVERED: GET $3 answered again after $((NOW_EPOCH - FAIL_SINCE))s." >&2
            FAIL_SINCE=""
          fi
          GOOD_READ=1
          return 0
          ;;
        429|5[0-9][0-9]) LAST_ERROR="HTTP $HTTP_CODE" ;;
        *)
          echo "ERROR: GET $3 failed with HTTP $HTTP_CODE" >&2
          cat "$2" >&2 2>/dev/null || true
          exit 4
          ;;
      esac
    fi

    FIRST_FAILURE=0
    if [ -z "$FAIL_SINCE" ]; then
      # Counted from the request's start, so a hung request counts too.
      FAIL_SINCE=$REQUEST_START
      FIRST_FAILURE=1
    fi
    FAILED_FOR=$((NOW_EPOCH - FAIL_SINCE))
    LEFT=$((TIMEOUT - (NOW_EPOCH - START_EPOCH)))
    if [ "$GOOD_READ" -eq 0 ] && [ $((120 - FAILED_FOR)) -lt "$LEFT" ]; then
      LEFT=$((120 - FAILED_FOR))
    fi
    if [ "$LEFT" -le 0 ]; then
      echo "ERROR: giving up on GET $3 after ${FAILED_FOR}s of failures, last error: $LAST_ERROR" >&2
      exit 4
    fi
    if [ "$FIRST_FAILURE" -eq 1 ]; then
      echo "WARNING: GET $3 failed ($LAST_ERROR), retrying every ${POLL_INTERVAL}s." >&2
    fi
    [ "$LEFT" -le "$POLL_INTERVAL" ] || LEFT=$POLL_INTERVAL
    sleep "$LEFT"
  done
}

if [ -n "$MR_IID" ]; then
  read_api "$HOST_TRIMMED/api/v4/projects/$PROJECT_ENC/merge_requests/$MR_IID" "$MR_BODY_FILE" "merge_requests/$MR_IID"
  MR_JSON="$(cat "$MR_BODY_FILE")"
  PIPELINE_ID="$(resolve_head_pipeline_id "$MR_JSON" || true)"
  if [ -z "$PIPELINE_ID" ]; then
    echo "ERROR: MR !$MR_IID has no head pipeline reported - nothing to wait on." >&2
    exit 4
  fi
fi

POLL_COUNT=0

while :; do
  POLL_COUNT=$((POLL_COUNT + 1))
  read_api "$HOST_TRIMMED/api/v4/projects/$PROJECT_ENC/pipelines/$PIPELINE_ID" "$PIPELINE_BODY_FILE" "pipelines/$PIPELINE_ID"
  PIPELINE_JSON="$(cat "$PIPELINE_BODY_FILE")"
  STATUS="$(extract_json_str "$PIPELINE_JSON" status)"
  if [ -z "$STATUS" ]; then
    echo "ERROR: pipeline $PIPELINE_ID response carried no status field" >&2
    exit 4
  fi

  NOW_EPOCH="$(date +%s)"
  ELAPSED=$((NOW_EPOCH - START_EPOCH))

  case "$STATUS" in
    success)
      echo "OK: pipeline $PIPELINE_ID (project $PROJECT) reached terminal status \"success\" after ${ELAPSED}s ($POLL_COUNT poll(s))."
      exit 0
      ;;
    failed|canceled|skipped)
      echo "FAILED: pipeline $PIPELINE_ID (project $PROJECT) reached terminal status \"$STATUS\" after ${ELAPSED}s ($POLL_COUNT poll(s))."
      exit 1
      ;;
    manual|blocked)
      # TERMINAL for waiting purposes (agent-core Task #638) — never treated
      # as "still running": the pipeline has finished everything it will
      # ever do on its own. Best-effort job-name lookup, never fatal to this
      # outcome (see extract_waiting_job_names's own header).
      WAITING_JOBS=""
      JOBS_HTTP_CODE="$(curl_auth -sS --max-time "$(request_limit)" -o "$JOBS_BODY_FILE" -w '%{http_code}' \
        "$HOST_TRIMMED/api/v4/projects/$PROJECT_ENC/pipelines/$PIPELINE_ID/jobs" || true)"
      if [ "$JOBS_HTTP_CODE" = "200" ]; then
        WAITING_JOBS="$(extract_waiting_job_names "$(cat "$JOBS_BODY_FILE")")"
      fi
      if [ -n "$WAITING_JOBS" ]; then
        echo "AWAITING-ACTION: pipeline $PIPELINE_ID (project $PROJECT) is \"$STATUS\" after ${ELAPSED}s ($POLL_COUNT poll(s)) - waiting on job(s): $WAITING_JOBS. Play them (or declare them in this project's own barrier.jobs config); a caller intending to merge should use mr_merge instead of this script."
      else
        echo "AWAITING-ACTION: pipeline $PIPELINE_ID (project $PROJECT) is \"$STATUS\" after ${ELAPSED}s ($POLL_COUNT poll(s)) - a deliberate action is needed on one or more jobs (could not enumerate them); a caller intending to merge should use mr_merge instead of this script."
      fi
      exit 5
      ;;
  esac

  STATUS_GROUP="running"
  case "$STATUS" in
    scheduled|waiting_for_resource) STATUS_GROUP="delayed" ;;
  esac

  if [ "$ELAPSED" -ge "$TIMEOUT" ]; then
    echo "TIMEOUT: pipeline $PIPELINE_ID (project $PROJECT) still \"$STATUS\" ($STATUS_GROUP) after ${ELAPSED}s (timeout ${TIMEOUT}s, $POLL_COUNT poll(s))." >&2
    exit 2
  fi

  WAIT=$((TIMEOUT - ELAPSED))
  [ "$WAIT" -le "$POLL_INTERVAL" ] || WAIT=$POLL_INTERVAL
  sleep "$WAIT"
done
