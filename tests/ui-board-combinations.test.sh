#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the combinations on the board (stack/ui/tooling/ui-board.cjs; agent-core Task #1261; facts UI-BRD-86 to UI-BRD-89 in
# docs/ui/board-combinations.md and the facts they extend: UI-BRD-7, UI-BRD-10, UI-BRD-24, UI-BRD-25, UI-BRD-26, UI-BRD-80): the board is RUN over a
# stand-in Storybook index with the headless browser replaced by tests/lib/ui-board-browser-stub.cjs, on the fixture project of the combination
# stories (tests/lib/combination-world.cjs). A web element lists after its states one button per combination its stories name (by token, in byte
# order, two writings of one set one button, an undeclared or empty name or a set of one name not listed), previews it by its first story, and shows
# its sample composed as the screenshot job composes it as the second view; a refused composition is one line with the reason of the composer and no
# failure; a board with no combination story is written as before; an incremental build is the full build. The cases live in
# tests/lib/ui-board-combination-cases.cjs. The page in a real browser is tests/ui-board-combinations-browser.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh, node and git on PATH; no network, no browser.
#
# Usage: sh tests/ui-board-combinations.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-board.cjs" ] || { echo "ERROR: ui-board.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-board-combination-cases.cjs"
