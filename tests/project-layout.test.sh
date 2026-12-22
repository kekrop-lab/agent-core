#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the shared layout reader tooling/project-layout.cjs (the TOOL-ROOT facts of docs/tooling/app-root.md):
# the accepted and refused values of `appRoot`, the error of a bad file, the directory check, the pair of directories
# returned from the repository root, from the application root and from any other folder of the work tree, the
# search ceiling at the first `.git`, and the one shared require path. The cases live in tests/lib/project-layout-cases.cjs
# and run against throwaway directory trees under the OS temp directory.
#
# The drift-guard half is tests/project-layout-drift.test.sh and the bootstrap half is tests/bootstrap-app-root.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/project-layout.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../tooling/project-layout.cjs" ] || { echo "ERROR: tooling/project-layout.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/project-layout-cases.cjs"
