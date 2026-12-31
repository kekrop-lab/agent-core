#!/bin/sh
# ui-rn-screenshots-job.sh — the body of the two react-native-web screenshot CI jobs (ci/ui-rn-screenshots.yml;
# facts UI-RN-22, UI-RN-25, UI-RN-26). Written once here so the merge-request job and the release job cannot drift
# apart, and so a run can be reproduced by hand.
#
#   sh ui-rn-screenshots-job.sh mr     the elements of the merge request: select --target
#                                      origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME
#   sh ui-rn-screenshots-job.sh full   the whole palette: select --full, compare --release
#   sh ui-rn-screenshots-job.sh push   the whole palette on a push to the default branch: select --full, compare
#                                      without --release (UI-RN-25, CI-FP-3)
#   sh ui-rn-screenshots-job.sh auto   mr on a merge request pipeline ($CI_PIPELINE_SOURCE is merge_request_event),
#                                      push on any other
#   sh ui-rn-screenshots-job.sh install   only the dependency install below, in the current directory (for tests)
#   sh ui-rn-screenshots-job.sh require   only the check of the consumer's Storybook and react-native-web (UI-RN-50)
#   sh ui-rn-screenshots-job.sh preflight only the image/package version check below (UI-RN-52, UI-RN-53)
#
# mr, full and push run the preflight first: the Playwright version in the tag of the job image (CI_JOB_IMAGE, else
# UI_RN_IMAGE) must equal PLAYWRIGHT_VERSION; a mismatch or an unreadable tag is exit 2, before anything else. The
# check itself is the shared script of stack/ui (UI-RN-54); the accessibility jobs run this mode first (UI-RNA-10).
#
# select runs first and costs seconds; when it prints "skipped (no affected element)" the script ends with exit 0
# before it installs, builds Storybook or starts a browser. Otherwise: install the consumer's dependencies with the tool
# of its one lockfile (package-lock.json, pnpm-lock.yaml or yarn.lock; two or none is exit 2) or with the whole command of
# $UI_RN_INSTALL when set, and nothing else (the pinned Playwright, pnpm and Yarn are in the job image; Storybook and
# react-native-web are the consumer's own dependencies, and a tree without one is exit 2 before the build, UI-RN-50),
# write the sample stories (ui-rn-samples.cjs), build Storybook with $UI_RN_STORYBOOK_BUILD
# (default below), run compare. Everything lands in ui-rn-screenshots/ (the job's
# artifact): the element list, the proposed baselines (<ID>/<state>.png), the story images and the difference images.
# Exit: the exit status of select or compare (0 clean, 1 findings, 2 bad config or usage).
#
# The install step is shared with the accessibility jobs (ui-rn-a11y-job.sh runs the `install` mode, UI-RNA-8, UI-RNA-20):
# UI_RN_JOB_LABEL is the prefix of its refusals. It is not a setting for a consumer.
#
# The application root (UI-ROOT-30..37): with .claude/project-layout.json naming an `appRoot`, the lockfile lookup, the install,
# the Storybook build and the whole commands of UI_RN_INSTALL and UI_RN_STORYBOOK_BUILD run in that folder, and the build
# is moved to storybook-static of the repository root; every other command and every path the job writes stay in the
# repository root. Without the file nothing differs.
#
# POSIX sh only (BusyBox-safe). The Playwright version is the one of the table in ../README.md.
set -eu

# Sourced first: ui-app-root.sh changes the directory, and $0 may be relative to the one the job started in.
# shellcheck disable=SC1091
. "$(dirname "$0")/../../ui/tooling/ui-run-ended.sh"
# shellcheck disable=SC1091  # sourced from the layer folder next to this one
. "$(dirname "$0")/../../ui/tooling/ui-app-root.sh"

PLAYWRIGHT_VERSION=1.64.1

LABEL="${UI_RN_JOB_LABEL:-ui-rn-screenshots}"
OUT=ui-rn-screenshots
TOOL=.claude/stack/ui-react-native/tooling/ui-rn-screenshots.cjs
SAMPLES=.claude/stack/ui-react-native/tooling/ui-rn-samples.cjs
BUILD="${UI_RN_STORYBOOK_BUILD:-npx storybook build -o storybook-static}"

# The Playwright image/package version check is the shared script of stack/ui, the one copy of the tag parsing
# (UI-RN-54): the image is read from CI_JOB_IMAGE, else UI_RN_IMAGE.
preflight() {
  sh .claude/stack/ui/tooling/ui-playwright-preflight.sh ui-rn-screenshots "$PLAYWRIGHT_VERSION" CI_JOB_IMAGE UI_RN_IMAGE || exit 2
}

