#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tests/lib/wait-for-log-line.sh (agent-core Task #1031), the bounded wait-until the supervisor test uses before it
# reads the supervisor's log. It replaces a fixed `sleep 1` that failed on a loaded runner whenever node start-up took longer
# than a second.
#
#   MCP-DIAG-17 — reports are redacted at startup, before the child is spawned: the supervisor test can prove that only if it
#                 reads the log after the supervisor has really started, however long that takes
#
# Cases: a line already present is found at once; a line written LATER than the old one-second sleep (1.5 s) is still found
# inside the bound; a line that never comes is reported as absent after the bound, not waited on forever; a missing file is
# absent, not an error.
#
# Lives at the repository ROOT; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list, the
# tests/mcp-gitlab-*.test.sh glob). Needs sh.
#
# Usage: sh tests/mcp-gitlab-wait-for-log-line.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
. "$SCRIPT_DIR/lib/wait-for-log-line.sh"

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-wait-for-log-line-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
LOG="$WORK_DIR/x.log"

# 1. already present
printf '%s\n' '[supervisor] starting pid=1' > "$LOG"
if wait_for_log_line "$LOG" '[supervisor] starting' 5; then
  echo "PASS MCP-DIAG-17 wait-finds-a-line-that-is-already-present"
else
  echo "FAIL MCP-DIAG-17 wait-finds-a-line-that-is-already-present"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi

# 2. appears after 1.5 s (later than the old fixed sleep), inside a 4 s bound; the file does not exist until then
rm -f "$LOG"
( sleep 1.5; printf '%s\n' '[supervisor] starting pid=2' > "$LOG" ) &
WRITER_PID=$!
if wait_for_log_line "$LOG" '[supervisor] starting' 40; then
  echo "PASS MCP-DIAG-17 wait-finds-a-line-written-later-than-the-old-one-second-sleep"
else
  echo "FAIL MCP-DIAG-17 wait-finds-a-line-written-later-than-the-old-one-second-sleep"
  FAIL_COUNT=$((FAIL_COUNT + 1))
fi
wait "$WRITER_PID" 2>/dev/null || true

# 3. never appears: absent after the bound (the file exists but has other text, so a match on the file alone is not enough)
printf '%s\n' '[supervisor] heartbeat' > "$LOG"
if wait_for_log_line "$LOG" '[supervisor] starting' 3; then
  echo "FAIL MCP-DIAG-17 wait-reports-absent-for-a-line-that-never-comes"
  FAIL_COUNT=$((FAIL_COUNT + 1))
else
  echo "PASS MCP-DIAG-17 wait-reports-absent-for-a-line-that-never-comes"
fi

# 4. missing file is absent, not an error under set -e
rm -f "$LOG"
if wait_for_log_line "$LOG" '[supervisor] starting' 2; then
  echo "FAIL MCP-DIAG-17 wait-reports-absent-for-a-missing-file"
  FAIL_COUNT=$((FAIL_COUNT + 1))
else
  echo "PASS MCP-DIAG-17 wait-reports-absent-for-a-missing-file"
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "FAIL: $FAIL_COUNT wait-for-log-line case(s) failed (see PASS/FAIL lines above)"
  exit 1
fi
echo "OK: wait_for_log_line finds a present line, a late line inside the bound, and reports a never-written line and a missing file as absent"
