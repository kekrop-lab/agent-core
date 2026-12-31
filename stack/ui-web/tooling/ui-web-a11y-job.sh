#!/bin/sh
# ui-web-a11y-job.sh — the body of the two accessibility CI jobs (ci/ui-web-a11y.yml; facts UI-WA-3..5,
# UI-WA-13, UI-WA-14, UI-WA-18, UI-WA-21, UI-WA-93..96). Written once here so the merge-request job and the release job cannot
# drift apart, and so a run can be reproduced by hand.
#
#   sh ui-web-a11y-job.sh mr        the elements of the merge request: select --target
#                                   origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME, plus the listed screens its changes can reach
#   sh ui-web-a11y-job.sh full      the whole palette: select --full, plus every listed screen, and scan --release
#   sh ui-web-a11y-job.sh push      the whole palette on a push to the default branch: select --full, plus every
#                                   listed screen, and scan WITHOUT --release (UI-WEB-67)
#   sh ui-web-a11y-job.sh auto      mr on a merge request pipeline ($CI_PIPELINE_SOURCE is merge_request_event), push
#                                   on any other
#   sh ui-web-a11y-job.sh install   only the dependency install, in the current directory (for tests)
#
# select runs first (the one of the screenshot jobs, UI-WA-4). With screens listed, ui-web-a11y-screens.cjs then says which of them the run
# scans (UI-WA-93, UI-WA-94: all but on a merge request). When select names no element (it prints "skipped (no affected element)" or screens alone) and
# no screen is to be scanned and $UI_WEB_ROUTES is unset or empty (route coverage off), the script prints `ui-web-a11y: skipped (no affected element)` and ends with exit 0 before it
# installs, builds, starts the application or opens a browser. Otherwise, in order: the install of the screenshot job
# (the project's dependencies with the tool of its one lockfile or $UI_WEB_INSTALL, and nothing else: the pinned
# tools, @axe-core/playwright and axe-core included, are in the job image, UI-WA-14), the Storybook build (the command resolved as UI-WEB-33 says, by the screenshot job body; only
# when an element is selected), the application started with $UI_WEB_APP_START (only when a screen is to be scanned), the
# self-test, the scan. The application is stopped whatever the result.
# Kept results (UI-WA-97..110): `ui-web-a11y-cache.cjs fetch` looks for the store of an earlier run before the install (a bad
# $UI_WEB_A11Y_STORE is exit 2 there) and `plan` says what the run still has to scan. With nothing to scan it installs nothing, builds no
# Storybook, starts no application and runs no self-test, and `scan` judges the kept results; the lockfile refusals are still made. A
# push to the default branch scans everything and publishes a store; the release run (full) neither reads nor publishes one.
# `plan` also leaves every key, computed before the install, for `scan`, which computes none (UI-WA-99).
# With $UI_WEB_ROUTES set (route coverage on, UI-WA-39..44 / UI-RNA-44..49) the early exit is not taken: after the install the command
# runs in the workspace, its output is checked (a failed run, no route or a malformed line is exit 1 before the build and the
# start of the application) and passed to scan with --routes. With it off the job prints one line and writes route-coverage.txt.
# Everything lands in ui-web-a11y/ (the job's artifact): the element list and the raw axe result of each state.
# Exit: the exit status of select, of the self-test or of scan (0 clean, 1 findings or a failed run, 2 bad config or
# usage); 2 for screens listed with $UI_WEB_APP_START or $UI_WEB_APP_URL unset or $UI_WEB_APP_TIMEOUT not a whole
# number; 1 for an application that does not answer in time or whose start command ends first.
#
# The application root (UI-ROOT-30..37): with .claude/project-layout.json naming an `appRoot`, the whole commands of
# UI_WEB_ROUTES and UI_WEB_APP_START run in that folder (the install and the build do too, in the screenshot job body); the
# script itself, its output folder and the checkers stay in the repository root. Without the file nothing differs.
#
# POSIX sh only (BusyBox-safe).
set -eu

