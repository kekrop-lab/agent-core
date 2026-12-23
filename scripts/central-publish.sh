#!/usr/bin/env bash
# central-publish.sh — publishes pom.xml (the parent POM of stack/java) to Maven Central, and guards its version.
# The facts are VEN-POM-* (docs/vendoring/parent-pom.md). This repository's own CI tier, never vendored.
#
#   publish       tag pipeline vX.Y.Z: uploads the version of pom.xml when Central answers a definite 404 for it, waits
#                 for validation, publishes. A published version can never be taken back.
#   rehearsal     release branch: the same upload under a throwaway version; it waits for validation and drops the
#                 deployment. It returns before the publish code.
#                 The job's GitLab cache carries the record of the last publish request to a retry of the job.
#   cleanup       after_script of the publishing job (it also runs after a cancel): drops the deployment still armed.
#   version-gate  merge request: a pom.xml that differs from the one of the latest vX.Y.Z tag must carry a greater version.
#
# Uploads are always user-managed, so the portal never publishes by itself. Signing is maven-gpg-plugin with the Java
# signer (no gpg binary), invoked on a copy of the pom outside the checkout, so no build of the parent or of a child
# ever signs anything.
#
# Credentials (publish, rehearsal, cleanup): CENTRAL_TOKEN_USERNAME, CENTRAL_TOKEN_PASSWORD, SIGNING_KEY (base64 of
# the armored key), SIGNING_KEY_PASSPHRASE. They travel through the environment, stdin and a mode 600 file outside the
# checkout only; none is ever printed or put on a command line. CENTRAL_PORTAL_URL / CENTRAL_REPO_URL point the script
# at a local fake; in CI any address but the production ones is refused.

# A caller's trace would print the values below: it goes off before anything reads them.
set +x
set -euo pipefail

GROUP_PATH="org/kekrop/agent-core"
NAMESPACE="org.kekrop.agent-core"
ARTIFACT="agent-core-parent"
GPG_PLUGIN="org.apache.maven.plugins:maven-gpg-plugin:3.2.8"
PRODUCTION_PORTAL="https://central.sonatype.com"
PRODUCTION_REPO="https://repo1.maven.org/maven2"
PLACEHOLDER="PLACEHOLDER-replace-before-release"

die() {
  echo "ERROR: $*" >&2
  exit 1
}

mode="${1:-}"
case "$mode" in
  publish | rehearsal | cleanup | version-gate) ;;
  *) die "usage: scripts/central-publish.sh publish|rehearsal|cleanup|version-gate" ;;
esac
cd "$(dirname "$0")/.."

# The version of the project itself: the first <version> outside comments (the parent has no <parent> of its own).
pom_version() {
  local text
  text="$(awk 'BEGIN { RS = "-->" } { sub(/<!--.*/, ""); print }' "$1")"
  case "$text" in *"<parent>"*) die "$1 declares a <parent>: the project version can no longer be read by this script" ;; esac
  printf '%s\n' "$text" | sed -n 's:.*<version>\([^<]*\)</version>.*:\1:p' | sed -n '1p'
}

is_release_version() {
  printf '%s\n' "$1" | grep -Eqx '[0-9]+\.[0-9]+\.[0-9]+'
}

# version_gt <a> <b>: a is numerically greater than b (both X.Y.Z; 1.10.0 is greater than 1.9.0).
version_gt() {
  local a b i
  IFS=. read -r -a a <<<"$1"
  IFS=. read -r -a b <<<"$2"
  for i in 0 1 2; do
    [ "$((10#${a[i]}))" -gt "$((10#${b[i]}))" ] && return 0
    [ "$((10#${a[i]}))" -lt "$((10#${b[i]}))" ] && return 1
  done
  return 1
}

