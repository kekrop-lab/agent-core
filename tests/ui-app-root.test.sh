#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the application root in the UI layers (agent-core Task #1381, Issue #1379; facts UI-ROOT-1..13, UI-ROOT-17 to UI-ROOT-19):
# the scripts of stack/ui, stack/ui-web, stack/ui-react-native and stack/angular, the Designer write boundary, the Translator
# guard and the fact-content check of docs-facts.cjs, run as child processes against ONE fixture project laid out twice, with the
# application in the repository root and in app/ (`.claude/project-layout.json` naming `app`), each started in the repository root
# and in app/. Every pair of runs prints the same bytes and exits with the same code, and every script is given a finding, so
# that "equal" never means "equally empty". The same cases pin the bad layout file (exit 2 for a script, every write refused by a hook), the configured path that repeats the
# application root (exit 2, the fix named), `.` and no file as one case, and the changed-path rules of the affected lookup. The cases
# live in tests/lib/ui-app-root-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH; no network. Git identity is set inline on every commit.
# The tracker guards are tests/mcp-gitlab-ui-app-root.test.sh; the shared tool configurations are tests/ui-app-root-eslint.test.sh and tests/ui-app-root-web-tools.test.sh.
#
# Usage: sh tests/ui-app-root.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-root.cjs" ] || { echo "ERROR: ui-root.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-app-root-cases.cjs"
