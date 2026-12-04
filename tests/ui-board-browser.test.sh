#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the page script of the board of stack/ui (agent-core Task #1198; facts UI-BRD-6, UI-BRD-7, UI-BRD-32, UI-BRD-33, UI-BRD-35): a
# board built by tooling/ui-board.cjs from the fixture project of tests/ui-board.test.sh plus thirty further base elements, opened in
# Playwright's real Chromium, served over http and from file://. The tree keeps its scroll offset when entries are opened one after
# another and starts at the top without a kept offset, it stays in view while the page scrolls, a state is chosen with no page
# scroll, the width switch sets the width of the frame and keeps the state, and a frame is, over http and from file://, as high as its content with no
# scrollbar of its own. No fake of Playwright. The structure of the generated HTML is tests/ui-board.test.sh; the cases live in
# tests/lib/ui-board-browser-cases.cjs; the UI-BRD-32 race of a page left before the scroll event of the tree is delivered, in tests/lib/ui-board-offset-race-cases.cjs, run after them.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`
# in the Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without
# Playwright and a browser, it prints one SKIP line and exits 0. It performs no bootstrap install.
#
# Usage: sh tests/ui-board-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-board.cjs" ] || { echo "ERROR: ui-board.cjs not found" >&2; exit 1; }

node "$SCRIPT_DIR/lib/ui-board-browser-cases.cjs"
exec node "$SCRIPT_DIR/lib/ui-board-offset-race-cases.cjs"
