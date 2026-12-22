#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the shared tool configurations of the web layer when the application lies in a subfolder (agent-core Task #1381, Issue #1379;
# fact UI-ROOT-8): the stylelint config of stack/ui-web and the Prettier config of stack/ui are run by the REAL stylelint and the REAL Prettier from a
# package in app/ that extends them through ../.claude/..., started in the repository root and in app/. Both runs give the result of the
# same project laid out in the repository root, and that project gives findings, so equal is never equally empty. The cases live in
# tests/lib/ui-app-root-web-tools-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the group tests-playwright (scripts/ci-test-groups/playwright.list), on the
# layer image that carries stylelint and Prettier (installed when the image is built, never by the job). It FAILS, never skips, when either is missing.
#
# Usage: sh tests/ui-app-root-web-tools.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/stylelint.config.cjs" ] || { echo "ERROR: stylelint.config.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-app-root-web-tools-cases.cjs"
