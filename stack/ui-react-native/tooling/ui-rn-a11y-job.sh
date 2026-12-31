#!/bin/sh
# ui-rn-a11y-job.sh — the body of the two accessibility CI jobs (ci/ui-rn-a11y.yml; facts UI-RNA-6 to UI-RNA-9,
# UI-RNA-16, UI-RNA-19, UI-RNA-20). Written once here so the merge-request job and the release job cannot drift apart,
# and so a run can be reproduced by hand.
#
#   sh ui-rn-a11y-job.sh mr        the elements of the merge request: select --target
#                                  origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME, plus every listed screen
#   sh ui-rn-a11y-job.sh full      the whole palette: select --full, plus every listed screen, and scan --release
#   sh ui-rn-a11y-job.sh push      the whole palette on a push to the default branch: select --full, plus every
#                                  listed screen, and scan WITHOUT --release (UI-RNA-6, CI-FP-3)
#   sh ui-rn-a11y-job.sh auto      mr on a merge request pipeline ($CI_PIPELINE_SOURCE is merge_request_event), push
#                                  on any other
#   sh ui-rn-a11y-job.sh install   only the dependency install, in the current directory (for tests)
#
# select runs first (the one of the screenshot jobs, UI-RNA-7); when it prints "skipped (no affected element)" and
# no screen is listed and $UI_RN_ROUTES is unset or empty (route coverage off), the script prints `ui-rn-a11y: skipped (no affected element)` and ends with exit 0 before it
# installs, builds, starts the application or opens a browser. Otherwise, in order (UI-RNA-8): the install of the
# screenshot job (the project's dependencies with the tool of its one lockfile or $UI_RN_INSTALL, and nothing else: the
# pinned Playwright, @axe-core/playwright and axe-core are in the job image, UI-RNA-20; Storybook and react-native-web are the
# consumer's own dependencies, a tree without one is exit 2 before the build), the Storybook build ($UI_RN_STORYBOOK_BUILD, default
# below; only when an element is selected), the application started with $UI_RN_APP_START (only when screens are
# listed), the self-test, the scan. The application is stopped whatever the result. Before all of it, in mr and full,
# the Playwright version preflight of the screenshot job runs (its `preflight` mode, UI-RNA-10, UI-RN-52); a mismatch or an
# unreadable image tag is exit 2 with one line, before anything is fetched.
# With $UI_RN_ROUTES set (route coverage on, UI-WA-39..44 / UI-RNA-44..49) the early exit is not taken: after the install the command
# runs in the workspace, its output is checked (a failed run, no route or a malformed line is exit 1 before the build and the
# start of the application) and passed to scan with --routes. With it off the job prints one line and writes route-coverage.txt.
# Everything lands in ui-rn-a11y/ (the job's artifact): the element list and the raw axe result of each state.
# Exit: the exit status of select, of the self-test or of scan (0 clean, 1 findings or a failed run, 2 bad config or
# usage); 2 for screens listed with $UI_RN_APP_START or $UI_RN_APP_URL unset or $UI_RN_APP_TIMEOUT not a whole
# number; 1 for an application that does not answer in time or whose start command ends first.
#
# The application root (UI-ROOT-30..37): with .claude/project-layout.json naming an `appRoot`, the whole commands of
# UI_RN_ROUTES and UI_RN_APP_START run in that folder (the install and the build do too, in the screenshot job body); the
# script itself, its output folder and the checkers stay in the repository root. Without the file nothing differs.
#
# POSIX sh only (BusyBox-safe).
set -eu

# Sourced first: ui-app-root.sh changes the directory, and $0 may be relative to the one the job started in.
# shellcheck disable=SC1091
. "$(dirname "$0")/../../ui/tooling/ui-run-ended.sh"
# shellcheck disable=SC1091  # sourced from the layer folder next to this one
. "$(dirname "$0")/../../ui/tooling/ui-app-root.sh"

OUT=ui-rn-a11y
TOOL=.claude/stack/ui-react-native/tooling/ui-rn-a11y.cjs
SHOTS=.claude/stack/ui-react-native/tooling/ui-rn-screenshots.cjs
SHOTS_JOB=.claude/stack/ui-react-native/tooling/ui-rn-screenshots-job.sh
BUILD="${UI_RN_STORYBOOK_BUILD:-npx storybook build -o storybook-static}"
APP_TIMEOUT="${UI_RN_APP_TIMEOUT:-120}"

