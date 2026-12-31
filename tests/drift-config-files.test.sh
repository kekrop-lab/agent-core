#!/bin/sh
# ---------------------------------------------------------------------------
# Class oracle (Task #1493): every `.claude/*.json` file a vendored script reads as configuration is project-owned
# for tooling/instructions-drift.sh, vendored, or declared by a layer. The cases, the derivation of the list and
# its exceptions are in tests/lib/drift-config-files-cases.cjs.
#
# Docs facts: TOOL-TEST-17 (`.claude/weakened-tests.json` is project-owned), VEN-PFILE-8.
#
# Lives at the repository root, outside every vendored layer. Needs node, git and GNU sha256sum; no network.
# Usage: sh tests/drift-config-files.test.sh
#        GUARD=<path> sh tests/drift-config-files.test.sh   (run a mutated guard copy)
# Exit: 0 and a single OK line on a clean run; the first failed assertion, non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec node "$SCRIPT_DIR/lib/drift-config-files-cases.cjs"
