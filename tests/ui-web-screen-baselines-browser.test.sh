#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the screen shot of the REAL screenshot renderer of stack/ui-web (agent-core Task #1266; facts UI-WEB-281, UI-WEB-282, UI-WEB-283):
# tooling/ui-web-renderer.cjs `screenStory` with its real browser (Playwright's Chromium) on synthetic static pages that stand for a built Storybook:
# the state story of a screen and of a layout shot whole page in a window of a given width, the window restored to the viewport for the next call, and
# no image for a story that is no screen state story. No fake of Playwright. The Storybook build is NOT run here. The cases live in
# tests/lib/ui-web-screen-baselines-browser-cases.cjs. The same comparison without a browser is tests/ui-web-screen-baselines.test.sh.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job
# `tests-playwright` in the Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1.
# Anywhere else, without Playwright and a browser, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-web-screen-baselines-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-renderer.cjs" ] || { echo "ERROR: ui-web-renderer.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-screen-baselines-browser-cases.cjs"
