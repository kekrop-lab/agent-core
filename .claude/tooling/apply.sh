#!/usr/bin/env bash
# VENDORED from agent-core@v2.45.0 — do not edit here; open a task in agent-core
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
#   2. Switches the TARGET repo to branch `chore/agent-core-<tag>` (created off
#      the current HEAD if absent).
#   3. Delegates the actual vendoring to agent-core's own bootstrap.sh — this
#      script never re-implements the copy/hash/manifest logic, and never
#      duplicates the CI/settings.json wiring bootstrap.sh performs for the
#      `tooling` layer.
#   4. Stages the result (`git add -A`) and THEN verifies it with the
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
#      defined below. Nothing is printed — not even the markers — when there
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

# The dropped-layer refusal applies to the AGENT_CORE_LAYERS route only: an
# explicit --layers may drop a layer by its documented contract.
if [ "$LAYERS_FROM_ENV" = 1 ]; then
  CURRENT_LAYERS=""
  if [ -f "$MANIFEST" ]; then
    CURRENT_LAYERS="$(awk '/^#[[:space:]]*layers:/ { sub(/^#[[:space:]]*layers:[[:space:]]*/, ""); print; exit }' "$MANIFEST" | tr -d '[:space:]')"
  fi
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
  if [ -f "$MANIFEST" ]; then
    LAYERS="$(awk '/^#[[:space:]]*layers:/ { sub(/^#[[:space:]]*layers:[[:space:]]*/, ""); print; exit }' "$MANIFEST" | tr -d '\r')"
  fi
  if [ -z "$LAYERS" ]; then
    echo "ERROR: --layers is required on a first run (no layer set recorded in $MANIFEST)" >&2
    exit 1
  fi
  echo "Layer set read from the existing manifest: $LAYERS"
fi

PREVIOUS_TAG=""
if [ -f "$MANIFEST" ]; then
  PREVIOUS_TAG="$(awk '/^#[[:space:]]*tag:/ { sub(/^#[[:space:]]*tag:[[:space:]]*/, ""); print; exit }' "$MANIFEST" | tr -d '\r')"
fi

# --- Adoption notes for the range being applied ---------------------------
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
  [ -n "$PREVIOUS_TAG" ] || return 0
  [ "$PREVIOUS_TAG" != "$TAG" ] || return 0

  local dir="$SOURCE_REPO/adoption"
  local file version found=0
  local versions=()

  if [ -d "$dir" ]; then
    for file in "$dir"/v*.md; do
      [ -e "$file" ] || continue
      version="$(basename "$file" .md)"
      if version_gt "$version" "$PREVIOUS_TAG" && version_le "$version" "$TAG"; then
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
      echo "Adoption notes for ($PREVIOUS_TAG, $TAG] OMITTED: $dir/$version.md contains" \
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
    echo "No adoption notes in ($PREVIOUS_TAG, $TAG]."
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
# bootstrap.sh appends every end-of-run warning it prints (an output style that keeps the Architect core
# inactive, modules without their layer) to this file, so the staging, drift check and restart notice below
# cannot bury them: they are repeated as this script's own final output (print_end_warnings).
WARNINGS_FILE="$(mktemp)"
export AGENT_CORE_WARNINGS_FILE="$WARNINGS_FILE"
print_end_warnings() {
  [ -s "$WARNINGS_FILE" ] || { rm -f "$WARNINGS_FILE"; return 0; }
  echo
  echo "=== agent-core warnings (repeated from the vendoring step above) ==="
  cat "$WARNINGS_FILE"
  echo "=== end agent-core warnings ==="
  rm -f "$WARNINGS_FILE"
}
# The ONE exit trap of this script (a later trap would replace it): on any exit, a failure included, show the
# warnings collected so far (print_end_warnings is a no-op once they were printed) and remove both temp files.
cleanup_on_exit() {
  local rc=$?
  print_end_warnings || true
  rm -f "$WARNINGS_FILE" "${MSG_FILE:-}"
  return "$rc"
}
trap cleanup_on_exit EXIT
bash "$BOOTSTRAP" "${BOOTSTRAP_ARGS[@]}"

# --- 4. Stage, THEN self-check with the vendored drift guard --------------
# Staged FIRST, deliberately (Task #405) — see this script's own header,
# step 4, for the full "what does this check actually verify" decision: this
# checks the tree AS IT WILL BE COMMITTED (the staged index), never the raw
# post-bootstrap working tree. instructions-drift.sh enumerates the vendored
# set via `git ls-files`, which only ever sees TRACKED paths — a target
# already vendored at a previous tag that gains even one brand-new file at
# this one is untracked at this exact point unless staged first, and the
# guard fails a false "file-list drift" on every single such release. The
# tree was clean before bootstrap.sh ran (checked above), so everything
# staged here is the sync and nothing else.
git -C "$TARGET" add -A

DRIFT_GUARD="$TARGET/.claude/tooling/instructions-drift.sh"
if [ -f "$DRIFT_GUARD" ]; then
  echo "== self-check: running the vendored drift guard in $TARGET =="
  if ! ( cd "$TARGET" && sh .claude/tooling/instructions-drift.sh ); then
    # Be explicit about the state left behind: the vendored files are already
    # written AND staged (this script now stages before running this check,
    # Task #405), and the branch is already created, so the operator is
    # looking at a dirty-but-staged tree that this script will NOT commit.
    echo "ERROR: the drift self-check failed after vendoring — nothing was committed." >&2
    echo "       $TARGET is left with the new files on branch $BRANCH (dirty tree)." >&2
    echo "       Every changed/new file is already STAGED in the index, not just" >&2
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

# --- 5. Commit (the tree already staged by step 4 above) -------------------
if git -C "$TARGET" diff --cached --quiet; then
  echo "Already in sync with agent-core@$TAG — nothing to commit (branch $BRANCH)."
  print_end_warnings
  exit 0
fi

# The staged set IS the sync (clean tree before bootstrap.sh, see above), so
# it names exactly the files this sync changed; read before the commit empties
# the index. Drives the restart notice at the very end.
CHANGED_FILES="$(git -C "$TARGET" diff --cached --name-only)"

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
