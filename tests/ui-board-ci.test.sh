#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the CI jobs of the board (agent-core Tasks #1179 and #1211; facts UI-BRD-17, UI-BRD-18, UI-BRD-20, UI-BRD-21 and UI-BRD-70 to UI-BRD-76 in
# docs/ui/board.md and docs/ui/board-ci.md, with CI-FP-1 to CI-FP-4): `ui-web-board` and `ui-web-board-release` of stack/ui-web, `ui-react-native-board` and `ui-react-native-board-release` of stack/ui-react-native. The cases live
# in tests/lib/ui-board-ci-cases.cjs: the shape of each job, its rules evaluated against simulated pipelines (a merge request that
# changes an input or not, the push to the default branch, a React Native tree, the consumer's hook), the artifact with `expose_as`, the
# input list of the React Native job held equal to the screenshot job's, and the body of the React Native job RUN in a fixture project
# with stand-ins for the package managers and the Storybook build. The board script itself is tests/ui-board.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-board-ci.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/ci/ui-web-board.yml" ] || { echo "ERROR: ui-web-board.yml not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-board-ci-cases.cjs"