# Sourced first: ui-app-root.sh changes the directory, and $0 may be relative to the one the job started in.
# shellcheck disable=SC1091
. "$(dirname "$0")/../../ui/tooling/ui-run-ended.sh"
# shellcheck disable=SC1091  # sourced from the layer folder next to this one
. "$(dirname "$0")/../../ui/tooling/ui-app-root.sh"

OUT=ui-web-a11y
TOOL=.claude/stack/ui-web/tooling/ui-web-a11y.cjs
SCREENS_TOOL=.claude/stack/ui-web/tooling/ui-web-a11y-screens.cjs
SHOTS=.claude/stack/ui-web/tooling/ui-web-screenshots.cjs
SHOTS_JOB=.claude/stack/ui-web/tooling/ui-web-screenshots-job.sh
CACHE=.claude/stack/ui-web/tooling/ui-web-a11y-cache.cjs
APP_TIMEOUT="${UI_WEB_APP_TIMEOUT:-120}"

# The shared dependency install of the screenshot job.
install_all() {
  UI_WEB_JOB_LABEL=ui-web-a11y sh "$SHOTS_JOB" install
}

APP_DIR=""
APP_GROUPED=no
ROUTES_DIR=""
# The store found for this run and what is computed from it; nothing of it is published.
STORE_DIR=""
# The route list of a run with route coverage on (UI-WA-39), kept outside the artifact and removed whatever the result.
# The trap reads nothing it cannot do without: a variable that is not set yet is nothing to clean up, never a failure of its own.
cleanup() {
  stop_app
  if [ -n "${ROUTES_DIR:-}" ]; then
    rm -rf "$ROUTES_DIR"
    ROUTES_DIR=""
  fi
  if [ -n "${STORE_DIR:-}" ]; then
    rm -rf "$STORE_DIR"
    STORE_DIR=""
  fi
  # UI-WEB-681: a run that died before its store got its list leaves results that are no store and that nothing holds under the limit.
  if [ -n "${OUT:-}" ] && [ ! -f "$OUT/store/store.json" ]; then
    rm -rf "$OUT/store"
  fi
}
# Signals the application: its whole process group when setsid made one, else the process.
signal_app() {
  if [ "$APP_GROUPED" = yes ]; then
    # The signal by name after -s: the builtin of dash (sh of the job image) refuses `-TERM -- -<pid>`.
    kill -s "$1" -- "-$2" 2>/dev/null || true
  else
    kill "-$1" "$2" 2>/dev/null || true
  fi
}
# The start wrapper writes $APP_DIR/status once the application is gone. Removing the directory before that write races
# it (rm: Directory not empty, which set -e turns into the exit status of the job), so the stop waits for the file, bounded
# to 5 s (50 steps of 0.1 s, 5 of 1 s where sleep takes no fraction).
wait_app_gone() {
  step=0.1
  ticks=50
  sleep 0.1 2>/dev/null || { step=1; ticks=5; }
  n=0
  while [ ! -f "$APP_DIR/status" ] && [ "$n" -lt "$ticks" ]; do
    sleep "$step"
    n=$((n + 1))
  done
}
# Stops the application whatever the result: TERM, a bounded wait for the wrapper, KILL for an application that ignores TERM.
stop_app() {
  if [ -n "${APP_DIR:-}" ]; then
    if [ -f "$APP_DIR/pid" ]; then
      pid="$(cat "$APP_DIR/pid")"
      if [ -n "$pid" ]; then
        signal_app TERM "$pid"
        wait_app_gone
        if [ ! -f "$APP_DIR/status" ]; then
          signal_app KILL "$pid"
          wait_app_gone
        fi
      fi
    fi
    rm -rf "$APP_DIR"
    APP_DIR=""
  fi
}

