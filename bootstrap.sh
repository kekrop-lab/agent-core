#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# agent-core bootstrap — initializes (or re-syncs) a consumer repository's
# vendored instructions from THIS repository at a pinned tag.
#
# It does three things, in order:
#   1. Reads the given layers (e.g. "core", "stack/java") from the pinned tag
#      via `git show <tag>:<path>` — it never checks out the tag as a working
#      tree, so it is safe to run from any branch of this repo, including a
#      dirty one.
#   2. Copies every file of the selected layers to its mapped destination
#      under <target>/.claude/, stamping it with the VENDORED header (tag
#      substituted). Destination mapping (fixed, not configurable):
#        core/manifesto.md        -> .claude/manifesto.md
#        core/field-notes.md      -> .claude/field-notes.md
#        core/skills/<role>/SKILL.md -> .claude/skills/<role>/SKILL.md
#        core/agents/<role>.md    -> .claude/agents/<role>.md
#        stack/<name>/*           -> .claude/stack/<name>/*
#        tooling/*                -> .claude/tooling/*
#        tooling/commands/*       -> .claude/commands/*
#      (the "core/" prefix is stripped away — its content lands directly
#      under .claude/ — while every other layer KEEPS its prefix, so its
#      content lands one level deeper, under .claude/stack/<name>/ or
#      .claude/tooling/. This asymmetry is the recorded destination mapping,
#      not a bug: it is what makes .claude/skills/… and .claude/agents/… read
#      naturally while still letting .claude/stack/ hold more than one stack
#      side by side, and .claude/tooling/ hold the executable layer. One more
#      carve-out on top of that: `tooling/commands/*` is the one tooling
#      subpath that does NOT keep the `tooling/` prefix — Claude Code only
#      discovers slash commands at the fixed path `.claude/commands/*.md`, a
#      product constraint, not a project choice, so a command file lands
#      there directly instead of under `.claude/tooling/commands/`.)
#      The VENDORED header is written in the target file's own comment syntax
#      ('#' for shell, '//' for JS, HTML comment for markdown) and goes after
#      a shebang or a markdown frontmatter block when there is one — a
#      vendored script must stay executable. One carve-out: `.txt` hook
#      payloads (e.g. tooling/hooks/architect-default.txt) get NO header at
#      all — that content is read verbatim into a live session (a
#      SessionStart hook's stdout), so any header text would leak into the
#      visible transcript, and there is no comment syntax for plain text that
#      stays invisible there. Nothing is lost: the file is still hashed as-is
#      into the manifest below and still tracked by the drift guard; the
#      header was informational only. The executable bit itself is
#      carried both ways: a filesystem `chmod +x` (for a `core.filemode=true`
#      checkout) AND, when <target> is a git working tree, an explicit
#      `git add --chmod=+x` IN THE GIT INDEX (for a `core.filemode=false`
#      checkout — the default on a Windows clone — where git ignores the
#      on-disk bit entirely and a later `git add` would otherwise stage the
#      file as non-executable regardless of the chmod).
#   3. Computes the sha256 of every vendored file AS IT LIES ON DISK (header
#      included) and (re)writes <target>/.claude/instructions.yml: a
#      sha256sum(1)-compatible manifest (`sha256sum -c --strict` verifies it
#      directly — no yq/python needed anywhere, including in CI) plus a
#      `#`-comment header carrying the source repo, the pinned tag and the
#      layer set. `#`-prefixed lines are ignored by sha256sum -c, so the same
#      file both documents the pin AND is the machine-checkable manifest.
#   4. When the `tooling` layer is part of the selection, idempotently wires it
#      into the consumer: an agent-core MANAGED BLOCK in <target>/.gitlab-ci.yml
#      carrying the instructions-drift job AND the sync-instructions job (the
#      manual "sync button" — clones agent-core at a resolved tag and runs
#      that clone's tooling/apply.sh, then pushes the result and opens a
#      bump-MR; see tooling/sync-instructions.sh for the full contract), plus
#      the two hook entries in <target>/.claude/settings.json pointing at the
#      vendored .claude/tooling/hooks/ scripts. All of this is marker-delimited
#      / key-scoped: a re-run replaces only what this script wrote and never
#      touches user content, and a re-run with no changes rewrites nothing at
#      all (a byte-identical no-op). Nothing is ever fetched at CI time by
#      instructions-drift — the single pin stays the manifest; a GitLab
#      `include: project: ... ref:` (a second, independently drifting pin) is
#      deliberately NOT emitted. (sync-instructions is the one deliberate
#      exception: pressing that manual button does fetch agent-core over the
#      network, by design — that is the whole point of the button.)
#   5. Seeds the three PROJECT-OWNED files of the two vendored seams —
#      <target>/.claude/workflow_overrides.md,
#      <target>/.claude/project_params.md and
#      <target>/.claude/module-lifecycle_overrides.md — from their
#      just-vendored templates, but ONLY when they do not already exist. They
#      are the project-side halves of the workflow seam (vendored half:
#      .claude/workflow.md) and of the module-lifecycle seam (vendored half:
#      .claude/module-lifecycle.md), so: never overwritten (a re-sync must not
#      clobber a consumer's filled parameters or its recorded deviations from
#      either model), never listed in instructions.yml, and therefore
#      deliberately OUTSIDE the drift guard — a consumer editing them must not
#      turn its own pipeline red. Seeding is what makes onboarding "one command
#      and a working methodology": after a first run the consumer already has
#      the methodology and the module-lifecycle model plus their filled
#      "no deviations" overrides, and the only file left to answer is the
#      parameters one.
#
# This script itself is NOT vendored into a consumer: it is the low-level
# vendoring engine and stays here in agent-core. What a consumer invokes is
# `tooling/apply.sh` (from the vendorable `tooling` layer), run out of a fresh
# clone of this repository AT THE TAG BEING APPLIED — the trampoline contract —
# and that script delegates the actual work back to this one. So the mechanics
# a consumer runs always come from the tag it is applying, never from `master`
# and never from a stale copy sitting in the consumer.
#
# Usage:
#   bootstrap.sh --target <consumer-repo-path> --layers <layer1,layer2,...> \
#                --tag <tag> [--source <agent-core-repo-path>] \
#                [--source-url <url>]
#
#   --target   Path to the consumer repository's working copy (its .claude/
#              directory is created/updated in place).
#   --layers   Comma-separated layer list, e.g. "core,tooling,stack/java". Each
#              name is a top-level (or one-level-nested, for stack/<name>)
#              directory of this repository. REQUIRED on a first run; on a
#              re-sync it may be omitted, in which case it is read back from
#              the target's existing .claude/instructions.yml `# layers:` line
#              (the manifest is the record of what a consumer has selected).
#              Passing it explicitly on a re-sync is how a layer is added or
#              dropped.
#   --tag      The pinned tag to vendor from, e.g. v1.0.0. Must exist in
#              --source's git history (checked with `git rev-parse`).
#   --source   Path to this agent-core repository's working copy. Defaults to
#              the directory containing this script (so `./bootstrap.sh ...`
#              run from a checkout just works). Used only to read the pinned
#              tag's file contents (`git show`/`git ls-tree`) — see --source-url
#              below for what is actually recorded in the manifest.
#   --source-url  The URL recorded on the instructions.yml `source:` line.
#              Defaults to this repository's canonical clean URL,
#              https://gitlab.com/kekrop-lab/agent-core/instructions.git .
#              Deliberately NOT derived from `git -C <source> remote get-url
#              origin`: an `origin` remote can carry a live embedded
#              credential, or (under an in-network CI rewrite) a host alias
#              that only resolves from inside a job container — neither
#              belongs in a file a consumer commits. Whatever ends up here —
#              the default or an explicit override — has any `user[:pass]@`
#              userinfo stripped before it is ever written (see below).
#
# Requires: bash, git, sha256sum, awk, sort, mktemp — all present on a stock
# Git-Bash (Windows) or any Linux box with git + coreutils. Plus `node` when
# the `tooling` layer is selected: the settings.json wiring is a JSON
# read-merge-write, which must not be attempted with sed/awk, and node is
# already a prerequisite of the session-hygiene hook that wiring installs.
# ---------------------------------------------------------------------------
set -euo pipefail

