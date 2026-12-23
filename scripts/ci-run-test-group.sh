#!/usr/bin/env bash
# scripts/ci-run-test-group.sh — Task #858: runs one GROUP of tests/*.test.sh files inside a
# single CI job, in parallel, so the container start and the clone are paid once per group
# instead of once per test file. Lives in scripts/ (this repository's own CI tier, never
# vendored). Reads no token and touches no network.
#
# Usage : bash scripts/ci-run-test-group.sh <group-name> <list-file>
#   <list-file> holds one test per line, "<sh|bash> <path-or-glob>" (blank lines and lines
#   starting with # are ignored). The interpreter is the one the former per-test job used.
#   A glob (tests/mcp-gitlab-*.test.sh) is expanded here, each match is its own test, and a
#   glob matching nothing is a failure, never a silent skip. A file named twice (two lines, or
#   a line and a glob) is a list error, never a silent double run.
# Env   : TEST_GROUP_JOBS    caps the parallelism (default: min(nproc, 8)).
#         TEST_GROUP_TIMEOUT per-test timeout in seconds (default 600): a hung test becomes a
#                            named failure (exit 124) instead of stalling the whole job.
#         TEST_GROUP_JUNIT   the JUnit output path (default: test-reports/<group>.xml).
#         TEST_SELECTION_FILE  the selection written by scripts/ci-select-tests.sh (default
#                            test-selection.txt): a line "skip <group>" makes this script run nothing,
#                            write tests/.markers/<test>.skipped for each test and exit 0 (Task #945).
#         TEST_GROUP_MARKERS_DIR  where those markers go (default tests/.markers).
#         TEST_GROUP_VERIFIED_TREE_FILE  the verified-tree probe's verdict file (default
#                            verified-tree.env): when it exists and tooling/verified-tree-skip.sh accepts
#                            it for this group, the group is skipped like a selection skip.
# When a test starts and when it ends, one line goes straight to the job log, outside any
# collapsed section: "START <file>" and "END <file> (exit <rc>, <secs>s)". A job killed with
# KILL prints no report, so a START with no END names the tests that were running.
# Each test runs in the repository root with a private TMPDIR and RULE_HIT_JOURNAL_DIR (tests
# that used to be isolated by a container of their own must not share scratch state), its
# output captured to its own log. When all tests finished - or when the job is interrupted by
# TERM/INT (a cancelled job), in which case the tests still running are stopped and reported
# as unfinished - every log is printed (passing ones in a collapsed GitLab section, failing
# ones open), a JUnit report with one test case per test file is written
# (artifacts:reports:junit), and the script exits 1 naming EVERY failed file. A failure never
# stops the other tests of the group.
# Exit  : 0 when every test passed, 1 otherwise (143 when interrupted), 2 on a usage error.
# Clean-success signature (last line): OK: test group <name> - <n> test file(s) passed
set -u

GROUP="${1:-}"
LIST="${2:-}"
[ -n "$GROUP" ] && [ -f "$LIST" ] || { echo "usage: bash scripts/ci-run-test-group.sh <group-name> <list-file>" >&2; exit 2; }

MAX="${TEST_GROUP_JOBS:-}"
if [ -z "$MAX" ]; then
  MAX="$(nproc 2>/dev/null || echo 4)"
  [ "$MAX" -le 8 ] || MAX=8
fi
TIMEOUT_S="${TEST_GROUP_TIMEOUT:-600}"
JUNIT="${TEST_GROUP_JUNIT:-test-reports/$GROUP.xml}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# --- expand the list into "<interp> <file>" pairs, in list order; a duplicate is an error
PAIRS=()
declare -A SEEN=()
EXPAND_FAIL=0
while IFS= read -r line || [ -n "$line" ]; do
  line="${line%$'\r'}"
  case "$line" in ''|'#'*) continue ;; esac
  interp="${line%% *}"
  pat="${line#* }"
  case "$interp" in sh|bash) ;; *) echo "FAIL: bad interpreter '$interp' in $LIST: $line" >&2; EXPAND_FAIL=1; continue ;; esac
  matched=0
  for f in $pat; do
    [ -f "$f" ] || continue
    matched=1
    if [ -n "${SEEN[$f]:-}" ]; then
      echo "FAIL: $f is listed more than once in $LIST (line: $line)" >&2
      EXPAND_FAIL=1
      continue
    fi
    SEEN[$f]=1
    PAIRS+=("$interp $f")
  done
  if [ "$matched" -eq 0 ]; then echo "FAIL: '$pat' in $LIST matches no file" >&2; EXPAND_FAIL=1; fi
done < "$LIST"
[ "${#PAIRS[@]}" -gt 0 ] || { echo "FAIL: $LIST lists no test" >&2; exit 1; }

