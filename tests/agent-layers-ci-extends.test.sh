#!/bin/sh
# ---------------------------------------------------------------------------
# Structural oracle for stack/java/ci/agent-layers-sync.yml's `extends:` on
# java-agent-layers-check (agent-core Task #655, parent Issue #654):
# java-agent-layers-check reuses JAVA_VERIFY_IMAGE (ci/java-verify.yml) but,
# before this Task, never `extends:` either the hook that pins it
# (.java-verify-project) or the hidden defaults job that ships its
# placeholder (.java-verify-defaults) -- a consumer who set the image only
# in that hook (the one documented route, stack/java/README.md) got a red
# java-agent-layers-check on the first sync to v2.9.0.
#
# THIS ORACLE DOES NOT REIMPLEMENT GITLAB'S extends: MERGE ALGORITHM. That
# algorithm -- a deep merge into hash-valued keys, a job's own key winning on
# an exact colliding path, the LAST-listed extends: target winning among
# themselves -- is already a live-measured fact recorded in
# ci/java-verify.yml's own header (six CI-Lint-API probes plus two live
# pipeline runs on this GitLab CE). Re-deriving that algorithm here, against
# a hand-rolled YAML parser this repository carries no dependency for, would
# only add new, untested surface without proving anything the header does
# not already prove for the shape java-verify already uses. What this file
# checks instead is narrower and purely structural: does
# java-agent-layers-check actually USE that same, already-proven shape -- the
# same extends: list, in the same order, with nothing of its own left that
# could shadow what the hook is meant to supply, and nothing on the defaults
# side that could leak script/rules/artifacts into a job that never asked
# for them.
#
# Extraction technique, same idiom as tests/generated-ci-job-deps.test.sh and
# this directory's other bootstrap.sh oracles: pull the REAL text out of the
# REAL source files (stack/java/ci/java-verify.yml,
# stack/java/ci/agent-layers-sync.yml) by anchor/line-window, never a
# hand-copied lookalike. A job's own body is every line between its own
# `<job>:` anchor (a column-0 line) and the next column-0 mapping key (or
# EOF) -- the same "top-level key" boundary YAML itself uses, and the one
# bootstrap.sh's own seed_ci_project_hooks()/ci_content_without_project_hooks()
# already rely on for the identical reason.
#
# Needs only sh + coreutils/busybox-shipped grep/sed/tail/wc/cut -- the same
# baseline every sibling oracle in this directory already assumes. No node,
# no network, no token, no GitLab API call.
#
# Usage: sh tests/agent-layers-ci-extends.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (label, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-STK-6 (java-agent-layers-check extends the same hooks as java-verify and shadows nothing)

# Execution-evidence marker: records that this file started running, before
# anything else -- see tests/lib/mark-ran.sh for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
JAVA_VERIFY="$REPO_ROOT/stack/java/ci/java-verify.yml"
AGENT_LAYERS="$REPO_ROOT/stack/java/ci/agent-layers-sync.yml"

[ -f "$JAVA_VERIFY" ] || { echo "ERROR: not found: $JAVA_VERIFY" >&2; exit 1; }
[ -f "$AGENT_LAYERS" ] || { echo "ERROR: not found: $AGENT_LAYERS" >&2; exit 1; }

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"

  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then
    return 0
  fi

  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]:
  expected [$A_EXPECT]
  got      [$A_ACTUAL]"
}

# job_block <file> <job-name> -- every line strictly between <job-name>:'s
# own anchor (an exact, column-0 line) and the next column-0 mapping key (or
# EOF). A missing anchor is a hard stop: this oracle's own anchor has gone
# stale against the real file's shape, never a soft test-case failure.
job_block() {
  JB_FILE="$1"
  JB_JOB="$2"

  JB_START="$(grep -n -x -F "${JB_JOB}:" "$JB_FILE" | head -1 | cut -d: -f1)"
  if [ -z "$JB_START" ]; then
    echo "ERROR: job [$JB_JOB] not found in $JB_FILE" >&2
    exit 1
  fi

  JB_TOTAL="$(wc -l < "$JB_FILE" | tr -d ' ')"
  JB_NEXT="$(tail -n +$((JB_START + 1)) "$JB_FILE" | grep -n -E '^[A-Za-z_.][A-Za-z0-9_.-]*:' | head -1 | cut -d: -f1)"
  if [ -z "$JB_NEXT" ]; then
    JB_END="$JB_TOTAL"
  else
    JB_END=$((JB_START + JB_NEXT - 1))
  fi

  sed -n "$((JB_START + 1)),${JB_END}p" "$JB_FILE"
}

# extends_value <job-block-text> -- the trimmed value of the block's own
# `  extends:` line (e.g. "[.java-verify-defaults, .java-verify-project]"),
# or empty if the block declares none.
extends_value() {
  printf '%s\n' "$1" | grep '^  extends:' | head -1 | sed 's/^  extends: *//'
}

