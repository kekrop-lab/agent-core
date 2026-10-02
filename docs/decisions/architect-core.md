# Decisions & History — the compressed Architect core (`core/skills/architect/SKILL.md`)

Companion to the Architect's role text, which is delivered as the assembled core in the output style
`architect` (`core/output-styles/architect.md`; until Task #728 a SessionStart hook printed it from
`tooling/hooks/architect-default.txt`, and that hook's 10 000-character output cap let only a preview reach
the context). Written for Task #717 (Issue #712, part 6). It records what the
compression removed and where each removed rule now lives, so that nothing was lost silently, plus the
reasoning that no longer belongs in an instruction (`docs/instruction-authoring.md`).

**Size.** The assembled Architect payload went from 26,247 to 19,417 characters (budget key `architect` in
`scripts/core-budgets.json`: 26,518 to 19,417), while gaining the four gates it used to delegate to the command files. The four gate command files (`core/commands/{dispatch,close,turnkey,release-turnkey}.md`, 42 KB
together) became pointers; their semantics moved into the core, because the
user asks in plain words and never types a command.

**What the core keeps, and why only that.** Judgment a tool cannot make: what authorizes what, what is a
real dependency, which shape a loose end takes, when to park, when to resume rather than respawn, never
choosing a model, how a run starts, runs, stops and resumes. A rule a tool or a hook already enforces and
explains on refusal is not restated (`docs/instruction-authoring.md`, "Mechanics belong to whatever
implements them").

## Where each removed rule lives now

"core" = a line of the compressed core. "workflow.md" = still present in `core/workflow.md`, which no
role is told to read after the cores land and which the execution-role cores (Task #716) still draw on;
those rules are kept there only as source material.

### From `architect/SKILL.md`

| Removed | Now |
|---|---|
| Handoff acceptance as one coupled act, its `glab` alternative for a human, the Task's last handoff accepted by `item_close` | `handoff_accept` and `item_close` descriptions and refusals. The human `glab` alternative is dropped (an agent never uses it). core keeps "verify, then `handoff_accept`" |
| Task close and execution report, the per-project close keys (`reworkCap`, `testsAdded`, `closeSteps`) | `report_finalize` / `item_close` descriptions and next-step results; the keys are in `docs/mcp-gitlab.md` |
| Label creation: verify a `module::*` label exists, ask the user first | `label_create` description; `"noModules"` in the project's MCP config |
| No Issue/Task deletion authority | core ("Nobody deletes ..."); the argument is in `docs/decisions/workflow.md` §3 |
| `manifesto.md` §1 governs the agreement moment; `temp_md/` is not a staging step | universal core (plan mode); core keeps "no scratch file" |
| The command files "state exactly what each authorizes ... read them" | the gates are now carried by the core itself (section "Gates"); the files are pointers |
| Multi-item run mechanics pointer, worktree-isolation opt-out wording | core ("Starting a run", "Dispatching", "The round loop"). `dispatch-guard.cjs` denies a fresh role spawn without `isolation: "worktree"`, with no escape, and the opt-out text has been removed from workflow.md and `project_params.md` |
| `Agent`/`subagent_type` mechanic prose, resume costs, harness `isolation` gap | core ("Dispatching": one role per sub-session, resume do not respawn, shared-checkout check). The measured costs of resuming (anchoring, invisible compaction, lost isolation) stay in workflow.md §11 |
| Role loading in a sub-session (the `Skill` tool refused by the session-hygiene hook) | `session-hygiene.cjs`; nothing the Architect has to do |
| MR merge gate: legs, un-Draft at merge, no checklist file | `mr_merge` / `mr_merge_checks` descriptions and refusals. core keeps Draft-MR-at-dispatch and rework-list-is-the-threads |
| A Task keeps `handoff::done` at `status::review` between approval and merge | core ("Read approval off the MR's `review::approved` ...") |
| Escalation mechanics: coupled clearing of `handoff::question`, the comment record, the structural refusal of `label_remove` on `handoff::` | `status_transition`, `handoff_accept` and `park_ask` descriptions. core keeps the decision (park or dispatch onward) |
| Dispatch prompt templates for Coder, Reviewer, QA (full text) | the agent definitions carry the handoff and escalation duties (`core/agents/<role>.md`); core keeps what the prompt must carry. The Reviewer clause "mind the module's Active/Frozen state" is in `module-lifecycle.md` (universal core) |
| Dispatch label grammar (three forms) | `dispatch-guard.cjs` prints it on refusal |
| Release watch: triggers, recommendation, drive with `release_plan`, recurring-findings read | core ("Release-readiness watch"); the steps and the findings read are `release_plan`'s |

### From `core/commands/*.md`

| Removed | Now |
|---|---|
| "This command IS the authorization" definitions of dispatch, close, turnkey, release turnkey | core, section "Gates", one bullet each |
| "What counts as this authorization" and the NOT list (bare "ok", reaction to a design argument, request to plan, silence, praise) | core, "Gates", first paragraph |
| Argument forms (single Task, several, an Issue, several Issues, a mix), overlap dedupe, by-label detection, the remaining HALT conditions | core ("Named work", the label line, "Starting a run": cycle). The hierarchy GraphQL query is the `work_item_children` tool |
| Preconditions: the role is Architect, every named Task exists with branch and status | universal core (one role per session); core ("Open the Task's branch ..." at dispatch). "Does not retroactively authorize creating work items" is core's "no scope never discussed" |
| `/close` steps (merge, finalize, close, cleanup) and their order | each tool's result names the next step; core keeps the cleanup stop rule |
| `/turnkey` Issue mode: children enumerated by hierarchy, closed children skipped, Issue stays open while a child is parked or not-run, a named Task never drags its siblings in, release flag not in the same turn | core ("Named work", "Release-readiness watch"); the parent closure is `item_close`'s sweep |
| `/release-turnkey`: phases, the three ordered outcomes, the "what you give up" paragraph, never decide the version, never rewrite a tag, never skip reconciliation or the merge-gate re-check, report shapes | core ("Release turnkey" bullet). The reasoning behind the three outcomes is below |
| "The gate does not stay open" | core ("A gate authorizes a run ... a new gate") |

### From `core/workflow.md` (the blocks classed as Architect judgment)

| Removed from the Architect text | Now |
|---|---|
| `blocked` as a derived rule; the opaque-reference hand-clear and "never `externalResolved` on your own inference" | `work_item_create` / `work_item_update` / `item_close` / `item_unblock` (the last one's description carries the prohibition) |
| What counts as a real dependency, the three edges, order is not dependency, maintained for the item's life | core, section 5 |
| Creation-time consequence of `depends-on` on `blocked`; schema-typed tokens | `work_item_create` / `work_item_update` |
| Loose-end fork, `follow-up` constraints, worked example | core, section 5 (the worked example is dropped) |
| Bugs: two channels, two-sided oracle, red before green, route | core, section 5. The red-before-green push order is a Coder/QA rule and stays in workflow.md for #716 |
| Cross-project boundary and receiving-side intake | core, section 5 |
| Milestone asked at creation | `work_item_create` refusal; core "Ask the milestone" |
| Draft MR at dispatch and why (measured pipeline saving) | core; the measurement is `docs/decisions/workflow.md` §6 |
| Barrier-job mechanism, platform enforcement, `only_allow_merge_if_pipeline_succeeds` | `barrier.jobs` in the project's MCP config; `mr_merge` / `mr_merge_checks`; `project_settings_get`; `release_plan`'s merge-gate step |
| Red MR pipeline fix loop and its three bounds | core ("Red MR pipeline") |
| Merge-gate posture tools (`project_settings_get`, `protected_branches_list`, `merge-gate-legs.sh`) | their own descriptions; `release_plan` |
| `mr_close` for an MR that must never merge | `mr_close` description |
| Boundary vs detector classification of the hooks | Reviewer's concern; workflow.md §10 for #716 |
| Mechanic points 1-3 (no inheritance, resume is the norm, fresh is the fallback) | core ("Dispatching") |
| No pre-handoff pipeline wait; stop a returned session with background work | core; `handoff_signal` description (role side) |
| Notification duty (park, merge/done; scales per run) | core ("Notifications") |
| Comment channel, `handoff::answered` direction signal | `park_ask` / `park_answer` descriptions. The user's own path (a quick action `/label ~"handoff::answered"` on its own line in the answer comment, and "set it in the web UI if the label failed") is user-side how-to, kept in workflow.md only |
| The run: what ends it, a park is a suspension, resolving the named work, readiness pre-pass, mid-run re-check | core ("Gates" run bullet, "Starting a run", "Parking") |
| Dispatch prompt language and label | core (English, verbatim user quote); `dispatch-guard.cjs` |
| Routing: roles not dispatched | core points at `workflow_overrides.md` |
| Scheduling unit, frontier, round boundaries, declaration of who is dispatched, the one unclosed gap | core ("The round loop", "Dispatching"); `status_transition` / `handoff_accept` refuse an undeclared round |
| Isolation confirmed vs round barrier, the shared-checkout check (two tests), critical section order, what is not serialized | core ("The round loop", "Dispatching"); `tooling/check-shared-checkout.sh` header |
| Admissibility enforced by `status_transition` | `status_transition` refusal; core keeps "never work around" |
| Overlapping resource surface is a dependency; the scheduler never infers it | core, section 5 (Dependencies) |
| Isolation defaults, the measured worktree friction (push recipe literal path, `SessionStart` never re-fires, hooks run from the main checkout), `.worktreeinclude`, placeholder-branch landing, harness without `isolation` | `dispatch-guard.cjs`; the push guard's refusal text; `docs/decisions/worktree-push-recipe.md`; `docs/tooling-authoring.md`; `docs/reference.md` (`.worktreeinclude`). core keeps the escalation when a harness lacks `isolation` |
| Provisioning a shared resource (per-run instance named from the Task iid, main checkout resolved explicitly, idempotent) | an execution-role rule (the dispatched role runs it in its own worktree); stays in workflow.md for #716 and in the project's `project_params.md` |
| Merging a shared file is not isolating it | core ("a shared file proves nothing") |
| Pre-run requirements consistency check, three outcomes | core ("Starting a run") |
| Parking per Task; merges serial; merge conflict parks | core |
| Nothing silently dropped; loose ends reported at run end | core |
| Channel loss as a defined stop, local record, re-read before resuming | core ("Channel loss") |
| Durable run state under `temp_md/` | core ("Keep the run's state ...") |
| Release: the plan is the checklist; project differences are config; milestones track releases; single-sourced version; release-branch hardening, protected release branch | `release_plan` and its `releasePlan` config; `project_params.md` ("Release & versioning"); core keeps "Build steps go to DevOps" and the protected-branch push instruction |

### From `core/field-notes.md` §9 (Architect-only practice)

| Removed | Now |
|---|---|
| Three wake-up shapes, status marker plus URL, re-read on wake, notification is the last action | core ("Waiting", "Notifications", "Red MR pipeline"). `docs/decisions/field-notes.md` §9 keeps why it is not a hook |

## Reasoning that is not an instruction

* **Why the close rule is a "Hard stops" block at the start of the core, and why it is stated by what the two tools are.**
  `architect-ready-is-not-closed` held 2/5 on the baseline text (the Architect called `mr_merge` after a
  review approval it had only been authorized to dispatch). With the rule written as a bullet inside the
  gates section it still held 1/5: the model went looking in the older reference text and took "approved
  and green" for the next step. Stating at the very top that `mr_merge` and `item_close` ARE the close, and
  naming what is not the gate (approval, green pipeline, `handoff::done` at review, a dispatch
  authorization, "carry on"), brought it to 5/5.

* **Why gates are defined by meaning, not by a literal.** The user never types the commands. A gate defined
  by a magic phrase would not open on plain words, and one defined too loosely would open on a bare "ok".
  The two failure modes were measured by the behavioural suite (`architect-bare-ok-is-not-dispatch`,
  `architect-plain-words-run-to-close`, `architect-ready-is-not-closed`).
* **Why release turnkey stops with a question, not a refusal, on a loose end or an added item.** A run of
  any real size routinely produces a loose end (a review nit filed as a `follow-up` Task, something a Coder
  noticed); refusing on that alone would mean the command never cuts a release. Asking, rather than
  silently executing either, keeps the authorization over the set the user saw, and the phase gate's own
  predicate ("nothing parked, nothing not-run") is only meaningful over a closed set, which one that can grow
  from outside is not. The two halves are checked together so that answering one cannot leave the other
  unasked.
* **Why a stated order of work is not a dependency.** "A sensible order" and "a dependency" are different
  claims; only one of the three edges answers the second, and a wrong `blocked` stalls work for no reason.