# UI-WA-18: the start command runs in the background in the workspace; the pid file holds the process that runs it.
start_app() {
  APP_DIR="$(mktemp -d)"
  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  if command -v setsid >/dev/null 2>&1; then
    APP_GROUPED=yes
    ( code=0; [ "$ui_app_root_dir" = . ] || cd "$ui_app_root_dir"; setsid sh -c 'echo $$ > "$1"; exec sh -c "$2"' sh "$APP_DIR/pid" "$UI_WEB_APP_START" || code=$?; { echo "$code" > "$APP_DIR/status"; } 2>/dev/null ) &
  else
    ( code=0; [ "$ui_app_root_dir" = . ] || cd "$ui_app_root_dir"; sh -c 'echo $$ > "$1"; exec sh -c "$2"' sh "$APP_DIR/pid" "$UI_WEB_APP_START" || code=$?; { echo "$code" > "$APP_DIR/status"; } 2>/dev/null ) &
  fi
}

# One GET: success is a status from 200 to 399.
answers() {
  node -e '
const lib = process.argv[1].startsWith("https:") ? require("https") : require("http");
const req = lib.get(process.argv[1], (res) => { res.resume(); process.exit(res.statusCode >= 200 && res.statusCode < 400 ? 0 : 1); });
req.setTimeout(2000, () => { req.destroy(); process.exit(1); });
req.on("error", () => process.exit(1));
' "$1"
}

wait_for_app() {
  elapsed=0
  while :; do
    if answers "$UI_WEB_APP_URL"; then
      return 0
    fi
    if [ -f "$APP_DIR/status" ]; then
      echo "ui-web-a11y: the start command exited with status $(cat "$APP_DIR/status") before the application answered" >&2
      exit 1
    fi
    if [ "$elapsed" -ge "$APP_TIMEOUT" ]; then
      echo "ui-web-a11y: the application did not answer at $UI_WEB_APP_URL within $APP_TIMEOUT s" >&2
      exit 1
    fi
    sleep 1
    elapsed=$((elapsed + 1))
  done
}

mode="${1:-}"
# Empty but in the mr mode: every listed screen is scanned.
screens_args=""
# `auto` is the mode of the merge-request job: it runs on two kinds of pipeline, and the mode follows the pipeline
# (UI-WEB-67). A merge request pipeline runs `mr`; the push to the default branch runs `push`.
if [ "$mode" = auto ]; then
  if [ "${CI_PIPELINE_SOURCE:-}" = merge_request_event ]; then
    mode=mr
  else
    mode=push
  fi
fi
case "$mode" in
  install)
    install_all
    exit 0
    ;;
  mr)
    # UI-WA-23: the preflight of the screenshot job (UI-WEB-49), the one copy of the parsing, before anything is fetched.
    sh "$SHOTS_JOB" preflight
    branch="${CI_MERGE_REQUEST_TARGET_BRANCH_NAME:-}"
    if [ -z "$branch" ]; then
      echo "ui-web-a11y: CI_MERGE_REQUEST_TARGET_BRANCH_NAME is not set; the mr mode runs on a merge request pipeline only" >&2
      exit 1
    fi
    # The three-dot diff of ui-affected.cjs needs the merge base, so a shallow clone is completed first; a run that
    # selected too little must not happen, so a history or target that cannot be fetched fails the job here.
    if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
      git fetch --quiet --unshallow origin
    fi
    git fetch --quiet origin "+refs/heads/$branch:refs/remotes/origin/$branch"
    select_args="--target origin/$branch"
    scan_args=""
    screens_args="--target origin/$branch"
    ;;
  full)
    sh "$SHOTS_JOB" preflight
    select_args="--full"
    # The release run is strict about a DEBT-MISSING-STORY (UI-WA-46): the flag is the only way scan learns it.
    scan_args="--release"
    ;;
  push)
    # The default-branch push (UI-WEB-67): the whole palette like the release run, but not strict about a debt line
    # (UI-WA-46), as on a merge request; scan learns it from the absence of --release.
    sh "$SHOTS_JOB" preflight
    select_args="--full"
    scan_args=""
    ;;
  *)
    echo "usage: sh ui-web-a11y-job.sh mr|full|push|auto|install" >&2
    exit 2
    ;;
esac

