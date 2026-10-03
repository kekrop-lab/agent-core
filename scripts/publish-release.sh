#!/usr/bin/env bash
# publish-release.sh — snapshot-publish a release tag to the public agent-core mirror.
#
# Project-specific to THIS repository's own CI (agent-core publishing itself) — it is deliberately
# NOT under tooling/ (the layer vendored to consumers) or .claude/tooling/ (its synced copy);
# consumers never need this script.
#
# Runs only in the `publish-release` CI job of `.gitlab-ci.yml`, on a vX.Y.Z tag pipeline in this
# (private/local) project. Builds ONE synthetic commit carrying the FULL TREE of the tag — no
# task/branch history, no intermediate commits — tags it with the same vX.Y.Z, and pushes commit +
# tag to the public remote's `master` branch. A plain `git push <tag>` is deliberately never used:
# it would drag every ancestor commit of this private repository along with it.
#
# It then renders `scripts/install.sh.in` into a per-release `install.sh` — this tag and this
# mirror's URLs baked in — and attaches it to the public GitLab Release as a permanent-link asset,
# so installing a pinned tag is one downloaded file rather than a hand-managed temp clone.
#
# Idempotent: if the tag already exists on the public remote, the publish step is a no-op; the
# default-branch step is safe to repeat unconditionally (setting it to its current value is a no-op
# on GitLab's side too); the release step re-uses an existing Release and skips the upload entirely
# once the asset is already attached, so a re-run neither duplicates the link nor leaves an orphan
# upload behind. The private-Release read that seeds a new Release's description (see the
# release-notes step below) runs BEFORE the install.sh upload, precisely so a failure there aborts
# the script before anything new lands in the public project — never after an upload has already
# succeeded, which would otherwise be the one path left able to orphan an upload on a failed re-run.
#
# Required env, CI invocation (`bash scripts/publish-release.sh`, no args — this is byte-identical
# to before this script was made runnable outside CI; nothing below changes what the CI job sets):
#   CI_COMMIT_TAG              - the release tag being published (vX.Y.Z), set by GitLab CI
#   CI_COMMIT_SHA              - the commit the tag points to, set by GitLab CI
#   PUBLIC_PUBLISH_TOKEN       - masked+protected CI/CD variable, api + write_repository scope on
#                                the public project
#   CI_API_V4_URL              - this (private) project's own API base, set by GitLab CI
#   CI_PROJECT_ID              - this (private) project's own numeric id ("3"), set by GitLab CI
#   CI_JOB_TOKEN               - set by GitLab CI, scoped to this job's own project
#   PRIVATE_API_V4_URL_OVERRIDE - OPTIONAL project CI/CD variable. Preferred over CI_API_V4_URL for
#                                the private-project read below when set (see the connectivity note
#                                further down); the portable default (CI_API_V4_URL) keeps working
#                                on an instance whose external URL is itself runner-reachable.
#
# Explicit inputs for a manual run (outside CI, e.g. a rehearsal against an already-published tag —
# see the module-level idempotency note above). Each one is used only when its CI_* counterpart is
# unset, so the CI invocation above is unaffected either way:
#   TAG                        - falls back for CI_COMMIT_TAG
#   COMMIT_SHA                 - falls back for CI_COMMIT_SHA
#   PRIVATE_PROJECT_ID         - falls back for CI_PROJECT_ID
#   PRIVATE_API_TOKEN          - a personal/project access token (api scope) on project "3", used
#                                as the private-project-read credential when CI_JOB_TOKEN is not
#                                present (it never is outside a running job — CI_JOB_TOKEN exists
#                                only for the lifetime of a CI job, so an out-of-CI run always
#                                exercises this fallback, never the job-token path). PUBLIC_PUBLISH_TOKEN
#                                above is still required exactly as in CI — it is not a CI-only value.
#   PRIVATE_API_V4_URL_OVERRIDE - the same key as above; for a manual run it is how the private API
#                                base is supplied at all, since CI_API_V4_URL is never set outside CI —
#                                exporting it as a plain env var is enough, no project CI/CD variable
#                                required (this is exactly how this task's own rehearsal supplied it).
#
# The public Release description is sourced from THIS (private) project's own Release object for
# the same tag, falling back to the annotated tag message when no such Release object exists (see
# the release-notes step below). Reading that private Release needs an authenticated call back
# into project "3" itself. In CI, CI_API_V4_URL/CI_PROJECT_ID/CI_JOB_TOKEN are exactly the trio
# GitLab CI already sets on every job of that project, reachable with no extra configuration —
# except that CI_API_V4_URL is derived from the instance's external URL, which is not guaranteed to
# be reachable from inside the runner's own job container (it wasn't, on this instance — see the
# PRIVATE_API_V4_URL_OVERRIDE note above and the connectivity check ahead of the call itself).
# PUBLIC_PUBLISH_TOKEN is scoped to the public mirror project instead and cannot read here; a
# second masked CI/CD variable pointed back at project "3" would just duplicate what CI_JOB_TOKEN
# already grants for a same-project read. CI_JOB_TOKEN is therefore the token actually reachable
# for this call in CI, not a choice among several equally-good options; PRIVATE_API_TOKEN exists
# solely because CI_JOB_TOKEN cannot exist outside a job.
#
# NOTE ON CI_JOB_TOKEN ACCEPTANCE: whether GET /projects/:id/releases/:tag actually accepts a
# JOB-TOKEN header at all (the job-token endpoint allowlist) is a question this script cannot
# settle by being run manually — a manual run has no CI_JOB_TOKEN to try and always exercises the
# PRIVATE_API_TOKEN branch instead. It is settled only by the next real tag pipeline actually
# reaching this call successfully.
#
# Never echo PUBLIC_PUBLISH_TOKEN, CI_JOB_TOKEN or PRIVATE_API_TOKEN. PUBLIC_PUBLISH_TOKEN is a
# *masked* CI/CD variable, so GitLab's own log masking redacts any accidental occurrence of its
# value in job output — but this script still avoids printing either credentialed URL/header
# anywhere, belt and braces.

