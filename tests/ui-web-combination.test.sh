#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the combination stories of `stack/ui-web` (agent-core Task #1260; facts UI-WEB-267 to UI-WEB-272 and the facts they extend:
# UI-WEB-18, UI-WEB-29, UI-WEB-30, UI-WEB-62, UI-WEB-123, UI-WEB-125, UI-WEB-127, UI-SCB-1, UI-SCB-2, UI-WA-2, UI-ANG-39): a story whose
# `state` is an array of state names is compared with the baseline `design/baselines/<token>.png` of its combination, the sample of which is
# composed as `ui-web-embed` composes an instance of several states. Two orders of one set share a baseline, a changed own change of one
# state turns the combination STALE-BASELINE, a story that differs is a MISMATCH with the token, an undeclared name is UNDECLARED-STATE, a
# combination the composer refuses is UNCOMPOSABLE-COMBINATION, the accessibility gate checks a combination story under its token, and the
# two preview templates copy an array `state` joined by a comma. `compare` runs with the browser-free renderer of
# tests/lib/combination-renderer.cjs, the accessibility gate against a stub driver. The cases live in tests/lib/ui-web-combination-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh and node on PATH; no network, no browser.
#
# Usage: sh tests/ui-web-combination.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/ui-web-combination.cjs" ] || { echo "ERROR: ui-web-combination.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ui-web-combination-cases.cjs"
