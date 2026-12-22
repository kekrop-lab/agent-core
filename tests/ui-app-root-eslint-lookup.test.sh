#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the package lookup of the boundaries configs when the application lies in a subfolder (agent-core Task #1403; fact UI-ROOT-8):
# stack/angular and stack/react tooling/eslint.boundaries.mjs, imported from the consumer's .claude/, find their plugins in app/node_modules.
# Stand-in packages: no ESLint is needed, and a real plugin above the temporary directory is a failure, never a skip. The findings through
# the real ESLint are tests/ui-app-root-eslint.test.sh. The cases live in tests/lib/ui-app-root-eslint-lookup-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the group tests-core (scripts/ci-test-groups/core.list), whose
# image holds Node and no npm package. Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-app-root-eslint-lookup.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-app-root-eslint-lookup-cases.cjs"
