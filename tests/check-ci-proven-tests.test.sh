#!/bin/sh
# ---------------------------------------------------------------------------
# Table-driven oracle for scripts/check-ci-proven-tests.sh (#944). Every case
# builds a scratch tests directory and runs the REAL script over it through
# --tests-dir; the real tests/ tree is never scanned here (the CI job and
# cheap-gate do that). This test performs no bootstrap.sh install itself, so
# it carries no ci-proven marker.
#
# Docs facts (docs/tooling) checked here:
#   SCR-13 - check-ci-proven-tests.sh keeps the header marker truthful both ways
#   SCR-14 - check-ci-proven-tests.sh detects a real install by one command line that runs bootstrap.sh
#            with --target and --tag (every path form, interpreter by name or path, options, trailing comment)
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
CHECK="$REPO_ROOT/scripts/check-ci-proven-tests.sh"
[ -f "$CHECK" ] || { echo "ERROR: check not found at $CHECK" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/check-ci-proven-tests-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
  - $1"; }

MARK='# ci-proven: real-bootstrap'
# RUN is split so this very file holds no contiguous install command line of its own
# (the check would otherwise read the fixtures below as this test performing an install).
RUN='bash "$BOOT''STRAP_SH"'
INSTALL="$RUN --target x --layers core --tag HEAD --source y"

# run_case <name> <expected-rc> <expected-substring-or-empty> — runs the check
# over $WORK_DIR/<name>/ (already populated by the caller).
run_case() {
  d="$WORK_DIR/$1"
  set +e
  OUT="$(sh "$CHECK" --tests-dir "$d" 2>&1)"
  RC=$?
  set -e
  [ "$RC" = "$2" ] || fail "$1: exit $RC, expected $2: $OUT"
  if [ -n "$3" ]; then
    case "$OUT" in *"$3"*) ;; *) fail "$1: output lacks '$3': $OUT" ;; esac
  fi
}

# mk <case> <file> <line>... — a test file whose body is the given lines.
mk() {
  c="$1"; f="$2"; shift 2
  mkdir -p "$WORK_DIR/$c"
  { printf '%s\n' '#!/bin/sh'; for l in "$@"; do printf '%s\n' "$l"; done; } > "$WORK_DIR/$c/$f"
}

# --- clean pass: a marked real install and an unrelated plain test ---------
mk clean a.test.sh "$MARK" 'set -eu' "$INSTALL"
mk clean b.test.sh 'set -eu' 'echo plain'
run_case clean 0 'check-ci-proven-tests: OK (1 marked, 2 files)'

# --- unmarked real install -> exit 1 naming the file -----------------------
mk unmarked u.test.sh 'set -eu' "$INSTALL"
run_case unmarked 1 'u.test.sh: unmarked real install'

# --- marker without a real install -> exit 1 naming the file ---------------
mk nomarkinstall m.test.sh "$MARK" 'set -eu' 'echo no install here'
run_case nomarkinstall 1 'm.test.sh: marker without a real install'

# --- marker below the header block does not count --------------------------
mk lowmarker l.test.sh 'set -eu' "$MARK" "$INSTALL"
run_case lowmarker 1 'l.test.sh: unmarked real install'

# --- boundary: not installs (unmarked, must pass) --------------------------
mk dryrun d.test.sh 'set -eu' 'bash "$BOOTSTRAP_SH" --target "$T" --tag HEAD --dry-run'
run_case dryrun 0 'OK (0 marked, 1 files)'

mk notag t.test.sh 'set -eu' 'bash "$BOOTSTRAP_SH" --target "$T" --source "$SRC"'
run_case notag 0 'OK (0 marked, 1 files)'

mk notarget g.test.sh 'set -eu' 'bash "$BOOTSTRAP_SH" --tag HEAD --source "$SRC"'
run_case notarget 0 'OK (0 marked, 1 files)'

mk commented c.test.sh 'set -eu' "  # $RUN --target x --tag HEAD"
run_case commented 0 'OK (0 marked, 1 files)'

mk stub s.test.sh 'set -eu' 'cat > "$SRC/bootstrap.sh" <<STUB' 'exit 0' 'STUB' 'bash "$SRC/stub-runner.sh" --target "$T" --tag HEAD'
run_case stub 0 'OK (0 marked, 1 files)'

mk readonly r.test.sh 'set -eu' 'grep -n -F -x "$X" "$BOOTSTRAP_SH"' 'sed -n 1,5p "$BOOTSTRAP_SH"'
run_case readonly 0 'OK (0 marked, 1 files)'

