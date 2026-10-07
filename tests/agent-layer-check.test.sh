#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for stack/java/tooling/AgentLayerCheck.java (agent-core
# Task #657, parent Issue #656) -- the single source of the agent-layer
# build-time sanity check, replacing the retired Groovy validator that used
# to live inside this repository's own root pom.xml. Runs the REAL file via
# JEP 330 single-file source-launch (`java AgentLayerCheck.java <args>`),
# exactly the way a producer's own pom.xml runs it through exec-maven-plugin
# -- never a hand-rolled reimplementation of its parsing/validation logic.
#
# Deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) -- this repository's own table-driven test convention
# (tests/mcp-gitlab-*.test.sh, merge-gate-legs.test.sh, ...): nothing here is
# added to .claude/instructions.yml and the drift manifest does not grow.
#
# Self-contained/offline: no network, no mvn -- only `java` (JDK 11+) on
# PATH, which AgentLayerCheck.java itself requires nothing beyond. Every
# fixture is a throwaway directory under this file's own WORK_DIR.
#
# Usage: sh tests/agent-layer-check.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
#
# Docs facts (docs/vendoring) checked here:
#   VEN-STK-4 - AgentLayerCheck.java validates one agent-layer directory and reports its marker
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else -- see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
CHECK_SCRIPT="$REPO_ROOT/stack/java/tooling/AgentLayerCheck.java"

