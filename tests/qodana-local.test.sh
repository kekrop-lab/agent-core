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
# Task #883 adds a third half: the scanned directory is a disposable copy of the
# working tree (git ls-files --cached --others --exclude-standard, working-tree
# content, tracked-but-deleted skipped), never the live project; the live tree
# is byte-identical (git status --ignored) and the copy is gone after green,
# non-zero and interrupted runs; the cache slug is keyed on the real project
# directory; a non-git directory is refused with exit 2.
#
# Docs facts (docs/vendoring) checked here:
#   VEN-QOD-4 - qodana-local.sh runs the Qodana gate locally with the same qodana scan invocation as the CI job
#   VEN-QOD-5 - qodana-local.sh requires QODANA_IMAGE and has no default image
#   VEN-QOD-6 - qodana-local.sh keeps results and JDK directories outside the working tree and prints the verdict and the report path
#   VEN-QOD-7 - qodana-local.sh reads SARIF invocations[].exitCode before it trusts a finding count
#   VEN-QOD-8 - qodana-local.sh never edits qodana.yaml or a baseline file
#   VEN-QOD-9 - When docker run leaves no SARIF report, qodana-local.sh reads the stopped container's state from Docker and prints one diagnosis
#   VEN-QOD-10 - The diagnosis of qodana-local.sh names the memory ceiling, an external kill, or an undetermined cause, each with its own next step
#   VEN-QOD-11 - qodana-local.sh refuses the verdict when the run's Maven project import left a library unresolved
#   VEN-QOD-12 - When the signal source of the dependency-resolution check is missing or unreadable, qodana-local.sh gives the error verdict
#   VEN-QOD-13 - The java-qodana CI job fails on a run with an unresolved Maven library by running the same check as qodana-local.sh
#   VEN-QOD-16 - qodana-local.sh refuses the verdict when the project model lists no library
#   VEN-QOD-17 - A project with no Maven dependency declares it with --allow-no-libraries or QODANA_ALLOW_NO_LIBRARIES=true
#   VEN-QOD-14 - `qodana-local.sh` passes a consumer's env file to the container as `docker run --env-file <absolute path>`, and never touches its values
#
# Task #889 adds the dependency-resolution half: --check-results on fixture
# results directories (SARIF + projectStructure/Maven.json), the same check in
# the full run, and the java-qodana job's own tail executed against them.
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
# The caller's own declaration must not decide any verdict asserted here.
unset QODANA_ALLOW_NO_LIBRARIES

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
# Identity cygpath: under Git Bash the script converts host paths with the real
# `cygpath -w`, which would turn every path this file compares into C:\ form.
# The conversion itself is covered by tests/qodana-local-host-paths.test.sh;
# here the path shapes stay the same on every platform.
ID_CYG="$WORK_DIR/idcyg"
mkdir -p "$ID_CYG"
cat >"$ID_CYG/cygpath" <<'EOF'
#!/bin/sh
printf '%s\n' "$2"
EOF
chmod +x "$ID_CYG/cygpath"
PATH="$ID_CYG:$PATH"
cat >"$BIN/docker" <<'EOF'
#!/bin/sh
# Fake docker: records the argument line (one per line) and the MSYS variable,
# drops $FAKE_SARIF into the host side of the /data/results mount when given.
# `inspect` answers $FAKE_INSPECT (fails when unset), `rm` is recorded in
# $FAKE_CALLS; neither touches $FAKE_LOG, which holds the `run` line only.
case "${1:-}" in
  inspect)
    echo "inspect $*" >>"$FAKE_CALLS"
    [ -n "${FAKE_INSPECT:-}" ] || exit 1
    echo "$FAKE_INSPECT"
    exit 0
    ;;
  rm)
    echo "rm $*" >>"$FAKE_CALLS"
    exit 0
    ;;
esac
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
  # The project model next to the SARIF (VEN-QOD-11/12): resolved by default,
  # $FAKE_MAVEN names another file, FAKE_MAVEN=none writes none.
  if [ "${FAKE_MAVEN:-}" != "none" ]; then
    mkdir -p "$RESULTS_HOST/projectStructure"
    if [ -n "${FAKE_MAVEN:-}" ]; then
      cp "$FAKE_MAVEN" "$RESULTS_HOST/projectStructure/Maven.json"
    else
      printf '%s\n' '{"libraries":[{"ideaName":"Maven: g:a:1","unresolved":false}]}' >"$RESULTS_HOST/projectStructure/Maven.json"
    fi
  fi
  mkdir -p "$RESULTS_HOST/report"
  echo "<html></html>" >"$RESULTS_HOST/report/index.html"
fi
[ -z "${FAKE_RUN_SLEEP:-}" ] || sleep "$FAKE_RUN_SLEEP"
exit "${FAKE_DOCKER_EXIT:-0}"
EOF
chmod +x "$BIN/docker"

PROJECT="$WORK_DIR/project"
CACHE="$WORK_DIR/cache-root"
mkdir -p "$PROJECT/baselines" "$PROJECT/src"
printf 'version: "1.0"\nlinter: jetbrains/qodana-jvm-community:2026.2\n' >"$PROJECT/qodana.yaml"
printf '{"runs":[]}\n' >"$PROJECT/baselines/base.sarif.json"
echo "class A {}" >"$PROJECT/src/A.java"
# The script analyses a copy built with git ls-files, so the project is a git
# working tree (staged only: no commit, no identity needed).
git init --quiet "$PROJECT"
git -C "$PROJECT" -c core.autocrlf=false add -A

snapshot() { (cd "$PROJECT" && find . -path ./.git -prune -o -print | LC_ALL=C sort && find . -path ./.git -prune -o -type f -print | LC_ALL=C sort | while read -r f; do printf '%s %s\n' "$f" "$(cksum <"$f")"; done); }
BEFORE="$(snapshot)"

run_full() { # [env assignments are exported by the caller] [script args...] -> R_OUT, R_RC, FAKE_LOG
  R_RC=0
  rm -f "$WORK_DIR/docker.log"
  : >"$WORK_DIR/docker.calls"
  R_OUT="$(cd "$PROJECT" && PATH="$BIN:$PATH" FAKE_LOG="$WORK_DIR/docker.log" FAKE_CALLS="$WORK_DIR/docker.calls" QODANA_LOCAL_CACHE_ROOT="$CACHE" bash "$SUBJECT" "$@" 2>&1)" || R_RC=$?
}