# --- boundary: a backslash-continued command IS an install -----------------
mkdir -p "$WORK_DIR/cont"
cat > "$WORK_DIR/cont/k.test.sh" <<EOF
#!/bin/sh
set -eu
$RUN \\
  --target x \\
  --tag HEAD
EOF
run_case cont 1 'k.test.sh: unmarked real install'

# --- boundary: --dry-run on a continued line is still not an install -------
mkdir -p "$WORK_DIR/contdry"
cat > "$WORK_DIR/contdry/k.test.sh" <<EOF
#!/bin/sh
set -eu
$RUN \\
  --target x --tag HEAD \\
  --dry-run
EOF
run_case contdry 0 'OK (0 marked, 1 files)'

# --- SCR-14 path and interpreter forms: each is a real install -------------
# P is split so this file holds no contiguous bootstrap path of its own.
P='boot''strap.sh'
form_case() { # <name> <command line> — an unmarked install, must be refused
  mk "$1" f.test.sh 'set -eu' "$2"
  run_case "$1" 1 'f.test.sh: unmarked real install'
}
form_case f-root "bash \"\$ROOT/$P\" --target x --tag HEAD"
form_case f-reporoot "sh \"\$REPO_ROOT/$P\" --target x --tag HEAD"
form_case f-dot "sh ./$P --target x --tag HEAD"
form_case f-bare "bash $P --target x --tag HEAD"
form_case f-abs "bash /opt/agent-core/$P --target x --tag HEAD"
form_case f-bootstrap-var "bash \"\$BOOTSTRAP\" --target x --tag HEAD"
form_case f-braced "bash \"\${BOOTSTRAP_SH}\" --target x --tag HEAD"
form_case f-opt "bash -x \"\$BOOTSTRAP_SH\" --target x --tag HEAD"
form_case f-opts "bash -e -x \"\$BOOTSTRAP_SH\" --target x --tag HEAD"
form_case f-abs-interp "/bin/bash \"\$BOOTSTRAP_SH\" --target x --tag HEAD"
form_case f-env "/usr/bin/env bash \"\$BOOTSTRAP_SH\" --target x --tag HEAD"
form_case f-sh-abs "/bin/sh \"\$BOOTSTRAP_SH\" --target x --tag HEAD"
form_case f-assign "OUT=\"\$(bash \"\$BOOTSTRAP_SH\" --target x --tag HEAD 2>&1)\" || RC=\$?"
form_case f-trailing-comment "$RUN --target x --tag HEAD  # not --dry-run"

# --- SCR-14 boundaries: not installs ---------------------------------------
mk b-dry-trailing b.test.sh 'set -eu' "$RUN --target x --tag HEAD --dry-run  # a comment"
run_case b-dry-trailing 0 'OK (0 marked, 1 files)'
mk b-other-script o.test.sh 'set -eu' 'bash ./other.sh --target x --tag HEAD'
run_case b-other-script 0 'OK (0 marked, 1 files)'
mk b-no-interp n.test.sh 'set -eu' "echo $P --target x --tag HEAD"
run_case b-no-interp 0 'OK (0 marked, 1 files)'
# A wrapper function defined elsewhere is documented as NOT detected: the flags sit on another line.
mk b-wrapper w.test.sh 'set -eu' "run() { $RUN \"\$@\"; }" 'run --target x --tag HEAD'
run_case b-wrapper 0 'OK (0 marked, 1 files)'
# ...and the same wrapper test, marked by hand, is a marker without a detectable install.
mk b-wrapper-marked w.test.sh "$MARK" 'set -eu' "run() { $RUN \"\$@\"; }" 'run --target x --tag HEAD'
run_case b-wrapper-marked 1 'w.test.sh: marker without a real install'

# --- exit 2 on a missing directory -----------------------------------------
set +e
sh "$CHECK" --tests-dir "$WORK_DIR/does-not-exist" >/dev/null 2>&1
RC=$?
set -e
[ "$RC" = 2 ] || fail "missing dir: exit $RC, expected 2"

# --- the real tree is clean (the same verdict cheap-gate relies on) --------
set +e
OUT="$(sh "$CHECK" 2>&1)"
RC=$?
set -e
[ "$RC" = 0 ] || fail "real tests/ tree: exit $RC: $OUT"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all check-ci-proven-tests.sh table-driven cases passed (clean pass, unmarked install and marker-without-install each exit 1 naming the file, marker below the header ignored, --dry-run / missing --tag / missing --target / commented-out line / fixture stub / text extraction not installs, backslash-continued install caught and its --dry-run twin not, SCR-14 forms (every bootstrap path form, interpreter by name/path/env, options, trailing --dry-run comment ignored, wrapper function documented undetected), exit 2 on a missing directory, real tree clean)"
