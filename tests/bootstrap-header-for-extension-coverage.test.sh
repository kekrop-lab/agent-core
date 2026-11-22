#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Table-driven oracle for agent-core Task #622 (Issue #619's Proposal 2):
# proves that every distinct file extension actually vendored under
# `core/`, `stack/` and `tooling/` has its own EXPLICIT `case` arm in
# bootstrap.sh's `header_for()` — never one silently reached through the
# `*)` default. #621 fixed the one instance of this class Issue #619 found
# (`.json` falling through to a guessed `<!-- -->` HTML-comment header,
# corrupting every `.json` file this repository ships once vendored into a
# consumer). #621 deliberately left the underlying gap open: `header_for()`
# still has no mechanical proof that the NEXT structured format anyone adds
# under a vendored layer gets its own case too — this file is that proof.
#
# WHAT THIS FILE CHECKS, AND HOW. The REAL `header_for()` body is extracted
# out of the REAL bootstrap.sh by anchor line range (the identical
# technique tests/bootstrap-mcp-gitlab-config-seed.test.sh's own Part B
# already uses for the same function) — never a hand-copied lookalike, so a
# future reshaping of the real function is picked up here automatically
# instead of this oracle quietly testing a stale copy of itself. From that
# extracted text, every `*.<ext>` glob token appearing in a `case` PATTERN
# (never inside a comment — none of header_for()'s own comments use the
# leading-asterisk glob form, they say ".json", not "*.json", so this
# extraction cannot be confused by prose) is collected into the set of
# EXPLICITLY CASED extensions. Separately, `git ls-files -- core stack
# tooling` against the real, current tree yields the set of extensions
# ACTUALLY VENDORED today. Anything in the second set but not the first is
# named and fails the run.
#
# This is a STRUCTURAL check of the case-arm text itself, deliberately, not
# a check of header_for()'s RUNTIME behaviour alone: the loud "no
# header_for() case for $1" stderr warning is itself part of #621's fix
# (the pre-#621 default arm was silent), so a check keyed only on that
# warning's presence would read the pre-#621 function as "nothing missing"
# (no case ever warned, whether it hit an explicit arm or the silent
# default) and never go red against the exact bug this Task exists to
# guard. The structural check has no such blind spot — it fails identically
# whether the default arm is loud or silent, because it never runs the
# default arm to find out; it only asks whether an explicit arm exists.
# Verified directly against a real copy of the pre-#621 header_for() body
# (`git show 463fa47d:bootstrap.sh`, the commit immediately before #621's
# fix landed): that body's default arm was `*) printf '<!-- %s -->' ...`
# with no case for `.json` or `.md` at all — this file's own extraction
# logic, run against that copy, names exactly those two extensions missing,
# never silently passing (the Task's own explicit demand — "a guard that
# passes against the exact bug it was written for is not a guard").
#
# A SECOND, independent, behavioural check runs alongside the structural
# one (Part B below): the REAL, extracted header_for() is actually invoked
# for every real extension, and its stderr is asserted to carry NO
# fallthrough warning — plus a synthetic, deliberately unregistered
# extension is asserted TO produce the warning, proving the mechanism
# itself is not vacuously silent (a differential sanity check on the
# warning text, not a substitute for Part A's structural proof, which is
# what actually catches a bug shaped like #619).
#
# Usage: bash tests/bootstrap-header-for-extension-coverage.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   TOOL-VEND-3 (every vendored extension has its own explicit header_for case)
#   TOOL-VEND-1 (the cased extensions are the ones the header syntax table lists)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/text-match.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
BOOTSTRAP_SH="${BOOTSTRAP_SH:-$REPO_ROOT/bootstrap.sh}"

