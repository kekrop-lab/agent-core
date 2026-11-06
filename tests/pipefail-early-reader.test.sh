#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for the SIGPIPE-in-a-condition defect class (Task #809): under
# `set -o pipefail`, `printf LIST | grep -q NAME` used as an `if`/`!` condition
# fails when grep matches early and exits while printf still has output left,
# because printf dies of SIGPIPE and the pipeline returns 141. A shipped layer
# was then refused with "layer ... does not exist" although it was listed.
#
# Two legs:
#   1. TLS-19, deterministic reproduction: the layer list is made far larger
#      than a pipe buffer (thousands of top-level directories in the scratch
#      "agent-core" source), so the writer is always still writing when the
#      matcher exits on the first line. The REAL tooling/apply.sh and the REAL
#      tooling/sync-instructions.sh (dry-run rehearsal) must accept a shipped
#      layer, still refuse an absent one, and not report an already-present
#      layer as new.
#   2. TLS-20, static check: no shipped script that runs under pipefail
#      (bootstrap.sh, tooling/*.sh, stack/*/tooling/*.sh) uses a pipeline that
#      ends in an early-exiting reader (grep -q, sed -q, head) as a condition
#      or `!` operand. The scanner is itself mutation-checked on fixtures.
#
#   3. Tests sweep (Task #937, not a docs fact): the same defect class inside
#      tests/*.test.sh that set pipefail -- a head / awk-exit / sed-q reader fed
#      by a printf, echo, cat, tail or function stage (the CI flake of
#      java-dependency-check.test.sh, exit 141). Mutation-checked on fixtures.
#
# Lives at the repository root, outside every vendored layer. Needs bash, git,
# grep, awk, sed. CI job: tests-core (.gitlab-ci.yml).
#
# Usage: bash tests/pipefail-early-reader.test.sh
# Exit: 0 and one OK line; otherwise a FAIL block per failed case, non-zero.
#
# Docs facts (docs/tooling) checked here:
#   TLS-19 - a shipped layer is accepted whatever the pipe timing (apply.sh, both sync-instructions.sh checks)
#   TLS-20 - no pipefail script tests a pipeline ending in an early-exiting reader
# ---------------------------------------------------------------------------
# Execution-evidence marker: see tests/lib/mark-ran.sh.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
APPLY="$REPO_ROOT/tooling/apply.sh"
SYNC="$REPO_ROOT/tooling/sync-instructions.sh"

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""
fail() { FAIL_COUNT=$((FAIL_COUNT + 1)); FAILURES="$FAILURES
FAIL [$1]: $2"; }
assert_eq() { [ "$2" = "$3" ] || fail "$1" "expected '$2' -- got '$3'"; }
assert_contains() { case "$3" in *"$2"*) ;; *) fail "$1" "expected to contain: $2 -- got: ${3:0:600}" ;; esac; }
assert_absent() { case "$3" in *"$2"*) fail "$1" "expected NOT to contain: $2 -- got: ${3:0:600}" ;; esac; }

GIT_ID=(-c user.name=oracle -c user.email=oracle@example.invalid)

# bloat <dir> — thousands of top-level directories (each holding one file so git
# tracks it): the layer list becomes ~100 KB, several times any pipe buffer, so
# a writer feeding a matcher that exits on the first line is always cut off.
bloat() {
  local root="$1" i name
  for i in $(seq 1 800); do
    name="$(printf "bloat-layer-%04d-%0110d" "$i" 0)"
    mkdir -p "$root/$name"
    : > "$root/$name/f"
  done
}

# ===== TLS-19 leg 1: apply.sh ==============================================
APPLY_SRC="$WORK_DIR/apply-src"
mkdir -p "$APPLY_SRC"
bloat "$APPLY_SRC"
printf '#!/usr/bin/env bash\n# Test stub: vendoring is not under test here.\nexit 0\n' > "$APPLY_SRC/bootstrap.sh"