set -euo pipefail

# CI_COMMIT_TAG/CI_COMMIT_SHA/CI_PROJECT_ID take priority when set (the CI invocation is always
# this shape); TAG/COMMIT_SHA/PRIVATE_PROJECT_ID are the explicit inputs a manual run supplies
# instead — see the header comment.
TAG="${CI_COMMIT_TAG:-${TAG:?TAG or CI_COMMIT_TAG is required — this script only runs on a tag pipeline, or against an explicit TAG outside CI}}"
COMMIT_SHA="${CI_COMMIT_SHA:-${COMMIT_SHA:?COMMIT_SHA or CI_COMMIT_SHA is required}}"
TOKEN="${PUBLIC_PUBLISH_TOKEN:?PUBLIC_PUBLISH_TOKEN is not set (CI/CD variable in CI; export it yourself for a manual run)}"
# This (private) project's own API, for reading back its own Release object below.
# PRIVATE_API_V4_URL_OVERRIDE — a project CI/CD variable — takes priority over CI_API_V4_URL
# precisely because CI_API_V4_URL is not guaranteed to be reachable from inside the runner's job
# container (see the header comment); the fallback to CI_API_V4_URL keeps the portable default
# working on any instance whose external URL the runner CAN reach.
PRIVATE_API_V4_URL="${PRIVATE_API_V4_URL_OVERRIDE:-${CI_API_V4_URL:?PRIVATE_API_V4_URL_OVERRIDE or CI_API_V4_URL is required}}"
PRIVATE_PROJECT_ID="${CI_PROJECT_ID:-${PRIVATE_PROJECT_ID:?PRIVATE_PROJECT_ID or CI_PROJECT_ID is required}}"
# Private-project-read credential: CI_JOB_TOKEN when running as the actual CI job, else the
# explicit PRIVATE_API_TOKEN a manual run supplies — CI_JOB_TOKEN cannot exist outside a running
# job, so an out-of-CI invocation always takes the PRIVATE_API_TOKEN branch (see the header
# comment's note on what this can and cannot settle about CI_JOB_TOKEN acceptance).
PRIVATE_JOB_TOKEN="${CI_JOB_TOKEN:-}"
PRIVATE_API_TOKEN="${PRIVATE_API_TOKEN:-}"
if [ -n "$PRIVATE_JOB_TOKEN" ]; then
  PRIVATE_AUTH_HEADER="JOB-TOKEN: ${PRIVATE_JOB_TOKEN}"
