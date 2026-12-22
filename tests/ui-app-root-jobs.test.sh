#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the screenshot job scripts of the web and React Native layers with the application in a subfolder (docs/ui/app-root-ci.md,
# docs/ui/web-screenshots.md, docs/ui/react-native-ci.md; facts UI-WEB-42, UI-RN-48, UI-ROOT-30 to UI-ROOT-34, UI-ROOT-37): the scripts
# ui-web-screenshots-job.sh and ui-rn-screenshots-job.sh are RUN in a scratch project with stand-ins for npm, pnpm and yarn that log
# their argv into the directory they run in. With `.claude/project-layout.json` naming `app` (and a nested `apps/web`, and a start in the
# application root) the lockfile is looked for in `app/`, the install, the whole-command overrides, the check of the consumer packages
# and the Storybook build (the Angular command included) run there, the build ends in storybook-static of the repository root and
# replaces an older one, and a missing or doubled lockfile is exit 2 with a message that names the application root. Without the file, with
# the value `.`, with an empty object and with no reader module (an older partial vendoring) every command runs in the repository root, no
# line is added, and the messages name the repository root as before. A bad layout file is exit 2. The cases live in
# tests/lib/ui-app-root-jobs-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network, no git.
#
# Usage: sh tests/ui-app-root-jobs.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts checked here: UI-WEB-42, UI-RN-48, UI-ROOT-30, UI-ROOT-31, UI-ROOT-32, UI-ROOT-33, UI-ROOT-34, UI-ROOT-37
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui/tooling/ui-app-root.sh" ] || { echo "ERROR: stack/ui/tooling/ui-app-root.sh not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-app-root-jobs-cases.cjs"
