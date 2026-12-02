#!/bin/sh
# ui-web-screenshots-job.sh — the body of the two screenshot CI jobs (ci/ui-web-screenshots.yml; facts
# UI-WEB-32..35). Written once here so the merge-request job and the release job cannot drift apart, and
# so a run can be reproduced by hand.
#
#   sh ui-web-screenshots-job.sh mr     the elements of the merge request: select --target
#                                       origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME
#   sh ui-web-screenshots-job.sh full   the whole palette: select --full, compare --release
#   sh ui-web-screenshots-job.sh push   the whole palette on a push to the default branch: select --full, compare
#                                       without --release (UI-WEB-67)
#   sh ui-web-screenshots-job.sh auto   mr on a merge request pipeline ($CI_PIPELINE_SOURCE is merge_request_event),
#                                       push on any other
#   sh ui-web-screenshots-job.sh install   only the dependency install below, in the current directory (for tests)
#   sh ui-web-screenshots-job.sh preflight only the image/package version check below (UI-WEB-49, UI-WEB-50)
#   sh ui-web-screenshots-job.sh reuse     only the check that storybook-static/index.json, the build another job published, is here
#                                          (the board job of the default branch, UI-BRD-50); exit 2 naming it when it is not
#
# mr, full and push run the preflight first: the Playwright version in the tag of the job image (CI_JOB_IMAGE, else
# UI_WEB_IMAGE) must equal PLAYWRIGHT_VERSION; a mismatch or an unreadable tag is exit 2, before anything else.
#
# select runs first and costs seconds; when it prints "skipped (no affected element)" the script ends
# with exit 0 before it installs, builds Storybook or starts a browser. Otherwise: install the consumer's
# dependencies with the tool of its one lockfile (package-lock.json, pnpm-lock.yaml or yarn.lock; two or none
# is exit 2) or with the whole command of $UI_WEB_INSTALL when set, build Storybook with the command resolved below
# (UI-WEB-33), run compare. The pinned Playwright, pnpm and Yarn are in the job image (UI-WEB-44); Storybook is the
# consumer's own dependency, and a tree without it is exit 2 before the build. Nothing but the consumer's lockfile
# install runs.
# Everything lands in ui-web-screenshots/ (the job's artifact): the element list, the proposed baselines
# (<ID>/<state>.png), the story images and the difference images.
# Exit: the exit status of select or compare (0 clean, 1 findings, 2 bad config or usage).
#
# The install step is shared with the accessibility jobs (ui-web-a11y-job.sh runs the `install` mode, UI-WA-5):
# UI_WEB_JOB_LABEL is the prefix of its refusals. It is not a setting for a consumer.
#
# POSIX sh only (BusyBox-safe). The Playwright version is the one of the table in ../README.md.
set -eu

PLAYWRIGHT_VERSION=1.64.1

LABEL="${UI_WEB_JOB_LABEL:-ui-web-screenshots}"
OUT=ui-web-screenshots
TOOL=.claude/stack/ui-web/tooling/ui-web-screenshots.cjs
# The Storybook build command (UI-WEB-33): the consumer's non-empty UI_WEB_STORYBOOK_BUILD as written; else, when
# the layer stack/angular is vendored, its script that builds through the Angular builder; else the bare command.
# The fragment sets no default of its own, so an empty or unset variable falls through to the next rule.
if [ -n "${UI_WEB_STORYBOOK_BUILD:-}" ]; then
  BUILD="$UI_WEB_STORYBOOK_BUILD"
elif [ -d .claude/stack/angular ]; then
  BUILD="sh .claude/stack/angular/tooling/angular-storybook-build.sh"
else
  BUILD="npx storybook build -o storybook-static"
fi

# The Playwright image/package version check is the shared script of stack/ui, the one copy of the tag parsing
# (UI-WEB-49, UI-WEB-50, UI-RN-54): the image is read from CI_JOB_IMAGE, else UI_WEB_IMAGE. The lines carry the job label, so the
# board job, which runs this mode alone, prints its own name.
preflight() {
  sh .claude/stack/ui/tooling/ui-playwright-preflight.sh "$LABEL" "$PLAYWRIGHT_VERSION" CI_JOB_IMAGE UI_WEB_IMAGE || exit 2
}

