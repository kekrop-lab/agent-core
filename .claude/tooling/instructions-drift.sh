#!/bin/sh
# VENDORED from agent-core@v1.11.2 — do not edit here; open a task in agent-core
# ---------------------------------------------------------------------------
# instructions-drift guard — mechanically enforces "no local edits to
# vendored instructions" (agent-core's "Contribution rule": instructions are
# never edited inside a consumer repo — and in agent-core itself, which is its
# own first consumer, see AGENTS.md Part 2).
#
# This script is part of the vendorable `tooling/` layer, so the guard itself
# cannot drift per consumer. Two call sites, one file:
#   * agent-core itself runs it FROM SOURCE — `sh tooling/instructions-drift.sh`
#     (its own .claude/ is vendored from an older pinned tag, so the source copy
#     is the current one);
#   * a consumer runs the VENDORED copy — `sh .claude/tooling/instructions-drift.sh`
#     (wired into .gitlab-ci.yml by bootstrap.sh's managed block).
# Either way the working directory is the repo root.
#
# Self-contained: no network access to agent-core (`core/` itself is never
# fetched — this script only reads files already on disk), no yq/python —
# sh + coreutils (sha256sum, diff) + awk only.
#
# .claude/instructions.yml is itself a sha256sum(1)-compatible manifest (see
# this repo's own bootstrap.sh for how it is generated): '#'-prefixed lines
# are comments, every other line is "<sha256>  <path>". Two checks:
#   1. `sha256sum -c --strict` — every listed file's on-disk content still
#      matches its recorded hash (header included); a missing file also
#      fails here ("No such file or directory").
#   2. A file-list diff — the set of files actually vendored on disk (under
#      the fixed destination set: .claude/manifesto.md, .claude/field-notes.md,
#      .claude/task-close.md, .claude/workflow.md, .claude/module-lifecycle.md,
#      .claude/skills/*/SKILL.md, .claude/agents/*.md,
#      .claude/stack/**, .claude/tooling/**, .claude/templates/**,
#      .claude/commands/dispatch.md, .claude/commands/close.md,
#      .claude/commands/turnkey.md, .claude/commands/create.md,
#      .claude/commands/sync-instructions.md)
#      must equal exactly the manifest's file list. Catches an untracked/orphan
#      vendored file that check 1 alone would never see (it only walks the
#      manifest, not the disk). This destination set is enumerated by hand
#      below, point by point — it must be extended with one more guarded
#      `echo` line whenever `core/` grows a new top-level file (this includes
#      `core/commands/`: `dispatch.md`, `close.md`, `turnkey.md` and
#      `create.md` live there so those human gates ship with the
#      always-selected `core` layer — they land under `.claude/commands/` via
#      the ordinary `core/*` prefix-strip mapping, same as any other `core/`
#      file, not via the `tooling/commands/*` carve-out), OR whenever
#      `tooling/commands/` grows a new file (today just `sync-instructions.md`,
#      the one file still sourced from the optional `tooling` layer that also
#      lands under `.claude/commands/`, see bootstrap.sh's destination mapping)
#      (do NOT widen either case to a broad `find .claude -maxdepth 1 -name
#      '*.md'` or `find .claude/commands -type f`: the former would sweep in
#      non-vendored files that also live at .claude/*.md: agent_config.md,
#      plus four of the twelve project-owned files bootstrap.sh seeds —
#      AGENTS.md and the three seam files (workflow_overrides.md,
#      project_params.md, module-lifecycle_overrides.md). The other eight
#      (the seven role project_patterns.md files, and the root CLAUDE.md) sit
#      deeper or outside .claude/ and are out of this glob's reach anyway;
#      all twelve are deliberately outside the guard, since a consumer is
#      expected to edit them; the latter would sweep in a consumer's own
#      hand-written slash commands, since .claude/commands/ is a shared
#      namespace, not a vendored-only directory). `.claude/templates/`, by
#      contrast, is vendored-only (same safety argument as `.claude/tooling/`
#      above — a consumer has no reason to hand-write files there), so it is
#      safe to enumerate with an unqualified `find .claude/templates -type f`
#      rather than a per-file `echo`; no further extension is needed there
#      when `core/templates/` merely grows another file, only when a wholly
#      new vendored top-level destination directory is introduced.
# Any mismatch, missing file, or file-list drift fails this script (and so
# the CI job) with a non-zero exit.
# ---------------------------------------------------------------------------
set -eu

