#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the subagent row mod, tooling/mods/agent-row/ (facts TOOL-ROW-1..30): the row logic imported by node,
# and the hooks module driven with a fake engine. Cases live in tests/lib/agent-row-mod-cases.cjs. That the engine
# itself accepts the mod is not proved here: that needs `claude plugin validate`, which CI does not carry.
#
# Lives at the repository ROOT, outside every vendored layer; listed in scripts/ci-test-groups/core.list. Needs sh and
# node on PATH; no network.
#
# Usage: sh tests/agent-row-mod.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

OUT="$(node "$SCRIPT_DIR/lib/agent-row-mod-cases.cjs" "$REPO_ROOT" 2>&1)" && RC=0 || RC=$?
if [ "$RC" -ne 0 ]; then
  echo "$OUT"
  echo "FAIL: agent-row-mod.test.sh"
  exit 1
fi
echo "OK: agent-row-mod.test.sh -- $OUT (TOOL-ROW-1, TOOL-ROW-3, TOOL-ROW-4, TOOL-ROW-5, TOOL-ROW-6, TOOL-ROW-7, TOOL-ROW-8, TOOL-ROW-9, TOOL-ROW-10, TOOL-ROW-11, TOOL-ROW-12, TOOL-ROW-13, TOOL-ROW-14, TOOL-ROW-15, TOOL-ROW-16, TOOL-ROW-17, TOOL-ROW-18, TOOL-ROW-19, TOOL-ROW-20, TOOL-ROW-21, TOOL-ROW-22, TOOL-ROW-23, TOOL-ROW-24, TOOL-ROW-25, TOOL-ROW-26, TOOL-ROW-28, TOOL-ROW-29, TOOL-ROW-30)"
