#!/bin/sh
# ui-rn-board-job.sh — the body of the CI job ui-react-native-board (ci/ui-rn-board.yml; facts UI-BRD-18, UI-BRD-21), so that a
# run can be reproduced by hand from the repository root:
#   1. the dependency install of the screenshot job, with the refusals of its script (two lockfiles or none is exit 2; the
#      whole command of $UI_RN_INSTALL replaces them);
#   2. the check of the consumer's own Storybook and react-native-web (exit 2 naming the package before the build);
#   3. ui-rn-samples.cjs, which writes the stories of the samples, and `ui-board.cjs stories`, which writes the stories of the
#      screens inside their layouts;
#   4. the Storybook build, $UI_RN_STORYBOOK_BUILD (default below), into storybook-static;
#   5. `ui-board.cjs build --storybook storybook-static --build-time $CI_PIPELINE_CREATED_AT`, which writes the board into ui-board/ (the
#      job's artifact); ui-source-maps.cjs then takes the source maps out of ui-board/storybook/ when the config says so; a pipeline of CI always sets the variable (UI-BRD-74), and a run by hand without it takes the clock.
# Exit: the first step that fails decides; 0 the board is written, 2 a refusal of the install, of the check or of the board.
#
# POSIX sh only (BusyBox-safe). The install and the check are the shared steps of the screenshot script, so they cannot drift
# apart: UI_RN_JOB_LABEL is the prefix of their refusals. With .claude/project-layout.json naming an `appRoot` the Storybook
# build runs in that folder and ends in storybook-static of the repository root, like the install of the shared step (UI-ROOT-33).
set -eu

# shellcheck disable=SC1091  # sourced from the layer folder next to this one
. "$(dirname "$0")/../../ui/tooling/ui-app-root.sh"

SHOTS_JOB=.claude/stack/ui-react-native/tooling/ui-rn-screenshots-job.sh
SAMPLES=.claude/stack/ui-react-native/tooling/ui-rn-samples.cjs
BOARD=.claude/stack/ui/tooling/ui-board.cjs
BUILD="${UI_RN_STORYBOOK_BUILD:-npx storybook build -o storybook-static}"

UI_RN_JOB_LABEL=ui-rn-board sh "$SHOTS_JOB" install
UI_RN_JOB_LABEL=ui-rn-board sh "$SHOTS_JOB" require
node "$SAMPLES"
node "$BOARD" stories
ui_app_root_in_eval "$BUILD"
ui_app_root_publish
# The creation time of the pipeline, so every board of one pipeline shows one time and a rerun shows the time of the pipeline (UI-BRD-74). The
# option is left out only when the variable is unset, which a CI pipeline never is: a run by hand is the one that reaches that case.
node "$BOARD" build --storybook storybook-static ${CI_PIPELINE_CREATED_AT:+--build-time "$CI_PIPELINE_CREATED_AT"}
# The stored copy of the build loses its source maps when .claude/ui-react-native.json says so (UI-RN-79).
node .claude/stack/ui/tooling/ui-source-maps.cjs --config .claude/ui-react-native.json --label "${CI_JOB_NAME:-ui-react-native-board}" ui-board/storybook
