#!/bin/sh
# ---------------------------------------------------------------------------
# Real-browser oracle for stack/ui-react-native/tooling/ui-rn-a11y.cjs (UI-RNA-17, UI-WA-47, UI-WA-48): the settle wait of a screen.
# CI-only: the test group `playwright`, job `tests-playwright`; elsewhere, without a browser, one SKIP line and exit 0.
#
# Usage: sh tests/ui-rn-a11y-settle-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-react-native/tooling/ui-rn-a11y.cjs" ] || { echo "ERROR: ui-rn-a11y.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-rn-a11y-settle-browser-cases.cjs"
