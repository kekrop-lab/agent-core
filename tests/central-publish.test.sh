#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Oracle for scripts/central-publish.sh (Task #1416): the publish of pom.xml to Maven Central, its rehearsal, its
# cleanup and the version gate. The script runs from a scratch copy against tests/fixtures/central/FakeCentral.java on
# loopback; `mvn` is a stub on PATH that writes the signature file, except in the two signing cases, which run the real
# maven-gpg-plugin with a throwaway key (it is resolved like every Maven dependency of this test group; no gpg binary).
# Runs in the tests-maven CI group (java, jar, mvn, curl, git). Performs no bootstrap.sh install.
#
# Usage: bash tests/central-publish.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   VEN-POM-1  (signed, with the Java signer)
#   VEN-FMT-9  (the publishing build runs the format check)
#   VEN-POM-7  (404 only uploads; present is green; any other answer is red)
#   VEN-POM-8  (rejected validation, missing credential, failed signature are red with the reason; retries)
#   VEN-POM-10 (the rehearsal drops its deployment, also after a failure or a cancel, and never publishes)
#   VEN-POM-11 (the version gate)
#   VEN-POM-12 (credentials never reach the log or the checkout)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -euo pipefail

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/scripts/central-publish.sh"
for tool in java jar mvn curl git base64; do
  command -v "$tool" >/dev/null 2>&1 || { echo "ERROR: $tool not found on PATH" >&2; exit 1; }
done

WORK="$(mktemp -d)"
FAKE_PID=""
trap '[ -z "$FAKE_PID" ] || { kill "$FAKE_PID" 2>/dev/null && wait "$FAKE_PID" 2>/dev/null; } || true; rm -rf "$WORK" 2>/dev/null || true' EXIT
unset GITLAB_CI CI_COMMIT_TAG CI_PIPELINE_ID CI_JOB_ID CI_PROJECT_DIR
export NO_PROXY=127.0.0.1 no_proxy=127.0.0.1

FAIL_COUNT=0
FAILURES=""
fail() {
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$1]: $2"
}
assert_eq() { [ "$3" = "$2" ] || fail "$1" "expected [$2] got [$3]"; }
assert_has() { case "$2" in *"$3"*) ;; *) fail "$1" "expected to contain [$3], got: $(printf '%s' "$2" | tail -c 700)" ;; esac }
assert_not() { case "$2" in *"$3"*) fail "$1" "must not contain [$3]" ;; esac }

# --- the scratch project, the stub mvn and the fake ---------------------------------------------------------------
PROJ="$WORK/project"
mkdir -p "$PROJ/scripts" "$WORK/stub" "$WORK/fake"
cp "$SCRIPT" "$PROJ/scripts/central-publish.sh"
cp "$REPO_ROOT/pom.xml" "$PROJ/pom.xml"
VERSION="$(sed -n 's:^  <version>\(.*\)</version>.*:\1:p' "$PROJ/pom.xml" | sed -n '1p')"
cat >"$WORK/stub/mvn" <<'EOF'
#!/bin/sh
[ -z "${STUB_MVN_FAILS:-}" ] || { echo "[ERROR] stub: cannot sign"; exit 1; }
[ -n "$MAVEN_GPG_KEY" ] && [ -n "$MAVEN_GPG_PASSPHRASE" ] || exit 3
version="$(sed -n 's:^  <version>\(.*\)</version>.*:\1:p' pom.xml | sed -n '1p')"
case " $* " in *" verify "*) ;; *) exit 4 ;; esac
mkdir -p target && cp pom.xml "target/agent-core-parent-$version.pom"
echo "-----BEGIN PGP SIGNATURE-----" >"target/agent-core-parent-$version.pom.asc"
EOF
chmod +x "$WORK/stub/mvn"

cp "$SCRIPT_DIR/fixtures/central/FakeCentral.java" "$WORK/fake/"
: >"$WORK/fake/scenario"
(cd "$WORK/fake" && exec java FakeCentral.java . >server.log 2>&1) &
FAKE_PID=$!
for _ in $(seq 1 300); do [ -s "$WORK/fake/port" ] && break; sleep 0.2; done
[ -s "$WORK/fake/port" ] || { echo "ERROR: the fake did not start: $(cat "$WORK/fake/server.log")" >&2; exit 1; }
URL="http://127.0.0.1:$(cat "$WORK/fake/port")"