# --- Task #945: the test selection (scripts/ci-select-tests.sh, job test-selection) may have decided
# that the change cannot affect this group. Skip ONLY on an explicit "skip <group>" line: no
# selection file, an unknown group or an unreadable file all run the group (fail-safe). The list was
# expanded above first, so a broken list still fails a skipped group. Each test file of the list gets
# an empty <name>.skipped marker (scripts/check-tests-wired.cjs counts it as accounted for) and a
# skipped JUnit case.
#
# The verified-tree probe (job verified-tree-probe, tooling/verified-tree-skip.sh) is the second,
# independent reason to skip: on a tag pipeline whose tree the release merge request pipeline already
# verified green, or on a release merge request pipeline whose commit the release branch's push pipeline
# already verified green (Task #1074), with a verdict nonce equal to this pipeline's id and this group
# named in the probe's list. The release merge request pipeline runs the FULL set (ci-select-tests.sh: a
# merge request from chore/release-v* selects every group) and so does the release branch push pipeline
# (not a merge request pipeline), so a skip here never drops coverage. The skip script reads the
# probe's verdict FILE only (never environment variables) and is only consulted when that file exists
# (a tag or release merge request pipeline whose probe ran); FORCE_FULL_TESTS=1 (or VERIFIED_TREE_FORCE_FULL) disables the skip;
# it prints the "tree already verified at pipeline <id> (job <name>)" line itself.
SELECTION="${TEST_SELECTION_FILE:-test-selection.txt}"
SKIP_REASON=""
if [ -f "$SELECTION" ] && grep -qx "skip $GROUP" "$SELECTION" 2>/dev/null; then
  SKIP_REASON="selection"
elif [ -f "${TEST_GROUP_VERIFIED_TREE_FILE:-verified-tree.env}" ] && sh tooling/verified-tree-skip.sh "$GROUP" "${TEST_GROUP_VERIFIED_TREE_FILE:-verified-tree.env}"; then
  SKIP_REASON="verified-tree"
fi
if [ -n "$SKIP_REASON" ]; then
  if [ "$EXPAND_FAIL" -ne 0 ]; then
    echo "FAIL: test group $GROUP is skipped ($SKIP_REASON) but its list has errors (see above)" >&2
    exit 1
  fi
  MARKERS="${TEST_GROUP_MARKERS_DIR:-tests/.markers}"
  mkdir -p "$MARKERS" "$(dirname "$JUNIT")"
  {
    echo '<?xml version="1.0" encoding="UTF-8"?>'
    printf '<testsuites>\n  <testsuite name="%s" tests="%s" failures="0" skipped="%s" time="0">\n' "$GROUP" "${#PAIRS[@]}" "${#PAIRS[@]}"
  } > "$JUNIT"
  for pair in "${PAIRS[@]}"; do
    file="${pair#* }"
    : > "$MARKERS/$(basename "$file").skipped"
    printf '    <testcase classname="%s" name="%s" time="0"><skipped message="not affected by this change"/></testcase>\n' "$GROUP" "$(printf '%s' "$file" | sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g')" >> "$JUNIT"
  done
  printf '  </testsuite>\n</testsuites>\n' >> "$JUNIT"
  if [ "$SKIP_REASON" = "selection" ]; then
    echo "$(head -n 1 "$SELECTION")"
    echo "SKIPPED: test group $GROUP - ${#PAIRS[@]} test file(s) not run: the change cannot affect them (set FORCE_FULL_TESTS=1 on a pipeline to run every group)"
  else
    echo "SKIPPED: test group $GROUP - ${#PAIRS[@]} test file(s) not run: the tagged tree was verified by the release merge request pipeline"
  fi
  exit 0
fi

now_us() { local t="${EPOCHREALTIME:-$(date +%s).000000}"; echo "${t/./}"; }

run_one() { # run_one <index> <interp> <file>
  local n="$1" interp="$2" file="$3" dir="$WORK/$1"
  mkdir -p "$dir/tmp" "$dir/journal"
  local t0 t1 rc
  echo "START $file"
  t0="$(now_us)"
  # Run the test as our own background child and forward TERM to it, so stopping the group
  # stops the test too instead of orphaning it.
  TMPDIR="$dir/tmp" RULE_HIT_JOURNAL_DIR="$dir/journal" timeout -k 10 "$TIMEOUT_S" "$interp" "$file" > "$dir/log" 2>&1 &
  local cpid=$!
  trap 'kill -TERM "$cpid" 2>/dev/null; wait "$cpid" 2>/dev/null' TERM
  wait "$cpid"
  rc=$?
  t1="$(now_us)"
  # GNU timeout exits 124 on expiry; busybox timeout exits 143 (or 137 after -k), so a signal exit
  # at or past the limit also counts as the timeout.
  if [ "$rc" -eq 124 ] || { { [ "$rc" -eq 143 ] || [ "$rc" -eq 137 ]; } && [ $(( (t1 - t0) / 1000 )) -ge $(( TIMEOUT_S * 1000 - 500 )) ]; }; then
    echo "TIMEOUT: $file did not finish within ${TIMEOUT_S}s and was stopped" >> "$dir/log"
  fi
  echo "$(( (t1 - t0) / 1000 ))" > "$dir/ms"
  echo "$rc" > "$dir/rc"
  local ms=$(( (t1 - t0) / 1000 ))
  printf 'END %s (exit %s, %d.%03ds)\n' "$file" "$rc" $((ms / 1000)) $((ms % 1000))
}

