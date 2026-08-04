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
# Idempotent: if the tag already exists on the public remote, the publish step is a no-op; the
# default-branch step is safe to repeat unconditionally (setting it to its current value is a no-op
# on GitLab's side too).
#
# Required env:
#   CI_COMMIT_TAG          - the release tag being published (vX.Y.Z), set by GitLab CI
#   CI_COMMIT_SHA           - the commit the tag points to, set by GitLab CI
#   PUBLIC_PUBLISH_TOKEN    - masked+protected CI/CD variable, api + write_repository scope on the
#                             public project
#
# Never echo PUBLIC_PUBLISH_TOKEN. It is a *masked* CI/CD variable, so GitLab's own log masking
# redacts any accidental occurrence of its value in job output — but this script still avoids
# printing the credentialed URL anywhere, belt and braces.

set -euo pipefail

TAG="${CI_COMMIT_TAG:?CI_COMMIT_TAG is required — this script only runs on a tag pipeline}"
COMMIT_SHA="${CI_COMMIT_SHA:?CI_COMMIT_SHA is required}"
TOKEN="${PUBLIC_PUBLISH_TOKEN:?PUBLIC_PUBLISH_TOKEN CI/CD variable is not set}"

PUBLIC_HOST="gitlab.com"
PUBLIC_PATH="kekrop-lab/agent-core/instructions"
PUBLIC_PATH_ENC="kekrop-lab%2Fagent-core%2Finstructions"
AUTH_URL="https://publish-bot:${TOKEN}@${PUBLIC_HOST}/${PUBLIC_PATH}.git"
API_BASE="https://${PUBLIC_HOST}/api/v4/projects/${PUBLIC_PATH_ENC}"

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
        git fetch --no-tags "$AUTH_URL" master:refs/publish/public-master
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

    if [ -n "$PARENT" ]; then
      NEW_COMMIT="$(git commit-tree "$TREE" -p "$PARENT" -m "Release ${TAG}")"
    else
      NEW_COMMIT="$(git commit-tree "$TREE" -m "Release ${TAG}")"
    fi

    echo "publish-release: pushing synthetic commit as master"
    git push "$AUTH_URL" "${NEW_COMMIT}:refs/heads/master"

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

echo "publish-release: confirmed — ${TAG} published, public default branch is master."
