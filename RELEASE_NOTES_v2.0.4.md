# v2.0.4 Release Notes

## Version Summary

**v2.0.4** is a **patch release spanning the core and tooling layers.** Parallel dispatch now gets real worktree isolation — requested at dispatch and enforced by a new hook, rather than declared in a settings file and never created — and, once that isolation is confirmed, continuous scheduling replaces the round barrier so a slow sub-session no longer holds up its peers, with the barrier surviving only where isolation cannot be confirmed. It also makes the Architect's human-facing gates discoverable, gives `pipeline_list` a bounded default behind a real `maxPages` lever, fixes a heredoc blind spot in the commit-message guard while narrowing its closing-keyword rule to GitLab's own grammar, validates execution-report fields at finalization time (refusing malformed mined values), enables post-finalization report correction with an audit trail, adds server-stamped dispatch windows, moves adoption/follow-up answers into the JSON fence for reliable parsing, establishes a decision-outcome field for Tasks shipping no code, enforces the MCP role permission matrix on server calls, and strengthens the pagination contract against a server's per_page cap.

## Tooling

**Report finalization and validation.** `report_finalize` now requires its `fields` argument and type-validates each mined field against the schema, refusing prose in structured positions. A new Architect-only tool `report_correct_mined_fields` can amend a finalized report's mined values with server-stamped timestamps and an audit trail, enabling repair of already-published reports.

**Dispatch window integrity.** The two dispatch-window tools now stamp `started` and `ended` from the server's own clock instead of accepting hand-typed timestamps, eliminating drift and making all windows immutable after close. A crashed dispatch that leaves a window open is automatically swept by `report_finalize` and marked for detection.

**Adoption and follow-up answers.** The two authored answers (`adoptionEntryText` and `followUpsText`) move from prose paragraphs surrounding the report into ordinary fields inside the JSON fence, making them reliable for mechanical reading by consumers at release time. A one-off migration script is provided for existing reports.

**Decision outcomes without a diff.** A new optional `outcome` field on the report records when a Task shipped no code as a conscious decision (`no-change`) or absorbed by another Task (`absorbed: <iid>`). The release checklist's reconciliation script uses this to distinguish correct zero-diff decisions from defects.

**MCP role permission matrix.** The server now enforces the ROLE_TOOL_MATRIX on every call, refusing Architect-only operations from execution roles at the tool level before handlers run.

**Pagination contract.** `restPaginated` now reads GitLab's own `X-Next-Page` header to detect page termination instead of inferring from page length, closing the hole a per_page cap at the server would otherwise leave open. Every test stub that serves paginated endpoints must now emit the header.

**Cross-repository Issue filing.** `sibling_issue_create` (Architect-only) opens the channel that `core/workflow.md` §7 authorizes for filing Issues into sibling projects when local tracker scope cannot hold the fact — a rare, deliberate operation, never generalized to arbitrary cross-project writes.

**Pipeline job listing.** `pipeline_jobs` lists the jobs of one pipeline by id, filling the gap that `job_log` and `job_retry` had — both take a job id that no prior tool could produce.

**Project settings read.** `project_settings_get` (Architect-only) reads the six merge-gate fields from a project's own settings, enabling the release checklist's step 2 (merge-gate re-check) to verify them mechanically instead of by hand.

**Pipeline listing bounded, `maxPages` exposed on eight readers.** `pipeline_list` now returns only the newest page by default instead of paginating to a project's complete pipeline history — pass `maxPages` explicitly where more is genuinely needed. The same escape hatch is now exposed on seven other paginated tools (`milestone_list`, `milestone_items`, `pipeline_jobs`, `variable_list`, `label_events`, `mr_list`, `comments_list`) that could previously refuse on the pagination safety bound with no way to raise the very limit their own refusal named.

**Commit-message guard's heredoc blind spot closed; closing-keyword window narrowed.** `commit-message-guard.cjs` can now see a closing-keyword reference hidden inside a `-F <file>` commit built from a same-command heredoc, where it previously read nothing from disk and let the commit through unrefused. Separately, the closing-keyword pattern shared by the guard, the CI merge-gate job, and `mr_merge` is narrowed to match GitLab's own connective grammar exactly, so a harmless phrase like "closed by #272" no longer gets flagged as though it would auto-close a tracker item.

## Core

**A follow-up's dependency rule.** The distinction between **known** and **inferred** dependencies is moved from the field (a ban on all dependsOn for follow-ups) to the judgment (a ban on guessed, unobserved dependencies). `work_item_create` now derives `blocked` automatically at creation time for any follow-up with a recorded dependency, matching the behavior of every other item.

**Shared resources vs. dependencies.** A shared file or directory surface is no longer counted as a dependency in the pre-run requirements consistency check; it is a merge conflict, not an ordering edge. `core/workflow.md` §7 and §11 are restated with that distinction clear.

**Worktree isolation for parallel dispatch, named and enforced.** `core/workflow.md` §11 now names the `Agent` tool's `isolation: "worktree"` parameter as the mechanism for a parallel dispatch batch and requires the Architect to confirm isolation before running one, degrading to serial dispatch when it cannot; a new `PreToolUse` hook denies a dispatched role's branch-switching commands against the shared main checkout. Follows a real incident on this project where two roles ran in parallel against one shared checkout and one clobbered the other's uncommitted work.

**Continuous scheduling replaces the round barrier under confirmed isolation.** Once worktree isolation is confirmed for a parallel batch, the Architect no longer waits for a whole round to return before dispatching the next admissible Task — each return's handoff acceptance, merge, and frontier recompute run through one short critical section and dispatch continues immediately, up to the parallelism cap. Without confirmed isolation, the round barrier is unchanged, shared-checkout check included.

**Human gates made discoverable.** The Architect's own SKILL.md now names all four human-facing gates with a criterion for choosing between them, and offering the fitting gate becomes a standing duty rather than something the user has to ask for.

## Project-internal

Internal defect repairs, documentation accuracy updates, and contract coverage enhancements to support the tooling changes above.

