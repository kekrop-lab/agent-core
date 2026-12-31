#!/usr/bin/env bash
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
#   1. Resolves the layer set: --layers if given, otherwise AGENT_CORE_LAYERS
#      from the environment. Either set is refused, before anything is written,
#      when malformed (charset, empty entries, glob characters) or naming a
#      layer this tag does not ship; the environment set is also refused when
#      it drops a layer the manifest already carries. Otherwise the `# layers:` line of the target's existing .claude/instructions.yml (so a re-sync
#      needs only --target and --tag; the first run must state --layers once).
#   2. Switches the TARGET repo to branch `chore/agent-core-<tag>`. A new one,
#      or a finished one (its tip is already in the history of the default
#      branch), starts at the tip of the default branch, whatever is checked
#      out; an unfinished one is continued. The default branch is the commit
#      the caller gives (AGENT_CORE_REPORT_BASE), else the one of the remote
#      `origin` (fetched here; the last fetched state with a warning when
#      origin cannot be read; refused when nothing was ever fetched). With no
#      remote `origin`, or one with no branch, and in a dry run
#      (AGENT_CORE_SYNC_DRY_RUN=1), a new branch starts at the checked-out
#      commit. The layer set and the previous pin are read from the manifest
#      where the branch starts. A switch never overwrites an ignored file and
#      no other local branch is moved. Refused too: an unfinished merge or
#      rebase, a sync path hidden from git, a bump branch another worktree
#      holds, and a switch that would leave an ignored file unignored or the
#      tree dirty. A failure before the commit removes what the vendoring wrote, path by path, and goes back;
#      what cannot be removed is named. A later failure names the way. Nothing here discards the whole tree.
#      When the default branch recorded this
#      tag before and records another one now, a block between the stable
#      LEFT_TAG markers names the commit that took it away (unless the caller
#      reports it itself, AGENT_CORE_LEFT_TAG_REPORTED=1).
#   3. Delegates the actual vendoring to agent-core's own bootstrap.sh — this
#      script never re-implements the copy/hash/manifest logic, and never
#      duplicates the CI/settings.json wiring bootstrap.sh performs for the
#      `tooling` layer.
#   4. Stages what the vendoring wrote and THEN verifies it with the
#      vendored drift guard (when the `tooling` layer is part of the sync),
#      so a broken sync is caught here rather than in the consumer's
#      pipeline. **Staging before verifying is a deliberate ordering, not an
#      incidental one (Task #405) — see this step's own inline comment for
#      the full "what does this check actually verify" decision:
#      `instructions-drift.sh` enumerates the vendored set via `git
#      ls-files`, which only ever sees TRACKED paths; a target already
#      vendored at a previous tag that gains even one brand-new file at this
#      one is untracked at this exact point unless staged first. Checking
#      the STAGED tree — "the tree as it is about to be committed" — is the
#      one reading that can never diverge from what step 5 actually commits
#      a moment later; checking the raw post-bootstrap working tree instead
#      ("the tree as vendored", the other candidate reading) would need its
#      own separate, non-`git`-based file walk to see an untracked path,
#      duplicating `git ls-files`'s own logic for no benefit. Before #405 this
#      script ran the guard BEFORE staging, so a first-ever re-vendor that
#      added even one new file failed here with a file-list-drift error and
#      nothing committed, on every release that shipped a new vendored file.
#   5. Commits the ALREADY-STAGED result on that branch (no second `git add`
#      needed — step 4 already staged the exact tree this commits), with an
#      English commit message. Only reached once there is something to
#      commit — an already-up-to-date target exits earlier, silently (see
#      step 6 below).
#   6. Prints, to stdout, the agent-core adoption notes (adoption/vX.Y.Z.md,
#      never vendored) covering the range just
#      applied: every version strictly greater than the target's previous pin
#      and up to and including this tag, oldest first, between the stable
#      ADOPTION_NOTES_BEGIN_MARKER/ADOPTION_NOTES_END_MARKER delimiters
#      defined below. A caller reporting for a bump-MR sets
#      AGENT_CORE_REPORT_FROM to the earlier pin (empty: no range) and, to
#      report the restart notice for a whole merge, AGENT_CORE_REPORT_BASE to
#      the commit it merges into: steps 6 and 7 then run with or without a
#      commit, the range starts at that pin, and the restart notice lists what
#      merging the branch into that commit would change. Nothing is printed — not even the markers — when there
#      was no previous pin (a first vendor) or the previous pin already
#      equals this tag (an idempotent re-press): both are silent by design.
#      Deliberately runs AFTER step 5, not before: this step is purely
#      informational (`sync-instructions.sh`, the CI-side entry point, scrapes
#      this exact stdout for the delimiters and splices the block into the
#      bump-MR description — the range/selection logic lives here once, not
#      in it) and must never hold the already-committed, already-validated
#      vendoring result hostage.
#      DELIMITER-COLLISION CONTRACT: because the splice is a literal `cat` of
#      each note's own text between those two marker lines, a note that itself
#      contains a line identical to ADOPTION_NOTES_END_MARKER (or, for
#      symmetry, ADOPTION_NOTES_BEGIN_MARKER) would make sync-instructions.sh's
#      awk scraper treat that line as the real marker and stop right there —
#      silently truncating everything after it, no pipeline error, no
#      warning. `collect_adoption_notes()` below still refuses to splice a
#      colliding note — before printing anything it greps every note file in
#      range for a line matching either marker verbatim — but, because it now
#      runs after the sync is already committed, a collision no longer aborts
#      this script: it prints an explicit OMITTED placeholder between the
#      markers instead of the notes, and reports the offending file in detail
#      on stderr, so both the sync log and the bump-MR description itself say
#      loudly what happened instead of silently having nothing. This is not
#      hypothetical — an adoption note documenting this very mechanism (e.g.
#      this task's own) would naturally quote those marker strings. The fix is
#      to reword the offending line in the note so it no longer matches a
#      marker exactly, then re-run to get its notes spliced.
#
#   7. Prints, last, a restart notice between the stable RESTART_NOTICE_BEGIN_MARKER/
#      RESTART_NOTICE_END_MARKER delimiters (sync-instructions.sh scrapes them
#      into the bump-MR description, the same idiom as step 6) when the sync
#      commit changed any file the running Claude Code session has already
#      loaded: the vendored MCP server (.claude/tooling/mcp-gitlab/), the
#      vendored hooks (.claude/tooling/hooks/), .claude/settings.json or the
#      root .mcp.json (server registration). A
#      session reads those once, at its own start, so the old behaviour keeps
#      running silently until the top-level session is exited and started
#      again. The notice lists the changed files of that kind; a sync that
#      touches none of them (markdown only, other scripts) prints nothing.
#
# What it deliberately does NOT do: no `git push`, no merge-request creation,
# no tracker mutation. Those stay in the entry points (the CI sync-button job
# and the slash command), which own the credentials and the review flow. This
# script is safe to run locally: its only side effects are inside the target
# working copy (and reading `origin`, which changes nothing there but
# FETCH_HEAD, remote-tracking refs and the depth of a shallow clone).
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
#              When omitted, the AGENT_CORE_LAYERS environment variable (same
#              syntax) is used instead; --layers wins when both are present.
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
#
# Classified vendoring-engine, Task #445 — the single vendoring entry point
# every trampoline (CI button or `/sync-instructions`) calls; never named as
# something a role invokes directly on its own.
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

