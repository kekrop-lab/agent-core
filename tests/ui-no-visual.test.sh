#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for a state with no visual, `noVisual: true` (agent-core Task #1394; facts UI-PAL-34..39, UI-LNK-33, UI-LNK-34,
# UI-WEB-567..571, UI-WA-67, UI-WA-68) in every reader of the states: the palette reader, the server's passport guard,
# ui-linkage, the estimate, the class-ownership check, the React Native sample generator, the embed command, the
# screenshot comparison and the accessibility scan of the web layer (with the browser-free renderer and a stub driver),
# the board, and the palette and Designer texts. A zero-size root is the fake renderer's colour `zero`; the real capture
# is judged by tests/ui-browser-zero-size.test.sh. The cases live in tests/lib/ui-no-visual-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH; no network.
#
# Usage: sh tests/ui-no-visual.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-entities.cjs" ] || { echo "ERROR: ui-entities.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-no-visual-cases.cjs"