[ -f "$BOOTSTRAP_SH" ] || { echo "ERROR: bootstrap.sh not found at $BOOTSTRAP_SH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/bootstrap-header-for-extension-coverage-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

# === Extract Part A (HEADER_TEXT) and Part B (header_for()) from the REAL
# bootstrap.sh — same anchors/technique as
# tests/bootstrap-mcp-gitlab-config-seed.test.sh's own Part A/Part B. ======
HEADER_TEXT_LINE_TEXT='HEADER_TEXT="VENDORED from agent-core@$TAG — do not edit here; open a task in agent-core"'
HEADER_TEXT_LINE_NO="$(grep -n -F -x "$HEADER_TEXT_LINE_TEXT" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$HEADER_TEXT_LINE_NO" ] || {
  echo "ERROR: could not locate the HEADER_TEXT assignment in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PART_A_FILE="$WORK_DIR/part-a.sh"
sed -n "${HEADER_TEXT_LINE_NO}p" "$BOOTSTRAP_SH" > "$PART_A_FILE"

HEADER_FOR_START='header_for() {'
HEADER_FOR_START_LINE="$(grep -n -F -x "$HEADER_FOR_START" "$BOOTSTRAP_SH" | head -1 | cut -d: -f1 || true)"
[ -n "$HEADER_FOR_START_LINE" ] || {
  echo "ERROR: could not locate header_for() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
HEADER_FOR_END_LINE="$(awk -v start="$HEADER_FOR_START_LINE" 'NR > start && $0 == "}" { print NR; exit }' "$BOOTSTRAP_SH")"
[ -n "$HEADER_FOR_END_LINE" ] || {
  echo "ERROR: could not locate the end of header_for() in $BOOTSTRAP_SH — has it been reshaped?" >&2
  exit 1
}
PART_B_FILE="$WORK_DIR/part-b.sh"
sed -n "${HEADER_FOR_START_LINE},${HEADER_FOR_END_LINE}p" "$BOOTSTRAP_SH" > "$PART_B_FILE"
grep -q '^header_for() {$' "$PART_B_FILE" || {
  echo "ERROR: extracted header_for() does not define header_for() — extraction is desynced" >&2
  cat "$PART_B_FILE" >&2
  exit 1
}

run_header_for() {
  # Prints stdout on fd1, leaves stderr for the caller to redirect. TAG must
  # already be set in the environment BEFORE Part A runs (Part A's own
  # HEADER_TEXT assignment references $TAG directly) — same discipline as
  # tests/bootstrap-mcp-gitlab-config-seed.test.sh's own run_header_for().
  local path="$1"
  TAG="v9.9.9-test" bash -c '
    set -eu
    . "'"$PART_A_FILE"'"
    . "'"$PART_B_FILE"'"
    header_for "$1"
  ' _ "$path"
}

# === Part A — structural check: every real extension has an explicit
# `*.<ext>` case-pattern token in the extracted header_for() body. =========
CASED_RAW="$(grep -oE '\*\.[A-Za-z0-9_]+' "$PART_B_FILE" | sed 's/^\*\.//' | tr '[:upper:]' '[:lower:]' | sort -u)"
[ -n "$CASED_RAW" ] || {
  echo "ERROR: no '*.<ext>' case-pattern tokens found in the extracted header_for() body — extraction is desynced" >&2
  exit 1
}

REAL_FILES="$(cd "$REPO_ROOT" && git ls-files -- core stack tooling)"
[ -n "$REAL_FILES" ] || {
  echo "ERROR: 'git ls-files -- core stack tooling' returned nothing — this check has nothing to verify against" >&2
  exit 1
}

REAL_EXT_LIST="$WORK_DIR/real-extensions"
: > "$REAL_EXT_LIST"
NO_EXT_FILES=""
NAMED_NO_EXT_FILES=""
while IFS= read -r f; do
  [ -n "$f" ] || continue
  case "$f" in
    *.*) printf '%s\n' "${f##*.}" | tr '[:upper:]' '[:lower:]' >> "$REAL_EXT_LIST" ;;
    *)
      # An extensionless file is acceptable only when its file name has its own explicit case arm in
      # header_for() (a `Dockerfile` has no extension to dispatch on); the runtime probe below confirms the
      # arm yields a header and no fallthrough warning.
      if grep -qE "^[[:space:]]*(${f##*/}\\|)?(\\*/)?${f##*/}\\)" "$PART_B_FILE"; then
        NAMED_NO_EXT_FILES="$NAMED_NO_EXT_FILES