# >>> switch guards: the same text in apply.sh and sync-instructions.sh (a test compares the two copies)
# They work on the repository of the current directory (its top level) and only read, switch_back excepted.

# Every path the vendoring (bootstrap.sh) writes. The sync looks at nothing else when it stages, restores or
# removes, so a path missing here would silently not be committed (tests hold bootstrap.sh to this list).
SYNC_PATHS=(.claude .gitignore .gitattributes .gitlab-ci.yml .mcp.json CLAUDE.md .worktreeinclude)
# Under them, what the Claude Code session and the person write: never the sync's.
SESSION_PATHS=(.claude/settings.local.json .claude/agent_config.md .claude/secrets .claude/worktrees
  .claude/agent-memory .claude/agent-memory-local .claude/version-check-cache.json
  '.claude/.version-check-cache.json.*.tmp')
SYNC_PATHSPEC=("${SYNC_PATHS[@]}" "${SESSION_PATHS[@]/#/:(exclude)}")

# A switch drops the state of an unfinished merge, and the sync commit would conclude it.
guard_no_operation() {
  local state
  for state in MERGE_HEAD CHERRY_PICK_HEAD REVERT_HEAD rebase-merge rebase-apply; do
    [ -e "$(git rev-parse --git-path "$state")" ] || continue
    echo "ERROR: a merge, rebase, cherry-pick or revert is in progress ($state) — finish or abort it, then" >&2
    echo "       re-run. Nothing was changed." >&2
    return 1
  done
}
# A sparse checkout, skip-worktree or assume-unchanged on a path the sync writes: git would hide the change
# from the commit, or hide a change of the user's that the sync then writes over.
guard_hidden_paths() {
  local flagged
  # 'return': the caller's '||' switches errexit off in here, and a failed ls-files must not pass the guard.
  flagged="$(git ls-files -v -- "${SYNC_PATHS[@]}" | { grep -E '^([a-z]|S) ' || true; } | cut -c3-)" || return 1
  [ -n "$flagged" ] || return 0
  echo "ERROR: git is told not to look at paths the sync writes (sparse checkout, skip-worktree or" >&2
  echo "       assume-unchanged):" >&2
  printf '%s\n' "$flagged" | sed -n '1,20s/^/         /p' >&2
  echo "       Clear the flag (git sparse-checkout disable; git update-index --no-skip-worktree or" >&2
  echo "       --no-assume-unchanged), then re-run." >&2
  return 1
}
# git before 2.44 lets 'checkout -B' move a branch from under another worktree, so it is asked first.
guard_branch_free() { # $1 = branch
  local here line path="" other="" held=0
  here="$(git rev-parse --show-toplevel)"
  while IFS= read -r line; do
    case "$line" in
      "worktree "*) path="${line#worktree }" ;;
      "branch refs/heads/$1")
        held=$((held + 1))
        [ "$path" = "$here" ] || other="$path" ;;
    esac
  done <<<"$(git worktree list --porcelain)"
  [ -n "$other" ] || return 0
  # In a submodule git names the main checkout by its git directory: the one holder of our own branch is us.
  [ "$held" != 1 ] || [ "$(git symbolic-ref --quiet HEAD || true)" != "refs/heads/$1" ] || return 0
  echo "ERROR: $1 is checked out in another worktree: $other" >&2
  echo "       Switch that one to another branch, or remove it (git worktree prune if it is gone)," >&2
  echo "       then re-run. Nothing was changed." >&2
  return 1
}
# stdin: paths; prints those the ignore rules of the tree at $1 (with this repository's own excludes) miss.
not_ignored_in() {
  local probe="$1" git_dir list entry ignored
  git_dir="$(git rev-parse --absolute-git-dir)"
  list="$(cat)"
  [ -n "$list" ] || return 0
  # A rule that names a directory matches only a path that is one.
  while IFS= read -r entry; do
    case "$entry" in */) mkdir -p "$probe/$entry" ;; esac
  done <<<"$list"
  ignored="$(printf '%s\n' "$list" | tr '\n' '\0' \
    | (cd "$probe" && git --git-dir="$git_dir" --work-tree="$probe" check-ignore --no-index -z --stdin) \
    | tr '\0' '\n' || true)"
  grep -vxF -f <(printf '%s\n' "$ignored") <<<"$list" || true
}
# Prints the files ignored here that would not be ignored after a switch to commit $1, those it tracks aside
# (the switch itself refuses to overwrite them). Found before the switch, so that nothing moves.
exposed_by_switch() {
  local entries probe file entry
  entries="$(git ls-files -z --others --ignored --exclude-standard --directory | tr '\0' '\n')"
  [ -n "$entries" ] || return 0
  probe="$(mktemp -d)"
  mkdir "$probe/tree"
  git ls-tree -r -z --name-only --full-tree "$1" | tr '\0' '\n' >"$probe/tracked"
  # The ignore files in force after the switch: the untracked ones stay, the target's own come with it.
  while IFS= read -r file; do
    [ -f "$file" ] || continue
    mkdir -p "$probe/tree/$(dirname "$file")"
    cp "$file" "$probe/tree/$file"
  done <<<"$(git ls-files -z --others -- ':(glob)**/.gitignore' | tr '\0' '\n')"
  while IFS= read -r file; do
    [ -n "$file" ] || continue
    mkdir -p "$probe/tree/$(dirname "$file")"
    git show "$1:$file" >"$probe/tree/$file"
  done <<<"$(grep -E '(^|/)\.gitignore$' "$probe/tracked" || true)"
  # A directory the target does not ignore as a whole may still hold only ignored files.
  while IFS= read -r entry; do
    case "$entry" in
      '') ;;
      */) git ls-files -z --others --ignored --exclude-standard -- ":(literal)$entry" | tr '\0' '\n' \
            | not_ignored_in "$probe/tree" ;;
      *) printf '%s\n' "$entry" ;;
    esac
  done <<<"$(not_ignored_in "$probe/tree" <<<"$entries")" | grep -vxF -f "$probe/tracked" | LC_ALL=C sort -u || true
  rm -rf "$probe"
}
refuse_exposed() { # $1 = branch, $2 = the paths
  echo "ERROR: the switch to $1 would turn these ignored files into untracked ones, because the commit it" >&2
  echo "       starts from does not ignore them; they could then be committed:" >&2
  printf '%s\n' "$2" | sed -n '1,20s/^/         /p' >&2
  echo "       Move them away, or ignore them in .git/info/exclude, then re-run. Nothing was changed." >&2
}
# An untracked repository at $1 that is a submodule's checkout, or that a branch (or commit $2) records as one.
left_over_submodule() {
  local ref git_dir
  [ -e "$1/.git" ] || return 1
  if [ -f "$1/.git" ]; then
    git_dir="$(git -C "$1" rev-parse --absolute-git-dir 2>/dev/null || true)"
    case "$git_dir" in "$(git rev-parse --absolute-git-dir)"/modules/*) return 0 ;; esac
  fi
  for ref in ${2:-} $(git for-each-ref --format='%(objectname)' refs/heads refs/remotes); do
    [ "$(git ls-tree "$ref" -- "$1" 2>/dev/null | cut -c1-6)" != 160000 ] || return 0
  done
  return 1
}
# Prints what is dirty, a switch from commit $1 (optional) in mind: a submodule that only lags behind, and one
# left in place because this branch has none, do not count, as neither is ever staged.
tree_dirt() {
  local line path
  git diff --cached --name-only --ignore-submodules=none
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    path="${line:3}"
    path="${path#\"}"
    path="${path%\"}"
    case "$line" in
      '?? '*) case "$path" in */) ! left_over_submodule "${path%/}" "${1:-}" || continue ;; esac ;;
    esac
    printf '%s\n' "$path"
  done <<<"$(git -c core.quotePath=false status --porcelain --untracked-files=all --ignore-submodules=all)"
}
# The dirt that refuses a run. On a bump branch an earlier run's switch is in mind.
start_dirt() {
  case "$(git symbolic-ref --quiet --short HEAD || true)" in
    chore/agent-core-*) tree_dirt ;;
    *) git status --porcelain --untracked-files=normal
       git diff --cached --name-only --ignore-submodules=none ;;
  esac
}
refuse_dirt() { # $1 = branch, $2 = the paths
  echo "ERROR: the switch to $1 left the working tree not clean, so the sync commit would hold more than" >&2
  echo "       the sync:" >&2
  printf '%s\n' "$2" | sed -n '1,20s/^/         /p' >&2
}
# What a refusal of a dirty tree offers. Never a discard: the sync cannot know whose changes these are.
offer_keeping() {
  # 'git stash' ends with a hard reset, which overwrites an edit hidden by assume-unchanged without saving it.
  if grep -q '^[a-z] ' <<<"$(git ls-files -v)"; then
    echo "       Commit them on another branch, then re-run. (Do not stash: this repository has files marked" >&2
    echo "       assume-unchanged, and git would overwrite their edits without saving them.)" >&2
  else
    echo "       Keep them, with 'git stash push -u' or a commit on another branch, then re-run." >&2
  fi
}
# True when HEAD is branch $1 (empty: detached) at commit $2: a checkout that a hook failed still happened.
stands_on() {
  [ "$(git symbolic-ref --quiet --short HEAD || true)" = "$1" ] && [ "$(git rev-parse HEAD)" = "$2" ]
}
# $1 = the branch stood on (empty: detached), $2 = the commit, $3 = the bump branch, $4 = the commit the bump
# branch was at before (empty: it did not exist).
switch_back() {
  if [ "$1" = "$3" ]; then
    git checkout --quiet --no-overwrite-ignore --no-recurse-submodules -B "$3" "$4" || stands_on "$3" "$4"
    return
  fi
  git checkout --quiet --no-overwrite-ignore --no-recurse-submodules "${1:-$2}" || stands_on "$1" "$2" || return 1
  if [ -n "$4" ]; then git branch --quiet -f "$3" "$4"; else git branch --quiet -D "$3"; fi
}
# <<< switch guards

