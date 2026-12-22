#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the composition adapters of the platform layers (agent-core Task #1391; facts UI-SCK-34 to UI-SCK-45 in
# docs/ui/structure-adapters.md, angular-composition.md and react-native-composition.md). The cases live in
# tests/lib/ui-composition-adapters-cases.cjs: scratch projects that vendor stack/ui with or without platform layers.
# Covered: the manifest key `compositionAdapter` and a third layer with no edit in stack/ui, the adapter contract, two
# adapters of one file ending, every broken manifest or module, the refusal of ui-structure.cjs with no adapter and the
# list in its message, the board and the screen selection with no adapter, and a JSX file that no adapter reads.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-composition-adapters.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-composition.cjs" ] || { echo "ERROR: ui-composition.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-composition-adapters-cases.cjs"
