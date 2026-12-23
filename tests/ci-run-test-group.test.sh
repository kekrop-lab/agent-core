#!/usr/bin/env bash
# tests/ci-run-test-group.test.sh — Task #858: oracle for scripts/ci-run-test-group.sh, the runner
# that executes a group of tests/*.test.sh files in one CI job. Fixture tests live in a scratch
# directory; the real runner is driven against them. Cases: all green; one red test is named and
# does not hide the green one (log + JUnit); a hung test is stopped by the per-test timeout and
# named while the others still report; a duplicate list entry and an empty glob are list errors;
# a TERM sent to the runner (a cancelled job) still reports the finished tests and names the
# running one; every test writes a START and an END line at once, and a KILL of the runner's process
# group leaves the running test with a START line and no END line. No network, no token. Needs bash
# and `timeout`.
# Usage: bash tests/ci-run-test-group.test.sh
# Exit : 0 when every case passed, 1 otherwise.
# Clean-success signature (last line): OK: ci-run-test-group.sh ...

# Execution-evidence marker (Task #333) - see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
set -u

RUNNER="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)/scripts/ci-run-test-group.sh"
[ -f "$RUNNER" ] || { echo "ERROR: runner not found at $RUNNER" >&2; exit 1; }
command -v timeout >/dev/null 2>&1 || { echo "ERROR: timeout(1) is required" >&2; exit 1; }

W="$(mktemp -d)"
trap 'rm -rf "$W"' EXIT
FAILS=0
fail() { FAILS=$((FAILS + 1)); echo "FAIL [$1]: $2"; }
has() { case "$3" in *"$2"*) ;; *) fail "$1" "missing '$2' in: $(printf '%s' "$3" | tail -n 12)" ;; esac; }
hasnt() { case "$3" in *"$2"*) fail "$1" "unexpected '$2' in: $(printf '%s' "$3" | tail -n 12)" ;; esac; }

mkdir -p "$W/t"
printf 'echo green-output\nexit 0\n' > "$W/t/ok.test.sh"
printf 'echo red-output\nexit 3\n' > "$W/t/bad.test.sh"
printf 'echo hang-start\nsleep 60\n' > "$W/t/hang.test.sh"

run() { # run <junit> <list> [env...] - runs in $W, stdout+stderr captured in $OUT, status in $RC
  local junit="$1" list="$2"; shift 2
  RC=0
  OUT="$(cd "$W" && env "$@" TEST_GROUP_JUNIT="$junit" bash "$RUNNER" demo "$list" 2>&1)" || RC=$?
}

# 1 all green
printf 'sh t/ok.test.sh\n' > "$W/l1"
run "$W/j1.xml" "$W/l1"
[ "$RC" -eq 0 ] || fail "green" "rc=$RC"
has "green" "OK: test group demo - 1 test file(s) passed" "$OUT"
has "green junit" 'failures="0"' "$(cat "$W/j1.xml")"

# 2 one red test named, green one not hidden
printf 'sh t/ok.test.sh\nsh t/bad.test.sh\n' > "$W/l2"
run "$W/j2.xml" "$W/l2"
[ "$RC" -eq 1 ] || fail "red" "rc=$RC"
has "red names file" "  FAILED: t/bad.test.sh" "$OUT"
hasnt "red does not name green" "  FAILED: t/ok.test.sh" "$OUT"
has "red log" "red-output" "$OUT"
has "green log kept" "green-output" "$OUT"
J="$(cat "$W/j2.xml")"
has "red junit count" 'tests="2" failures="1"' "$J"
has "red junit case" 'name="t/bad.test.sh"' "$J"
has "red junit failure" '<failure message="t/bad.test.sh exited 3">' "$J"
has "start line" "START t/bad.test.sh" "$OUT"
has "end line with exit code" "END t/bad.test.sh (exit 3, " "$OUT"
has "end line of a green test" "END t/ok.test.sh (exit 0, " "$OUT"
# the live lines come before the report, so none of them is inside one of its collapsed sections
run "$W/j2ci.xml" "$W/l2" CI=1
BEFORE="${OUT%%section_start*}"
has "start line outside sections" "START t/ok.test.sh" "$BEFORE"
has "end line outside sections" "END t/ok.test.sh (exit 0, " "$BEFORE"

