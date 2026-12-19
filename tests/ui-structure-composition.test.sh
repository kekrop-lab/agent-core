#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the composition parser of stack/ui (stack/ui/tooling/ui-composition.cjs; agent-core Task #1178; facts
# UI-SCK-1..6, UI-SCK-18 and UI-SCK-32 in docs/ui/structure-composition.md). The cases live in
# tests/lib/ui-structure-composition-cases.cjs: the entry of each entity with its lists uses, slots, foreign and
# unreadable; the Angular adapter (inline template and templateUrl, elements against comments, interpolation, attribute
# values and control flow, selectors, slot, containers); the React Native text-scan adapter (comments, strings and JSX
# text, the import of a name through a relative path, an alias and a barrel, containers, the fragment, a scan that cannot
# end); a root of both platforms. The checks built on the parser are tests/ui-structure.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-structure-composition.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-composition.cjs" ] || { echo "ERROR: ui-composition.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-structure-composition-cases.cjs"