usage() {
  sed -n '/^# Usage:/,/^# Requires:/p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

TARGET=""
LAYERS=""
TAG=""
SOURCE_REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SOURCE_URL_ARG=""

while [ $# -gt 0 ]; do
  case "$1" in
    --target) TARGET="$2"; shift 2 ;;
    --layers) LAYERS="$2"; shift 2 ;;
    --tag) TAG="$2"; shift 2 ;;
    --source) SOURCE_REPO="$2"; shift 2 ;;
    --source-url) SOURCE_URL_ARG="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "ERROR: unknown argument: $1" >&2; usage >&2; exit 1 ;;
  esac
done

[ -n "$TARGET" ] || { echo "ERROR: --target is required" >&2; exit 1; }
[ -n "$TAG" ]    || { echo "ERROR: --tag is required" >&2; exit 1; }
[ -d "$TARGET" ] || { echo "ERROR: target repo not found: $TARGET" >&2; exit 1; }
[ -d "$SOURCE_REPO/.git" ] || { echo "ERROR: --source is not a git repo: $SOURCE_REPO" >&2; exit 1; }

# Whether $TARGET is itself a git working tree. Used below to also set the
# executable bit IN THE GIT INDEX for vendored files that need it (a
# `core.filemode=false` checkout — the default on a Windows clone — silently
# ignores the filesystem `chmod +x` when anything later stages the file, so
# the bit never reaches the index unless it is set there explicitly). This
# never turns "no git target" into a hard error: a target that happens not to
# be a git repo just keeps the filesystem-only behavior this script always had.
TARGET_IS_GIT=0
git -C "$TARGET" rev-parse --is-inside-work-tree >/dev/null 2>&1 && TARGET_IS_GIT=1

