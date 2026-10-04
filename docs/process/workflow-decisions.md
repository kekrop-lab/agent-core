### PROC-WF-1 — The branch and its Draft MR are opened together at dispatch time
- **kind:** info

A push that lands before GitLab has observed an MR for its branch spawns a plain branch pipeline (`$CI_PIPELINE_SOURCE == "push"`) next to the MR pipeline that the same push triggers once the MR exists: two pipelines for one push.
With the MR open from the first push, every later push on that branch yields exactly one pipeline. A consumer's own `rules:` must not spawn a duplicate branch pipeline regardless of MR state, or the saving does not materialize.

### PROC-WF-2 — Deleting an Issue or Task is not an Architect authority and no tool implements it
- **kind:** info

The claimed deletion authority never had a `work_item_delete` tool behind it and was removed from the instruction text instead of being built.
Every legitimate reason to retire a mis-filed or duplicate item is already served without loss: `item_close` removes it from every open view and from dispatch eligibility, `work_item_update` re-parents a wrongly filed Task, the `blocked` family covers "not now", and `item_reopen` exists because a closed item is not gone.

### PROC-WF-3 — Deleting a work item would destroy evidence that other machinery reads
- **kind:** info

Deleting a project label anonymizes its history: the `resource_label_events` rows survive but each row's `label` becomes `null`.
Deleting a work item is the same class of act one level up. It also takes the item's label trail, its `handoff::done` and status history, and any `kekrop-task-report/1` comment finalized on it.
`tooling/milestone-reconcile.sh` reconciles a milestone against git truth by reading those reports, so a deleted Task would be removed from the evidence with no way to tell "never happened" from "happened, then erased".

### PROC-WF-4 — A safe deletion tool would have no legitimate target left
- **kind:** info

A safe deletion would have to refuse any child, a finalized report, a merged MR attributed to the item and any item that is not already closed.
An item clearing all of those bars is inert as a closed record, and closing already takes it off every board and dispatch list. The tool would cost an irreversible operation, five hard-refusal branches and its own test suite to hide one closed row.

### PROC-WF-5 — Execution roles are not provisioned above the Developer project role
- **kind:** info

Managing CI/CD variables sits above an execution identity's project role, and GitLab CE has no such permission separable from Maintainer, which also grants push and merge to protected branches.
Raising an execution role would turn a platform-enforced merge-gate leg back into human discipline and would grant standing read access to every masked variable, since masking affects job-log output only and not API reads. The Architect performs CI/CD variable management.

### PROC-WF-6 — worktree-isolation-guard.cjs unconditionally allows because no signal tells a dispatched session from the Architect
- **kind:** info

The hook once denied a dispatched role's branch-mutating git commands (`checkout`, `switch`, `stash`, `reset`, a force-moving `branch -f`) against the shared checkout. It is now a single `allow()`, still wired so `check-hooks-wired.cjs` flags nothing and a future real signal has a home.
Both mechanisms tried failed: the transcript banner resolves to the orchestrating Architect, and `CLAUDE_CODE_CHILD_SESSION` is set in the top-level session too (PROC-NOTES-4). The invariant is again enforced by instruction text alone.

### PROC-WF-7 — Denying branch verbs whenever a linked worktree exists was rejected for the isolation guard
- **kind:** info

The signal-free alternative (plain `git worktree list`) was rejected on its own merits: it would deny the Architect's own recovery work in the main checkout at exactly the moment an active isolated dispatch makes that recovery necessary.

### PROC-WF-8 — A property's boundary guard is told apart from its early detectors, and that classification stays in the instruction
- **kind:** info

The Reviewer reads the "Boundary vs. detector" classification in `core/workflow.md` before scoring a gap in a guard, so it is rule input and not rationale.
Example: a closing keyword is inert on a task branch because GitLab acts on it only on the default branch. `mr_merge` is the boundary: it re-fetches the MR title, description and every commit in range and refuses on a hit. `mr_create` and `mr_update`, the commit-time hook `commit-message-guard.cjs` and a project CI check are early detectors; none needs to be complete.

### PROC-WF-9 — This project follows item_close's terminal step with no status::closed route
- **kind:** info

The project once routed Tasks to a terminal `status::closed` label instead of removing the status label at close. The route was retired: `status::closed` and the dead `status::in-progress` were swept off every Issue and Task and deleted from the project, accepting the history anonymization of PROC-WF-3.
`.claude/workflow_overrides.md` states only the surviving rule.

### PROC-WF-10 — A measurement-only MR is not reviewed, by a written and checked rule
- **kind:** info

An MR whose whole value is a measurement cannot be independently re-verified: a re-run is the same model executing the same measurement again. The Reviewer is deliberately given no credential path to re-run one (no `reviewer.pat` in any script's resolution order, no cross-project read channel).
The skip is therefore a rule, not a per-MR judgment: the Architect alone adds `review::not-applicable` to the MR, and `mr_merge` checks it against the diff. A Task whose diff is anything but a pure measurement gets the ordinary Reviewer dispatch.