TOKEN_USER="tokuser-7Qx"
TOKEN_PASS="tokpass-9Zk"
BEARER="$(printf '%s:%s' "$TOKEN_USER" "$TOKEN_PASS" | base64 | tr -d '\n')"

scenario() { : >"$WORK/fake/requests"; rm -f "$WORK/fake/upload" "$PROJ/.central-publish-record"; printf '%s\n' "$@" >"$WORK/fake/scenario"; }
requests() { cat "$WORK/fake/requests" 2>/dev/null || true; }
count() { requests | grep -c "^$1" || true; }

# run <mode> [VAR=value...]: sets OUT and RC.
run() {
  local mode="$1"
  shift
  RC=0
  OUT="$(cd "$WORK" && env PATH="$WORK/stub:$PATH" CENTRAL_PORTAL_URL="$URL" CENTRAL_REPO_URL="$URL/maven2" \
    CENTRAL_POLL_SECONDS=1 CENTRAL_WAIT_SECONDS=20 CENTRAL_DROP_WAIT_SECONDS=20 \
    CENTRAL_TOKEN_USERNAME="$TOKEN_USER" CENTRAL_TOKEN_PASSWORD="$TOKEN_PASS" \
    SIGNING_KEY="$(printf 'armored key' | base64)" SIGNING_KEY_PASSPHRASE="passphrase-4Lm" \
    CI_JOB_ID=11 CI_PIPELINE_ID=77 "$@" bash "$PROJ/scripts/central-publish.sh" "$mode" 2>&1)" || RC=$?
}
publish() { run publish CI_COMMIT_TAG=v9.9.9 "$@"; }
rehearse() { run rehearsal "$@"; }
assert_secret_free() {
  local s
  for s in "$TOKEN_USER" "$TOKEN_PASS" "$BEARER" passphrase-4Lm; do assert_not "VEN-POM-12 $1: no credential in the log" "$OUT" "$s"; done
}

# --- VEN-POM-7: present, absent, any other answer ------------------------------------------------------------------
scenario repo=200
publish CENTRAL_TOKEN_USERNAME= SIGNING_KEY=
assert_eq "VEN-POM-7 present: green" 0 "$RC"
assert_has "VEN-POM-7 present: says so" "$OUT" "already on Maven Central"
assert_eq "VEN-POM-7 present: one request, the POM of this exact version" \
  "GET /maven2/org/kekrop/agent-core/agent-core-parent/$VERSION/agent-core-parent-$VERSION.pom auth=null" "$(requests)"

scenario repo=404 status=PENDING,VALIDATING,VALIDATED after=PUBLISHING,PUBLISHED
publish
assert_eq "VEN-POM-7 absent: green" 0 "$RC"
assert_has "VEN-POM-7 absent: published" "$OUT" "org.kekrop.agent-core:agent-core-parent:$VERSION is published"
assert_eq "VEN-POM-7 absent: one upload" 1 "$(count 'POST /api/v1/publisher/upload')"
assert_has "VEN-POM-7 the upload is user-managed, under the version of pom.xml" "$(requests)" \
  "POST /api/v1/publisher/upload?name=agent-core-parent-$VERSION&publishingType=USER_MANAGED auth=Bearer $BEARER"
assert_eq "VEN-POM-7 absent: one publish request" 1 "$(count 'POST /api/v1/publisher/deployment/d1')"
assert_eq "VEN-POM-7 absent: nothing dropped" 0 "$(count DELETE)"
assert_secret_free "publish"
# The uploaded bundle: the multipart body holds a zip; its entries are stored in the Maven layout.
names="$(tr -c '[:print:]' '\n' <"$WORK/fake/upload")"
for f in pom pom.asc pom.md5 pom.sha1; do
  assert_has "VEN-POM-1 the bundle holds .$f" "$names" "org/kekrop/agent-core/agent-core-parent/$VERSION/agent-core-parent-$VERSION.$f"
done
[ ! -e "$PROJ/.central-deployment-id" ] || fail "VEN-POM-8 after a publish no deployment stays armed" "id file left"
assert_eq "VEN-POM-8 the record of the publish request" "$VERSION d1" "$(cat "$PROJ/.central-publish-record")"
assert_eq "VEN-POM-12 the checkout holds nothing but that record" ".central-publish-record pom.xml scripts" "$(cd "$PROJ" && LC_ALL=C ls -A | tr '\n' ' ' | sed 's/ $//')"

