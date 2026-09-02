#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for scripts/check-script-api-facts-drift.cjs (#439) —
# same shape as tests/check-ci-params-drift.test.sh: every case drives the
# REAL script end-to-end via --project-params/--repo-root, against synthetic
# fixtures built fresh per case under a scratch WORK_DIR — never this
# repository's own real tooling/, scripts/ or .claude/project_params.md (the
# check-script-api-facts-drift CI job is the one that runs the real script
# against the real tree).
#
# Usage: sh tests/check-script-api-facts-drift.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/scripts/check-script-api-facts-drift.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: guard script not found at $SCRIPT" >&2; exit 1; }

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-script-api-facts-drift-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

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

# assert_contains <label> <haystack> <needle-grep-pattern (plain -F match)>
assert_contains() {
  AC_LABEL="$1"
  AC_HAYSTACK="$2"
  AC_NEEDLE="$3"
  if printf '%s\n' "$AC_HAYSTACK" | grep -qF "$AC_NEEDLE"; then
    return 0
  fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$AC_LABEL]: expected output to contain [$AC_NEEDLE]
  got: [$AC_HAYSTACK]"
}

# run_checker <case-dir>
# Runs the real script against <case-dir>/project_params.md, with
# --repo-root <case-dir>. Sets RUN_RC and RUN_OUT (combined stdout+stderr).
run_checker() {
  RC_DIR="$1"
  RUN_RC=0
  RUN_OUT="$(node "$SCRIPT" \
    --project-params "$RC_DIR/project_params.md" \
    --repo-root "$RC_DIR" 2>&1)" || RUN_RC=$?
}

marker_line() {
  # $1 = bucket word
  printf '# Classified %s, Task #1 -- fixture marker.\n' "$1"
}

# ---------------------------------------------------------------------------
# Case 1: clean_pass — one tooling script and one scripts/ script, both
# correctly declared (Classified marker cross-check + literal endpoint
# presence + a "no-tool-yet" row with a real trackedBy, enumerated on stdout).
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/clean_pass"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "agent-facing"
  echo 'curl_auth() { :; }'
  echo 'echo "$HOST/api/v4/projects/$PROJECT/labels"'
} > "$CASE_DIR/tooling/sample.sh"
{
  echo '#!/usr/bin/env node'
  echo "// no Classified marker here on purpose -- scripts/ is never marked by #445"
  echo "const url = 'https://example.invalid/api/v4/projects/1/releases';"
} > "$CASE_DIR/scripts/publish.sh"
cat > "$CASE_DIR/project_params.md" <<'EOF'
```script-api-facts
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id/labels"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  },
  {
    "script": "scripts/publish.sh",
    "executionContext": "ci-only-by-directory",
    "endpoints": ["GET /projects/:id/releases"],
    "credential": "PUBLIC_PUBLISH_TOKEN.",
    "reasonKind": "no-tool-yet",
    "reason": "fixture debt row.",
    "trackedBy": 429
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "clean_pass: exit code" "0" "$RUN_RC"
assert_contains "clean_pass: OK line" "$RUN_OUT" "OK: 2 script-api-facts entries match"
assert_contains "clean_pass: no-tool-yet enumerated" "$RUN_OUT" "no-tool-yet"
assert_contains "clean_pass: no-tool-yet enumerated (script named)" "$RUN_OUT" "scripts/publish.sh:"
assert_contains "clean_pass: no-tool-yet enumerated (tracked)" "$RUN_OUT" "tracked by #429"

# ---------------------------------------------------------------------------
# Case 2: undeclared_candidate — a script that trips the API signal but has
# no declared entry at all.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/undeclared_candidate"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "human-only"
  echo 'echo "$HOST/api/v4/projects/$PROJECT"'
} > "$CASE_DIR/tooling/orphan.sh"
cat > "$CASE_DIR/project_params.md" <<'EOF'
```script-api-facts
[]
```
EOF
run_checker "$CASE_DIR"
assert_eq "undeclared_candidate: exit code" "1" "$RUN_RC"
assert_contains "undeclared_candidate: FOUND line" "$RUN_OUT" "undeclared_candidate	tooling/orphan.sh"

# ---------------------------------------------------------------------------
# Case 3: stale_entry — a declared entry whose file no longer trips the
# signal (the fixture stands in for "the endpoint was removed").
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/stale_entry"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "agent-facing"
  echo 'echo "nothing GitLab-shaped here any more"'
} > "$CASE_DIR/tooling/sample.sh"
cat > "$CASE_DIR/project_params.md" <<'EOF'
```script-api-facts
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id/labels"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "stale_entry: exit code" "1" "$RUN_RC"
assert_contains "stale_entry: FOUND line" "$RUN_OUT" "stale_entry	tooling/sample.sh"

