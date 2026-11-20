#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the determinism module of the stack/ui layer (agent-core Task #1105; facts UI-WEB-89, UI-WEB-90, UI-WEB-91, UI-WEB-92):
# stack/ui/tooling/ui-determinism.js holds the rules text once and ui-browser.cjs uses it (no second copy anywhere in the
# repository), the module inserts its <style> only when navigator.webdriver is true and does so while it is evaluated, and every
# shipped Storybook preview template whose jobs capture through ui-browser.cjs imports it. Node core only, no browser: the module
# runs in a vm context with a fake document. The real-browser half is tests/ui-determinism-browser.test.sh (CI-only).
# The cases live in tests/lib/ui-determinism-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list).
#
# Usage: sh tests/ui-determinism.test.sh   (bash works too)
# Exit: 0 and a single OK line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-determinism.js" ] || { echo "ERROR: ui-determinism.js not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-determinism-cases.cjs"
