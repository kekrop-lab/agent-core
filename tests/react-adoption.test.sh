#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the adoption surface of `stack/react` (agent-core Task #1403; facts UI-RCT-1, UI-RCT-34, UI-RCT-60 to UI-RCT-68):
# the Storybook main configuration template, the preview and build command taken from stack/ui-web, the README steps and the
# places that list the layers. The cases live in tests/lib/react-adoption-cases.cjs. A real `storybook build` and a real
# bootstrap are not run here (the latter is tests/react-e2e.test.sh).
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs node on PATH; no network, no npm package.
#
# Usage: sh tests/react-adoption.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/react/README.md" ] || { echo "ERROR: stack/react/README.md not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/react-adoption-cases.cjs"
