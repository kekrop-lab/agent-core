#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the CI job rules shipped in core/ci-job-rules.md and the pointer to them in the DevOps and Coder
# cores (facts PROC-CIA-1 .. PROC-CIA-4 in docs/process/ci-authoring.md). The rules are prose, so the test asserts
# that each rule's load-bearing text is present, and that both assembled cores point the role at the file:
#   PROC-CIA-1  no tool is installed while a job runs; the single lockfile exception, frozen, and no other;
#   PROC-CIA-2  the job's owner owns its image (agent-core for what it ships, the consumer for its own);
#   PROC-CIA-3  a third-party tool or image is checked as maintained, the check recorded with date and evidence;
#   PROC-CIA-4  the pointer line is present in core/agents/devops.md and core/agents/coder.md.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and grep only; no network.
#
# Usage: sh tests/ci-job-rules.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"
RULES="$REPO_ROOT/core/ci-job-rules.md"
[ -f "$RULES" ] || { echo "ERROR: core/ci-job-rules.md not found" >&2; exit 1; }

FAILURES=""
FAIL_COUNT=0

# assert_has <label> <file> <fixed string>
assert_has() {
  if ! grep -F -q -- "$3" "$2"; then
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [$1]: $2 lacks: $3"
  fi
}

# PROC-CIA-1: the banned install forms, the image rule, and the one frozen-lockfile exception.
for s in '`apk add`' '`apt-get install`' '`pip install`' '`curl | sh`' \
         'runs on an image that already contains it' \
         '`npm ci`' '`pnpm install --frozen-lockfile`' '`yarn install --frozen-lockfile`' \
         'There is no other exception'; do
  assert_has PROC-CIA-1 "$RULES" "$s"
done

# PROC-CIA-2: ownership of the image, and no request to extend agent-core's image for a consumer's job.
for s in "agent-core for a job it ships" 'the consumer for a job of its own' '`stack/container` template' \
         "never asks agent-core to extend agent-core's image"; do
  assert_has PROC-CIA-2 "$RULES" "$s"
done

# PROC-CIA-3: the maintenance check and its record.
for s in 'not archived or deprecated upstream' 'recent releases' 'with its date and its evidence'; do
  assert_has PROC-CIA-3 "$RULES" "$s"
done

# PROC-CIA-4: both assembled cores carry the pointer.
for role in devops coder; do
  assert_has PROC-CIA-4 "$REPO_ROOT/core/agents/$role.md" 'Writing or changing a CI job: read `.claude/ci-job-rules.md` first.'
done

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: ci-job-rules (PROC-CIA-1 .. PROC-CIA-4: rule text present, pointer in the devops and coder cores)"
