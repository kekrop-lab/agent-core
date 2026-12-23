#!/bin/sh
# ---------------------------------------------------------------------------
# Real-browser oracle for stack/ui-web/tooling/ui-web-a11y.cjs (UI-WA-60..65, UI-WA-75): the modal stories and the dialog screens.
# CI-only: the test group `playwright`, job `tests-playwright`; elsewhere, without a browser, one SKIP line and exit 0.
#
# Usage: sh tests/ui-web-a11y-modal-browser.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-a11y.cjs" ] || { echo "ERROR: ui-web-a11y.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-a11y-topic-browser-cases.cjs" web modal