# 3 hung test: per-test timeout, others still reported
printf 'sh t/ok.test.sh\nsh t/hang.test.sh\n' > "$W/l3"
START=$(date +%s)
run "$W/j3.xml" "$W/l3" TEST_GROUP_TIMEOUT=2
ELAPSED=$(( $(date +%s) - START ))
[ "$RC" -eq 1 ] || fail "hang" "rc=$RC"
[ "$ELAPSED" -lt 40 ] || fail "hang" "took ${ELAPSED}s, the timeout did not stop the test"
has "hang names file" "  FAILED: t/hang.test.sh" "$OUT"
has "hang says timeout" "TIMEOUT: t/hang.test.sh" "$OUT"
has "hang others report" "green-output" "$OUT"
has "hang junit" 'name="t/hang.test.sh"' "$(cat "$W/j3.xml")"

# 4 duplicate entry (explicit line + glob) is a list error
printf 'sh t/ok.test.sh\nsh t/*.test.sh\n' > "$W/l4"
run "$W/j4.xml" "$W/l4" TEST_GROUP_TIMEOUT=2
[ "$RC" -eq 1 ] || fail "duplicate" "rc=$RC"
has "duplicate message" "t/ok.test.sh is listed more than once" "$OUT"

# 5 a glob matching nothing is a failure
printf 'sh t/none-*.test.sh\nsh t/ok.test.sh\n' > "$W/l5"
run "$W/j5.xml" "$W/l5"
[ "$RC" -eq 1 ] || fail "empty glob" "rc=$RC"
has "empty glob message" "matches no file" "$OUT"

# 6 TERM (cancelled job): finished tests are reported, the running one is named, JUnit exists
printf 'sh t/ok.test.sh\nsh t/hang.test.sh\n' > "$W/l6"
cd "$W" || exit 1
TEST_GROUP_TIMEOUT=60 TEST_GROUP_JUNIT="$W/j6.xml" bash "$RUNNER" demo "$W/l6" > "$W/o6" 2>&1 &
RPID=$!
sleep 4
kill -TERM "$RPID" 2>/dev/null || true
RC=0; wait "$RPID" || RC=$?
OUT6="$(cat "$W/o6")"
[ "$RC" -eq 143 ] || fail "term" "rc=$RC"
has "term message" "INTERRUPTED" "$OUT6"
has "term finished test reported" "green-output" "$OUT6"
has "term names the running test" "  FAILED: t/hang.test.sh" "$OUT6"
[ -f "$W/j6.xml" ] || fail "term" "no JUnit written on interrupt"
has "term junit" 'name="t/hang.test.sh"' "$(cat "$W/j6.xml" 2>/dev/null)"

# 6b KILL of the whole group (no trap runs, no report): the output already names the running test.
# The runner gets a process group of its own (set -m); the KILL is sent only to a group that is
# verified to be that one, never to the group of this test.
RELEASE="$W/release"
printf 'i=0\nwhile [ ! -f "%s" ] && [ "$i" -lt 600 ]; do sleep 0.1; i=$((i+1)); done\n' "$RELEASE" > "$W/t/long.test.sh"
printf 'sh t/ok.test.sh\nsh t/long.test.sh\n' > "$W/l6b"
set -m
TMPDIR="$W" TEST_GROUP_JUNIT="$W/j6b.xml" bash "$RUNNER" demo "$W/l6b" > "$W/o6b" 2>&1 &
KPID=$!
set +m
i=0
while [ "$i" -lt 600 ]; do
  grep -q '^START t/long' "$W/o6b" && grep -q '^END t/ok' "$W/o6b" && break
  sleep 0.1; i=$((i+1))
done
if [ "$KPID" -gt 1 ] && kill -0 -- "-$KPID" 2>/dev/null; then
  kill -KILL -- "-$KPID"
  RC=0; wait "$KPID" 2>/dev/null || RC=$?
  [ "$RC" -eq 137 ] || fail "kill" "rc=$RC"
