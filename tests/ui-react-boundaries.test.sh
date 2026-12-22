#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the ESLint boundaries config and the cycle rule of stack/react (agent-core Task #1402; facts UI-RCT-35 to
# UI-RCT-39, UI-RCT-54): the REAL eslint and eslint-plugin-boundaries run stack/react/tooling/eslint.boundaries.mjs over
# fixture projects written into a scratch directory. The cases live in tests/lib/ui-react-boundaries-cases.cjs.
#
# The linter cases need the npm packages next to the repository root: they run in the CI job tests-eslint
# (scripts/ci-test-groups/eslint.list), which sets UI_ANGULAR_LINT_REQUIRE=1 so that a missing package is a failure.
# Anywhere else the linter part prints one SKIP line and the file exits 0 (the static cases still run).
#
# Usage: sh tests/ui-react-boundaries.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/react/tooling/eslint.boundaries.mjs" ] || { echo "ERROR: eslint.boundaries.mjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-react-boundaries-cases.cjs"