for code in 500 503 302 403; do
  scenario repo=$code
  publish
  assert_eq "VEN-POM-7 repository answers $code: red" 1 "$RC"
  assert_has "VEN-POM-7 repository answers $code: not read as absent" "$OUT" "cannot tell whether"
  assert_eq "VEN-POM-7 repository answers $code: only the one request" 1 "$(requests | wc -l | tr -d ' ')"
done
scenario
publish CENTRAL_REPO_URL=http://127.0.0.1:1/maven2
assert_eq "VEN-POM-7 repository unreachable: red" 1 "$RC"
assert_eq "VEN-POM-7 repository unreachable: nothing sent to the portal" "" "$(requests)"

scenario published=true
publish
assert_eq "VEN-POM-8 published by the portal, not yet on the repository: green" 0 "$RC"
assert_eq "VEN-POM-8 ... and no second upload" 0 "$(count 'POST')"
scenario published=500
publish
assert_eq "VEN-POM-7 the portal's published endpoint answers 500: red" 1 "$RC"
assert_eq "VEN-POM-7 ... and no upload" 0 "$(count 'POST')"

# --- VEN-POM-8: red with the reason --------------------------------------------------------------------------------
for name in CENTRAL_TOKEN_USERNAME CENTRAL_TOKEN_PASSWORD SIGNING_KEY SIGNING_KEY_PASSPHRASE; do
  for value in "" PLACEHOLDER-replace-before-release; do
    scenario
    publish "$name=$value"
    assert_eq "VEN-POM-8 $name '$value': red" 1 "$RC"
    assert_has "VEN-POM-8 $name '$value': named" "$OUT" "$name ("
    assert_eq "VEN-POM-8 $name '$value': refused before anything is uploaded" 0 "$(count POST)"
  done
done

scenario
publish STUB_MVN_FAILS=1
assert_eq "VEN-POM-8 failed signature: red" 1 "$RC"
assert_has "VEN-POM-8 failed signature: reason" "$OUT" "signature failed"
assert_eq "VEN-POM-8 failed signature: nothing uploaded" 0 "$(count POST)"

scenario upload=500
publish
assert_eq "VEN-POM-8 upload refused: red" 1 "$RC"
assert_has "VEN-POM-8 upload refused: the answer is printed" "$OUT" "HTTP 500"
assert_secret_free "an answer that echoes the header"

scenario status=VALIDATING,FAILED
publish
assert_eq "VEN-POM-8 rejected validation: red" 1 "$RC"
assert_has "VEN-POM-8 rejected validation: the portal's reason" "$OUT" "reason-from-portal"
assert_eq "VEN-POM-8 rejected validation: never published" 0 "$(count 'POST /api/v1/publisher/deployment')"
assert_eq "VEN-POM-8 rejected validation: dropped, a retry starts clean" 1 "$(count DELETE)"

scenario publish=500
publish
assert_eq "VEN-POM-8 publish refused: red" 1 "$RC"
assert_eq "VEN-POM-8 publish refused, still VALIDATED: dropped" 1 "$(count DELETE)"

scenario after=FAILED
publish
assert_eq "VEN-POM-8 publishing fails: red" 1 "$RC"
assert_eq "VEN-POM-8 after an accepted publish nothing is dropped" 0 "$(count DELETE)"

scenario after=PUBLISHING
publish CENTRAL_WAIT_SECONDS=2
assert_eq "VEN-POM-7 still PUBLISHING at the deadline: green" 0 "$RC"
assert_has "VEN-POM-7 ... and says so" "$OUT" "still PUBLISHING"
assert_eq "VEN-POM-7 ... nothing dropped" 0 "$(count DELETE)"

# --- VEN-POM-8: a retry while the earlier deployment is still on its way (the record in the job's cache) --------------
scenario after=PUBLISHING
publish CENTRAL_WAIT_SECONDS=2
# retry <state...>: the next run of the job, with the record kept and the earlier deployment in that state.
retry() {
  : >"$WORK/fake/requests"
  printf '%s\n' "$@" >"$WORK/fake/scenario"
  publish
}
for state in PUBLISHING PENDING VALIDATING; do
  retry "before=$state"
  assert_eq "VEN-POM-8 retry, $state: red" 1 "$RC"
  assert_has "VEN-POM-8 retry, $state: names the deployment" "$OUT" "deployment d1"
  assert_eq "VEN-POM-8 retry, $state: nothing uploaded" 0 "$(count 'POST /api/v1/publisher/upload')"