cd "$TARGET"

# A dirty tree would make the sync commit ambiguous: refuse rather than guess which hunks belong to the sync.
# The untracked files are asked for by name, or status.showUntrackedFiles=no would hide them. A sync script
# that switched to the bump branch itself names the commit it left.
if [ -n "${AGENT_CORE_SWITCHED_FROM:-}" ]; then
  DIRT="$(tree_dirt "$AGENT_CORE_SWITCHED_FROM")"
else
  DIRT="$(start_dirt)"
fi
if [ -n "$DIRT" ]; then
  echo "ERROR: target working tree is not clean: $TARGET" >&2
  printf '%s\n' "$DIRT" | sed -n '1,20s/^/         /p' >&2
  case "$(git symbolic-ref --quiet --short HEAD || true)" in
    chore/agent-core-*) echo "       This is a bump branch. Do not commit here files that your own branch ignores." >&2 ;;
  esac
  offer_keeping
  exit 1
fi
guard_no_operation || exit 1
guard_hidden_paths || exit 1

MANIFEST="$TARGET/.claude/instructions.yml"

# --- 1. Resolve the layer set --------------------------------------------
# The AGENT_CORE_LAYERS route. A consumer's vendored sync-instructions.sh is the
# OLD copy on the first sync to the release that learned `--layers`, so it
# ignores the argument; but it still runs THIS script from the fresh clone of
# the target tag, with its environment intact. Honouring the variable here lets
# that first sync already adopt a layer. `--layers` given explicitly wins.
# These checks mirror sync-instructions.sh's (EXPLICIT_LAYERS block + shipped-
# layer check), kept in lockstep by hand rather than shared: that script must
# validate BEFORE it clones, so it cannot source a helper from the clone, and a
# helper in the consumer's vendored tree would be the same stale copy again.
# Both run before the branch switch, so a refusal leaves the working copy as is.
LAYERS_FROM_ENV=0
if [ -z "$LAYERS" ] && [ -n "${AGENT_CORE_LAYERS:-}" ]; then
  LAYERS="$AGENT_CORE_LAYERS"
  LAYERS_FROM_ENV=1
fi

# ONE normalization + charset step for BOTH routes. The charset check is also
# the glob guard: it refuses `*`, `?` and `[`, which would otherwise expand
# against the working directory in the unquoted per-layer loops below.
if [ -n "$LAYERS" ]; then
  ENV_LAYERS="$(printf '%s' "$LAYERS" | tr -d '[:space:]')"
  if [ -n "$ENV_LAYERS" ]; then
    case "$ENV_LAYERS" in
      *[!A-Za-z0-9_/.,-]*|,*|*,|*,,*)
        echo "ERROR: invalid layer set '$ENV_LAYERS' — expected comma-separated layer names" \
          "such as core,tooling,stack/java (no empty entries)" >&2
        exit 1 ;;
    esac
  fi
  LAYERS="$ENV_LAYERS"
  # A blank variable is "not given", as before.
  [ -n "$LAYERS" ] || LAYERS_FROM_ENV=0
fi

# --- Where the bump branch starts ------------------------------------------
# Everything here reads only (a fetch included), so every refusal below leaves
# the working copy as it was.
BRANCH="chore/agent-core-$TAG"

