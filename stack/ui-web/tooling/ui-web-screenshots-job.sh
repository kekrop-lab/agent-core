#!/bin/sh
# ui-web-screenshots-job.sh — the body of the two screenshot CI jobs (ci/ui-web-screenshots.yml; facts
# UI-WEB-32..35). Written once here so the merge-request job and the release job cannot drift apart, and
# so a run can be reproduced by hand.
#
#   sh ui-web-screenshots-job.sh mr     the elements of the merge request: select --target
#                                       origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME
#   sh ui-web-screenshots-job.sh full   the whole palette: select --full
#   sh ui-web-screenshots-job.sh install   only the install step below, in the current directory (for tests)
#
# select runs first and costs seconds; when it prints "skipped (no affected element)" the script ends
# with exit 0 before it installs, builds Storybook or starts a browser. Otherwise: install the consumer's
# dependencies with the tool of its one lockfile (package-lock.json, pnpm-lock.yaml or yarn.lock; two or none
# is exit 2) or with the whole command of $UI_WEB_INSTALL when set, then the pinned Playwright and Storybook
# with the same tool, build Storybook with $UI_WEB_STORYBOOK_BUILD (default below), run compare.
# Everything lands in ui-web-screenshots/ (the job's artifact): the element list, the proposed baselines
# (<ID>/<state>.png), the story images and the difference images.
# Exit: the exit status of select or compare (0 clean, 1 findings, 2 bad config or usage).
#
# POSIX sh only (BusyBox-safe). The versions are those of the table in ../README.md.
set -eu

PLAYWRIGHT_VERSION=1.64.1
STORYBOOK_VERSION=10.6.5
PNPM_VERSION=12.16.1
YARN_VERSION=1.22.22

OUT=ui-web-screenshots
TOOL=.claude/stack/ui-web/tooling/ui-web-screenshots.cjs
BUILD="${UI_WEB_STORYBOOK_BUILD:-npx storybook build -o storybook-static}"

# The project's own dependencies first (the Storybook framework builder), then the pinned tools on top, both with
# the package manager the lockfile names (UI-WEB-42, UI-WEB-44). PM is the one that wrote the dependency tree.
install_dependencies() {
  found=""
  for lock in package-lock.json pnpm-lock.yaml yarn.lock; do
    if [ -f "$lock" ]; then
      found="$found $lock"
    fi
  done
  # shellcheck disable=SC2086  # found is a word list of file names without blanks
  set -- $found
  PM=npm
  if [ -n "${UI_WEB_INSTALL:-}" ]; then
    # The whole command is the consumer's: no lockfile is required, so neither refusal applies, and no package
    # manager is installed for it (UI-WEB-43, UI-WEB-45). The pinned tools still go on with the manager of the one lockfile, so
    # an override never writes npm into a pnpm or Yarn tree; this lookup is quiet and never refuses.
    if [ "$#" -eq 1 ]; then
      case "$1" in
        pnpm-lock.yaml) PM=pnpm ;;
        yarn.lock) PM=yarn ;;
      esac
    fi
    eval "$UI_WEB_INSTALL"
    return 0
  fi
  # Never an unlocked install: two lockfiles do not say which tree is the real one, none (a package.json alone
  # included) has nothing to freeze.
  if [ "$#" -gt 1 ]; then
    echo "ui-web-screenshots: more than one lockfile in the repository root ($*); keep one, or set UI_WEB_INSTALL to the whole install command" >&2
    exit 2
  fi
  if [ "$#" -eq 0 ]; then
    echo "ui-web-screenshots: no lockfile in the repository root (looked for package-lock.json, pnpm-lock.yaml, yarn.lock); commit one, or set UI_WEB_INSTALL to the whole install command" >&2
    exit 2
  fi
  case "$1" in
    package-lock.json)
      npm ci --no-audit --no-fund
      ;;
    pnpm-lock.yaml)
      PM=pnpm
      # The exact recorded version, never latest; npm is the one of the CI image's Node.
      npm install --global --no-audit --no-fund "pnpm@$PNPM_VERSION"
      pnpm install --frozen-lockfile
      ;;
    yarn.lock)
      PM=yarn
      npm install --global --no-audit --no-fund "yarn@$YARN_VERSION"
      yarn install --frozen-lockfile
      ;;
  esac
}

# pnpm add and yarn add rewrite package.json and the lockfile of this disposable checkout; nothing commits them.
install_pinned() {
  case "$PM" in
    pnpm)
      # -w is needed at a workspace root, where a plain add refuses; outside a workspace pnpm refuses -w.
      if [ -f pnpm-workspace.yaml ]; then
        pnpm add -D -w "playwright@$PLAYWRIGHT_VERSION" "storybook@$STORYBOOK_VERSION"
      else
        pnpm add -D "playwright@$PLAYWRIGHT_VERSION" "storybook@$STORYBOOK_VERSION"
      fi
      ;;
    # -W is accepted in a workspace and in a plain project alike.
    yarn) yarn add -D -W "playwright@$PLAYWRIGHT_VERSION" "storybook@$STORYBOOK_VERSION" ;;
    *) npm install --no-save --no-audit --no-fund "playwright@$PLAYWRIGHT_VERSION" "storybook@$STORYBOOK_VERSION" ;;
  esac
}

install_all() {
  install_dependencies
  install_pinned
}

mode="${1:-}"
case "$mode" in
  install)
    # Only the install step, in the current directory; the tests of the layer run it with stand-ins for the
    # package managers.
    install_all
    exit 0
    ;;
  mr)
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
    ;;
  full)
    select_args="--full"
    ;;
  *)
    echo "usage: sh ui-web-screenshots-job.sh mr|full|install" >&2
    exit 2
    ;;
esac

mkdir -p "$OUT"
# shellcheck disable=SC2086  # select_args is two words on purpose
node "$TOOL" select $select_args > "$OUT/elements.txt"
cat "$OUT/elements.txt"
if grep -q '^ui-web-screenshots: skipped' "$OUT/elements.txt"; then
  exit 0
fi

install_all
eval "$BUILD"
node "$TOOL" compare --elements "$OUT/elements.txt" --out "$OUT"
