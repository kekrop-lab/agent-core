#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/milestone-reconcile.sh's merged-MR enumeration (the
# per-page parse, landing-commit existence check, range membership and branch
# classification), the part tests/milestone-reconcile-ancestry.test.sh stops
# short of (that file only proves the preflight and the first network call).
# Added with #972, which replaced the per-MR process forks of that loop by one
# awk pass, one `git rev-list` and one `git cat-file --batch-check` per page;
# this file pins the observable behaviour of every path through it.
#
# Same technique as tests/milestone-reconcile-ancestry.test.sh: the REAL
# script runs as a subprocess against a REAL scratch git repository under
# `mktemp -d` (outside this repository's working tree), with a fake `curl`
# first on PATH that serves canned GraphQL/REST bodies — never a real network
# call, never a real GitLab. No node is needed: the milestone fixture has no
# "milestoned but not merged" item, so the outcome classifier is never reached.
#
# One REST page (target branch `main`) carries, in this order:
#   !11 task/7-feature         squash sha in range             -> attributed #7
#   !12 task/8-other           merge sha in range              -> attributed #8
#   !13 chore/release-v9.9.9   merge sha in range              -> excluded
#   !14 feature/oops           merge sha in range              -> unattributable
#   !15 task/9-old             merge sha BEFORE the previous tag -> out of range
#   !16 task/10-missing        squash sha absent from the repo  -> unattributable
#   !17 task/11-nosha          squash and merge both null       -> unattributable
#   !18 task/12-both           squash in range, merge before it -> attributed #12 (squash wins)
#   !19 chore/release-v9x9x9   merge sha in range              -> unattributable (the dots in the default
#                              exclude regex are literal; a regex mangled on its way into awk would match)
# plus an object whose title holds braces and escaped quotes, and a nested
# "milestone" object carrying its own "iid" after the MR's (the first "iid"
# must win). The milestone carries #7 and #12, so #8 is the one "merged but
# unmilestoned" entry. Run 2 re-runs with --exclude-branch-regex '^feature/'
# and expects !14 to move from unattributable to excluded.
#
# Picked up by scripts/ci-test-groups/core.list. Needs git and sh + awk only.
#
# Usage: sh tests/milestone-reconcile-enumerate.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TARGET="$REPO_ROOT/tooling/milestone-reconcile.sh"

[ -f "$TARGET" ] || { echo "ERROR: target script not found at $TARGET" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git is required (the fixture is a real scratch git repository)" >&2; exit 1; }

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

FAIL_COUNT=0
FAILURES=""

fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}

assert_contains() {
  case "$2" in
    *"$3"*) return 0 ;;
  esac
  fail "$1" "expected output to contain [$3], got:
$(printf '%s\n' "$2" | sed 's/^/    /')"
}

assert_not_contains() {
  case "$2" in
    *"$3"*)
      fail "$1" "expected output NOT to contain [$3], got:
$(printf '%s\n' "$2" | sed 's/^/    /')"
      ;;
  esac
}

# --- Fixture: a scratch git repository --------------------------------------
REPO_DIR="$WORK_DIR/scratch-repo"
mkdir -p "$REPO_DIR"
git -C "$REPO_DIR" init -q
git -C "$REPO_DIR" config user.email "test@example.invalid"
git -C "$REPO_DIR" config user.name "Test Fixture"
git -C "$REPO_DIR" checkout -q -b main
git -C "$REPO_DIR" commit -q --allow-empty -m "old commit (before the previous tag)"
git -C "$REPO_DIR" tag v1.0.0
for N in c1 c2 c3 c4 c5 c6 c7 c8 c9; do
  git -C "$REPO_DIR" commit -q --allow-empty -m "in-range commit $N"
  git -C "$REPO_DIR" tag "t-$N"