# Sets DEFAULT_COMMIT to the tip of origin's default branch; leaves it empty
# when there is no origin, or an origin with no branch.
find_default_commit() {
  local refs name="" depth="" tracked
  if ! git -C "$TARGET" remote get-url origin >/dev/null 2>&1; then
    echo "No remote 'origin': a new $BRANCH starts at the checked-out commit."
    return 0
  fi
  [ "$(git -C "$TARGET" rev-parse --is-shallow-repository)" != true ] || depth="--unshallow"
  if refs="$(GIT_TERMINAL_PROMPT=0 git -C "$TARGET" ls-remote --symref origin 2>/dev/null)"; then
    if [ -z "$(awk '$2 ~ /^refs\/heads\//' <<<"$refs")" ]; then
      echo "The remote 'origin' has no branch: a new $BRANCH starts at the checked-out commit."
      return 0
    fi
    name="$(awk '$1 == "ref:" && $3 == "HEAD" { sub(/^refs\/heads\//, "", $2); print $2 }' <<<"$refs")"
    if [ -n "$name" ] && GIT_TERMINAL_PROMPT=0 git -C "$TARGET" fetch --quiet $depth origin "refs/heads/$name"; then
      DEFAULT_COMMIT="$(git -C "$TARGET" rev-parse --verify "FETCH_HEAD^{commit}")"
      return 0
    fi
  fi
  tracked="$(git -C "$TARGET" symbolic-ref --quiet refs/remotes/origin/HEAD || true)"
  if [ -z "$tracked" ]; then
    # No recorded default branch: a single fetched branch can only be it.
    tracked="$(git -C "$TARGET" for-each-ref --format='%(refname)' refs/remotes/origin/)"
    case "$tracked" in *$'\n'*) tracked="" ;; esac
  fi
  if [ -z "$tracked" ] || ! DEFAULT_COMMIT="$(git -C "$TARGET" rev-parse --verify --quiet "$tracked^{commit}")"; then
    echo "ERROR: the default branch of the remote 'origin' cannot be read, and none was ever fetched." >&2
    echo "       Check the network and your access to 'origin', then re-run. Nothing was changed." >&2
    exit 1
  fi
  echo "WARNING: could not read the remote 'origin' — using the last fetched ${tracked#refs/remotes/}," \
    "which may be behind." >&2
}

DEFAULT_COMMIT="${AGENT_CORE_REPORT_BASE:-}"
if [ -z "$DEFAULT_COMMIT" ] && [ "${AGENT_CORE_SYNC_DRY_RUN:-0}" != 1 ]; then
  find_default_commit
fi

LOCAL_SHA="$(git -C "$TARGET" rev-parse --verify --quiet "refs/heads/$BRANCH^{commit}" || true)"
HEAD_SHA="$(git -C "$TARGET" rev-parse --verify --quiet "HEAD^{commit}" || true)"
CONTINUED=0
if [ -n "$LOCAL_SHA" ] \
  && { [ -z "$DEFAULT_COMMIT" ] || ! git -C "$TARGET" merge-base --is-ancestor "$LOCAL_SHA" "$DEFAULT_COMMIT"; }; then
  CONTINUED=1
  START="$LOCAL_SHA"
else
  START="${DEFAULT_COMMIT:-$HEAD_SHA}"
fi

# $1 = a manifest header key; its value where the bump branch starts.
manifest_value() {
  { if [ -n "$START" ]; then
      git -C "$TARGET" show "$START:.claude/instructions.yml" 2>/dev/null || true
    elif [ -f "$MANIFEST" ]; then
      cat "$MANIFEST"
    fi
  } | awk -v k="$1" '$0 ~ "^#[[:space:]]*" k ":" && !seen { sub(/^#[[:space:]]*[a-z]+:[[:space:]]*/, ""); print; seen = 1 }' \
    | tr -d '\r'
}

# The dropped-layer refusal applies to the AGENT_CORE_LAYERS route only: an
# explicit --layers may drop a layer by its documented contract.
if [ "$LAYERS_FROM_ENV" = 1 ]; then
  CURRENT_LAYERS="$(manifest_value layers | tr -d '[:space:]')"
  DROPPED_LAYERS=""
  for existing_layer in $(printf '%s' "$CURRENT_LAYERS" | tr ',' ' '); do
    case ",$ENV_LAYERS," in
      *",$existing_layer,"*) ;;
      *) DROPPED_LAYERS="${DROPPED_LAYERS:+$DROPPED_LAYERS,}$existing_layer" ;;
    esac
  done
  if [ -n "$DROPPED_LAYERS" ]; then
    echo "ERROR: the requested layer set '$ENV_LAYERS' drops layer(s) this repository already" \
      "vendors: $DROPPED_LAYERS. --layers / AGENT_CORE_LAYERS is the FULL set; it may add layers," \
      "never remove them. Current set: $CURRENT_LAYERS. Nothing was changed." >&2
    exit 1
  fi
fi

# The unknown-layer check applies to BOTH routes: a typo there was otherwise
# caught only by bootstrap.sh, after the working copy was already switched to
# the bump branch.
if [ -n "$LAYERS" ]; then
  # Same layer discovery as sync-instructions.sh's discover_layers(): core and
  # tooling, stack/<name>, and any other top-level directory that is not
  # authoring content.
  SHIPPED_LAYERS="$(
    printf 'core\ntooling\n'
    for entry in "$SOURCE_REPO"/stack/*/; do
      [ -d "$entry" ] && printf 'stack/%s\n' "$(basename "$entry")"
    done
    for entry in "$SOURCE_REPO"/*/; do
      [ -d "$entry" ] || continue
      base="$(basename "$entry")"
      case "$base" in
        core|tooling|stack|.claude|adoption|docs|scripts|tests) continue ;;
      esac
      printf '%s\n' "$base"
    done
  )"
  for requested_layer in $(printf '%s' "$ENV_LAYERS" | tr ',' ' '); do
    # Here-string, not a pipe into grep -q: under pipefail an early-matching reader
    # kills the writer with SIGPIPE and the "!" flips for a shipped layer (#809).
    if ! grep -qxF "$requested_layer" <<<"$SHIPPED_LAYERS"; then
      echo "ERROR: layer '$requested_layer' does not exist at $TAG — nothing was changed." >&2
      echo "       Layers shipped at $TAG: $(printf '%s\n' "$SHIPPED_LAYERS" | grep -v '^$' | tr '\n' ' ')" >&2
      exit 1
    fi
  done
  if [ "$LAYERS_FROM_ENV" = 1 ]; then
    echo "Layer set from AGENT_CORE_LAYERS: $LAYERS (the manifest's current set is ${CURRENT_LAYERS:-unrecorded})"
  fi
fi

if [ -z "$LAYERS" ]; then
  LAYERS="$(manifest_value layers)"
  if [ -z "$LAYERS" ]; then
    echo "ERROR: --layers is required on a first run (no layer set recorded in $MANIFEST)" >&2
    exit 1
  fi
  echo "Layer set read from the existing manifest: $LAYERS"
fi

PREVIOUS_TAG="$(manifest_value tag)"

# --- Adoption notes for the range being applied ---------------------------
# Report mode (header, step 6): the caller names the earlier pin itself.
REPORT_MODE=0
NOTES_FROM="$PREVIOUS_TAG"
REPORT_BASE=""
if [ -n "${AGENT_CORE_REPORT_FROM+set}" ]; then
  REPORT_MODE=1
  NOTES_FROM="$AGENT_CORE_REPORT_FROM"
  REPORT_BASE="${AGENT_CORE_REPORT_BASE:-}"
fi

# Delimiters are a stable, cross-file contract: sync-instructions.sh scrapes
# this script's own stdout for them (see this script's header, step 6). Do
# not rename without checking that file too.
ADOPTION_NOTES_BEGIN_MARKER="=== agent-core adoption notes ==="
ADOPTION_NOTES_END_MARKER="=== end agent-core adoption notes ==="

# True when version $1 sorts strictly after version $2 (both "vX.Y.Z"
# strings), via sort -V — no other dependency, per this task's constraints.
version_gt() {
  [ "$1" != "$2" ] && [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -n1)" = "$1" ]
}