# ---------------------------------------------------------------------------
# Case 4: missing_file — a declared entry naming a script that does not
# exist on disk at all.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/missing_file"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
cat > "$CASE_DIR/project_params.md" <<'EOF'
```script-api-facts
[
  {
    "script": "tooling/ghost.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id/labels"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "missing_file: exit code" "1" "$RUN_RC"
assert_contains "missing_file: FOUND line" "$RUN_OUT" "missing_file	tooling/ghost.sh"

# ---------------------------------------------------------------------------
# Case 5: context_mismatch — declared executionContext disagrees with the
# file's own live Classified marker.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/context_mismatch"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "human-only"
  echo 'echo "$HOST/api/v4/projects/$PROJECT"'
} > "$CASE_DIR/tooling/sample.sh"
cat > "$CASE_DIR/project_params.md" <<'EOF'
```script-api-facts
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "context_mismatch: exit code" "1" "$RUN_RC"
assert_contains "context_mismatch: FOUND line" "$RUN_OUT" "context_mismatch	tooling/sample.sh"

# ---------------------------------------------------------------------------
# Case 6: context_marker_missing — a tooling/ candidate with NO Classified
# marker in its own header at all.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/context_marker_missing"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  echo '# no marker at all'
  echo 'echo "$HOST/api/v4/projects/$PROJECT"'
} > "$CASE_DIR/tooling/sample.sh"
cat > "$CASE_DIR/project_params.md" <<'EOF'
```script-api-facts
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "context_marker_missing: exit code" "1" "$RUN_RC"
assert_contains "context_marker_missing: FOUND line" "$RUN_OUT" "context_marker_missing	tooling/sample.sh"

# ---------------------------------------------------------------------------
# Case 7: endpoint_not_found — a declared endpoint whose path segment is not
# literally present in the file any more.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/endpoint_not_found"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "agent-facing"
  echo 'echo "$HOST/api/v4/projects/$PROJECT/labels"'
} > "$CASE_DIR/tooling/sample.sh"
cat > "$CASE_DIR/project_params.md" <<'EOF'
```script-api-facts
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id/labels", "GET /projects/:id/protected_branches/:branch"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "endpoint_not_found: exit code" "1" "$RUN_RC"
assert_contains "endpoint_not_found: FOUND line" "$RUN_OUT" "endpoint_not_found	tooling/sample.sh	GET /projects/:id/protected_branches/:branch"