# The recorded docker argument line. When the stub was never reached the log is
# missing: print the script's own output instead, so the failure is diagnosable
# (it used to abort the whole test on a bare "cat: can't open").
read_log() {
  if [ -f "$WORK_DIR/docker.log" ]; then
    cat "$WORK_DIR/docker.log"
  else
    printf 'MISSING docker.log (stub docker never ran); script output (exit %s): %s\n' "${R_RC:-?}" "${R_OUT:-}"
  fi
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
LOG="$(read_log)"
assert_contains "green run: MSYS_NO_PATHCONV" "$LOG" "MSYS_NO_PATHCONV=1"
assert_contains "green run: run under a name" "$LOG" "ARG=run
ARG=--name
ARG=qodana-local-"
assert_not_contains "green run: no --rm" "$LOG" "ARG=--rm"
assert_contains "green run: container removed" "$(cat "$WORK_DIR/docker.calls")" "rm -f qodana-local-"
assert_not_contains "green run: no diagnosis when a SARIF exists" "$R_OUT" "diagnosis"
assert_not_contains "green run: no inspect when a SARIF exists" "$(cat "$WORK_DIR/docker.calls")" "inspect"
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
LOG="$(read_log)"
assert_contains "red run: baseline threaded" "$LOG" "ARG=--baseline
ARG=/data/project/baselines/base.sarif.json"
assert_eq "red run: baseline and qodana.yaml never written" "$BEFORE" "$(snapshot)"

# Empty baseline variable omits the flag entirely.
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" QODANA_BASELINE="" run_full
assert_not_contains "empty baseline: flag omitted" "$(read_log)" "--baseline"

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

# VEN-QOD-9 / VEN-QOD-10: no SARIF -> one diagnosis from what docker inspect
# reports, exit 2 in every case, the container removed (and never run --rm).
diag_case() { # name inspect-answer docker-exit
  FAKE_SARIF="" FAKE_INSPECT="$2" FAKE_DOCKER_EXIT="$3" run_full
  D_CALLS="$(cat "$WORK_DIR/docker.calls")"
  D_LINES="$(printf '%s\n' "$R_OUT" | grep -c 'diagnosis:' || true)"
  assert_eq "$1: exit" 2 "$R_RC"
  assert_eq "$1: exactly one diagnosis line" 1 "$D_LINES"
  assert_contains "$1: container removed" "$D_CALLS" "rm -f qodana-local-"
  assert_not_contains "$1: not run with --rm" "$(read_log)" "ARG=--rm"
  assert_contains "$1: inspected before removal" "$D_CALLS" "inspect"
  D_LINE="$(printf '%s\n' "$R_OUT" | grep 'diagnosis:' || true)"
}
MEM="raise the Docker/VM memory limit"
FREE="free host memory and retry"

diag_case "OOM kill" "true 137" 137
assert_contains "OOM kill: cause" "$D_LINE" "container OOM-killed"
assert_contains "OOM kill: next step" "$D_LINE" "Next step: $MEM"
assert_contains "OOM kill: retrying will not help" "$D_LINE" "retrying unchanged will fail again"
assert_not_contains "OOM kill: not the external-kill step" "$D_LINE" "$FREE"

# External kill: only the docker run client itself signalled (143) while the
# container shows no OOM kill and a status not above 128.
diag_case "external kill" "false 0" 143
assert_contains "external kill: cause" "$D_LINE" "external kill"
assert_contains "external kill: next step" "$D_LINE" "Next step: $FREE"
assert_not_contains "external kill: not the memory-ceiling step" "$D_LINE" "$MEM"

# A container status above 128 with no OOM kill does not show who sent the
# signal: undetermined, never an external kill.
diag_case "container signalled, no OOM" "false 137" 137
assert_contains "container signalled: cause" "$D_LINE" "cause could not be determined"
assert_not_contains "container signalled: not an external kill" "$D_LINE" "external kill"
assert_contains "container signalled: raw statuses" "$D_LINE" "false 137"
assert_contains "container signalled: both steps" "$D_LINE" "$MEM"
assert_contains "container signalled: both steps (2)" "$D_LINE" "$FREE"

diag_case "undetermined (inspect unavailable)" "" 125
assert_contains "undetermined: cause" "$D_LINE" "cause could not be determined"
assert_contains "undetermined: raw status" "$D_LINE" "docker run status 125"
assert_contains "undetermined: both steps" "$D_LINE" "$MEM"
assert_contains "undetermined: both steps (2)" "$D_LINE" "$FREE"
diag_case "undetermined (plain failure)" "false 1" 1
assert_contains "plain failure: cause" "$D_LINE" "cause could not be determined"
assert_contains "plain failure: both steps" "$D_LINE" "$MEM"
assert_contains "plain failure: both steps (2)" "$D_LINE" "$FREE"
diag_case "undetermined (garbled state)" "maybe soon" 1
assert_contains "garbled: cause" "$D_LINE" "cause could not be determined"
assert_not_contains "garbled: no OOM claim" "$D_LINE" "OOM-killed"

# Every exit path removes the container: SIGTERM while docker run is still
# going must still record the rm (the INT/TERM traps feed the EXIT trap).
# The stub sleeps 2s as a foreground child, so bash runs its trap when it ends.
: >"$WORK_DIR/docker.calls"
rm -f "$WORK_DIR/docker.log"
(cd "$PROJECT" && exec env PATH="$BIN:$PATH" FAKE_LOG="$WORK_DIR/docker.log" FAKE_CALLS="$WORK_DIR/docker.calls" FAKE_RUN_SLEEP=2 QODANA_LOCAL_CACHE_ROOT="$CACHE" bash "$SUBJECT" >/dev/null 2>&1) &
SIG_PID=$!
SIG_WAIT=0
while [ ! -s "$WORK_DIR/docker.log" ] && [ "$SIG_WAIT" -lt 100 ]; do sleep 0.1; SIG_WAIT=$((SIG_WAIT + 1)); done
kill -TERM "$SIG_PID" 2>/dev/null || true
SIG_RC=0
wait "$SIG_PID" || SIG_RC=$?
sleep 3 # let the orphaned stub sleep end: nothing may outlive the test
assert_eq "SIGTERM: exit 143" 143 "$SIG_RC"
assert_contains "SIGTERM: container removed" "$(cat "$WORK_DIR/docker.calls")" "rm -f qodana-local-"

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
assert_contains "maven settings: mounted read-only" "$(read_log)" ":/root/.m2/settings.xml:ro"

# VEN-QOD-14: --env-file / QODANA_ENV_FILE reaches docker as a path only.
SENTINEL="s3cr3t-sentinel-$$-Zq7"
ENV_DIR="$WORK_DIR/envdir"
mkdir -p "$ENV_DIR"
printf 'REGISTRY_HOST=registry.example.test\nREGISTRY_TOKEN=%s\n' "$SENTINEL" >"$ENV_DIR/reg.env"

# Regression: without the option the docker argv has no --env-file.
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" run_full
assert_eq "VEN-QOD-14 no option: exit" 0 "$R_RC"
assert_not_contains "VEN-QOD-14 no option: argv has no --env-file" "$(read_log)" "env-file"
LOG_PLAIN="$(read_log)"
# Per-run container name and run directory differ between runs; mask them for argv comparison.
norm_argv() { printf '%s\n' "$1" | sed -e 's/qodana-local-[0-9]*-[0-9]*/NAME/' -e 's/run\.[A-Za-z0-9]*/RUN/'; }

# Flag form, with a non-normalised path: docker gets the resolved absolute one.
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" run_full --env-file "$ENV_DIR/../envdir/reg.env"
assert_eq "VEN-QOD-14 flag: exit" 0 "$R_RC"
LOG_FLAG="$(read_log)"
OUT_FLAG="$R_OUT"
assert_contains "VEN-QOD-14 flag: --env-file with the absolute path" "$LOG_FLAG" "ARG=--env-file
ARG=$ENV_DIR/reg.env"
assert_contains "VEN-QOD-14 flag: MSYS_NO_PATHCONV kept" "$LOG_FLAG" "MSYS_NO_PATHCONV=1"
assert_not_contains "VEN-QOD-14 flag: sentinel not in docker argv" "$LOG_FLAG" "$SENTINEL"
assert_not_contains "VEN-QOD-14 flag: sentinel not in script output" "$OUT_FLAG" "$SENTINEL"
assert_not_contains "VEN-QOD-14 flag: host value not in script output" "$OUT_FLAG" "registry.example.test"
assert_not_contains "VEN-QOD-14 flag: host value not in docker argv" "$LOG_FLAG" "registry.example.test"

# Variable form: the same docker argv.
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" QODANA_ENV_FILE="$ENV_DIR/reg.env" run_full
assert_eq "VEN-QOD-14 variable: exit" 0 "$R_RC"
assert_eq "VEN-QOD-14 variable: same docker argv as the flag" "$(norm_argv "$LOG_FLAG")" "$(norm_argv "$(read_log)")"
assert_not_contains "VEN-QOD-14 variable: sentinel not in script output" "$R_OUT" "$SENTINEL"

# The flag wins over the variable.
printf 'OTHER=1\n' >"$ENV_DIR/other.env"
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" QODANA_ENV_FILE="$ENV_DIR/other.env" run_full --env-file "$ENV_DIR/reg.env"
assert_eq "VEN-QOD-14 flag wins: same docker argv as the flag alone" "$(norm_argv "$LOG_FLAG")" "$(norm_argv "$(read_log)")"

# The option only adds the pair: removing it gives the argv without the option.
case "$LOG_FLAG" in
  *"ARG=--env-file"*) ;;
  *) fail "VEN-QOD-14 argv carries the pair" "$LOG_FLAG" ;;