elif [ -n "$PRIVATE_API_TOKEN" ]; then
  PRIVATE_AUTH_HEADER="PRIVATE-TOKEN: ${PRIVATE_API_TOKEN}"
else
  echo "publish-release: FAILED — no credential to read this project's own Release object: set CI_JOB_TOKEN (set automatically in CI) or PRIVATE_API_TOKEN (manual run)." >&2
  exit 1
fi
PRIVATE_API_BASE="${PRIVATE_API_V4_URL}/projects/${PRIVATE_PROJECT_ID}"

PUBLIC_HOST="gitlab.com"
PUBLIC_PATH="kekrop-lab/agent-core/instructions"
PUBLIC_PATH_ENC="kekrop-lab%2Fagent-core%2Finstructions"
AUTH_URL="https://publish-bot:${TOKEN}@${PUBLIC_HOST}/${PUBLIC_PATH}.git"
API_BASE="https://${PUBLIC_HOST}/api/v4/projects/${PUBLIC_PATH_ENC}"
# Credential-free URLs — these are baked into the generated install.sh and printed in job output.
PUBLIC_WEB_URL="https://${PUBLIC_HOST}/${PUBLIC_PATH}"
PUBLIC_CLONE_URL="${PUBLIC_WEB_URL}.git"
# The `direct_asset_path` below is what makes this a *permanent* link: GitLab then serves the asset
# at <web-url>/-/releases/<tag>/downloads/install.sh (and at .../releases/permalink/latest/... for
# whichever release is newest), so the README can quote a URL that never has to be regenerated.
INSTALL_ASSET_NAME="install.sh"
INSTALL_ASSET_PATH="/install.sh"

# Only ever asked to run for a real release tag; guard again here so a stray invocation is a clean
# no-op rather than a confusing failure.
case "$TAG" in
  v[0-9]*.[0-9]*.[0-9]*) ;;
  *)
    echo "publish-release: '${TAG}' is not a vX.Y.Z release tag — nothing to publish."
    exit 0
    ;;
esac

echo "publish-release: publishing ${TAG} to ${PUBLIC_PATH} (branch master)"