# The shared dependency install of the screenshot job.
install_all() {
  UI_RN_JOB_LABEL=ui-rn-a11y sh "$SHOTS_JOB" install
}

APP_DIR=""
APP_GROUPED=no
ROUTES_DIR=""
# The route list of a run with route coverage on (UI-RNA-44), kept outside the artifact and removed whatever the result.
cleanup() {
  stop_app
  if [ -n "$ROUTES_DIR" ]; then
    rm -rf "$ROUTES_DIR"
    ROUTES_DIR=""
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
  if [ -n "$APP_DIR" ]; then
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

# UI-RNA-16: the start command runs in the background in the workspace; the pid file holds the process that runs it.
start_app() {
  APP_DIR="$(mktemp -d)"
  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM
  if command -v setsid >/dev/null 2>&1; then
    APP_GROUPED=yes
    ( code=0; [ "$ui_app_root_dir" = . ] || cd "$ui_app_root_dir"; setsid sh -c 'echo $$ > "$1"; exec sh -c "$2"' sh "$APP_DIR/pid" "$UI_RN_APP_START" || code=$?; { echo "$code" > "$APP_DIR/status"; } 2>/dev/null ) &
  else
    ( code=0; [ "$ui_app_root_dir" = . ] || cd "$ui_app_root_dir"; sh -c 'echo $$ > "$1"; exec sh -c "$2"' sh "$APP_DIR/pid" "$UI_RN_APP_START" || code=$?; { echo "$code" > "$APP_DIR/status"; } 2>/dev/null ) &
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
    if answers "$UI_RN_APP_URL"; then
      return 0
    fi
    if [ -f "$APP_DIR/status" ]; then
      echo "ui-rn-a11y: the start command exited with status $(cat "$APP_DIR/status") before the application answered" >&2
      exit 1
    fi
    if [ "$elapsed" -ge "$APP_TIMEOUT" ]; then
      echo "ui-rn-a11y: the application did not answer at $UI_RN_APP_URL within $APP_TIMEOUT s" >&2
      exit 1
    fi
    sleep 1
    elapsed=$((elapsed + 1))
  done
}

mode="${1:-}"
# `auto` is the mode of the merge-request job: it runs on two kinds of pipeline, and the mode follows the pipeline
# (UI-RNA-6). A merge request pipeline runs `mr`; the push to the default branch runs `push`.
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
    # UI-RNA-10: the preflight of the screenshot job (UI-RN-52), the one copy of the parsing, before anything is fetched.
    sh "$SHOTS_JOB" preflight
    branch="${CI_MERGE_REQUEST_TARGET_BRANCH_NAME:-}"
    if [ -z "$branch" ]; then
      echo "ui-rn-a11y: CI_MERGE_REQUEST_TARGET_BRANCH_NAME is not set; the mr mode runs on a merge request pipeline only" >&2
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
    ;;
  full)
    sh "$SHOTS_JOB" preflight
    select_args="--full"
    # The release run is strict about a DEBT-MISSING-STORY (UI-WA-46): the flag is the only way scan learns it.
    scan_args="--release"
    ;;
  push)
    # The default-branch push (UI-RNA-6): the whole palette like the release run, but not strict about a debt line
    # (UI-WA-46), as on a merge request; scan learns it from the empty flag.
    sh "$SHOTS_JOB" preflight
    select_args="--full"
    scan_args=""
    ;;
  *)
    echo "usage: sh ui-rn-a11y-job.sh mr|full|push|auto|install" >&2
    exit 2
    ;;
esac

mkdir -p "$OUT"
# shellcheck disable=SC2086  # select_args is two words on purpose
node "$SHOTS" select $select_args > "$OUT/elements.txt"
cat "$OUT/elements.txt"