esac
assert_eq "VEN-QOD-14 option adds exactly two argv lines" "$(( $(printf '%s\n' "$LOG_PLAIN" | wc -l) + 2 ))" "$(printf '%s\n' "$LOG_FLAG" | wc -l)"

# Missing file: exit 2 before docker, naming the path.
run_full --env-file "$ENV_DIR/absent.env"
assert_eq "VEN-QOD-14 missing file: exit" 2 "$R_RC"
assert_contains "VEN-QOD-14 missing file: names the path" "$R_OUT" "$ENV_DIR/absent.env"
[ ! -e "$WORK_DIR/docker.log" ] || fail "VEN-QOD-14 missing file: docker not called" "docker was invoked"
QODANA_ENV_FILE="$ENV_DIR/absent.env" run_full
assert_eq "VEN-QOD-14 missing file (variable): exit" 2 "$R_RC"
[ ! -e "$WORK_DIR/docker.log" ] || fail "VEN-QOD-14 missing file (variable): docker not called" "docker was invoked"

# A directory is not a regular file: refused the same way (the -f half).
run_full --env-file "$ENV_DIR"
assert_eq "VEN-QOD-14 directory as env file: exit" 2 "$R_RC"
assert_contains "VEN-QOD-14 directory as env file: names the path" "$R_OUT" "$ENV_DIR"
[ ! -e "$WORK_DIR/docker.log" ] || fail "VEN-QOD-14 directory as env file: docker not called" "docker was invoked"

# An unreadable file (the -r half). Only meaningful where chmod really removes
# read access: root reads anyway, and Git Bash on NTFS ignores the mode bits.
printf 'K=%s\n' "$SENTINEL" >"$ENV_DIR/locked.env"
chmod 000 "$ENV_DIR/locked.env"
if [ "$(id -u)" = 0 ]; then
  echo "SKIP: VEN-QOD-14 unreadable env file (running as root)"
elif [ -r "$ENV_DIR/locked.env" ]; then
  echo "SKIP: VEN-QOD-14 unreadable env file (chmod 000 leaves the file readable here)"
else
  run_full --env-file "$ENV_DIR/locked.env"
  assert_eq "VEN-QOD-14 unreadable env file: exit" 2 "$R_RC"
  assert_contains "VEN-QOD-14 unreadable env file: names the path" "$R_OUT" "$ENV_DIR/locked.env"
  [ ! -e "$WORK_DIR/docker.log" ] || fail "VEN-QOD-14 unreadable env file: docker not called" "docker was invoked"
fi
chmod 600 "$ENV_DIR/locked.env"


# --- disposable copy (Task #883) ---------------------------------------------
# A second stub docker: records the project mount, lists the files it sees
# inside it, shows an edited file, writes a marker into it, and (on request)
# kills its parent script to simulate an interrupt.
BIN2="$WORK_DIR/bin2"
mkdir -p "$BIN2"
cat >"$BIN2/docker" <<'EOF'
#!/bin/sh
# Only `run` is simulated; inspect (no answer) and rm (container cleanup) are no-ops.
case "$1" in
  run) ;;
  inspect) exit 1 ;;
  *) exit 0 ;;
esac
for a in "$@"; do
  case "$a" in
    *:/data/project) PROJ_HOST="${a%:/data/project}" ;;
    *:/data/cache) CACHE_HOST="${a%:/data/cache}" ;;
    *:/data/results) RESULTS_HOST="${a%:/data/results}" ;;
  esac
done
printf '%s\n' "$PROJ_HOST" >"$FAKE_LOG.mount"
printf '%s\n' "$CACHE_HOST" >"$FAKE_LOG.cache"
(cd "$PROJ_HOST" && find . -path ./.git -prune -o -type f -print | LC_ALL=C sort) >"$FAKE_LOG.files"
cat "$PROJ_HOST/tracked.txt" >"$FAKE_LOG.content"
echo written >"$PROJ_HOST/marker.txt"
if [ -n "${FAKE_SARIF:-}" ]; then
  cp "$FAKE_SARIF" "$RESULTS_HOST/qodana.sarif.json"
  # The project model next to the SARIF (VEN-QOD-11/12): resolved by default,
  # $FAKE_MAVEN names another file, FAKE_MAVEN=none writes none.
  if [ "${FAKE_MAVEN:-}" != "none" ]; then
    mkdir -p "$RESULTS_HOST/projectStructure"
    if [ -n "${FAKE_MAVEN:-}" ]; then
      cp "$FAKE_MAVEN" "$RESULTS_HOST/projectStructure/Maven.json"
    else
      printf '%s\n' '{"libraries":[{"ideaName":"Maven: g:a:1","unresolved":false}]}' >"$RESULTS_HOST/projectStructure/Maven.json"
    fi
  fi
  mkdir -p "$RESULTS_HOST/report"
  echo "<html></html>" >"$RESULTS_HOST/report/index.html"
fi
[ -z "${FAKE_KILL_PARENT:-}" ] || { kill -TERM "$PPID"; sleep 1; }
exit "${FAKE_DOCKER_EXIT:-0}"
EOF
chmod +x "$BIN2/docker"

