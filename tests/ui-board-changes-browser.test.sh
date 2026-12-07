#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the changes page of the board in a real browser (agent-core Task #1267; facts UI-BRD-90, UI-BRD-92, UI-BRD-93, UI-BRD-96, UI-BRD-97):
# stack/ui/tooling/ui-board.cjs builds the board with --changes over a git fixture whose branch changes one element, with two stand-in Storybooks (the
# default branch's and the merge request's), and the page is opened in Playwright's Chromium over http and from file://. The page lists the changed element
# and every screen and layout that uses it; each state has a before frame and an after frame that render their own build for the story of the state; a state
# that is not in the before build shows the one line instead of its before frame; the width switch of an entity sets the width of the before and the after frame
# of every state of it together. No fake of Playwright. The cases live in tests/lib/ui-board-changes-browser-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright` in the
# Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright and a browser, it
# prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-board-changes-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-board.cjs" ] || { echo "ERROR: ui-board.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-board-changes-browser-cases.cjs"