# `git ls-remote --exit-code` returns 2 for "no matching ref" but 128 for a genuine request
# failure (bad/expired token, DNS, network) — the two must not be conflated, or a real failure
# reads as "not published yet" and this (non-idempotent, can't-be-undone-after-the-fact) job
# proceeds to publish on a false premise. Capture the exit code and branch on it explicitly,
# following the same idiom already used for this exact trap in
# tooling/sync-instructions.sh (the ls-remote check before its own idempotent re-push).
TAG_LS_EXIT=0
git ls-remote --exit-code --tags "$AUTH_URL" "refs/tags/${TAG}" >/dev/null 2>&1 || TAG_LS_EXIT=$?
case "$TAG_LS_EXIT" in
  0)
    echo "publish-release: refs/tags/${TAG} already exists on the public remote — publish step is a no-op."
    ;;
  2)
    # The tree of the tagged commit, exactly as it lies in this checkout — no stripping, no blanking.
    TREE="$(git rev-parse "${COMMIT_SHA}^{tree}")"

    # If the public master already has a tip, pull it in so the new synthetic commit can chain onto
    # it as its parent — that gives the public repo a continuous, one-commit-per-release history
    # without ever transferring this project's own task/branch commits.
    PARENT=""
    MASTER_LS_EXIT=0
    git ls-remote --exit-code --heads "$AUTH_URL" master >/dev/null 2>&1 || MASTER_LS_EXIT=$?
    case "$MASTER_LS_EXIT" in
      0)
        # Leading "+": force-update the scratch ref, so a reused checkout holding a stale
        # (non-fast-forward) refs/publish/public-master cannot reject the fetch.
        git fetch --no-tags "$AUTH_URL" +master:refs/publish/public-master
        PARENT="$(git rev-parse refs/publish/public-master)"
        ;;
      2)
        : # no public master yet — PARENT stays empty, the synthetic commit becomes the root.
        ;;
      *)
        echo "publish-release: FAILED — could not check for an existing master on ${PUBLIC_PATH} (ls-remote exit ${MASTER_LS_EXIT})." >&2
        echo "                 this is a real fetch failure (bad/expired PUBLIC_PUBLISH_TOKEN, unreachable" >&2
        echo "                 ${PUBLIC_HOST}, network error), not evidence that master is absent." >&2
        exit 1
        ;;
    esac

    export GIT_AUTHOR_NAME="agent-core publish bot"
    export GIT_AUTHOR_EMAIL="publish-bot@agent-core.local"
    export GIT_COMMITTER_NAME="$GIT_AUTHOR_NAME"
    export GIT_COMMITTER_EMAIL="$GIT_AUTHOR_EMAIL"

    # Partial-publish retry (#757): a previous run may have pushed the synthetic commit to master and
    # then failed on the tag push (e.g. a gitlab.com-side hook error). The tag is then absent but the
    # public master tip already IS this release's commit. Chaining another commit on top would leave
    # two "Release <tag>" commits with the same tree in the public history, so reuse the tip instead
    # when it carries exactly this tag's tree and this release's message.
    REUSE_TIP=""
    if [ -n "$PARENT" ] \
       && [ "$(git rev-parse "${PARENT}^{tree}")" = "$TREE" ] \
       && [ "$(git log -1 --format=%s "$PARENT")" = "Release ${TAG}" ]; then
      REUSE_TIP=1
    fi

    if [ -n "$REUSE_TIP" ]; then
      NEW_COMMIT="$PARENT"
      echo "publish-release: public master tip ${PARENT} already is 'Release ${TAG}' with this tree — reusing it, no new commit."
    else
      if [ -n "$PARENT" ]; then
        NEW_COMMIT="$(git commit-tree "$TREE" -p "$PARENT" -m "Release ${TAG}")"
      else
        NEW_COMMIT="$(git commit-tree "$TREE" -m "Release ${TAG}")"
      fi

      echo "publish-release: pushing synthetic commit as master"
      git push "$AUTH_URL" "${NEW_COMMIT}:refs/heads/master"
    fi

    echo "publish-release: pushing tag ${TAG}"
    git push "$AUTH_URL" "${NEW_COMMIT}:refs/tags/${TAG}"
    ;;
  *)
    echo "publish-release: FAILED — could not check for an existing refs/tags/${TAG} on ${PUBLIC_PATH} (ls-remote exit ${TAG_LS_EXIT})." >&2
    echo "                 this is a real fetch failure (bad/expired PUBLIC_PUBLISH_TOKEN, unreachable" >&2
    echo "                 ${PUBLIC_HOST}, network error), not evidence that the tag is unpublished." >&2
    exit 1
    ;;
esac

# --- default branch: set (idempotent) + confirm ------------------------------------------------
# The public project was created with default branch `main` and cannot be repointed while its
# repository is empty (PUT default_branch=master -> 400 before any branch exists). Now that
# `master` exists (pushed above, or on an earlier run), point HEAD at it.
CURRENT_DEFAULT="$(curl -sf --header "PRIVATE-TOKEN: ${TOKEN}" "${API_BASE}" | jq -r '.default_branch')"

if [ "$CURRENT_DEFAULT" != "master" ]; then
  echo "publish-release: setting default branch to master (was: ${CURRENT_DEFAULT})"
  curl -sf --request PUT --header "PRIVATE-TOKEN: ${TOKEN}" \
    --data "default_branch=master" "${API_BASE}" >/dev/null
else
  echo "publish-release: default branch already master — no-op."
fi

CONFIRMED_DEFAULT="$(curl -sf --header "PRIVATE-TOKEN: ${TOKEN}" "${API_BASE}" | jq -r '.default_branch')"
if [ "$CONFIRMED_DEFAULT" != "master" ]; then
  echo "publish-release: FAILED — public project default branch is '${CONFIRMED_DEFAULT}', expected 'master'." >&2
  exit 1
fi

