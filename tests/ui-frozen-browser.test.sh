#!/bin/sh
# ---------------------------------------------------------------------------
# Real-browser oracle for a page that freezes after it has opened (UI-LAY-18, UI-LAY-19), in the accessibility scan and in the
# screenshot compare of stack/ui-web and stack/ui-react-native. The cases without a browser are tests/ui-frozen.test.sh.
# CI-only: the test group `playwright`, job `tests-playwright`; elsewhere, without a browser, one SKIP line and exit 0.
#
# Usage: sh tests/ui-frozen-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-frozen-browser-cases.cjs"