MANIFEST_REL=".claude/instructions.yml"
MANIFEST_ABS="$TARGET/$MANIFEST_REL"

# --layers is optional on a re-sync: the manifest already records which layers
# this consumer selected, and re-deriving it from there is what lets a
# trampoline call this with nothing but --target and --tag.
if [ -z "$LAYERS" ] && [ -f "$MANIFEST_ABS" ]; then
  LAYERS="$(awk '/^#[[:space:]]*layers:/ { sub(/^#[[:space:]]*layers:[[:space:]]*/, ""); print; exit }' "$MANIFEST_ABS")"
  [ -n "$LAYERS" ] && echo "Layer set read from $MANIFEST_REL: $LAYERS"
fi
[ -n "$LAYERS" ] || { echo "ERROR: --layers is required (no layer set recorded in $MANIFEST_ABS)" >&2; exit 1; }

# `node` is a PRECONDITION of the tooling layer (the settings.json merge), so
# it is checked here — before the first byte is written into the target. A
# check inside the wiring step would fire only after the layers, the manifest
# and .gitlab-ci.yml had already been rewritten, leaving the consumer
# half-wired (and, under tooling/apply.sh, with a dirty tree on a fresh
# branch and no commit).
CI_BEGIN="# >>> agent-core managed block (bootstrap.sh) — do not edit inside >>>"
CI_END="# <<< agent-core managed block (bootstrap.sh) <<<"

# The consumer's .gitlab-ci.yml minus the agent-core managed block, written to
# $2. Marker matching strips a trailing CR on both sides: a consumer whose file
# is stored with CRLF is entirely normal, and on a Linux runner an exact-string
# comparison would miss the script's OWN markers — leaving the old block in
# place and appending a second one on every sync.
ci_strip_managed_block() {
  local ci_abs="$1" out="$2"
  if [ -f "$ci_abs" ]; then
    awk -v b="$CI_BEGIN" -v e="$CI_END" '
      { line = $0; sub(/\r$/, "", line) }
      line == b { skip = 1; next }
      line == e { skip = 0; next }
      !skip     { print }
    ' "$ci_abs" > "$out"
  else
    : > "$out"
  fi
}

# Everything the `tooling` layer needs from the environment and from the target
# is verified HERE — before the first byte is written into the consumer. A check
# that fires later (from inside the wiring step) leaves a half-wired repo behind:
# layers and manifest rewritten, .gitlab-ci.yml already touched, and under
# tooling/apply.sh a dirty tree on a freshly created branch with no commit.
preflight_tooling() {
  local ci_abs="$TARGET/.gitlab-ci.yml" remainder

  command -v node >/dev/null 2>&1 || {
    echo "ERROR: node is required to wire .claude/settings.json (the tooling layer's hooks)" >&2
    echo "       install node, or run without the 'tooling' layer." >&2
    exit 1
  }

  if [ -f "$ci_abs" ]; then
    # Refuse to guess if the block was half-deleted: with a begin marker and no
    # end marker, stripping "the block" would eat the rest of the file.
    if tr -d '\r' < "$ci_abs" | grep -Fxq "$CI_BEGIN" \
       && ! tr -d '\r' < "$ci_abs" | grep -Fxq "$CI_END"; then
      echo "ERROR: $ci_abs has the agent-core begin marker but no end marker;" >&2
      echo "       restore or remove the block by hand, then re-run." >&2
      exit 1
    fi

    # A job of the same name OUTSIDE the managed block is a hard stop, not
    # something to merge or to quietly override. GitLab accepts a duplicated
    # top-level job name without any error or warning and simply keeps the LAST
    # definition — so, the block being appended last, this sync would silently
    # delete the consumer's own job (its `rules:`, its image and all) while the
    # file still visibly contains both. Every consumer predating the tooling
    # layer (or predating the sync-instructions job within it) may have such a
    # job; removing/renaming it is part of that consumer's bump, and the sync
    # must never decide it on the consumer's behalf. Checked for both managed
    # job names, not just instructions-drift.
    remainder="$(mktemp)"
    ci_strip_managed_block "$ci_abs" "$remainder"
    for job in instructions-drift sync-instructions; do
      if tr -d '\r' < "$remainder" | grep -qE "^${job}:"; then
        rm -f "$remainder"
        echo "ERROR: $ci_abs already defines its own '$job' job outside the" >&2
        echo "       agent-core managed block. GitLab would silently keep only one of the two" >&2
        echo "       definitions, so this sync refuses to guess and has written nothing." >&2
        echo "       Remove (or rename) the consumer's own job — the managed block replaces it" >&2
        echo "       with a vendored .claude/tooling/ script — and re-run." >&2
        exit 1
      fi
    done
    rm -f "$remainder"
  fi
}

case ",$LAYERS," in
  *,tooling,*) preflight_tooling ;;
esac

git -C "$SOURCE_REPO" rev-parse "$TAG" >/dev/null 2>&1 \
  || { echo "ERROR: tag '$TAG' not found in $SOURCE_REPO" >&2; exit 1; }

