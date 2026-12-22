#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the CI fragments of the four UI layers and the application root (docs/ui/app-root-ci.md; facts UI-ROOT-20 to
# UI-ROOT-23, UI-ROOT-25 to UI-ROOT-29, UI-ROOT-35, UI-ROOT-36): the fragments of stack/ui, stack/ui-web, stack/ui-react-native and
# stack/angular are found by DIRECTORY and read as a project sees them, for the repository root and for the application root `app`
# (tests/lib/app-root-render.cjs). Rendered for `app`, every literal entry of `rules:changes:paths`, every file of
# `cache:key:files` and every default of an `*_INPUT` variable is below `app/`, or starts with `**/`, or is one of the paths that never
# move (`.gitlab-ci.yml`, a path of `.claude/`, a reference to a variable); a path planted into a fragment in memory is named, so a
# new unmarked path turns this red. Rendered for the repository root the text holds no token, no marker and no comment about the
# application root. The cache entries, the artifacts and the download-store variables are the same for every value, the two format
# jobs carry the one marked line, and the READMEs state the base of each input variable and of each whole-command variable.
# The real bootstrap over the same fragments is tests/ui-app-root-block.test.sh.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network, no git.
#
# Usage: sh tests/ui-app-root-ci.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts checked here: UI-ROOT-20, UI-ROOT-21, UI-ROOT-22, UI-ROOT-23, UI-ROOT-25, UI-ROOT-26, UI-ROOT-27, UI-ROOT-28, UI-ROOT-29, UI-ROOT-35, UI-ROOT-36
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/ci/ui-web-screenshots.yml" ] || { echo "ERROR: ui-web-screenshots.yml not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-app-root-ci-cases.cjs"
