#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for a story or screen state that does not open in time in the accessibility scan (facts UI-LAY-15..17, UI-WA-111,
# UI-WA-112, UI-RNA-58, UI-RNA-59): stack/ui ui-a11y-core.cjs and ui-open.cjs against a stub driver and a stand-in for the
# browser. The cases live in tests/lib/ui-a11y-open-cases.cjs; the real browser is tests/ui-a11y-open-browser.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by scripts/ci-test-groups/core.list. Needs sh, node
# and git on PATH; no network.
#
# Usage: sh tests/ui-a11y-open.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-open.cjs" ] || { echo "ERROR: ui-open.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-a11y-open-cases.cjs"