# Preflight: EVERY selected layer must exist (and be non-empty) at the pinned
# tag BEFORE the first byte is written into the target — same "has written
# nothing yet" discipline as preflight_tooling() above. Checked inside the copy
# loop instead, a failure on the second layer would fire only after the first
# layer had already been rewritten at the (possibly mistyped) tag, leaving the
# consumer with mixed-tag content and a manifest that no longer matches
# anything.
IFS=',' read -r -a LAYER_ARR <<< "$LAYERS"
for LAYER in "${LAYER_ARR[@]}"; do
  [ -n "$LAYER" ] || continue
  if ! git -C "$SOURCE_REPO" ls-tree -r --name-only "$TAG" -- "$LAYER" | grep -q .; then
    echo "ERROR: layer '$LAYER' is empty (or does not exist) at tag $TAG — nothing has been written" >&2
    exit 1
  fi
done

# Deliberately NOT `git -C "$SOURCE_REPO" remote get-url origin`: an `origin`
# remote can carry embedded credentials or a rewritten in-network host alias,
# and that must never reach a file a consumer commits. The manifest must
# record the canonical clean URL unless the caller explicitly overrides it
# with --source-url.
CANONICAL_SOURCE_URL="https://gitlab.com/kekrop-lab/agent-core/instructions.git"
SOURCE_URL="${SOURCE_URL_ARG:-$CANONICAL_SOURCE_URL}"

# Defense in depth: strip any `user[:pass]@` userinfo from whatever ended up
# in $SOURCE_URL — the default is already clean, but an explicit
# --source-url override should never be trusted blindly either.
SOURCE_URL="$(printf '%s' "$SOURCE_URL" | sed -E 's#^([a-zA-Z][a-zA-Z0-9+.-]*://)[^/@]*@#\1#')"
if printf '%s' "$SOURCE_URL" | grep -qE '^[a-zA-Z][a-zA-Z0-9+.-]*://[^/]*@'; then
  echo "ERROR: refusing to write a source URL that still carries userinfo after sanitization: $SOURCE_URL" >&2
  exit 1
fi

mkdir -p "$TARGET/.claude"

HEADER_TEXT="VENDORED from agent-core@$TAG — do not edit here; open a task in agent-core"

# The header must be a COMMENT in the target file's own language: an HTML
# comment pasted on top of a shell script or a .cjs hook would be a syntax
# error the moment CI or a Claude Code hook executes it. `.txt` hook payloads
# are the one exception: they carry no comment syntax that stays invisible
# when read verbatim into a live session's stdout (see the header comment at
# the top of this script), so header_for() deliberately returns an EMPTY
# string for them rather than inventing one — the caller below skips stamping
# entirely on an empty result.
header_for() {
  case "$1" in
    *.sh|*.bash) printf '# %s' "$HEADER_TEXT" ;;
    *.js|*.cjs|*.mjs) printf '// %s' "$HEADER_TEXT" ;;
    *.txt) printf '' ;;
    *) printf '<!-- %s -->' "$HEADER_TEXT" ;;
  esac
}

TMP_FILES="$(mktemp)"
trap 'rm -f "$TMP_FILES" "$TMP_FILES.layer" "$TMP_FILES.hashes" "$TMP_FILES.old" "$TMP_FILES.new" "$TMP_FILES.stale"' EXIT

# The file list recorded by the PREVIOUS sync (empty on a first run). After
# vendoring, anything listed here that the new set no longer contains is a file
# THIS script wrote at an older tag and that the layer has since dropped or
# renamed; it is removed below. Without that, a removed file survives on disk,
# vanishes from the manifest, and the very next drift check fails on a file the
# consumer never touched.
if [ -f "$MANIFEST_ABS" ]; then
  awk '!/^#/ && NF >= 2 { print $2 }' "$MANIFEST_ABS" | sort > "$TMP_FILES.old"
else
  : > "$TMP_FILES.old"
fi

