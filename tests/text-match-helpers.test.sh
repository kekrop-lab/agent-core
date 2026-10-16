#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for tests/lib/text-match.sh (Task #873): the pipe-free matchers that
# replace `printf '%s' "$text" | grep -q ...` in every test file that runs
# under `set -o pipefail`, where the early-exiting `grep -q` makes the writer
# die of SIGPIPE on a large text and fails the assertion although the needle
# IS present (the flake class fixed first in #872).
#
# Three legs:
#   1. Regression: a 200 KB text with the needle on its first line. The old
#      pipeline fails under pipefail (this proves the defect is real on this
#      machine); every new helper passes.
#   2. Strictness: the helpers keep the exact semantics of the grep they
#      replace -- a fixed needle is never read as a glob or a regex, a line
#      match is whole-line, text_grep_q keeps the regex dialect and flags.
#   3. Static sweep: no tests/*.test.sh that sets pipefail pipes printf/echo
#      into `grep -q` any more.
#
# Lives at the repository root, outside every vendored layer. Needs bash,
# grep, mktemp. CI job: tests-core (scripts/ci-test-groups/core.list).
#
# Usage: bash tests/text-match-helpers.test.sh
# Exit: 0 and one OK line; otherwise a FAIL block per failed case, non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker: see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/text-match.sh"

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
# yes_no <cmd...> -- prints yes/no for the command's exit status
yes_no() { if "$@"; then echo yes; else echo no; fi; }
assert_eq() { [ "$2" = "$3" ] || fail "$1" "expected '$2' -- got '$3'"; }

