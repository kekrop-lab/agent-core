#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the story helpers of `stack/ui/tooling/ui-affected.cjs` (ui-story-helpers.cjs, ui-story-parameters.cjs; agent-core Task #1449; facts
# UI-AFF-32 to UI-AFF-37, UI-AFF-47 to UI-AFF-49, UI-WEB-617 to UI-WEB-619, UI-LNK-13): which stories a changed module of `.storybook/` selects, when it is a full run, what the
# `select` of the web and React Native layers adds and prints, and the first lines of the screenshot job. The cases live in
# tests/lib/ui-story-helpers-cases.cjs and run the scripts on fixture projects that are real git repositories.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list). Needs
# sh, node and git on PATH; no network. Git identity is set inline on every commit.
#
# Usage: sh tests/ui-story-helpers.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-story-helpers-cases.cjs"
