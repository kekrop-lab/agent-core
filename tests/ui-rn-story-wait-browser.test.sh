#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the wait of a story after sb-show-main in the React Native layer (agent-core Task #1281; facts UI-RN-74, UI-RN-75, UI-WA-55,
# UI-WA-56, UI-RNA-56): the real screenshot renderer of stack/ui-react-native and the real accessibility gate of that layer (the story
# scan of the shared core), each with a real Chromium on a synthetic static Storybook. A story drawn on later turns is captured and scanned
# only once still (the same result every time); a page that never goes quiet, or whose render phase never completes or ends in an error, is a
# browser error naming the story; an element story whose container stays empty is still NO-ROOT; the scan of a story that fails these
# waits is a failed run. Red on a story path that settles right after sb-show-main. The cases live in
# tests/lib/ui-rn-story-wait-browser-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`,
# with UI_RN_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright, a browser and @axe-core/playwright, it prints one SKIP line and
# exits 0.
#
# Usage: sh tests/ui-rn-story-wait-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-react-native/tooling/ui-rn-renderer.cjs" ] || { echo "ERROR: ui-rn-renderer.cjs not found" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-react-native/tooling/ui-rn-a11y.cjs" ] || { echo "ERROR: ui-rn-a11y.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-rn-story-wait-browser-cases.cjs"
