#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the accessibility gate of `stack/ui-web` without a browser (agent-core Task #1005; facts UI-WA-2..8,
# UI-WA-12..15, UI-WA-17..22, UI-WEB-3, UI-WEB-22, UI-WEB-23): the config key `screens` (accepted and refused shapes),
# the usage errors and exit codes of `ui-web-a11y.cjs`, the orchestration of `scan` run in-process against a stub driver
# (which stories are opened, the finding lines of UI-WA-7 and UI-WA-20, their order, the OK line, the artifacts, the
# screens), the CI fragment parsed rule by rule, the index rows and the topic file, the pinned versions held equal to
# the README table, and the body of the two jobs RUN in a fixture git repository with stand-ins for npm, npx, pnpm,
# yarn and for the two commands that need a browser (skip on an empty selection, install with the axe packages,
# self-test before scan, the application started, awaited with its limit and always stopped). The real browser run
# (axe, the keyboard walk, the self-test) is tests/ui-web-a11y-browser.test.sh. The cases live in
# tests/lib/ui-web-a11y-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH; no network. Git identity is set inline on every
# commit (no global config is read or written).
#
# Usage: sh tests/ui-web-a11y.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-a11y.cjs" ] || { echo "ERROR: ui-web-a11y.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-a11y-cases.cjs"
