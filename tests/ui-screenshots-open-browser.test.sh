#!/bin/sh
# ---------------------------------------------------------------------------
# Real-browser oracle for a story that does not open in time in the screenshot compare (UI-LAY-15, UI-LAY-16, UI-WEB-685,
# UI-RN-77), web and React Native. The cases without a browser are with those of the compare (ui-web-screenshots, ui-rn-screenshots).
# CI-only: the test group `playwright`, job `tests-playwright`; elsewhere, without a browser, one SKIP line and exit 0.
#
# Usage: sh tests/ui-screenshots-open-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-screenshots-core.cjs" ] || { echo "ERROR: ui-screenshots-core.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-screenshots-open-browser-cases.cjs"
