#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for stack/java/tooling/qodana-local.sh (Task #842, parent
# Issue #840). Two halves, neither needing Docker or a network:
#   1. the SARIF-reading step (--check-sarif) on canned SARIF files: clean ->
#      green, findings -> red, exitCode 255 -> red, any other exitCode with zero
#      results -> error (never "0 findings, green"), missing / unreadable /
#      invocation-less / truncated report -> error;
#   2. the full run against a FAKE `docker` on PATH that records its argument
#      line and drops a canned SARIF into the results mount: the invocation
#      mirrors the java-qodana CI job, --baseline only when set, QODANA_IMAGE
#      required with no default, cache outside the project, qodana.yaml and the
#      baseline never written, a stale SARIF never trusted.
# The real-image run is a one-time check recorded in the MR, not CI (too slow).
#
# Deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*): nothing here is added to .claude/instructions.yml. Runs
# against the WORKING TREE copy of the script (override with
# QODANA_LOCAL_SCRIPT to point at a mutated copy). Picked up by the
# `tests-core` CI job; needs bash, grep, awk, sed, cksum only.
#
# Usage: bash tests/qodana-local.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
#
# Docs facts (docs/vendoring) checked here:
#   VEN-QOD-4 - qodana-local.sh runs the Qodana gate locally with the same qodana scan invocation as the CI job
#   VEN-QOD-5 - qodana-local.sh requires QODANA_IMAGE and has no default image
#   VEN-QOD-6 - qodana-local.sh keeps cache, results and JDK directories outside the working tree and prints the verdict and the report path
#   VEN-QOD-7 - qodana-local.sh reads SARIF invocations[].exitCode before it trusts a finding count
#   VEN-QOD-8 - qodana-local.sh never edits qodana.yaml or a baseline file
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SUBJECT="${QODANA_LOCAL_SCRIPT:-$REPO_ROOT/stack/java/tooling/qodana-local.sh}"
[ -f "$SUBJECT" ] || { echo "ERROR: qodana-local.sh not found at $SUBJECT" >&2; exit 1; }

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/qodana-local-test.XXXXXX")"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

assert_eq() { # name expected actual
  [ "$2" = "$3" ] || fail "$1" "expected '$2', got '$3'"
}

assert_contains() { # name haystack needle
  case "$2" in
    *"$3"*) ;;
    *) fail "$1" "expected output to contain '$3', got: $2" ;;
  esac
}

assert_not_contains() { # name haystack needle
  case "$2" in
    *"$3"*) fail "$1" "expected output NOT to contain '$3', got: $2" ;;
  esac
}

# --- canned SARIF ------------------------------------------------------------
SARIF_DIR="$WORK_DIR/sarif"
mkdir -p "$SARIF_DIR"

# A decoy "results" key nested deeper (a property bag) and braces/quotes inside
# message strings must not change the count.
cat >"$SARIF_DIR/clean.sarif.json" <<'EOF'
{"version":"2.1.0","runs":[{"tool":{"driver":{"name":"QDJVMC","properties":{"results":[{"x":1}]}}},
 "invocations":[{"exitCode":0,"executionSuccessful":true}],"results":[]}]}
EOF
cat >"$SARIF_DIR/findings.sarif.json" <<'EOF'
{"version":"2.1.0","runs":[{"invocations":[{"exitCode":0,"executionSuccessful":true}],
 "results":[{"ruleId":"A","message":{"text":"a \"quoted\" } ] , brace"}},{"ruleId":"B","message":{"text":"b"}}]}]}
EOF
cat >"$SARIF_DIR/crashed.sarif.json" <<'EOF'
{"version":"2.1.0","runs":[{"invocations":[{"exitCode":1,"executionSuccessful":false}],"results":[]}]}
EOF
cat >"$SARIF_DIR/crashed-with-results.sarif.json" <<'EOF'
{"version":"2.1.0","runs":[{"invocations":[{"exitCode":3}],"results":[{"ruleId":"A"}]}]}
EOF
cat >"$SARIF_DIR/threshold.sarif.json" <<'EOF'
{"version":"2.1.0","runs":[{"invocations":[{"exitCode":255}],"results":[]}]}
EOF
cat >"$SARIF_DIR/no-invocations.sarif.json" <<'EOF'
{"version":"2.1.0","runs":[{"results":[]}]}
EOF
cat >"$SARIF_DIR/no-exitcode.sarif.json" <<'EOF'
{"version":"2.1.0","runs":[{"invocations":[{"executionSuccessful":true}],"results":[]}]}
EOF
cat >"$SARIF_DIR/two-invocations.sarif.json" <<'EOF'
{"version":"2.1.0","runs":[{"invocations":[{"exitCode":0},{"exitCode":2}],"results":[]}]}
EOF
printf '%s' '{"version":"2.1.0","runs":[{"invocations":[{"exitCode":0}],"results":[' >"$SARIF_DIR/truncated.sarif.json"

