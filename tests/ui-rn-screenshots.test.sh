#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for `stack/ui-react-native/tooling/ui-rn-screenshots.cjs` (agent-core Task #932; facts UI-RN-16,
# UI-RN-18..23, UI-RN-34, UI-RN-66, UI-RN-67, UI-SCB-1..3): `select` (which elements a run covers: the elements of the affected components
# from ui-affected.cjs plus the elements whose own files changed, `--full`, the skipped line on an empty set, the
# refusal of a config that would screenshot too little, a changed file in the design/ subfolder of an element, a baseline included, or a changed config)
# run against throwaway git repositories, and `compare` (samples, baselines and stories; the findings
# in byte order, the proposed baselines, story images and difference images written to --out only, never into the
# design/baselines folder of an entity, which `--out` may not lie in) run with the browser-free renderer of
# tests/lib/fake-rn-renderer.cjs; also the generated sample stories and the one renderer seam. The comparison engine
# and the PNG reader are shared from stack/ui and judged by tests/ui-web-screenshots.test.sh. The cases live in
# tests/lib/ui-rn-screenshots-cases.cjs; the real browser was not available to this suite.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH; no network. Git identity is set inline on every
# commit (no global config is read or written).
#
# Usage: sh tests/ui-rn-screenshots.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-react-native/tooling/ui-rn-screenshots.cjs" ] || { echo "ERROR: ui-rn-screenshots.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-rn-screenshots-cases.cjs"
