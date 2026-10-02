# Decisions & History — `core/workflow.md`

Companion to `core/workflow.md`, mirroring its structure (`docs/instruction-authoring.md`'s rule: an instruction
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
   **reading those finalized reports** (the report's `outcome` field (`docs/task-report.md`) is exactly how a Task that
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

## §9 — Execution roles are not provisioned above Developer (decision record)

**Rejected: provisioning execution roles at a level that clears the "privileged operations" wall
instead.** Managing a project's CI/CD variables sits above an execution identity's project role,
whatever its token scope (`field-notes.md` §6; the instruction keeps the rule that the Architect
performs it). GitLab CE has no "manage CI/CD variables" permission separable from Maintainer, which
also grants push/merge to protected branches. Raising an execution role to clear the wall would
silently convert a platform-enforced merge-gate leg (`core/workflow.md` §6) back into human
discipline, and would grant standing read access to every masked variable — the value-read endpoint is
gated at the same level, and masking only affects job-log output, not API reads. This follows from the
project-role fact `project_params.md` already records, so no new slot or restatement was needed.

## §10 — `worktree-isolation-guard.cjs` withdrawn (history)

The hook used to deny a dispatched sub-session's own branch-mutating git commands (`checkout`,
`switch`, `stash`, `reset`, a force-moving `branch -f`) run against the shared main checkout. It is now
a single unconditional `allow()`, still wired so `check-hooks-wired.cjs` has nothing to flag and a
future genuine signal has a home to land in.

* **First mechanism, transcript banner ("role resolution removed").** Measured to resolve confidently to
  the orchestrating Architect's own last banner from inside a dispatch, every time.
* **Second mechanism, `CLAUDE_CODE_CHILD_SESSION` in the process environment.** Believed to identify a
  dispatched context. Disproven by measuring the TOP-LEVEL interactive Architect session's own Bash
  environment (`docs/decisions/field-notes.md` §7): the variable identifies "launched by Claude Code", never
  "dispatched", so the guard denied the Architect's own ordinary main-checkout work.
* **No replacement signal exists.** `CLAUDE_CODE_SESSION_ID` is identical between a dispatched
  sub-session and its own top-level launch (measured); `transcript_path`, the one remaining
  `PreToolUse` payload field, is exhausted by the same evidence as the banner mechanism — read from
  inside a dispatched sub-session, its content is not scoped to that sub-session either. No environment
  variable and no payload field this project has found distinguishes the two.
* **A signal-free alternative was weighed and rejected on its own merits:** denying a branch-mutating
  verb whenever any linked worktree exists (plain `git worktree list`) would deny the Architect's own
  recovery work at exactly the moment an active worktree-isolated dispatch makes that recovery
  necessary.
* **Consequence.** The invariant the hook enforced is enforced by instruction text alone again, exactly
  as before the hook first existed. The account of the measurements behind the first two bullets is in
  `field-notes.md`'s companion record, `docs/decisions/field-notes.md` §7.

### Why the guard classification stays in `core/workflow.md` §10

The "Boundary vs. detector" concept, its review consequence and the per-guard classification stay in
the instruction: `reviewer/SKILL.md` §5 tells the Reviewer to read that classification before scoring a
gap in a guard, so it is rule input, not rationale. Only the worked example moved here.

**Worked example (closing keyword).** A closing keyword is inert on a task branch — GitLab acts on it
only once it reaches the default branch, and for a dispatched agent the only route there is the merge
call itself. `mr_merge` (`core/workflow.md` §6) is therefore this property's **boundary**: it
re-fetches the MR's title/description and every commit in range and refuses the merge on a hit.
`mr_create`/`mr_update`'s own check, the commit-time hook (`commit-message-guard.cjs`), and a project's
own CI check (where wired) are each an early **detector** for the same property, in ascending order of
cost-per-miss — none needs to be complete, since `mr_merge` still refuses regardless.

## §3 — this project's `status::closed` route, retired (history of an override)

Until the `v1.16.0` self-re-vendor this project deviated from the vendored §3, routing Tasks to
`status::closed` as a terminal label instead of removing the status label at close. The deviation was
retired at the `v1.16.0` adoption: `status::closed` and the dead `status::in-progress` were both swept
off every Issue/Task and deleted from the project (`docs/decisions/project_params.md` §2 records the
history-anonymization cost that deletion accepted). `.claude/workflow_overrides.md` §3 now states only
the surviving rule: `item_close`'s terminal step, no deviation.

## §6 — the review-skip carve-out for measurement-only MRs (Task #516)

Twice in one run (#511, #512) the Reviewer could not independently re-verify the central claim of an MR
it was auditing, because that MR's entire value **was** a measurement — an independent re-run would be
the same model executing the same measurement a second time, no second pair of eyes to buy. The decision
taken (2026-09-05): **the Reviewer is not given a credential path to re-run one** (no `reviewer.pat` in
any script's PAT resolution order, no cross-project read channel — the precedent of #491 stands
untouched), so a genuinely measurement-only MR is **not reviewed at all**, and that skip is written down
as a rule rather than left as a per-MR judgment call ("skip it by hand this time" is exactly the
unmeasurable gate `core/workflow.md` §5 warns against). The rule itself — `review::not-applicable`,
Architect-only, checked by `mr_merge` against the diff — is in `.claude/workflow_overrides.md` §6.
