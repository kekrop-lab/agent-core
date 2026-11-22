#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the prebuilt tool images of agent-core's registry (facts TOOL-IMG-1 to TOOL-IMG-8, TOOL-IMG-11, TOOL-LCI-4, VEN-SYNC-6,
# VEN-WIRE-13; docs/tooling/ci-images.md): no job agent-core ships (the two jobs bootstrap.sh generates and every job of
# a layer's CI fragment) installs a tool while it runs, each job runs on the image of its layer through one variable
# whose default is the exact reference of the registry image (no host literal, no `latest`), the tag is a version
# number equal in the build job and in every reference, and each of the four images has one Dockerfile and one build
# job that extends the template of stack/container and runs only when its Dockerfile changes.
#
# Lives at the repository ROOT, outside every vendored layer, and reads the WORKING-TREE files as text; the cases are in
# tests/lib/ci-tool-images-cases.cjs. Static: no docker, no network, no token. Picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs node.
#
# Usage: sh tests/ci-tool-images.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts checked here: TOOL-IMG-1, TOOL-IMG-2, TOOL-IMG-3, TOOL-IMG-4, TOOL-IMG-5, TOOL-IMG-6, TOOL-IMG-7, TOOL-IMG-8, TOOL-IMG-11, TOOL-LCI-4
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../.gitlab/image-builds.yml" ] || { echo "ERROR: .gitlab/image-builds.yml not found" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ci-tool-images-cases.cjs"
