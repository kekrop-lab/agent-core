#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the ESLint boundaries config and the cycle rule of stack/angular (agent-core Task #991; facts UI-ANG-5,
# UI-ANG-26..30): the REAL eslint and eslint-plugin-boundaries run the shipped config
# (stack/angular/tooling/eslint.boundaries.mjs and angular-no-cycle.mjs) over fixture projects written into a scratch
# directory. Each forbidden import of the layers, the entry of a feature and the wiring of adapters is reported with its
# rule name; a feature-to-feature deep import and a feature cycle are reported; a palette group cycle is reported while a
# one-way import between two palette groups passes; a clean project passes; the paths option moves the layers. The README
# table of versions and the install line of the CI job are held equal. The cases live in
# tests/lib/ui-angular-boundaries-cases.cjs.
#
# The linter cases need the two npm packages next to the repository root, which no test image carries: they run in the CI
# job tests-eslint (scripts/ci-test-groups/eslint.list), which installs the README versions and sets
# UI_ANGULAR_LINT_REQUIRE=1 so that a missing package is a failure. Anywhere else the linter part prints one SKIP line
# and the file exits 0 (the static cases still run).
#
# Usage: sh tests/ui-angular-boundaries.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/angular/tooling/eslint.boundaries.mjs" ] || { echo "ERROR: eslint.boundaries.mjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-angular-boundaries-cases.cjs"