done
retry statuscode=500
assert_eq "VEN-POM-8 retry, state unreadable: red" 1 "$RC"
assert_eq "VEN-POM-8 retry, state unreadable: nothing uploaded" 0 "$(count 'POST /api/v1/publisher/upload')"
retry before=PUBLISHED
assert_eq "VEN-POM-8 retry, PUBLISHED: green" 0 "$RC"
assert_eq "VEN-POM-8 retry, PUBLISHED: nothing uploaded" 0 "$(count 'POST /api/v1/publisher/upload')"
for first in FAILED VALIDATED; do
  echo "$VERSION d1" >"$PROJ/.central-publish-record"
  retry "before=$first"
  assert_eq "VEN-POM-8 retry, $first: goes on and publishes" 0 "$RC"
  assert_eq "VEN-POM-8 retry, $first: one upload" 1 "$(count 'POST /api/v1/publisher/upload')"
  assert_eq "VEN-POM-8 retry, $first: a VALIDATED one is dropped first" "$([ "$first" = VALIDATED ] && echo 1 || echo 0)" "$(count DELETE)"
done
echo "$VERSION d1" >"$PROJ/.central-publish-record"
retry statuscode=404
assert_eq "VEN-POM-8 retry, the portal does not know the id: goes on" 0 "$RC"
assert_eq "VEN-POM-8 retry, unknown id: one upload" 1 "$(count 'POST /api/v1/publisher/upload')"
echo "0.9.0 d1" >"$PROJ/.central-publish-record"
retry after=PUBLISHED
assert_eq "VEN-POM-8 a record of another version is not consulted: green" 0 "$RC"
assert_eq "VEN-POM-8 ... one upload" 1 "$(count 'POST /api/v1/publisher/upload')"
# The rehearsal neither writes nor reads the record.
scenario status=VALIDATED
rehearse
[ ! -e "$PROJ/.central-publish-record" ] || fail "VEN-POM-10 the rehearsal writes no record" "record written"
echo "$VERSION d1" >"$PROJ/.central-publish-record"
: >"$WORK/fake/requests"
rehearse
assert_eq "VEN-POM-10 the rehearsal ignores a record: green" 0 "$RC"
assert_eq "VEN-POM-10 ... and keeps it" "$VERSION d1" "$(cat "$PROJ/.central-publish-record")"

# A publish request that gets no answer, then a drop that finds the deployment on its way.
scenario publish=500 status=VALIDATED,VALIDATED,PUBLISHING
publish
assert_eq "VEN-POM-8 publish refused, then PUBLISHING: red" 1 "$RC"
assert_has "VEN-POM-8 ... says not to drop it" "$OUT" "do not drop it"
assert_eq "VEN-POM-8 ... and drops nothing" 0 "$(count DELETE)"

CI_JOB="$(sed -n '/^publish-maven-parent:/,/^$/p' "$REPO_ROOT/.gitlab-ci.yml")"
assert_has "VEN-POM-10 after_script may outlive the drop wait" "$CI_JOB" 'RUNNER_AFTER_SCRIPT_TIMEOUT: "12m"'
assert_has "VEN-POM-8 the record survives a failed job" "$CI_JOB" "- .central-publish-record
    when: always"

# --- the guards around the mode and the addresses ------------------------------------------------------------------
scenario
run publish
assert_eq "VEN-POM-7 publish without a tag: red" 1 "$RC"
rehearse CI_COMMIT_TAG=v9.9.9
assert_eq "VEN-POM-10 rehearsal on a tag: red" 1 "$RC"
publish GITLAB_CI=true
assert_eq "VEN-POM-12 in CI another address is refused" 1 "$RC"
assert_has "VEN-POM-12 ... says so" "$OUT" "in CI the portal address must be"
assert_eq "VEN-POM-12 ... and nothing is sent" "" "$(requests)"

scenario status=FAILED
publish SHELLOPTS=xtrace
assert_secret_free "a caller's xtrace"

# --- VEN-POM-10: the rehearsal -------------------------------------------------------------------------------------
scenario status=VALIDATING,VALIDATED
rehearse
assert_eq "VEN-POM-10 success: green" 0 "$RC"
assert_has "VEN-POM-10 a throwaway version" "$(requests)" "upload?name=agent-core-parent-0.0.0-rehearsal.77&publishingType=USER_MANAGED"
assert_eq "VEN-POM-10 success: dropped" 1 "$(count 'DELETE /api/v1/publisher/deployment/d1')"
assert_eq "VEN-POM-10 success: never published" 0 "$(count 'POST /api/v1/publisher/deployment')"
assert_secret_free "rehearsal"