# True when version $1 sorts at or before version $2.
version_le() {
  [ "$1" = "$2" ] || [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | tail -n1)" = "$2" ]
}

# Prints the adoption/vX.Y.Z.md files of $SOURCE_REPO (the agent-core clone
# at the tag being applied) whose version is in (PREVIOUS_TAG, TAG], oldest
# first, between the stable markers above — or nothing at all (not even the
# markers) when the range is degenerate: no previous pin, or previous == TAG.
# A non-degenerate range with no matching file still prints the markers, with
# a plain one-line "nothing found" body — never an empty block. Called AFTER
# the sync commit (see this script's header, step 6): a delimiter collision
# in one of the note files therefore never blocks or unwinds the commit — it
# prints an explicit OMITTED placeholder between the markers instead (loud,
# not silent — both here on stderr and inline in the printed block itself, so
# a reader of the bump-MR description sees it too) and always returns 0, so
# this script still exits successfully once the sync itself has landed.
collect_adoption_notes() {
  [ -n "$NOTES_FROM" ] || return 0
  [ "$NOTES_FROM" != "$TAG" ] || return 0

  local dir="$SOURCE_REPO/adoption"
  local file version found=0
  local versions=()

  if [ -d "$dir" ]; then
    for file in "$dir"/v*.md; do
      [ -e "$file" ] || continue
      version="$(basename "$file" .md)"
      if version_gt "$version" "$NOTES_FROM" && version_le "$version" "$TAG"; then
        versions+=("$version")
      fi
    done
  fi

  # Delimiter-collision guard (see this script's header, step 6). Checked
  # for every in-range note BEFORE anything is printed, so a hit refuses
  # loudly with nothing spliced at all rather than emitting a partially
  # printed, silently truncated block. Only the END marker can actually
  # break sync-instructions.sh's awk scraper (a line matching BEGIN inside a
  # note's own text lands after BEGIN has already fired once and has no
  # effect on it), but both are checked for symmetry and because the same
  # scraping idiom could grow a second consumer that does care about BEGIN.
  # Unlike round 1, this no longer exits the script: the sync commit has
  # already landed by the time this function runs (step 5 above), so a
  # formatting problem in this orthogonal, purely informational step must
  # not hold that already-successful, already-validated result hostage.
  for version in "${versions[@]}"; do
    if grep -qxF "$ADOPTION_NOTES_BEGIN_MARKER" "$dir/$version.md" \
      || grep -qxF "$ADOPTION_NOTES_END_MARKER" "$dir/$version.md"; then
      echo "ERROR: $dir/$version.md contains a line identical to the adoption-notes" >&2
      echo "       delimiter (\"$ADOPTION_NOTES_BEGIN_MARKER\" or" >&2
      echo "       \"$ADOPTION_NOTES_END_MARKER\")." >&2
      echo "       Splicing that note verbatim would let sync-instructions.sh's awk" >&2
      echo "       scraper match the offending line as the real marker and silently" >&2
      echo "       truncate the spliced block in the bump-MR description." >&2
      echo "       The sync commit itself is unaffected — it already landed on" >&2
      echo "       $BRANCH before this check ran. Omitting the adoption-notes block" >&2
      echo "       instead of splicing it; reword the offending line in" >&2
      echo "       $dir/$version.md so it no longer matches the marker exactly, then" >&2
      echo "       re-run this script to get the notes spliced." >&2
      echo "$ADOPTION_NOTES_BEGIN_MARKER"
      echo
      echo "Adoption notes for ($NOTES_FROM, $TAG] OMITTED: $dir/$version.md contains" \
        "a line identical to the adoption-notes delimiter. The sync commit itself is" \
        "unaffected; see the sync log for detail."
      echo
      echo "$ADOPTION_NOTES_END_MARKER"
      return 0
    fi
  done

  echo "$ADOPTION_NOTES_BEGIN_MARKER"
  if [ "${#versions[@]}" -gt 0 ]; then
    found=1
    while IFS= read -r version; do
      [ -n "$version" ] || continue
      echo
      echo "---"
      echo
      echo "**Adoption notes -- $version** (\`adoption/$version.md\`)"
      echo
      cat "$dir/$version.md"
    done < <(printf '%s\n' "${versions[@]}" | sort -V)
  fi
  if [ "$found" = 0 ]; then
    echo
    echo "No adoption notes in ($NOTES_FROM, $TAG]."
  fi
  echo
  echo "$ADOPTION_NOTES_END_MARKER"
}

# Delimiters for the restart notice (step 7 of the header) — a stable
# cross-file contract with sync-instructions.sh, like the adoption-notes pair.
RESTART_NOTICE_BEGIN_MARKER="=== agent-core restart notice ==="
RESTART_NOTICE_END_MARKER="=== end agent-core restart notice ==="

# $1 = newline-separated changed paths (relative to the target root). Prints
# the restart notice for the subset a running session has already loaded, or
# nothing at all when that subset is empty. Why these five: the MCP server
# require()s every tool module once at startup, and hooks, settings.json, the output style (part of the
# system prompt, built once) and the .mcp.json server registration are read once at session start — none is re-read afterwards, so a synced
# fix stays inert (silently) until the session restarts.
print_restart_notice() {
  local changed="$1" matched
  matched="$(printf '%s\n' "$changed" | grep -E '^(\.mcp\.json$|\.claude/(tooling/mcp-gitlab/|tooling/hooks/|output-styles/|settings\.json$))' || true)"
  [ -n "$matched" ] || return 0
  echo "$RESTART_NOTICE_BEGIN_MARKER"
  echo "RESTART THE CLAUDE CODE SESSION: exit it and start a new one before relying on the new"
  echo "behaviour. The running session (and its MCP server) still uses the previous MCP server /"
  echo "hook / settings code; a dispatched sub-session does not reload it either."
  echo "Changed files of that kind:"
  printf '%s\n' "$matched" | sed 's/^/- /'
  echo "$RESTART_NOTICE_END_MARKER"
}

# --- 2. Branch ------------------------------------------------------------
# A failure after the switch leads back while nothing was vendored; later the user is told the way.
SWITCHED=0
VENDORING=0
WARNINGS_FILE=""
VENDOR_HEAD=""
BEFORE_LIST=""
SNAPSHOT=""
JOURNAL=""
MSG_FILE=""
LEFT_OVER=0
SWITCHING=0
OURS=""
CONFLICTS=""
FOREIGN=""
print_end_warnings() {
  [ -s "$WARNINGS_FILE" ] || { rm -f "$WARNINGS_FILE"; return 0; }
  echo
  echo "=== agent-core warnings (repeated from the vendoring step above) ==="
  cat "$WARNINGS_FILE"
  echo "=== end agent-core warnings ==="
  rm -f "$WARNINGS_FILE"
}
# --- What the vendoring wrote, and the clean-up after a failed one ---------
# Only paths of SYNC_PATHS are looked at, one by one, never the whole tree. A person works in the repository
# while the vendoring runs, so a change is the vendoring's only when bootstrap.sh says it wrote that content
# (its journal). Submodules and nested repositories are never entered.

