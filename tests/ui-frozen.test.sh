#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle without a browser for a page that freezes after it has opened (UI-LAY-18 to UI-LAY-20), in the accessibility scan and in
# the screenshot compare of stack/ui-web and stack/ui-react-native. The real browser is tests/ui-frozen-browser.test.sh.
# CI: the test group `core`; node only.
#
# Usage: sh tests/ui-frozen.test.sh   (bash works too)
# Exit: 0 and a single OK line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-frozen-cases.cjs"
