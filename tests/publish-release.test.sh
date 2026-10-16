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
# API phase (SCR-11): default branch, Release, installer asset, idempotence, failure lines; needs jq.
# Docs fact (docs/tooling): SCR-11 - publish-release.sh publishes a release tag as one snapshot commit to the public mirror.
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
      GIT_CONFIG_COUNT=1 GIT_ALLOW_PROTOCOL=file \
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

# 8. API phase (SCR-11): default branch, the public Release, the install.sh asset ----------------------
# A recording `curl` (a node fake of the few public-project and private-project endpoints the script calls) stands
# in for gitlab.com and the private API. Needs jq, which the script itself uses to build its request bodies.
command -v jq >/dev/null 2>&1 || { echo "ERROR: jq not found on PATH (the API phase drives the script's own jq steps)" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH (the API phase fake is node)" >&2; exit 1; }
mkdir -p "$WORK/apibin"
# The stale-ref scenarios above leave a deliberately non-fast-forward scratch ref in the private checkout.
git -C "$PRIV" update-ref -d refs/publish/public-master
cat > "$WORK/api-fake.cjs" <<'NODE_EOF'
'use strict';
const fs = require('fs');
const path = require('path');
const st = process.env.API_STATE;
const args = process.argv.slice(2);
let method = 'GET', out = null, writeCode = false, fail = false, data = null, form = null, url = '', header = '';
for (let i = 0; i < args.length; i += 1) {
  const a = args[i];
  if (a === '--request') { method = args[i + 1]; i += 1; }
  else if (a === '-o') { out = args[i + 1]; i += 1; }
  else if (a === '-w') { writeCode = true; i += 1; }
  else if (a === '--header') { header += args[i + 1] + '\n'; i += 1; }
  else if (a === '--data') { data = args[i + 1]; i += 1; }
  else if (a === '--form') { form = args[i + 1]; i += 1; }
  else if (a.startsWith('-') && !a.startsWith('--')) { if (a.includes('f')) fail = true; }
  else if (!a.startsWith('--')) url = a;
}
const rd = (n, d) => (fs.existsSync(path.join(st, n)) ? fs.readFileSync(path.join(st, n), 'utf8').trim() : d);
fs.appendFileSync(path.join(st, 'calls.log'), method + ' ' + url + '\n');
fs.appendFileSync(path.join(st, 'headers.log'), url + ' ' + header.replace(/\n/g, ' ') + '\n');
const PUB = 'https://gitlab.com/api/v4/projects/kekrop-lab%2Fagent-core%2Finstructions';
const tag = process.env.API_TAG;
// Fail closed: a URL that is neither the (faked) public API nor the (faked) private API is recorded and refused,
// so the test can assert none was ever asked for.
if (!(url === PUB || url.startsWith(PUB + '/') || url.startsWith('http://127.0.0.1:9/'))) {
  fs.appendFileSync(path.join(st, 'unexpected-urls.log'), url + '\n');
  process.exit(99);
}
if (url.startsWith('http://127.0.0.1:9/') && rd('private-code', '200') === 'unreachable') process.exit(7); // curl: could not connect
let code = 404, body = { message: '404 Not Found' };
if (url === PUB) {
  code = 200;
  if (method === 'PUT') { fs.writeFileSync(path.join(st, 'default-branch'), 'master'); body = {}; }
  else body = { default_branch: rd('default-branch', 'main') };
} else if (url === PUB + '/releases/' + tag && method === 'GET') {
  code = Number(rd('release-code', '404'));
  body = code === 200 ? { assets: { links: rd('release-has-asset', '0') === '1' ? [{ name: 'install.sh' }] : [] } } : { message: 'x' };
} else if (url === PUB + '/uploads' && method === 'POST') {
  fs.copyFileSync(form.replace(/^file=@/, ''), path.join(st, 'uploaded-install.sh'));
  code = 201; body = { full_path: '/-/project/1/uploads/abc/install.sh' };
} else if (url === PUB + '/releases' && method === 'POST') {
  fs.copyFileSync(data.replace(/^@/, ''), path.join(st, 'release-post.json')); code = 201; body = {};
} else if (url === PUB + '/releases/' + tag + '/assets/links' && method === 'POST') {
  fs.copyFileSync(data.replace(/^@/, ''), path.join(st, 'link-post.json')); code = 201; body = {};
} else if (url === 'http://127.0.0.1:9/projects/3/releases/' + tag) {
  code = Number(rd('private-code', '200'));
  body = code === 200 ? { description: 'private notes for ' + tag } : { message: 'x' };
}
if (fail && code >= 400) process.exit(22);
const text = JSON.stringify(body);
if (out) fs.writeFileSync(out, text);
if (writeCode) process.stdout.write(String(code));
else if (!out) process.stdout.write(text);
NODE_EOF
cat > "$WORK/apibin/curl" <<EOF
#!/bin/sh
exec node "$WORK/api-fake.cjs" "\$@"
EOF
chmod +x "$WORK/apibin/curl"

# run_api <bare> <tag> <commit> [VAR=value ...] -> RC, OUT in $WORK/api-out.log; fresh state unless API_KEEP=1
run_api() {
  local bare="$1" tag="$2" commit="$3"; shift 3
  RC=0
  ( cd "$PRIV" && env -u CI_COMMIT_TAG -u CI_COMMIT_SHA -u CI_PROJECT_ID -u CI_JOB_TOKEN -u CI_API_V4_URL \
      PATH="$WORK/apibin:$PATH" API_STATE="$WORK/api-state" API_TAG="$tag" \
      GIT_CONFIG_COUNT=1 GIT_ALLOW_PROTOCOL=file GIT_CONFIG_KEY_0="url.file://${bare}.insteadOf" GIT_CONFIG_VALUE_0="https://publish-bot:tok-PUBSECRET@gitlab.com/kekrop-lab/agent-core/instructions.git" \
      TAG="$tag" COMMIT_SHA="$commit" PUBLIC_PUBLISH_TOKEN=tok-PUBSECRET \
      PRIVATE_API_V4_URL_OVERRIDE=http://127.0.0.1:9 PRIVATE_PROJECT_ID=3 PRIVATE_API_TOKEN=priv-SECRET "$@" \
      bash "$REAL_SCRIPT" ) >"$WORK/api-out.log" 2>&1 || RC=$?
  cp "$WORK/api-out.log" "$WORK/out.log" # so a failure shows this run's output
  [ ! -s "$WORK/api-state/unexpected-urls.log" ] || fail "hygiene: the fake curl was asked for a URL outside the fake API bases: $(cat "$WORK/api-state/unexpected-urls.log")"
}
api_reset() { rm -rf "$WORK/api-state"; mkdir -p "$WORK/api-state"; : > "$WORK/api-state/calls.log"; }
api_calls() { cat "$WORK/api-state/calls.log"; }
api_has() { grep -qF "$1" "$WORK/api-state/calls.log"; } # file operand, not a pipe: no SIGPIPE under pipefail
out_has() { grep -qF "$1" "$WORK/api-out.log"; }

# 8a. a first publish: default branch repointed, Release created from the private notes, installer attached
B8="$(new_pub api-first)"
api_reset
run_api "$B8" v1.0.0 "$C1"
expect "api first: exit" 0 "$RC"
api_has "PUT https://gitlab.com/api/v4/projects/kekrop-lab%2Fagent-core%2Finstructions" || fail "api first: the default branch was not set"
api_has "POST https://gitlab.com/api/v4/projects/kekrop-lab%2Fagent-core%2Finstructions/uploads" || fail "api first: install.sh was not uploaded"
[ -f "$WORK/api-state/release-post.json" ] || fail "api first: no Release was created"
if [ -f "$WORK/api-state/release-post.json" ]; then
  expect "api first: release tag" v1.0.0 "$(jq -r .tag_name "$WORK/api-state/release-post.json")"
  case "$(jq -r .description "$WORK/api-state/release-post.json")" in "private notes for v1.0.0"*) ;; *) fail "api first: the description is not this project's own Release notes" ;; esac
  expect "api first: asset name" install.sh "$(jq -r '.assets.links[0].name' "$WORK/api-state/release-post.json")"
  expect "api first: asset url" "https://gitlab.com/-/project/1/uploads/abc/install.sh" "$(jq -r '.assets.links[0].url' "$WORK/api-state/release-post.json")"
  # A Windows jq.exe rewrites a leading-slash argument into a drive path, so only the tail is compared.
  case "$(jq -r '.assets.links[0].direct_asset_path' "$WORK/api-state/release-post.json")" in
    /install.sh|*/Git/install.sh) ;;
    *) fail "api first: permalink path is not /install.sh" ;;
  esac
