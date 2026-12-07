#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the loading of the frames of the board in a real browser (agent-core Task #1271; facts UI-BRD-99, UI-BRD-100, UI-BRD-101, UI-BRD-102):
# stack/ui/tooling/ui-board.cjs builds the board with --changes over the git fixture of tests/lib/ui-board-changes-world.cjs, with stand-in
# Storybooks whose story page counts its own loads in the page that holds it. A frame of a hidden state or of a section out of view has no src and
# keeps its size; showing it loads it once; switching away and back, scrolling away and back and the width switch never load it a second time;
# the before and the after frame of one state of the changes page start together; two builds of the same tree are byte-identical.
# No fake of Playwright. The cases live in tests/lib/ui-board-frames-browser-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright` in the
# Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright and a browser, it
# prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-board-frames-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-board.cjs" ] || { echo "ERROR: ui-board.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-board-frames-browser-cases.cjs"
