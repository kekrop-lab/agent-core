#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for core/commands/neighbour.md, the /neighbour command: the file says
# each rule of talking to a neighbouring project, names only commands and
# options tooling/neighbour.cjs has, the Architect's texts point to it and the
# drift guard lists it. That a real bootstrap vendors it is checked by
# tests/bootstrap-output-style.test.sh. At the repository root, outside every
# vendored layer. Needs node.
#
# Usage: sh tests/neighbour-command.test.sh
# Exit: 0 and a single OK line on a clean run; otherwise each failed case.
#
# Docs facts (docs/process/neighbour-talk.md) checked here:
#   PROC-PLATFORM-11 PROC-PLATFORM-12 PROC-PLATFORM-13 PROC-PLATFORM-14
#   PROC-PLATFORM-15 PROC-PLATFORM-16
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
exec node "$SCRIPT_DIR/lib/neighbour-command-cases.cjs"
