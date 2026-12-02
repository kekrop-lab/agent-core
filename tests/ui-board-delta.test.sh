#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the release delta of the board generator of stack/ui (stack/ui/tooling/ui-board.cjs and ui-board-delta.cjs; agent-core Task #1208;
# facts UI-BRD-38 to UI-BRD-47 in docs/ui/board.md, and UI-BRD-1, UI-BRD-3, UI-BRD-5, UI-BRD-16 as they read with the marks and the build time).
# The cases live in tests/lib/ui-board-delta-cases.cjs and run the script on fixture projects that are real git repositories made in a
# scratch directory (tests/lib/ui-board-fixture.cjs, for the web and for React Native): the previous release tag and the marks new, changed
# and removed, no tag, a tag on the built commit, a root below the top of the work tree, no git work tree, a git that fails (exit 2), a shallow
# clone that lacks the tag (fetched) and one whose fetch fails, the build time, and byte-identical builds of one tree, time and history.
# No browser is needed; the ordinary cases of the board are tests/ui-board.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH; no network (the clones are of a local repository).
#
# Usage: sh tests/ui-board-delta.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-board.cjs" ] || { echo "ERROR: ui-board.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-board-delta-cases.cjs"
