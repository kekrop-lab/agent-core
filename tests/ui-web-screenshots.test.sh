#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for `stack/ui-web/tooling/ui-web-screenshots.cjs` and its PNG reader (agent-core Task #931; facts
# UI-WEB-15, UI-WEB-18, UI-WEB-25..38): `select` (which elements a run covers: the elements of the affected
# components from ui-affected.cjs plus the elements whose own files changed, `--full`, the skipped line on an
# empty set, the refusal of a config that would screenshot too little) run against throwaway git repositories,
# and `compare` (samples, baselines and stories; the findings in byte order, the proposed baselines, story
# images and difference images written to --out only, never into the baselines directory) run with the
# browser-free renderer of tests/lib/fake-renderer.cjs and small PNG files decoded with Node core zlib. The
# PNG writer of the cases is independent of the decoder it judges. The cases live in
# tests/lib/ui-web-screenshots-cases.cjs; the real browser was run against the script by hand.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH; no network. Git identity is set inline
# on every commit (no global config is read or written).
#
# Usage: sh tests/ui-web-screenshots.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-screenshots.cjs" ] || { echo "ERROR: ui-web-screenshots.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-screenshots-cases.cjs"
