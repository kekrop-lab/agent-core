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
# Lives at the repository root, outside every vendored layer. Needs bash, git,
# grep, awk, sed. CI job: pipefail-early-reader-test (.gitlab-ci.yml).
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

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  printf 'FAILED: %d case(s)\n' "$FAIL_COUNT" >&2
  exit 1
fi
echo "OK: shipped layers accepted under a 100 KB list (apply.sh, sync-instructions.sh layer argument and previous-pin comparison), absent layer still refused, no early-exiting reader in a pipefail condition"
