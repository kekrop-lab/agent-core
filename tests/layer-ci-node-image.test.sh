#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the base image of the nine node-only layer CI jobs (fact VEN-SYNC-6):
# docs-facts-check, docs-linked-fetch, docs-linked-compare, docs-linked-compare-release,
# ui-linkage-check, ui-locale-check, ui-structure-check, requirements-change-gate and tooling-weakened-tests. Each must run on
# `image: $AGENT_CORE_BASE_IMAGE`, all nine with the SAME default value of that variable in the job's own
# `variables:`, and none may run an `apk add`. A fragment that names another image than the others, drops a
# job or reintroduces an `apk add` turns this red.
#
# Lives at the repository ROOT, outside every vendored layer, and reads the WORKING-TREE fragments
# (LAYER_CI_ROOT overrides the tree root, used to prove the check fails on a deliberately changed
# fragment). The job list is fixed on purpose: a new node-only layer job is added here by hand.
#
# Needs: sh, awk, sed, grep; no network, no token.
# Usage: sh tests/layer-ci-node-image.test.sh
# Exit: 0 and a single OK line on a clean run; every failed case is listed and the exit is non-zero.
#
# Docs facts (docs/vendoring) checked here:
#   VEN-SYNC-6 - the node-only layer jobs run on the base image and install nothing
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
ROOT="${LAYER_CI_ROOT:-$SCRIPT_DIR/..}"

FAIL_COUNT=0
FAILURES=""
CASES=0
fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

# <fragment path relative to the root>:<job>
JOBS="stack/docs/ci/docs-facts.yml:docs-facts-check
stack/docs/ci/docs-linked.yml:docs-linked-fetch
stack/docs/ci/docs-linked.yml:docs-linked-compare
stack/docs/ci/docs-linked.yml:docs-linked-compare-release
stack/ui/ci/ui-linkage.yml:ui-linkage-check
stack/ui/ci/ui-locale.yml:ui-locale-check
stack/ui/ci/ui-structure.yml:ui-structure-check
stack/requirements/ci/requirements-change-gate.yml:requirements-change-gate
tooling/ci/weakened-tests.yml:tooling-weakened-tests"

# job_block <file> <job>: the lines of the top-level job, comment lines dropped
job_block() {
  awk -v job="$2" '
    /^[^[:space:]#]/ { on = ($0 == job ":"); next }
    on && !/^[[:space:]]*#/ { print }
  ' "$1"
}

REF=""
for entry in $JOBS; do
  file="$ROOT/${entry%%:*}"
  job="${entry#*:}"
  CASES=$((CASES + 1))
  if [ ! -f "$file" ]; then fail "$job" "fragment not found: $file"; continue; fi
  block="$(job_block "$file" "$job")"
  if [ -z "$block" ]; then fail "$job" "job not found in $file"; continue; fi
  image="$(printf '%s\n' "$block" | sed -n 's/^  image:[[:space:]]*//p')"
  if [ -z "$image" ]; then fail "$job" "no job-level literal image: in $file"; continue; fi
  [ "$image" = '$AGENT_CORE_BASE_IMAGE' ] || fail "$job" "image is [$image], not the variable \$AGENT_CORE_BASE_IMAGE"
  default="$(printf '%s\n' "$block" | sed -n 's/^    AGENT_CORE_BASE_IMAGE:[[:space:]]*//p')"
  if [ -z "$default" ]; then fail "$job" "no default of AGENT_CORE_BASE_IMAGE in the job's variables:"; continue; fi
  [ -n "$REF" ] || REF="$default"
  [ "$default" = "$REF" ] || fail "$job" "default image [$default], the other node-only layer jobs use [$REF]"
  # grep -q on a here-string-free pipe is safe here: set -e only, no pipefail
  if printf '%s\n' "$block" | grep -q 'apk add'; then fail "$job" "runs an apk add at run time"; fi
done

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT failed of $CASES jobs" >&2
  exit 1
fi
echo "OK: layer-ci-node-image - $CASES jobs, the nine node-only layer jobs run on the base image [$REF] and run no apk add"