[ -f "$CHECK_SCRIPT" ] || { echo "ERROR: AgentLayerCheck.java not found at $CHECK_SCRIPT" >&2; exit 1; }
command -v java >/dev/null 2>&1 || { echo "ERROR: java not found on PATH (JDK 11+ required)" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/agent-layer-check-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

# run_check <layer-dir> [--marker-only] -- invokes the real check, capturing
# stdout/stderr/exit code into CHECK_STDOUT/CHECK_STDERR/CHECK_EXIT for the
# assertions below. Never lets a non-zero exit trip this file's own set -e.
run_check() {
  CHECK_STDOUT="$WORK_DIR/.stdout"
  CHECK_STDERR="$WORK_DIR/.stderr"
  set +e
  java "$CHECK_SCRIPT" "$@" >"$CHECK_STDOUT" 2>"$CHECK_STDERR"
  CHECK_EXIT=$?
  set -e
}

# assert_case <name> <expected-exit> <expected-stream: out|err> <expected-substring>
assert_case() {
  AC_NAME="$1"
  AC_EXPECTED_EXIT="$2"
  AC_STREAM="$3"
  AC_SUBSTR="$4"

  if [ "$AC_STREAM" = "out" ]; then
    AC_FILE="$CHECK_STDOUT"
  else
    AC_FILE="$CHECK_STDERR"
  fi

  AC_OK=1
  if [ "$CHECK_EXIT" -ne "$AC_EXPECTED_EXIT" ]; then
    AC_OK=0
  fi
  if [ -n "$AC_SUBSTR" ] && ! grep -qF "$AC_SUBSTR" "$AC_FILE"; then
    AC_OK=0
  fi

  if [ "$AC_OK" -eq 1 ]; then
    echo "  ok: $AC_NAME"
  else
    FAIL_COUNT=$((FAIL_COUNT + 1))
    FAILURES="$FAILURES
FAIL [$AC_NAME]: expected exit=$AC_EXPECTED_EXIT and $AC_STREAM containing [$AC_SUBSTR]
  actual exit=$CHECK_EXIT
  stdout: $(cat "$CHECK_STDOUT" 2>/dev/null || true)
  stderr: $(cat "$CHECK_STDERR" 2>/dev/null || true)"
  fi
}

# ===========================================================================
# Fixtures -- one throwaway directory per case, built fresh so no case can
# see another's leftovers.
# ===========================================================================

VALID_DIR="$WORK_DIR/valid"
mkdir -p "$VALID_DIR"
cat > "$VALID_DIR/index.md" <<'EOF'
<!-- machine-facing: auto-read by every role's SKILL.md Project Patterns rule. -->
<!-- agent-core-min-version: v2.8.0 -->
# Test Library -- Agent Layer

| role | file | when |
|---|---|---|
| coder | overview.md | always |
EOF
cat > "$VALID_DIR/overview.md" <<'EOF'
Fixture content.
EOF

MISSING_INDEX_DIR="$WORK_DIR/missing-index"
mkdir -p "$MISSING_INDEX_DIR"

MISSING_FILE_DIR="$WORK_DIR/missing-file"
mkdir -p "$MISSING_FILE_DIR"
cat > "$MISSING_FILE_DIR/index.md" <<'EOF'
# Test Library -- Agent Layer

| role | file | when |
|---|---|---|
| coder | overview.md | always |
EOF

EMPTY_TABLE_DIR="$WORK_DIR/empty-table"
mkdir -p "$EMPTY_TABLE_DIR"
cat > "$EMPTY_TABLE_DIR/index.md" <<'EOF'
# Test Library -- Agent Layer

No table here at all.
EOF

DUP_MARKER_DIR="$WORK_DIR/dup-marker"
mkdir -p "$DUP_MARKER_DIR"
cat > "$DUP_MARKER_DIR/index.md" <<'EOF'
<!-- agent-core-min-version: v2.8.0 -->
<!-- agent-core-min-version: v2.9.0 -->
# Test Library -- Agent Layer

| role | file | when |
|---|---|---|
| coder | overview.md | always |
EOF
cat > "$DUP_MARKER_DIR/overview.md" <<'EOF'
Fixture content.
EOF

BAD_MARKER_DIR="$WORK_DIR/bad-marker"
mkdir -p "$BAD_MARKER_DIR"
cat > "$BAD_MARKER_DIR/index.md" <<'EOF'
<!-- agent-core-min-version: 2.8.0 -->
# Test Library -- Agent Layer

| role | file | when |
|---|---|---|
| coder | overview.md | always |
EOF
cat > "$BAD_MARKER_DIR/overview.md" <<'EOF'
Fixture content.
EOF

MARKER_AFTER_TABLE_DIR="$WORK_DIR/marker-after-table"
mkdir -p "$MARKER_AFTER_TABLE_DIR"
cat > "$MARKER_AFTER_TABLE_DIR/index.md" <<'EOF'
# Test Library -- Agent Layer

| role | file | when |
|---|---|---|
| coder | overview.md | always |
<!-- agent-core-min-version: v2.8.0 -->
EOF
cat > "$MARKER_AFTER_TABLE_DIR/overview.md" <<'EOF'
Fixture content.
EOF

# Tight, differently-spaced header ("|role|file|when|", no interior spaces) --
# the role table's own boundary is a GENERIC "starts with | and ends with |"
# shape, never a literal match against the canonical header text (mirrors
# the parity note this check's own retired bash sibling, agent-layers-sync.sh,
# already documents for the identical detection rule). A marker placed after
# this tight header must still be rejected as misplaced.
TIGHT_HEADER_DIR="$WORK_DIR/tight-header-marker-after"
mkdir -p "$TIGHT_HEADER_DIR"
cat > "$TIGHT_HEADER_DIR/index.md" <<'EOF'
# Test Library -- Agent Layer

|role|file|when|
|---|---|---|
|coder|overview.md|always|
<!-- agent-core-min-version: v2.8.0 -->
EOF
cat > "$TIGHT_HEADER_DIR/overview.md" <<'EOF'
Fixture content.
EOF

NO_MARKER_DIR="$WORK_DIR/no-marker"
mkdir -p "$NO_MARKER_DIR"
cat > "$NO_MARKER_DIR/index.md" <<'EOF'
# Test Library -- Agent Layer

| role | file | when |
|---|---|---|
| coder | overview.md | always |
EOF
cat > "$NO_MARKER_DIR/overview.md" <<'EOF'
Fixture content.
EOF

# ===========================================================================
# Full-mode cases
# ===========================================================================

run_check "$VALID_DIR"
assert_case "full: valid layer succeeds" 0 out "is a valid agent-layer directory"

run_check "$WORK_DIR/does-not-exist"
assert_case "full: missing directory" 1 err "does not exist or is not a directory"

run_check "$MISSING_INDEX_DIR"
assert_case "full: directory exists, index.md missing" 1 err "index.md is missing"

run_check "$MISSING_FILE_DIR"
assert_case "full: index.md names a file that is not present" 1 err "names file(s) not present under"

run_check "$EMPTY_TABLE_DIR"
assert_case "full: role table names no files" 1 err "names no files in its role table"

run_check "$DUP_MARKER_DIR"
assert_case "full: marker declared twice" 1 err "declares the agent-core-min-version marker 2 times"

run_check "$BAD_MARKER_DIR"
assert_case "full: marker missing its leading v" 1 err "malformed agent-core-min-version marker"

run_check "$MARKER_AFTER_TABLE_DIR"
assert_case "full: marker positioned after the role table header" 1 err "must appear before the role table header row"

run_check "$TIGHT_HEADER_DIR"
assert_case "full: a tight differently-spaced header still marks the table boundary" 1 err "must appear before the role table header row"

# ===========================================================================
# --marker-only mode cases
# ===========================================================================

run_check "$VALID_DIR" --marker-only
assert_case "marker-only: reports the marker version" 0 out "MARKER_VERSION=2.8.0"

run_check "$NO_MARKER_DIR" --marker-only
assert_case "marker-only: no marker in an otherwise-valid layer" 0 out "MARKER_ABSENT"

run_check "$MISSING_INDEX_DIR" --marker-only
assert_case "marker-only: index.md itself absent -- nothing to check" 0 out "MARKER_ABSENT"

run_check "$DUP_MARKER_DIR" --marker-only
assert_case "marker-only: duplicate marker is still an error" 1 err "declares the agent-core-min-version marker 2 times"

run_check "$MISSING_FILE_DIR" --marker-only
assert_case "marker-only: skips the missing-file check entirely" 0 out "MARKER_ABSENT"

# ===========================================================================
# Usage errors
# ===========================================================================

run_check
assert_case "usage: no arguments" 1 err "Usage: java AgentLayerCheck.java"

run_check "$VALID_DIR" --bogus-flag
assert_case "usage: unrecognized second argument" 1 err "Usage: java AgentLayerCheck.java"

run_check "$VALID_DIR" --marker-only extra
assert_case "usage: too many arguments" 1 err "Usage: java AgentLayerCheck.java"

# ===========================================================================
# Verdict
# ===========================================================================

if [ "$FAIL_COUNT" -gt 0 ]; then
  echo "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all AgentLayerCheck.java table-driven cases passed (valid layer, missing directory, missing index.md, missing referenced file, empty role table, duplicate/malformed/misplaced compatibility marker, a tight differently-spaced header still marking the table boundary, --marker-only reporting the version/absence/duplicate-error while skipping file-completeness checks, and every usage-error shape)"