# A project path with a space, an ignored build tree, a tracked file with an
# uncommitted edit, a tracked file deleted in the tree, untracked files.
P2="$WORK_DIR/my project"
CACHE2="$WORK_DIR/cache-root2"
mkdir -p "$P2/module-a/target" "$P2/.idea" "$P2/sp ace"
git init --quiet "$P2"
printf 'target/\n.idea/workspace.xml\n' >"$P2/.gitignore"
echo committed >"$P2/tracked.txt"
echo gone >"$P2/tracked-gone.txt"
echo "<c/>" >"$P2/.idea/encodings.xml"
git -C "$P2" -c core.autocrlf=false add -A
echo "edited-not-committed" >"$P2/tracked.txt"
rm "$P2/tracked-gone.txt"
echo new >"$P2/untracked.txt"
echo new >"$P2/sp ace/file name.txt"
echo cls >"$P2/module-a/target/x.class"
echo ws >"$P2/.idea/workspace.xml"
P2="$(cd "$P2" && pwd)"

status2() { git -C "$P2" status --porcelain --ignored; }
BEFORE2="$(status2)"

run2() { # env assignments from the caller; sets R_OUT, R_RC
  R_RC=0
  rm -f "$WORK_DIR/d2.log" "$WORK_DIR"/d2.log.*
  R_OUT="$(cd "$P2" && PATH="$BIN2:$PATH" FAKE_LOG="$WORK_DIR/d2.log" QODANA_LOCAL_CACHE_ROOT="$CACHE2" bash "$SUBJECT" "$@" 2>&1)" || R_RC=$?
}

FAKE_SARIF="$SARIF_DIR/clean.sarif.json" run2
assert_eq "copy: green exit" 0 "$R_RC"
MOUNT="$(cat "$WORK_DIR/d2.log.mount")"
SLUG1="$(dirname "$(dirname "$(cat "$WORK_DIR/d2.log.cache")")")" # per-project work dir: <cache root>/<slug>
FILES="$(cat "$WORK_DIR/d2.log.files")"
[ "$MOUNT" != "$P2" ] || fail "copy: mounted dir is not the live project" "mounted the live project $P2"
assert_eq "copy: stub saw the edited content" "edited-not-committed" "$(cat "$WORK_DIR/d2.log.content")"
assert_contains "copy: untracked file present" "$FILES" "./untracked.txt"
assert_contains "copy: untracked file with spaces present" "$FILES" "./sp ace/file name.txt"
assert_contains "copy: tracked file present" "$FILES" "./.idea/encodings.xml"
assert_not_contains "copy: ignored target/ absent" "$FILES" "target"
assert_not_contains "copy: ignored .idea file absent" "$FILES" "workspace.xml"
assert_not_contains "copy: tracked-but-deleted file skipped" "$FILES" "tracked-gone"
assert_eq "copy: live tree byte-identical (git status --ignored)" "$BEFORE2" "$(status2)"
[ ! -e "$P2/marker.txt" ] || fail "copy: marker not written into the live tree" "marker.txt exists in $P2"
[ ! -e "$MOUNT" ] || fail "copy: removed after a green run" "$MOUNT still exists"

# Failed analysis (docker exits non-zero, no SARIF): the copy is still removed.
FAKE_DOCKER_EXIT=3 run2
assert_eq "copy: docker failure exit" 2 "$R_RC"
MOUNT="$(cat "$WORK_DIR/d2.log.mount")"
[ ! -e "$MOUNT" ] || fail "copy: removed after a non-zero docker exit" "$MOUNT still exists"
assert_eq "copy: live tree untouched after a failed run" "$BEFORE2" "$(status2)"

# Interrupt: the stub sends SIGTERM to the script mid-run.
FAKE_KILL_PARENT=1 run2
MOUNT="$(cat "$WORK_DIR/d2.log.mount")"
[ ! -e "$MOUNT" ] || fail "copy: removed after an interrupt" "$MOUNT still exists"
assert_eq "copy: live tree untouched after an interrupt" "$BEFORE2" "$(status2)"

# The cache slug is keyed on the real project directory: same on every run.
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" run2
assert_eq "copy: same project slug on a second run" "$SLUG1" "$(dirname "$(dirname "$(cat "$WORK_DIR/d2.log.cache")")")"
case "$SLUG1" in
  "$CACHE2"/"my project"-*) ;;
  *) fail "copy: cache slug derives from the real project name" "$SLUG1" ;;
esac

# A baseline that git ignores is not in the copy: refused, not silently lost.
# (VEN-QOD-4 states this refusal.)
mkdir -p "$P2/ignored-dir"
printf 'ignored-dir/\n' >>"$P2/.gitignore"
echo '{"runs":[]}' >"$P2/ignored-dir/base.sarif.json"
QODANA_BASELINE="ignored-dir/base.sarif.json" run2
assert_eq "copy: ignored baseline exit" 2 "$R_RC"
assert_contains "copy: ignored baseline message" "$R_OUT" "not in the analysed copy"

# The start-up sweep removes a run directory older than a day (a SIGKILLed
# run's leftover) and keeps a fresh one (a concurrent run's live copy).
W2="$SLUG1"
mkdir -p "$W2/run.OLDOLD/copy" "$W2/run.NEWNEW/copy"
touch -t 200001010000 "$W2/run.OLDOLD"
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" run2
assert_eq "sweep: run succeeded" 0 "$R_RC"
[ ! -e "$W2/run.OLDOLD" ] || fail "sweep: a run directory older than a day is removed" "$W2/run.OLDOLD still exists"
[ -d "$W2/run.NEWNEW" ] || fail "sweep: a fresh run directory is kept" "$W2/run.NEWNEW was removed"
rm -rf "$W2/run.NEWNEW"

# --- fresh cache per run (Task #884) --------------------------------------------
# A third stub docker records the host side of the /data/cache and /root/.jdks
# mounts, how many entries the cache directory holds when the container starts,
# and plants a file in it, so a reused cache shows up as a non-empty directory.
BIN4="$WORK_DIR/bin4"
mkdir -p "$BIN4"
cat >"$BIN4/docker" <<'EOF2'
#!/bin/sh
case "$1" in
  run) ;;
  inspect) exit 1 ;;
  *) exit 0 ;;
esac
for a in "$@"; do
  case "$a" in
    *:/data/cache) CACHE_HOST="${a%:/data/cache}" ;;
    *:/data/results) RESULTS_HOST="${a%:/data/results}" ;;
    *:/root/.jdks) JDKS_HOST="${a%:/root/.jdks}" ;;
  esac
done
printf '%s\n' "$CACHE_HOST" >>"$FAKE_LOG.cache"
printf '%s\n' "$JDKS_HOST" >>"$FAKE_LOG.jdks"
# Entries present at start (0 for a fresh directory), dotfiles included.
printf '%s\n' "$(ls -A "$CACHE_HOST" | wc -l | tr -d ' ')" >>"$FAKE_LOG.entries"
echo stale >"$CACHE_HOST/model-from-this-run"
if [ -n "${FAKE_SARIF:-}" ]; then
  cp "$FAKE_SARIF" "$RESULTS_HOST/qodana.sarif.json"
  # The project model next to the SARIF (VEN-QOD-11/12): resolved by default,
  # $FAKE_MAVEN names another file, FAKE_MAVEN=none writes none.
  if [ "${FAKE_MAVEN:-}" != "none" ]; then
    mkdir -p "$RESULTS_HOST/projectStructure"
    if [ -n "${FAKE_MAVEN:-}" ]; then
      cp "$FAKE_MAVEN" "$RESULTS_HOST/projectStructure/Maven.json"
    else
      printf '%s\n' '{"libraries":[{"ideaName":"Maven: g:a:1","unresolved":false}]}' >"$RESULTS_HOST/projectStructure/Maven.json"
    fi
  fi
  mkdir -p "$RESULTS_HOST/report"
  echo "<html></html>" >"$RESULTS_HOST/report/index.html"