# count_matches <job-block-text> <extended-regex> -- how many lines in the
# block match <extended-regex>, as a plain non-negative integer. Never fails
# under `set -e` even when there is no match (grep -c's own exit 1 in that
# case is absorbed here, its stdout "0" is what this function returns).
count_matches() {
  printf '%s\n' "$1" | grep -c -E "$2" || true
}

AGENT_LAYERS_BLOCK="$(job_block "$AGENT_LAYERS" "java-agent-layers-check")"
[ -n "$AGENT_LAYERS_BLOCK" ] || { echo "ERROR: empty job block for java-agent-layers-check" >&2; exit 1; }

JAVA_VERIFY_BLOCK="$(job_block "$JAVA_VERIFY" "java-verify")"
[ -n "$JAVA_VERIFY_BLOCK" ] || { echo "ERROR: empty job block for java-verify" >&2; exit 1; }

DEFAULTS_BLOCK="$(job_block "$JAVA_VERIFY" ".java-verify-defaults")"
[ -n "$DEFAULTS_BLOCK" ] || { echo "ERROR: empty job block for .java-verify-defaults" >&2; exit 1; }

# =====================================================================
# (a) java-agent-layers-check extends exactly
#     [.java-verify-defaults, .java-verify-project], in the SAME order
#     java-verify itself uses -- checked directly against java-verify's own
#     real line, never only a second hardcoded copy of the expectation.
# =====================================================================
EXPECTED_EXTENDS="[.java-verify-defaults, .java-verify-project]"
AGENT_LAYERS_EXTENDS="$(extends_value "$AGENT_LAYERS_BLOCK")"
JAVA_VERIFY_EXTENDS="$(extends_value "$JAVA_VERIFY_BLOCK")"

assert_eq "java-agent-layers-check extends: matches the documented shape" \
  "$EXPECTED_EXTENDS" "$AGENT_LAYERS_EXTENDS"
assert_eq "java-verify extends: matches the documented shape (sanity check on the comparison anchor itself)" \
  "$EXPECTED_EXTENDS" "$JAVA_VERIFY_EXTENDS"
assert_eq "java-agent-layers-check extends: the SAME list, in the SAME order, as java-verify" \
  "$JAVA_VERIFY_EXTENDS" "$AGENT_LAYERS_EXTENDS"

# =====================================================================
# (b) Nothing on the job itself shadows the inherited JAVA_VERIFY_IMAGE pin:
#     no job-level variables.JAVA_VERIFY_IMAGE, and no job-level `image:` key
#     other than one identical to .java-verify-defaults' own.
# =====================================================================
JOB_IMAGE_COUNT="$(count_matches "$AGENT_LAYERS_BLOCK" '^  image:')"
assert_eq "java-agent-layers-check declares no job-level image: key of its own (fully inherited from .java-verify-defaults)" \
  "0" "$JOB_IMAGE_COUNT"

if [ "$JOB_IMAGE_COUNT" != "0" ]; then
  JOB_IMAGE_VALUE="$(printf '%s\n' "$AGENT_LAYERS_BLOCK" | grep '^  image:' | head -1 | sed 's/^  image: *//')"
  DEFAULTS_IMAGE_VALUE="$(printf '%s\n' "$DEFAULTS_BLOCK" | grep '^  image:' | head -1 | sed 's/^  image: *//')"
  assert_eq "java-agent-layers-check's own job-level image: (present) is identical to .java-verify-defaults' own" \
    "$DEFAULTS_IMAGE_VALUE" "$JOB_IMAGE_VALUE"
fi

JOB_VAR_SHADOW_COUNT="$(count_matches "$AGENT_LAYERS_BLOCK" '^    JAVA_VERIFY_IMAGE:')"
assert_eq "java-agent-layers-check declares no job-level variables.JAVA_VERIFY_IMAGE of its own (fully inherited)" \
  "0" "$JOB_VAR_SHADOW_COUNT"

# =====================================================================
# (c) .java-verify-defaults carries no script:/before_script:/rules:/
#     artifacts: that could leak into java-agent-layers-check through the
#     new extends:.
# =====================================================================
for LEAKY_KEY in script before_script rules artifacts; do
  LEAK_COUNT="$(count_matches "$DEFAULTS_BLOCK" "^  ${LEAKY_KEY}:")"
  assert_eq ".java-verify-defaults declares no ${LEAKY_KEY}: (nothing to leak into java-agent-layers-check)" \
    "0" "$LEAK_COUNT"
done

# =====================================================================
# Report
# =====================================================================
if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: java-agent-layers-check extends: [.java-verify-defaults, .java-verify-project] in the same order as java-verify, declares no job-level image:/variables.JAVA_VERIFY_IMAGE of its own, and .java-verify-defaults carries no script:/before_script:/rules:/artifacts: to leak into it"
  exit 0
fi

printf '%s\n' "$FAILURES"
echo ""
echo "FAILED: $FAIL_COUNT case(s)" >&2
exit 1