for LAYER in "${LAYER_ARR[@]}"; do
  [ -n "$LAYER" ] || continue

  # Every file that exists under $LAYER/ at the pinned tag. Non-emptiness of
  # every selected layer was already validated by the preflight above, before
  # anything was written.
  git -C "$SOURCE_REPO" ls-tree -r --name-only "$TAG" -- "$LAYER" > "$TMP_FILES.layer"

  while IFS= read -r SRC_PATH; do
    # Destination mapping (see the header comment above): the "core/" layer
    # prefix is stripped; tooling/commands/* is the one path that ALSO drops
    # its layer prefix, landing at the fixed .claude/commands/ Claude Code
    # itself requires for slash-command discovery; every other layer (e.g.
    # stack/<name>, the rest of tooling/) keeps its full path under .claude/.
    case "$SRC_PATH" in
      core/*) DEST_REL=".claude/${SRC_PATH#core/}" ;;
      tooling/commands/*) DEST_REL=".claude/commands/${SRC_PATH#tooling/commands/}" ;;
      *) DEST_REL=".claude/$SRC_PATH" ;;
    esac
    DEST_ABS="$TARGET/$DEST_REL"
    mkdir -p "$(dirname "$DEST_ABS")"

    RAW_TMP="$(mktemp)"
    git -C "$SOURCE_REPO" show "$TAG:$SRC_PATH" > "$RAW_TMP"
    HEADER="$(header_for "$SRC_PATH")"

    if [ -z "$HEADER" ]; then
      # header_for() returned nothing (currently: .txt hook payloads) —
      # deliver the file byte-for-byte, no stamping of any kind.
      cat "$RAW_TMP" > "$DEST_ABS"
    elif head -n1 "$RAW_TMP" | grep -q '^---$'; then
      # Frontmatter file (SKILL.md / agents/<role>.md): the header goes
      # immediately AFTER the closing '---' — frontmatter must stay first or
      # the skill/agent loaders break.
      awk -v header="$HEADER" '
        NR == 1 { print; in_fm = 1; next }
        in_fm && /^---$/ { print; print header; in_fm = 0; next }
        { print }
      ' "$RAW_TMP" > "$DEST_ABS"
    elif head -n1 "$RAW_TMP" | grep -q '^#!'; then
      # Executable (tooling/*.sh, tooling/hooks/*.cjs): the shebang MUST stay
      # on line 1, so the header goes on line 2.
      awk -v header="$HEADER" '
        NR == 1 { print; print header; next }
        { print }
      ' "$RAW_TMP" > "$DEST_ABS"
    else
      { printf '%s\n' "$HEADER"; cat "$RAW_TMP"; } > "$DEST_ABS"
    fi
    # Carry the source file's executable bit across (the drift guard and the
    # hooks are run as scripts in the consumer). The filesystem chmod alone is
    # not enough on a `core.filemode=false` checkout (the default on a
    # Windows clone): git ignores the on-disk executable bit entirely there,
    # so any later `git add`/`git add -A` (e.g. tooling/apply.sh's commit
    # step) would stage this file as 100644 regardless of the chmod. Set the
    # bit explicitly IN THE GIT INDEX too, sourced from the tag's own
    # `git ls-tree` mode — never a hardcoded file list — so it survives that
    # later staging. `git add --chmod=+x` stages content+mode together and,
    # once set, the mode is index-authoritative under `core.filemode=false`:
    # a subsequent content-only `git add -A` does not reset it back to 644.
    # On a `core.filemode=true` (Linux) checkout the RESULTING mode is the
    # same 100755 the filesystem chmod above would already have produced on
    # its own, so there is no mode conflict there. That is not the same as a
    # no-op, though — unlike the true no-ops elsewhere in this script (see
    # step 4's header), this call stages this file's content+mode into the
    # TARGET's git index on every platform, Linux included, which it did not
    # do before. That side effect is deliberate (it is what makes the mode
    # survive tooling/apply.sh's later `git add -A` commit step), but real:
    # see that script's drift-self-check-failure recovery hint for what it
    # means for a target left with only a partial sync.
    if git -C "$SOURCE_REPO" ls-tree "$TAG" -- "$SRC_PATH" | grep -q '^100755'; then
      chmod +x "$DEST_ABS"
      [ "$TARGET_IS_GIT" -eq 1 ] && git -C "$TARGET" add --chmod=+x -- "$DEST_REL"
    fi
    rm -f "$RAW_TMP"

    # Hash via a relative path with the target repo as cwd (not the absolute
    # $DEST_ABS): on Windows an absolute path mixes '\' and '/' separators,
    # which GNU sha256sum treats as "filename needs escaping" and prefixes the
    # digest with a stray backslash. cd'ing in keeps the hashed path identical
    # to $DEST_REL — the exact string stored in the manifest.
    HASH="$(cd "$TARGET" && sha256sum "$DEST_REL" | awk '{ print $1 }')"
    printf '%s  %s\n' "$HASH" "$DEST_REL" >> "$TMP_FILES.hashes"
  done < "$TMP_FILES.layer"

  rm -f "$TMP_FILES.layer"
done

# Prune files the previous sync vendored and this one no longer does. The
# candidate set is EXACTLY the previous manifest's path list — never a walk of
# .claude/ — so a consumer's own files (AGENTS.md, agent_config.md, hooks it
# added itself) can never be caught by this, even by accident. The extra
# `.claude/` guard below is belt-and-braces against a hand-mangled manifest.
awk '{ print $2 }' "$TMP_FILES.hashes" | sort > "$TMP_FILES.new"
comm -23 "$TMP_FILES.old" "$TMP_FILES.new" > "$TMP_FILES.stale"
while IFS= read -r STALE_REL; do
  [ -n "$STALE_REL" ] || continue
  case "$STALE_REL" in
    .claude/*) ;;
    *)
      echo "WARNING: manifest path outside .claude/ not removed: $STALE_REL" >&2
      continue
      ;;
  esac
  if [ -f "$TARGET/$STALE_REL" ]; then
    rm -f "$TARGET/$STALE_REL"
    echo "Removed stale vendored file (no longer part of [$LAYERS] at $TAG): $STALE_REL"
    # Drop the directory too if the removal emptied it (e.g. a dropped
    # stack/<name> layer); rmdir refuses on a non-empty directory, so this can
    # never take anything else with it.
    rmdir -p "$(dirname "$TARGET/$STALE_REL")" 2>/dev/null || true
  fi
done < "$TMP_FILES.stale"

{
  echo "# instructions.yml — vendoring manifest (generated by agent-core bootstrap.sh)"
  echo "#"
  echo "# This file is a sha256sum(1)-compatible checksum manifest: '#'-prefixed lines"
  echo "# are comments (ignored by sha256sum -c); every other line is"
  echo "# '<sha256>  <path-relative-to-repo-root>', the hash of the file AS IT LIES ON"
  echo "# DISK (VENDORED header included). Recompute and compare with:"
  echo "#   sha256sum -c --strict .claude/instructions.yml   (run from the repo root)"
  echo "#"
  echo "# source: $SOURCE_URL"
  echo "# tag: $TAG"
  echo "# layers: $LAYERS"
  echo "#"
  echo "# Do not hand-edit this file — re-run bootstrap.sh to regenerate it."
  sort -k2 "$TMP_FILES.hashes"
} > "$MANIFEST_ABS"
rm -f "$TMP_FILES.hashes"

echo "Vendored layers [$LAYERS] from $SOURCE_URL@$TAG into $TARGET/.claude/"
echo "Manifest written: $MANIFEST_REL"

# ---------------------------------------------------------------------------
# Step 4 — consumer wiring for the `tooling` layer.
#
# Vendoring the tooling files is only half the job: the drift guard has to be
# CALLED by the consumer's pipeline and the hooks have to be REGISTERED in its
# settings.json. Both are done here, idempotently, so onboarding is one command
# and a re-sync never asks the consumer to hand-edit anything.
#
# Both writers follow the same discipline: they own a clearly delimited region
# (a marker-delimited block in .gitlab-ci.yml, two specific hook entries in
# settings.json), replace exactly that region, leave everything else untouched,
# and rewrite the file only when the result actually differs — so a re-run at
# the same tag is a byte-identical no-op.
# ---------------------------------------------------------------------------

# Pick the stage the managed job runs in, given the consumer's own file:
#   * a `stages:` list that contains `verify` (or `test`)  -> that stage;
#   * some other `stages:` list                            -> its first stage;
#   * no `stages:` key at all                              -> `test`, which is
#     part of GitLab's default stage list, so the job is valid as-is;
#   * no consumer content at all (we are creating the file) -> `verify`, and
#     the managed block declares that stage itself.
# Deterministic in every branch: the same input file always yields the same
# block, which is what makes the re-run a no-op.
detect_ci_stage() {
  local remainder="$1" stages
  stages="$(awk '
    # Strip a trailing CR first (a CRLF-stored consumer file read on a Linux
    # runner), so stage names never come back as "build\r".
    { sub(/\r$/, "") }
    /^stages:[[:space:]]*\[/ {
      line = $0
      sub(/^stages:[[:space:]]*\[/, "", line)
      sub(/\].*$/, "", line)
      n = split(line, a, ",")
      for (i = 1; i <= n; i++) { gsub(/[ \t"\047]/, "", a[i]); if (a[i] != "") print a[i] }
      exit
    }
    /^stages:[[:space:]]*$/ { inb = 1; next }
    inb && /^[[:space:]]*#/ { next }
    inb && /^[[:space:]]*-/ {
      s = $0
      sub(/^[[:space:]]*-[[:space:]]*/, "", s)
      sub(/#.*$/, "", s)
      gsub(/[ \t"\047]/, "", s)
      if (s != "") print s
      next
    }
    inb && /^[^[:space:]]/ { inb = 0 }
  ' "$remainder")"

  if [ -z "$stages" ]; then
    echo "test"
  elif printf '%s\n' "$stages" | grep -qx 'verify'; then
    echo "verify"
  elif printf '%s\n' "$stages" | grep -qx 'test'; then
    echo "test"
  else
    printf '%s\n' "$stages" | head -n1
  fi
}

wire_gitlab_ci() {
  local ci_abs="$TARGET/.gitlab-ci.yml"
  local remainder new_file has_content stage emit_stages
  remainder="$(mktemp)"
  new_file="$(mktemp)"

  # Marker consistency and a colliding consumer job were already validated by
  # preflight_tooling(), before anything was written into the target.
  ci_strip_managed_block "$ci_abs" "$remainder"

  # Two separate questions. "Is there anything to keep?" decides whether the
  # consumer's own lines are re-emitted (a comments-only file is still the
  # consumer's file — never silently dropped). "Is there any real YAML?"
  # decides the stage: only a file with no jobs of its own may have `stages:`
  # declared by the managed block.
  if [ -s "$remainder" ]; then has_content=1; else has_content=0; fi

  if grep -qE '^[[:space:]]*[^[:space:]#]' "$remainder"; then
    emit_stages=0
    stage="$(detect_ci_stage "$remainder")"
  else
    emit_stages=1
    stage="verify"
  fi

  {
    if [ "$has_content" -eq 1 ]; then
      # Consumer content first, with trailing blank lines collapsed away so the
      # spacing before the block is identical on every run.
      awk '
        /^[[:space:]]*$/ { pending++; next }
        { while (pending > 0) { print ""; pending-- } print }
      ' "$remainder"
      echo ""
    fi
    echo "$CI_BEGIN"
    echo "# Regenerated by agent-core's bootstrap.sh on every sync of the \`tooling\`"
    echo "# layer (currently agent-core@$TAG). Anything written INSIDE this block is"
    echo "# lost on the next sync — keep your own jobs outside it."
    echo "#"
    echo "# instructions-drift runs the VENDORED drift guard and reads nothing but files"
    echo "# already in this repository: no network call to agent-core at CI time, and no"
    echo "# second pin (\`include: project: ... ref:\`) that could drift away from"
    echo "# .claude/instructions.yml — the manifest is the single pin."
    echo "#"
    echo "# sync-instructions is a manual (when: manual) button: press it to clone"
    echo "# agent-core at a resolved tag (the AGENT_CORE_TAG pipeline variable, else the"
    echo "# latest tag) and run THAT clone's tooling/apply.sh, then push the result branch"
    echo "# and open a bump-MR. This one DOES talk to the network — that is the point of"
    echo "# the button. Requires the masked group-level AGENT_CORE_SYNC_TOKEN CI/CD"
    echo "# variable (api + write_repository); see .claude/tooling/sync-instructions.sh"
    echo "# for the full contract."
    if [ "$emit_stages" -eq 1 ]; then
      echo ""
      echo "stages:"
      echo "  - $stage"
    fi
    echo ""
    echo "instructions-drift:"
    echo "  stage: $stage"
    echo "  image: alpine:3.20"
    echo "  script:"
    echo "    - apk add --no-cache coreutils diffutils >/dev/null"
    echo "    - sh .claude/tooling/instructions-drift.sh"
    echo ""
    echo "sync-instructions:"
    echo "  stage: $stage"
    echo "  image: alpine:3.20"
    echo "  when: manual"
    echo "  script:"
    echo "    - apk add --no-cache bash git coreutils diffutils nodejs curl >/dev/null"
    echo "    - bash .claude/tooling/sync-instructions.sh"
    echo "$CI_END"
  } > "$new_file"

  if [ -f "$ci_abs" ] && cmp -s "$new_file" "$ci_abs"; then
    echo "CI wiring: .gitlab-ci.yml already up to date (unchanged)"
  else
    cp "$new_file" "$ci_abs"
    echo "CI wiring: instructions-drift + sync-instructions jobs written to .gitlab-ci.yml (stage: $stage)"
  fi
  rm -f "$remainder" "$new_file"
}

wire_settings_json() {
  local settings_abs="$TARGET/.claude/settings.json"
  local merge_js
  # `node` was already verified as a precondition, before anything was written
  # into the target — see the check next to the layer resolution above.
  merge_js="$(mktemp)"
  # A JSON read-merge-write, done with a JSON parser rather than sed/awk: the
  # consumer's other settings (model, permissions, its own hooks) must survive
  # untouched. Identification is by SCRIPT FILENAME, not by full path, so an
  # older hand-copied wiring (.claude/hooks/...) is migrated to the vendored
  # .claude/tooling/hooks/... path instead of being duplicated.
  cat > "$merge_js" <<'NODE_EOF'
'use strict';
const fs = require('fs');
const file = process.argv[2];

const PRE_TOOL_USE = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/session-hygiene.cjs"',
  statusMessage: 'Session-hygiene guard (one session = one role)',
};
const SESSION_START = {
  type: 'command',
  shell: 'bash',
  command: 'cat "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/architect-default.txt"',
  statusMessage: 'Default interactive role: Architect',
};
const VERSION_CHECK = {
  type: 'command',
  shell: 'bash',
  command: 'node "$CLAUDE_PROJECT_DIR/.claude/tooling/hooks/version-check.cjs"',
  statusMessage: 'agent-core version check',
};

function group(hooks, key) {
  if (!Array.isArray(hooks[key])) hooks[key] = [];
  return hooks[key];
}

function upsert(groups, marker, canonical, matcher) {
  for (const g of groups) {
    if (!g || !Array.isArray(g.hooks)) continue;
    for (const h of g.hooks) {
      if (h && typeof h.command === 'string' && h.command.includes(marker)) {
        Object.assign(h, canonical);
        if (matcher !== undefined) g.matcher = matcher;
        return;
      }
    }
  }
  const fresh = { hooks: [Object.assign({}, canonical)] };
  groups.push(matcher !== undefined ? Object.assign({ matcher }, fresh) : fresh);
}

let original = null;
let data = {};
if (fs.existsSync(file)) {
  original = fs.readFileSync(file, 'utf8');
  try {
    data = JSON.parse(original);
  } catch (e) {
    console.error('ERROR: ' + file + ' is not valid JSON, refusing to overwrite it: ' + e.message);
    process.exit(1);
  }
}
if (data === null || typeof data !== 'object' || Array.isArray(data)) {
  console.error('ERROR: ' + file + ' is not a JSON object, refusing to overwrite it');
  process.exit(1);
}
if (!data.hooks || typeof data.hooks !== 'object' || Array.isArray(data.hooks)) data.hooks = {};

upsert(group(data.hooks, 'PreToolUse'), 'session-hygiene.cjs', PRE_TOOL_USE, 'Skill');
upsert(group(data.hooks, 'SessionStart'), 'architect-default.txt', SESSION_START, undefined);
upsert(group(data.hooks, 'SessionStart'), 'version-check.cjs', VERSION_CHECK, 'startup');

const out = JSON.stringify(data, null, 2) + '\n';
if (out === original) {
  console.log('hook wiring: .claude/settings.json already up to date (unchanged)');
  process.exit(0);
}
fs.writeFileSync(file, out);
console.log(
  original === null
    ? 'hook wiring: .claude/settings.json created with the agent-core hook entries'
    : 'hook wiring: .claude/settings.json updated with the agent-core hook entries',
);
NODE_EOF
  node "$merge_js" "$settings_abs"
  rm -f "$merge_js"
}