fi
exit "${FAKE_DOCKER_EXIT:-0}"
EOF2
chmod +x "$BIN4/docker"

run4() { # env assignments from the caller; appends one line to each d4.log.* file
  R_RC=0
  R_OUT="$(cd "$P2" && PATH="$BIN4:$PATH" FAKE_LOG="$WORK_DIR/d4.log" QODANA_LOCAL_CACHE_ROOT="$WORK_DIR/cache-root4" bash "$SUBJECT" "$@" 2>&1)" || R_RC=$?
}
rm -f "$WORK_DIR"/d4.log.*
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" run4
assert_eq "fresh cache: first run exit (green)" 0 "$R_RC"
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" run4
assert_eq "fresh cache: second run exit (green)" 0 "$R_RC"
FAKE_DOCKER_EXIT=3 run4
assert_eq "fresh cache: third run exit (docker failure)" 2 "$R_RC"
C1="$(sed -n 1p "$WORK_DIR/d4.log.cache")"
C2="$(sed -n 2p "$WORK_DIR/d4.log.cache")"
C3="$(sed -n 3p "$WORK_DIR/d4.log.cache")"
if [ -z "$C1" ] || [ -z "$C2" ] || [ -z "$C3" ]; then
  fail "fresh cache: three runs recorded a cache mount" "$(cat "$WORK_DIR/d4.log.cache")"
elif [ "$C1" = "$C2" ] || [ "$C2" = "$C3" ] || [ "$C1" = "$C3" ]; then
  fail "fresh cache: a different cache directory per run" "$C1 / $C2 / $C3"
fi
assert_eq "fresh cache: every cache directory empty at start" "0
0
0" "$(cat "$WORK_DIR/d4.log.entries")"
for c in "$C1" "$C2" "$C3"; do
  [ ! -e "$c" ] || fail "fresh cache: removed after the run (green and non-zero docker exit)" "$c still exists"
