#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the shared Prettier config and the .prettierignore template of the two TypeScript UI layers (agent-core
# Task #1147; facts UI-FMT-1, UI-FMT-2, UI-FMT-10): tooling/prettier.config.cjs of stack/ui sets a print width of 120 and single
# quotes, gives the HTML files under a `src` directory the Angular parser and sets nothing else; the template
# tooling/prettierignore.txt lists the generated, binary and vendored paths and formats of a design subfolder only its stylesheet. Prettier-free: the config is a module, the
# template is text. What Prettier does with them is tests/ui-format-prettier.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-format.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts checked here: UI-FMT-1, UI-FMT-2, UI-FMT-8, UI-FMT-9, UI-FMT-10
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/prettier.config.cjs" ] || { echo "ERROR: stack/ui/tooling/prettier.config.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-format-cases.cjs"