new_target() {
  local t="$WORK_DIR/$1"
  mkdir -p "$t"
  git -C "$t" init -q
  echo base > "$t/README.md"
  git -C "$t" add -A
  git -C "$t" "${GIT_ID[@]}" commit -q -m base
  printf '%s' "$t"
}

run_apply() { # <target> <layers> — sets OUT and RC
  RC=0
  OUT="$(GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid \
    bash "$APPLY" --target "$1" --tag v9.9.9 --layers "$2" --source "$APPLY_SRC" 2>&1)" || RC=$?
}

run_apply "$(new_target apply-ok)" core
assert_absent "apply/shipped-layer-accepted" "does not exist" "$OUT"
assert_eq "apply/shipped-layer-exit" 0 "$RC"

run_apply "$(new_target apply-two)" "core,tooling"
assert_absent "apply/two-shipped-layers-accepted" "does not exist" "$OUT"

run_apply "$(new_target apply-absent)" core,nosuchlayer
[ "$RC" -ne 0 ] || fail "apply/absent-layer-exit" "expected a non-zero exit"
assert_contains "apply/absent-layer-named" "layer 'nosuchlayer' does not exist at v9.9.9 — nothing was changed." "$OUT"

# ===== TLS-19 leg 2: sync-instructions.sh (layer argument + previous-pin comparison)
SRC="$WORK_DIR/src"
mkdir -p "$SRC/tooling" "$SRC/core" "$SRC/stack/java"
cp "$APPLY" "$SRC/tooling/apply.sh"
echo core > "$SRC/core/a.md"
echo java > "$SRC/stack/java/a.md"
cat > "$SRC/bootstrap.sh" <<'STUB'
#!/usr/bin/env bash
set -eu
target=""; layers=""; tag=""; url=""
while [ $# -gt 0 ]; do
  case "$1" in
    --target) target="$2" ;; --layers) layers="$2" ;; --tag) tag="$2" ;;
    --source-url) url="$2" ;; esac
  shift 2
done
mkdir -p "$target/.claude"
printf '# source: %s\n# tag: %s\n# layers: %s\n' "$url" "$tag" "$layers" > "$target/.claude/instructions.yml"
STUB
bloat "$SRC"
git init -q -b main "$SRC"
git -C "$SRC" add -A
git -C "$SRC" "${GIT_ID[@]}" commit -q -m v1.0.0
git -C "$SRC" tag v1.0.0
mkdir -p "$SRC/stack/extra"
echo extra > "$SRC/stack/extra/a.md"
git -C "$SRC" add -A
git -C "$SRC" "${GIT_ID[@]}" commit -q -m v1.1.0
git -C "$SRC" tag v1.1.0

fresh_consumer() {
  local dir="$WORK_DIR/consumer-$1"
  mkdir -p "$dir/.claude"
  git init -q -b main "$dir"
  printf '# source: file://%s\n# tag: v1.0.0\n# layers: core,tooling\n' "$SRC" > "$dir/.claude/instructions.yml"
  git -C "$dir" add -A
  git -C "$dir" "${GIT_ID[@]}" commit -q -m seed
  printf '%s' "$dir"
}

run_sync() { # <consumer> [args...] — sets OUT and RC
  local dir="$1"; shift
  RC=0
  OUT="$(cd "$dir" && \
    CI_SERVER_URL=https://ci.example.invalid CI_API_V4_URL=https://ci.example.invalid/api/v4 \
    CI_PROJECT_ID=1 CI_PROJECT_PATH=g/p CI_DEFAULT_BRANCH=main \
    AGENT_CORE_TAG=v1.1.0 AGENT_CORE_SYNC_DRY_RUN=1 \
    GITLAB_USER_NAME=oracle GITLAB_USER_EMAIL=oracle@example.invalid \
    bash "$SYNC" "$@" 2>&1)" || RC=$?
}

