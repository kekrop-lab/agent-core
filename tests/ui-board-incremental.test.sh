#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the incremental story lookup of the board of stack/ui (stack/ui/tooling/ui-board.cjs with --story-cache, and
# ui-board-story-cache.cjs; agent-core Task #1213; facts UI-BRD-51 to UI-BRD-54 in docs/ui/board-incremental.md, and UI-BRD-24 as it reads with a
# cache). The cases live in tests/lib/ui-board-incremental-cases.cjs and run the script on fixture projects that are real git repositories made in
# a scratch directory, over a stand-in Storybook index and a stand-in for the headless browser whose log names every story the board opened:
# the output of the incremental build is compared byte for byte with the output of a full build for a changed, a removed, an added, an
# uncommitted and an untracked story; every cache that cannot be trusted and every change to what all stories depend on is a full lookup; a git
# that fails is exit 2. No real browser, no network. The CI wiring of the default-branch board is tests/ui-board-ci.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH.
#
# Usage: sh tests/ui-board-incremental.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-board.cjs" ] || { echo "ERROR: ui-board.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-board-incremental-cases.cjs"
