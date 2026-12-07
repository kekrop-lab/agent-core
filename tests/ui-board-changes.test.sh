#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the changes page of the board (stack/ui/tooling/ui-board.cjs build --changes and ui-board-changes.cjs; agent-core Task #1267; facts UI-BRD-90 to
# UI-BRD-94, UI-BRD-96, UI-BRD-97, and UI-BRD-5, UI-BRD-16, UI-BRD-42 as they read with the page). The cases live in tests/lib/ui-board-changes-cases.cjs and run the
# script on a fixture project that is a real git repository made in a scratch directory (tests/lib/ui-board-changes-world.cjs): one element changes on a branch, and
# the page lists it and every screen and layout that uses it (a screen through a block, the screens of a layout), each state as a before frame and an after frame,
# the width switch of each entity, a missing before as one line per state or for the build, a merge request that changes nothing visible, a full run, and the exit 2
# causes. The browser of the story lookup is the stub of tests/lib/ui-board-browser-stub.cjs; the page in a real browser is tests/ui-board-changes-browser.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH;
# no network, no browser.
#
# Usage: sh tests/ui-board-changes.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-board.cjs" ] || { echo "ERROR: ui-board.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-board-changes-cases.cjs"