# The layer-argument check: a shipped layer is accepted (core is the first line of the list).
run_sync "$(fresh_consumer arg)" --layers core,tooling,stack/extra
assert_absent "sync/arg-shipped-layer-accepted" "does not exist" "$OUT"
assert_eq "sync/arg-exit" 0 "$RC"

# The previous-pin comparison: stack/java exists in both tags and is not in the
# effective set, so it must NOT be announced as a new layer; stack/extra is new.
run_sync "$(fresh_consumer prev)"
assert_absent "sync/previous-pin-layer-not-new" "New layer -- stack/java" "$OUT"
assert_contains "sync/new-layer-still-reported" "New layer -- stack/extra" "$OUT"

# ===== TLS-20: static scan ==================================================
# scan_file <file> — prints "<file>:<line>: <text>" for every line that feeds an
# early-exiting reader inside a condition. Comment lines are skipped.
#  - grep -q / sed -q at the end of a pipe is flagged anywhere (a quiet reader
#    has no other use than being a condition);
#  - head is flagged only on an if/elif/while/until/! line, after command
#    substitutions are removed (a captured `x="$(a | head -1)"` is not a condition).
scan_file() {
  awk -v f="$1" '
    /^[[:space:]]*#/ { next }
    {
      line = $0
      # (^|[^|]) so the second bar of an `||` list is not taken for a pipe.
      if (line ~ /(^|[^|])\|[[:space:]]*(grep|sed)[[:space:]]+-[A-Za-z]*q/) { printf "%s:%d: %s\n", f, NR, $0; next }
      stripped = line
      while (match(stripped, /\$\([^()]*\)/)) stripped = substr(stripped, 1, RSTART - 1) substr(stripped, RSTART + RLENGTH)
      if (stripped ~ /^[[:space:]]*(if|elif|while|until|!)[[:space:]]/ && stripped ~ /\|[[:space:]]*head([[:space:]]|$)/) printf "%s:%d: %s\n", f, NR, $0
    }' "$1"
}

# Mutation check of the scanner itself, on fixtures.
cat > "$WORK_DIR/bad.sh" <<'FIX'
set -euo pipefail
if ! printf '%s\n' "$X" | grep -qxF "$y"; then :; fi
if tr -d '\r' < f | grep -Fxq "$y"; then :; fi
if printf '%s\n' "$X" | head -n1 | grep -q a; then :; fi
while printf x | head -c1; do :; done
FIX
cat > "$WORK_DIR/good.sh" <<'FIX'
set -euo pipefail
# if ! printf x | grep -q y; then
if grep -qxF "$y" <<<"$X"; then :; fi
if grep -Fxq "$y" < <(tr -d '\r' < f); then :; fi
first="$(printf '%s\n' "$X" | head -n1)"
n="$(grep -o a f | head -1 || true)"
FIX
assert_eq "scanner/flags-bad-fixture" 4 "$(scan_file "$WORK_DIR/bad.sh" | wc -l | tr -d ' ')"
assert_eq "scanner/passes-good-fixture" 0 "$(scan_file "$WORK_DIR/good.sh" | wc -l | tr -d ' ')"

