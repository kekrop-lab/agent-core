#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for what REAL Prettier does with the shared config of stack/ui and with the command of the two format jobs
# (agent-core Task #1147; facts UI-FMT-1, UI-FMT-2, UI-FMT-4, UI-FMT-5, UI-FMT-7): in a fixture project whose root config is
# the one-line re-export, a `.ts` file with a 130-column line and double quotes is wrapped at 120 and single-quoted, an
# Angular template with `@if` and `@for` is formatted with the angular parser and keeps the control flow (byte-exact), a
# plain HTML file outside a `src` directory is not, the ignore template keeps generated files and the design directory out
# while the style layer stays in, and the script line of each format job, run with the defaults of its fragment, exits 0 on a
# formatted tree and non-zero on a mis-formatted file, naming exactly that file. The version of Prettier must be the one of the
# README tables. The cases live in tests/lib/ui-format-prettier-cases.cjs.
#
# CI-only: picked up by the test group `playwright` (scripts/ci-test-groups/playwright.list), run by the job `tests-playwright`
# on the layer image, which carries Prettier, with UI_FORMAT_REQUIRE_PRETTIER=1. Anywhere else, with no `prettier` on PATH
# (or in UI_FORMAT_PRETTIER, the path of a prettier.cjs to run with node), it prints one SKIP line and exits 0.
#
# Usage: sh tests/ui-format-prettier.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts checked here: UI-FMT-1, UI-FMT-2, UI-FMT-4, UI-FMT-5, UI-FMT-7, UI-FMT-10, UI-ROOT-36
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/prettier.config.cjs" ] || { echo "ERROR: stack/ui/tooling/prettier.config.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-format-prettier-cases.cjs"
