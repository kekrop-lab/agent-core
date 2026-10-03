#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Offline oracle for scripts/publish-release.sh's git publish step (Task #757).
#
# The public mirror is a LOCAL BARE REPO: the script's hard-coded credentialed https URL is redirected
# to it through git's url.<base>.insteadOf (GIT_CONFIG_COUNT env config, never `git config` on a
# checkout). `curl` is a stub on PATH that records a marker and fails, so the script stops right after
# the git step (the marker proves the git step finished; no marker = it died earlier). No network,
# no real credential, no real mirror.
#
# Cases: first publish; already-published no-op; partial publish (master pushed, tag rejected by a
# pre-receive hook) then retry -> the tag lands on the existing tip, no second commit; a tip with the
# same tree but another message is NOT reused; a tip with another tree chains a new commit.
# Stale scratch ref case (#764): the fetch force-updates it. Mutation proof: the tree comparison is broken in a copy of the script -> the partial-retry case
# must go red.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REAL_SCRIPT="${PUBLISH_RELEASE_SCRIPT:-$SCRIPT_DIR/../scripts/publish-release.sh}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

FAILED=0
fail() {
  echo "FAIL: $*" >&2
  [ -f "$WORK/out.log" ] && sed 's/^/    | /' "$WORK/out.log" | tail -8 >&2
  FAILED=1
}

PUBLIC_URL="https://publish-bot:tok@gitlab.com/kekrop-lab/agent-core/instructions.git"
CI_ID=(GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@example.invalid GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@example.invalid)

# curl stub: records that the script got past the git step, then fails (the rest is network work).
mkdir -p "$WORK/bin"
cat > "$WORK/bin/curl" <<EOF
#!/bin/sh
: > "$WORK/curl-reached"
exit 22
EOF
chmod +x "$WORK/bin/curl"

# Private repo with two content states (commits C1, C2 with different trees).
PRIV="$WORK/private"
git init -q "$PRIV"
echo one > "$PRIV/f"; git -C "$PRIV" add f
env "${CI_ID[@]}" git -C "$PRIV" commit -q -m c1
C1="$(git -C "$PRIV" rev-parse HEAD)"
echo two > "$PRIV/f"; git -C "$PRIV" add f
env "${CI_ID[@]}" git -C "$PRIV" commit -q -m c2
C2="$(git -C "$PRIV" rev-parse HEAD)"

new_pub() { # new_pub <name> -> echoes bare repo path
  git init -q --bare "$WORK/$1.git"
  echo "$WORK/$1.git"
}

# run_publish <script> <bare> <tag> <commit> -> sets RC; CURL_REACHED=1|0
run_publish() {
  local script="$1" bare="$2" tag="$3" commit="$4"
  rm -f "$WORK/curl-reached"
  RC=0
  ( cd "$PRIV" && env -u CI_COMMIT_TAG -u CI_COMMIT_SHA -u CI_PROJECT_ID -u CI_JOB_TOKEN -u CI_API_V4_URL \
      PATH="$WORK/bin:$PATH" \
      GIT_CONFIG_COUNT=1 \
      GIT_CONFIG_KEY_0="url.file://${bare}.insteadOf" \
      GIT_CONFIG_VALUE_0="$PUBLIC_URL" \
      TAG="$tag" COMMIT_SHA="$commit" PUBLIC_PUBLISH_TOKEN=tok \
      PRIVATE_API_V4_URL_OVERRIDE=http://127.0.0.1:9 PRIVATE_PROJECT_ID=3 PRIVATE_API_TOKEN=x \
      bash "$script" ) >"$WORK/out.log" 2>&1 || RC=$?
  if [ -e "$WORK/curl-reached" ]; then CURL_REACHED=1; else CURL_REACHED=0; fi
}

