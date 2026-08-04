#!/usr/bin/env bash
# VENDORED from agent-core@v1.5.1 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# agent-core sync — the entry point behind a consumer's `sync-instructions`
# manual CI job (the "button"). Wired into a consumer's .gitlab-ci.yml by
# bootstrap.sh's managed block, alongside `instructions-drift`; this file
# itself is part of the vendorable `tooling` layer, so its logic cannot drift
# per consumer, exactly like instructions-drift.sh.
#
# This is the CI-side caller of the trampoline contract documented in
# tooling/apply.sh's own header — it does NOT reimplement any of the
# vendoring/copy/hash logic. What it adds on top of apply.sh (which
# deliberately does no push and opens no MR) is exactly the three things an
# entry point owns: credentials, the push, and the review flow.
#
# What it does, in order:
#   1. Resolves the agent-core tag to sync to: the `AGENT_CORE_TAG` pipeline
#      variable if set, else the latest tag of agent-core (`git ls-remote
#      --tags` + version sort).
#   2. Reads the agent-core URL from THIS consumer's own
#      .claude/instructions.yml `# source:` line — the single pin; no second
#      hardcoded URL anywhere in this script.
#   3. Clones agent-core at that tag (`git clone --depth 1 --branch <tag>`)
#      and runs THAT clone's tooling/apply.sh --target "$PWD" --tag <tag> —
#      the vendoring/copy/hash logic always comes from the tag being applied,
#      never from this script's own (possibly older) copy of apply.sh.
#   4. If apply.sh made no commit (already at that tag), exits 0 with an
#      explicit "already up to date" message — never fails on an empty diff.
#   5. Otherwise pushes the result branch (chore/agent-core-<tag>) back to
#      this consumer and opens a bump-MR via the REST API, skipping MR
#      creation gracefully if one is already open for that branch (idempotent
#      re-press — see the branch-continuation step below).
#
# Credentials: the masked, group-level CI/CD variable AGENT_CORE_SYNC_TOKEN
# (Developer, scopes `api` + `write_repository`, provisioned once on the group
# the consumer projects share) is used for all three of: cloning agent-core,
# pushing the result branch, and the MR REST call. This script fails fast
# with a clear message if it is unset — it never silently falls back to
# CI_JOB_TOKEN (which cannot push, hence the dedicated token in the first
# place).
#
# In-network URL override: AGENT_CORE_CI_SERVER_URL (optional, a bare
# scheme+host+port base, no path). It is needed only on a deployment whose
# GitLab external_url does NOT reach the coordinator from inside that
# instance's own CI job containers — whether it fails to resolve there at
# all or resolves to something else; where that URL is reachable from there,
# leave the variable unset and every endpoint below is dialed as-is.
#
# What breaks when that condition does hold: three of this script's network
# endpoints are derived from host-perspective values, and they fail together
# — the manifest's `# source:` clone/ls-remote URL, the consumer push URL
# built from CI_SERVER_URL, and the MR REST base built from CI_API_V4_URL.
# The symptom is a plain connection failure against the external_url's own
# host/port, not an auth or permission error: a hostname that denotes the
# coordinator when typed into a browser on the GitLab host can denote the
# job's own container when dialed from inside one. The cure is to name the
# address the coordinator actually answers on from within the runner's
# network — the same host the runner itself clones from. When
# AGENT_CORE_CI_SERVER_URL is set, this script rewrites the scheme+host+port
# of all three endpoints to it, keeping each URL's own path part. Not
# provisioned by this script — set it as a group-level CI/CD variable
# alongside AGENT_CORE_SYNC_TOKEN.
#
# Worked example — the authoring lab's own deployment, given as one concrete
# illustration and NOT as a description of yours: GitLab runs in docker with
# external_url http://localhost:8929, so inside a job container `localhost`
# resolves to that container rather than to the coordinator, and all three
# endpoints fail with "Failed to connect to localhost port 8929". There the
# coordinator answers on its docker-network alias, so the variable is set to
# "http://gitlab:8929".
#
# Requires (installed by the CI job before this script runs): bash, git,
# coreutils (sha256sum, sort -V, mktemp — used by apply.sh/bootstrap.sh
# further down the chain), curl, and node (apply.sh needs it whenever the
# `tooling` layer is selected, which it is here by construction — this job
# only exists in a consumer that already vendored `tooling`). A git identity
# (user.name/user.email) is NOT provided by the GitLab Runner itself — this
# script sets one locally on the target checkout before delegating to
# apply.sh (step 3 below), from the predefined GITLAB_USER_NAME /
# GITLAB_USER_EMAIL job variables, so apply.sh's commit (step 5 of its own
# contract) never fails on a bare/unidentified container. Any value this
# script passes across the curl/git argv boundary (MR title/description,
# branch names, URLs) must stay pure ASCII: on a Windows host a non-ASCII
# argv value handed to the native curl binary gets transcoded to ANSI,
# producing invalid UTF-8 in the request body that GitLab rejects outright
# (field-notes.md §2, the argv-boundary trap) — CI runs on Linux and never
# sees this, so it only surfaces when this script is run/tested locally.
#
# Self-overwrite hazard: on a consumer that vendors the `tooling` layer, THIS
# file is itself the vendored copy running under bash — and step 3 below
# (running the target tag's apply.sh) re-vendors .claude/tooling/, including
# this very script, while it is still executing. Bash reads a script file
# incrementally as it runs, so a mid-run overwrite leaves it continuing from a
# stale byte offset and dying on a syntax error. The whole body below is
# therefore wrapped in main() and invoked as the single trailing line `main
# "$@"; exit $?` — bash parses the entire function before executing any of
# it, and the `exit` in that same command list stops it from ever reading the
# file again after apply.sh has overwritten it. Keep this shape on any future
# edit: no code may live outside the main() wrapper, and the file must still
# end with exactly that one-line invocation. This script must also tolerate
# being run FROM the chore/agent-core-<tag> branch itself (a local re-press,
# left checked out by the prior run) — it must never `git fetch` into the
# currently checked-out branch of this working copy (git refuses that fetch
# outright), see the branch-continuation step below.
# ---------------------------------------------------------------------------
main() {
set -euo pipefail

[ -n "${AGENT_CORE_SYNC_TOKEN:-}" ] || {
  echo "ERROR: AGENT_CORE_SYNC_TOKEN is not set." >&2
  echo "       Provision it as a masked, protected group-level CI/CD variable on the" >&2
  echo "       group the consumer projects share (Developer role, scopes: api +" >&2
  echo "       write_repository), then re-run this job." >&2
  exit 1
}

MANIFEST=".claude/instructions.yml"
[ -f "$MANIFEST" ] || {
  echo "ERROR: $MANIFEST not found — this repository has not been bootstrapped from" >&2
  echo "       agent-core yet (no prior 'core' sync to read the source URL and layer" >&2
  echo "       set from)." >&2
  exit 1
}

SOURCE_URL="$(awk '/^#[[:space:]]*source:/ { sub(/^#[[:space:]]*source:[[:space:]]*/, ""); print; exit }' "$MANIFEST")"
[ -n "$SOURCE_URL" ] || { echo "ERROR: no '# source:' line found in $MANIFEST" >&2; exit 1; }

# Inserts oauth2:<token>@ as basic-auth userinfo right after the scheme. The
# manifest's own `# source:` line never carries credentials (bootstrap.sh
# strips userinfo before writing it — see its own header), so this is the
# only place a credential is ever added to a URL in this script. Built with
# plain parameter expansion, not sed: AGENT_CORE_SYNC_TOKEN comes from a CI
# variable this script does not control, and splicing it into a sed
# replacement (the `s#...#...#` right-hand side) would let a `#`, `&`, or `\`
# in the token either break the command or silently build the wrong URL.
auth_url() {
  case "$1" in
    http://*|https://*) printf '%s://oauth2:%s@%s' "${1%%://*}" "$AGENT_CORE_SYNC_TOKEN" "${1#*://}" ;;
    *) echo "ERROR: unsupported URL scheme in '$1' (http/https only)" >&2; exit 1 ;;
  esac
}

