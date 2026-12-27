#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the structure checks of stack/ui (stack/ui/tooling/ui-structure.cjs and the job fragment
# stack/ui/ci/ui-structure.yml; agent-core Task #1178; facts UI-SCK-7..16, UI-SCK-19, UI-SCK-30..33 and UI-SCK-46..48 in
# docs/ui/structure-checks.md). The cases live in tests/lib/ui-structure-cases.cjs and run the script the way the
# CI job does, against a fixture project of tests/lib/ui-structure-fixture.cjs for the Angular adapter and again for
# the React Native adapter: per check (base-palette, composition, nested-screen, built-from, design-first,
# release-design, template and entity, the block composition) one fixture that passes and one that fails with the exact
# finding lines; the release checkpoint with both outcomes of the roots (a screen with code reaching an entity with no
# code fails, a screen with no code is listed and passes); the finding format, the exit codes and the usage errors; the
# job rules (--release on the three release checkpoint pipelines only). The parser is tests/ui-structure-composition.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-structure.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-structure.cjs" ] || { echo "ERROR: ui-structure.cjs not found" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/ci/ui-structure.yml" ] || { echo "ERROR: ui-structure.yml not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-structure-cases.cjs"
