#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the stop of the application by the two accessibility job bodies (stack/ui-web/tooling/ui-web-a11y-job.sh and
# stack/ui-react-native/tooling/ui-rn-a11y-job.sh; agent-core Task #1454; facts UI-WA-18, UI-RNA-16): the functions that start and stop the
# application are taken from each script and RUN under the shells the jobs can meet. The application gets a process group of its own, and
# the `kill` of a shell must reach that group: `sh` of the Debian-based job image is dash, whose builtin refuses `kill -TERM -- -<pid>`.
# And the exit trap of the two web job bodies (ui-web-a11y-job.sh, ui-web-screenshots-job.sh; agent-core Task #1471; fact UI-WEB-681) adds
# nothing to a run that ends early: its exit status and its message stay.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the group `playwright` (scripts/ci-test-groups/playwright.list),
# whose image has that dash; on another `sh` it runs the same cases. Needs sh only; no browser, no node, no network.
#
# Usage: sh tests/ui-a11y-job-stop.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAILURES=""
COUNT=0

shells="sh"
for other in dash bash; do
  if command -v "$other" >/dev/null 2>&1; then
    shells="$shells $other"
  fi
done

# $1 the job script, $2 its start variable, $3 the shell, $4 the case, $5 what the application does before it sleeps.
stops() {
  COUNT=$((COUNT + 1))
  run="$WORK_DIR/run.sh"
  {
    echo 'set -eu'
    echo 'ui_app_root_dir=.'
    echo 'APP_DIR=""; APP_GROUPED=no; ROUTES_DIR=""; STORE_DIR=""'
    sed -n '/^cleanup() {$/,/^}$/p' "$1"
    sed -n '/^signal_app() {$/,/^# One GET/p' "$1"
    echo 'start_app'
    # The pid file is written by the application itself; waited for, bounded.
    echo 'n=0; while [ ! -s "$PID_FILE" ] && [ "$n" -lt 50 ]; do sleep 0.1 2>/dev/null || sleep 1; n=$((n + 1)); done'
    echo 'stop_app'
  } > "$run"
  rm -f "$WORK_DIR/app.pid"
  status=0
  env PID_FILE="$WORK_DIR/app.pid" "$2=$5 echo \$\$ > \"\$PID_FILE\"; exec sleep 30" "$3" "$run" > "$WORK_DIR/out" 2>&1 || status=$?
  pid="$(cat "$WORK_DIR/app.pid" 2>/dev/null || true)"
  if [ "$status" -ne 0 ] || [ -z "$pid" ]; then
    FAILURES="$FAILURES
FAIL [$4 ($3)]: the run ended $status with pid '$pid': $(cat "$WORK_DIR/out")"
  elif kill -0 "$pid" 2>/dev/null; then
    FAILURES="$FAILURES
FAIL [$4 ($3)]: the application is still running after the stop"
    kill -s KILL "$pid" 2>/dev/null || true
  fi
}

for sh_name in $shells; do
  stops "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-a11y-job.sh" UI_WEB_APP_START "$sh_name" "UI-WA-18 the web job stops the application" ""
  stops "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-a11y-job.sh" UI_WEB_APP_START "$sh_name" "UI-WA-18 the web job ends one that ignores TERM" "trap '' TERM;"
  stops "$SCRIPT_DIR/../stack/ui-react-native/tooling/ui-rn-a11y-job.sh" UI_RN_APP_START "$sh_name" "UI-RNA-16 the React Native job stops the application" ""
  stops "$SCRIPT_DIR/../stack/ui-react-native/tooling/ui-rn-a11y-job.sh" UI_RN_APP_START "$sh_name" "UI-RNA-16 the React Native job ends one that ignores TERM" "trap '' TERM;"
done

# UI-WEB-681: the exit trap is no reason of its own to fail. A run that ends at the earliest point keeps its exit code and its message.
# $1 the label, $2 the expected status, $3 the whole expected output, $4.. the command; run in an empty directory.
keeps() {
  COUNT=$((COUNT + 1))
  label="$1"
  want_status="$2"
  want_out="$3"
  shift 3
  rm -rf "$WORK_DIR/empty"
  mkdir -p "$WORK_DIR/empty"
  status=0
  (cd "$WORK_DIR/empty" && "$@") > "$WORK_DIR/out" 2>&1 || status=$?
  if [ "$status" -ne "$want_status" ] || [ "$(cat "$WORK_DIR/out")" != "$want_out" ]; then
    FAILURES="$FAILURES
FAIL [$label]: ended $status (want $want_status): $(cat "$WORK_DIR/out")"
  fi
}

WEB_A11Y="$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-a11y-job.sh"
WEB_SHOTS="$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-screenshots-job.sh"
for sh_name in $shells; do
  # The trap of each script, installed with nothing it reads set yet.
  for job in "$WEB_A11Y" "$WEB_SHOTS"; do
    {
      echo 'set -eu'
      # what cleanup calls, the real function: only the screenshot job has it
      sed -n '/^strip_source_maps() {$/,/^}$/p' "$job"
      sed -n '/^cleanup() {$/,/^}$/p' "$job"
      sed -n '/^signal_app() {$/,/^# UI-WA-18/p' "$job"
      echo 'trap cleanup EXIT'
      echo 'echo "the message of the run" >&2'
      echo 'exit 7'
    } > "$WORK_DIR/early.sh"
    keeps "UI-WEB-681 the trap of ${job##*/} with nothing set ($sh_name)" 7 "the message of the run" "$sh_name" "$WORK_DIR/early.sh"
  done
  keeps "UI-WEB-681 a usage error of the accessibility job ($sh_name)" 2 "usage: sh ui-web-a11y-job.sh mr|full|push|auto|install" "$sh_name" "$WEB_A11Y" nonsense
  keeps "UI-WEB-681 a usage error of the screenshot job ($sh_name)" 2 "usage: sh ui-web-screenshots-job.sh mr|full|push|auto|ondemand|install|preflight|build|reuse|board-changes" "$sh_name" "$WEB_SHOTS" nonsense
  keeps "UI-WEB-681 a missing lockfile ($sh_name)" 2 "ui-web-screenshots: no lockfile in the repository root (looked for package-lock.json, pnpm-lock.yaml, yarn.lock); commit one, or set UI_WEB_INSTALL to the whole install command" env -u UI_WEB_INSTALL -u UI_WEB_JOB_LABEL "$sh_name" "$WEB_SHOTS" lockfile
done

if [ -n "$FAILURES" ]; then
  echo "$FAILURES" >&2
  exit 1
fi
echo "OK: both accessibility job bodies stop the application they started, one that ignores TERM too, and the web job bodies keep the status and message of an early end ($COUNT cases under: $shells)"
