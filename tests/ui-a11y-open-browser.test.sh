#!/bin/sh
# ---------------------------------------------------------------------------
# Real-browser oracle for a story and a screen that do not open in time in the accessibility scan (UI-LAY-15, UI-LAY-16,
# UI-WA-111, UI-WA-112). The cases without a browser are tests/ui-a11y-open.test.sh.
# CI-only: the test group `playwright`, job `tests-playwright`; elsewhere, without a browser, one SKIP line and exit 0.
#
# Usage: sh tests/ui-a11y-open-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-open.cjs" ] || { echo "ERROR: ui-open.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-a11y-open-browser-cases.cjs"
