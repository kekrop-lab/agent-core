---
description: Sync this working copy's vendored agent-core instructions to the latest (or a given) tag AND merge the resulting bump-MR, returning the working copy to the default branch — the turnkey variant of /sync-instructions, unpaused end to end except when the sync range carries adoption notes or a newly available layer.
argument-hint: [tag] [--layers <set>]
---

# /sync-instructions-turnkey

`/sync-instructions` plus the merge: same sync, then this command merges the resulting bump-MR itself
and returns the working copy to the default branch, instead of leaving both for you to do by hand.

**What you give up, stated up front.** `/sync-instructions` deliberately stops at the bump-MR so its
diff under `.claude/` can be looked at before it lands on the default branch. This command skips that
pause — nobody reviews the diff before it merges. That is a deliberate simplification for a mechanical,
tag-pinned vendor diff of a tag you already chose to sync to; it is not a substitute for review on a
project where a `.claude/` sync can genuinely change agent behaviour in a way worth a human look. If
that is your project, use `/sync-instructions` and merge by hand instead.

**Mandatory pause when the output carries an `=== agent-core left tag ===` block** (the default branch
recorded this tag before and left it): the command stops at Step B, and Step C merges only after the
user's explicit word.

**Mandatory pause when adoption notes are present, or a layer newly available in the sync range is not
yet vendored here and not named by your own `--layers`.** If the sync range includes adoption notes and/or such a new-layer
report, the command stops at Step B to let you review them before proceeding to merge — a newly
available layer is a decision exactly like an adoption note, and this command never adopts one on its
own judgment. A layer you named yourself in `--layers` on this run is already decided: it is vendored in
the sync commit and does not trigger the pause. A documented pause on a decision is correct; if you do not want to accept a note's changes,
or do not want the new layer, you can abort here and investigate further. Only when the left-tag block,
the notes and the new-layer report are all absent does the command run completely unpaused end to end.

## Preconditions

Everything `.claude/commands/sync-instructions.md` requires (read there — not restated here), plus: the
identity behind the resolved token (whether `AGENT_CORE_SYNC_TOKEN` or a PAT file, see that file's own
"Preconditions") needs enough project permission to merge a merge request, not just open one. Step C
below merges through the `mr_merge` MCP tool rather than a hand-rolled API call — see that step for
what it requires from the session running this command.

## What it does

### Step A — the sync

Read `.claude/commands/sync-instructions.md` and execute its bash block **exactly as written** —
including passing `$ARGUMENTS` straight through (an optional tag override and an optional explicit
`--layers <set>`, which it parses itself; if an `AGENT_CORE_LAYERS` variable is also exported in your
shell, the argument wins), and every precondition it states (clean working tree, a resolvable token, etc.). **Do not copy that block into this file** — a
second copy is a second thing to fix. A step is defined once and referenced, as every gate command
points at the Architect core instead of repeating it.

Note the tag Step A actually synced to (`TAG` below): either the tag you passed in `$ARGUMENTS`, if you
passed one, or the value from the "`Tag: <tag> (...)`" line Step A's own output printed.

* If Step A's script exits non-zero, **stop here** and report its error — do not proceed to Step B and
  do not merge, even if a merge request of the branch is open.
* If it reports "Already up to date ... — nothing to push, nothing to open", the default branch has the
  sync and there is nothing to merge: **skip Steps B and C**, go to Step D.
* A new or an already open merge request goes on to Step B; the script prints the notes and new layers
  for either.

### Step B — review and confirm a left tag, adoption notes and new layers

If Step A printed a block between `=== agent-core left tag ===` and `=== end agent-core left tag ===`,
**stop.** Show the user the block, with the commit it names, and ask whether to merge: the default branch
had this version and somebody took it away, a revert for instance. Do not proceed to Step C until the
user says to merge; nothing else, a green pipeline included, stands in for that word. If the user says no,
stop here: the default branch is untouched, and the merge request stays open.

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

**Read the note text from Step A's own output above (or follow a version's link) — the bump-MR's own
description never carries it.** The description opened alongside the sync carries only a link per
in-range version (or the OMITTED placeholder), never the note text itself; do not expect to find it
there when you look at the MR in GitLab.

If you see an adoption note that you **do not want to accept**, **stop here and abort this command** —
do not proceed to Step C. The sync commit has already landed on the `chore/agent-core-<tag>` branch, but
the bump-MR is not yet merged, so the default branch is unaffected. You can review the commit and make
any required decisions in your project-owned configuration, or use `/sync-instructions` for the paused
variant where you have more time to review before merge.

**Likewise, if Step A printed a new-layer report** between `=== agent-core new layers ===` and `=== end
agent-core new layers ===` markers, **you must review it before proceeding to merge.** Each
section names a layer that became available somewhere in this sync range and that this working copy has
not vendored (and had not had the option to vendor before the range began — a layer you already declined
earlier is never reported again, see `tooling/sync-instructions.sh`'s own header for the exact bound),
together with the exact `--layers` set that adopts it. This command **never adopts it for you** —
presenting it and letting you decide is the whole point, same as for an adoption note. Read what the layer is for (its own `README.md`) and decide:

* If you do not want the layer, do nothing — proceeding to Step C merges the sync without it, exactly as
  if the layer did not exist. Nothing about declining it here changes how it is (or is not) reported on a
  future sync: it is not reported again either way, because by the time of your next sync it will no
  longer be new-in-range.
* If you want it, run `/sync-instructions-turnkey --layers <the printed set>` (or
  `/sync-instructions --layers ...`) in a separate step — the layer lands in a sync commit of its own
  choosing, never one this run decided for you.

**No left-tag block, no adoption notes and no new-layer report means nothing in this range requires a
decision** — proceed to Step C.

### Step C — merge the bump-MR

With `TAG` set to the value noted in Step A, the branch to look up is `chore/agent-core-${TAG}`. This
step calls MCP tools directly — no `glab`/`curl`, no Bash tool:

1. Call the `mr_list` MCP tool with `sourceBranch: "chore/agent-core-${TAG}"` (state defaults to
   `"opened"`) — the sync script prints no MR iid, so this is the only reliable handle. It covers both
   ways Step A reaches here: a freshly opened MR and an already-open MR from an earlier run.
2. **Empty result:** report "No open MR for chore/agent-core-`<TAG>` — nothing to merge (already
   merged earlier, or this sync produced no bump-MR)." and stop here.