case ",$LAYERS," in
  *,tooling,*)
    wire_gitlab_ci
    wire_settings_json
    ;;
esac

# ---------------------------------------------------------------------------
# Step 5 — seed the project-owned halves of the vendored seams.
#
# .claude/workflow.md and .claude/module-lifecycle.md (both vendored above)
# carry the portable methodology and the portable Active/Frozen model; the
# three files seeded here carry what is true only about THIS project — its
# deviations from each, and its coordinates. They are created from the
# templates just vendored to .claude/templates/, with the VENDORED header
# stripped: the seeded copy is the consumer's own file, and a "do not edit
# here" banner on it would say the exact opposite of what it is for.
#
# The never-overwrite rule is the whole contract of this step. A consumer's
# filled-in tracker id, agent identities and recorded deviations are
# irreplaceable by anything this script knows, so an existing file is reported
# and left byte-for-byte alone — which also keeps a re-sync at the same tag a
# no-op here, like everywhere else in this script.
#
# MIGRATION, one-time, for a consumer that predates the module-lifecycle seam:
# that rule does NOT protect a hand-written .claude/module-lifecycle.md (the
# usual shape being a "no modules here" stub). It is a VENDORED path now, so
# the copy step above replaces it silently, and this step then seeds an
# overrides file that ships asserting the project HAS modules — Part 3 flips
# to its opposite with nothing reporting it. The dangerous half is that
# semantic flip, not the text: the old file is still in git. So carry the old
# answer into .claude/module-lifecycle_overrides.md §0 BEFORE re-syncing; the
# seeded template says the same thing at the top of its own body. A skip-if-
# exists guard is deliberately NOT added: it would make the manifest hash the
# consumer's own text and leave the drift guard green on content that is not
# the tag's — a worse failure than the overwrite it prevents.
# ---------------------------------------------------------------------------
#
# The third argument is the tail of the "seeded" message. The three files carry
# genuinely different obligations — one ships as a blank to answer, the other
# two ship already answered — and a single "fill it in" for all of them would
# demand work on files that need none, while blurring which one a role actually
# HALTs on.
seed_project_file() {
  local template_rel="$1" dest_rel="$2" advice="$3"
  local template_abs="$TARGET/$template_rel" dest_abs="$TARGET/$dest_rel"

  # No template on disk means the layer carrying it was not selected (or the
  # pinned tag predates it) — nothing to seed from, and not an error.
  [ -f "$template_abs" ] || return 0

  if [ -e "$dest_abs" ]; then
    echo "project file: $dest_rel already exists — left untouched"
    return 0
  fi

  # Drop the VENDORED header line the copy step stamped onto the template.
  awk 'NR == 1 && /^<!-- VENDORED from agent-core@/ { next } { print }' \
    "$template_abs" > "$dest_abs"
  echo "project file: $dest_rel seeded from $template_rel — $advice"
}

seed_project_file ".claude/templates/workflow_overrides.md" ".claude/workflow_overrides.md" \
  'ships filled with "no deviations" — edit it only where this project genuinely differs'
seed_project_file ".claude/templates/project_params.md" ".claude/project_params.md" \
  'OPEN IT AND FILL IT IN (a role HALTs on a value still in <...> form)'
seed_project_file ".claude/templates/module-lifecycle_overrides.md" ".claude/module-lifecycle_overrides.md" \
  'ships filled for a project WITH modules — if this one has none, say so in its one-line §0 override'