MANIFEST=".claude/instructions.yml"

if [ ! -f "$MANIFEST" ]; then
  echo "ERROR: $MANIFEST not found" >&2
  exit 1
fi

# Read the manifest through a CR-stripped copy: on a Windows checkout with
# core.autocrlf=true the manifest itself is materialized with CRLF, and
# fed verbatim to `sha256sum -c` the trailing CR becomes part of every path —
# the guard dies with a shell error ('...'$'\r': No such file or directory)
# instead of a drift report. On a Linux/CI checkout the manifest carries no CR,
# so this copy is byte-identical and the behavior is unchanged. Note this
# de-CRs only the PATH LIST, deliberately: the recorded hashes are of the
# vendored files as bootstrap.sh wrote them (LF), so on a checkout whose text
# files were CRLF-converted the hash check still fails — but now as a proper
# per-file FAILED report, which is the truthful answer (the on-disk bytes
# really do differ from what was vendored).
MANIFEST_NOCR=/tmp/instructions-drift-manifest-nocr.yml
tr -d '\r' < "$MANIFEST" > "$MANIFEST_NOCR"

echo "== verifying vendored file hashes against $MANIFEST =="
sha256sum -c --strict "$MANIFEST_NOCR"

echo "== verifying the vendored file set matches $MANIFEST (no orphan/untracked vendored file) =="

awk '!/^#/ && NF >= 2 { print $2 }' "$MANIFEST_NOCR" | sort > /tmp/instructions-drift-manifest.txt

# Every `find` below ends in `|| true`: a missing directory makes find exit
# non-zero, and under `set -e` that would abort the whole enumeration group
# silently, truncating the "actual" list at that point (a consumer that vendors
# no stack layer would then look like it had lost its tooling files). An absent
# directory simply contributes nothing here — the manifest comparison below is
# what decides whether that is drift.
{
  [ -f .claude/manifesto.md ] && echo .claude/manifesto.md
  [ -f .claude/field-notes.md ] && echo .claude/field-notes.md
  [ -f .claude/task-close.md ] && echo .claude/task-close.md
  # The vendored halves of the two seams. Their project-owned counterparts
  # (.claude/workflow_overrides.md, .claude/project_params.md,
  # .claude/module-lifecycle_overrides.md) are NOT listed here on purpose —
  # they are seeded once and then owned by the consumer.
  [ -f .claude/workflow.md ] && echo .claude/workflow.md
  [ -f .claude/module-lifecycle.md ] && echo .claude/module-lifecycle.md
  # dispatch.md/close.md/turnkey.md/create.md source from core/commands/ (the
  # always-selected core layer); sync-instructions.md sources from the
  # optional tooling/commands/ — all land under the same shared
  # .claude/commands/ destination, so each needs its own guarded echo (see
  # the note above).
  [ -f .claude/commands/dispatch.md ] && echo .claude/commands/dispatch.md
  [ -f .claude/commands/close.md ] && echo .claude/commands/close.md
  [ -f .claude/commands/turnkey.md ] && echo .claude/commands/turnkey.md
  [ -f .claude/commands/create.md ] && echo .claude/commands/create.md
  [ -f .claude/commands/sync-instructions.md ] && echo .claude/commands/sync-instructions.md
  find .claude/skills -mindepth 2 -maxdepth 2 -name 'SKILL.md' 2>/dev/null || true
  find .claude/agents -mindepth 1 -maxdepth 1 -name '*.md' 2>/dev/null || true
  find .claude/stack -type f 2>/dev/null || true
  # The whole vendored `tooling/` layer (drift guard, hooks, onboarding
  # scripts) lands under .claude/tooling/ — a directory that holds nothing but
  # vendored files, so an unqualified `find` is safe here (unlike .claude/*.md,
  # see the note above).
  find .claude/tooling -type f 2>/dev/null || true
  # .claude/templates/ is likewise vendored-only (the seeds for the
  # project-owned workflow files and the per-role project_patterns.md) — no
  # consumer hand-writes files there, so an unqualified `find` is safe here
  # too.
  find .claude/templates -type f 2>/dev/null || true
  true
} | sort > /tmp/instructions-drift-actual.txt

if ! diff -u /tmp/instructions-drift-manifest.txt /tmp/instructions-drift-actual.txt; then
  echo "ERROR: vendored file set on disk does not match $MANIFEST (file-list drift)" >&2
  exit 1
fi

echo "OK: vendored hashes and file list match $MANIFEST"
