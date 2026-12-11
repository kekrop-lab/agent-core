#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the capture of stack/ui-web without a full-page shot (agent-core Task #1295; fact UI-WEB-28): the real screenshot renderer and
# the real ui-web-shot.cjs with a real Chromium on a page whose popover is anchor-positioned with `position-try-fallbacks`. A full-page
# capture passes through a 1x1 window, where the popover takes its fallback side and may keep it; the same sources then gave different
# images. The oracle forces that round trip on any `fullPage` capture (tests/lib/ui-web-fullpage-roundtrip.cjs) and reads the PNG: the
# popover must be on the primary side of its anchor. Red on a capture that passes `fullPage`. The cases live in
# tests/lib/ui-web-capture-no-fullpage-browser-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`,
# with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright and a browser, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-web-capture-no-fullpage-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-renderer.cjs" ] || { echo "ERROR: ui-web-renderer.cjs not found" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-shot.cjs" ] || { echo "ERROR: ui-web-shot.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-capture-no-fullpage-browser-cases.cjs"