version_gate() {
  local refs latest="" tag old new shallow=()
  refs="$(git ls-remote --tags --refs origin 'v*')" || die "cannot list the tags of origin, so the version of pom.xml cannot be checked"
  while read -r tag; do
    tag="${tag##*refs/tags/}"
    is_release_version "${tag#v}" || continue
    if [ -z "$latest" ] || version_gt "${tag#v}" "${latest#v}"; then latest="$tag"; fi
  done <<<"$refs"
  [ -n "$latest" ] || die "origin has no vX.Y.Z tag, so there is no released pom.xml to compare with"
  if ! git rev-parse --quiet --verify "refs/tags/$latest" >/dev/null; then
    [ "$(git rev-parse --is-shallow-repository)" != true ] || shallow=(--depth=1)
    git fetch --quiet --no-tags ${shallow[@]+"${shallow[@]}"} origin "refs/tags/$latest:refs/tags/$latest" \
      || die "cannot fetch the tag $latest, so the version of pom.xml cannot be checked"
  fi
  old="$(git rev-parse --verify "refs/tags/$latest:pom.xml")" || die "the tag $latest holds no pom.xml"
  if [ "$(git hash-object pom.xml)" = "$old" ]; then
    echo "version-gate: OK (pom.xml is unchanged since $latest)"
    return 0
  fi
  new="$(pom_version pom.xml)"
  is_release_version "$new" || die "the version of pom.xml must be a literal X.Y.Z, found '$new'"
  git cat-file blob "$old" >"$work/old-pom.xml"
  old="$(pom_version "$work/old-pom.xml")"
  # Up to the first own version the released pom took its version from the tag: any literal version replaces that.
  if [ "$old" = '${revision}' ]; then
    echo "version-gate: OK (pom.xml now has its own version $new; the one of $latest came from the tag)"
    return 0
  fi
  is_release_version "$old" || die "cannot read the version of pom.xml in $latest, found '$old'"
  version_gt "$new" "$old" || die "pom.xml differs from the one of $latest, so raise its <version> above $old (it is $new)"
  echo "version-gate: OK ($new is greater than $old of $latest)"
}

work="$(mktemp -d)"
if [ "$mode" = version-gate ]; then
  trap 'rm -rf "$work"' EXIT
  version_gate
  exit 0
fi

PORTAL_URL="${CENTRAL_PORTAL_URL:-$PRODUCTION_PORTAL}"
REPO_URL="${CENTRAL_REPO_URL:-$PRODUCTION_REPO}"
if [ -n "${GITLAB_CI:-}" ] && { [ "$PORTAL_URL" != "$PRODUCTION_PORTAL" ] || [ "$REPO_URL" != "$PRODUCTION_REPO" ]; }; then
  rm -rf "$work"
  die "in CI the portal address must be $PRODUCTION_PORTAL and the repository address $PRODUCTION_REPO"
fi
WAIT_SECONDS="${CENTRAL_WAIT_SECONDS:-1500}"
DROP_WAIT_SECONDS="${CENTRAL_DROP_WAIT_SECONDS:-600}"
POLL_SECONDS="${CENTRAL_POLL_SECONDS:-10}"

# The deployment id of an unpublished upload of THIS job: "<job id> <deployment id>". Not a secret.
ID_FILE="${CI_PROJECT_DIR:-$PWD}/.central-deployment-id"
# "<version> <deployment id>" of the last publish request, in the job's GitLab cache (.gitlab-ci.yml), so that a retry
# does not upload a second time while that deployment is still on its way. Written and read in publish mode only. A
# cleared runner cache loses it; Central's own refusal of a duplicate version is then the last guard.
RECORD_FILE="${CI_PROJECT_DIR:-$PWD}/.central-publish-record"
JOB="${CI_JOB_ID:-0}"

armed_id() {
  local job id
  [ -s "$ID_FILE" ] || return 0
  read -r job id <"$ID_FILE" || true
  [ "$job" != "$JOB" ] || printf '%s' "$id"
}

# finish: whatever ended the job, the deployment that is still armed is dropped; a failed drop makes the job red.
finish() {
  local status=$? id
  trap - EXIT TERM INT
  set +e
  id="$(armed_id)"
  if [ -n "$id" ]; then
    drop "$id" || status=1
  fi
  rm -rf "$work"
  exit "$status"
}
trap finish EXIT
trap 'exit 143' TERM INT

