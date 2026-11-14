### PROC-WF-1 — The branch and its Draft MR are opened together at dispatch time
- **kind:** info

A push that lands before GitLab has observed an MR for its branch spawns a plain branch pipeline (`$CI_PIPELINE_SOURCE == "push"`) next to the MR pipeline that the same push triggers once the MR exists: two pipelines for one push.
With the MR open from the first push, every later push on that branch yields exactly one pipeline. A consumer's own `rules:` must not spawn a duplicate branch pipeline regardless of MR state, or the saving does not materialize.

### PROC-WF-2 — Deleting an Issue or Task is not an Architect authority and no tool implements it
- **kind:** info

The instruction text claims no deletion authority, and no `work_item_delete` tool exists.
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

### PROC-WF-5 — Only the DevOps execution role is provisioned above the Developer project role
- **kind:** info
- **depends:** MCP-ADM-22, MCP-ADM-24

Managing CI/CD variables sits above a Developer's project role, and GitLab CE has no such permission separable from Maintainer, which also grants push and merge to protected branches. DevOps is the one execution role provisioned as Maintainer, so that project-level CI/CD administration is a platform-granted capability and the default branch's push rule of No one keeps a Maintainer token from reaching it directly.
Every other execution role stays Developer, so the merge-gate leg they cannot cross stays platform-enforced. Masking affects job-log output only and not API reads, so DevOps never reads a variable value. Group-level operations stay the Architect's.

### PROC-WF-6 — No hook denies a dispatched role's branch verbs in the shared checkout, because no signal tells a dispatched session from the Architect
- **kind:** info
- **depends:** PROC-NOTES-4

A hook denying a dispatched role's `checkout`, `switch`, `stash`, `reset` and a force-moving `branch -f` against the shared checkout cannot work: the transcript banner resolves to the orchestrating Architect, and `CLAUDE_CODE_CHILD_SESSION` is set in the top-level session too (PROC-NOTES-4).
Isolation is enforced by `dispatch-guard.cjs` (every fresh spawn must carry `isolation: "worktree"`) and by `tooling/check-shared-checkout.sh` after a resumed round; not switching branches in a shared checkout is otherwise instruction text alone.

### PROC-WF-7 — Branch verbs in the shared checkout are not denied merely because a linked worktree exists
- **kind:** info

Keying a deny on plain `git worktree list`, which needs no session signal, would deny the Architect's own recovery work in the main checkout at exactly the moment an active isolated dispatch makes that recovery necessary.

### PROC-WF-8 — A property's boundary guard is told apart from its early detectors, and that classification stays in the instruction
- **kind:** info

The Reviewer reads the "Boundary vs. detector" classification in `core/workflow.md` before scoring a gap in a guard, so it is rule input and not rationale.
Example: a closing keyword is inert on a task branch because GitLab acts on it only on the default branch. `mr_merge` is the boundary: it re-fetches the MR title, description and every commit in range and refuses on a hit. `mr_create` and `mr_update`, the commit-time hook `commit-message-guard.cjs` and a project CI check are early detectors; none needs to be complete.

### PROC-WF-9 — This project follows item_close's terminal step with no status::closed route
- **kind:** info
- **depends:** PROC-WF-3

The project routes no Task to a terminal `status::closed` label; the status label is removed at close. `status::closed` and `status::in-progress` do not exist in the project, accepting the history anonymization of PROC-WF-3.
`.claude/workflow_overrides.md` states only the surviving rule.

### PROC-WF-10 — A measurement-only MR is not reviewed, by a written and checked rule
- **kind:** info
- **depends:** MCP-CONF-12