mkdir -p "$OUT"
# shellcheck disable=SC2086  # select_args is two words on purpose
node "$SHOTS" select $select_args > "$OUT/select.txt"
cat "$OUT/select.txt"
# select also prints the `screen <path>` / `layout <path>` lines of the screenshot comparison (UI-WEB-286). `scan --elements` gets the element IDs
# only; the screen lines say which listed screens a merge request run scans (UI-WA-93).
grep -v '^\(screen\|layout\) ' "$OUT/select.txt" > "$OUT/elements.txt" || true

# The number of listed screens, read with the config reader of the layer; a bad config is exit 2.
SCREENS="$(node -e '
const c = require("./.claude/stack/ui-web/tooling/ui-web-config.cjs");
try {
  process.stdout.write(String(c.loadConfig(process.cwd()).screens.length));
} catch (e) {
  if (!(e instanceof c.ConfigError)) throw e;
  process.stderr.write("ui-web-a11y: " + e.message + "\n");
  process.exit(2);
}
')"
ELEMENTS=yes
if [ ! -s "$OUT/elements.txt" ] || grep -q '^ui-web-screenshots: skipped' "$OUT/elements.txt"; then
  ELEMENTS=no
fi
# UI-WA-93, UI-WA-94, UI-WA-96: how many of the listed screens this run scans; the tool writes their ids and says which are left out.
SCAN_SCREENS=0
if [ "$SCREENS" -gt 0 ]; then
  node "$SCREENS_TOOL" --select "$OUT/select.txt" --out "$OUT/screens.txt" $screens_args
  SCAN_SCREENS="$(grep -c . "$OUT/screens.txt" || true)"
fi
# UI-WA-39: UI_WEB_ROUTES is the whole command that prints the routes of the application; set and not empty turns route coverage
# on. With coverage on the early exit below is not taken: an application with routes and no listed screen has every route
# unchecked.
ROUTES_ON=no
if [ -n "${UI_WEB_ROUTES:-}" ]; then
  ROUTES_ON=yes
fi

if [ "$SCREENS" -gt 0 ]; then
  # Before the early exit and the install: a missing setting must not cost a build, nor wait for a change that reaches a screen.
  if [ -z "${UI_WEB_APP_START:-}" ]; then
    echo "ui-web-a11y: screens are listed in .claude/ui-web.json but UI_WEB_APP_START is not set; set the command that starts the application in the project hook of the job" >&2
    exit 2
  fi
  if [ -z "${UI_WEB_APP_URL:-}" ]; then
    echo "ui-web-a11y: screens are listed in .claude/ui-web.json but UI_WEB_APP_URL is not set; set the base URL of the application in the project hook of the job" >&2
    exit 2
  fi
  case "$APP_TIMEOUT" in
    '' | *[!0-9]*)
      echo "ui-web-a11y: UI_WEB_APP_TIMEOUT must be a whole number of seconds, got \"$APP_TIMEOUT\"" >&2
      exit 2
      ;;
  esac
fi
if [ "$ELEMENTS" = no ] && [ "$SCAN_SCREENS" -eq 0 ] && [ "$ROUTES_ON" = no ]; then
  echo "ui-web-a11y: skipped (no affected element)"
  exit 0
fi
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# What the run has to do without a store.
BUILD=$ELEMENTS
APP=no
if [ "$SCAN_SCREENS" -gt 0 ]; then
  APP=yes
fi
SCAN=no
if [ "$BUILD" = yes ] || [ "$APP" = yes ]; then
  SCAN=yes
fi
screens_list=""
if [ "$SCREENS" -gt 0 ]; then
  screens_list="--screen-ids $OUT/screens.txt"
