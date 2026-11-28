#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the shared entity discovery of stack/ui (stack/ui/tooling/ui-entities.cjs; agent-core Task #1175;
# facts UI-ENT-1..6 in docs/ui/entities.md, UI-STR-15, UI-STR-16, UI-STR-17 and UI-STP-2 in docs/ui/structure.md and
# structure-passport.md). The cases live in tests/lib/ui-entities-cases.cjs: the entities found by their design
# subfolder with a passport, the level and group of the five path shapes, the entry of each level with its resolved
# contract and resolved extends, the five problem codes (malformed, level-mismatch, cross-level-extends,
# extends-missing, extends-cycle), an extends across levels refused, the level of the passport against the level of
# the path, and a root that holds a directory of the old layout failing with the error that names the migration
# section, never with an empty result. The tools built on the module are covered by their own tests
# (ui-linkage-*, ui-affected, ui-estimate, ui-designer-hook, mcp-gitlab-ui-stale-close).
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-entities.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-entities.cjs" ] || { echo "ERROR: ui-entities.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-entities-cases.cjs"