verdict() { # sarif-file -> sets V_OUT, V_RC
  V_RC=0
  V_OUT="$(bash "$SUBJECT" --check-sarif "$1" 2>&1)" || V_RC=$?
}

verdict "$SARIF_DIR/clean.sarif.json"
assert_eq "clean: exit" 0 "$V_RC"
assert_contains "clean: verdict" "$V_OUT" "green"

verdict "$SARIF_DIR/findings.sarif.json"
assert_eq "findings: exit" 1 "$V_RC"
assert_contains "findings: verdict" "$V_OUT" "red"
assert_contains "findings: count" "$V_OUT" "2 finding"

verdict "$SARIF_DIR/crashed.sarif.json"
assert_eq "crashed exitCode 1, zero results: exit" 2 "$V_RC"
assert_contains "crashed: verdict" "$V_OUT" "error"
assert_contains "crashed: names the exit code" "$V_OUT" "exitCode 1"
assert_not_contains "crashed: never green" "$V_OUT" "green"

verdict "$SARIF_DIR/crashed-with-results.sarif.json"
assert_eq "crashed exitCode 3 with results: exit" 2 "$V_RC"
assert_contains "crashed with results: names the exit code" "$V_OUT" "exitCode 3"

verdict "$SARIF_DIR/threshold.sarif.json"
assert_eq "exitCode 255: exit (red, not error)" 1 "$V_RC"
assert_contains "exitCode 255: verdict" "$V_OUT" "red"
assert_not_contains "exitCode 255: not an error" "$V_OUT" "error"

verdict "$SARIF_DIR/two-invocations.sarif.json"
assert_eq "one bad invocation among two: exit" 2 "$V_RC"
assert_contains "one bad invocation: names its code" "$V_OUT" "exitCode 2"

verdict "$SARIF_DIR/no-invocations.sarif.json"
assert_eq "no invocations: exit" 2 "$V_RC"
assert_contains "no invocations: verdict" "$V_OUT" "error"

verdict "$SARIF_DIR/no-exitcode.sarif.json"
assert_eq "invocation without exitCode: exit" 2 "$V_RC"

verdict "$SARIF_DIR/truncated.sarif.json"
assert_eq "truncated SARIF: exit" 2 "$V_RC"

verdict "$SARIF_DIR/does-not-exist.sarif.json"
assert_eq "missing SARIF: exit" 2 "$V_RC"
assert_contains "missing SARIF: verdict" "$V_OUT" "error"

# --- full run against a fake docker ------------------------------------------
BIN="$WORK_DIR/bin"
mkdir -p "$BIN"
cat >"$BIN/docker" <<'EOF'
#!/bin/sh
# Fake docker: records the argument line (one per line) and the MSYS variable,
# drops $FAKE_SARIF into the host side of the /data/results mount when given.
{
  printf 'MSYS_NO_PATHCONV=%s\n' "${MSYS_NO_PATHCONV:-}"
  for a in "$@"; do printf 'ARG=%s\n' "$a"; done
} >"$FAKE_LOG"
prev=""
for a in "$@"; do
  if [ "$prev" = "-v" ]; then
    case "$a" in
      *:/data/results) RESULTS_HOST="${a%:/data/results}" ;;
    esac
  fi
  prev="$a"
done
if [ -n "${FAKE_SARIF:-}" ] && [ -n "${RESULTS_HOST:-}" ]; then
  cp "$FAKE_SARIF" "$RESULTS_HOST/qodana.sarif.json"
  mkdir -p "$RESULTS_HOST/report"
  echo "<html></html>" >"$RESULTS_HOST/report/index.html"
fi
exit "${FAKE_DOCKER_EXIT:-0}"
EOF
chmod +x "$BIN/docker"

PROJECT="$WORK_DIR/project"
CACHE="$WORK_DIR/cache-root"
mkdir -p "$PROJECT/baselines" "$PROJECT/src"
printf 'version: "1.0"\nlinter: jetbrains/qodana-jvm-community:2026.2\n' >"$PROJECT/qodana.yaml"
printf '{"runs":[]}\n' >"$PROJECT/baselines/base.sarif.json"
echo "class A {}" >"$PROJECT/src/A.java"

snapshot() { (cd "$PROJECT" && find . | LC_ALL=C sort && find . -type f | LC_ALL=C sort | while read -r f; do printf '%s %s\n' "$f" "$(cksum <"$f")"; done); }
BEFORE="$(snapshot)"

run_full() { # [env assignments are exported by the caller] [script args...] -> R_OUT, R_RC, FAKE_LOG
  R_RC=0
  rm -f "$WORK_DIR/docker.log"
  R_OUT="$(cd "$PROJECT" && PATH="$BIN:$PATH" FAKE_LOG="$WORK_DIR/docker.log" QODANA_LOCAL_CACHE_ROOT="$CACHE" bash "$SUBJECT" "$@" 2>&1)" || R_RC=$?
}

