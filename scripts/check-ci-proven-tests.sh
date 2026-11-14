#!/bin/sh
# ---------------------------------------------------------------------------
# check-ci-proven-tests.sh — keeps the "CI-proven" header marker on tests/*.test.sh
# truthful, in both directions (Task #944, part of #943).
#
# WHY. A test that performs a real bootstrap.sh install (a full vendoring run
# into a scratch consumer) takes 3-43 minutes on the loaded local Windows
# machine and under a minute in CI. Roles therefore do not run such a test
# locally: the MR pipeline proves it (the role patterns under
# .claude/skills/*/project_patterns.md state the rule). That rule needs a
# machine-readable list of those tests; this is it.
#
# THE MARKER: the exact line
#     # ci-proven: real-bootstrap
# inside the file's leading comment block (the unbroken run of "#" and blank
# lines at the top, shebang included). Nowhere else counts.
#
# DETECTION RULE — a test "performs a real install" when, after joining
# backslash-continued lines, ignoring whole-line comments and cutting a
# trailing " # ..." comment off every line, some single command line:
#   1. runs bootstrap.sh itself: "sh" or "bash" (by name or by path such as
#      /bin/bash, with any number of "-x"-style options) followed by a
#      bootstrap.sh of any path form: "$BOOTSTRAP_SH", "$BOOTSTRAP",
#      "$REPO_ROOT/bootstrap.sh", "$ROOT/bootstrap.sh", ./bootstrap.sh,
#      /abs/path/bootstrap.sh or a bare bootstrap.sh (braces/quotes allowed);
#      AND
#   2. carries both --target and --tag (an install needs a target and a
#      pinned tag); AND
#   3. does not carry --dry-run (outside the cut-off trailing comment).
# Where the line is drawn, explicitly:
#   * NOT an install: a refusal/usage probe (no --target, or --target without
#     --tag, "-h"); a --dry-run or preflight-only use; reading or extracting
#     text from bootstrap.sh (grep/sed/awk/node on the file, "eval" of its
#     CI_BEGIN/CI_END lines); a STUB bootstrap.sh a test writes into a fixture
#     source tree; a mere mention in a comment.
#   * IS an install: any line meeting 1-3, even when the same run is expected
#     to fail later (a half-deleted block case still performs the vendoring
#     up to that point). One such line anywhere in the file is enough.
#   * NOT DETECTED (a known hole, the test carries the marker by hand): an
#     install made through a shell function or wrapper defined elsewhere
#     ("run() { bash \"$BOOTSTRAP_SH\" \"$@\"; }" then "run --target .. --tag
#     .."): the flags sit on a different logical line than the bootstrap.sh
#     call. A line that merely quotes such a command (an echo) may match;
#     that is a loud false positive, fixed by rewording the line.
#
# Verdicts (one "FOUND:" line per defect, naming the file, exit 1):
#   * a file meeting the rule without the marker   -> "unmarked real install";
#   * a file with the marker that does not meet it -> "marker without a real install".
#
# Usage : sh scripts/check-ci-proven-tests.sh [--tests-dir <dir>]   (default tests/)
# Exit  : 0 clean, 1 on any FOUND line. Writes nothing; no network, no token.
# Clean-success signature (last line): check-ci-proven-tests: OK (<n> marked, <m> files)
# ---------------------------------------------------------------------------
set -eu

cd "$(dirname "$0")/.."
TESTS_DIR="tests"
if [ "${1:-}" = "--tests-dir" ]; then
  [ -n "${2:-}" ] || { echo "check-ci-proven-tests: --tests-dir needs a directory" >&2; exit 2; }
  TESTS_DIR="$2"
fi
[ -d "$TESTS_DIR" ] || { echo "check-ci-proven-tests: no such directory: $TESTS_DIR" >&2; exit 2; }

MARKER='# ci-proven: real-bootstrap'
FOUND=0
MARKED=0
FILES=0

# One awk process for ALL files: a per-file awk is ~60 ms of process start each
# on Windows (x 278 files). FNR == 1 starts a file's state; its verdict line
# "<has_marker><has_install> <path>" is flushed when the next file starts and at
# END. A file with no records (empty) prints nothing, which counts as "00" —
# the same as a per-file awk over it gave.
set --
for f in "$TESTS_DIR"/*.test.sh; do
  [ -f "$f" ] || continue
  FILES=$((FILES + 1))
  set -- "$@" "$f"
done

verdicts=""
if [ "$FILES" -gt 0 ]; then
  verdicts="$(awk -v marker="$MARKER" '
    function flush() {
      if (cur != "") print has_marker has_install " " cur
    }
    FNR == 1 {
      flush()
      cur = FILENAME; header = 1; has_marker = 0; has_install = 0; carry = ""
    }
    {
      sub(/\r$/, "")
      # Header = the leading run of comment/blank lines; the marker counts only there.
      if (header) {
        if ($0 == marker) has_marker = 1
        if ($0 !~ /^#/ && $0 !~ /^[ \t]*$/) header = 0
      }
      line = $0
      # Join backslash continuations into one logical command line.
      if (line ~ /\\$/) { sub(/\\$/, " ", line); carry = carry line; next }
      line = carry line; carry = ""
      if (line ~ /^[ \t]*#/) next
      # Cheap pre-filter, same verdict: an install line must carry both flags
      # outside the cut-off comment, so a line without them in full cannot match.
      if (index(line, "--target") == 0 || index(line, "--tag") == 0) next
      # A trailing " # ..." comment is not part of the command: cut it first, so a
      # "--dry-run" mentioned there neither hides an install nor creates one.
      sub(/[ \t]+#.*$/, "", line)
      # interpreter (name or path, with options) + a bootstrap.sh of any path form
      if (line ~ /(^|[^A-Za-z0-9_.-])(ba)?sh([ \t]+-[^ \t]+)*[ \t]+"?(\$\{?(BOOTSTRAP_SH|BOOTSTRAP)\}?|([^ \t"]*\/)?bootstrap\.sh)"?([ \t]|$)/ \
          && line ~ /--target/ && line ~ /--tag/ && line !~ /--dry-run/) has_install = 1
    }
    END { flush() }
  ' "$@")"
fi

while IFS=' ' read -r bits f; do
  [ -n "$bits" ] || continue
  has_marker="${bits%?}"
  has_install="${bits#?}"
  [ "$has_marker" = 1 ] && MARKED=$((MARKED + 1))
  if [ "$has_install" = 1 ] && [ "$has_marker" = 0 ]; then
    echo "FOUND: $f: unmarked real install — it runs bootstrap.sh with --target and --tag; add the header line '$MARKER' (roles do not run such a test locally; the MR pipeline proves it)"
    FOUND=$((FOUND + 1))
  elif [ "$has_install" = 0 ] && [ "$has_marker" = 1 ]; then
    echo "FOUND: $f: marker without a real install — the header carries '$MARKER' but no command line runs bootstrap.sh with --target and --tag (and without --dry-run); drop the marker or fix the detection rule in scripts/check-ci-proven-tests.sh"
    FOUND=$((FOUND + 1))
  fi
done <<EOF
$verdicts
EOF

if [ "$FOUND" -ne 0 ]; then
  echo "check-ci-proven-tests: FAILED ($FOUND finding(s))"
  exit 1
fi
echo "check-ci-proven-tests: OK ($MARKED marked, $FILES files)"