scenario status=FAILED
rehearse
assert_eq "VEN-POM-10 failure: red" 1 "$RC"
assert_eq "VEN-POM-10 failure: dropped" 1 "$(count DELETE)"
assert_eq "VEN-POM-10 failure: never published" 0 "$(count 'POST /api/v1/publisher/deployment')"

scenario delete=500
rehearse
assert_eq "VEN-POM-10 a refused drop is red" 1 "$RC"
assert_has "VEN-POM-10 ... and names the deployment" "$OUT" "deployment d1"

scenario repo=200
rehearse
assert_eq "VEN-POM-10 version already on Central: green" 0 "$RC"
assert_eq "VEN-POM-10 ... nothing uploaded" 0 "$(count POST)"

# A cancel while the portal validates.
scenario status=VALIDATING
(
  cd "$WORK"
  exec env PATH="$WORK/stub:$PATH" CENTRAL_PORTAL_URL="$URL" CENTRAL_REPO_URL="$URL/maven2" CENTRAL_POLL_SECONDS=1 \
    CENTRAL_TOKEN_USERNAME="$TOKEN_USER" CENTRAL_TOKEN_PASSWORD="$TOKEN_PASS" SIGNING_KEY=a2V5 SIGNING_KEY_PASSPHRASE=p \
    CI_JOB_ID=11 CI_PIPELINE_ID=77 bash "$PROJ/scripts/central-publish.sh" rehearsal >"$WORK/cancel.log" 2>&1
) &
job=$!
for _ in $(seq 1 100); do [ "$(count 'POST /api/v1/publisher/status')" != 0 ] && break; sleep 0.2; done
kill -TERM "$job"
sleep 2
printf 'status=VALIDATED\n' >"$WORK/fake/scenario"
RC=0
wait "$job" || RC=$?
assert_eq "VEN-POM-10 cancel: the job does not succeed" 143 "$RC"
assert_eq "VEN-POM-10 cancel: dropped" 1 "$(count DELETE)"
assert_eq "VEN-POM-10 cancel: never published" 0 "$(count 'POST /api/v1/publisher/deployment')"

# after_script: a deployment the killed job left armed.
scenario
echo "11 d1" >"$PROJ/.central-deployment-id"
RC=0
OUT="$(cd "$PROJ" && env CENTRAL_PORTAL_URL="$URL" CENTRAL_REPO_URL="$URL/maven2" CI_JOB_ID=11 \
  CENTRAL_TOKEN_USERNAME="$TOKEN_USER" CENTRAL_TOKEN_PASSWORD="$TOKEN_PASS" bash scripts/central-publish.sh cleanup 2>&1)" || RC=$?
assert_eq "VEN-POM-10 cleanup: green" 0 "$RC"
assert_eq "VEN-POM-10 cleanup drops the armed deployment" 1 "$(count 'DELETE /api/v1/publisher/deployment/d1')"
scenario
echo "12 d1" >"$PROJ/.central-deployment-id"
run cleanup
assert_eq "VEN-POM-10 cleanup of another job's id: nothing is sent" "" "$(requests)"
rm -f "$PROJ/.central-deployment-id"
run cleanup
assert_eq "VEN-POM-10 cleanup with nothing armed: green" 0 "$RC"

# --- VEN-POM-8 / VEN-POM-12: the real signer -----------------------------------------------------------------------
KEY="$(cat "$SCRIPT_DIR/fixtures/central/throwaway-signing-key.b64")"
# A local repository of its own: the tests of this group run in parallel, and Maven processes that download into one
# repository at the same time can fail.
export MAVEN_ARGS="-Dmaven.repo.local=$WORK/m2"
scenario
run publish CI_COMMIT_TAG=v9.9.9 PATH="$PATH" SIGNING_KEY="$KEY" SIGNING_KEY_PASSPHRASE=throwaway-test-passphrase
assert_eq "VEN-POM-1 real maven-gpg-plugin with the Java signer: green" 0 "$RC"
[ "$RC" = 0 ] || printf '%s\n' "$OUT" | tail -n 40 | sed 's/^/    | /' >&2
assert_has "VEN-POM-1 the bundle carries an armored signature" "$(tr -c '[:print:]' '\n' <"$WORK/fake/upload")" "agent-core-parent-$VERSION.pom.asc"
assert_has "VEN-FMT-9 the publishing build runs the format check of the parent" "$OUT" "spotless:3.12.0:check (spotless-check)"
assert_not "VEN-POM-12 the passphrase is not in the log" "$OUT" "throwaway-test-passphrase"
assert_not "VEN-POM-12 the key is not in the log" "$OUT" "PRIVATE KEY"
scenario
run publish CI_COMMIT_TAG=v9.9.9 PATH="$PATH" SIGNING_KEY="$KEY" SIGNING_KEY_PASSPHRASE=wrong-passphrase
assert_eq "VEN-POM-8 real signer, wrong passphrase: red" 1 "$RC"
assert_has "VEN-POM-8 ... says the signature failed" "$OUT" "signature failed"
assert_eq "VEN-POM-8 ... nothing uploaded" 0 "$(count POST)"