# The sweep: every shipped script under pipefail.
cd "$REPO_ROOT"
FINDINGS=""
for f in bootstrap.sh tooling/*.sh stack/*/tooling/*.sh; do
  [ -f "$f" ] || continue
  grep -Eq '^[[:space:]]*set[[:space:]].*pipefail' "$f" || continue
  FINDINGS="$FINDINGS$(scan_file "$f")
"
done
if [ -n "$(printf '%s' "$FINDINGS" | tr -d '[:space:]')" ]; then
  fail "tls20/sweep" "early-exiting reader used as a condition under pipefail:
$FINDINGS"
fi

# ===== Tests sweep (Task #937): the same defect inside tests/*.test.sh ========
# A test under pipefail died with exit 141 when `printf '%s' "$big" | head -c 400`
# (and `printf ... | awk '... { exit }'`) closed the pipe before the writer was
# done. TLS-20 does not reach tests/, so this leg scans every tests/*.test.sh
# that sets pipefail for a pipeline whose early-exiting reader (head, awk with
# exit, sed with q) is fed by a stage that can write more than one pipe write:
# printf, echo, cat, tail, a function, a sed/awk program -- anything except
# `grep` and `ls`. A grep/ls feeding `head` is left alone on purpose: those tests
# match a fixed line in a file and the whole output is one small write, so there
# is no write left to be cut off. Reads from a file (`awk ... exit file`) have no
# writer at all and are never flagged. Bars inside single quotes and `||` are
# not pipes; a first word that is no command (JSON fixture text) is skipped.
# An awk/sed program that opens its single quote on the pipe line and closes it
# lines later is joined and judged as one command (Task #993).
scan_test_file() {
  awk -v f="$1" '
    function nq(s,   t) { t = s; return gsub(/\047/, "", t) }
    # A multi-line awk/sed program (Task #993): the pipe stage opens a single
    # quote that closes lines later, so `exit` / `q` sits on a line without the
    # pipe and the line-by-line check below never saw it. Join the program onto
    # the pipe line (reported at that line), capped so a stray apostrophe cannot
    # swallow the rest of the file.
    function check(line, lineno,   out, q, i, c, n, st, prev, w) {
      out = ""; q = 0
      for (i = 1; i <= length(line); i++) {
        c = substr(line, i, 1)
        if (c == "\047") q = !q
        if (c == "|" && q) c = "\002"
        out = out c
      }
      gsub(/\|\|/, "\001", out)
      n = split(out, st, "|")
      for (i = 2; i <= n; i++) {
        if (st[i] !~ /^[[:space:]]*(head([[:space:]]|$)|awk[[:space:]].*[^A-Za-z0-9_]exit([^A-Za-z0-9_]|$)|sed[[:space:]].*[;{}\/$0-9\047"[:space:]][qQ][0-9]*([;})`\047"[:space:]]|$))/) continue
        prev = st[i - 1]
        while (match(prev, /\$\(/)) prev = substr(prev, RSTART + RLENGTH)
        sub(/^.*(;|&&)[[:space:]]*/, "", prev)
        sub(/^.*\)[[:space:]]*\{[[:space:]]+/, "", prev)
        sub(/^[[:space:]"{(]*((if|elif|while|until|then|do|!)[[:space:]]+)*/, "", prev)
        sub(/^[A-Za-z_][A-Za-z0-9_]*=[^[:space:]]*[[:space:]]+/, "", prev)
        split(prev, w, /[[:space:]]+/)
        if (w[1] !~ /^[A-Za-z_.\/][A-Za-z0-9_.\/-]*$/) continue
        if (w[1] == "grep" || w[1] == "ls") continue
        printf "%s:%d: %s\n", f, lineno, line
        break
      }
    }
    buf != "" {
      buf = buf " " $0
      if (nq(buf) % 2 == 0 || ++joined >= 40) { check(buf, start); buf = "" }
      next
    }
    /^[[:space:]]*#/ { next }
    {
      if (nq($0) % 2 == 1 && $0 ~ /\|[[:space:]]*(awk|sed)[[:space:]]/) { buf = $0; start = NR; joined = 0; next }
      check($0, NR)
    }
    END { if (buf != "") check(buf, start) }' "$1"
}