done
case "$C1" in
  "$WORK_DIR/cache-root4"/*) ;;
  *) fail "fresh cache: under the cache root, outside the working tree" "$C1" ;;
esac
assert_eq "fresh cache: one JDK directory across runs" 1 "$(sort -u "$WORK_DIR/d4.log.jdks" | wc -l | tr -d ' ')"
JDK1="$(sed -n 1p "$WORK_DIR/d4.log.jdks")"
[ -d "$JDK1" ] || fail "fresh cache: JDK directory persists" "$JDK1 is gone"
[ ! -e "$(dirname "$JDK1")/cache" ] || fail "fresh cache: no persistent cache directory created" "$(dirname "$JDK1")/cache exists"

# A failing git ls-files or archiving tar must stop the run (exit 2, no docker
# call), never leave Qodana scanning an empty or partial copy.
REAL_GIT="$(command -v git)"
REAL_TAR="$(command -v tar)"
BIN3="$WORK_DIR/bin3"
mkdir -p "$BIN3"
cp "$BIN2/docker" "$BIN3/docker"
cat >"$BIN3/git" <<EOF
#!/bin/sh
case "\$*" in *ls-files*) exit 1 ;; esac
exec "$REAL_GIT" "\$@"
EOF
cat >"$BIN3/tar" <<EOF
#!/bin/sh
case "\$*" in *" -cf "*) exit 1 ;; esac
exec "$REAL_TAR" "\$@"
EOF
chmod +x "$BIN3/git" "$BIN3/tar"
for stage in git tar; do
  # The stub dir holds both stubs; keep only the stage under test.
  mkdir -p "$WORK_DIR/bin-$stage"
  cp "$BIN2/docker" "$WORK_DIR/bin-$stage/docker"
  cp "$BIN3/$stage" "$WORK_DIR/bin-$stage/$stage"
  rm -f "$WORK_DIR/d2.log.mount"
  R_RC=0
  R_OUT="$(cd "$P2" && PATH="$WORK_DIR/bin-$stage:$PATH" FAKE_LOG="$WORK_DIR/d2.log" QODANA_LOCAL_CACHE_ROOT="$CACHE2" bash "$SUBJECT" 2>&1)" || R_RC=$?
  assert_eq "failing $stage stage: exit" 2 "$R_RC"
  assert_contains "failing $stage stage: message" "$R_OUT" "disposable copy"
  assert_not_contains "failing $stage stage: never a verdict" "$R_OUT" "green"
  [ ! -e "$WORK_DIR/d2.log.mount" ] || fail "failing $stage stage: docker not called" "docker was invoked"
done

# Nothing per-run is left in the work directory after any of the runs above
# (no run directory, copy, archive or list file).
LEFT="$(find "$CACHE2" -name 'run.*' -o -name 'copy*' -o -name 'all.list' | LC_ALL=C sort)"
assert_eq "per-run files all removed from the work directory" "" "$LEFT"

# Two runs overlapping in time use distinct copy directories.
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" run2
M1="$(cat "$WORK_DIR/d2.log.mount")"
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" run2
M2="$(cat "$WORK_DIR/d2.log.mount")"
[ "$M1" != "$M2" ] || fail "copy: a unique directory per run" "both runs used $M1"

# A file name with a newline cannot go through the newline-separated tar list
# (BusyBox tar has no --null): refused with exit 2, not mis-copied.
NL="$WORK_DIR/nl-project"
mkdir -p "$NL"
git init --quiet "$NL"
printf 'x\n' >"$NL/$(printf 'a\nb.txt')" 2>/dev/null || true
# Windows file systems cannot hold such a name; both CI images (Linux) can, and
# there the case is asserted.
if [ "$(git -C "$NL" ls-files --others -z | tr '\0' '\n' | wc -l)" -gt 1 ]; then
  rm -f "$WORK_DIR/d2.log.mount"
  R_RC=0
  R_OUT="$(PATH="$BIN2:$PATH" FAKE_LOG="$WORK_DIR/d2.log" QODANA_LOCAL_CACHE_ROOT="$CACHE2" bash "$SUBJECT" --project-dir "$NL" 2>&1)" || R_RC=$?
  assert_eq "newline in a file name: exit" 2 "$R_RC"
  assert_contains "newline in a file name: message" "$R_OUT" "newline"
  [ ! -e "$WORK_DIR/d2.log.mount" ] || fail "newline in a file name: docker not called" "docker was invoked"
fi

# A directory that is not a git working tree is refused before docker.
NOGIT="$WORK_DIR/not-git"
mkdir -p "$NOGIT"
echo x >"$NOGIT/a.txt"
rm -f "$WORK_DIR/d2.log.mount"
R_RC=0
R_OUT="$(PATH="$BIN2:$PATH" FAKE_LOG="$WORK_DIR/d2.log" QODANA_LOCAL_CACHE_ROOT="$CACHE2" bash "$SUBJECT" --project-dir "$NOGIT" 2>&1)" || R_RC=$?
assert_eq "non-git dir: exit" 2 "$R_RC"
assert_contains "non-git dir: message" "$R_OUT" "not a git working tree"
[ ! -e "$WORK_DIR/d2.log.mount" ] || fail "non-git dir: docker not called" "docker was invoked"

# --- dependency-resolution check (Task #889, VEN-QOD-11/12/13) ------------------
# Fixture results directories: a SARIF plus projectStructure/Maven.json, as the
# image writes them. Format as measured on jetbrains/qodana-jvm-community:2026.2
# (pretty-printed, one "unresolved" per library); the unresolved fixture is the
# shape the reproduction produced.
mk_results() { # name sarif-file maven-json-body|"-" (no Maven.json)
  mkdir -p "$WORK_DIR/res/$1"
  cp "$2" "$WORK_DIR/res/$1/qodana.sarif.json"
  if [ "$3" != "-" ]; then
    mkdir -p "$WORK_DIR/res/$1/projectStructure"
    printf '%s\n' "$3" >"$WORK_DIR/res/$1/projectStructure/Maven.json"
  fi
}
lib() { # unresolved-flag index
  printf '    {\n      "ideaName": "Maven: g:a%s:1",\n      "unresolved": %s,\n      "groupId": "g",\n      "scope": "compile"\n    }' "$2" "$1"
}
MAVEN_OK="$(printf '{\n  "libraries": [\n%s,\n%s\n  ]\n}' "$(lib false 1)" "$(lib false 2)")"
MAVEN_ONE="$(printf '{\n  "libraries": [\n%s,\n%s\n  ]\n}' "$(lib false 1)" "$(lib true 2)")"
MAVEN_MANY="$(printf '{\n  "libraries": [\n%s,\n%s,\n%s,\n%s,\n%s\n  ]\n}' "$(lib true 1)" "$(lib true 2)" "$(lib false 3)" "$(lib true 4)" "$(lib true 5)")"
MAVEN_NONE='{"libraries": []}'
mk_results one-unresolved "$SARIF_DIR/clean.sarif.json" "$MAVEN_ONE"
mk_results many-unresolved "$SARIF_DIR/clean.sarif.json" "$MAVEN_MANY"
mk_results unresolved-findings "$SARIF_DIR/findings.sarif.json" "$MAVEN_ONE"
mk_results unresolved-threshold "$SARIF_DIR/threshold.sarif.json" "$MAVEN_ONE"
mk_results resolved-clean "$SARIF_DIR/clean.sarif.json" "$MAVEN_OK"
mk_results resolved-findings "$SARIF_DIR/findings.sarif.json" "$MAVEN_OK"
mk_results resolved-threshold "$SARIF_DIR/threshold.sarif.json" "$MAVEN_OK"
mk_results no-libraries "$SARIF_DIR/clean.sarif.json" "$MAVEN_NONE"
mk_results no-model "$SARIF_DIR/clean.sarif.json" -
mk_results garbage-model "$SARIF_DIR/clean.sarif.json" 'not a project model'
mk_results no-model-findings "$SARIF_DIR/findings.sarif.json" -

results_verdict() { # name -> V_OUT, V_RC
  V_RC=0
  V_OUT="$(bash "$SUBJECT" --check-results "$WORK_DIR/res/$1" 2>&1)" || V_RC=$?
}

# (a) VEN-QOD-11: one unresolved library is enough; the diagnosis names 1, the cause and the next step.
results_verdict one-unresolved
assert_eq "VEN-QOD-11 one unresolved: exit" 2 "$V_RC"
assert_contains "VEN-QOD-11 one unresolved: names the cause" "$V_OUT" "dependency resolution incomplete"
assert_contains "VEN-QOD-11 one unresolved: names the count" "$V_OUT" "1 Maven library unresolved"
assert_contains "VEN-QOD-11 one unresolved: next step" "$V_OUT" "re-run"
assert_not_contains "VEN-QOD-11 one unresolved: never green" "$V_OUT" "green"
assert_eq "VEN-QOD-11 one unresolved: one line" 1 "$(printf '%s\n' "$V_OUT" | wc -l | tr -d '[:space:]')"

# (b) VEN-QOD-11: many unresolved; the degraded green (SARIF exitCode 0, 0 results) is an error.
results_verdict many-unresolved
assert_eq "VEN-QOD-11 many unresolved, SARIF clean: exit" 2 "$V_RC"
assert_contains "VEN-QOD-11 many unresolved: names the count" "$V_OUT" "4 Maven libraries unresolved"
assert_not_contains "VEN-QOD-11 many unresolved: never green" "$V_OUT" "green"
results_verdict unresolved-findings
assert_eq "VEN-QOD-11 unresolved with findings: exit (error, not red)" 2 "$V_RC"
assert_not_contains "VEN-QOD-11 unresolved with findings: never red" "$V_OUT" "red"
results_verdict unresolved-threshold
assert_eq "VEN-QOD-11 unresolved, threshold exitCode 255: exit (error, not red)" 2 "$V_RC"

# (c) VEN-QOD-11: every library resolved leaves the 0 / 1 verdicts as they were.
results_verdict resolved-clean
assert_eq "VEN-QOD-11 all resolved, clean: exit" 0 "$V_RC"
assert_contains "VEN-QOD-11 all resolved, clean: verdict" "$V_OUT" "green"
results_verdict resolved-findings
assert_eq "VEN-QOD-11 all resolved, findings: exit" 1 "$V_RC"
assert_contains "VEN-QOD-11 all resolved, findings: verdict" "$V_OUT" "2 finding"
results_verdict resolved-threshold
assert_eq "VEN-QOD-11 all resolved, threshold: exit" 1 "$V_RC"

# (d) VEN-QOD-12: no signal source is the error verdict with its own message.
results_verdict no-model
assert_eq "VEN-QOD-12 project model missing: exit" 2 "$V_RC"
assert_contains "VEN-QOD-12 project model missing: message" "$V_OUT" "cannot confirm dependency resolution"
assert_not_contains "VEN-QOD-12 project model missing: never green" "$V_OUT" "green"
results_verdict no-model-findings
assert_eq "VEN-QOD-12 project model missing, findings: exit (error, not red)" 2 "$V_RC"
results_verdict garbage-model
assert_eq "VEN-QOD-12 not a project model: exit" 2 "$V_RC"
assert_contains "VEN-QOD-12 not a project model: message" "$V_OUT" "cannot confirm dependency resolution"
mkdir -p "$WORK_DIR/res/empty"
V_RC=0
V_OUT="$(bash "$SUBJECT" --check-results "$WORK_DIR/res/empty" 2>&1)" || V_RC=$?
assert_eq "VEN-QOD-7 results dir without a SARIF: exit" 2 "$V_RC"
assert_contains "VEN-QOD-7 results dir without a SARIF: the report is missing" "$V_OUT" "SARIF report missing"

# The full run applies the same check to what the container wrote. The fixture
# files are copied by the fake docker into <results>/projectStructure.
printf '%s\n' "$MAVEN_ONE" >"$WORK_DIR/maven-one.json"
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" FAKE_MAVEN="$WORK_DIR/maven-one.json" run_full
assert_eq "VEN-QOD-11 full run, degraded green: exit" 2 "$R_RC"
assert_contains "VEN-QOD-11 full run, degraded green: diagnosis" "$R_OUT" "1 Maven library unresolved"
assert_not_contains "VEN-QOD-11 full run, degraded green: never green" "$R_OUT" "green"
assert_contains "VEN-QOD-11 full run: the report path is still printed" "$R_OUT" "report/index.html"
FAKE_SARIF="$SARIF_DIR/findings.sarif.json" FAKE_MAVEN="$WORK_DIR/maven-one.json" run_full
assert_eq "VEN-QOD-11 full run, degraded red: exit" 2 "$R_RC"
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" FAKE_MAVEN=none run_full
assert_eq "VEN-QOD-12 full run, no project model: exit" 2 "$R_RC"
assert_contains "VEN-QOD-12 full run, no project model: message" "$R_OUT" "cannot confirm dependency resolution"
# A project model left by the previous (healthy) run is never trusted for this one.
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" run_full
assert_eq "VEN-QOD-11 full run, healthy: exit" 0 "$R_RC"
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" FAKE_MAVEN=none run_full
assert_eq "VEN-QOD-12 full run, stale project model not trusted: exit" 2 "$R_RC"

# (e) VEN-QOD-16 / VEN-QOD-17: an empty library list is the whole import failing,
# unless the project declares it has no Maven dependency.
EMPTY_LINE="qodana-local: error (cannot confirm dependency resolution: the project model lists no library, so the Maven import probably failed as a whole. Next step: check the import, for example whether the container has /root/.m2/settings.xml; a project with no Maven dependency passes --allow-no-libraries or sets QODANA_ALLOW_NO_LIBRARIES=true)"
mk_results empty-clean "$SARIF_DIR/clean.sarif.json" "$MAVEN_NONE"
mk_results empty-findings "$SARIF_DIR/findings.sarif.json" "$MAVEN_NONE"
mk_results empty-threshold "$SARIF_DIR/threshold.sarif.json" "$MAVEN_NONE"
# The same empty list laid out over several lines.
mk_results empty-pretty "$SARIF_DIR/clean.sarif.json" "$(printf '{\n  "libraries" : [\n\n  ]\n}')"
allow_results() { # name env-value|"unset" [flag] -> V_OUT, V_RC
  local name="$1" value="$2"
  shift 2
  V_RC=0
  if [ "$value" = "unset" ]; then
    V_OUT="$(env -u QODANA_ALLOW_NO_LIBRARIES bash "$SUBJECT" --check-results "$WORK_DIR/res/$name" "$@" 2>&1)" || V_RC=$?
  else
    V_OUT="$(QODANA_ALLOW_NO_LIBRARIES="$value" bash "$SUBJECT" --check-results "$WORK_DIR/res/$name" "$@" 2>&1)" || V_RC=$?
  fi
}
for r in empty-clean empty-findings empty-threshold empty-pretty; do
  for v in unset "" false; do
    allow_results "$r" "$v"
    assert_eq "VEN-QOD-16 $r, variable [$v]: exit" 2 "$V_RC"
    assert_eq "VEN-QOD-16 $r, variable [$v]: the one diagnosis line, no verdict line" "$EMPTY_LINE" "$V_OUT"
  done
done
for case_ in "empty-clean|0|qodana-local: green (0 findings, exitCode 0)" \
  "empty-findings|1|qodana-local: red (2 finding(s), exitCode 0)" \
  "empty-threshold|1|qodana-local: red (failure threshold tripped, exitCode 255, 0 finding(s))" \
  "empty-pretty|0|qodana-local: green (0 findings, exitCode 0)"; do
  IFS='|' read -r r rc line <<EOF
$case_
EOF
  allow_results "$r" unset --allow-no-libraries
  assert_eq "VEN-QOD-17 $r, flag: exit" "$rc" "$V_RC"
  assert_eq "VEN-QOD-17 $r, flag: verdict" "$line" "$V_OUT"
  allow_results "$r" true
  assert_eq "VEN-QOD-17 $r, variable: exit" "$rc" "$V_RC"
  assert_eq "VEN-QOD-17 $r, variable: verdict" "$line" "$V_OUT"
done
# The flag wins: the variable is not read, whatever it holds.
for v in false 1 garbage; do
  allow_results empty-clean "$v" --allow-no-libraries
  assert_eq "VEN-QOD-17 flag over variable [$v]: exit" 0 "$V_RC"
done
# The flag takes no value and may precede the mode option.
V_RC=0
V_OUT="$(bash "$SUBJECT" --allow-no-libraries --check-results "$WORK_DIR/res/empty-clean" 2>&1)" || V_RC=$?
assert_eq "VEN-QOD-17 flag before --check-results: exit" 0 "$V_RC"
# The declaration lifts only the empty-list refusal.
for r in one-unresolved no-model garbage-model; do
  allow_results "$r" unset --allow-no-libraries
  assert_eq "VEN-QOD-17 $r with the flag: still refused" 2 "$V_RC"
  allow_results "$r" true
  assert_eq "VEN-QOD-17 $r with the variable: still refused" 2 "$V_RC"
done
for v in 1 TRUE yes " true"; do
  allow_results resolved-clean "$v"
  assert_eq "VEN-QOD-17 invalid variable [$v]: exit" 2 "$V_RC"
  assert_contains "VEN-QOD-17 invalid variable [$v]: names the variable" "$V_OUT" "QODANA_ALLOW_NO_LIBRARIES"
  assert_not_contains "VEN-QOD-17 invalid variable [$v]: no verdict" "$V_OUT" "green"
done

# The full run: same refusal, same declaration, and an invalid value stops before docker.
printf '%s\n' "$MAVEN_NONE" >"$WORK_DIR/maven-none.json"
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" FAKE_MAVEN="$WORK_DIR/maven-none.json" run_full
assert_eq "VEN-QOD-16 full run, empty list: exit" 2 "$R_RC"
assert_contains "VEN-QOD-16 full run, empty list: diagnosis" "$R_OUT" "$EMPTY_LINE"
assert_not_contains "VEN-QOD-16 full run, empty list: never green" "$R_OUT" "green"
FAKE_SARIF="$SARIF_DIR/clean.sarif.json" FAKE_MAVEN="$WORK_DIR/maven-none.json" run_full --allow-no-libraries
assert_eq "VEN-QOD-17 full run, flag: exit" 0 "$R_RC"
assert_contains "VEN-QOD-17 full run, flag: verdict" "$R_OUT" "green"
FAKE_SARIF="$SARIF_DIR/findings.sarif.json" FAKE_MAVEN="$WORK_DIR/maven-none.json" QODANA_ALLOW_NO_LIBRARIES=true run_full
assert_eq "VEN-QOD-17 full run, variable: exit" 1 "$R_RC"
QODANA_ALLOW_NO_LIBRARIES=1 run_full
assert_eq "VEN-QOD-17 full run, invalid variable: exit" 2 "$R_RC"
assert_contains "VEN-QOD-17 full run, invalid variable: names it" "$R_OUT" "QODANA_ALLOW_NO_LIBRARIES"
[ ! -e "$WORK_DIR/docker.log" ] || fail "VEN-QOD-17 full run, invalid variable: docker not called" "docker was invoked"

# VEN-QOD-13: the java-qodana job runs the shared check through the vendored
# script and fails on a refused run, with the relocation and publish steps
# before it. The job's own script is executed here: the last steps of the
# fragment (from the verdict step to the end), with the CI variables set.
QCI="$REPO_ROOT/stack/java/ci/qodana.yml"
QCI_CODE="$(grep -v '^[[:space:]]*#' "$QCI")"
assert_eq "VEN-QOD-13 the job calls the vendored script in --check-results mode, once" 1 "$(printf '%s\n' "$QCI_CODE" | grep -c 'bash \.claude/stack/java/tooling/qodana-local\.sh --check-results "\$CI_PROJECT_DIR/qodana"$' || true)"
assert_eq "VEN-QOD-13 the job does not repeat the check (no Maven.json / unresolved text)" 0 "$(printf '%s\n' "$QCI_CODE" | grep -c -E 'Maven\.json|"unresolved"' || true)"
L_RELOC="$(grep -n 'Relocation step' "$QCI" | head -1 | cut -d: -f1)"
L_PUBLISH="$(grep -n 'Publish step' "$QCI" | head -1 | cut -d: -f1)"
L_CHECK="$(grep -n 'Dependency-resolution verdict' "$QCI" | head -1 | cut -d: -f1)"
L_EXIT="$(grep -n '^    - exit \$QODANA_EXIT$' "$QCI" | head -1 | cut -d: -f1)"
if [ -n "$L_RELOC" ] && [ -n "$L_PUBLISH" ] && [ -n "$L_CHECK" ] && [ -n "$L_EXIT" ] &&
  [ "$L_RELOC" -lt "$L_PUBLISH" ] && [ "$L_PUBLISH" -lt "$L_CHECK" ] && [ "$L_CHECK" -lt "$L_EXIT" ]; then
  : # order: relocation, publish, then the verdict, then the raw exit status
else
  fail "VEN-QOD-13 step order" "expected relocation < publish < verdict < exit \$QODANA_EXIT, got $L_RELOC $L_PUBLISH $L_CHECK $L_EXIT"
fi
if [ -n "$L_CHECK" ]; then
  # The verdict step and the final exit as a runnable script (the YAML list
  # markers and the 6-space block indentation stripped).
  JOB_TAIL="$WORK_DIR/qodana-job-tail.sh"
  sed -n "${L_CHECK},\$p" "$QCI" | sed 's/^    - //; s/^      //' >"$JOB_TAIL"
  JOB_ROOT="$WORK_DIR/ci-checkout"
  mkdir -p "$JOB_ROOT/.claude/stack/java/tooling"
  cp "$SUBJECT" "$JOB_ROOT/.claude/stack/java/tooling/qodana-local.sh"
  job_tail() { # results-fixture-name raw-qodana-exit -> J_OUT, J_RC
    J_RC=0
    rm -rf "$JOB_ROOT/qodana"
    mkdir -p "$JOB_ROOT/qodana"
    cp -R "$WORK_DIR/res/$1/." "$JOB_ROOT/qodana/"
    J_OUT="$(cd "$JOB_ROOT" && CI_PROJECT_DIR="$JOB_ROOT" QODANA_EXIT="$2" sh -c 'set -e; . "$1"' sh "$JOB_TAIL" 2>&1)" || J_RC=$?
  }
  job_tail one-unresolved 0
  assert_eq "VEN-QOD-13 job: degraded green fails" 1 "$J_RC"
  assert_contains "VEN-QOD-13 job: same diagnosis as the script" "$J_OUT" "1 Maven library unresolved"
  job_tail many-unresolved 255
  assert_eq "VEN-QOD-13 job: degraded red fails" 1 "$J_RC"
  assert_contains "VEN-QOD-13 job: names the count" "$J_OUT" "4 Maven libraries unresolved"
  job_tail no-model 0
  assert_eq "VEN-QOD-13 job: no project model fails" 1 "$J_RC"
  assert_contains "VEN-QOD-13 job: cannot confirm" "$J_OUT" "cannot confirm dependency resolution"
  job_tail empty-clean 0
  assert_eq "VEN-QOD-13 job: empty library list fails" 1 "$J_RC"
  assert_contains "VEN-QOD-13 job: empty list, same diagnosis as the script" "$J_OUT" "$EMPTY_LINE"
  QODANA_ALLOW_NO_LIBRARIES=true job_tail empty-clean 0
  assert_eq "VEN-QOD-13 job: declared in the job variable" 0 "$J_RC"
  # The check itself cannot run (script not vendored at that path: bash exits
  # 127; a script killed or crashing: other codes): never a silent pass.
  mv "$JOB_ROOT/.claude/stack/java/tooling/qodana-local.sh" "$JOB_ROOT/qodana-local.sh.away"
  job_tail resolved-clean 0
  assert_eq "VEN-QOD-13 job: script missing fails, whatever the raw status" 1 "$J_RC"
  assert_contains "VEN-QOD-13 job: script missing says the check did not run" "$J_OUT" "did not run"
  assert_contains "VEN-QOD-13 job: script missing says cannot confirm" "$J_OUT" "cannot confirm dependency resolution"
  printf '%s\n' 'exit 137' >"$JOB_ROOT/.claude/stack/java/tooling/qodana-local.sh"
  job_tail resolved-clean 0
  assert_eq "VEN-QOD-13 job: check killed (137) fails" 1 "$J_RC"
  assert_contains "VEN-QOD-13 job: killed check names its status" "$J_OUT" "exit status 137"
  mv "$JOB_ROOT/qodana-local.sh.away" "$JOB_ROOT/.claude/stack/java/tooling/qodana-local.sh"
  # An ordinary run's outcome is the raw qodana status, unchanged.
  job_tail resolved-clean 0
  assert_eq "VEN-QOD-13 job: ordinary green run unchanged" 0 "$J_RC"
  job_tail resolved-findings 0
  assert_eq "VEN-QOD-13 job: ordinary run with findings keeps the raw status 0" 0 "$J_RC"
  job_tail resolved-threshold 255
  assert_eq "VEN-QOD-13 job: ordinary threshold run keeps the raw status 255" 255 "$J_RC"
fi

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: qodana-local.sh reads SARIF invocations[].exitCode before trusting the count (clean green, findings red, exitCode 255 red, other exitCode / missing / invocation-less / truncated report error), mirrors the CI qodana scan invocation with --baseline only when set, requires QODANA_IMAGE, keeps cache outside the project, and never writes qodana.yaml or the baseline; analyses a disposable copy (edits and untracked files in, ignored and deleted files out), leaves the live tree byte-identical and removes the copy after green, failed and interrupted runs; mounts a new empty cache directory per run and removes it after green and failed runs, with one persistent JDK directory"
