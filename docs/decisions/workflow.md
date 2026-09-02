# Decisions & History — `core/workflow.md`

Companion to `core/workflow.md`, mirroring its structure (`core/workflow.md` §8's rule: an instruction
states rules, not rationale — the decisions, alternatives weighed, and history behind those values live
here instead, per its own "task-number references" prohibition: this file is where such a number is
appropriate and allowed). Kept apart from this directory's other, topical documents. Nothing here is
read by any checker; a stale note here blocks no pipeline.

---

## §6 — Draft MR at dispatch (decision record)

**Why the branch and its Draft MR are opened together, at dispatch time, rather than the MR being
opened later at handoff.** Measured on a real external project —
`kekrop-lab/kekrop-framework/back/core` Task #144, itself measuring its own Task #141 — over a sample of
five pushes: 3 of the 5 pipelines that ran were redundant. The mechanism: a push landing before GitLab
has observed an MR for that branch spawns a plain BRANCH pipeline (`$CI_PIPELINE_SOURCE == "push"`) in
addition to the MR pipeline the same push triggers once the MR exists — two pipelines for one push. With
the MR open from the very first push (dispatch time, not handoff time), every subsequent push on that
branch produces exactly one pipeline instead of two, for the entire life of the Task. This saving
materializes only where the project's own CI rules do not themselves spawn a duplicate branch
pipeline regardless of MR state — a consumer's own `rules:` obligation, not something this methodology
enforces.

## §3 — Issue/Task deletion authority withdrawn, not implemented (decision record)

**Task #431** (Issue #426's audit of the mcp-gitlab tool surface, from `architect/SKILL.md` §5's own
authority list — this section restates the identical claim, §5's own footnote): `.claude/workflow.md`
§3 and `architect/SKILL.md` §5 both granted the Architect "Issue/Task ... deletion" as exclusive
authority, but no `work_item_delete` tool, nor any tool of that shape, was ever built — a claimed power
with no implementation behind it. The Task opened with a decision, not a build: what does deletion do
that closing does not?

**The honest answer: nothing that survives the cost.** Three things were weighed against each other:

1. **Every legitimate reason to retire a mis-filed or duplicate item is already served, without loss.**
   `item_close` (with its status-label sweep) removes it from every open-item view and from dispatch
   eligibility; `work_item_update`'s `parent` argument re-parents a wrongly-filed Task; the `blocked`
   family covers "not now, pending something else." None of these destroy anything — closed items stay
   queryable, and `item_reopen` exists precisely because a closed item is not gone.
2. **Deletion is irreversible and destroys evidence other machinery depends on.** `field-notes.md` §1
   records, measured on this GitLab instance: deleting a project label anonymizes its whole history —
   `resource_label_events` rows survive, but each row's `label` object goes `null`. Deleting a work item
   is the same class of act one level up, and it takes more with it: the item's own label-add/remove
   trail, its `handoff::done`/status history, and — the sharpest loss — any `kekrop-task-report/1`
   comment finalized on it. `tooling/milestone-reconcile.sh` reconciles a milestone against git truth by
   **reading those finalized reports** (`task-close.md`'s `outcome` field is exactly how a Task that
   shipped a decision instead of a diff is told apart from one that simply never shipped). A deleted
   Task is not "removed from the milestone" — it is removed from the evidence the reconciliation is
   computed from, silently, with no way to tell the difference after the fact between "never happened"
   and "happened, then erased."
3. **The refusal set any real implementation would need narrows its own legitimate target to
   nothing worth having.** For deletion to be safe at all it would have to refuse: any open child, any
   child at all unless re-parented first, a finalized execution report, a merged MR attributed to the
   item, and the item being anything but already-closed. An item clearing every one of those bars —
   closed, childless, report-free, no merged code — is already fully inert: it costs nothing left as a
   closed record, and closing already achieves everything deletion would have bought (off every open
   board, out of every dispatch-eligible list). The tool would exist to shave one closed row off a list,
   at the permanent cost of an irreversible operation, five hard-refusal branches, and its own oracle
   test suite to keep them all honest.

No source that already audits real tool-surface gaps — `docs/mcp-coverage-matrix.md` (the #279/#280
sweep this Issue's other Tasks work from) — ever flagged item deletion as an operation gap; the claim
predates that audit and was never load-bearing for it. **Outcome: the word was removed from
`core/workflow.md` §3 and `architect/SKILL.md` §5 instead of building the tool** — the authority never
existed in code, and now it does not exist in prose either.
