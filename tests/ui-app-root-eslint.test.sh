#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the shared ESLint configurations of the UI layers when the application lies in a subfolder (agent-core Task #1381, Issue #1379;
# fact UI-ROOT-8): the React Native config (stack/ui-react-native/tooling/eslint.config.cjs) and the Angular boundaries config
# (stack/angular/tooling/eslint.boundaries.mjs, with the cycle rule) are run by the REAL ESLint from a package in app/ that extends them
# through ../.claude/..., started in the repository root and in app/. Both runs report what the same project laid out in the repository root
# reports, and that project reports findings, so equal is never equally empty. The boundaries configs of Angular and React imported from .claude/ are
# run here too; that their plugins are found in app/node_modules is judged by tests/ui-app-root-eslint-lookup.test.sh (group tests-core), since this
# image holds them above every directory. The cases live in tests/lib/ui-app-root-eslint-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the group tests-eslint (scripts/ci-test-groups/eslint.list), whose image
# carries eslint, the TypeScript parser and eslint-plugin-boundaries and whose variables turn a missing package into a failure
# (UI_RN_LINT_DEPS, UI_RN_LINT_REQUIRE, UI_ANGULAR_LINT_REQUIRE). Anywhere else the part that needs a missing package prints one SKIP note.
#
# Usage: sh tests/ui-app-root-eslint.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-react-native/tooling/eslint.config.cjs" ] || { echo "ERROR: eslint.config.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-app-root-eslint-cases.cjs"