fi
grep -q 'AGENT_CORE_TAG="v1.0.0"' "$WORK/api-state/uploaded-install.sh" 2>/dev/null || fail "api first: the uploaded installer does not carry the tag"
if grep -q '@AGENT_CORE_[A-Z_]*@' "$WORK/api-state/uploaded-install.sh" 2>/dev/null; then fail "api first: the uploaded installer still has a placeholder"; fi
if grep -q 'PUBSECRET\|priv-SECRET' "$WORK/api-out.log"; then fail "api first: a token was printed"; fi
out_has "confirmed" || fail "api first: missing the confirmation line"

# 8b. a re-run: tag exists (no-op), default branch already master (no PUT), Release has the asset (no upload, no POST)
api_reset
printf 'master' > "$WORK/api-state/default-branch"
printf '200' > "$WORK/api-state/release-code"
printf '1' > "$WORK/api-state/release-has-asset"
run_api "$B8" v1.0.0 "$C1"
expect "api rerun: exit" 0 "$RC"
if grep -q '^PUT \|^POST ' "$WORK/api-state/calls.log"; then fail "api rerun: a write was made: $(api_calls | tr '\n' ' ')"; fi
out_has "already carries" || fail "api rerun: missing the asset no-op message"

# 8c. the Release exists without the asset: only a link is added, the Release itself is untouched
api_reset
printf 'master' > "$WORK/api-state/default-branch"
printf '200' > "$WORK/api-state/release-code"
run_api "$B8" v1.0.0 "$C1"
expect "api link-only: exit" 0 "$RC"
[ -f "$WORK/api-state/link-post.json" ] || fail "api link-only: no asset link was posted"
[ ! -f "$WORK/api-state/release-post.json" ] || fail "api link-only: the Release itself was posted again"
api_has "POST https://gitlab.com/api/v4/projects/kekrop-lab%2Fagent-core%2Finstructions/uploads" || fail "api link-only: the installer was not uploaded"

