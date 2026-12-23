#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the REAL accessibility gate of stack/ui-react-native (agent-core Task #1006; facts UI-RNA-11 to UI-RNA-14,
# UI-RNA-17, UI-RNA-18, UI-RNA-19): tooling/ui-rn-a11y.cjs with its real browser (Playwright's Chromium), axe-core and
# @axe-core/playwright, on pages the test serves itself: the self-test, and `scan` over a synthetic static page that stands for
# a built Storybook (written the way react-native-web renders: data-testid, role, aria-label) and over served screens (a dialog
# that closes on Escape, a radio group, elements the walk must not demand, a scrolled page, a missing page, a key press step,
# a story that fails to render, an application that does not answer). No fake of Playwright or of axe. The Storybook build is
# NOT run here. The cases live in tests/lib/ui-rn-a11y-browser-cases.cjs; the other real-browser cases of the gate are the
# tests/ui-rn-a11y-<topic>-browser.test.sh files, the browser-free ones tests/ui-rn-a11y.test.sh.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`
# in the Playwright image of the README table of the layer, with UI_RN_A11Y_REQUIRE_BROWSER=1. Anywhere else, without
# Playwright, a browser and @axe-core/playwright, it prints one SKIP line and exits 0. It performs no bootstrap install.
#
# Usage: sh tests/ui-rn-a11y-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-react-native/tooling/ui-rn-a11y.cjs" ] || { echo "ERROR: ui-rn-a11y.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-rn-a11y-browser-cases.cjs"