require_credentials() {
  local name value refused=""
  for name in "$@"; do
    value="${!name:-}"
    case "$value" in
      "") refused="$refused $name (empty or not available in this pipeline)" ;;
      *"$PLACEHOLDER"*) refused="$refused $name (still the placeholder text)" ;;
    esac
  done
  [ -z "$refused" ] || die "refused, nothing was uploaded:$refused"
}

# The portal token moves into a curl config file (printf is a builtin, so it is on no command line).
write_auth() {
  token="$(printf '%s:%s' "$CENTRAL_TOKEN_USERNAME" "$CENTRAL_TOKEN_PASSWORD" | base64 | tr -d '\n')"
  token_user="$CENTRAL_TOKEN_USERNAME"
  token_password="$CENTRAL_TOKEN_PASSWORD"
  (umask 077 && printf 'header = "Authorization: Bearer %s"\n' "$token" >"$work/auth")
  unset CENTRAL_TOKEN_USERNAME CENTRAL_TOKEN_PASSWORD
}

# show_body: the portal's last answer on one line, with the token values blanked in case it echoes them.
show_body() {
  local body
  body="$(tr '\r\n' '  ' <"$work/body" 2>/dev/null || true)"
  body="${body//"$token"/***}"
  body="${body//"$token_password"/***}"
  body="${body//"$token_user"/***}"
  printf '%s' "${body:0:2000}"
}

# portal <curl args...>: prints the HTTP status (000 when there is no answer); the answer is in $work/body.
portal() {
  : >"$work/body"
  curl -q -sS --max-time 120 -K "$work/auth" -o "$work/body" -w '%{http_code}' "$@" || true
}

# read_state <id>: sets STATE to the portal's deploymentState, empty when it cannot be read, and STATE_CODE to the status.
read_state() {
  STATE=""
  STATE_CODE="$(portal -X POST "$PORTAL_URL/api/v1/publisher/status?id=$1")"
  [ "$STATE_CODE" = 200 ] || return 0
  STATE="$(sed -n 's/.*"deploymentState"[[:space:]]*:[[:space:]]*"\([A-Z_]*\)".*/\1/p' "$work/body" | sed -n '1p')"
}

# drop <id>: the portal accepts a drop of a VALIDATED or FAILED deployment only, so the others are awaited.
drop() {
  local deadline=$((SECONDS + DROP_WAIT_SECONDS)) code
  while :; do
    read_state "$1"
    case "$STATE" in
      VALIDATED | FAILED)
        code="$(portal -X DELETE "$PORTAL_URL/api/v1/publisher/deployment/$1")"
        case "$code" in
          2??)
            rm -f "$ID_FILE"
            echo "Deployment $1 dropped."
            return 0
            ;;
        esac
        echo "DROP FAILED: the portal answered HTTP $code $(show_body)" >&2
        break
        ;;
      PUBLISHING | PUBLISHED)
        echo "Deployment $1 is being published ($STATE): do not drop it, and do not retry until the version appears on Maven Central." >&2
        return 1
        ;;
    esac
    [ "$SECONDS" -lt "$deadline" ] || break
    sleep "$POLL_SECONDS"
  done
  echo "DROP FAILED: deployment $1 (state ${STATE:-unknown}) is still in the portal; a person must drop it at $PORTAL_URL/publishing/deployments" >&2
  return 1
}

if [ "$mode" = cleanup ]; then
  if [ -z "$(armed_id)" ]; then
    echo "cleanup: no deployment of this job is armed, nothing to drop."
    exit 0
  fi
  require_credentials CENTRAL_TOKEN_USERNAME CENTRAL_TOKEN_PASSWORD
  write_auth
  exit 0 # finish drops it
fi

if [ "$mode" = publish ]; then
  tag="${CI_COMMIT_TAG:-}"
  case "$tag" in v*) ;; *) die "publish runs on a vX.Y.Z tag only, CI_COMMIT_TAG is '$tag'" ;; esac
  is_release_version "${tag#v}" || die "publish runs on a vX.Y.Z tag only, CI_COMMIT_TAG is '$tag'"
else
  [ -z "${CI_COMMIT_TAG:-}" ] || die "the rehearsal never runs on a tag pipeline"
  printf '%s\n' "${CI_PIPELINE_ID:-}" | grep -Eqx '[0-9]+' || die "CI_PIPELINE_ID is not a number"