# --- install.sh: generate, upload, attach to the Release ----------------------------------------
# The consumer-facing install story is "download one file from the release page and run it". That
# file is generated HERE, per release, so the tag it vendors and the URL it clones from are facts of
# the release it hangs off rather than something the reader has to look up and type correctly.
INSTALL_TEMPLATE="$(dirname "$0")/install.sh.in"
[ -f "$INSTALL_TEMPLATE" ] || {
  echo "publish-release: FAILED — install.sh template not found at ${INSTALL_TEMPLATE}." >&2
  exit 1
}

WORK_DIR="$(mktemp -d)"
trap 'rm -rf "$WORK_DIR"' EXIT

INSTALL_SH="${WORK_DIR}/install.sh"
INSTALL_DOWNLOAD_URL="${PUBLIC_WEB_URL}/-/releases/${TAG}/downloads${INSTALL_ASSET_PATH}"

# `|` as the sed delimiter because every substituted value is a URL full of `/`. None of the three
# values can contain `|` — they are this script's own constants plus the tag, already validated
# against the vX.Y.Z pattern above.
sed -e "s|@AGENT_CORE_TAG@|${TAG}|g" \
    -e "s|@AGENT_CORE_CLONE_URL@|${PUBLIC_CLONE_URL}|g" \
    -e "s|@AGENT_CORE_WEB_URL@|${PUBLIC_WEB_URL}|g" \
    "$INSTALL_TEMPLATE" > "$INSTALL_SH"

# Two cheap self-checks on the generated artifact, because a broken installer is only discovered by
# the next person who tries to install — long after this job has gone green.
if grep -q '@AGENT_CORE_[A-Z_]*@' "$INSTALL_SH"; then
  echo "publish-release: FAILED — generated install.sh still carries an unsubstituted placeholder:" >&2
  grep -n '@AGENT_CORE_[A-Z_]*@' "$INSTALL_SH" >&2
  exit 1
fi
bash -n "$INSTALL_SH" || {
  echo "publish-release: FAILED — generated install.sh is not valid bash." >&2
  exit 1
}

# Does the Release already exist, and does it already carry the asset? Asked before anything is
# uploaded: an upload on a re-run would create a second, orphaned copy of the file for nothing.
RELEASE_JSON="${WORK_DIR}/release.json"
RELEASE_CODE="$(curl -s -o "$RELEASE_JSON" -w '%{http_code}' \
  --header "PRIVATE-TOKEN: ${TOKEN}" "${API_BASE}/releases/${TAG}")"

case "$RELEASE_CODE" in
  200)
    ASSET_COUNT="$(jq -r --arg n "$INSTALL_ASSET_NAME" \
      '[.assets.links[]? | select(.name == $n)] | length' "$RELEASE_JSON")"
    ;;
  404)
    ASSET_COUNT=0
    ;;
  *)
    echo "publish-release: FAILED — unexpected HTTP ${RELEASE_CODE} reading release ${TAG} on ${PUBLIC_PATH}." >&2
    echo "                 this is a real API failure (bad/expired PUBLIC_PUBLISH_TOKEN, unreachable" >&2
    echo "                 ${PUBLIC_HOST}, network error), not evidence that the release is absent." >&2
    exit 1
    ;;
esac

if [ "$ASSET_COUNT" != "0" ]; then
  echo "publish-release: release ${TAG} already carries '${INSTALL_ASSET_NAME}' — asset step is a no-op."