# The project's own dependencies (the Storybook framework builder), with the package manager the lockfile names
# (UI-WEB-42). Nothing else is installed: Playwright, pnpm and Yarn come with the image (UI-WEB-44).
install_dependencies() {
  found=""
  for lock in package-lock.json pnpm-lock.yaml yarn.lock; do
    if [ -f "$lock" ]; then
      found="$found $lock"
    fi
  done
  # shellcheck disable=SC2086  # found is a word list of file names without blanks
  set -- $found
  if [ -n "${UI_WEB_INSTALL:-}" ]; then
    # The whole command is the consumer's: no lockfile is required, so neither refusal applies (UI-WEB-43).
    eval "$UI_WEB_INSTALL"
    return 0
  fi
  # Never an unlocked install: two lockfiles do not say which tree is the real one, none (a package.json alone
  # included) has nothing to freeze.
  if [ "$#" -gt 1 ]; then
    echo "$LABEL: more than one lockfile in the repository root ($*); keep one, or set UI_WEB_INSTALL to the whole install command" >&2
    exit 2
  fi
  if [ "$#" -eq 0 ]; then
    echo "$LABEL: no lockfile in the repository root (looked for package-lock.json, pnpm-lock.yaml, yarn.lock); commit one, or set UI_WEB_INSTALL to the whole install command" >&2
    exit 2
  fi
  case "$1" in
    package-lock.json)
      npm ci --no-audit --no-fund
      ;;
    pnpm-lock.yaml)
      # pnpm and Yarn are in the image at the recorded versions (UI-WEB-43).
      pnpm install --frozen-lockfile
      ;;
    yarn.lock)
      yarn install --frozen-lockfile
      ;;
  esac
}

# The consumer's own Storybook (UI-WEB-44): the image carries none, so a tree without the package is a refusal
# before the build, naming it. A workspace keeps it in the root node_modules, where the job runs.
require_storybook() {
  if [ ! -f node_modules/storybook/package.json ]; then
    echo "$LABEL: the package storybook is missing from the installed dependencies; add it to the project's dependencies (the image carries no Storybook)" >&2
    exit 2
  fi
}

mode="${1:-}"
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
    # Only the dependency install, in the current directory; the tests of the layer run it with stand-ins for the
    # package managers.
    install_dependencies
    exit 0
    ;;
  preflight)
    preflight
    exit 0
    ;;
  build)
    # Only the Storybook build with the command resolved above; the accessibility jobs run it (UI-WEB-33).
    require_storybook
    eval "$BUILD"
    exit 0
    ;;
  reuse)
    # The board job of the default branch takes the Storybook build of the screenshot job as an artifact and builds none of its own
    # (UI-BRD-50). A build that is not there is a failure that names it: the job never falls back to a Storybook build of its own, which
    # would hide a missing artifact behind the minutes the reuse exists to save.
    # The marker of the screenshot job (UI-WEB-129) says no build was expected: one line naming its reason, exit 0, and the board step of the
    # job is skipped by the same file (ci/ui-web-board.yml). The marker is read before the build, so it never hides a build that is missing.
    if [ -f ui-web-screenshots/no-storybook.txt ]; then
      echo "$LABEL: no board built: $(head -n 1 ui-web-screenshots/no-storybook.txt)"
      exit 0
    fi
    if [ ! -f storybook-static/index.json ]; then
      echo "$LABEL: the Storybook build of ui-web-screenshots is missing (no storybook-static/index.json among the artifacts of that job); its Storybook build failed or it ran none, so this job has nothing to take and builds no Storybook of its own on the default branch" >&2
      exit 2
    fi
    exit 0
    ;;
  mr)
    preflight
    branch="${CI_MERGE_REQUEST_TARGET_BRANCH_NAME:-}"
    if [ -z "$branch" ]; then
      echo "ui-web-screenshots: CI_MERGE_REQUEST_TARGET_BRANCH_NAME is not set; the mr mode runs on a merge request pipeline only" >&2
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
    # The default-branch push (UI-WEB-67): the whole palette like the release run, but not strict about a debt line,
    # as on a merge request; a later release checkpoint is where a debt line turns red.
    preflight
    select_args="--full"
    compare_args=""
    ;;
  *)
    echo "usage: sh ui-web-screenshots-job.sh mr|full|push|auto|install|preflight|build|reuse" >&2
    exit 2
    ;;
esac

# The artifacts of the job list storybook-static/ (UI-WEB-128), and only the push to the default branch publishes it: every other mode removes the
# build when the job ends, whatever the outcome, so the listed path matches nothing there.
if [ "$mode" != push ]; then
  trap 'rm -rf storybook-static' EXIT
fi
mkdir -p "$OUT"
# shellcheck disable=SC2086  # select_args is two words on purpose
node "$TOOL" select $select_args > "$OUT/elements.txt"
cat "$OUT/elements.txt"
if grep -q '^ui-web-screenshots: skipped' "$OUT/elements.txt"; then
  # On the default branch the board job of the pipeline takes the Storybook build of this job; with no element to compare there is none,
  # and the marker tells it that this is expected (UI-WEB-129). Only the push mode writes it: no other pipeline has a board that takes a build.
  if [ "$mode" = push ]; then
    printf '%s\n' "no Storybook was built: no element needs comparing (the select step printed: $(head -n 1 "$OUT/elements.txt"))" > "$OUT/no-storybook.txt"
  fi
  exit 0
fi

install_dependencies
require_storybook
eval "$BUILD"
# shellcheck disable=SC2086  # compare_args is empty or the one word --release
node "$TOOL" compare --elements "$OUT/elements.txt" --out "$OUT" $compare_args
