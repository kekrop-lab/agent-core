#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the kept results of the web accessibility job (stack/ui-web/tooling/ui-web-a11y-cache.cjs, the keys of ui-web-shot-key.cjs for it,
# ui-web-a11y-screens.cjs and ui-web-a11y-job.sh; agent-core Task #1454; facts UI-WA-97 to UI-WA-110). The cases live in
# tests/lib/ui-web-a11y-store-cases.cjs: the modules and the real scan engine RUN on projects in scratch git repositories, against a stub
# browser driver. The same with a real browser is tests/ui-web-a11y-store-browser.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list). Needs
# sh, node and git on PATH; no network.
#
# Usage: sh tests/ui-web-a11y-store.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-a11y-cache.cjs" ] || { echo "ERROR: ui-web-a11y-cache.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-a11y-store-cases.cjs"