done
sha_of() { git -C "$REPO_DIR" rev-parse "$1"; }
OLD="$(sha_of v1.0.0)"
C1="$(sha_of t-c1)"; C2="$(sha_of t-c2)"; C3="$(sha_of t-c3)"
C4="$(sha_of t-c4)"; C5="$(sha_of t-c5)"; C6="$(sha_of t-c6)"
C7="$(sha_of t-c7)"; C8="$(sha_of t-c8)"; C9="$(sha_of t-c9)"
ABSENT="0123456789abcdef0123456789abcdef01234567"
ABSENT2="fedcba9876543210fedcba9876543210fedcba98"

# --- REST page ---------------------------------------------------------------
# obj <iid> <branch> <squash-or-empty> <merge-or-empty>: one compact MR object.
obj() {
  O_SQ="null"; [ -z "$3" ] || O_SQ="\"$3\""
  O_MG="null"; [ -z "$4" ] || O_MG="\"$4\""
  O_TITLE='t {x} \"}\" end'
  printf '{"id":%s,"iid":%s,"title":"%s","source_branch":"%s","squash_commit_sha":%s,"merge_commit_sha":%s,"milestone":{"id":1,"iid":3},"state":"merged"}' \
    "$((1000 + $1))" "$1" "$O_TITLE" "$2" "$O_SQ" "$O_MG"
}
FIXTURE_DIR="$WORK_DIR/fixture"
mkdir -p "$FIXTURE_DIR"
{
  printf '['
  obj 11 task/7-feature "$C1" ""; printf ','
  obj 12 task/8-other "" "$C2"; printf ','
  obj 13 chore/release-v9.9.9 "" "$C3"; printf ','
  obj 14 feature/oops "" "$C4"; printf ','
  obj 15 task/9-old "" "$OLD"; printf ','
  obj 16 task/10-missing "$ABSENT" ""; printf ','
  obj 17 task/11-nosha "" ""; printf ','
  obj 18 task/12-both "$C5" "$OLD"; printf ','
  obj 19 chore/release-v9x9x9 "" "$C6"
  printf ']'
} > "$FIXTURE_DIR/mr-main-1.json"
# Page 2 (served because page 1 answers X-Next-Page: 2): proves the per-page
# side files are reset and the batch-check pairing restarts on every page.
#   !20 task/13-second   merge sha in range         -> attributed #13
#   !21 task/14-lost     squash sha absent          -> unattributable
#   !22 feature/page2    merge sha in range         -> unattributable
#   !23 task/abc-1       merge sha in range         -> unattributable by default
#                        (no digits after "task/"); under --task-branch-regex
#                        'task/[a-z]+-' the match carries no digits, so a blank
#                        Task iid is recorded, exactly as the former pipeline did
{
  printf '['
  obj 20 task/13-second "" "$C7"; printf ','
  obj 21 task/14-lost "$ABSENT2" ""; printf ','
  obj 22 feature/page2 "" "$C8"; printf ','
  obj 23 task/abc-1 "" "$C9"
  printf ']'
} > "$FIXTURE_DIR/mr-main-2.json"

# --- Fake curl ---------------------------------------------------------------
# GraphQL: the milestone-exists query and the milestone's Task query (iids 7
# and 12). REST merge_requests: serves $FIXTURE_DIR/mr-<target>-<page>.json
# (target's '/' mapped to '_'), `[]` when absent, and an empty X-Next-Page.
STUB_BIN_DIR="$WORK_DIR/stub-bin"
mkdir -p "$STUB_BIN_DIR"
cat > "$STUB_BIN_DIR/curl" <<'STUB'
#!/bin/sh
set -eu
OUT_FILE=""; HDR_FILE=""; URL=""; PAYLOAD=""; TARGET_BR=""; PAGE_NO="1"
while [ $# -gt 0 ]; do
  case "$1" in
    -o) OUT_FILE="$2"; shift 2 ;;
    -D) HDR_FILE="$2"; shift 2 ;;
    -w) shift 2 ;;
    -K) shift 2 ;;
    -sS) shift ;;
    -G) shift ;;
    --data-binary) PAYLOAD="${2#@}"; shift 2 ;;
    --data-urlencode)
      case "$2" in
        target_branch=*) TARGET_BR="${2#target_branch=}" ;;
        page=*) PAGE_NO="${2#page=}" ;;
      esac
      shift 2 ;;
    *) URL="$1"; shift ;;
  esac
