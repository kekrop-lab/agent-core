#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the key against what a REAL page loads, and for a kept picture of the REAL renderer (stack/ui-web/tooling; agent-core
# Task #1453; facts UI-WEB-633, UI-WEB-644). The cases live in tests/lib/ui-web-shot-loaded-browser-cases.cjs, with Playwright and
# its Chromium.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright` in the
# Playwright image of the README table of the layer. Anywhere else, without Playwright and a browser, it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-web-shot-loaded-browser.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-shot-cache.cjs" ] || { echo "ERROR: ui-web-shot-cache.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-shot-loaded-browser-cases.cjs"
