#!/usr/bin/env bash
# VENDORED from agent-core@v1.12.0 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# agent-core apply/sync — the single entry point every consumer-side trampoline
# calls to (re-)vendor its instructions from a pinned tag of agent-core.
#
# THE TRAMPOLINE CONTRACT — the deliberate design decision this layer rests
# on. A consumer never carries sync logic of its own. Its entry points (a CI
# "sync button" job, a slash command) are 3-5 line trampolines that:
#     git clone --depth 1 --branch <tag> <agent-core-url> <tmp>
#     "<tmp>/tooling/apply.sh" --target "$PWD" --tag <tag>
# i.e. they run THIS script *from the tag being applied*. The logic for tag X
# always ships with tag X, so there is no self-update / format-migration
# problem and no logic fork between the two entry points.
#
# What this script does, in order:
#   1. Resolves the layer set: --layers if given, otherwise the `# layers:`
#      line of the target's existing .claude/instructions.yml (so a re-sync
#      needs only --target and --tag; the first run must state --layers once).
#   2. Switches the TARGET repo to branch `chore/agent-core-<tag>` (created off
#      the current HEAD if absent).
#   3. Delegates the actual vendoring to agent-core's own bootstrap.sh — this
#      script never re-implements the copy/hash/manifest logic, and never
#      duplicates the CI/settings.json wiring bootstrap.sh performs for the
#      `tooling` layer.
#   4. Verifies the result with the vendored drift guard (when the `tooling`
#      layer is part of the sync), so a broken sync is caught here rather than
#      in the consumer's pipeline.
#   5. Commits the result on that branch, with an English commit message.
#
# What it deliberately does NOT do: no `git push`, no merge-request creation,
# no tracker mutation. Those stay in the entry points (the CI sync-button job
# and the slash command), which own the credentials and the review flow. This
# script is safe to run locally: its only side effects are inside the target
# working copy.
#
# Usage:
#   apply.sh --target <consumer-repo-path> --tag <tag> \
#            [--layers <layer1,layer2,...>] [--source <agent-core-repo-path>] \
#            [--source-url <url>]
#
#   --target   Path to the consumer repository's working copy. Must be a git
#              repo with a CLEAN working tree (the commit this script makes has
#              to contain the sync and nothing else).
#   --tag      The agent-core tag to vendor from, e.g. v1.3.0. Also names the
#              branch: chore/agent-core-<tag>.
#   --layers   Comma-separated layer list, e.g. "core,tooling,stack/java".
#              REQUIRED on a first run (no manifest yet); on a re-sync it is
#              read from the target's .claude/instructions.yml `# layers:` line
#              and may be omitted. Passing it explicitly on a re-sync is how a
#              consumer adds or drops a layer.
#   --source   Path to the agent-core repository working copy to read the tag
#              from. Defaults to the repository containing THIS script — i.e.
#              the clone the trampoline just made at the target tag.
#   --source-url  Passed straight through to bootstrap.sh (the URL recorded on
#              the manifest's `source:` line). Optional.
#
# Requires: bash, git, sha256sum, awk, sort, mktemp (same as bootstrap.sh),
# plus node when the `tooling` layer is selected (settings.json merge).
# ---------------------------------------------------------------------------
set -euo pipefail

usage() {
  sed -n '/^# Usage:/,/^# Requires:/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# tooling/apply.sh -> the agent-core repo root is one level up.
SOURCE_REPO="$(cd "$SCRIPT_DIR/.." && pwd)"

TARGET=""
TAG=""
LAYERS=""
SOURCE_URL_ARG=""

while [ $# -gt 0 ]; do
  case "$1" in
    --target) TARGET="$2"; shift 2 ;;
    --tag) TAG="$2"; shift 2 ;;
    --layers) LAYERS="$2"; shift 2 ;;
    --source) SOURCE_REPO="$2"; shift 2 ;;
    --source-url) SOURCE_URL_ARG="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown argument: $1" >&2; usage >&2; exit 1 ;;
  esac
done

[ -n "$TARGET" ] || { echo "ERROR: --target is required" >&2; exit 1; }
[ -n "$TAG" ]    || { echo "ERROR: --tag is required" >&2; exit 1; }
[ -d "$TARGET" ] || { echo "ERROR: target repo not found: $TARGET" >&2; exit 1; }

TARGET="$(cd "$TARGET" && pwd)"
SOURCE_REPO="$(cd "$SOURCE_REPO" && pwd)"

BOOTSTRAP="$SOURCE_REPO/bootstrap.sh"
[ -f "$BOOTSTRAP" ] || { echo "ERROR: bootstrap.sh not found in --source: $SOURCE_REPO" >&2; exit 1; }

git -C "$TARGET" rev-parse --is-inside-work-tree >/dev/null 2>&1 \
  || { echo "ERROR: --target is not a git repository: $TARGET" >&2; exit 1; }

# A dirty tree would make the sync commit ambiguous (it stages everything that
# changed, precisely because the tree started clean). Refuse rather than guess
# which hunks belong to the sync.
if [ -n "$(git -C "$TARGET" status --porcelain)" ]; then
  echo "ERROR: target working tree is not clean: $TARGET" >&2
  echo "       commit or stash the pending changes first, then re-run." >&2
  exit 1
