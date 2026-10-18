#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Regression oracle for stack/java/tooling/qodana-local.sh (Task #886, parent
# Issue #880): a file whose name starts with '-' ("-x", "--foo") must reach the
# disposable copy. GNU tar reads a `-T` list line starting with '-' as an
# option, so the unfixed script dropped such a file or died on a tar option
# error; the copy then no longer held what git ls-files lists.
#
# Separate file from tests/qodana-local.test.sh so the bug has its own
# (test file, fact) pair. Reuses that file's stub-docker approach: the stub
# records the files it sees inside the mounted project copy.
#
# Deliberately at the repository ROOT, outside every vendored layer. Runs
# against the WORKING TREE copy of the script (override with
# QODANA_LOCAL_SCRIPT). Picked up by the `tests-core` CI job (BusyBox tar);
# also meaningful under GNU tar. Needs bash, git, tar, find, sort only.
#
# Usage: bash tests/qodana-local-dash-names.test.sh
# Exit: 0 and a single OK line on a clean run; non-zero with the failed cases.
#
# Docs facts (docs/vendoring) checked here:
#   VEN-QOD-6 - qodana-local.sh keeps results and JDK directories outside the working tree and prints the verdict and the report path
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SUBJECT="${QODANA_LOCAL_SCRIPT:-$REPO_ROOT/stack/java/tooling/qodana-local.sh}"
[ -f "$SUBJECT" ] || { echo "ERROR: qodana-local.sh not found at $SUBJECT" >&2; exit 1; }

WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/qodana-dash-test.XXXXXX")"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

BIN="$WORK_DIR/bin"
mkdir -p "$BIN"
cat >"$BIN/docker" <<'STUB'
#!/bin/sh
case "$1" in
  run) ;;
  inspect) exit 1 ;;
  *) exit 0 ;;
esac
for a in "$@"; do
  case "$a" in
    *:/data/project) PROJ_HOST="${a%:/data/project}" ;;
    *:/data/results) RESULTS_HOST="${a%:/data/results}" ;;
  esac
done
(cd "$PROJ_HOST" && find . -path ./.git -prune -o -type f -print | LC_ALL=C sort) >"$FAKE_LOG.files"
cp "$FAKE_SARIF" "$RESULTS_HOST/qodana.sarif.json"
# The project model of a healthy run (VEN-QOD-11/12): the verdict needs it.
mkdir -p "$RESULTS_HOST/projectStructure"
printf '%s\n' '{"libraries":[{"ideaName":"Maven: g:a:1","unresolved":false}]}' >"$RESULTS_HOST/projectStructure/Maven.json"
mkdir -p "$RESULTS_HOST/report"
echo "<html></html>" >"$RESULTS_HOST/report/index.html"
exit 0
STUB
chmod +x "$BIN/docker"

printf '%s' '{"version":"2.1.0","runs":[{"invocations":[{"exitCode":0}],"results":[]}]}' >"$WORK_DIR/clean.sarif.json"

P="$WORK_DIR/proj"
mkdir -p "$P"
git init --quiet "$P"
echo plain >"$P/plain.txt"
echo a >"$P/--foo"
echo b >"$P/-x"
git -C "$P" -c core.autocrlf=false add -A -- plain.txt ./--foo ./-x
# One dash-named file stays untracked: --others goes through the same list.
echo c >"$P/--untracked"

R_RC=0
R_OUT="$(cd "$P" && PATH="$BIN:$PATH" QODANA_IMAGE="example/qodana:test" FAKE_LOG="$WORK_DIR/d.log" \
  FAKE_SARIF="$WORK_DIR/clean.sarif.json" QODANA_LOCAL_CACHE_ROOT="$WORK_DIR/cache" bash "$SUBJECT" 2>&1)" || R_RC=$?
[ "$R_RC" -eq 0 ] || fail "dash names: exit" "expected 0, got $R_RC: $R_OUT"
FILES="$(cat "$WORK_DIR/d.log.files" 2>/dev/null || true)"
for n in ./plain.txt ./--foo ./-x ./--untracked; do
  case "
$FILES
" in
    *"
$n
"*) ;;
    *) fail "dash names: $n present in the copy" "missing from: $FILES" ;;
  esac
done

if [ "$FAIL_COUNT" -ne 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: qodana-local.sh copies tracked and untracked files whose names start with '-' (--foo, -x, --untracked) into the disposable copy"
