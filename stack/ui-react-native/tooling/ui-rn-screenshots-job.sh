#!/bin/sh
# ui-rn-screenshots-job.sh — the body of the two react-native-web screenshot CI jobs (ci/ui-rn-screenshots.yml;
# facts UI-RN-22, UI-RN-25, UI-RN-26). Written once here so the merge-request job and the release job cannot drift
# apart, and so a run can be reproduced by hand.
#
#   sh ui-rn-screenshots-job.sh mr     the elements of the merge request: select --target
#                                      origin/$CI_MERGE_REQUEST_TARGET_BRANCH_NAME
#   sh ui-rn-screenshots-job.sh full   the whole palette: select --full
#
# select runs first and costs seconds; when it prints "skipped (no affected element)" the script ends with exit 0
# before it installs, builds Storybook or starts a browser. Otherwise: install the pinned Playwright, Storybook and
# react-native-web, write the sample stories (ui-rn-samples.cjs), build Storybook with $UI_RN_STORYBOOK_BUILD
# (default below), run compare. No emulator is involved. Everything lands in ui-rn-screenshots/ (the job's
# artifact): the element list, the proposed baselines (<ID>/<state>.png), the story images and the difference images.
# Exit: the exit status of select or compare (0 clean, 1 findings, 2 bad config or usage).
#
# POSIX sh only (BusyBox-safe). The versions are those of the table in ../README.md.
set -eu

PLAYWRIGHT_VERSION=1.64.1
STORYBOOK_VERSION=10.6.5
REACT_NATIVE_WEB_VERSION=0.21.4

OUT=ui-rn-screenshots
TOOL=.claude/stack/ui-react-native/tooling/ui-rn-screenshots.cjs
SAMPLES=.claude/stack/ui-react-native/tooling/ui-rn-samples.cjs
BUILD="${UI_RN_STORYBOOK_BUILD:-npx storybook build -o storybook-static}"

mode="${1:-}"
case "$mode" in
  mr)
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
    ;;
  full)
    select_args="--full"
    ;;
  *)
    echo "usage: sh ui-rn-screenshots-job.sh mr|full" >&2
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

# The project's own dependencies first (the Storybook framework builder, React Native), then the pinned tools on top.
if [ -f package-lock.json ]; then
  npm ci --no-audit --no-fund
elif [ -f package.json ]; then
  npm install --no-audit --no-fund
fi
npm install --no-save --no-audit --no-fund "playwright@$PLAYWRIGHT_VERSION" "storybook@$STORYBOOK_VERSION" "react-native-web@$REACT_NATIVE_WEB_VERSION"
node "$SAMPLES"
eval "$BUILD"
node "$TOOL" compare --elements "$OUT/elements.txt" --out "$OUT"