done
cat >/dev/null
NEXT_NO=""
NEXT_F="$FIXTURE_DIR/mr-$(printf '%s' "$TARGET_BR" | tr '/' '_')-$((PAGE_NO + 1)).json"
[ ! -f "$NEXT_F" ] || NEXT_NO="$((PAGE_NO + 1))"
[ -z "$HDR_FILE" ] || printf 'HTTP/1.1 200 OK\r\nX-Next-Page: %s\r\n\r\n' "$NEXT_NO" > "$HDR_FILE"
case "$URL" in
  */api/graphql)
    if grep -q 'milestones(' "$PAYLOAD"; then
      printf '{"data":{"project":{"milestones":{"nodes":[{"id":"gid://gitlab/Milestone/1"}]}}}}' > "$OUT_FILE"
    else
      # NO_MILESTONED=1: a milestone with no Task at all, so the script never
      # reaches the milestoned-but-unmerged classifier (which needs notes and node).
      NODES='[{"iid":"7"},{"iid":"12"}]'
      [ -z "${NO_MILESTONED:-}" ] || NODES='[]'
      printf '{"data":{"project":{"issues":{"pageInfo":{"hasNextPage":false,"endCursor":null},"nodes":%s}}}}' "$NODES" > "$OUT_FILE"
    fi ;;
  */merge_requests)
    F="$FIXTURE_DIR/mr-$(printf '%s' "$TARGET_BR" | tr '/' '_')-$PAGE_NO.json"
    if [ -f "$F" ]; then cat "$F" > "$OUT_FILE"; else printf '[]' > "$OUT_FILE"; fi ;;
  *) printf '{}' > "$OUT_FILE" ;;
esac
printf '200'
STUB
chmod +x "$STUB_BIN_DIR/curl"

# run_target [extra script args...] -> TARGET_RC / TARGET_OUTPUT (stdout+stderr)
run_target() {
  set +e
  TARGET_OUTPUT="$(PATH="$STUB_BIN_DIR:$PATH" FIXTURE_DIR="$FIXTURE_DIR" GITLAB_TOKEN="test-stub-token" NO_MILESTONED="${NO_MILESTONED:-}" \
    sh "$TARGET" --host "http://fake-gitlab.invalid" --project "faketest" \
      --milestone "v9.9.9" --previous-tag "v1.0.0" --release-ref "main" \
      --target-branch main --repo "$REPO_DIR" "$@" 2>&1)"
  TARGET_RC=$?
  set -e
}

# section <heading-prefix> -> the entry lines under the "== <prefix>..." heading
# of $TARGET_OUTPUT, up to the next heading or blank line, in output order.
section() {
  printf '%s\n' "$TARGET_OUTPUT" | awk -v h="== $1" 'index($0, h) == 1 { p = 1; next } /^==/ || /^$/ { p = 0 } p'
}

# assert_eq <case> <expected> <actual>: whole-text, order-sensitive.
assert_eq() {
  [ "$2" = "$3" ] && return 0
  fail "$1" "expected:
$(printf '%s\n' "$2" | sed 's/^/    /')
  got:
$(printf '%s\n' "$3" | sed 's/^/    /')"
}