3. **One result:** call the `mr_merge` MCP tool with that MR's `mrIid` and `requireQaPassed: false`.
   The bump-MR's source branch always matches `chore/agent-core-vX.Y.Z` — `mr_merge`'s own re-vendor
   exemption waives BOTH the `review::approved` leg and the `qa::passed` leg for that exact branch
   shape regardless of the value passed here, so `false` is always correct for this one call whatever
   this project's ordinary merge route otherwise requires. Every other leg (a green head pipeline,
   zero unresolved threads, no closing keyword, the explicit full sha) still applies unchanged, and
   `mr_merge` reads that sha and un-drafts the MR itself inside the same call — nothing to compose by
   hand.
4. **`mr_merge` succeeds:** report "Merged MR `!<iid>` (chore/agent-core-`<TAG>` -> default branch)."
5. **`mr_merge` refuses:** report its refusal verbatim, naming the failing leg. The common case is the
   `pipeline` leg — GitLab creates a fresh MR's pipeline asynchronously, and this sync's own pipeline
   may still be running when this step runs. Unlike the old hand-rolled recipe, this step never polls
   and never queues a pending merge (`mr_merge` has no `merge_when_pipeline_succeeds` equivalent — it
   only ever merges synchronously against an already-green pipeline): if refused on the `pipeline` leg,
   wait for that pipeline to finish (or, on a consumer with no runner at all, confirm none will ever
   start) and re-run Step C — see "Results" below.

### Step D — return the working copy

The bump-MR is opened with `remove_source_branch=true`, so GitLab deletes the remote
`chore/agent-core-<tag>` branch on merge — but this working copy still sits on that local branch (Step
A leaves it there, same as plain `/sync-instructions`). A later sync of the tag treats such a merged
branch as finished and starts it anew from the default branch; return the working copy all the same, and
delete the leftover. Run via the Bash tool, with `TAG` still set from Step A:

```bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"

# Same git-based derivation .claude/commands/sync-instructions.md's own
# Step 1 uses — never glab. refs/remotes/origin/HEAD must be set; a missing
# ref is a loud failure here too, never a silent "master" guess.
DEFAULT_BRANCH="$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null)" || {
  echo "ERROR: refs/remotes/origin/HEAD is not set — cannot determine the default branch" >&2
  echo "       without guessing. Run: git remote set-head origin -a" >&2
  echo "       (or -b <branch> to set it explicitly), then re-run this step." >&2
  exit 1
}
DEFAULT_BRANCH="${DEFAULT_BRANCH#origin/}"

git checkout "$DEFAULT_BRANCH"
git pull --ff-only

# GitLab already deleted the remote branch itself (remove_source_branch=true
# on the bump-MR) — never `git push origin --delete`, it fails with "remote
# ref does not exist". Only the local branch needs
# cleanup, and only if it is still there (e.g. Step C found nothing to merge).
git branch -d "chore/agent-core-${TAG}" 2>/dev/null || true
```

## After it runs

### When a left-tag block is present

The merge waits for the user's word (Step B). Without it, stop before Step C.

### When adoption notes and/or a new-layer report are present

Step B surfaces them to you; review them carefully before proceeding to Step C. The adoption notes
describe changes that may affect your project; a new-layer report names a layer that became available in
this sync range and offers the runnable command to adopt it, without ever running it for you. If you
decide you do not want to accept a note's changes, or do not want a reported layer, stop before Step C —
the sync commit exists on the branch but the default branch is untouched, so you can investigate further
or use `/sync-instructions` for the non-automated variant instead. If you proceed with Steps C and D, you
have accepted the sync: address the adoption items afterward (though most are safe to ignore, as their
notes say), and run a later sync with `--layers <the printed set>` if you decide you want a reported
layer after all — declining it now does not foreclose adopting it in a later, deliberate step.

### Results

* **Merged** — the working copy is back on the default branch, up to date, with the merged
  `chore/agent-core-<tag>` branch deleted both locally and remotely. **If the sync output or the MR
  description carried a "RESTART THE CLAUDE CODE SESSION" notice** (MCP server, hooks, `settings.json` or `.mcp.json`
  changed), exit this session and start a new one before relying on the new behaviour.
* **Refused, pipeline not yet green** — `mr_merge` merges synchronously against an already-green
  pipeline; it has no `merge_when_pipeline_succeeds` equivalent to queue behind. Re-run Step C later
  (or just re-invoke this command) once the MR's pipeline has finished.
* **Refused, any other leg** — `mr_merge`'s own reason is printed verbatim; the working copy is left as
  Step A produced it, nothing force-merged.
