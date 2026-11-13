#!/bin/sh
# ---------------------------------------------------------------------------
# cheap-gate.sh — this repository's per-commit cheap gate: one command running
# the light CI checks that otherwise only turn red in the MR pipeline (a 6-9
# minute round trip on the single runner). Classified agent-facing, Task #759 —
# an implementer runs it before every commit; it writes nothing and needs no
# token or network. Not vendored (scripts/ is this repository's own tier).
#
# Runs, in order: the drift guard (SOURCE copy, as project_params.md §4 says),
# check-task-numbers, check-ci-params-drift, check-script-api-facts-drift,
# check-mcp-coverage-matrix-drift, check-core-budget, check-references, check-contract-coverage,
# check-ci-proven-tests, docs-facts-check (docs-facts.cjs check: fact limits, staleness, req coverage). Every check runs even
# after an earlier failure, so one run lists all findings; no test suites here
# (they stay in the MR pipeline).
#
# Usage: sh scripts/cheap-gate.sh   (any cwd; it moves to the repo root)
# Exit : 0 when every check passed, 1 otherwise.
# Clean-success signature (last line): cheap-gate: OK (10/10 checks passed)
# ---------------------------------------------------------------------------
set -eu

cd "$(dirname "$0")/.."

OUT="$(mktemp)"
trap 'rm -f "$OUT"' EXIT

TOTAL=0
FAILED=0
FAILED_NAMES=""

# run_check <name> <command...> — a failing check must not stop the sweep, so
# the exit status is captured via `if` (immune to set -e) and the output is
# shown only for a failure.
run_check() {
  name="$1"
  shift
  TOTAL=$((TOTAL + 1))
  if "$@" >"$OUT" 2>&1; then
    echo "PASS  $name"
  else
    echo "FAIL  $name"
    sed 's/^/        /' "$OUT"
    FAILED=$((FAILED + 1))
    FAILED_NAMES="$FAILED_NAMES $name"
  fi
}

run_check instructions-drift sh tooling/instructions-drift.sh
run_check check-task-numbers sh scripts/check-task-numbers.sh
run_check check-ci-params-drift node scripts/check-ci-params-drift.cjs
run_check check-script-api-facts-drift node scripts/check-script-api-facts-drift.cjs
run_check check-mcp-coverage-matrix-drift node scripts/check-mcp-coverage-matrix-drift.cjs
run_check check-core-budget node scripts/check-core-budget.cjs
run_check check-references node scripts/check-references.cjs
run_check check-contract-coverage node scripts/check-contract-coverage.cjs
run_check check-ci-proven-tests sh scripts/check-ci-proven-tests.sh
run_check docs-facts-check node .claude/stack/docs/tooling/docs-facts.cjs check

if [ "$FAILED" -eq 0 ]; then
  echo "cheap-gate: OK ($TOTAL/$TOTAL checks passed)"
else
  echo "cheap-gate: FAILED ($FAILED of $TOTAL checks failed:$FAILED_NAMES)"
  exit 1
fi