# Rewrites the scheme+host+port of $1 to the $2 base (a bare scheme://host[:port],
# no trailing slash, no path), keeping $1's own path part verbatim. Built with
# plain parameter expansion and a literal-glob `case`, not sed: same reasoning
# as auth_url() above — no untrusted content is ever spliced into a sed
# replacement here either. Must run BEFORE auth_url() is applied to any of
# these three endpoints, so the injected oauth2 credential always lands on the
# final (possibly rewritten) host, never on the pre-rewrite one.
rewrite_host() {
  case "$1" in
    http://*|https://*) : ;;
    *) echo "ERROR: unsupported URL scheme in '$1' (http/https only)" >&2; exit 1 ;;
  esac
  rest="${1#*://}"
  case "$rest" in
    */*) path="/${rest#*/}" ;;
    *) path="" ;;
  esac
  printf '%s%s' "$2" "$path"
}

# NETWORK_* variables are the ones actually dialed by this job (clone/ls-remote,
# push, REST API); they default to the plain values and are rewritten below
# when AGENT_CORE_CI_SERVER_URL is set. $SOURCE_URL itself is deliberately left
# untouched — it is passed through to apply.sh's --source-url (line ~204) and
# ends up recorded verbatim on the consumer's instructions.yml `# source:`
# line, which must stay the real-world clone URL, not a CI-container-only
# in-network alias unreachable from outside this job.
NETWORK_SOURCE_URL="$SOURCE_URL"
NETWORK_CI_SERVER_URL="$CI_SERVER_URL"
NETWORK_CI_API_V4_URL="$CI_API_V4_URL"
if [ -n "${AGENT_CORE_CI_SERVER_URL:-}" ]; then
  case "$AGENT_CORE_CI_SERVER_URL" in
    http://*|https://*) : ;;
    *) echo "ERROR: AGENT_CORE_CI_SERVER_URL must be a bare scheme://host[:port] base (http/https only), got '$AGENT_CORE_CI_SERVER_URL'" >&2; exit 1 ;;
  esac
  echo "AGENT_CORE_CI_SERVER_URL is set — rewriting network endpoints to $AGENT_CORE_CI_SERVER_URL"
  NETWORK_SOURCE_URL="$(rewrite_host "$SOURCE_URL" "$AGENT_CORE_CI_SERVER_URL")"
  NETWORK_CI_SERVER_URL="$(rewrite_host "$CI_SERVER_URL" "$AGENT_CORE_CI_SERVER_URL")"
  NETWORK_CI_API_V4_URL="$(rewrite_host "$CI_API_V4_URL" "$AGENT_CORE_CI_SERVER_URL")"