fi

# Nothing is armed yet: a file left in the checkout by another run must not be dropped by this one.
rm -f "$ID_FILE"

version="$(pom_version pom.xml)"
is_release_version "$version" || die "the version of pom.xml must be a literal X.Y.Z, found '$version'"
coordinates="$NAMESPACE:$ARTIFACT:$version"

# Only a definite 404 for this exact version may lead to an upload; no redirect is followed.
pom_url="$REPO_URL/$GROUP_PATH/$ARTIFACT/$version/$ARTIFACT-$version.pom"
code="$(curl -q -sS --max-time 60 -o /dev/null -w '%{http_code}' "$pom_url" || true)"
case "$code" in
  200)
    echo "$coordinates is already on Maven Central: nothing to upload."
    exit 0
    ;;
  404) ;;
  *) die "cannot tell whether $coordinates is on Maven Central (GET $pom_url answered $code), nothing was uploaded" ;;
esac

require_credentials CENTRAL_TOKEN_USERNAME CENTRAL_TOKEN_PASSWORD SIGNING_KEY SIGNING_KEY_PASSPHRASE
write_auth

# The repository lags behind the portal for a while after a publish: the portal is asked too.
code="$(portal "$PORTAL_URL/api/v1/publisher/published?namespace=$NAMESPACE&name=$ARTIFACT&version=$version")"
[ "$code" = 200 ] || die "cannot tell whether $coordinates is published (the portal answered $code $(show_body)), nothing was uploaded"
if grep -Eq '"published"[[:space:]]*:[[:space:]]*true' "$work/body"; then
  echo "$coordinates is already published according to the portal: nothing to upload."
  exit 0
fi
grep -Eq '"published"[[:space:]]*:[[:space:]]*false' "$work/body" \
  || die "cannot tell whether $coordinates is published (the portal answered $(show_body)), nothing was uploaded"

# A publish request of an earlier run of this job for this version: the two checks above do not see it while it is
# still being published.
if [ "$mode" = publish ] && [ -s "$RECORD_FILE" ]; then
  read -r recorded_version recorded_id <"$RECORD_FILE" || true
  if [ "$recorded_version" = "$version" ]; then
    read_state "$recorded_id"
    case "$STATE" in
      PUBLISHED)
        echo "$coordinates is already published (deployment $recorded_id): nothing to upload."
        exit 0
        ;;
      VALIDATED) drop "$recorded_id" || die "the earlier deployment $recorded_id could not be dropped, nothing was uploaded" ;;
      FAILED) ;;
      *)
        [ "$STATE_CODE" = 404 ] || die "an earlier run asked to publish deployment $recorded_id (state ${STATE:-unreadable, HTTP $STATE_CODE}): nothing was uploaded; wait until $coordinates is on Maven Central, or check $PORTAL_URL/publishing/deployments"
        ;;
    esac
  fi
fi

upload_version="$version"
[ "$mode" = publish ] || upload_version="0.0.0-rehearsal.$CI_PIPELINE_ID"
base="$ARTIFACT-$upload_version"

# Build and sign a copy outside the checkout: a normal `verify` (the format gate runs as in any build), then the signer.
# Both are on the command line only. What is uploaded is the very file the plugin signed (target/<base>.pom).
mkdir "$work/sign"
sed "0,/<version>$version<\/version>/s//<version>$upload_version<\/version>/" pom.xml >"$work/sign/pom.xml"
[ "$(pom_version "$work/sign/pom.xml")" = "$upload_version" ] || die "could not write the version $upload_version into the copy of pom.xml"
key="$(printf '%s' "$SIGNING_KEY" | base64 -d)" || die "signature failed: SIGNING_KEY is not valid base64, nothing was uploaded"
(cd "$work/sign" && MAVEN_GPG_KEY="$key" MAVEN_GPG_PASSPHRASE="$SIGNING_KEY_PASSPHRASE" \
  mvn -B -ntp verify "$GPG_PLUGIN:sign" -Dgpg.signer=bc) \
  || die "signature failed (see the Maven output above), nothing was uploaded"
