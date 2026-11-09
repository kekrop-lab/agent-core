# tests/lib/wait-for-log-line.sh -- bounded wait until a log file contains a line (Task #1031; fact MCP-DIAG-17).
# Sourced (no shebang on purpose) by tests/mcp-gitlab-supervisor.test.sh and covered by
# tests/mcp-gitlab-wait-for-log-line.test.sh.
#
# WHY: the supervisor-test scenario that proves the STARTUP sweep (MCP-DIAG-17: a report is redacted at startup, before the
# child is spawned) has to read the supervisor's log while its child is still alive. A fixed `sleep 1` before that read
# assumed node start-up plus the supervisor's mkdir/sweep/spawn always finishes inside one second; on a loaded runner it does
# not (measured: up to ~0.96 s on a 24-burner loaded machine, and a 1.5 s start delay fails the old check every time), so the
# check failed although the supervisor was fine. The supervisor writes its "starting" line only AFTER the startup sweep and
# the spawn, so waiting for that line is also the right readiness signal: when it is present the sweep has run.

# wait_for_log_line <file> <fixed-string> <tenths-of-a-second>
# Polls every 0.1 s until <file> exists and contains <fixed-string> (grep -F), at most <tenths-of-a-second> polls.
# Returns 0 as soon as the line is present, 1 when the bound is spent. Prints nothing.
wait_for_log_line() {
  wfll_file=$1
  wfll_needle=$2
  wfll_polls=$3
  wfll_i=0
  while [ "$wfll_i" -lt "$wfll_polls" ]; do
    if [ -f "$wfll_file" ] && grep -qF -- "$wfll_needle" "$wfll_file" 2>/dev/null; then
      return 0
    fi
    sleep 0.1
    wfll_i=$((wfll_i + 1))
  done
  # one last look, so a line written during the final sleep is not missed
  [ -f "$wfll_file" ] && grep -qF -- "$wfll_needle" "$wfll_file" 2>/dev/null
}