else
  # Release notes: source from THIS (private) project's own Release object for the same tag — since
  # #80 the annotated tag message is deliberately concise while the full milestone-sourced notes
  # live in the private Release description (the release plan's milestone-reconciled step). A private Release for this tag
  # may legitimately not exist (e.g. a tag pushed without one); that is a 404, not a failure, and
  # falls back to the tag-message path that was this script's only path before #81.
  #
  # Read BEFORE the install.sh upload below, deliberately: this is a fallible network call (an
  # unexpected HTTP code below exits 1), and until #81 there was no failure point at all between a
  # successful upload and creating the Release it attaches to. Reading it here, ahead of the upload,
  # keeps that invariant — a failure aborts the script before anything new lands in the public
  # project, so a re-run never finds an orphaned upload to pile another one onto. It runs even when
  # the public Release already exists and only the asset link is attached below (RELEASE_NOTES then
  # goes unused) — a harmless extra read, not a second fallible call gated behind the upload.
  # `|| PRIVATE_RELEASE_CURL_EXIT=$?` on this one call, deliberately unlike the other curl-into-a-
  # variable calls in this script: this is the exact call that failed with a bare, unexplained
  # curl exit 7 in the v1.11.0 run (see the header comment) — under `set -e` a plain
  # `X="$(curl ...)"` with no exit-code capture aborts the script the instant curl cannot connect,
  # before the http_code `case` below ever runs, so there is nowhere left to name the URL or say
  # "could not connect" rather than "connected and got a bad status". Capturing the exit code here
  # is what makes that distinction possible.
  PRIVATE_RELEASE_JSON="${WORK_DIR}/private-release.json"
  PRIVATE_RELEASE_CURL_EXIT=0
  PRIVATE_RELEASE_CODE="$(curl -s -o "$PRIVATE_RELEASE_JSON" -w '%{http_code}' \
    --header "$PRIVATE_AUTH_HEADER" "${PRIVATE_API_BASE}/releases/${TAG}")" || PRIVATE_RELEASE_CURL_EXIT=$?

  if [ "$PRIVATE_RELEASE_CURL_EXIT" -ne 0 ]; then
    echo "publish-release: FAILED — could not connect to ${PRIVATE_API_V4_URL} to read this project's own release ${TAG} (project ${PRIVATE_PROJECT_ID}; curl exit ${PRIVATE_RELEASE_CURL_EXIT})." >&2
    echo "                 this is a connectivity failure (DNS/refused/timeout) reaching the private API base," >&2
    echo "                 not evidence that the release is absent. If running in CI, check whether the" >&2
    echo "                 PRIVATE_API_V4_URL_OVERRIDE CI/CD variable is set and actually reachable from the" >&2
    echo "                 runner's job container — CI_API_V4_URL alone is not guaranteed to be (this is" >&2
    echo "                 exactly the v1.11.0 failure this check exists to diagnose)." >&2
    exit 1
  fi

  RELEASE_NOTES=""
  case "$PRIVATE_RELEASE_CODE" in
    200)
      RELEASE_NOTES="$(jq -r '.description // empty' "$PRIVATE_RELEASE_JSON")"
      ;;
    404)
      : # no private Release object for this tag — fall through to the tag-message path below.
      ;;
    *)
      echo "publish-release: FAILED — unexpected HTTP ${PRIVATE_RELEASE_CODE} reading this project's own release ${TAG} (project ${PRIVATE_PROJECT_ID})." >&2
      echo "                 this is a real API failure (expired/insufficient credential — CI_JOB_TOKEN or" >&2
      echo "                 PRIVATE_API_TOKEN — reachable ${PRIVATE_API_V4_URL} but an unexpected response)," >&2
      echo "                 not evidence that the release is absent." >&2
      exit 1
      ;;
  esac

  UPLOAD_JSON="${WORK_DIR}/upload.json"
  curl -sf --request POST --header "PRIVATE-TOKEN: ${TOKEN}" \
    --form "file=@${INSTALL_SH}" "${API_BASE}/uploads" -o "$UPLOAD_JSON" || {
    echo "publish-release: FAILED — could not upload install.sh to ${PUBLIC_PATH}." >&2
    exit 1
  }

  # The upload response carries the same file under two DIFFERENT roots, and mixing them up yields a
  # link that 404s: `full_path` is host-relative (/-/project/<id>/uploads/<secret>/install.sh) while
  # the older `url` is project-relative (/uploads/<secret>/install.sh). Prefer `full_path`; fall back
  # to `url` prefixed with the project path for a GitLab that does not return it.
  UPLOAD_FULL_PATH="$(jq -r '.full_path // empty' "$UPLOAD_JSON")"
  UPLOAD_URL_PATH="$(jq -r '.url // empty' "$UPLOAD_JSON")"
  if [ -n "$UPLOAD_FULL_PATH" ]; then
    ASSET_URL="https://${PUBLIC_HOST}${UPLOAD_FULL_PATH}"
  elif [ -n "$UPLOAD_URL_PATH" ]; then
    ASSET_URL="${PUBLIC_WEB_URL}${UPLOAD_URL_PATH}"
  else
    echo "publish-release: FAILED — upload response carried neither 'full_path' nor 'url'." >&2
    exit 1
  fi

  if [ "$RELEASE_CODE" = "404" ]; then
    if [ -z "$(printf '%s' "$RELEASE_NOTES" | tr -d '[:space:]')" ]; then
      # No private Release object (or one with an empty description) for this tag — fall back to
      # the annotated tag message (there is no version file — the tag is the release). The tag
      # pushed to the public mirror is a lightweight one (a commit sha pushed to refs/tags/), so
      # those notes have to be carried across explicitly; `%(contents)` on a lightweight tag would
      # return the COMMIT message instead, which is why the object type is checked rather than
      # assumed.
      TAG_OBJECT_TYPE="$(git for-each-ref --format='%(objecttype)' "refs/tags/${TAG}")"
      if [ "$TAG_OBJECT_TYPE" = "tag" ]; then
        RELEASE_NOTES="$(git for-each-ref --format='%(contents)' "refs/tags/${TAG}")"
      fi
    fi
    if [ -z "$(printf '%s' "$RELEASE_NOTES" | tr -d '[:space:]')" ]; then
      RELEASE_NOTES="Release ${TAG}."
    fi

    RELEASE_DESCRIPTION="${RELEASE_NOTES}