# --- Leg 1: regression on a 200 KB text, needle early ------------------------
BIG="needle-early first line
$(head -c 204800 /dev/zero | tr '\0' 'x')"
assert_eq "regression/size" "yes" "$(yes_no [ "${#BIG}" -gt 200000 ])"

# The old pattern must fail under pipefail on a text far above any pipe buffer.
# `|| true` keeps the probe from tripping set -e; the status is what we read.
OLD_RC=0
{ printf '%s' "$BIG" | grep -q 'needle-early'; } 2>/dev/null || OLD_RC=$?
assert_eq "regression/old-pattern-fails-under-pipefail" "yes" "$(yes_no [ "$OLD_RC" -ne 0 ])"

assert_eq "regression/text_has" "yes" "$(yes_no text_has "$BIG" 'needle-early')"
assert_eq "regression/text_has_line" "yes" "$(yes_no text_has_line "$BIG" 'needle-early first line')"
assert_eq "regression/text_grep_q" "yes" "$(yes_no text_grep_q "$BIG" '^needle-early')"
assert_eq "regression/text_has-absent" "no" "$(yes_no text_has "$BIG" 'no-such-needle')"

# --- Leg 2: strictness --------------------------------------------------------
T='alpha.beta
star*glob
[bracket]
-dash-line
Mixed Case'
assert_eq "text_has/literal-dot-not-regex" "no" "$(yes_no text_has "$T" 'alpha.bXta')"
assert_eq "text_has/star-not-glob" "no" "$(yes_no text_has "$T" 'alpha*glob')"
assert_eq "text_has/star-literal-hit" "yes" "$(yes_no text_has "$T" 'star*glob')"
assert_eq "text_has/bracket-not-glob" "yes" "$(yes_no text_has "$T" '[bracket]')"
assert_eq "text_has/question-not-glob" "no" "$(yes_no text_has "$T" 'alph?.beta')"
assert_eq "text_has/leading-dash" "yes" "$(yes_no text_has "$T" '-dash')"
assert_eq "text_has/case-sensitive" "no" "$(yes_no text_has "$T" 'mixed case')"
assert_eq "text_has_line/whole-line-hit" "yes" "$(yes_no text_has_line "$T" 'star*glob')"
assert_eq "text_has_line/substring-is-not-a-line" "no" "$(yes_no text_has_line "$T" 'star')"
assert_eq "text_has_line/first-line" "yes" "$(yes_no text_has_line "$T" 'alpha.beta')"
assert_eq "text_has_line/last-line" "yes" "$(yes_no text_has_line "$T" 'Mixed Case')"
assert_eq "text_has_line/star-not-glob" "no" "$(yes_no text_has_line "$T" 'star*')"
assert_eq "text_grep_q/regex-dot" "yes" "$(yes_no text_grep_q "$T" 'alph..beta')"
assert_eq "text_grep_q/regex-anchor-hit" "yes" "$(yes_no text_grep_q "$T" '^star\*glob$')"
assert_eq "text_grep_q/regex-anchor-miss" "no" "$(yes_no text_grep_q "$T" '^glob')"
assert_eq "text_grep_q/-x-whole-line" "no" "$(yes_no text_grep_q "$T" -x 'alpha')"
assert_eq "text_grep_q/-i" "yes" "$(yes_no text_grep_q "$T" -i 'mixed case')"
assert_eq "text_grep_q/-E" "yes" "$(yes_no text_grep_q "$T" -E '^(alpha|zzz)\.beta$')"
assert_eq "text_grep_q/--" "yes" "$(yes_no text_grep_q "$T" -- '-dash')"
assert_eq "text_grep_q/rc-no-match" "1" "$(text_grep_q "$T" 'nothing-here' && echo 0 || echo $?)"

# --- Leg 3: static sweep ------------------------------------------------------
# Every test file under pipefail must be free of a printf/echo pipeline whose
# LAST stage is a quiet grep. Shapes caught: -q/-qF/-qE/-qi, a quiet flag after
# other flags or after the pattern (-e PAT -q, -m1 -q, -qm1), --quiet, and
# intermediate stages (printf | sed | grep -q). Out of scope: a pipe split
# across lines (`printf ... |` newline `grep -q`) -- it needs a multi-line
# scan and no file has one today.
# The scanned files exclude this file (its comments quote the pattern) and the
# early-reader oracle (fixture strings); tests/fixtures is not scanned at all.
SWEEP_RE='(printf|echo)[^#]*\|[[:space:]]*(grep|egrep|fgrep)[[:space:]]([^|&;]*[[:space:]])?(-[A-Za-z0-9]*q[A-Za-z0-9]*|--quiet)([[:space:]]|$)'

# sweep_dir <dir> -- prints "<file>:<n>:<line>" for each bad matcher line in
# every <dir>/*.test.sh that sets pipefail; comment lines never count.
sweep_dir() {
  for sf in "$1"/*.test.sh; do
    case "$(basename "$sf")" in
      text-match-helpers.test.sh | pipefail-early-reader.test.sh) continue ;;
    esac
    grep -Eq '^[[:space:]]*set[[:space:]].*pipefail' "$sf" || continue
    { grep -nE "$SWEEP_RE" "$sf" | grep -vE '^[0-9]+:[[:space:]]*#' | sed "s#^#$(basename "$sf"):#"; } || true
  done
}

# Self-test: the sweep must flag known-bad lines in a pipefail file and nothing
# in a clean file or in a non-pipefail file with the same lines.
SW_DIR="$(mktemp -d)"
trap 'rm -rf "$SW_DIR"' EXIT
mkdir -p "$SW_DIR/pf" "$SW_DIR/nopf" "$SW_DIR/clean"
cat > "$SW_DIR/bad-lines.txt" <<'BAD'
printf '%s' "$x" | grep -q foo
echo "$x" | grep -qF foo
printf '%s\n' "$x" | grep -Eq 'a|b'
printf '%s' "$x" | grep -e foo -q
printf '%s' "$x" | grep -m1 -q foo
printf '%s' "$x" | grep -qm1 foo
printf '%s' "$x" | grep --quiet foo
printf '%s' "$x" | sed 's/a/b/' | grep -q foo
r="$(printf '%s' "$x" | grep -q foo && echo yes || echo no)"
BAD
BAD_N="$(wc -l < "$SW_DIR/bad-lines.txt" | tr -d ' ')"
{ echo 'set -euo pipefail'; cat "$SW_DIR/bad-lines.txt"; } > "$SW_DIR/pf/bad.test.sh"
{ echo 'set -eu'; cat "$SW_DIR/bad-lines.txt"; } > "$SW_DIR/nopf/bad.test.sh"
cat > "$SW_DIR/clean/ok.test.sh" <<'CLEAN'
set -euo pipefail
# printf '%s' "$x" | grep -q foo   (a comment)
printf '%s' "$x" | grep foo
printf '%s' "$x" | grep -c foo
printf '%s' "$x" | grep foo && grep -q bar f
printf '%s' "$x" | sed 's/q/z/' | grep -e seq
grep -q foo "$f"
CLEAN
cp "$SW_DIR/clean/ok.test.sh" "$SW_DIR/pf/ok.test.sh"
assert_eq "sweep-selftest/flags-every-bad-shape" "$BAD_N" "$(sweep_dir "$SW_DIR/pf" | grep -c '^bad.test.sh:')"
assert_eq "sweep-selftest/clean-file-not-flagged" "0" "$(sweep_dir "$SW_DIR/pf" | grep -c '^ok.test.sh:' || true)"
assert_eq "sweep-selftest/non-pipefail-file-not-flagged" "0" "$(sweep_dir "$SW_DIR/nopf" | wc -l | tr -d ' ')"

SWEEP="$(sweep_dir "$SCRIPT_DIR")"
[ -z "$SWEEP" ] || fail "sweep/no-printf-grep-q-under-pipefail" "pipe into grep -q in a pipefail test file:
$SWEEP"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  printf 'FAILED: %d case(s)\n' "$FAIL_COUNT" >&2
  exit 1
fi
echo "OK: text-match helpers (text_has, text_has_line, text_grep_q) pass a 200 KB early-needle text the old printf|grep -q fails under pipefail, keep fixed/line/regex strictness, and no pipefail test pipes printf/echo into grep -q"
