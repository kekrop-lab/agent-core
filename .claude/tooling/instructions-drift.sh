#!/bin/sh
# VENDORED from agent-core@v1.14.0 — do not edit here; open a task in agent-core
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
#      .claude/commands/sync-instructions.md,
#      .claude/commands/sync-instructions-turnkey.md)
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
#      `tooling/commands/` grows a new file (today `sync-instructions.md` and
#      `sync-instructions-turnkey.md`, the two files sourced from the optional
#      `tooling` layer that also land under `.claude/commands/`, see
#      bootstrap.sh's destination mapping)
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
#
# Check 1's own false-positive problem, and how it is told apart from the
# real thing it exists to catch: on a Windows checkout with
# core.autocrlf=true (the Git for Windows installer default), files
# MATERIALIZED BY GIT (checkout/merge/pull) land on disk as CRLF while the
# manifest records the LF hashes bootstrap.sh wrote — every vendored file
# then reports `FAILED` although nobody hand-edited anything. A red that
# every reader has been told to ignore is precisely the failure mode this
# guard exists to prevent (it would just as readily hide a genuine hand
# edit). So check 1 stays a stock, UNMODIFIED `sha256sum -c --strict` on the
# first pass — the fast path, and the reason .claude/instructions.yml stays a
# plain sha256sum(1)-compatible manifest, verifiable with the standard tool
# alone. Only when that first pass reports failures does a SECOND pass run,
# scoped to just the failing files: for each, recompute its hash with CR
# stripped and compare against the recorded (LF) hash. That sorts every
# failing file into exactly one of two buckets:
#   * differs only by line endings (the CR-stripped hash matches) — reported
#     in its own block, naming the count and the cause (a CRLF working tree),
#     and NOT counted against the exit code: the content is provably
#     identical, so there is nothing here for a reader to act on.
#   * content genuinely differs (the CR-stripped hash still does not match,
#     or the file is missing outright) — reported next to that same block,
#     and this bucket alone decides the exit code: any file in it fails the
#     whole run, non-zero, even when every other failing file was
#     line-endings-only (a mixed result reports both blocks, real drift wins
#     the exit code). This cannot mask real drift: a file whose content
#     actually changed never becomes CR-stripped-identical to what
#     bootstrap.sh wrote. On the CI Linux runner check 1 already passes
#     cleanly, so this second pass never has anything to look at there.
# Check 2 (the file-list diff) is untouched by any of this — it runs after
# check 1 as a whole is resolved (passed outright on the first pass, or
# rescued on the second because every failure was line-endings-only), exactly
# as before; a real-drift failure on check 1 still short-circuits before
# check 2 runs, same as it always has.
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
# files were CRLF-converted the hash check still fails on the first pass —
# but now as a proper per-file FAILED report, which the second pass below
# diagnoses instead of leaving an unexplained wall of red.
MANIFEST_NOCR=/tmp/instructions-drift-manifest-nocr.yml
tr -d '\r' < "$MANIFEST" > "$MANIFEST_NOCR"

echo "== verifying vendored file hashes against $MANIFEST =="
SHA_STATUS=0
set +e
SHA_OUTPUT=$(sha256sum -c --strict "$MANIFEST_NOCR" 2>&1)
SHA_STATUS=$?
set -e
printf '%s\n' "$SHA_OUTPUT"

if [ "$SHA_STATUS" -ne 0 ]; then
  echo ""
  echo "== check 1 reported failures; diagnosing real drift vs line-endings-only =="

  FAILED_TMP=/tmp/instructions-drift-failed.txt
  printf '%s\n' "$SHA_OUTPUT" \
    | grep -E ': FAILED( open or read)?$' \
    | sed -E 's/: FAILED( open or read)?$//' \
    > "$FAILED_TMP" || true

  DRIFT_COUNT=0
  DRIFT_LIST=/tmp/instructions-drift-real.txt
  : > "$DRIFT_LIST"
  EOL_COUNT=0
  EOL_LIST=/tmp/instructions-drift-eol.txt
  : > "$EOL_LIST"

  while IFS= read -r f; do
    [ -z "$f" ] && continue
    expected=$(awk -v p="$f" '$2==p{print $1; exit}' "$MANIFEST_NOCR")
    if [ ! -f "$f" ]; then
      DRIFT_COUNT=$((DRIFT_COUNT + 1))
      echo "$f (missing)" >> "$DRIFT_LIST"
      continue
    fi
    actual_nocr=$(tr -d '\r' < "$f" | sha256sum | awk '{print $1}')
    if [ "$actual_nocr" = "$expected" ]; then
      EOL_COUNT=$((EOL_COUNT + 1))
      echo "$f" >> "$EOL_LIST"
    else
      DRIFT_COUNT=$((DRIFT_COUNT + 1))
      echo "$f" >> "$DRIFT_LIST"
    fi
  done < "$FAILED_TMP"

  if [ "$DRIFT_COUNT" -eq 0 ] && [ "$EOL_COUNT" -eq 0 ]; then
    # check 1 failed but its output didn't contain a per-file FAILED line we
    # could parse (e.g. a malformed manifest) — nothing to diagnose here, so
    # treat it as a real failure rather than silently letting it pass.
    echo "ERROR: check 1 failed but no per-file FAILED line could be parsed from its output above" >&2
    exit 1
  fi

  if [ "$EOL_COUNT" -gt 0 ]; then
    echo ""
    echo "== line-endings-only (content identical once CR is stripped): $EOL_COUNT file(s) =="
    echo "Cause: a CRLF working tree (e.g. core.autocrlf=true on Windows). Not drift."
    sed 's/^/  - /' "$EOL_LIST"
  fi

  if [ "$DRIFT_COUNT" -gt 0 ]; then
    echo ""
    echo "== genuine drift (content differs even with line endings normalized): $DRIFT_COUNT file(s) =="
    sed 's/^/  - /' "$DRIFT_LIST"
    echo ""
    echo "ERROR: vendored file content does not match $MANIFEST (real drift; see above)" >&2
    exit 1
  fi

  echo ""
  echo "== every check-1 failure above is line-endings-only; treating check 1 as passed =="
fi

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
  # always-selected core layer); sync-instructions.md and
  # sync-instructions-turnkey.md source from the optional tooling/commands/ —
  # all land under the same shared .claude/commands/ destination, so each
  # needs its own guarded echo (see the note above).
  [ -f .claude/commands/dispatch.md ] && echo .claude/commands/dispatch.md
  [ -f .claude/commands/close.md ] && echo .claude/commands/close.md
  [ -f .claude/commands/turnkey.md ] && echo .claude/commands/turnkey.md
  [ -f .claude/commands/create.md ] && echo .claude/commands/create.md
  [ -f .claude/commands/sync-instructions.md ] && echo .claude/commands/sync-instructions.md
  [ -f .claude/commands/sync-instructions-turnkey.md ] && echo .claude/commands/sync-instructions-turnkey.md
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