$f"
      else
        NO_EXT_FILES="$NO_EXT_FILES
$f"
      fi
      ;;
  esac
done <<EOF_FILES
$REAL_FILES
EOF_FILES

if [ -n "$NO_EXT_FILES" ]; then
  fail "every vendored file carries an extension header_for() can dispatch on" \
    "found extensionless path(s), which header_for() cannot case on at all:$NO_EXT_FILES"
fi

REAL_EXTENSIONS="$(sort -u "$REAL_EXT_LIST")"

MISSING=""
while IFS= read -r ext; do
  [ -n "$ext" ] || continue
  if ! text_has_line "$CASED_RAW" "$ext"; then
    MISSING="$MISSING $ext"
  fi
done <<EOF_EXT
$REAL_EXTENSIONS
EOF_EXT

if [ -n "$MISSING" ]; then
  fail "header_for() carries an explicit case arm for every vendored extension" \
    "extension(s) with NO explicit case arm — would fall through to the '*)' default: $MISSING"
fi

# === Part B — behavioural sanity check: header_for(), actually run, warns
# on stderr for NEITHER a real extension NOR a mis-cased one, but DOES warn
# for a deliberately-unregistered one — proving the fallthrough warning
# text this checks against is not itself vacuous. ==========================
STDERR_FILE="$WORK_DIR/stderr.txt"

while IFS= read -r ext; do
  [ -n "$ext" ] || continue
  : > "$STDERR_FILE"
  run_header_for "probe.$ext" 2>"$STDERR_FILE" >/dev/null || true
  if grep -q 'no header_for() case for' "$STDERR_FILE"; then
    fail "header_for(): no fallthrough warning for a real extension" \
      "probe.$ext triggered the '*)' default fallthrough warning"
  fi
done <<EOF_EXT2
$REAL_EXTENSIONS
EOF_EXT2

# The extensionless files cased by name (a Dockerfile): header_for() stamps them, with no fallthrough warning.
while IFS= read -r f; do
  [ -n "$f" ] || continue
  : > "$STDERR_FILE"
  HEADER_OUT="$(run_header_for "$f" 2>"$STDERR_FILE" || true)"
  if grep -q 'no header_for() case for' "$STDERR_FILE"; then
    fail "header_for(): no fallthrough warning for a file cased by name" "$f triggered the '*)' default fallthrough warning"
  fi
  case "$HEADER_OUT" in
    "# VENDORED from agent-core@v9.9.9-test"*) ;;
    *) fail "header_for(): a file cased by name gets a # header" "$f got [$HEADER_OUT]" ;;
  esac
done <<EOF_NAMED
$NAMED_NO_EXT_FILES
EOF_NAMED

BOGUS_EXT="totally-bogus-ext-agent-core-622"
: > "$STDERR_FILE"
run_header_for "probe.$BOGUS_EXT" 2>"$STDERR_FILE" >/dev/null || true
grep -q 'no header_for() case for' "$STDERR_FILE" || \
  fail "header_for(): the fallthrough warning itself still fires for a genuinely uncased extension" \
    "probe.$BOGUS_EXT produced no fallthrough warning — the differential check above would never detect a real gap"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: bootstrap.sh's header_for() carries an explicit case arm for every extension actually vendored under core/stack/tooling (structural check of the real case-pattern text, not runtime behaviour alone — verified separately to go red against the pre-#621 header_for() body, which had no case for .json or .md), no vendored extension triggers the '*)' default fallthrough warning at runtime, and a genuinely uncased extension still does (the warning mechanism itself is proven live, not vacuous)"