asc="$work/sign/target/$base.pom.asc"
[ -s "$asc" ] && [ -s "$work/sign/target/$base.pom" ] || die "signature failed: Maven wrote no $base.pom.asc, nothing was uploaded"

dir="$work/bundle/$GROUP_PATH/$ARTIFACT/$upload_version"
mkdir -p "$dir"
cp "$work/sign/target/$base.pom" "$dir/$base.pom"
cp "$asc" "$dir/$base.pom.asc"
md5sum <"$dir/$base.pom" | cut -d' ' -f1 >"$dir/$base.pom.md5"
sha1sum <"$dir/$base.pom" | cut -d' ' -f1 >"$dir/$base.pom.sha1"
(cd "$work/bundle" && jar --create --no-manifest --file ../bundle.zip org) || die "cannot build the bundle"

echo "Uploading $NAMESPACE:$ARTIFACT:$upload_version (user-managed)."
# The upload and the arming of its id survive a cancel, so that the deployment can still be dropped.
(
  trap '' TERM INT
  cd "$work"
  portal -F "bundle=@bundle.zip;type=application/octet-stream" \
    "$PORTAL_URL/api/v1/publisher/upload?name=$base&publishingType=USER_MANAGED" >code
  if [ "$(cat code)" = 201 ] && grep -Eqx '[A-Za-z0-9-]+' body; then
    printf '%s %s\n' "$JOB" "$(cat body)" >"$ID_FILE"
  fi
)
id="$(armed_id)"
[ -n "$id" ] || die "the upload was not accepted (HTTP $(cat "$work/code") $(show_body)); check $PORTAL_URL/publishing/deployments"
echo "Deployment $id uploaded, waiting for validation."

deadline=$((SECONDS + WAIT_SECONDS))
while :; do
  read_state "$id"
  case "$STATE" in
    VALIDATED) break ;;
    FAILED) die "the portal rejected deployment $id: $(show_body)" ;;
    "" | PENDING | VALIDATING) ;;
    *) die "deployment $id is in the unexpected state $STATE" ;;
  esac
  [ "$SECONDS" -lt "$deadline" ] || die "deployment $id was not validated within $WAIT_SECONDS s (state ${STATE:-unknown})"
  sleep "$POLL_SECONDS"
done

if [ "$mode" != publish ]; then
  echo "Rehearsal OK: the portal validated deployment $id; it is dropped now, nothing becomes public."
  exit 0 # finish drops it
fi

# ---- publish mode only; nothing below runs in a rehearsal -------------------------------------------------------------
# Disarmed BEFORE the request: from here a drop on exit or cancel could hit a deployment that is being published.
rm -f "$ID_FILE"
printf '%s %s\n' "$version" "$id" >"$RECORD_FILE"
code="$(portal -X POST "$PORTAL_URL/api/v1/publisher/deployment/$id")"
case "$code" in
  2??) ;;
  *)
    reason="$(show_body)"
    read_state "$id"
    # Still VALIDATED: the request had no effect, so the deployment is dropped and a retry starts clean.
    [ "$STATE" != VALIDATED ] || printf '%s %s\n' "$JOB" "$id" >"$ID_FILE"
    die "the portal did not accept the publish of deployment $id (HTTP $code $reason); check $PORTAL_URL/publishing/deployments"
    ;;
esac
echo "Publish of deployment $id accepted, waiting until it is published."

# The job stays until PUBLISHED, so that a retry of it does not start while the version is still on its way.
deadline=$((SECONDS + WAIT_SECONDS))
while :; do
  read_state "$id"
  case "$STATE" in
    PUBLISHED) break ;;
    FAILED) die "publishing deployment $id failed: $(show_body)" ;;
  esac
  if [ "$SECONDS" -ge "$deadline" ]; then
    [ "$STATE" = PUBLISHING ] || die "deployment $id is in state ${STATE:-unknown} after $WAIT_SECONDS s; check $PORTAL_URL/publishing/deployments"
    echo "Deployment $id is still PUBLISHING after $WAIT_SECONDS s; the portal finishes it by itself."
    exit 0
  fi
  sleep "$POLL_SECONDS"
done
echo "$coordinates is published."