NEITHER="matches neither --task-branch-regex nor --exclude-branch-regex"
NOSHA="no merge_commit_sha or squash_commit_sha recorded — cannot determine range membership"
EXPECT_UNATTR_1="  !14 (branch: feature/oops, target: main): $NEITHER
  !16 (branch: task/10-missing, target: main): landing commit $ABSENT not found in $REPO_DIR — cannot determine range membership
  !17 (branch: task/11-nosha, target: main): $NOSHA
  !19 (branch: chore/release-v9x9x9, target: main): $NEITHER
  !21 (branch: task/14-lost, target: main): landing commit $ABSENT2 not found in $REPO_DIR — cannot determine range membership
  !22 (branch: feature/page2, target: main): $NEITHER
  !23 (branch: task/abc-1, target: main): $NEITHER"

# ===== Run 1: default regexes, two REST pages =================================
run_target
RUN1_UNMILESTONED="$(section 'merged but unmilestoned')"
RUN1_EXCLUDED="$(section 'excluded as non-task')"
assert_eq "run1-unattributable-exact-order" "$EXPECT_UNATTR_1" "$(section 'unattributable')"
assert_eq "run1-excluded-exact" "  !13 (branch: chore/release-v9.9.9, target: main)" "$RUN1_EXCLUDED"
# #7 and #12 are milestoned; #8 (page 1) and #13 (page 2) are merged only, each once.
assert_eq "run1-unmilestoned-exact" "  #13
  #8" "$RUN1_UNMILESTONED"
[ "$TARGET_RC" -eq 1 ] || fail "run1-exit-1" "expected exit 1 (blocking lists non-empty), got $TARGET_RC"
assert_contains "run1-excluded-count" "$TARGET_OUTPUT" "== excluded as non-task branches — 1 MR(s)"
assert_contains "run1-excluded-entry" "$TARGET_OUTPUT" "  !13 (branch: chore/release-v9.9.9, target: main)"
assert_contains "run1-unmilestoned-8" "$TARGET_OUTPUT" "
  #8
"
assert_not_contains "run1-7-is-milestoned" "$TARGET_OUTPUT" "  #7"
assert_not_contains "run1-12-squash-wins-and-is-milestoned" "$TARGET_OUTPUT" "  #12"
assert_contains "run1-unattributable-regex-miss" "$TARGET_OUTPUT" "  !14 (branch: feature/oops, target: main): matches neither --task-branch-regex nor --exclude-branch-regex"
assert_contains "run1-unattributable-dots-literal" "$TARGET_OUTPUT" "  !19 (branch: chore/release-v9x9x9, target: main): matches neither --task-branch-regex nor --exclude-branch-regex"
assert_contains "run1-unattributable-commit-absent" "$TARGET_OUTPUT" "  !16 (branch: task/10-missing, target: main): landing commit $ABSENT not found in $REPO_DIR — cannot determine range membership"
assert_contains "run1-unattributable-no-sha" "$TARGET_OUTPUT" "  !17 (branch: task/11-nosha, target: main): no merge_commit_sha or squash_commit_sha recorded — cannot determine range membership"
assert_not_contains "run1-out-of-range-dropped" "$TARGET_OUTPUT" "!15"
assert_not_contains "run1-no-10-or-9-attribution" "$TARGET_OUTPUT" "  #9"

# ===== Run 2: --exclude-branch-regex reaches the classifier ==================
run_target --exclude-branch-regex '^feature/'
assert_contains "run2-excluded-count" "$TARGET_OUTPUT" "== excluded as non-task branches — 2 MR(s)"
assert_eq "run2-excluded-exact-order" "  !14 (branch: feature/oops, target: main)
  !22 (branch: feature/page2, target: main)" "$(section 'excluded as non-task')"
assert_contains "run2-release-branch-now-unattributable" "$TARGET_OUTPUT" "  !13 (branch: chore/release-v9.9.9, target: main): matches neither"