# The number of listed screens, read with the config reader of the layer; a bad config is exit 2.
SCREENS="$(node -e '
const c = require("./.claude/stack/ui-react-native/tooling/ui-rn-config.cjs");
try {
  process.stdout.write(String(c.loadConfig(process.cwd()).screens.length));
} catch (e) {
  if (!(e instanceof c.ConfigError)) throw e;
  process.stderr.write("ui-rn-a11y: " + e.message + "\n");
  process.exit(2);
}
')"
ELEMENTS=yes
if grep -q '^ui-rn-screenshots: skipped' "$OUT/elements.txt"; then
  ELEMENTS=no
fi
# UI-RNA-44: UI_RN_ROUTES is the whole command that prints the routes of the application; set and not empty turns route coverage
# on. With coverage on the early exit below is not taken: an application with routes and no listed screen has every route
# unchecked.
ROUTES_ON=no
if [ -n "${UI_RN_ROUTES:-}" ]; then
  ROUTES_ON=yes
fi
if [ "$ELEMENTS" = no ] && [ "$SCREENS" -eq 0 ] && [ "$ROUTES_ON" = no ]; then
  echo "ui-rn-a11y: skipped (no affected element)"
  exit 0
fi
if [ "$ROUTES_ON" = no ]; then
  # Never silent: the line and the file say that nothing checks the routes of this run.
  echo "ui-rn-a11y: route coverage off (UI_RN_ROUTES is unset or empty)"
  echo "off: UI_RN_ROUTES is unset or empty" > "$OUT/route-coverage.txt"
fi

if [ "$SCREENS" -gt 0 ]; then
  # Before the install: a missing setting must not cost a build.
  if [ -z "${UI_RN_APP_START:-}" ]; then
    echo "ui-rn-a11y: screens are listed in .claude/ui-react-native.json but UI_RN_APP_START is not set; set the command that starts the web build of the application in the project hook of the job" >&2
    exit 2
  fi
  if [ -z "${UI_RN_APP_URL:-}" ]; then
    echo "ui-rn-a11y: screens are listed in .claude/ui-react-native.json but UI_RN_APP_URL is not set; set the base URL of the web build of the application in the project hook of the job" >&2
    exit 2
  fi
  case "$APP_TIMEOUT" in
    '' | *[!0-9]*)
      echo "ui-rn-a11y: UI_RN_APP_TIMEOUT must be a whole number of seconds, got \"$APP_TIMEOUT\"" >&2
      exit 2
      ;;
  esac
fi

install_all
if [ "$ROUTES_ON" = yes ]; then
  # Before the build and the start of the application: a routes command that fails must not cost either. The output is
  # checked by the tool (the one copy of the parsing); the status of the command is checked here.
  ROUTES_DIR="$(mktemp -d)"
  trap cleanup EXIT
  routes_status=0
  ui_app_root_in sh -c "$UI_RN_ROUTES" > "$ROUTES_DIR/routes.txt" || routes_status=$?
  if [ "$routes_status" -ne 0 ]; then
    echo "ui-rn-a11y: the routes command exited with status $routes_status" >&2
    exit 1
  fi
  node "$TOOL" check-routes --routes "$ROUTES_DIR/routes.txt"
fi
if [ "$ELEMENTS" = yes ]; then
  UI_RN_JOB_LABEL=ui-rn-a11y sh "$SHOTS_JOB" require
  ui_app_root_in_eval "$BUILD"
  ui_app_root_publish
fi
if [ "$SCREENS" -gt 0 ]; then
  start_app
  wait_for_app
fi
# UI-RNA-19: a harness that passes everything turns the job red here, before any result is trusted.
# UI-RNA-61: a self-test or a scan ended by a signal gets one line; the job keeps no results, so no store is built.
ui_run_watch ui-rn-a11y node "$TOOL" self-test
ui_run_ended
ui_run_return
if [ "$ROUTES_ON" = yes ]; then
  # shellcheck disable=SC2086  # scan_args is empty or the one word --release
  ui_run_watch ui-rn-a11y node "$TOOL" scan --elements "$OUT/elements.txt" --out "$OUT" --routes "$ROUTES_DIR/routes.txt" $scan_args
else
  # shellcheck disable=SC2086  # scan_args is empty or the one word --release
  ui_run_watch ui-rn-a11y node "$TOOL" scan --elements "$OUT/elements.txt" --out "$OUT" $scan_args
fi
ui_run_ended
ui_run_return