# The paths that differ from the commit the vendoring started at, and the files that were not there then.
# $1 = empty (ignored files too) or --exclude-standard.
changed_paths() {
  # A failing git must fail the listing: a short list would pass for a complete sync.
  { git diff-files --name-only -z --ignore-submodules=all -- "${SYNC_PATHSPEC[@]}" | tr '\0' '\n' \
      && git diff --cached --name-only -z --no-renames --ignore-submodules=all -- "${SYNC_PATHSPEC[@]}" | tr '\0' '\n' \
      && git ls-files -z --others $1 -- "${SYNC_PATHSPEC[@]}" | tr '\0' '\n' | LC_ALL=C sort \
        | LC_ALL=C comm -13 "$BEFORE_LIST" -
  } | { grep -v '/$' || true; } | LC_ALL=C sort -u
}
# stdin: paths; prints "<sha256><TAB><path>", "gone" for no file.
content_ids() {
  local path files=""
  while IFS= read -r path; do
    [ -n "$path" ] || continue
    if [ -f "$path" ]; then files="$files$path"$'\n'; else printf 'gone\t%s\n' "$path"; fi
  done
  [ -z "$files" ] || printf '%s' "$files" | tr '\n' '\0' | xargs -0 sha256sum -- \
    | awk '{ print substr($0, 1, 64) "\t" substr($0, 67) }'
}
# Sorts the changed paths into OURS (the vendoring's content), CONFLICTS (it wrote them and a person changed
# them) and FOREIGN (it never wrote them). A bootstrap.sh that keeps no journal owns every changed path.
attribute() {
  local all sorted named known
  all="$(changed_paths "")" || return 1
  if [ ! -s "$JOURNAL" ]; then OURS="$all"; return 0; fi
  # Only a path the journal names is hashed: any other is foreign whatever it holds, and an ignored file of a
  # running tool may be gone by now.
  named="$(cut -f2- "$JOURNAL")"
  known="$(grep -xF -f <(printf '%s\n' "$named") <<<"$all" || true)"
  sorted="$(content_ids <<<"$known" | awk -F'\t' '
    NR == FNR {
      if ($1 == "theirs") theirs[$2] = 1; else if ($1 == "kept") delete wrote[$2]; else wrote[$2] = $1
      next
    }
    $2 == "" { next }
    !($2 in wrote) { print "foreign\t" $2; next }
    !($2 in theirs) && (wrote[$2] == "pending" || wrote[$2] == $1) { print "ours\t" $2; next }
    { print "conflict\t" $2 }
  ' "$JOURNAL" -)" || return 1
  OURS="$(awk -F'\t' '$1 == "ours" { print $2 }' <<<"$sorted" | LC_ALL=C sort)"
  CONFLICTS="$(awk -F'\t' '$1 == "conflict" { print $2 }' <<<"$sorted" | LC_ALL=C sort)"
  FOREIGN="$({ awk -F'\t' '$1 == "foreign" { print $2 }' <<<"$sorted"
    grep -vxF -f <(printf '%s\n' "$named") <<<"$all" || true
  } | { grep . || true; } | LC_ALL=C sort)"
}
# stdin: paths; prints "<content id><TAB><path>", sorted.
path_states() {
  local path files=""
  { while IFS= read -r path; do
      [ -n "$path" ] || continue
      if [ -L "$path" ]; then printf 'link:%s\t%s\n' "$(readlink "$path")" "$path"
      elif [ -f "$path" ]; then files="$files$path"$'\n'
      else printf 'none\t%s\n' "$path"
      fi
    done
    [ -z "$files" ] || paste <(printf '%s' "$files" | git hash-object --no-filters --stdin-paths) <(printf '%s' "$files")
  } | LC_ALL=C sort
}
# What the vendoring left, as it left it: the clean-up compares against this before it touches a path.
take_snapshot() {
  local file
  attribute || return 1
  file="$(mktemp)"
  path_states <<<"$OURS" >"$file"
  SNAPSHOT="$file"
}
# Puts the written paths back; fails, naming every path still differing, when it cannot.
remove_vendoring() {
  local ours in_head restore added doomed left path was what
  # Called as an 'if' condition, so errexit is off in here: a failure is returned by hand.
  if [ -z "$SNAPSHOT" ] && ! take_snapshot; then
    echo "ERROR: the unfinished sync could not be removed: git failed. See 'git status'." >&2
    return 1
  fi
  ours="$(cut -f2- "$SNAPSHOT" | path_states | LC_ALL=C comm -12 "$SNAPSHOT" - | cut -f2-)"
  if ! in_head="$([ -z "$VENDOR_HEAD" ] || git ls-tree -r -z --name-only --full-tree "$VENDOR_HEAD" | tr '\0' '\n')"; then
    echo "ERROR: the unfinished sync could not be removed: git failed. See 'git status'." >&2
    return 1
  fi
  restore="$(grep -xF -f <(printf '%s\n' "$in_head") <<<"$ours" || true)"
  added="$(grep -vxF -f <(printf '%s\n' "$in_head") <<<"$ours" || true)"
  if [ -n "$restore" ]; then
    printf '%s\n' "$restore" | tr '\n' '\0' | xargs -0 git --literal-pathspecs -c core.hooksPath=/dev/null \
      checkout --quiet --no-recurse-submodules "$VENDOR_HEAD" -- || true
  fi
  if [ -n "$added" ]; then
    printf '%s\n' "$added" | tr '\n' '\0' | git update-index --force-remove -z --stdin || true
    # Only what the restored ignore rules do not cover; a removed .gitignore can bring more of it to light.
    for _ in 1 2 3; do
      doomed="$(git ls-files -z --others --exclude-standard | tr '\0' '\n' | grep -xF -f <(printf '%s\n' "$added") || true)"
      [ -n "$doomed" ] || break
      printf '%s\n' "$doomed" | tr '\n' '\0' | xargs -0 rm -f -- || true
    done
  fi
  if ! left="$(changed_paths --exclude-standard | { grep -vxF -f <(printf '%s\n' "$FOREIGN") || true; })"; then
    echo "ERROR: git failed, so it is not known whether the unfinished sync is removed. See 'git status'." >&2
    return 1
  fi
  [ -n "$left" ] || return 0
  echo "ERROR: the unfinished sync could not be removed completely. These paths are left:" >&2
  while IFS= read -r path; do
    was="$(P="$path" awk -F'\t' '$2 == ENVIRON["P"] { print $1; exit }' "$SNAPSHOT")"
    if grep -qxF "$path" <<<"$CONFLICTS"; then what="changed after the vendoring wrote it, left as it is"
    elif [ -z "$was" ]; then what="appeared after the vendoring, left as it is"
    elif [ "$was" != "$(path_states <<<"$path" | cut -f1)" ]; then what="changed after the vendoring wrote it, left as it is"
    elif grep -qxF "$path" <<<"$in_head"; then what="changed by the vendoring, could not be restored"
    else what="added by the vendoring, could not be removed"
    fi
    printf '         %s (%s)\n' "$path" "$what" >&2
  done <<<"$left"
  return 1
}
leave_or_return() {
  local from="${CURRENT_BRANCH:-$HEAD_SHA}"
  if [ "$SWITCHED" = 1 ] && [ "$VENDORING" = 0 ] && switch_back "$CURRENT_BRANCH" "$HEAD_SHA" "$BRANCH" "$LOCAL_SHA"; then
    echo "You are back on $from; nothing was committed." >&2
  elif [ "$LEFT_OVER" = 1 ]; then
    echo "You are on $BRANCH; before this run you were on $from." >&2
  else
    echo "You are on $BRANCH; before this run you were on $from. To go back: git checkout $from" >&2
  fi
}
# The ONE exit trap of this script (a later trap would replace it): on any exit, a failure included, show the
# warnings collected so far (print_end_warnings is a no-op once they were printed), remove what a failed
# vendoring wrote, undo or name the switch and remove the temp files.
cleanup_on_exit() {
  local rc=$? removed=0
  trap '' INT TERM # a second signal must not cut the clean-up short
  print_end_warnings || true
  # A signal right after the checkout ends the script before it noted the switch.
  if [ "$SWITCHING" = 1 ] && [ "$(git symbolic-ref --quiet HEAD || true)" = "refs/heads/$BRANCH" ] \
    && ! stands_on "$CURRENT_BRANCH" "$HEAD_SHA"; then
    SWITCHED=1
  fi
  if [ "$rc" != 0 ]; then
    # A commit that landed stays: only an uncommitted vendoring is removed.
    if [ "$VENDORING" = 1 ] && [ "$(git rev-parse --verify --quiet 'HEAD^{commit}' || true)" = "$VENDOR_HEAD" ]; then
      if remove_vendoring; then
        VENDORING=0
        removed=1
        # Tells the sync script that nothing of the vendoring is left.
        [ -z "${AGENT_CORE_VENDOR_MARK:-}" ] || echo clean >"$AGENT_CORE_VENDOR_MARK"
      else
        LEFT_OVER=1
      fi
    fi
    # Someone who checked out another branch meanwhile is left on it.
    if [ "$VENDOR_HEAD" != "" ] && [ "$(git symbolic-ref --quiet HEAD || true)" != "refs/heads/$BRANCH" ]; then
      SWITCHED=0
    fi
    if [ "$SWITCHED" = 1 ]; then
      leave_or_return || true
    elif [ "$removed" = 1 ]; then
      echo "What the vendoring wrote is removed; nothing was committed." >&2
    fi
  fi
  rm -f "$WARNINGS_FILE" "$BEFORE_LIST" "$SNAPSHOT" "$JOURNAL" "$MSG_FILE"
  return "$rc"
}
trap cleanup_on_exit EXIT
# Ctrl-C and a timeout's TERM are failures like any other: without these the EXIT trap may see status 0.
trap 'exit 130' INT
trap 'exit 143' TERM

