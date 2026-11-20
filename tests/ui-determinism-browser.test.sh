#!/bin/sh
# ---------------------------------------------------------------------------
# Browser oracle for the determinism module (agent-core Task #1105; facts UI-WEB-90, UI-WEB-91): a REAL Chromium opens a page the
# test serves itself, which loads stack/ui/tooling/ui-determinism.js in its head. Under automation an element with a CSS animation
# and one with a transition have no running animation at the first paint; with navigator.webdriver overridden to false by an init
# script the same page runs the animation and the transition. No fake of Playwright. The cases live in
# tests/lib/ui-determinism-browser-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`
# in the Playwright image of the README table of the layer, with UI_WEB_A11Y_REQUIRE_BROWSER=1 (the one variable that job sets
# for "a missing browser is a failure"). Anywhere else, without Playwright and a browser, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-determinism-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-determinism.js" ] || { echo "ERROR: ui-determinism.js not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-determinism-browser-cases.cjs"