else
  fail "kill" "the runner did not get a process group of its own (pid $KPID)"
  kill -TERM "$KPID" 2>/dev/null || true
fi
# GNU timeout gives a test a group of its own, which the KILL above does not reach: let it end.
: > "$RELEASE"
OUT6B="$(cat "$W/o6b")"
has "kill leaves the start line" "START t/long.test.sh" "$OUT6B"
hasnt "kill leaves no end line" "END t/long.test.sh" "$OUT6B"
has "kill keeps the finished test's end line" "END t/ok.test.sh (exit 0, " "$OUT6B"
hasnt "kill prints no report" "test group demo - " "$(printf '%s\n' "$OUT6B" | grep -E '^(OK|FAIL):')"
[ ! -f "$W/j6b.xml" ] || fail "kill" "a killed runner wrote a JUnit file"

# 7 (Task #945) the selection: "skip demo" runs nothing (the hanging/red tests never start), writes
# one .skipped marker and one skipped JUnit case per test, exits 0; any other selection runs the group
printf 'sh t/bad.test.sh\nsh t/ok.test.sh\n' > "$W/l7"
printf '# test-selection: demo\nrun other\nskip demo\n' > "$W/sel-skip"
run "$W/j7.xml" "$W/l7" TEST_SELECTION_FILE="$W/sel-skip" TEST_GROUP_MARKERS_DIR="$W/m7"
[ "$RC" -eq 0 ] || fail "skip" "rc=$RC (a skipped group must exit 0): $OUT"
has "skip message" "SKIPPED: test group demo - 2 test file(s) not run" "$OUT"
hasnt "skip ran nothing" "red-output" "$OUT"
[ -f "$W/m7/bad.test.sh.skipped" ] && [ -f "$W/m7/ok.test.sh.skipped" ] || fail "skip" "missing .skipped markers: $(ls "$W/m7" 2>&1)"
[ ! -f "$W/m7/bad.test.sh" ] || fail "skip" "a skipped group must not leave a run marker"
has "skip junit" 'skipped="2"' "$(cat "$W/j7.xml")"
has "skip junit case" '<skipped message=' "$(cat "$W/j7.xml")"
# a skipped group with a broken list still fails (list errors are never hidden by a skip)
printf 'sh t/ok.test.sh\nsh t/none-*.test.sh\n' > "$W/l7b"
run "$W/j7b.xml" "$W/l7b" TEST_SELECTION_FILE="$W/sel-skip" TEST_GROUP_MARKERS_DIR="$W/m7b"
[ "$RC" -eq 1 ] || fail "skip broken list" "rc=$RC"
# "run demo", no line for the group, and a missing selection file all run the group (fail-safe)
printf '# test-selection: x\nrun demo\nskip other\n' > "$W/sel-run"
printf '# test-selection: x\nskip other\n' > "$W/sel-unknown"
for sel in "$W/sel-run" "$W/sel-unknown" "$W/no-such-selection"; do
  printf 'sh t/bad.test.sh\n' > "$W/l7c"
  run "$W/j7c.xml" "$W/l7c" TEST_SELECTION_FILE="$sel" TEST_GROUP_MARKERS_DIR="$W/m7c"
  [ "$RC" -eq 1 ] || fail "not skipped ($sel)" "rc=$RC: the group must run and its red test fail"
  has "not skipped runs ($sel)" "red-output" "$OUT"
done

if [ "$FAILS" -eq 0 ]; then
  echo "OK: ci-run-test-group.sh - a red test is named in log and JUnit without hiding the green one, a hung test is stopped by the per-test timeout and named, a duplicate list entry and an empty glob are list errors, and a TERM (cancelled job) still reports the finished tests and names the running one, START and END lines are written at once and a KILL of the group leaves the running test without an END line, and a group the selection skips runs nothing, leaves .skipped markers and still fails on a broken list (every other selection runs it)"
  exit 0
fi
echo "FAILED: $FAILS case(s)"
exit 1
