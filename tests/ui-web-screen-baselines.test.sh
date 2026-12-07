#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the screen and layout baselines of `stack/ui-web/tooling/ui-web-screenshots.cjs` (agent-core Task #1266; facts UI-WEB-281 to
# UI-WEB-291 and the facts they edit): the optional key `screenWidths` of `.claude/ui-web.json`; `select` (a screen or a layout is selected by its own
# files, by an element of the run it uses directly or through a block, by its layout and by the config; every one in a full run); `compare` of the
# state stories of screens and layouts, whole page, at each configured width against `design/baselines/<state>@<width>.png`, with the browser-free
# renderer of tests/lib/fake-renderer.cjs. The cases live in tests/lib/ui-web-screen-baselines-cases.cjs; the real page shot is
# tests/ui-web-screen-baselines-browser.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH; no network. Git identity is set inline on every commit.
#
# Usage: sh tests/ui-web-screen-baselines.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-screenshots.cjs" ] || { echo "ERROR: ui-web-screenshots.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-screen-baselines-cases.cjs"