cat > "$WORK_DIR/tbad.sh" <<'FIX'
set -euo pipefail
fail "$1" "got: $(printf '%s' "$2" | head -c 400)"
printf '%s\n' "$1" | awk '/^  rules:/ { on = 1; next } on && /^  [a-z]/ { exit } on { print }'
x="$(job_body "$f" k | awk '/^  cache:/{on=1;next} on&&/^  [a-z]/{exit} on')"
first_line() { printf '%s\n' "$1" | head -n 1; }
v="$(sed -n 's/^V=\(.*\)$/\1/p' "$f" | head -1)"
y="$(cat "$f" | sed -n '1{p;q}')"
a="$(printf '%s\n' "$o" | sed 1q)"
b="$(printf '%s\n' "$o" | sed '2q')"
c="$(cat "$f" | sed '/x/q')"
d="$(cat "$f" | sed -n '/x/{p;q}')"
e="$(cat "$f" | sed '/x/Q')"
g="$(cat "$f" | sed -n '3q5')"
section_body() {
  printf '%s\n' "$STRUCTURE" | awk -v a="<!-- id: $1 -->" '
    $0 == a { on = 1; next }
    on && /^<!-- id: / { exit }
    on { print }'
}
h="$(printf '%s\n' "$o" | sed -n '
  /x/ { p; q }
')"
FIX
cat > "$WORK_DIR/tgood.sh" <<'FIX'
set -euo pipefail
# printf '%s' "$2" | head -c 400
fail "$1" "got: ${2:0:400}"
printf '%s\n' "$1" | awk '/^  rules:/ && !done { on = 1; next } on && /^  [a-z]/ { on = 0; done = 1 } on { print }'
x="$(awk '/^  cache:/{on=1;next} on&&/^  [a-z]/{exit} on' "$f")"
first_line() { printf '%s\n' "$1" | sed -n 1p; }
n="$(grep -n -F -x "$m" "$f" | head -1 | cut -d: -f1 || true)"
l="$(grep -m1 -E 'a|b' "$f")"
k="$(printf '%s\n' "$o" | grep -E 'a|b' | head -1)"
r="$(printf x | tr 'a|b' 'c' || true)"
s1="$(printf '%s\n' "$o" | sed -n 1p)"
s2="$(printf '%s\n' "$o" | sed 's/q/x/')"
s3="$(printf '%s\n' "$o" | sed -n '/q/p')"
s4="$(printf '%s\n' "$o" | sed -n '/q$/p')"
s5="$(printf '%s\n' "$o" | sed --quiet 's/^q/Q/p')"
section_body() {
  printf '%s\n' "$STRUCTURE" | awk -v a="<!-- id: $1 -->" '
    $0 == a { on = 1; next }
    on && /^<!-- id: / { on = 0 }
    on { print }'
}
m="$(printf '%s\n' "$o" | awk '
  /x/ { exitcode = 1 }
  { print exitcode }')"
FIX
assert_eq "tests-scanner/flags-bad-fixture" 14 "$(scan_test_file "$WORK_DIR/tbad.sh" | wc -l | tr -d ' ')"
assert_eq "tests-scanner/passes-good-fixture" 0 "$(scan_test_file "$WORK_DIR/tgood.sh" | wc -l | tr -d ' ')"

# This file is skipped: its fixtures above are deliberately the bad shape.
TFINDINGS=""
for f in tests/*.test.sh; do
  [ "$f" = "tests/pipefail-early-reader.test.sh" ] && continue
  grep -Eq '^[[:space:]]*set[[:space:]].*pipefail' "$f" || continue
  TFINDINGS="$TFINDINGS$(scan_test_file "$f")
"
done
if [ -n "$(printf '%s' "$TFINDINGS" | tr -d '[:space:]')" ]; then
  fail "tests-sweep" "early-exiting reader fed by a multi-write stage in a pipefail test:
$TFINDINGS"
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  printf 'FAILED: %d case(s)\n' "$FAIL_COUNT" >&2
  exit 1
fi
echo "OK: shipped layers accepted under a 100 KB list (apply.sh, sync-instructions.sh layer argument and previous-pin comparison), absent layer still refused, no early-exiting reader in a pipefail condition, no early-exiting reader fed by a multi-write stage in a pipefail test"