# The project's own dependencies (the Storybook framework builder, React Native), with the package manager the lockfile
# names (UI-RN-48). Nothing else is installed: Playwright and both package managers come with the image (UI-RN-49, UI-RN-50).
install_dependencies() {
  found=""
  for lock in package-lock.json pnpm-lock.yaml yarn.lock; do
    if [ -f "$ui_app_root_prefix$lock" ]; then
      found="$found $lock"
    fi
  done
  # shellcheck disable=SC2086  # found is a word list of file names without blanks
  set -- $found
  if [ -n "${UI_RN_INSTALL:-}" ]; then
    # The whole command is the consumer's: no lockfile is required, so neither refusal applies (UI-RN-49).
    ui_app_root_in_eval "$UI_RN_INSTALL"
    return 0
  fi
  # Never an unlocked install: two lockfiles do not say which tree is the real one, none (a package.json alone
  # included) has nothing to freeze.
  if [ "$#" -gt 1 ]; then
    echo "$LABEL: more than one lockfile in $ui_app_root_where ($*); keep one, or set UI_RN_INSTALL to the whole install command" >&2
    exit 2
  fi
  if [ "$#" -eq 0 ]; then
    echo "$LABEL: no lockfile in $ui_app_root_where (looked for package-lock.json, pnpm-lock.yaml, yarn.lock); commit one, or set UI_RN_INSTALL to the whole install command" >&2
    exit 2
  fi
  case "$1" in
    package-lock.json)
      ui_app_root_in npm ci --no-audit --no-fund
      ;;
    pnpm-lock.yaml)
      # pnpm and Yarn are in the image at the recorded versions (UI-RN-49).
      ui_app_root_in pnpm install --frozen-lockfile
      ;;
    yarn.lock)
      ui_app_root_in yarn install --frozen-lockfile
      ;;
  esac
}

# The consumer's own Storybook and react-native-web (UI-RN-50): the image carries neither, so a tree without one is a
# refusal before the build, naming the package.
require_consumer_packages() {
  for pkg in storybook react-native-web; do
    if [ ! -f "${ui_app_root_prefix}node_modules/$pkg/package.json" ]; then
      echo "$LABEL: the package $pkg is missing from the installed dependencies; add it to the project's dependencies (the image carries no $pkg)" >&2
      exit 2
    fi
  done
}

mode="${1:-}"
# `auto` is the mode of the merge-request job: it runs on two kinds of pipeline, and the mode follows the pipeline
# (UI-RN-25). A merge request pipeline runs `mr`; the push to the default branch runs `push`.
if [ "$mode" = auto ]; then
  if [ "${CI_PIPELINE_SOURCE:-}" = merge_request_event ]; then
    mode=mr
  else
    mode=push
  fi
fi
case "$mode" in
  install)
    # Only the dependency install, in the current directory; the tests of the layer run it with stand-ins for the
    # package managers.
    install_dependencies
    exit 0
    ;;
  preflight)
    preflight
    exit 0
    ;;
  require)
    # Only the check of the consumer's own Storybook and react-native-web; the accessibility jobs run it before their build.
    require_consumer_packages
    exit 0
    ;;
  mr)
    preflight
    branch="${CI_MERGE_REQUEST_TARGET_BRANCH_NAME:-}"
    if [ -z "$branch" ]; then
      echo "ui-rn-screenshots: CI_MERGE_REQUEST_TARGET_BRANCH_NAME is not set; the mr mode runs on a merge request pipeline only" >&2
      exit 1
    fi
    # The three-dot diff of ui-affected.cjs needs the merge base, so a shallow clone is completed first.
    # A run that selected too little would be the one failure that must not happen: if the history or the
    # target cannot be fetched, the job fails here.
    if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
      git fetch --quiet --unshallow origin
    fi
    git fetch --quiet origin "+refs/heads/$branch:refs/remotes/origin/$branch"
    select_args="--target origin/$branch"
    compare_args=""
    ;;
  full)
    preflight
    select_args="--full"
    # The release run is strict about a DEBT-MISMATCH (UI-WEB-34): the flag is the only way compare learns it.
    compare_args="--release"
    ;;
  push)
    # The default-branch push (UI-RN-25): the whole palette like the release run, but not strict about a debt line,
    # as on a merge request; a later release checkpoint is where a debt line turns red.
    preflight
    select_args="--full"
    compare_args=""
    ;;
  *)
    echo "usage: sh ui-rn-screenshots-job.sh mr|full|push|auto|install|preflight|require" >&2
    exit 2
    ;;
esac

mkdir -p "$OUT"
# shellcheck disable=SC2086  # select_args is two words on purpose
node "$TOOL" select $select_args > "$OUT/elements.txt"
cat "$OUT/elements.txt"
if grep -q '^ui-rn-screenshots: skipped' "$OUT/elements.txt"; then
  exit 0
fi

install_dependencies
require_consumer_packages
node "$SAMPLES"
ui_app_root_in_eval "$BUILD"
ui_app_root_publish
# shellcheck disable=SC2086  # compare_args is empty or the one word --release
ui_run_watch ui-rn-screenshots node "$TOOL" compare --elements "$OUT/elements.txt" --out "$OUT" $compare_args
# UI-RN-80: the line only; the job keeps nothing.
ui_run_ended
ui_run_return
