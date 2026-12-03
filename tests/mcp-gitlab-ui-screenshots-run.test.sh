#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the ui_screenshots_run tool (agent-core Task #1219, Issue #1216; facts MCP-PIPE-11..15):
# tooling/mcp-gitlab/tools/ui-screenshots-run.cjs. The tool module is require()d and its handler called
# directly against a stub GitLab on loopback that answers in GitLab's shapes: the branch, the project, the
# pipeline creation, the pipeline and its jobs (the repository archive endpoint is stubbed only to prove it is never
# requested). The palette is read from a real git repository built from the fixture palette of
# tests/lib/ui-web-fixture.cjs, by the sha of the head, and checked by the real `check-elements` of the layer's own
# script on the extracted palette. Cases: who holds the tool; every refusal before any POST (a bad ref or list, the
# default branch, an ID the pushed head lacks, a head without the job fragment, a sha that cannot be had locally) with
# no pipeline created and the scratch directory removed; content of the pushed sha with another branch checked out and
# uncommitted edits; a missing sha fetched; only palette paths extracted; one POST with the two variables; the wait
# (done with the job id, queuedSeconds and durationSeconds, or running); the unexpected-jobs warning; GitLab's
# refusal returned verbatim; waiting again with the pipeline id alone, which starts nothing. The cases live in
# tests/lib/mcp-ui-screenshots-run-cases.cjs.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs (the glob
# line of tests/mcp-gitlab-*.test.sh in scripts/ci-test-groups/core.list). Needs node and git on PATH; no network, no
# token (a throwaway PAT file).
#
# Usage: sh tests/mcp-gitlab-ui-screenshots-run.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../tooling/mcp-gitlab/tools/ui-screenshots-run.cjs" ] || { echo "ERROR: ui-screenshots-run.cjs not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/mcp-ui-screenshots-run-cases.cjs"
