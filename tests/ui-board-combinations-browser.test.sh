#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the page of a web element with a combination in a real browser (agent-core Task #1261; facts UI-BRD-7, UI-BRD-35, UI-BRD-80, UI-BRD-87,
# UI-BRD-88): stack/ui/tooling/ui-board.cjs builds the board over a stand-in Storybook index, and the page is opened in Playwright's Chromium over http
# and from file://. Choosing the combination shows its panel alone; the width switch keeps it selected and sets the width of both its frames (the story
# and the composed sample); the composed sample is rendered from its own page, with its stylesheet found through the base of the page, and its frame is as
# high as its content. No fake of Playwright. The cases live in tests/lib/ui-board-combination-browser-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright` in the
# Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright and a browser, it
# prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-board-combinations-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-board.cjs" ] || { echo "ERROR: ui-board.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-board-combination-browser-cases.cjs"