fi

AUTH_SOURCE_URL="$(auth_url "$NETWORK_SOURCE_URL")"

if [ -n "${AGENT_CORE_TAG:-}" ]; then
  TAG="$AGENT_CORE_TAG"
  echo "Tag: $TAG (from the AGENT_CORE_TAG pipeline variable)"
else
  # The trailing `|| true` keeps a no-matching-tags result an empty $TAG
  # (handled explicitly below) rather than tripping `set -e`/`pipefail` on
  # grep's exit 1 when no release tag exists yet.
  TAG="$( (git ls-remote --tags "$AUTH_SOURCE_URL" \
    | awk '{ print $2 }' \
    | sed -n 's#^refs/tags/##p' \
    | sed 's/\^{}$//' \
    | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' \
    | sort -u | sort -V | tail -n1) || true)"
  [ -n "$TAG" ] || { echo "ERROR: could not resolve a latest RELEASE tag (vX.Y.Z) from $SOURCE_URL (no matching tags found)" >&2; exit 1; }
  echo "Tag: $TAG (latest tag of $SOURCE_URL)"
fi

BRANCH="chore/agent-core-$TAG"
CONSUMER_PUSH_URL="$(auth_url "$NETWORK_CI_SERVER_URL")/${CI_PROJECT_PATH}.git"