# ===== Run 3: grep -E dialect is preserved (the regex meets grep itself) ======
# \b, a backreference (in an alternative that is not taken) and an interval all
# work under grep -E; the result must equal run 1's.
run_target --task-branch-regex '\btask/[0-9]+-' --exclude-branch-regex '^chore/release-v[0-9]+\.[0-9]+\.[0-9]+$|x(y)\1'
assert_eq "run3-grep-ext-unattributable" "$EXPECT_UNATTR_1" "$(section 'unattributable')"
assert_eq "run3-grep-ext-excluded" "$RUN1_EXCLUDED" "$(section 'excluded as non-task')"
assert_eq "run3-grep-ext-unmilestoned" "$RUN1_UNMILESTONED" "$(section 'merged but unmilestoned')"
run_target --task-branch-regex 'task/[0-9]{1,3}-'
assert_eq "run3-interval-unattributable" "$EXPECT_UNATTR_1" "$(section 'unattributable')"
assert_eq "run3-interval-unmilestoned" "$RUN1_UNMILESTONED" "$(section 'merged but unmilestoned')"

# ===== Run 4: a leading '*' behaves exactly as grep -E says ===================
# How a leading '*' reads (literal, or ignored) differs between grep builds, and
# an awk engine would even die on it; the script must follow whatever the local
# grep -E does, so the expectation is derived from the local grep itself.
if printf 'task/7-feature\n' | grep -qE -e '*task/[0-9]+-' 2>/dev/null; then
  # This grep accepts the pattern and matches: attribution equals run 1's.
  run_target --task-branch-regex '*task/[0-9]+-'
  assert_eq "run4-leading-star-follows-grep" "$RUN1_UNMILESTONED" "$(section 'merged but unmilestoned')"
else
  # This grep rejects the pattern (or it matches nothing): no MR is attributed.
  # The milestone is served with no Task so the script never reaches the
  # milestoned-but-unmerged classifier, whose notes/node dependencies are not
  # what this run is about.
  NO_MILESTONED=1
  run_target --task-branch-regex '*task/[0-9]+-'
  NO_MILESTONED=
  assert_contains "run4-leading-star-follows-grep" "$TARGET_OUTPUT" "  !11 (branch: task/7-feature, target: main): $NEITHER"
  assert_eq "run4-leading-star-no-attribution" "  (none)" "$(section 'merged but unmilestoned')"
fi

# ===== Run 4b: a regex starting with '-' behaves as on master =================
# Master ran `grep -qE "$REGEX"` without -e, so grep read the pattern as an
# option, failed, and that counted as "no match": every in-range MR is
# unattributable. The milestone is served with no Task to keep the unmerged
# classifier out of this run.
NO_MILESTONED=1
run_target --task-branch-regex '-[0-9]+'
NO_MILESTONED=
assert_contains "run4b-dash-regex-unattributable" "$TARGET_OUTPUT" "  !11 (branch: task/7-feature, target: main): $NEITHER"
assert_eq "run4b-dash-regex-no-attribution" "  (none)" "$(section 'merged but unmilestoned')"
[ "$TARGET_RC" -eq 1 ] || fail "run4b-exit-1" "expected exit 1, got $TARGET_RC"

# ===== Run 5: a task regex whose match carries no digits ======================
# !23 task/abc-1 matches 'task/([0-9]+-|[a-z]+-)' with "task/abc-" — no digit
# run — so the former pipeline wrote an EMPTY Task iid into the git list
# (reported as a bare '#' entry, sorted first); the numeric task branches still
# attribute normally.
run_target --task-branch-regex 'task/([0-9]+-|[a-z]+-)'
assert_eq "run5-blank-iid-recorded" "  #
  #13
  #8" "$(section 'merged but unmilestoned')"
assert_not_contains "run5-23-not-unattributable" "$TARGET_OUTPUT" "!23"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "ERROR: $FAIL_COUNT failing case(s)" >&2
  exit 1
fi

echo "OK: milestone-reconcile.sh's merged-MR enumeration sorts one page into attributed (squash sha preferred), excluded and unattributable (regex miss, landing commit absent from the repo, no landing sha), drops out-of-range MRs, keeps regex dots literal and honours --exclude-branch-regex [#972]"
