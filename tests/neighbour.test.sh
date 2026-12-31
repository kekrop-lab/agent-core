#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/neighbour.cjs: list, ask and start against a stub
# `claude` on PATH. At the repository root, outside every vendored layer.
# The cases are in tests/lib/neighbour-cases.cjs. Self-contained: no network,
# no real claude. Needs node.
#
# Usage: sh tests/neighbour.test.sh
# Exit: 0 and a single OK line on a clean run; otherwise each failed case.
#
# Docs facts (docs/tooling/neighbours.md) checked here:
#   TOOL-NBR-1 TOOL-NBR-2 TOOL-NBR-3 TOOL-NBR-4 TOOL-NBR-5 TOOL-NBR-6
#   TOOL-NBR-7 TOOL-NBR-8 TOOL-NBR-9 TOOL-NBR-10 TOOL-NBR-11 TOOL-NBR-12
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec node "$SCRIPT_DIR/lib/neighbour-cases.cjs"