# --no-overwrite-ignore: a switch must not replace a file the user keeps ignored. Submodules stay as they are.
CURRENT_BRANCH="$(git symbolic-ref --quiet --short HEAD || true)"
if [ "$CURRENT_BRANCH" = "$BRANCH" ] && [ "$START" = "$HEAD_SHA" ]; then
  echo "Already on branch $BRANCH"
else
  guard_branch_free "$BRANCH" || exit 1
  if [ -n "$START" ] && [ -n "$HEAD_SHA" ] && [ "$START" != "$HEAD_SHA" ]; then
    EXPOSED="$(exposed_by_switch "$START")"
    [ -z "$EXPOSED" ] || { refuse_exposed "$BRANCH" "$EXPOSED"; exit 1; }
  fi
  CHECKOUT_RC=0
  SWITCHING=1
  if [ "$CONTINUED" = 1 ] || { [ -n "$LOCAL_SHA" ] && [ "$LOCAL_SHA" = "$START" ]; }; then
    git checkout --no-overwrite-ignore --no-recurse-submodules "$BRANCH" || CHECKOUT_RC=$?
  elif [ -n "$START" ]; then
    git checkout --no-overwrite-ignore --no-recurse-submodules -B "$BRANCH" "$START" || CHECKOUT_RC=$?
  else
    git checkout -b "$BRANCH" || CHECKOUT_RC=$?
  fi
  # A failing post-checkout hook fails the command after the switch. With no commit yet there is no way back.
  if [ -n "$HEAD_SHA" ] && [ "$(git symbolic-ref --quiet HEAD || true)" = "refs/heads/$BRANCH" ] \
    && ! stands_on "$CURRENT_BRANCH" "$HEAD_SHA"; then
    SWITCHED=1
  fi
  if [ "$CHECKOUT_RC" != 0 ]; then
    echo "ERROR: the checkout of $BRANCH failed (git exit $CHECKOUT_RC; a post-checkout hook?)." >&2
    exit 1
  fi
  if [ -n "$HEAD_SHA" ]; then
    # The second wall: whatever the switch did, only what the vendoring writes may be committed.
    DIRT="$(tree_dirt "$HEAD_SHA")"
    [ -z "$DIRT" ] || { refuse_dirt "$BRANCH" "$DIRT"; exit 1; }
    guard_hidden_paths || exit 1
  fi
fi

# The default branch recorded $TAG once and left it: name the commit that did.
# The same text as sync-instructions.sh's left_tag_block(), kept in lockstep by
# hand (that script cannot source a helper from a clone of an older tag).
LEFT_TAG_BEGIN_MARKER="=== agent-core left tag ==="
LEFT_TAG_END_MARKER="=== end agent-core left tag ==="
tag_at() {
  git -C "$TARGET" show "$1:.claude/instructions.yml" 2>/dev/null \
    | awk '/^#[[:space:]]*tag:/ && !seen { sub(/^#[[:space:]]*tag:[[:space:]]*/, ""); print; seen = 1 }' \
    | tr -d '\r' || true
}
print_left_tag() {
  local now commit left=""
  [ -n "$DEFAULT_COMMIT" ] && [ "${AGENT_CORE_LEFT_TAG_REPORTED:-0}" != 1 ] || return 0
  now="$(tag_at "$DEFAULT_COMMIT")"
  [ -n "$now" ] && [ "$now" != "$TAG" ] || return 0
  # Newest first along the default branch itself; -m lets a merge commit show its diff.
  while IFS= read -r commit; do
    [ -n "$commit" ] || continue
    if [ "$(tag_at "$commit")" != "$TAG" ] && [ "$(tag_at "$commit^1")" = "$TAG" ]; then
      left="$commit"
      break
    fi
  done <<<"$(git -C "$TARGET" log --first-parent -m --format=%H -G'^#[[:space:]]*tag:' "$DEFAULT_COMMIT" -- .claude/instructions.yml)"
  [ -n "$left" ] || return 0
  echo "$LEFT_TAG_BEGIN_MARKER"
  echo "The default branch left agent-core@$TAG: it records $now now, and commit $left took $TAG away."
  if [ "$CONTINUED" = 1 ]; then
    echo "This run continues the existing $BRANCH. If its merge request conflicts, delete or rename that" \
      "branch, locally and on the remote, and sync again."
  fi
  echo "$LEFT_TAG_END_MARKER"
}
print_left_tag

