---
description: Sync this working copy's vendored agent-core instructions to the latest (or a given) tag AND merge the resulting bump-MR, returning the working copy to the default branch — the turnkey variant of /sync-instructions, unpaused end to end except when the sync range carries adoption notes or a newly available layer.
argument-hint: [tag]
---
<!-- VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core -->

# /sync-instructions-turnkey

`/sync-instructions` plus the merge: same sync, then this command merges the resulting bump-MR itself
and returns the working copy to the default branch, instead of leaving both for you to do by hand.

**What you give up, stated up front.** `/sync-instructions` deliberately stops at the bump-MR so its
diff under `.claude/` can be looked at before it lands on the default branch. This command skips that
pause — nobody reviews the diff before it merges. That is a deliberate simplification for a mechanical,
tag-pinned vendor diff of a tag you already chose to sync to; it is not a substitute for review on a
project where a `.claude/` sync can genuinely change agent behaviour in a way worth a human look. If
that is your project, use `/sync-instructions` and merge by hand instead.

**Mandatory pause when adoption notes are present, or a layer newly available in the sync range is not
yet vendored here (Task #139).** If the sync range includes adoption notes and/or such a new-layer
report, the command stops at Step B to let you review them before proceeding to merge — a newly
available layer is a decision exactly like an adoption note, and this command never adopts one on its
own judgment. A documented pause on a decision is correct; if you do not want to accept a note's changes,
or do not want the new layer, you can abort here and investigate further. Only when both are absent does
the command run completely unpaused end to end.

## Preconditions

Everything `.claude/commands/sync-instructions.md` requires (read there — not restated here), plus: the
identity behind your token/`glab` session needs enough project permission to merge a merge request, not
just open one.

## What it does

### Step A — the sync

Read `.claude/commands/sync-instructions.md` and execute its bash block **exactly as written** —
including passing `$ARGUMENTS` straight through as the optional tag override, and every precondition it
states (clean working tree, an inline token, etc.). **Do not copy that block into this file** — a
second copy is a second thing to fix. This is the same pointer-composition `/turnkey` uses for `/close`
(`core/commands/turnkey.md`: "read `.claude/commands/close.md` ... and follow its steps").

Note the tag Step A actually synced to (`TAG` below): either `$ARGUMENTS` verbatim, if you passed one,
or the value from the "`Tag: <tag> (...)`" line Step A's own output printed.

* If Step A's script exits non-zero, **stop here** and report its error — do not proceed to Step B.
* If it reports "Already up to date ... — nothing to push, nothing to open" and exits, **still proceed
  to Step B**: that path exits *before* any MR lookup, yet an MR opened by an earlier press (of this
  command or of plain `/sync-instructions`) may still be open and unmerged. Only "no open MR for this
  branch" (checked in Step C itself) means there is genuinely nothing left to do.

### Step B — review and confirm adoption notes and new layers

If Step A printed adoption notes between `=== agent-core adoption notes ===` and `=== end agent-core
adoption notes ===` markers, **you must review them before proceeding to merge.** Each note describes a
change that may require a decision on your part:

* Read each section (each note is normally prefixed `**Adoption notes -- vX.Y.Z**`; if a version's
  adoption-notes file contains a line identical to the delimiter marker itself, you will see instead
  a one-line `... OMITTED: ...` placeholder, indicating that the notes for that range could not be
  safely included).
* For items where "What happens if it is ignored" says the default is safe, you can accept the default
  by moving forward.
* For items that describe a choice (e.g. a hook to fill, a variable to set), the note says exactly
  what to do. Decisions are made in your project's own, non-vendored files — `.claude/workflow_overrides.md`,
  `.claude/project_params.md`, CI hooks, CI variables, or other project-owned settings — never by
  hand-editing the vendored `.claude/` files themselves.

If you see an adoption note that you **do not want to accept**, **stop here and abort this command** —
do not proceed to Step C. The sync commit has already landed on the `chore/agent-core-<tag>` branch, but
the bump-MR is not yet merged, so the default branch is unaffected. You can review the commit and make
any required decisions in your project-owned configuration, or use `/sync-instructions` for the paused
variant where you have more time to review before merge.

**Likewise, if Step A printed a new-layer report** between `=== agent-core new layers ===` and `=== end
agent-core new layers ===` markers (Task #139), **you must review it before proceeding to merge.** Each
section names a layer that became available somewhere in this sync range and that this working copy has
not vendored (and had not had the option to vendor before the range began — a layer you already declined
earlier is never reported again, see `tooling/sync-instructions.sh`'s own header for the exact bound),
together with the exact, runnable `bootstrap.sh` command that adopts it. This command **never runs that
adopt command for you** — presenting it and letting you decide is the whole point, same as for an
adoption note. Read what the layer is for (its own `README.md`, or `docs/reference.md`'s "The layer
seam" in the agent-core source) and decide:

* If you do not want the layer, do nothing — proceeding to Step C merges the sync without it, exactly as
  if the layer did not exist. Nothing about declining it here changes how it is (or is not) reported on a
  future sync: it is not reported again either way, because by the time of your next sync it will no
  longer be new-in-range.
* If you want it, you may run the printed `bootstrap.sh` command yourself, in a separate step, either
  before or after proceeding to Step C — adopting the layer is never bundled into this command's own
  merge.

**No adoption notes and no new-layer report means nothing in this range requires a decision** — proceed
to Step C.

### Step C — merge the bump-MR

Run the following via the Bash tool, with `TAG` set to the value noted in Step A:

```bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

BRANCH="chore/agent-core-${TAG}"

# Resolve the MR by source branch — the sync script prints no MR iid, so this
# is the only reliable handle. Covers all three of the script's exit paths:
# a freshly opened MR, an already-open MR from an idempotent re-press, and
# (via this same lookup) a still-open MR left over from an "already up to
# date" press that skipped MR creation entirely.
MR_JSON="$(glab api "projects/:id/merge_requests?source_branch=${BRANCH}&state=opened")"
MR_IID="$(printf '%s' "$MR_JSON" | node -e '
  const d = JSON.parse(require("fs").readFileSync(0, "utf8"));
  process.stdout.write(d.length ? String(d[0].iid) : "");
')"

if [ -z "$MR_IID" ]; then
  echo "No open MR for $BRANCH — nothing to merge (already merged earlier, or this sync produced no bump-MR)."
else
  MR_DETAIL="$(glab api "projects/:id/merge_requests/${MR_IID}")"
  MR_SHA="$(printf '%s' "$MR_DETAIL" | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0,"utf8")).sha)')"

  # GitLab creates the MR pipeline asynchronously — an immediate check can see
  # head_pipeline still null even though one is coming. Poll briefly rather
  # than firing once and reporting a false "no pipeline".
  HAS_PIPELINE="no"
  for _ in 1 2 3 4 5 6; do
    HP="$(glab api "projects/:id/merge_requests/${MR_IID}" \
      | node -e 'const d=JSON.parse(require("fs").readFileSync(0,"utf8")); process.stdout.write(d.head_pipeline ? "yes" : "no")')"
    [ "$HP" = "yes" ] && { HAS_PIPELINE="yes"; break; }
    sleep 5
  done

  # The merge endpoint requires an explicit full 40-char sha= on this GitLab
  # CE (a short prefix is rejected) — docs/gitlab-field-lessons.md.
  if [ "$HAS_PIPELINE" = "yes" ]; then
    if MERGE_RESP="$(glab api --method PUT "projects/:id/merge_requests/${MR_IID}/merge" \
        -f "sha=${MR_SHA}" -f "merge_when_pipeline_succeeds=true" 2>&1)"; then
      sleep 3
      STATE="$(glab api "projects/:id/merge_requests/${MR_IID}" \
        | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0,"utf8")).state)')"
      if [ "$STATE" = "merged" ]; then
        echo "Merged MR !${MR_IID} ($BRANCH -> default branch)."
      else
        echo "Queued MR !${MR_IID} to merge once its pipeline succeeds (state: $STATE)."
      fi
    else
      echo "Merge refused for MR !${MR_IID}:"
      echo "$MERGE_RESP"
      exit 1
    fi
  else
    # No pipeline at all (a consumer with no runner) — do not wait on one
    # that will never exist; merge directly instead.
    if MERGE_RESP="$(glab api --method PUT "projects/:id/merge_requests/${MR_IID}/merge" \
        -f "sha=${MR_SHA}" 2>&1)"; then
      echo "MR !${MR_IID} has no pipeline — merged directly ($BRANCH -> default branch)."
    else
      echo "Merge refused for MR !${MR_IID}:"
      echo "$MERGE_RESP"
      exit 1
    fi
  fi
fi
```

### Step D — return the working copy

The bump-MR is opened with `remove_source_branch=true`, so GitLab deletes the remote
`chore/agent-core-<tag>` branch on merge — but this working copy still sits on that local branch (Step
A leaves it there, same as plain `/sync-instructions`). Left there, the **next** sync would branch off
that stale tip instead of the default branch. Run via the Bash tool, with `TAG` still set from Step A:

```bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

DEFAULT_BRANCH="$(glab api "projects/:id" | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0,"utf8")).default_branch)')"

git checkout "$DEFAULT_BRANCH"
git pull

# GitLab already deleted the remote branch itself (remove_source_branch=true
# on the bump-MR) — never `git push origin --delete`, it fails with "remote
# ref does not exist" (docs/gitlab-field-lessons.md). Only the local branch needs
# cleanup, and only if it is still there (e.g. Step C found nothing to merge).
git branch -d "chore/agent-core-${TAG}" 2>/dev/null || true
```

## After it runs

### When adoption notes and/or a new-layer report are present

Step B surfaces them to you; review them carefully before proceeding to Step C. The adoption notes
describe changes that may affect your project; a new-layer report names a layer that became available in
this sync range and offers the runnable command to adopt it, without ever running it for you. If you
decide you do not want to accept a note's changes, or do not want a reported layer, stop before Step C —
the sync commit exists on the branch but the default branch is untouched, so you can investigate further
or use `/sync-instructions` for the non-automated variant instead. If you proceed with Steps C and D, you
have accepted the sync: address the adoption items afterward (though most are safe to ignore, as their
notes say), and separately run the printed `bootstrap.sh` command later if you decide you want a reported
layer after all — declining it now does not foreclose adopting it in a later, deliberate step.

### Results

* **Merged** — the working copy is back on the default branch, up to date, with the merged
  `chore/agent-core-<tag>` branch deleted both locally and remotely.
* **Queued** — the MR will merge itself once its pipeline goes green (`merge_when_pipeline_succeeds`);
  re-run Step C later (or just re-invoke this command) to finish returning the working copy once it has.
* **Refused** — GitLab's own reason is printed verbatim; the working copy is left as Step A produced it,
  nothing force-merged.
