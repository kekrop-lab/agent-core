#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the structure checker of `stack/react` (agent-core Task #1402; facts UI-RCT-23 to UI-RCT-28, UI-RCT-34,
# UI-RCT-35, UI-RCT-40 to UI-RCT-50, UI-RCT-54, UI-RCT-55): a clean tree prints the OK line alone, each rule is reported
# on a violating fixture as one exact line, a bad argument exits 2, and the findings are the same with the application in
# the repository root and below `appRoot`. The cases live in tests/lib/ui-react-structure-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs node on PATH; no network, no npm package.
#
# Usage: sh tests/ui-react-structure.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/react/tooling/react-structure.mjs" ] || { echo "ERROR: react-structure.mjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-react-structure-cases.cjs"