# 8d. no private Release object: falls back to the default notes
api_reset
printf 'master' > "$WORK/api-state/default-branch"
printf '404' > "$WORK/api-state/private-code"
run_api "$B8" v1.0.0 "$C1"
expect "api no private release: exit" 0 "$RC"
case "$(jq -r .description "$WORK/api-state/release-post.json" 2>/dev/null)" in "Release v1.0.0."*) ;; *) fail "api no private release: the fallback description is missing" ;; esac

# 8e. failures exit 1 with a `publish-release: FAILED` line: an unexpected HTTP status, and no credential for the private API
api_reset
printf 'master' > "$WORK/api-state/default-branch"
printf '500' > "$WORK/api-state/release-code"
run_api "$B8" v1.0.0 "$C1"
expect "api unexpected status: exit" 1 "$RC"
out_has "publish-release: FAILED" || fail "api unexpected status: missing the FAILED line"
out_has "unexpected HTTP 500" || fail "api unexpected status: the status is not named"
api_reset
run_api "$B8" v1.0.0 "$C1" PRIVATE_API_TOKEN=
expect "api no private credential: exit" 1 "$RC"
out_has "publish-release: FAILED" || fail "api no private credential: missing the FAILED line"
# an unreachable private API is also a FAILED line (curl could not connect), not a silent "release absent"
api_reset
printf 'master' > "$WORK/api-state/default-branch"
printf 'unreachable' > "$WORK/api-state/private-code"
run_api "$B8" v1.0.0 "$C1"
expect "api unreachable private API: exit" 1 "$RC"
out_has "publish-release: FAILED" || fail "api unreachable private API: missing the FAILED line"
out_has "could not connect" || fail "api unreachable private API: the connectivity failure is not named"
# a missing required variable exits 1 with bash's own :? message, never a `publish-release: FAILED` line
api_reset
run_api "$B8" v1.0.0 "$C1" PUBLIC_PUBLISH_TOKEN=
expect "api no public token: exit" 1 "$RC"
out_has "PUBLIC_PUBLISH_TOKEN is not set" || fail "api no public token: the :? message is missing"
if out_has "publish-release: FAILED"; then fail "api no public token: a missing variable must not print the FAILED line"; fi