count() { git -C "$1" rev-list --count refs/heads/master; }
tag_target() { git -C "$1" rev-parse --verify -q "refs/tags/$2^{commit}" || echo none; }
expect() { # expect <label> <want> <got>
  [ "$2" = "$3" ] || fail "$1: expected '$2', got '$3'"
}

# Partial-publish scenario shared by the real run and the mutation proof. Sets P_COUNT, P_TIP,
# P_TAG, P_RC2, P_REACHED2 after the retry.
partial_scenario() { # partial_scenario <script> <name>
  local script="$1" bare
  bare="$(new_pub "$2")"
  # First run: the public side rejects every tag push (stands in for the gitlab.com hook failure).
  cat > "$bare/hooks/pre-receive" <<'EOF'
#!/bin/sh
while read old new ref; do
  case "$ref" in refs/tags/*) echo "pre-receive hook declined" >&2; exit 1 ;; esac
done
EOF
  chmod +x "$bare/hooks/pre-receive"
  run_publish "$script" "$bare" v1.0.0 "$C1"
  [ "$RC" -ne 0 ] && [ "$CURL_REACHED" = 0 ] || fail "$2: first run should fail at the tag push (rc=$RC reached=$CURL_REACHED)"
  expect "$2: master pushed by the failed run" 1 "$(count "$bare")"
  expect "$2: tag absent after the failed run" none "$(tag_target "$bare" v1.0.0)"
  rm -f "$bare/hooks/pre-receive"
  run_publish "$script" "$bare" v1.0.0 "$C1"
  P_RC2=$RC; P_REACHED2=$CURL_REACHED
  P_COUNT="$(count "$bare")"
  P_TIP="$(git -C "$bare" rev-parse refs/heads/master)"
  P_TAG="$(tag_target "$bare" v1.0.0)"
}

# 1. first publish -------------------------------------------------------------------------------
B1="$(new_pub first)"
run_publish "$REAL_SCRIPT" "$B1" v1.0.0 "$C1"
expect "first: reached the API step" 1 "$CURL_REACHED"
expect "first: one commit on master" 1 "$(count "$B1")"
expect "first: tag on the master tip" "$(git -C "$B1" rev-parse refs/heads/master)" "$(tag_target "$B1" v1.0.0)"
expect "first: tree is the tag's tree" "$(git -C "$PRIV" rev-parse "${C1}^{tree}")" "$(git -C "$B1" rev-parse 'refs/heads/master^{tree}')"
expect "first: message" "Release v1.0.0" "$(git -C "$B1" log -1 --format=%s refs/heads/master)"
TIP1="$(git -C "$B1" rev-parse refs/heads/master)"

# 2. already published: no-op --------------------------------------------------------------------
run_publish "$REAL_SCRIPT" "$B1" v1.0.0 "$C1"
expect "noop: reached the API step" 1 "$CURL_REACHED"
expect "noop: master unchanged" "$TIP1" "$(git -C "$B1" rev-parse refs/heads/master)"
expect "noop: still one commit" 1 "$(count "$B1")"
grep -q "already exists on the public remote" "$WORK/out.log" || fail "noop: missing no-op message"

# 3. partial publish, retry ----------------------------------------------------------------------
partial_scenario "$REAL_SCRIPT" partial
expect "partial: retry reached the API step" 1 "$P_REACHED2"
expect "partial: no second commit" 1 "$P_COUNT"
expect "partial: tag lands on the existing tip" "$P_TIP" "$P_TAG"
grep -q "reusing it, no new commit" "$WORK/out.log" || fail "partial: missing reuse message"

# 4. next release with another tree chains a new commit on the previous tip ------------------------
run_publish "$REAL_SCRIPT" "$B1" v1.1.0 "$C2"
expect "next: two commits" 2 "$(count "$B1")"
expect "next: parent is the previous release" "$TIP1" "$(git -C "$B1" rev-parse refs/heads/master^)"
expect "next: tag on the new tip" "$(git -C "$B1" rev-parse refs/heads/master)" "$(tag_target "$B1" v1.1.0)"

# 4b. same tag and subject but a DIFFERENT tree is not reused (isolates the tree half) -------------
# diff_tree_scenario <script> <name>: public master tip = "Release v1.0.0" carrying C1's tree, then
# publish v1.0.0 with C2 (another tree). Sets D_COUNT, D_PARENT_OK, D_TAG_TREE_OK, D_REUSE_MSG.
TREE1="$(git -C "$PRIV" rev-parse "${C1}^{tree}")"
diff_tree_scenario() {
  local script="$1" bare tip
  bare="$(new_pub "$2")"
  tip="$(env "${CI_ID[@]}" git -C "$PRIV" commit-tree "$TREE1" -m "Release v1.0.0")"
  git -C "$PRIV" push -q "file://$bare" "$tip:refs/heads/master"
  run_publish "$script" "$bare" v1.0.0 "$C2"
  D_COUNT="$(count "$bare")"
  D_PARENT_OK=0; D_TAG_TREE_OK=0; D_REUSE_MSG=0
  [ "$(git -C "$bare" rev-parse -q --verify refs/heads/master^ || true)" = "$tip" ] && D_PARENT_OK=1
  [ "$(git -C "$bare" rev-parse -q --verify "refs/tags/v1.0.0^{tree}" || true)" = "$(git -C "$PRIV" rev-parse "${C2}^{tree}")" ] && D_TAG_TREE_OK=1
  if grep -q "reusing it, no new commit" "$WORK/out.log"; then D_REUSE_MSG=1; fi
  return 0
}
diff_tree_scenario "$REAL_SCRIPT" difftree
expect "difftree: new commit chained" 2 "$D_COUNT"
expect "difftree: parent is the old tip" 1 "$D_PARENT_OK"
expect "difftree: tag points at C2's tree" 1 "$D_TAG_TREE_OK"
expect "difftree: no reuse message" 0 "$D_REUSE_MSG"

# 5. same tree but another message is not reused -------------------------------------------------
B5="$(new_pub othermsg)"
TREE1="$(git -C "$PRIV" rev-parse "${C1}^{tree}")"
OTHER="$(env "${CI_ID[@]}" git -C "$PRIV" commit-tree "$TREE1" -m "Something else")"
git -C "$PRIV" push -q "file://$B5" "$OTHER:refs/heads/master"
run_publish "$REAL_SCRIPT" "$B5" v1.0.0 "$C1"
expect "othermsg: new commit chained" 2 "$(count "$B5")"
expect "othermsg: parent is the foreign tip" "$OTHER" "$(git -C "$B5" rev-parse refs/heads/master^)"
expect "othermsg: tag on the new tip" "$(git -C "$B5" rev-parse refs/heads/master)" "$(tag_target "$B5" v1.0.0)"

# 6. fail-loud: an unreachable public remote must not look like "not published" --------------------
run_publish "$REAL_SCRIPT" "$WORK/does-not-exist.git" v1.0.0 "$C1"
[ "$RC" -ne 0 ] && [ "$CURL_REACHED" = 0 ] || fail "unreachable: expected failure before the API step (rc=$RC)"
grep -q "FAILED" "$WORK/out.log" || fail "unreachable: missing FAILED message"

# 6b. reused checkout: a pre-existing, NON-fast-forward refs/publish/public-master must not reject the
# fetch (Task #764). The scratch ref points at an unrelated commit; the public master is another line.
# stale_ref_scenario <script> <name>: sets S_RC, S_REACHED, S_COUNT, S_TAG_OK.
stale_ref_scenario() {
  local script="$1" bare tip stale
  bare="$(new_pub "$2")"
  tip="$(env "${CI_ID[@]}" git -C "$PRIV" commit-tree "$TREE1" -m "Release v0.9.0")"
  git -C "$PRIV" push -q "file://$bare" "$tip:refs/heads/master"
  stale="$(env "${CI_ID[@]}" git -C "$PRIV" commit-tree "$TREE1" -m "stale unrelated scratch tip")"
  git -C "$PRIV" update-ref refs/publish/public-master "$stale"
  run_publish "$script" "$bare" v1.0.0 "$C1"
  S_RC=$RC; S_REACHED=$CURL_REACHED; S_COUNT="$(count "$bare")"
  S_TAG_OK=0
  [ "$(tag_target "$bare" v1.0.0)" = "$(git -C "$bare" rev-parse refs/heads/master)" ] && S_TAG_OK=1
  return 0
}
stale_ref_scenario "$REAL_SCRIPT" stale
expect "stale ref: reached the API step" 1 "$S_REACHED"
expect "stale ref: new commit chained" 2 "$S_COUNT"
expect "stale ref: tag on the new tip" 1 "$S_TAG_OK"

# 7. mutation proof: break the tree comparison -> the partial case must go red ------------------------
MUT="$WORK/mutant-publish-release.sh"
sed 's|= "\$TREE" \]|!= "$TREE" ]|' "$REAL_SCRIPT" > "$MUT"
if cmp -s "$REAL_SCRIPT" "$MUT"; then
  fail "mutation: sed did not change the script (tree comparison not found)"
else
  FAILED_BEFORE=$FAILED
  partial_scenario "$MUT" mutant
  if [ "$P_COUNT" = 1 ] && [ "$P_TAG" = "$P_TIP" ]; then
    fail "mutation: broken tree comparison was NOT detected"
    FAILED_BEFORE=1
  fi
  FAILED=$FAILED_BEFORE
fi

# 7b. mutation proof: remove the tree clause entirely -> the different-tree case must go red -------
MUT2="$WORK/mutant2-publish-release.sh"
sed 's|&& \[ "\$(git rev-parse "\${PARENT}^{tree}")" = "\$TREE" \] \\|\&\& true \\|' "$REAL_SCRIPT" > "$MUT2"
if cmp -s "$REAL_SCRIPT" "$MUT2"; then
  fail "mutation 2: sed did not change the script (tree clause not found)"
else
  FAILED_BEFORE=$FAILED
  diff_tree_scenario "$MUT2" mutant2
  if [ "$D_COUNT" = 1 ] && [ "$D_REUSE_MSG" = 1 ]; then
    : # wrong content reused: the mutant is caught
  else
    fail "mutation 2: removed tree clause was NOT detected"
    FAILED_BEFORE=1
  fi
  FAILED=$FAILED_BEFORE
fi

# 7c. mutation proof: drop the force "+" from the fetch refspec -> the stale-ref case must go red -----
MUT3="$WORK/mutant3-publish-release.sh"
sed 's|+master:refs/publish/public-master|master:refs/publish/public-master|' "$REAL_SCRIPT" > "$MUT3"
if cmp -s "$REAL_SCRIPT" "$MUT3"; then
  fail "mutation 3: sed did not change the script (forced refspec not found)"
else
  FAILED_BEFORE=$FAILED
  stale_ref_scenario "$MUT3" mutant3
  if [ "$S_REACHED" = 0 ] && [ "$S_RC" -ne 0 ]; then
    : # rejected fetch: the mutant is caught
  else
    fail "mutation 3: non-forced fetch was NOT detected"
    FAILED_BEFORE=1
  fi
  FAILED=$FAILED_BEFORE
fi

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: publish-release.sh publishes a first release as one synthetic commit plus tag, is a no-op once the tag exists, reuses the public master tip (no second commit) when a retry follows a partial publish with the same tree and 'Release <tag>' message, chains a new commit for another tree or another message, fails loud on an unreachable remote, refuses a same-tag same-subject tip with another tree, and reuses a checkout whose scratch ref is non-fast-forward, and the inverted-tree-comparison, removed-tree-clause and non-forced-fetch mutants are all caught"