# ---------------------------------------------------------------------------
# Case 8: see_own_header — the escape valve for a script whose own header
# already enumerates a large endpoint surface; both the present and absent
# cases in one fixture pair.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/see_own_header_pass"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/usr/bin/env node'
  echo "// Classified agent-facing, Task #1 -- fixture marker."
  echo "const CONTRACT_POINTS = [];"
  echo "https.request('https://x/api/v4/projects/1');"
} > "$CASE_DIR/scripts/probe.cjs"
cat > "$CASE_DIR/project_params.md" <<'EOF'
```script-api-facts
[
  {
    "script": "scripts/probe.cjs",
    "executionContext": "ci-only-by-directory",
    "endpoints": ["SEE_OWN_HEADER: CONTRACT_POINTS"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "see_own_header_pass: exit code" "0" "$RUN_RC"

CASE_DIR="$WORK_DIR/see_own_header_fail"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/usr/bin/env node'
  echo "// Classified agent-facing, Task #1 -- fixture marker."
  echo "https.request('https://x/api/v4/projects/1');"
} > "$CASE_DIR/scripts/probe.cjs"
cat > "$CASE_DIR/project_params.md" <<'EOF'
```script-api-facts
[
  {
    "script": "scripts/probe.cjs",
    "executionContext": "ci-only-by-directory",
    "endpoints": ["SEE_OWN_HEADER: CONTRACT_POINTS"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "see_own_header_fail: exit code" "1" "$RUN_RC"
assert_contains "see_own_header_fail: FOUND line" "$RUN_OUT" "endpoint_not_found	scripts/probe.cjs	SEE_OWN_HEADER: CONTRACT_POINTS"

# ---------------------------------------------------------------------------
# Case 9: malformed_entry — a "no-tool-yet" entry with no trackedBy, and a
# "no-tool-possible" entry carrying a stray trackedBy.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/malformed_entry"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "agent-facing"
  echo 'echo "$HOST/api/v4/projects/$PROJECT"'
} > "$CASE_DIR/tooling/sample.sh"
cat > "$CASE_DIR/project_params.md" <<'EOF'
```script-api-facts
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-yet",
    "reason": "fixture, no trackedBy given on purpose.",
    "trackedBy": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "malformed_entry: exit code" "1" "$RUN_RC"
assert_contains "malformed_entry: FOUND line" "$RUN_OUT" "malformed_entry	tooling/sample.sh"

# ---------------------------------------------------------------------------
# Case 10: duplicate_entry — the same script declared twice.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/duplicate_entry"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  marker_line "agent-facing"
  echo 'echo "$HOST/api/v4/projects/$PROJECT"'
} > "$CASE_DIR/tooling/sample.sh"
cat > "$CASE_DIR/project_params.md" <<'EOF'
```script-api-facts
[
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  },
  {
    "script": "tooling/sample.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture, second copy.",
    "trackedBy": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "duplicate_entry: exit code" "1" "$RUN_RC"
assert_contains "duplicate_entry: FOUND line" "$RUN_OUT" "duplicate_entry	tooling/sample.sh"

# ---------------------------------------------------------------------------
# Case 11: scripts_dir_bad_context — a scripts/ entry NOT carrying the fixed
# "ci-only-by-directory" sentinel.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/scripts_dir_bad_context"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
{
  echo '#!/bin/sh'
  echo 'echo "$HOST/api/v4/projects/$PROJECT"'
} > "$CASE_DIR/scripts/publish.sh"
cat > "$CASE_DIR/project_params.md" <<'EOF'
```script-api-facts
[
  {
    "script": "scripts/publish.sh",
    "executionContext": "agent-facing",
    "endpoints": ["GET /projects/:id"],
    "credential": "GITLAB_TOKEN env var.",
    "reasonKind": "no-tool-possible",
    "reason": "fixture.",
    "trackedBy": null
  }
]
```
EOF
run_checker "$CASE_DIR"
assert_eq "scripts_dir_bad_context: exit code" "1" "$RUN_RC"
assert_contains "scripts_dir_bad_context: FOUND line" "$RUN_OUT" "malformed_entry	scripts/publish.sh"

# ---------------------------------------------------------------------------
# Case 12: fatal_block_missing — no fenced block at all, exit 2.
# ---------------------------------------------------------------------------
CASE_DIR="$WORK_DIR/fatal_block_missing"
mkdir -p "$CASE_DIR/tooling" "$CASE_DIR/scripts"
cat > "$CASE_DIR/project_params.md" <<'EOF'
Just prose, no fenced block at all.
EOF
run_checker "$CASE_DIR"
assert_eq "fatal_block_missing: exit code" "2" "$RUN_RC"
assert_contains "fatal_block_missing: ERROR line" "$RUN_OUT" "no \`\`\`script-api-facts block found"

# ---------------------------------------------------------------------------
if [ "$FAIL_COUNT" -eq 0 ]; then
  echo "OK: all check-script-api-facts-drift.cjs table-driven cases passed (clean_pass + undeclared_candidate + stale_entry + missing_file + context_mismatch + context_marker_missing + endpoint_not_found + see_own_header pass/fail + malformed_entry (no-tool-yet without trackedBy) + duplicate_entry + scripts_dir_bad_context + fatal_block_missing)"
  exit 0
fi

echo "$FAIL_COUNT case(s) failed:" >&2
printf '%s\n' "$FAILURES" >&2
exit 1
