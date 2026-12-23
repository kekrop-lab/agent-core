#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the REAL accessibility gate of stack/ui-web (agent-core Task #1005; facts UI-WA-6..13, UI-WA-19, UI-WA-20,
# UI-WA-22): tooling/ui-web-a11y.cjs with its real browser (Playwright's Chromium), axe-core and @axe-core/playwright, on pages
# the test serves itself: the self-test, and `scan` over a synthetic static page that stands for a built Storybook and over
# served screens (a dialog that closes on Escape, a radio group, elements the walk must not demand, a scrolled page, a missing
# page, a key press step, named states and setup scripts, an application that does not answer, a painted focus ring). No fake
# of Playwright or of axe. The Storybook build is NOT run here. The cases live in tests/lib/ui-web-a11y-browser-cases.cjs; the
# other real-browser cases of the gate are the tests/ui-web-a11y-<topic>-browser.test.sh files, the browser-free ones
# tests/ui-web-a11y.test.sh.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`
# in the Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without
# Playwright, a browser and @axe-core/playwright, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-web-a11y-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-a11y.cjs" ] || { echo "ERROR: ui-web-a11y.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-a11y-browser-cases.cjs"
