#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the application root in the tracker (agent-core Task #1381, Issue #1379; facts UI-ROOT-14, UI-ROOT-15, UI-ROOT-16):
#   tooling/mcp-gitlab/tools/lib/ui-stale-guard.cjs  the checks of the UI-elements field (the palette check of a write, the debt lines, the
#                                                      two close refusals) read `.claude/project-layout.json` once per run at the ref they read
#                                                      the other files at, judge the entity shapes and print component paths below the
#                                                      application root, and fail closed on a layout file they cannot read or validate
#   tooling/mcp-gitlab/tools/lib/palette-head.cjs    the palette read of ui_screenshots_run takes the layout file from the same commit
#
# The guard runs against a fake client in the shapes of the GitLab REST answers (the recursive tree, the raw file with a 404 for an absent
# one); the palette read runs against a real throwaway git repository. The cases live in tests/lib/mcp-ui-app-root-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the `tests/mcp-gitlab-*.test.sh` glob of
# scripts/ci-test-groups/core.list. Needs sh, node and git on PATH; no network, no token.
#
# Usage: sh tests/mcp-gitlab-ui-app-root.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../tooling/mcp-gitlab/tools/lib/ui-stale-guard.cjs" ] || { echo "ERROR: ui-stale-guard.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/mcp-ui-app-root-cases.cjs"
