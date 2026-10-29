#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for `stack/ui-web/tooling/ui-web-shot.cjs` and the browser driving of the screenshot check (agent-core
# Task #931; facts UI-WEB-17, UI-WEB-20, UI-WEB-21, UI-WEB-27, UI-WEB-28): the render command's usage errors,
# its refusal to write inside the baselines directory, the install message when the browser cannot start,
# the full-page render at the configured viewport with deterministic settings, --pseudo; and the default
# renderer of `compare` capturing the first tagged element of samples and of stories from a local static
# server. A stand-in for Playwright (tests/lib/fake-playwright.cjs) records every request and runs the in-page
# code against a stub document; the real browser was run against the scripts by hand. The cases live in
# tests/lib/ui-web-shot-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh, node and git on PATH (git only for the fixture's helpers);
# no network.
#
# Usage: sh tests/ui-web-shot.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-shot.cjs" ] || { echo "ERROR: ui-web-shot.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-shot-cases.cjs"