fi

MANIFEST="$TARGET/.claude/instructions.yml"

# --- 1. Resolve the layer set --------------------------------------------
if [ -z "$LAYERS" ]; then
  if [ -f "$MANIFEST" ]; then
    LAYERS="$(awk '/^#[[:space:]]*layers:/ { sub(/^#[[:space:]]*layers:[[:space:]]*/, ""); print; exit }' "$MANIFEST")"
  fi
  if [ -z "$LAYERS" ]; then
    echo "ERROR: --layers is required on a first run (no layer set recorded in $MANIFEST)" >&2
    exit 1
  fi
  echo "Layer set read from the existing manifest: $LAYERS"
fi

PREVIOUS_TAG=""
if [ -f "$MANIFEST" ]; then
  PREVIOUS_TAG="$(awk '/^#[[:space:]]*tag:/ { sub(/^#[[:space:]]*tag:[[:space:]]*/, ""); print; exit }' "$MANIFEST")"
fi

# --- 2. Branch ------------------------------------------------------------
BRANCH="chore/agent-core-$TAG"
CURRENT_BRANCH="$(git -C "$TARGET" rev-parse --abbrev-ref HEAD)"
if [ "$CURRENT_BRANCH" = "$BRANCH" ]; then
  echo "Already on branch $BRANCH"
elif git -C "$TARGET" show-ref --verify --quiet "refs/heads/$BRANCH"; then
  git -C "$TARGET" checkout "$BRANCH"
else
  git -C "$TARGET" checkout -b "$BRANCH"
fi

# --- 3. Vendor (delegated to bootstrap.sh) --------------------------------
BOOTSTRAP_ARGS=(--target "$TARGET" --layers "$LAYERS" --tag "$TAG" --source "$SOURCE_REPO")
[ -n "$SOURCE_URL_ARG" ] && BOOTSTRAP_ARGS+=(--source-url "$SOURCE_URL_ARG")
bash "$BOOTSTRAP" "${BOOTSTRAP_ARGS[@]}"

# --- 4. Self-check with the vendored drift guard --------------------------
# Same script the consumer's pipeline runs; running it here means a bad sync
# fails at the point it was produced instead of in CI.
DRIFT_GUARD="$TARGET/.claude/tooling/instructions-drift.sh"
if [ -f "$DRIFT_GUARD" ]; then
  echo "== self-check: running the vendored drift guard in $TARGET =="
  if ! ( cd "$TARGET" && sh .claude/tooling/instructions-drift.sh ); then
    # Be explicit about the state left behind: the vendored files are already
    # written and the branch is already created, so the operator is looking at
    # a dirty tree that this script will NOT commit.
    echo "ERROR: the drift self-check failed after vendoring — nothing was committed." >&2
    echo "       $TARGET is left with the new files on branch $BRANCH (dirty tree)." >&2
    echo "       Some of those files (the executable ones — bootstrap.sh's" >&2
    echo "       'git add --chmod=+x') are already STAGED in the index, not just" >&2
    echo "       written to disk: 'git checkout -- .' / 'git clean -fd' does NOT" >&2
    echo "       unstage them and will silently leave the sync behind." >&2
    echo "       Inspect the diff above: a file listed as unexpected is usually a" >&2
    echo "       consumer-local addition under a vendored path; clean it up, or" >&2
    echo "       'git reset --hard && git clean -fd' to fully discard the sync" >&2
    echo "       (safe here: this script already refused to start on anything but" >&2
    echo "       a clean tree, see the git status --porcelain check above) — then" >&2
    echo "       re-run." >&2
    exit 1
  fi
fi

# --- 5. Commit ------------------------------------------------------------
# The tree was clean before bootstrap.sh ran, so everything staged here is the
# sync and nothing else.
git -C "$TARGET" add -A

if git -C "$TARGET" diff --cached --quiet; then
  echo "Already in sync with agent-core@$TAG — nothing to commit (branch $BRANCH)."
  exit 0
fi

MSG_FILE="$(mktemp)"
trap 'rm -f "$MSG_FILE"' EXIT
{
  echo "chore: sync agent-core instructions to $TAG"
  echo
  if [ -n "$PREVIOUS_TAG" ] && [ "$PREVIOUS_TAG" != "$TAG" ]; then
    echo "Pin: $PREVIOUS_TAG -> $TAG"
  else
    echo "Pin: $TAG"
  fi
  echo "Layers: $LAYERS"
  echo
  echo "Generated by agent-core tooling/apply.sh, run from the agent-core clone"
  echo "at that same tag. Vendored files under .claude/ are never hand-edited:"
  echo "fix them in agent-core and re-sync (see .claude/instructions.yml)."
} > "$MSG_FILE"

git -C "$TARGET" commit -F "$MSG_FILE" --quiet
echo "Committed on $BRANCH: $(git -C "$TARGET" log -1 --format=%s)"
echo "No push and no merge request were created — that is the entry point's job."
