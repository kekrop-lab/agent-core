#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the on-demand screenshot job of stack/ui-web (agent-core Task #1219, Issue #1216; facts UI-WEB-135..138, UI-WEB-140, UI-WEB-142..144,
# UI-WEB-148, CI-WFR-6): the fragment ci/ui-web-screenshots-ondemand.yml is PARSED (tests/lib/mini-yaml.cjs) and its rules are evaluated against
# simulated pipelines (tests/lib/ci-rules-eval.cjs): the job is in an API pipeline that names it and in no other pipeline, it extends the empty
# project hook, and no fragment sets a resource_group. A sweep reads every fragment under a ci/ directory of core and of the layers and fails on a job
# without the leading exclusion rule (the two exceptions listed), and the jobs bootstrap.sh writes into the managed block are held to it too.
# `check-elements` of ui-web-screenshots.cjs is run on a fixture palette, and the body of the job (tooling/ui-web-screenshots-job.sh, mode
# `ondemand`) is RUN in a fixture repository with stand-ins for npm and the Storybook build and the browser-free renderer: it renders the named elements
# only, refuses an unknown ID with exit 2 before the install, and prints one timing line for each step that ran. The real browser run, with the proposed
# baselines committed and the next full compare clean, is tests/ui-web-ondemand-browser.test.sh. The cases live in tests/lib/ui-web-ondemand-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH; no network.
#
# Usage: sh tests/ui-web-ondemand.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/ci/ui-web-screenshots-ondemand.yml" ] || { echo "ERROR: ui-web-screenshots-ondemand.yml not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-ondemand-cases.cjs"