xml_escape() { sed -e 's/&/\&amp;/g' -e 's/</\&lt;/g' -e 's/>/\&gt;/g' -e 's/"/\&quot;/g' | LC_ALL=C tr -d '\000-\010\013\014\016-\037'; }
ts() { date +%s; }

# finish — print every log, write the JUnit report, print the verdict. Called once, either after
# all tests finished or from the signal handler. A test with no exit-code file never finished.
finish() {
  local in_ci=0; [ -n "${CI:-}" ] && in_ci=1
  local failed=() total_ms=0 cases="$WORK/cases.xml" i=0 pair file dir rc ms secs name_attr
  mkdir -p "$(dirname "$JUNIT")"
  : > "$cases"
  for pair in "${PAIRS[@]}"; do
    file="${pair#* }"
    dir="$WORK/$i"
    if [ -f "$dir/rc" ]; then
      rc="$(cat "$dir/rc")"; ms="$(cat "$dir/ms" 2>/dev/null || echo 0)"
    else
      rc=255; ms=0
      if [ -e "$dir/log" ]; then echo "UNFINISHED: $file was still running when the job was interrupted" >> "$dir/log"
      else mkdir -p "$dir"; echo "NOT RUN: $file had not started when the job was interrupted" > "$dir/log"; fi
    fi
    total_ms=$((total_ms + ms))
    secs="$(awk -v m="$ms" 'BEGIN { printf "%.3f", m / 1000 }')"
    name_attr="$(printf '%s' "$file" | xml_escape)"
    if [ "$rc" -eq 0 ]; then
      if [ "$in_ci" -eq 1 ]; then printf '\e[0Ksection_start:%s:tg_%s_%s[collapsed=true]\r\e[0Kpassed  %s (%ss)\n' "$(ts)" "$GROUP" "$i" "$file" "$secs"; else echo "--- passed  $file (${secs}s)"; fi
      cat "$dir/log"
      if [ "$in_ci" -eq 1 ]; then printf '\e[0Ksection_end:%s:tg_%s_%s\r\e[0K\n' "$(ts)" "$GROUP" "$i"; fi
      printf '    <testcase classname="%s" name="%s" time="%s"/>\n' "$GROUP" "$name_attr" "$secs" >> "$cases"
    else
      failed+=("$file")
      echo "=== FAILED  $file (exit $rc, ${secs}s) ==="
      cat "$dir/log"
      echo "=== end of $file ==="
      {
        printf '    <testcase classname="%s" name="%s" time="%s">\n' "$GROUP" "$name_attr" "$secs"
        printf '      <failure message="%s exited %s">' "$name_attr" "$rc"
        tail -n 200 "$dir/log" | xml_escape
        printf '</failure>\n    </testcase>\n'
      } >> "$cases"
    fi
    i=$((i + 1))
  done
  {
    echo '<?xml version="1.0" encoding="UTF-8"?>'
    printf '<testsuites>\n  <testsuite name="%s" tests="%s" failures="%s" time="%s">\n' \
      "$GROUP" "${#PAIRS[@]}" "${#failed[@]}" "$(awk -v m="$total_ms" 'BEGIN { printf "%.3f", m / 1000 }')"
    cat "$cases"
    printf '  </testsuite>\n</testsuites>\n'
  } > "$JUNIT"
  if [ "${#failed[@]}" -gt 0 ] || [ "$EXPAND_FAIL" -ne 0 ]; then
    echo "FAIL: test group $GROUP - ${#failed[@]} of ${#PAIRS[@]} test file(s) failed:"
    local f; for f in "${failed[@]}"; do echo "  FAILED: $f"; done
    return 1
  fi
  echo "OK: test group $GROUP - ${#PAIRS[@]} test file(s) passed"
  return 0
}

# A cancelled job gets SIGTERM from the runner: stop the running tests, then still report every
# result that exists so far (finished tests keep their verdict, the rest are named as unfinished).
on_signal() {
  trap '' TERM INT
  echo "INTERRUPTED: stopping the running tests and reporting what finished" >&2
  local p; for p in $(jobs -p); do kill -TERM "$p" 2>/dev/null; done
  wait
  finish
  exit 143
}
trap on_signal TERM INT

echo "test group $GROUP: ${#PAIRS[@]} test file(s), up to $MAX in parallel, ${TIMEOUT_S}s per-test timeout"
i=0
for pair in "${PAIRS[@]}"; do
  while [ "$(jobs -rp | wc -l)" -ge "$MAX" ]; do wait -n; done
  run_one "$i" ${pair} &
  i=$((i + 1))
done
wait
finish