# --- 3. Vendor (delegated to bootstrap.sh) --------------------------------
BOOTSTRAP_ARGS=(--target "$TARGET" --layers "$LAYERS" --tag "$TAG" --source "$SOURCE_REPO")
[ -n "$SOURCE_URL_ARG" ] && BOOTSTRAP_ARGS+=(--source-url "$SOURCE_URL_ARG")
# bootstrap.sh appends every end-of-run warning it prints (an output style that keeps the Architect core
# inactive, modules without their layer) to this file, so the staging, drift check and restart notice below
# cannot bury them: they are repeated as this script's own final output (print_end_warnings).
WARNINGS_FILE="$(mktemp)"
export AGENT_CORE_WARNINGS_FILE="$WARNINGS_FILE"
# Every untracked sync path there is now, ignored ones included: none of them is the vendoring's to commit,
# even when the ignore rules it writes no longer cover it.
BEFORE_LIST="$(mktemp)"
git ls-files -z --others -- "${SYNC_PATHSPEC[@]}" | tr '\0' '\n' | LC_ALL=C sort >"$BEFORE_LIST"
JOURNAL="$(mktemp)"
# Stale stat data would make an untouched file read as one the vendoring changed.
git update-index -q --refresh >/dev/null || true
VENDOR_HEAD="$(git rev-parse --verify --quiet 'HEAD^{commit}' || true)"
VENDORING=1
[ -z "${AGENT_CORE_VENDOR_MARK:-}" ] || : >"$AGENT_CORE_VENDOR_MARK"
BOOTSTRAP_RC=0
AGENT_CORE_WRITTEN_FILE="$JOURNAL" bash "$BOOTSTRAP" "${BOOTSTRAP_ARGS[@]}" || BOOTSTRAP_RC=$?
take_snapshot
[ "$BOOTSTRAP_RC" = 0 ] || exit "$BOOTSTRAP_RC"
if [ -n "$CONFLICTS" ]; then
  echo "ERROR: these paths were changed by someone else while the sync wrote them; nothing was committed:" >&2
  printf '%s\n' "$CONFLICTS" | sed 's/^/         /' >&2
  echo "       Keep your change elsewhere, then run the sync again." >&2
  exit 1
fi
if [ -n "$FOREIGN" ]; then
  echo "Left as they are and not committed, changed while the sync ran but not by it:"
  printf '%s\n' "$FOREIGN" | sed 's/^/  /'
fi

# --- 4. Stage, THEN self-check with the vendored drift guard --------------
# Staged FIRST, deliberately (Task #405) — see this script's own header,
# step 4, for the full "what does this check actually verify" decision: this
# checks the tree AS IT WILL BE COMMITTED (the staged index), never the raw
# post-bootstrap working tree. instructions-drift.sh enumerates the vendored
# set via `git ls-files`, which only ever sees TRACKED paths — a target
# already vendored at a previous tag that gains even one brand-new file at
# this one is untracked at this exact point unless staged first, and the
# guard fails a false "file-list drift" on every single such release. Only
# what the vendoring wrote is staged: the tracked files it changed or removed
# (never a submodule; diff-files also names a file only rewritten with other
# line endings, so that its index entry is refreshed) and the files that did
# not exist before it ran.
# The commit goes to whatever is checked out, and no branch but the bump branch may move.
if [ "$(git symbolic-ref --quiet HEAD || true)" != "refs/heads/$BRANCH" ]; then
  echo "ERROR: $BRANCH is no longer checked out: someone switched while the sync ran; nothing was committed." >&2
  exit 1
fi
# Listed first: inside a here-string a failed listing would be lost.
CHANGED_NOW="$(changed_paths --exclude-standard)"
# '|| true' on grep alone: a failed update-index must end the run, or the commit would be incomplete.
{ grep -xF -f <(printf '%s\n' "$OURS") <<<"$CHANGED_NOW" || true; } \
  | tr '\n' '\0' | git update-index --add --remove -z --stdin

DRIFT_GUARD="$TARGET/.claude/tooling/instructions-drift.sh"
if [ -f "$DRIFT_GUARD" ]; then
  echo "== self-check: running the vendored drift guard in $TARGET =="
  if ! ( cd "$TARGET" && sh .claude/tooling/instructions-drift.sh ); then
    echo "ERROR: the drift self-check failed after vendoring — nothing was committed." >&2
    echo "       A file listed above as unexpected is usually a consumer-local addition under a vendored" >&2
    echo "       path: move it out of there in your own branch, then re-run." >&2
    exit 1
  fi
fi

# --- 5. Commit (the tree already staged by step 4 above) -------------------
CHANGED_FILES=""
if git -C "$TARGET" diff --cached --quiet; then
  echo "Already in sync with agent-core@$TAG — nothing to commit (branch $BRANCH)."
  if [ "$REPORT_MODE" = 0 ]; then
    print_end_warnings
    exit 0
  fi
else

# The staged set IS the sync (clean tree before bootstrap.sh, see above), so
# it names exactly the files this sync changed; read before the commit empties
# the index. Drives the restart notice at the very end (report mode replaces it).
CHANGED_FILES="$(git -C "$TARGET" diff --cached --name-only)"

# Someone's own 'git add' during the run would ride along in the sync commit.
STAGED_BY_OTHERS="$(git diff --cached --name-only --no-renames --ignore-submodules=all \
  | { grep -vxF -f <(printf '%s\n' "$OURS") || true; })"
if [ -n "$STAGED_BY_OTHERS" ]; then
  echo "ERROR: these paths were staged by someone else while the sync ran; nothing was committed:" >&2
  printf '%s\n' "$STAGED_BY_OTHERS" | sed 's/^/         /' >&2
  exit 1
fi

# Only reached once there is something to commit, so the already-up-to-date
# path above stays exactly as silent as it was before this step existed.
MSG_FILE="$(mktemp)"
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
fi

# What merging the branch into REPORT_BASE would change (git < 2.38 has no
# 'merge-tree --write-tree': then the branch's own changes that differ there).
merged_changes() {
  local out rc=0 own file
  out="$(git -C "$TARGET" merge-tree --write-tree "$REPORT_BASE" HEAD 2>/dev/null)" || rc=$?
  if [ "$rc" -le 1 ]; then
    git -C "$TARGET" diff --name-only "$REPORT_BASE" "${out%%$'\n'*}"
    return
  fi
  own="$(git -C "$TARGET" diff --name-only "$REPORT_BASE...HEAD")"
  while IFS= read -r file; do
    [ -n "$file" ] || continue
    git -C "$TARGET" diff --quiet "$REPORT_BASE" HEAD -- "$file" || printf '%s\n' "$file"
  done <<<"$own"
}
[ -z "$REPORT_BASE" ] || CHANGED_FILES="$(merged_changes)"

# --- 6. Adoption notes (informational only, see this script's header) -----
# Deliberately AFTER the commit above: a delimiter collision in a note file
# must not hold an already-committed, already-validated vendoring result
# hostage. See collect_adoption_notes()'s own comment for the collision path.
collect_adoption_notes

echo "No push and no merge request were created — that is the entry point's job."

# --- 7. Restart notice (last, so it is the final thing an operator reads) ---
print_restart_notice "$CHANGED_FILES"

# --- 8. End-of-run warnings (truly last: the one thing a consumer must not miss) ---
print_end_warnings