# --- VEN-POM-11: the version gate ----------------------------------------------------------------------------------
G="$WORK/gate"
git init -q --bare "$G/origin.git"
git init -q "$G/repo"
g() { git -C "$G/repo" -c user.name=t -c user.email=t@t -c core.autocrlf=false "$@"; }
mkdir -p "$G/repo/scripts"
cp "$SCRIPT" "$G/repo/scripts/"
pom() { printf '<project>\n  <!-- <version>8.8.8</version> -->\n  <version>%s</version>\n  <name>%s</name>\n</project>\n' "$1" "${2:-a}" >"$G/repo/pom.xml"; }
release() { g add -A; g commit -qm "$1"; g tag "$1"; g push -q "$G/origin.git" HEAD:refs/heads/main "refs/tags/$1"; }
gate() {
  RC=0
  OUT="$(cd "$G/${1:-repo}" && env -u CENTRAL_PORTAL_URL bash scripts/central-publish.sh version-gate 2>&1)" || RC=$?
}
g remote add origin "$G/origin.git"
pom 1.0.0
g add -A
g commit -qm start
g push -q origin HEAD:refs/heads/main
gate
assert_eq "VEN-POM-11 no release tag: red" 1 "$RC"
assert_has "VEN-POM-11 ... says why" "$OUT" "no vX.Y.Z tag"

pom '${revision}'
release v2.9.0
pom 1.0.0
gate
assert_eq "VEN-POM-11 the change from the tag-derived version to 1.0.0: green" 0 "$RC"

pom 1.9.0
release v2.10.0
gate
assert_eq "VEN-POM-11 unchanged pom (latest tag is v2.10.0, numerically): green" 0 "$RC"
assert_has "VEN-POM-11 ... against that tag" "$OUT" "unchanged since v2.10.0"
pom 1.9.0 changed
gate
assert_eq "VEN-POM-11 changed pom, same version: red" 1 "$RC"
assert_has "VEN-POM-11 ... says what to raise" "$OUT" "raise its <version> above 1.9.0"
pom 1.8.9 changed
gate
assert_eq "VEN-POM-11 lower version: red" 1 "$RC"
pom 1.10.0 changed
gate
assert_eq "VEN-POM-11 1.10.0 is greater than 1.9.0: green" 0 "$RC"
pom '${revision}' changed
gate
assert_eq "VEN-POM-11 a version that is no literal X.Y.Z: red" 1 "$RC"

# A shallow clone without tags, as CI may give it.
g push -q origin HEAD:refs/heads/main
git clone -q --depth=1 --no-tags --branch main "file://$G/origin.git" "$G/shallow"
cp "$SCRIPT" "$G/shallow/scripts/central-publish.sh"
printf '<project>\n  <version>1.9.0</version>\n  <name>other</name>\n</project>\n' >"$G/shallow/pom.xml"
gate shallow
assert_eq "VEN-POM-11 shallow clone without tags: the tag is fetched, the gate is red" 1 "$RC"
assert_has "VEN-POM-11 ... on the version" "$OUT" "above 1.9.0"
git -C "$G/shallow" remote set-url origin "$G/nowhere.git"
gate shallow
assert_eq "VEN-POM-11 tags that cannot be read: red, never a silent pass" 1 "$RC"

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES" >&2
  echo "FAILED: $FAIL_COUNT case(s)" >&2
  exit 1
fi
echo "OK: central-publish - publish, refusals, rehearsal, cleanup, real signing and the version gate against a loopback fake"
