#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for how `stack/ui/tooling/ui-linkage.cjs` reads an import or export whose name is a string (agent-core Task #1490; fact UI-LNK-13).
# The cases live in tests/lib/ui-linkage-quoted-names-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list). Needs
# sh and node on PATH; no network.
#
# Usage: sh tests/ui-linkage-quoted-names.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-linkage-quoted-names-cases.cjs"
