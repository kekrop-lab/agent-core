#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the board generator of stack/ui (stack/ui/tooling/ui-board.cjs; agent-core Tasks #1179, #1198; facts UI-BRD-1 to UI-BRD-3
# and UI-BRD-5 to UI-BRD-16, UI-BRD-32, UI-BRD-33 in docs/ui/board.md). The cases live in tests/lib/ui-board-cases.cjs and run the script on a fixture
# project of ten entities in neutral names (tests/lib/ui-board-fixture.cjs), for the web and for React Native: the tree, the
# states of an entity, "built from" and "used in", a screen inside its layout (the slot marker rules), the refusals of --out, a
# broken entity that still exits 0, the React Native states as frames onto the stories of a stand-in Storybook index, the
# `stories` command, and two builds that are byte-identical. No browser is needed: a state is a frame onto the copied sample.
# The two CI jobs of the board are tests/ui-board-ci.test.sh; the page script in a real browser is tests/ui-board-browser.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-board.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-board.cjs" ] || { echo "ERROR: ui-board.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-board-cases.cjs"