# QODANA_IMAGE required: unset and empty both fail before any docker call.
unset QODANA_IMAGE QODANA_BASELINE
run_full
assert_eq "no image: exit non-zero" 2 "$R_RC"
assert_contains "no image: names the variable" "$R_OUT" "QODANA_IMAGE"
[ ! -e "$WORK_DIR/docker.log" ] || fail "no image: docker not called" "docker was invoked"
QODANA_IMAGE="" run_full
assert_eq "empty image: exit non-zero" 2 "$R_RC"
[ ! -e "$WORK_DIR/docker.log" ] || fail "empty image: docker not called" "docker was invoked"

# Green run, no baseline.
export QODANA_IMAGE="example/qodana-jvm-community:test"
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" run_full
assert_eq "green run: exit" 0 "$R_RC"
assert_contains "green run: verdict" "$R_OUT" "green"
assert_contains "green run: report path printed" "$R_OUT" "report/index.html"
LOG="$(cat "$WORK_DIR/docker.log")"
assert_contains "green run: MSYS_NO_PATHCONV" "$LOG" "MSYS_NO_PATHCONV=1"
assert_contains "green run: run --rm" "$LOG" "ARG=run
ARG=--rm"
assert_contains "green run: image" "$LOG" "ARG=example/qodana-jvm-community:test"
assert_contains "green run: CI_PROJECT_DIR" "$LOG" "ARG=CI_PROJECT_DIR=/data/project"
assert_contains "green run: scan args as the CI job" "$LOG" "ARG=--results-dir
ARG=/data/results
ARG=--cache-dir
ARG=/data/cache
ARG=--save-report"
assert_contains "green run: jdks mount" "$LOG" ":/root/.jdks"
assert_not_contains "green run: no baseline flag" "$LOG" "--baseline"
case "$LOG" in
  *"ARG=$CACHE/"*":/data/cache"*) ;;
  *) fail "green run: cache mount under the cache root" "$LOG" ;;
esac
assert_eq "green run: working tree untouched (no stray dir, qodana.yaml and sources unchanged)" "$BEFORE" "$(snapshot)"

# Red run with a baseline: the flag is threaded, mapped into the container.
FAKE_SARIF="$SARIF_DIR/findings.sarif.json" QODANA_BASELINE="baselines/base.sarif.json" run_full
assert_eq "red run: exit" 1 "$R_RC"
assert_contains "red run: verdict" "$R_OUT" "red"
LOG="$(cat "$WORK_DIR/docker.log")"
assert_contains "red run: baseline threaded" "$LOG" "ARG=--baseline
ARG=/data/project/baselines/base.sarif.json"
assert_eq "red run: baseline and qodana.yaml never written" "$BEFORE" "$(snapshot)"

# Empty baseline variable omits the flag entirely.
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" QODANA_BASELINE="" run_full
assert_not_contains "empty baseline: flag omitted" "$(cat "$WORK_DIR/docker.log")" "--baseline"

# A failed analysis with an empty results array is an error, never green.
FAKE_SARIF="$SARIF_DIR/crashed.sarif.json" FAKE_DOCKER_EXIT=1 run_full
assert_eq "crashed run: exit" 2 "$R_RC"
assert_contains "crashed run: verdict" "$R_OUT" "error"
assert_not_contains "crashed run: not green" "$R_OUT" "green"

# A SARIF left by an earlier run is never trusted when this run writes none.
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" run_full
FAKE_SARIF="" FAKE_DOCKER_EXIT=125 run_full
assert_eq "stale SARIF: exit" 2 "$R_RC"
assert_contains "stale SARIF: verdict" "$R_OUT" "error"
assert_not_contains "stale SARIF: not green" "$R_OUT" "green"

# A cache root inside the working tree is refused before docker.
QODANA_LOCAL_CACHE_ROOT="" run_full --cache-root "$PROJECT/.qodana-cache"
assert_eq "cache inside project: exit" 2 "$R_RC"
assert_contains "cache inside project: message" "$R_OUT" "outside the working tree"
[ ! -e "$WORK_DIR/docker.log" ] || fail "cache inside project: docker not called" "docker was invoked"

# A baseline outside the project cannot be seen by the container: refused.
QODANA_BASELINE="$WORK_DIR/elsewhere.sarif.json" run_full
assert_eq "baseline outside project: exit" 2 "$R_RC"

# Maven settings file is mounted read-only when given.
echo "<settings/>" >"$WORK_DIR/settings.xml"
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" QODANA_MAVEN_SETTINGS="$WORK_DIR/settings.xml" run_full
assert_contains "maven settings: mounted read-only" "$(cat "$WORK_DIR/docker.log")" ":/root/.m2/settings.xml:ro"

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: qodana-local.sh reads SARIF invocations[].exitCode before trusting the count (clean green, findings red, exitCode 255 red, other exitCode / missing / invocation-less / truncated report error), mirrors the CI qodana scan invocation with --baseline only when set, requires QODANA_IMAGE, keeps cache outside the project, and never writes qodana.yaml or the baseline"