# 9. never a real host (SCR-11 test hygiene) -------------------------------------------------------
# Guarantees, in order: (1) git runs with GIT_ALLOW_PROTOCOL=file, so even a missing or wrong url.insteadOf
# redirect cannot open an https connection - it fails with "transport not allowed"; (2) the only `curl` on
# PATH is a fake that refuses and records any URL outside the two fake API bases; (3) the checks below prove it.
[ "$(PATH="$WORK/apibin:$PATH" command -v curl)" = "$WORK/apibin/curl" ] || fail "hygiene: the fake curl is not first on PATH"
[ "$(PATH="$WORK/bin:$PATH" command -v curl)" = "$WORK/bin/curl" ] || fail "hygiene: the failing curl stub is not first on PATH"
# (every run_api above and below also asserts the fake saw no URL outside its two bases, see run_api)
# A wrong or missing redirect must fail closed instead of falling through to gitlab.com. The script hides git's own
# stderr, so the proof is the git trace: no http transport helper (the only way git reaches gitlab.com) is started.
for variant in wrong none; do
  api_reset
  rm -f "$WORK/git-trace.log"
  if [ "$variant" = wrong ]; then
    run_api "$B8" v1.0.0 "$C1" GIT_TRACE="$WORK/git-trace.log" GIT_CONFIG_VALUE_0="https://publish-bot:WRONG@gitlab.com/kekrop-lab/agent-core/instructions.git"
  else
    run_api "$B8" v1.0.0 "$C1" GIT_TRACE="$WORK/git-trace.log" GIT_CONFIG_COUNT=0
  fi
  [ "$RC" -ne 0 ] || fail "hygiene ($variant redirect): the run did not fail"
  out_has "publish-release: FAILED" || fail "hygiene ($variant redirect): the run did not stop with a FAILED line"
  [ -s "$WORK/git-trace.log" ] || fail "hygiene ($variant redirect): no git trace was written, so the proof is void"
  if grep -q 'remote-http' "$WORK/git-trace.log" 2>/dev/null; then fail "hygiene ($variant redirect): git started an http transport"; fi
  if api_has "POST"; then fail "hygiene ($variant redirect): a write reached the fake"; fi
done

if [ "$FAILED" -ne 0 ]; then
  echo "FAILED: see above" >&2
  exit 1
fi
echo "OK: publish-release.sh publishes a first release as one synthetic commit plus tag, is a no-op once the tag exists, reuses the public master tip (no second commit) when a retry follows a partial publish with the same tree and 'Release <tag>' message, chains a new commit for another tree or another message, fails loud on an unreachable remote, refuses a same-tag same-subject tip with another tree, and reuses a checkout whose scratch ref is non-fast-forward, and the inverted-tree-comparison, removed-tree-clause and non-forced-fetch mutants are all caught, and the API phase passes (default branch repointed once, Release created from the private notes with the rendered installer attached, a re-run writes nothing, a Release without the asset only gains the link, fallback notes, FAILED lines for an unexpected status, a missing private credential and an unreachable private API, a missing required variable exits with the :? message, and a wrong or missing redirect fails closed without any network)"