---

**Install this release into a repository** — one file, the tag baked in:

\`\`\`sh
curl -fLO ${INSTALL_DOWNLOAD_URL}
bash install.sh --target .
\`\`\`

Then follow README chapter 2, Steps 3-8: ${PUBLIC_WEB_URL}/-/blob/${TAG}/README.md#2-getting-to-a-working-setup"

    # jq builds the body: a release description is multi-line free text, and hand-assembling JSON
    # around it with printf would break on the first quote or newline in someone's release notes.
    jq -n \
      --arg tag "$TAG" \
      --arg description "$RELEASE_DESCRIPTION" \
      --arg name "$INSTALL_ASSET_NAME" \
      --arg url "$ASSET_URL" \
      --arg path "$INSTALL_ASSET_PATH" \
      '{tag_name: $tag, name: $tag, description: $description,
        assets: {links: [{name: $name, url: $url, direct_asset_path: $path, link_type: "other"}]}}' \
      > "${WORK_DIR}/release-body.json"

    echo "publish-release: creating release ${TAG} with ${INSTALL_ASSET_NAME} attached"
    curl -sf --request POST --header "PRIVATE-TOKEN: ${TOKEN}" \
      --header "Content-Type: application/json" \
      --data "@${WORK_DIR}/release-body.json" "${API_BASE}/releases" -o /dev/null || {
      echo "publish-release: FAILED — could not create release ${TAG} on ${PUBLIC_PATH}." >&2
      exit 1
    }
  else
    # The release exists but predates this artifact (or lost it): add the link and touch nothing
    # else — its description may be release notes someone wrote by hand.
    jq -n \
      --arg name "$INSTALL_ASSET_NAME" \
      --arg url "$ASSET_URL" \
      --arg path "$INSTALL_ASSET_PATH" \
      '{name: $name, url: $url, direct_asset_path: $path, link_type: "other"}' \
      > "${WORK_DIR}/asset-body.json"

    echo "publish-release: attaching ${INSTALL_ASSET_NAME} to the existing release ${TAG}"
    curl -sf --request POST --header "PRIVATE-TOKEN: ${TOKEN}" \
      --header "Content-Type: application/json" \
      --data "@${WORK_DIR}/asset-body.json" "${API_BASE}/releases/${TAG}/assets/links" -o /dev/null || {
      echo "publish-release: FAILED — could not attach ${INSTALL_ASSET_NAME} to release ${TAG}." >&2
      exit 1
    }
  fi
fi

echo "publish-release: confirmed — ${TAG} published, public default branch is master,"
echo "                 installer at ${INSTALL_DOWNLOAD_URL}"
