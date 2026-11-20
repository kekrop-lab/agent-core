#!/bin/sh
# ---------------------------------------------------------------------------
# Regression oracle for fact UI-WEB-28 (agent-core Task #1106): the capture of the real sample path (tooling/ui-web-renderer.cjs
# through stack/ui/tooling/ui-browser.cjs, Playwright's Chromium, the DEFAULT launch) of a segmented control with rounded pill
# segments in an `overflow:hidden` rounded container is byte-identical over 30 fresh browser launches. Without the launch
# switches of ui-browser.cjs the anti-aliasing of rounded edges differed between launches in some CI jobs. The cases live in
# tests/lib/ui-browser-render-determinism-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`
# with UI_WEB_A11Y_REQUIRE_BROWSER=1. Anywhere else, without Playwright and a browser, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-browser-render-determinism.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-renderer.cjs" ] || { echo "ERROR: ui-web-renderer.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-browser-render-determinism-cases.cjs"