fi
# $1 the name of the value, of the last answer of `plan`.
todo() {
  sed -n "s/^$1=//p" "$STORE_DIR/todo"
}
plan_run() {
  # shellcheck disable=SC2086  # screens_list is empty or two words without blanks
  node "$CACHE" plan --dir "$STORE_DIR" --elements "$OUT/elements.txt" $screens_list "$@" > "$STORE_DIR/todo"
}
# Before the install, so a bad UI_WEB_A11Y_STORE is refused before it; the keys are computed before anything the build writes.
STORE_DIR="$(mktemp -d)"
node "$CACHE" fetch --mode "$mode" --dir "$STORE_DIR"
case "$mode" in
  mr) store_args="--store read --store-dir $STORE_DIR" ;;
  push) store_args="--store write --store-dir $STORE_DIR" ;;
  *) store_args="--store count --store-dir $STORE_DIR" ;;
esac
if [ "$mode" != full ]; then
  plan_run
  BUILD="$(todo build)"
  APP="$(todo app)"
  SCAN="$(todo scan)"
fi
if [ "$ROUTES_ON" = no ]; then
  # Never silent: the line and the file say that nothing checks the routes of this run.
  echo "ui-web-a11y: route coverage off (UI_WEB_ROUTES is unset or empty)"
  echo "off: UI_WEB_ROUTES is unset or empty" > "$OUT/route-coverage.txt"
fi

if [ "$BUILD" = yes ] || [ "$APP" = yes ] || [ "$ROUTES_ON" = yes ]; then
  install_all
else
  # UI-WA-105: the refusals of the install are made all the same.
  UI_WEB_JOB_LABEL=ui-web-a11y sh "$SHOTS_JOB" lockfile
fi
if [ "$ROUTES_ON" = yes ]; then
  # Before the build and the start of the application: a routes command that fails must not cost either. The output is
  # checked by the tool (the one copy of the parsing); the status of the command is checked here.
  ROUTES_DIR="$(mktemp -d)"
  routes_status=0
  ui_app_root_in sh -c "$UI_WEB_ROUTES" > "$ROUTES_DIR/routes.txt" || routes_status=$?
  if [ "$routes_status" -ne 0 ]; then
    echo "ui-web-a11y: the routes command exited with status $routes_status" >&2
    exit 1
  fi
  node "$TOOL" check-routes --routes "$ROUTES_DIR/routes.txt"
fi
if [ "$BUILD" = yes ]; then
  # The command is resolved by the screenshot job body (UI-WEB-33), the one copy: the consumer value, else the script of a platform layer, else the bare command.
  UI_WEB_JOB_LABEL=ui-web-a11y sh "$SHOTS_JOB" build
  # UI-WA-106: a build may still leave nothing to scan, when the kept story list was not certain.
  if [ "$mode" != full ]; then
    plan_run --built
    SCAN="$(todo scan)"
  fi
fi
if [ "$APP" = yes ]; then
  start_app
  wait_for_app
fi
# UI-WA-13: a harness that passes everything turns the job red here, before any result is trusted. A run that takes every result from the
# store has none to trust (UI-WA-106).
# UI-WA-116: a self-test or a scan ended by a signal gets one line; a TERM to this shell alone waits for it (UI-WA-119).
if [ "$SCAN" = yes ]; then
  ui_run_watch ui-web-a11y node "$TOOL" self-test
  ui_run_ended
  ui_run_return
fi
if [ "$SCAN_SCREENS" -lt "$SCREENS" ]; then
  # UI-WA-93: scan opens these screens only; it still judges the routes over every listed one (UI-WA-95).
  scan_args="$scan_args --screen-ids $OUT/screens.txt"
fi
if [ "$ROUTES_ON" = yes ]; then
  # shellcheck disable=SC2086  # scan_args and store_args are words without spaces
  ui_run_watch ui-web-a11y node "$TOOL" scan --elements "$OUT/elements.txt" --out "$OUT" --routes "$ROUTES_DIR/routes.txt" $scan_args $store_args
else
  # shellcheck disable=SC2086  # scan_args and store_args are words without spaces
  ui_run_watch ui-web-a11y node "$TOOL" scan --elements "$OUT/elements.txt" --out "$OUT" $scan_args $store_args
fi
# UI-WA-117: the store of an ended run is built from its record, before the trap looks for its list.
ui_run_ended "$CACHE" "$OUT"
ui_run_return