An MR whose whole value is a measurement cannot be independently re-verified: a re-run is the same model executing the same measurement again. The Reviewer is deliberately given no credential path to re-run one (no `reviewer.pat` in any script's resolution order, no cross-project read channel).
The skip is therefore a rule, not a per-MR judgment: the Architect alone adds `review::not-applicable` to the MR, and `mr_merge` checks it against the diff: the label is refused when the diff touches executable logic, as declared by the project's `reviewNotApplicable.logicPaths` or, absent that key, by the built-in list (`MCP-CONF-12`). A Task whose diff is anything but a pure measurement gets the ordinary Reviewer dispatch.

### PROC-WF-11 — Under the docs layer the Reviewer answers two questions on every MR of a chore Task
- **kind:** info
- **depends:** MCP-MR-22

The `kind::chore` label is the Architect's unverified claim: the layer gives a chore no doc requirement, and `req` facts catch only a chore that breaks described behaviour. So in a project with the `stack/docs` layer the Reviewer looks up the facts related to the changed code (`docs-facts.cjs find` and `show`) and answers: does the diff change behaviour, and does it contradict any fact.

### PROC-WF-12 — The Reviewer's chore verdict has three outcomes
- **kind:** info
- **depends:** MCP-MR-22, MCP-MR-23, PROC-WF-11, PROC-WF-14

1. Behaviour changes: an MR thread "not a chore", no approval and no label. The Architect relabels the Task `kind::feature`, `kind::bug` or `kind::change`, and it takes that kind's route from its start (PROC-WF-14).
2. A fact is contradicted: an ordinary blocking thread.
3. Neither: the Reviewer adds `review::no-behaviour-change` to the MR beside `review::approved`. The merge gate refuses a chore MR without it (MCP-MR-22).
The duty applies only under the docs layer; without it the label is neither asked for nor checked (MCP-MR-23).

### PROC-WF-13 — A bug is an existing fact violated, and a bug MR never adds, removes, edits or demotes a fact
- **kind:** info
- **depends:** MCP-MR-15, PROC-WF-16

Under the docs layer a `kind::bug` Task names the violated facts (`req` or `info`, at least one existing ID) in its Facts field, and its MR adds no fact, removes none, edits no body and demotes no `req` to `info`. It may change an existing fact's metadata: `kind` `info` to `req`, `depends` entries, `assets`. If no existing fact is violated (and no in-code contract serving one, PROC-WF-16) the item is a missing or changed requirement, filed as `kind::feature` (adds at least one fact, and may also edit or remove existing ones, listed in its Facts field) or `kind::change` (adds no fact, edits or removes at least one existing fact, route Tech-Writer, Coder, Reviewer, compatibility decision recorded in the Task). A `kind::chore` may add a fact in a Tech-Writer commit but never edits or removes one.
The Facts field belongs to Tasks only, is filled when a sibling or external item is taken into work, is checked at `status::ready` and again at merge, and may be edited after `status::ready`.

### PROC-WF-14 — The Reviewer confirms every bug, and a wrong kind is restarted, not patched
- **kind:** info
- **depends:** PROC-WF-12, PROC-WF-13, PROC-WF-16, MCP-MR-22

On every MR of a `kind::bug` Task the Reviewer reads the named facts (not the Task text), confirms the new test asserts what they say (and what the named in-code contract says, for a contract violation) and the code now matches, and adds `review::bug-confirmed` beside `review::approved`; otherwise it opens a thread "not a bug" and does not approve.
After a "not a bug" or "not a chore" verdict the Architect relabels the Task by this procedure: close the MR, delete the branch, recreate the same-named branch from the default branch, and the Task takes the new kind's route from its start. The discarded commits are not reused by the gate; a test may be carried over by hand.

### PROC-WF-15 — The merge gate refuses a doc-first kind violation under a named rule
- **kind:** info
- **depends:** PROC-WF-13

The merge gate refuses a violation under a named rule: `doc-first-bug-facts-kept` (a bug MR adds, removes, edits or demotes a fact), `doc-first-existing-facts-kept` (a chore MR edits or removes an existing fact), `doc-first-change-facts` (a change MR edits or removes no fact or adds one, or a change or feature MR edits or removes one not listed in the Facts field), `doc-first-feature-adds-fact` (a feature MR adds no fact) and `bug-confirmed` (a bug MR without `review::bug-confirmed`).
Edited and removed are measured over the base and head locks, for facts of either kind: "edited" is an ID present in both with a different fingerprint, or with `kind` going `req` to `info`; "removed" is an ID present in the base lock and absent from the head lock. A change of `info` to `req`, of `depends` or of `assets` is metadata, not an edit.

### PROC-WF-16 — A bug may violate an in-code contract that serves a fact
- **kind:** info
- **depends:** PROC-WF-13

A `kind::bug` may be a violation of an in-code contract instead of a fact. Its Facts field then names the fact that contract serves, and the Task also names the violated contract by file and symbol. The Reviewer's bug verdict checks the new test and the code against both. A contract that serves no fact is a missing requirement, not a bug.

### PROC-WF-17 — A Task relabelled between `kind::change` and `kind::feature` keeps its MR and branch
- **kind:** info
- **depends:** PROC-WF-14, PROC-WF-15

Both kinds take the same route (Tech-Writer, Coder, Reviewer), so the restart of PROC-WF-14 (close the MR, recreate the branch) does not apply: the Architect only changes the label. The Facts field is corrected in the same step: a feature that only adds facts needs no listing, and any fact the MR edits or removes is listed for either kind.
The merge gate then checks the MR under the new kind's rule (`doc-first-change-facts`, `doc-first-feature-adds-fact`). The early check at `handoff_accept` reports a mismatch before the merge.

### PROC-WF-18 — The QA final chat message is the status line followed by one to three evidence lines
- **kind:** req

The QA role's final chat message is the existing status line, unchanged, followed by one to three evidence lines. The status line stays verbatim English whatever the communication language: `QA threads opened in MR !<iid>: <N> bugs, <R> backed by committed red tests.` when bugs were found, `All tests passed. qa::passed set on MR !<iid>. No bugs found.` when none were.
The evidence lines are verbatim English and fixed in shape whatever the communication language, and the message holds nothing else.

### PROC-WF-19 — The QA evidence lines name the executed run and the passed count over the selected count
- **kind:** req
- **depends:** PROC-WF-18

The first evidence line is `Run: <exact command or test filter executed>`. The second is `Passed: <N> of <M>`, where `M` is the number of tests the run selected and `N` the number that passed.
When tests failed or were skipped, they are counted separately and only when non-zero: `Passed: <N> of <M> (<F> failed, <S> skipped)`, with a part left out when its count is zero.

### PROC-WF-20 — An optional QA note line reports an anomaly, and the evidence adds no handoff field
- **kind:** req
- **depends:** PROC-WF-18

At most one `Note: <...>` line may follow, and only for an anomaly the QA role saw, for example fewer tests selected than in the previous run or an empty suite. It is the third evidence line, so the evidence never exceeds three lines.
The evidence is chat text only: `handoff_signal` takes no field for it.

### PROC-WF-21 — An item's planned milestone is any open version milestone or an explicit none, and several may be open
- **kind:** info

The planned milestone of an item is any open project-level version milestone `v<X.Y.Z>` or an explicit `none`. Any number of future version milestones may be open at once, and each is a plan hypothesis, exactly as the single upcoming one was.
The value is asked and recorded at creation, never silently auto-assigned; a pure tracker chore never carries one; git truth corrects the hypothesis at reconcile.
Nothing restricts the choice to the lowest open version milestone.

### PROC-WF-22 — The cut renames the affected open version milestones first and the released milestone last
- **kind:** info
- **depends:** PROC-WF-21

The affected set is every open version milestone, other than the one being released, whose title equals the tag actually cut or sorts below it in SemVer order. There is no "later" qualifier: an open milestone sorting below the cut tag is affected too, because no tag at or below the cut can be cut afterwards.
The affected milestones are renamed FIRST; only then is the released milestone renamed to the cut tag. This keeps the "equals" case collision-free, since milestone titles are unique per project.
Unaffected open milestones (sorting above the cut tag) keep their titles. Renames go through `milestone_update`, which leaves item assignments untouched, and every rename is named in the release report.

### PROC-WF-23 — The new names of affected milestones sit strictly between the cut tag and the lowest unaffected one, and with no room the Architect asks
- **kind:** info
- **depends:** PROC-WF-22

The affected milestones keep their planned order between them and take versions strictly above the cut tag and strictly below the lowest unaffected open version milestone (when there is one). Each new title is one that no milestone, open or closed, already carries, since a closed milestone's title cannot be reused. The new names are best-guess, like any planned milestone.
When no such set of unused versions exists (for example `v1.0.0` cut while `v0.4.0` is affected and `v1.0.1` is open), the Architect asks the user before the cut; it never jumps over an unaffected milestone and never reuses a title.

### PROC-WF-24 — An open Issue past `issue::backlog` always has an open child Task
- **kind:** info

An Issue is worked through its child Tasks, so an Issue that has left `issue::backlog` and is still open with no open child Task has no route to any further work and stalls unseen.
An Issue therefore enters `issue::planned` only with at least one open child Task. A Task close that would leave a planned Issue without one either closes the Issue, closes it as handed over to another open Issue, or names the next open Task.

### PROC-WF-25 — The next Task for follow-up work is filed before the current Task closes
- **kind:** info
- **depends:** PROC-WF-24

When a Task's outcome needs further work, that work is a Task filed before the current Task closes. The loose-end fork of `workflow.md#creating-work-items` is unchanged.
Work that is the next step of the same Issue's own goal (the next lifecycle step, an approval) is a child Task of that Issue. Anything else (an out-of-scope finding, a noticed improvement, new scope) takes the shape the fork gives it: child Task, follow-up Task or new Issue.
Filing it first keeps the continuity of PROC-WF-24 intact at the moment of the close, and leaves the follow-up in the tracker instead of in chat.

### PROC-WF-26 — Work owed by the user is a Task parked at once at `status::awaiting-answer`
- **kind:** info
- **depends:** PROC-WF-25

When the further work is the user's (an approval, a decision, an access grant), its Task is created at its entry status and parked at once at `status::awaiting-answer` (parked from that entry status) with the question recorded.
This is the one named exception to the fork's `status::backlog` entry for a created Task; the fork's other constraints are unchanged.
The user's answer resumes it like any other park. It is never left as an unwritten expectation in chat, where nothing in the tracker shows that the Issue waits on the user.

### PROC-WF-27 — The Architect's dispatch prompt carries the line "intermediate push: push with ci.skip" when another round on the same branch follows before any gate or reviewer reads the pipeline
- **kind:** req
- **depends:** PROC-WF-28, TOOL-CRED-20

Another round on the same branch follows before any gate or reviewer reads the pipeline in these cases: a fix-up before review, a chained role, a park answer resumed at once. In each of them the Architect's dispatch prompt for the round says "intermediate push: push with ci.skip".
The last push of the chain carries no such line. Without the line, a push runs CI: the default is a pipeline per push, and skipping it is opt-in per dispatch.
The role's side of the rule is TOOL-CRED-20.

### PROC-WF-28 — A chain that breaks after a ci.skip push leaves a head with no run pipeline, and the Architect starts an MR pipeline
- **kind:** req
- **depends:** MCP-MR-47, MCP-MR-48, MCP-PIPE-10, PROC-WF-27

A chain can break after an intermediate push (a round that ends in a question, a round that fails) and leave a head whose last push was skipped, so no pipeline ever ran for it.
That head is refused by the merge gate under the rule `pipeline-not-run` (MCP-MR-47), which names the next step (MCP-MR-48): the Architect starts a merge-request pipeline with `mr_pipeline_create` (MCP-PIPE-10) and repeats the merge.
This refusal is the safety net that makes the intermediate push (PROC-WF-27) safe; it is not restated here.