# Idempotent re-press: if an earlier press already pushed this exact branch
# (same tag, MR not yet merged), fetch it here so apply.sh's own branch logic
# (see its header) finds and checks out the EXISTING local branch instead of
# branching fresh off the current HEAD. A second press for the same tag then
# finds no drift (the branch already carries the sync) and commits nothing —
# rather than creating a second, divergent commit on top of the same parent
# that a plain push to the existing remote branch would reject as
# non-fast-forward.
ls_remote_exit=0
git ls-remote --exit-code --heads "$CONSUMER_PUSH_URL" "$BRANCH" >/dev/null 2>&1 || ls_remote_exit=$?
case "$ls_remote_exit" in
  0)
    # A local re-press (the command's counterpart, run again from the working
    # copy the previous press left checked out on $BRANCH) must NOT fetch into
    # that ref: git refuses to update the ref of the currently checked-out
    # branch of a non-bare working copy ("refusing to fetch into branch ...
    # checked out"). In that state the local branch already IS the previous
    # push (nothing to refresh) — skip the fetch and let apply.sh's own branch
    # logic find and reuse the checked-out branch. CI never hits this (fresh
    # checkout / detached HEAD per job); only a local re-press does.
    CURRENT_BRANCH="$(git symbolic-ref --quiet --short HEAD || true)"
    if [ "$CURRENT_BRANCH" = "$BRANCH" ]; then
      echo "Already on $BRANCH (previous local press) — continuing from it."
    else
      git fetch "$CONSUMER_PUSH_URL" "refs/heads/$BRANCH:refs/heads/$BRANCH"
      echo "Continuing from the existing $BRANCH (previous press)."
    fi
    ;;
  2)
    echo "No existing $BRANCH yet — will branch off the current commit."
    ;;
  *)
    echo "ERROR: could not check for an existing $BRANCH on $CI_PROJECT_PATH (ls-remote exit $ls_remote_exit) —" >&2
    echo "       this is a real fetch failure (bad/expired AGENT_CORE_SYNC_TOKEN, unreachable" >&2
    echo "       CI_SERVER_URL / AGENT_CORE_CI_SERVER_URL, network error), not evidence the branch is absent." >&2
    exit 1
    ;;
esac

CLONE_DIR="$(mktemp -d)"
trap 'rm -rf "$CLONE_DIR"' EXIT

echo "== cloning agent-core@$TAG =="
git clone --depth 1 --branch "$TAG" "$AUTH_SOURCE_URL" "$CLONE_DIR"

# The GitLab Runner configures credential.helper / http.extraheader for the
# push, but never a git identity — a bare CI image (e.g. alpine:3.20) has no
# user.name/user.email and apply.sh's own commit (its step 5) fails with
# "unable to auto-detect email address". Set one locally on THIS checkout
# (no --global: the job's working copy is single-use) from the predefined
# variables of whoever triggered the job, so the commit is attributed
# meaningfully.
git config user.name  "${GITLAB_USER_NAME:-agent-core sync}"
git config user.email "${GITLAB_USER_EMAIL:-agent-core-sync@noreply.invalid}"

BEFORE_SHA="$(git rev-parse --verify --quiet "refs/heads/$BRANCH" || git rev-parse HEAD)"

echo "== running agent-core@$TAG's own tooling/apply.sh =="
bash "$CLONE_DIR/tooling/apply.sh" --target "$PWD" --tag "$TAG" --source-url "$SOURCE_URL"

AFTER_SHA="$(git rev-parse --verify "refs/heads/$BRANCH")"

if [ "$BEFORE_SHA" = "$AFTER_SHA" ]; then
  echo "Already up to date with agent-core@$TAG — nothing to push, nothing to open."
  exit 0
fi

echo "== pushing $BRANCH =="
git push "$CONSUMER_PUSH_URL" "HEAD:refs/heads/$BRANCH"

EXISTING="$(curl --fail -sS \
  --header "PRIVATE-TOKEN: $AGENT_CORE_SYNC_TOKEN" \
  --get --data-urlencode "source_branch=$BRANCH" --data-urlencode "state=opened" \
  "$NETWORK_CI_API_V4_URL/projects/$CI_PROJECT_ID/merge_requests")"

if [ "$EXISTING" != "[]" ]; then
  echo "An open MR for $BRANCH already exists — skipping MR creation (idempotent re-press)."
  exit 0
fi

MR_DESC="$(printf '%s\n' \
  "Automated sync from agent-core, opened by the sync-instructions CI job." \
  "" \
  "Pin bump to agent-core@$TAG. Review the diff under .claude/ before merging -" \
  "instructions are never hand-edited in the consumer, see .claude/instructions.yml.")"

echo "== opening bump-MR $BRANCH -> $CI_DEFAULT_BRANCH =="
curl --fail -sS -X POST \
  --header "PRIVATE-TOKEN: $AGENT_CORE_SYNC_TOKEN" \
  --data-urlencode "source_branch=$BRANCH" \
  --data-urlencode "target_branch=$CI_DEFAULT_BRANCH" \
  --data-urlencode "title=chore: sync agent-core instructions to $TAG" \
  --data-urlencode "description=$MR_DESC" \
  --data-urlencode "remove_source_branch=true" \
  "$NETWORK_CI_API_V4_URL/projects/$CI_PROJECT_ID/merge_requests" >/dev/null

echo "Opened bump-MR: $BRANCH -> $CI_DEFAULT_BRANCH"
}

main "$@"; exit $?
