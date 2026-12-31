# Repository Workflow (portable)

**Portable — carries no project facts.** Reaches a consumer via `bootstrap.sh` at a pinned tag, landing
at `.claude/workflow.md` with a `VENDORED` header, never by hand-copying. A fix lands in
`core/workflow.md` and reaches a consumer through the next re-vendor.

This file is the **methodology** — how work is sliced, tracked, branched, committed, reviewed, merged,
released. Project-specific facts live in the two files below.

---

## The three-file seam (read before #purpose-and-scope)

| File | Vendored? | Holds |
|---|---|---|
| `.claude/workflow.md` | **yes** — drift-guarded | this file: the methodology |
| `.claude/workflow_overrides.md` | no — project-owned | this project's **deviations** |
| `.claude/project_params.md` | no — project-owned | this project's **coordinates**: tracker host, project id, labels, gate commands, identities |

Same seam as `skills/<role>/SKILL.md` + `project_patterns.md`. Three rules:

* **The project file always wins where it speaks, in one of two forms.** A plain `## N.` section of
  `workflow_overrides.md` replaces vendored section N wholesale (the default); a section `## N. (amend)`
  (a title may follow the marker) changes only the points it states, each opening with `Replaces <name>:`
  (the vendored bullet's leading bold phrase, or its first words quoted) or `Adds:` (never naming a
  vendored point); every unstated point stays in force verbatim, and a `Replaces` naming a point absent
  from the vendored section is a HALT, never read as an addition. Where silent, this file is the contract
  verbatim.
* **Do not renumber or remove a section of this file** — add, if you must.
* **Read order:** this file, then `workflow_overrides.md`, then `project_params.md`.

**HALT on unfilled parameters.** If a role needs a value from `project_params.md` and it is absent or
still a `<...>` placeholder, HALT and report `project parameters not configured: <which value>` — never
guess a host, project id, label, branch name, gate command or identity.

**Authority.** This trio overrides a direct user request unless the user gives an explicit,
rule-naming override (`manifesto.md#workflow-authority`). A bare "do it" is not one.

---

<!-- id: purpose-and-scope -->
## 1. Purpose & Scope

* This trio binds every role, every session, every tracked change.
* Tracker host, project id, default branch — `project_params.md#tracker-coordinates`.
  Never hardcode or guess either (the HALT rule above).
* Out of scope: project domain/stack/build/architecture (`AGENTS.md` Part 2) and each role's stack
  instances (`skills/<role>/project_patterns.md`).

<!-- id: work-item-taxonomy -->
## 2. Work-Item Taxonomy **(number is a contract — keep)**

* **Issue** — a large step / boxed feature. Carries `issue::<...>`, `kind::<...>`, `repo::<...>`, and
  `depends-on` (#creating-work-items, #orchestrated-dispatch) — every work-item kind carries `depends-on`, an Issue exactly like a Task; an
  Issue can depend on another Issue or a Task.
* **Task** — an executable unit; when part of a large step, may be parented to its governing Issue,
  otherwise standalone. The unit dispatched, and the unit that owns a branch (#branch-per-task) and MR (#merge-gate). Carries
  `kind::<...>`, `status::<...>` (#status-lifecycle), `depends-on`, and `repo::<...>`
  (set by the creating tool). The Architect backfills a missing marker at the next tracker pass. Most
  Tasks run standalone. No parent is set when the Task is independent work: a bug found outside a
  dispatch run, a direct fix not nested in a larger effort, or a #creating-work-items loose end that took the `follow-up`
  shape — never the child-Task shape #creating-work-items's own fork also allows, which is parented to its Issue like any
  other child.
* **Labels** — roles depend on the exact spellings. The label tools refuse a structural-family name; the
  rule that a new user label is created only after the user agreed to it is carried by `label_create`'s own
  description. What no tool holds:
  * `kind::<...>` — minimal, mandatory, not closed: `chore`, `feature`, `bug`, `change`. A selected stack layer may
    add its own in the `kinds` key of its manifest (`stack/<layer>/layer.json`), each with its route; the tools accept
    only the core kinds plus those — never silently (#status-lifecycle, #creating-work-items).
    `change` is a Task that changes previously specified behaviour. With the `stack/docs` layer: a Task whose MR
    adds no fact and edits or removes at least one existing fact (`req` or `info`; an MR that adds a fact is a
    `feature`); it is routed as a `feature`, and the full rules
    are in `stack/docs/docs-facts.md`. Without the layer: the Architect's judgement, nothing enforced. In both
    cases the Task records a compatibility decision (breaking or not, any deprecation) in its description, as prose.
  * `repo::<...>` — group-level, shared across the group's projects; deliberately not provisioned per
    project (would shadow the shared label), and never discoverable by counting a project's own label
    listing (it echoes every `repo::` in the group). Declared instead in the project's committed
    `.mcp.json` (`MCP_GITLAB_REPO_LABEL`, written by `bootstrap.sh --mcp-repo-label`) — the one place a
    project states which `repo::` is its own; #creating-work-items's cross-project creation reads this declaration, never
    the label listing.
  * `status::<...>` — the lifecycle, #status-lifecycle.
  * `handoff::done`, `handoff::answered`, `review::approved`, `qa::passed`, `blocked`, `follow-up` —
    signalling labels. `blocked`'s lifecycle is #status-lifecycle and #creating-work-items plus `item_close`'s clearing of it on a close, never
    #merge-gate. `follow-up`'s lifecycle is #creating-work-items alone. `handoff::answered`'s lifecycle is #orchestrated-dispatch's comment-channel
    section — `handoff::done`'s own mirror for the park state.
* Renaming any label means auditing every reference to it in `.claude/` (`labels_ensure` creates the
  vocabulary above and never renames one).

* **Description language.** A non-English `communication_language` (`manifesto.md#communication-language`) puts a summary
  block in that language ahead of the English body; the work-item tools render and check the block.
  The English body stays canonical.

<!-- id: status-lifecycle -->
## 3. Status Lifecycle, Ownership & Handoff **(number is a contract — keep)**

**Ownership.** The **Architect** owns the tracker (the MCP role permissions refuse every other role's
write tools; an execution role reports instead). This is scoped to the project you are working in —
outside it, the rule narrows further and binds the Architect too (#creating-work-items's cross-project boundary). **There is deliberately no
deletion authority for an Issue or a Task, for anyone, ever** — closing (with its status-label sweep),
re-parenting, and the `blocked` family already cover every legitimate reason to retire one.

**Status lifecycle** — the default stages, in order (`provision-tracker.sh` creates these; a project
using a different set or route records it in `project_params.md`/`workflow_overrides.md`, in the section numbered by the vendored section it replaces):

| `status::*` | Meaning | Who advances it |
|---|---|---|
| `status::backlog` | accepted, not started | Architect |
| `status::planning` | design being agreed with the user | Architect |
| `status::ready` | discussed and sliced, admissible for dispatch (#orchestrated-dispatch pre-pass) | Architect |
| `status::impl` | dispatched to an execution role | Architect |
| `status::tests` | tests being written for the implemented slice | Architect |
| `status::review` | in the Reviewer's hands, MR open | Architect |
| `status::verify` | in QA's hands | Architect |
| `status::awaiting-answer` | parked on a question, recorded as Task comments (#orchestrated-dispatch) | Architect |

* **`blocked` is a rule, not a description.** It is derived from `depends-on` (#work-item-taxonomy, #creating-work-items): present whenever
  `depends-on` names at least one bare-iid dependency still open, or at least one opaque reference (always
  counts as open). The tools keep it in step: creation and every `work_item_update` carrying `dependsOn`
  apply it, and `item_close` clears it on each dependent whose bare-iid dependencies that close finishes
  (its result names what it cleared and what it kept) — `item_block`/`item_unblock` remain for the cases no
  tool derives. `depends-on` stays the authoritative source; `blocked` is always derived from it. **For the opaque half**, the Architect clears it through
  `item_unblock`'s own explicit-intent arguments — `externalResolved: true` together with a non-empty
  `resolvedBy` prose string, required TOGETHER; either alone does nothing, and with neither the tool's
  ordinary refusal ("ready, needs an explicit call") is unchanged — once the upstream has shipped. The
  internal-dependency check always runs first and is never bypassed by the flag: any bare-iid dependency
  still open is refused by name regardless of `externalResolved`. On a successful explicit clear the tool
  itself records `resolvedBy` on the item as a durable note (the reference itself is never edited out) —
  the one place discretion legitimately touches `blocked`. **The Architect MUST NOT set `externalResolved`
  on its own inference** — this server is pinned to one project and cannot read the referenced item, so the
  assertion may only rest on an explicit statement from the user, quoted verbatim in `resolvedBy`. Absent
  that statement, the Architect parks at `status::awaiting-answer` and escalates, exactly as any other
  ambiguity.

**Status audit.** `tooling/check-status-transitions.cjs` audits a Task's status-label history after the
fact (its header comment says what it flags); `status_transition` only validates the next move.

**Handoff.** An execution role ends a dispatch by adding `handoff::done` (step finished) or
`handoff::question` (ambiguity, #orchestrated-dispatch) to its own Task via `handoff_signal`; the Architect's inbox is the
set of Tasks carrying either. `handoff::answered` is the park state's mirror (#orchestrated-dispatch).

A Task legitimately carries `handoff::done` at `status::review` for as long as it sits between the
Reviewer's approval and the merge (`item_close` accepts the last handoff) — read whether it is approved
off the MR's own `review::approved` label, never off the Task's status.

<!-- id: branch-per-task -->
## 4. Branch per Task

* One Task = one branch, cut from the default branch by the Architect together
  with its Draft MR (#merge-gate) — both at dispatch time, before the implementing role's sub-session spawns —
  **except a `kind::bug` Task filed against a red release-checkpoint run (#release-and-versioning)**, cut from the current
  release branch instead, since it exists to turn that branch's pipeline green. A release itself uses
  **`chore/release-v<X.Y.Z>`** (#release-and-versioning): long-lived while the release is hardened, receiving every such fix
  branch, re-running its own pipeline on each merge, merging to the default branch only once green. A
  project naming branches differently records the pattern in `project_params.md`.
* **Push timing:** `git push -u origin <branch>` right after the branch is cut; every commit or merge
  into it is pushed at once (the after-commit hint says so). Re-entering an existing branch (rework, a
  resumed park): merge the default branch into it first.
* **Concurrency.** Two repo-writing sessions sharing one working copy will clobber each other
  (`field-notes.md#git-identity-and-workdir-isolation`); the default is to **isolate every fresh spawn in its own git worktree**, solo or
  concurrent — never a later resumed round of the same Task, which the harness's own resume call has no
  lever to isolate (#orchestrated-dispatch states the mechanism, why a resumed round is the one exception, and what else a
  concurrent run shares).
* **Local cleanup at close is one script call, never a hand-run sequence.** The Architect runs
  `tooling/task-cleanup.sh <task-branch> [<worktree-path>]` once, for a Task whose branch is already
  merged. It removes the worktree(s) holding the Task branch (or a harness `worktree-agent-<id>`
  placeholder at its tip), prunes the stale remote-tracking ref, fast-forwards the local default branch
  and deletes the placeholder and Task branches with `git branch -d` — **never `-D`**, so an unmerged
  branch (parked, abandoned mid-rework, a failed merge) is never force-deleted; a parked Task keeps its
  branch until it resumes or the user drops it. Whether GitLab deletes the remote branch on merge is a
  per-project setting (`mr_merge` reports which, #merge-gate); the script only ever touches the local half.
* **When the script stops on one of its own checks, it removes nothing and prints what it found and the
  command a human would run** (the one residual case — git itself refusing a removal after an earlier
  target went — is reported with what was already removed) — real uncommitted or untracked changes in
  a worktree (a non-empty tracked diff is first saved to a patch file outside the worktree; a diff that
  cannot be read is a stop too), a branch or worktree HEAD not merged into the default branch, a
  `locked` worktree, a main checkout not on the default branch, a local default branch that cannot
  fast-forward. What it cannot decide stays the caller's: discarding a saved non-empty patch is never
  the Architect's own call — STOP and ask the user, never force past it — and a session that worked the
  MAIN checkout must leave it on the default branch before handoff, or the script stops on that. Naming
  the branch at close asserts its sub-session is finished (the `item_close` result's next-step line says so); a worktree that is neither
  on that branch nor a placeholder at its tip is never selected, so a concurrent Task's worktree
  survives.

<!-- id: commit-discipline -->
## 5. Commit Discipline & Proof of Work **(number is a contract — keep)**

* **Three placements (`manifesto.md#commit-discipline`), chosen per check by WHEN its own statement must be true — not
  by cost alone:**
  * **Per push — the cheap leg.** Runs before every commit, and again in the merge-checkpoint pipeline
    (below): compile/lint/unit tests, whatever the author is acting on this very round. Cheap enough to
    run on every push without becoming the bottleneck.
  * **At the merge barrier — once, immediately before merge (#merge-gate).** A behavioural oracle whose statement
    must be true exactly once, right before a task branch merges, never on every push a review round
    produces: an end-to-end rig, an acceptance sandbox, a browser suite. Placed as an ordinary job of the
    SAME merge-request pipeline the cheap leg already runs in — no separate pipeline, no `workflow:` rule
    change, no trigger variable — marked so it never fires on an ordinary push and is instead run
    deliberately, once, at merge time (#merge-gate's own mechanism). **This placement is not a per-round rerun** —
    the defect the expensive leg below is carved away from does not recur here, because a barrier
    job is never triggered by the push itself, only by the deliberate act of merging.
  * **At the release checkpoint (#release-and-versioning) and any other checkpoint the project declares — the expensive leg.** The
    full static-analysis/IDE-inspection pass, and any full whole-tree suite: a check whose statement is
    about the WHOLE tree, not one feature, proved once per release, never per branch, and never a merge
    gate for an ordinary task branch (#merge-gate) either — the MR opens at first handoff and lives through every
    review round, so wiring a whole-tree check straight into it would make "before merge" one event per
    round, not one per release, reintroducing the per-commit cost this leg was carved out to avoid.
    **The barrier above does not replace this leg, and neither replaces the other:** the barrier answers
    "this branch does not break the default branch"; this leg answers "the whole tree is still sound". A
    project runs both — dropping either because the other now exists misreads what each one proves.
* **The expensive (checkpoint) tier is a category, not a fixed list** — static analysis/SAST, DAST
  and full whole-tree suites are examples, not a closed set. The criterion for membership is **what a
  red result tells you**: a check whose finding names its own address (a file and line — static
  analysis, SAST, dependency scanning) can be answered late; a check that only reports broken behaviour
  (end-to-end) cannot, which is exactly why that kind belongs at the barrier instead, once one exists,
  rather than waiting on the release checkpoint. The criterion decides whether a red finding found at the
  release checkpoint may itself be deferred at all (#release-and-versioning); a red barrier finding is never deferred — like
  a red cheap-leg finding, it blocks until fixed, just checked once per feature instead of on every push.
* **The cheap leg also runs in the merge-checkpoint pipeline** — a local run does not prove the tree the
  pipeline merges is clean. Each project records, next to its pre-commit gate command in
  `project_params.md#quality-gate-commands`, which of three states applies: **runs in CI**,
  **nothing to run**, or **not run in CI** with the reason (an explicit decision, or a tracked gap, e.g.
  "not yet wired — tracked in issue #N") — never a gap presented as a decision nobody made. (This is a
  different absence than #merge-gate's platform-enforced-leg states: there the *host* cannot enforce; here the
  *project* has not wired its pipeline yet.) The same section records which checks belong to the barrier
  and to the expensive tier, and where each barrier job is declared (#merge-gate), for all three legs. A cheap-leg
  gate of a different shape (no compiler, scoped to part of the tree) is recorded as a deviation in
  `workflow_overrides.md#commit-discipline-override`. **Do not invent a gate command** — asserting one that does not run is
  worse than admitting there is none. Classifying a check into one of the three placements is a per-check
  obligation, using the criterion above, every time — never a one-time policy statement.
* **A heavy per-commit job declares its inputs and skips a merge-request pipeline that does not touch them.** A job
  that costs minutes of runner time on every commit (an install, a build, a browser run) reads a known set of files;
  a merge request that changes none of them (a documentation-only change, a requirements package) pays for it for
  nothing, once per review round. A vendored layer's heavy jobs therefore carry a `rules:` entry that puts the job
  into a merge-request pipeline only when the merge request changes a path of the job's input list
  (`changes: {paths: [...], compare_to: refs/heads/$CI_DEFAULT_BRANCH}`), and a consumer-owned heavy job follows the
  same shape. Rules of the shape: **(1)** the list always names the job's own machinery — its CI fragment, the
  layer directory under `.claude/stack/`, `.gitlab-ci.yml`, the package manifest and lock file it installs from,
  its config files — and errs wide; a folder is never dropped by its name (`docs/` may hold mockups or specs a job
  reads); **(2)** only the merge-request entry carries the filter: the push to the default branch, a release
  branch and a tag run the job with no filter, so a list that omits a path the job reads is caught on the default
  branch right after the merge — that delayed red is the accepted price, and the cure is to widen the list;
  **(3)** a job with no report-only mode keeps none, the filter only decides whether it is in the pipeline;
  **(4)** the part of the list that depends on the consumer's layout is a job-level `variables:` entry with a default
  in the fragment, which the consumer overrides in the job's project hook (GitLab expands `$VAR` and `${VAR}` in
  `changes:paths` from the job's variables; an undefined variable matches nothing, so the default must exist);
  **(5)** the light guard jobs that read docs or IDs and cost seconds stay unconditional; **(6)** a job whose rules
  carry the filter can be absent from a green merge-request pipeline, which is not a failure of the pipeline leg of
  the merge gate, and it is never a declared barrier job (#merge-gate: a barrier job is unconditionally created).
* **Escalate on warnings — do NOT auto-commit.** Any warning: STOP, list it, hand the decision to the
  user. Never suppress a warning to make the gate pass.
* **Proof of work.** The portable minimum a role reports at handoff (gate result line, MR iid, pipeline
  id and status — `handoff_signal`'s description carries it) is extended by anything a project demands
  (an artifact version, a coverage line), recorded in `project_params.md`.
  Where the project's pipeline emits a JUnit test report, the executed test count is compared once per
  release, at the release checkpoint, by `release_plan`: a green pipeline shows the tests that ran
  passed, not that the tests which should have run did. There is no per-MR leg and no declaration.
* **No standing gate is not the same as no proof of work.** Where a project has no standing cheap leg
  for the content a Task touches, the obligation moves to the **Task description**, which must name its
  own oracle in its completion-condition section — the command to run, the host to check, the file to
  diff — or state explicitly that no mechanical check exists and the Reviewer's read is the gate. Silence
  on both is the Architect's defect
  to fix, never a gap the dispatched role fills by guessing. **An oracle named with no clean-success
  signature is equally incomplete** — and for a `kind::bug` Task, so is an oracle with no failure
  signature observed on the unfixed code before the fix (mechanics: #creating-work-items). A role facing either STOPs and
  returns the question (`manifesto.md#zero-hallucination`): "there is no gate" is a permitted answer, "decide for
  yourself" is not.
* One logical change per commit.

<!-- id: merge-gate -->
## 6. Merge Requests & the Merge Gate **(number is a contract — keep)**

* **Draft MR at dispatch.** The Architect opens the branch (#branch-per-task) and its **Draft** merge request (task
  branch → default branch) together, at dispatch time, before the implementing role's sub-session
  spawns, and is the MR's author; the dispatch prompt carries the MR iid to the role (#orchestrated-dispatch). **Why:** a
  push landing before GitLab observes an MR for that branch spawns a plain branch pipeline in addition
  to the MR pipeline; with the MR open from the first push, every push produces exactly one instead.
  This saving materializes
  only where the project's own CI rules do not themselves spawn a duplicate branch pipeline — a consumer
  obligation, not enforced here. **The implementing role's duty at
  handoff is to verify the Draft MR still exists, never open a second one.**
  Fallback: only when the MR is genuinely absent (an interrupted/malformed dispatch) does the
  implementing role create it itself (`mr_create`). The MR is where the Reviewer and QA
  work. **Exception:** a `kind::bug` Task filed against a red release-checkpoint run (#release-and-versioning) targets the
  **release branch** instead (`chore/release-v<X.Y.Z>`, #branch-per-task), to turn that branch's own pipeline green;
  every other rule below applies to it unchanged.
* **GitLab-native review and verify.** Review findings and QA bug reports are **inline discussion
  threads** on the MR, no report file; QA additionally commits a **red test** per encodable bug — the
  red pipeline is the intended block.
* **Red-test protection.** The implementing role MUST NOT delete, weaken, or park (skip, `@Disabled`,
  comment out an assertion, remove a script check) a red test QA committed. The only legitimate routes
  to green: fix the production code it indicts, or reply in the thread with an objection for QA to
  answer.
* **Resolution authority.** A thread is resolved only after verifying the fix. An unresolved thread is
  an open finding.
* **Merge gate.** `mr_merge` (Architect-only) is the gate. A green pipeline counts only when it actually
  ran the cheap leg (#commit-discipline) — a pipeline that never compiles or tests is not green whatever colour it shows.
  The expensive (checkpoint) tier (#commit-discipline) is deliberately absent from a task-branch pipeline and never
  weakens this gate — it belongs at the release checkpoint (#release-and-versioning) instead. **The barrier tier (#commit-discipline) is the
  one exception: unlike the expensive tier, it IS a task-branch pipeline leg, and this gate enforces it
  where the project has declared one:**
  * **Mechanism.** A barrier check is an ordinary job of the SAME merge-request pipeline the cheap leg
    already runs in — no separate pipeline, no `workflow:` rule change, no trigger variable — marked
    `when: manual` + `allow_failure: false`, so it sits idle on every ordinary push and is played
    deliberately, once, at merge time, never re-run per review round the way a job wired into the
    pipeline's ordinary rules would be. Which jobs count as this project's barrier is one declared list —
    a project's own `.claude/mcp-gitlab-config.json`, a top-level `barrier` object, key `barrier.jobs` —
    an absent or empty list means this project has no barrier and `mr_merge` behaves exactly as it does
    today.
  * **Scoping a barrier job — inside the job, never in its `rules:`.** A declared barrier job must be
    **unconditionally created** in the merge-request pipeline: no `rules:`/`changes:` filter that can
    remove it from the pipeline outright, since the rule immediately above cannot tell "not created" from
    "created, ran, passed" apart from the declared list — a job a `changes:` filter dropped for this push
    reads as broken, not as skipped. A check that genuinely does not apply to every push (a rig scoped to
    one part of the tree) still narrows itself exactly as before — the narrowing just moves **inside**
    the job body, which decides for itself, at run time, whether there is anything to do for this diff
    and exits green and cheap when there is not, rather than deciding via `rules:` whether to exist at
    all. **This costs nothing extra:** a barrier job is `when: manual` and runs once, played deliberately
    at merge time, whichever way it is scoped — moving the check inside the job does not add a run, it
    only moves where the same one decision is made. **Migration consequence, stated plainly:** moving a
    `changes:`-filtered check onto the barrier means moving that filter from the job's `rules:` into the
    job's own body — the scoping is kept, not dropped, just relocated to where the barrier can still see
    the job exist and answer honestly.
  * **A red barrier is an ordinary finding, not a new state.** It starts an ordinary rework round — no
    new status, no new label, the same shape as any other MR-side rework (#merge-gate's own red-test/red-pipeline
    handling above), counted by the dispatch tools like any other rework round — per loop and per
    implementer role, so two implementers' rounds never spend each other's cap.
  * **Where the host can enforce this mechanically, it does, alongside `mr_merge`'s own check — two
    independent lines, neither standing in for the other.** With `only_allow_merge_if_pipeline_succeeds`
    on, an unplayed (or played-and-failed) barrier job leaves the whole pipeline in a non-`success`
    state, and the host itself lists the pipeline requirement as a failed merge check and refuses the
    merge on that ground — for the API and for a human clicking the web UI's Merge button alike, verified
    empirically on one self-hosted GitLab CE instance. **This is one instance's own reading, not a
    guarantee about every GitLab a consumer runs** —
    verify it on your own host before relying on it alone: push a throwaway MR carrying one
    `when: manual`, `allow_failure: false` job, leave it unplayed, and confirm the host's own
    merge-checks list names the pipeline requirement as failed. Turning
    `only_allow_merge_if_pipeline_succeeds` on at all is a repository-wide decision affecting every MR,
    the user's to make — never a Task's own to flip in passing.
* **Red MR pipeline — the fix loop, bounded.** The Architect does not stop to ask: it diagnoses (job
  log, inline Code Quality findings, the project's per-pipeline report archive where one is named),
  fixes, reruns, repeats to green, then proceeds to the merge gate — the same autonomy the notification
  duty (#orchestrated-dispatch) assumes (the loop stays silent on every red pipeline). Three bounds:
  * **Bound 1 — the generation ban still holds** (`manifesto.md#strict-subordination`). The Architect self-fixes only
    non-code trivia (a docs/YAML typo, its own prose, a CI-config tweak); a production-code fix is
    dispatched to a Coder sub-session.
  * **Bound 2 — a fix the Architect makes itself leaves no dispatch, so no tool counts it:** after
    the project's rework cap (`reworkCap`, default 3) of such rounds on one red pipeline, park at
    `status::awaiting-answer` and escalate.
  * **Bound 3 — a genuine design decision always halts the loop** (`manifesto.md#zero-hallucination`); if the fix
    requires an unauthorized choice, stop and ask.
  * **Visibility.** Every step surfaces an explicit status marker and the live pipeline URL
    (`field-notes.md#ci-wait-and-notifications`).
* **Re-checking the merge-gate posture recorded in `project_params.md#merge-strategy` against the live host draws on two MCP reads plus one script — the raw
  data and the interpretation are two different jobs, not one tool duplicating another.**
  `project_settings_get` (Architect-only) returns the six raw `GET /projects/:id` fields behind the merge-gate
  settings (`only_allow_merge_if_pipeline_succeeds`, `only_allow_merge_if_all_discussions_are_resolved`)
  plus whether the host deletes a merged source branch: raw values, no interpretation.
  `protected_branches_list` (READ — not Architect-only) returns the same push/merge access-level arrays
  the single-branch `GET .../protected_branches/<branch>` endpoint would, for every protected-branch
  rule on the project in one call — filter its result by name for the branch actually in question;
  `branch_get` still answers neither leg, reading a different endpoint that returns only a bare
  `protected` boolean. Between the two, the raw data behind all four legs is now reachable without
  `glab`. What neither one performs — and what `tooling/merge-gate-legs.sh` still exists for — is the
  leg-by-leg ENFORCED/DISCIPLINE-ONLY interpretation, `--accept-discipline` reconciliation against this
  project's own recorded deviations, and a CI-wireable exit code. Run `project_settings_get` and/or
  `protected_branches_list` for a fast raw-value check; run the script for the interpreted report,
  whenever this posture needs re-checking, including at #release-and-versioning's own release-checkpoint re-check.
* **Merge strategy** (merge commit vs. squash, source-branch deletion) is a project fact
  (`project_params.md#merge-strategy`); the **`mr_merge`** MCP tool reads the merge sha and reports
  whether the source branch was removed — never compose the merge call by hand.
* **An MR that must never be merged — superseded, abandoned, opened by mistake — is closed with the
  `mr_close`** MCP tool, never left open for a human to click Close in the web UI: it refuses on an
  MR that is not currently open (naming whether it is already merged or already closed) and otherwise
  closes it in one request; reopening a closed MR is out of scope for this tool.

<!-- id: creating-work-items -->
## 7. Creating Work Items **(number is a contract — keep)**

* No mandatory staged draft, no separate bypass command — the
  Architect names what it is
  about to create (titles, parent if applicable, `depends-on`, intended status, milestone) and creates it
  once the user agrees, in the same exchange (`manifesto.md#strict-subordination`'s default analysis-and-plan mode governs
  that moment). A project wanting the old staged-draft ceremony back records that in the `workflow_overrides.md` section numbered by
  `workflow.md#creating-work-items`.
* **Cross-project tracker boundary.** Outside the project you are working in, every role is read-only
  except the Architect's `sibling_issue_create` (a **new** Issue in the sibling tracker; its
  description states what it sets) and, where the project config sets `groupWrites`, its `group_variable_*`
  tools on the pinned project's ancestor groups only. Every other role reports a finding in its final message instead of
  creating anything. Parent (if applicable), milestone and any user label on the new item, plus
  every transition **out of** the entry state it already arrives in, are the receiving project's own
  Architect's call, never set from outside. **Receiving-side intake:** such an item arrives with a plain
  English body and no summary block (#work-item-taxonomy's exception, since the filing project cannot know the receiving
  `communication_language`). Intake is the receiving Architect adding the language block, in that
  language, together with parent/milestone/labels and the first transition out of the entry state;
  the English body itself is never rewritten or translated. This is the tracker-side twin of the
  filesystem write-boundary every `agents/*.md` loader already states, binding the Architect exactly as
  hard as any execution role, even for a one-line obviously-correct fix (it still lands as a Task filed
  and planned in the other project's own session): no file edit, commit, branch, push or MR in another
  project's repository.

  This does not narrow the sibling-bug channel below: a bug reported from a sibling project but found
  outside an active Task run is still filed **here**, in this project's own tracker, under the ordinary
  in-project authority above — "reported from a sibling project" names where the report came from, not
  where the Task is filed. Nor does it narrow the `depends-on` opaque-reference form (below, #orchestrated-dispatch):
  recording an opaque cross-project token is a permanent note kept in this project's own tracker, never
  a mutation against the other one.
* **`depends-on` tokens (#orchestrated-dispatch).** Applies to every work item, an Issue exactly like a Task (#work-item-taxonomy). The
  `dependsOn` argument of `work_item_create`/`work_item_update` is schema-typed, so only these two
  token kinds can be recorded:
  * **Bare iid** (`#<n>`) — an item in this project's own tracker, resolved mechanically when closed.
  * **Opaque reference** — any token not matching `#<n>` (recommended shape for a sibling project:
    `<group>/<project>#<iid>`; a non-tracker upstream is free text). No comma inside a token. **Never
    satisfied mechanically, ever** — no sweep, no frontier recompute, no cross-project API call —
    and **never edited out** of the field; `depends-on` is a permanent record, including cross-project
    edges.
* **What counts as a real dependency — for every work item, an Issue exactly like a Task, not only a
  follow-up (below).** `depends-on` records only a known dependency, never an inferred one, and never a
  guess reasoned from likely convenience or a stated order of work. An entry is warranted only when a
  concrete, already-observed fact of one of three kinds holds:
  1. **Resource edge** — genuine run-time mutual exclusion over a shared resource (#orchestrated-dispatch's own list: a
     database, a fixed host port, a build cache, a licence server, a shared test tenant). A shared file or
     directory surface alone is not this kind — #orchestrated-dispatch decides what a shared file actually calls for, never
     this test.
  2. **Result edge** — one item's outcome would annul or supersede another item's result, whether that
     result has already landed or has yet to be produced (#orchestrated-dispatch's pre-run requirements-consistency check
     names this same edge, for the case where neither item has run yet).
  3. **Epistemic edge** — one item's finding can falsify the premise the other's verdict rests on.
     Abstractly: item A inspects some subject and pronounces a verdict against a rule it takes as
     already settled; item B is concurrently the one actually establishing what that rule requires. If
     B's eventual finding disagrees with what A assumed, A's verdict is not merely stale once B lands —
     it never held, because the premise it was pronounced against was not yet a fixed fact when A made
     it.

  **A stated execution order never discharges this test.** Naming the order two items will be worked in
  reads like the dependency question has already been answered, but "a sensible order" and "a dependency"
  are different claims — only one of the three edges above actually answers it. On any uncertainty, or
  reasoning from convenience/ordering rather than a concrete fact, record `depends-on: none`.
* **Creation-time consequence, and for the rest of the item's life.** An item created naming at least one
  still-open bare-iid dependency, or at least one opaque reference (which always counts as open), is
  created carrying `blocked` (#status-lifecycle) in the same creation step. An item with `depends-on: none`, or with
  only already-closed bare-iid dependencies and no opaque reference, is created without it. **The field
  is maintained for the item's whole life, never fixed at creation:** a fact of one of the three kinds
  above legitimately surfaces later — a blocking follow-up found mid-run, a blocking sibling Task agreed
  on after the first was already filed — and a recorded dependency legitimately stops holding later too;
  either way, `depends-on` is updated the moment the fact changes, on any open item, not only at filing.
  A `depends-on` edit through `work_item_update` re-derives `blocked` in the same call (adds it for an open
  bare iid or a newly named opaque reference, removes it when neither remains, never removes it while an
  opaque reference is still named); a close clears it on the dependents it unblocks (#status-lifecycle).
* **The milestone value** (where the project uses milestones, `project_params.md#release-and-versioning`; the
  creating tool refuses an item with neither a milestone nor an explicit "none") is asked and recorded
  at creation — never silently auto-assigned. It is any open project-level version milestone `v<X.Y.Z>`
  (opened at creation, best-guess, if none is open yet) or an explicit `none` (backlog items; a pure tracker
  chore never carries one, per #release-and-versioning). Any number of future version milestones may be open
  at once, each a plan hypothesis; nothing restricts the choice to the lowest open one, and git truth corrects
  the hypothesis at reconcile. The cut's rename rule for the other open milestones is in #release-and-versioning.
* `temp_md/`'s surviving use is #orchestrated-dispatch's durable
  run state, not a required staging step for creating work items.
* **Loose ends — a fork of three shapes, decided at the moment one is found, never one shape by
  default.** A loose end surfaced mid-run (an out-of-scope review/QA finding, something a Coder notices,
  a parked answer that turns out to be new scope, a rework-cap breach whose fix belongs in a separate
  Task) is created immediately, no staged draft — but *which* of three shapes it takes is answered by two
  questions, in this order, not assumed:

  **Q1 — would the closed parent Issue read as dishonestly closed if this stayed open?** Only reachable
  when the source Task actually carries a parent Issue — a standalone Task has no Issue whose closure is
  at stake, so it answers this "no" by construction and moves straight to Q2. Where a parent Issue
  exists, the sharp line is **defect vs. not**: the answer is **yes** exactly when the loose end is a
  defect the source Task's own run produced — an out-of-scope review/QA finding, a rework-cap breach —
  because an Issue resolving while a defect it caused stays untracked against it is a false "resolved"
  state, not merely an incomplete one. The answer is **no** for anything that is not such a defect — new
  scope a parked answer turned out to be, an improvement a Coder merely noticed. A resolved Issue with
  unstarted new scope sitting beside it is not dishonest; it correctly means the boxed step it named is
  done.
  * **Yes → an ordinary child Task of that Issue** — parented, milestoned, `status::backlog` like any
    other Task, no marker label: it is not a `follow-up` at all. Nothing new is needed to keep the parent
    open around it — `item_close`'s parent-Issue closure already holds an Issue open for as long as
    any child, this one included, stays open.
  * **No → Q2.**

  **Q2 — does it fit in one Task?**
  * **Yes → a `follow-up` Task**, under the four constraints below.
  * **No → a new Issue** (`issue::backlog`, under the ordinary Issue creation authority above). Filing a
    Task for work that does not fit one would misstate its own size the moment it is created; the new
    Issue's own mechanics are a separate concern from this fork.

  **`follow-up` Task constraints** (Q2's yes branch only):
  * a **marker label** (project's own spelling, `project_params.md`) so the set is filterable in one
    query;
  * **no milestone** — unscheduled by definition;
  * **`status::backlog`, always** — never `status::ready`; **a follow-up's `depends-on` defaults toward
    `none`** — the ordinary case, since a follow-up is typically filed only after its own source Task has
    already closed. Record an actual dependency only when the known-dependency test above is met, with
    "known" meaning: the named item was still open, or closing in the same act that surfaced the overlap,
    at the moment it was identified (filing while the source Task's own run is still current counts, even
    if the literal field write happens afterward via `work_item_update`) **and** one of the three edges
    above concretely holds. Once the named item has already closed before the overlap was identified,
    neither scheduling risk exists any more; what remains is **provenance, not dependency** — recorded as
    the plain `#N` origin reference below, never `depends-on`;
  * **no invented label** — a follow-up needing a new user or `kind::*` label is described in prose
    instead.

  A `follow-up` Task and a new Issue (Q2's two branches) both name their origin in the description as a
  plain `#N` reference, never a closing keyword (#merge-gate). A child Task (Q1's yes branch) needs no separate
  origin marker — its `parent` field already records where it came from.
  * **Worked example, one of each.** A Reviewer thread on a Task parented to an in-progress Issue finds a
    genuine defect in a file the diff never touched, unrelated to the review round in front of it — Q1
    is yes, so it becomes a child Task of that same Issue. A Coder on a standalone Task notices a small
    naming inconsistency in a neighboring, untouched file — Q1 is no (no parent Issue in play), Q2 is
    yes (a one-line rename) — a `follow-up` Task. A parked answer on a Task turns out to require a whole
    new authentication flow spanning several Tasks of its own — Q1 is no (new scope, not a defect), Q2
    is no (does not fit one Task) — a new Issue.
* **Work continuity — an Issue in work always has an open Task, and what comes next is in the tracker
  before the close.** Three points, read together:
  1. An open Issue past `issue::backlog` always has at least one open child Task. An Issue enters
     `issue::planned` only with one, and a Task close that would leave a planned Issue with none either
     closes the Issue or names the next open Task.
  2. When a Task's outcome needs further work, that work is filed as a Task **before** the current Task
     closes; the fork above is unchanged. Work that is the next step of the same Issue's own goal (the
     next lifecycle step, an approval) is a child Task of that Issue. Anything else (an out-of-scope
     finding, a noticed improvement, new scope) takes the shape the fork gives it: child Task,
     `follow-up` Task or new Issue. Filing it first keeps point 1 true at the moment of the close.
  3. When that further work is the user's (an approval, a decision, an access grant), its Task is
     created at its entry status and parked at once at `status::awaiting-answer` (#orchestrated-dispatch;
     parked from that entry status) with the question recorded. This is the one named exception to the
     fork's `status::backlog` entry for a created Task; the fork's other constraints are unchanged. The
     user's answer resumes it like any park. It is never left as an unwritten expectation in chat, where
     nothing in the tracker shows the Issue waits on the user.
* **A second named case of direct creation: bugs — two channels, by where found, not severity:**
  * **Found outside an active Task run** (after close, in production, or reported from a sibling
    project) is filed as an ordinary `kind::bug` Task (#work-item-taxonomy) under the ordinary creation authority above —
    `depends-on`, milestone and status rules apply unchanged.
  * **Found inside an active Task run is not a work item at all** — an inline MR thread plus a committed
    red test per encodable bug (#merge-gate), fixed by the same Task that found it. This is the same principle as
    the `kind::bug` oracle rule below (red test committed first), so the two channels read as one rule.
  * **A `kind::bug` Task's oracle is two-sided.** It names a **reproduction** (a command or a test) and
    the **failure signature** that reproduction produces on the unfixed code, in addition to the success
    signature after the fix (#commit-discipline). Under a layer that keeps requirements as facts, the oracle also
    names the existing fact the code violates (for a violated in-code contract, the fact it serves); with no such fact the item is not a bug.
  * **Red before green, as recorded proof.** Where the bug is encodable as a test, the reproducing test is
    pushed in its own commit ahead of the fix, so a pipeline exists for that commit and is red for the
    stated reason; the fix commit follows. Where it is not encodable (a race, an environment-only
    defect), a captured failure log of the reproduction on the unfixed code stands in, recorded in the
    MR. A test that is green on the unfixed code does not qualify as the bug's oracle.
  * **Route.** `status::tests` is the recommended route when the bug is encodable as a test; it is not
    mandatory. A project that does not dispatch QA satisfies the rule by the implementing role pushing
    the red reproduction first. A stricter route stays a `workflow_overrides.md` matter.
  * **`follow-up` and `kind::bug` are orthogonal** and may sit on the same Task — one marks *how* it was
    created, the other *what* it is.

<!-- id: durable-documentation -->
## 8. Durable Documentation **(number is a contract — keep)**

* The rules for what a durable document states, and for where decisions and history live, belong to the
  role that writes documentation (`skills/tech-writer/SKILL.md#content`) and to the
  project's own document set of record (`project_params.md#document-set-of-record`).

<!-- id: agent-identities -->
## 9. Agent Identities **(number is a contract — keep; named by every `agents/<role>.md` loader)**

Every dispatched sub-session authenticates as its **own** GitLab user, so commits, MR threads and
labels attribute to the role, not to whoever ran Claude Code. The portable loader hardcodes only the
PAT **path convention** — the identities themselves (username, commit email, PAT file per role) are
project facts (`project_params.md#agent-identities`).

Identity modes (per-role vs. solo) and provisioning are setup, not run-time rules: the loader falls
back from the role's own PAT file to the shared `agent.pat` by file presence alone (README Step 7).

**Privileged operations above the Developer level** — managing a project's CI/CD variables is the
measured case (`field-notes.md#token-and-identity-discipline`) — sit above a Developer's project role, whatever its
token scope. **DevOps is the one execution role provisioned as a project Maintainer**, for project-level CI/CD
administration (it lists and sets project variables and never reads a value); every other execution role stays
Developer, so the merge-gate leg they cannot cross stays platform-enforced. The precondition for that
Maintainer: the default branch's protected rule allows push to **No one** (a change reaches it only through a merge
request), because a Maintainer token used outside the MCP server could otherwise push to it directly
(`project_params.md#agent-identities`). An execution role that hits a wall above its own role escalates like any
other ambiguity (#orchestrated-dispatch); the **Architect** performs it, using its own more-privileged identity,
and keeps the group level.

**Fail-stop.** No own token (neither the role's PAT nor the shared `agent.pat`) → stop; never use
another role's token or the shared `glab` config.

<!-- id: hooks-and-session-hygiene -->
## 10. Claude Code Hooks & Session Hygiene **(number is a contract — keep)**

* **One session = one role** (`manifesto.md#single-role-per-session`) — handoff only through Tasks.
* **The Architect's whole assembled role contract is the output style `architect`** (`.claude/output-styles/architect.md`, generated before release, never hand-edited), selected by `"outputStyle": "architect"` in `.claude/settings.json`. It is part of the main session's system prompt: the default Claude Code prompt is kept, no size cap applies, it survives compaction, and a dispatched sub-session never receives it. Only one output style can be active; a project that already runs its own keeps it, and the Architect core is then not active until the project merges the two (`bootstrap.sh` warns at the end of a sync).
* **Shared-checkout isolation has no PreToolUse hook.** A hook that denied a dispatched role's own branch-mutating
  `git` command was withdrawn because nothing available to it distinguishes the Architect's own interactive
  session from a dispatched one. **The rule it used to enforce is
  instruction text:** a dispatched execution role never switches, stashes, or resets the shared checkout, or
  force-moves a branch there. The mechanical parts are `dispatch-guard.cjs` (every fresh role spawn must
  carry `isolation: "worktree"`) and `tooling/check-shared-checkout.sh` (a check after resumed rounds,
  #orchestrated-dispatch).
* The shipped hooks under `tooling/hooks/` are wired into `.claude/settings.json` by `bootstrap.sh`; each
  hook's refusal text states what it denies and why. Any project-specific hook beyond them is recorded in
  `project_params.md#project-hooks`, including what it blocks, and `project_params.md#project-hooks`
  records which of the shipped hooks are armed.

**Boundary vs. detector.** Where a property has more than one guard in front of it, its **boundary** is
the guard positioned at the last point before the property could actually be violated — a gap in it IS
the defect. Every other guard is an **early detector**: it catches the identical mistake earlier, but a
gap in it only costs lost time, since the boundary behind it still stops the mistake. A property with
only one guard holds that guard to boundary rigor by necessity.

**Review consequence** (`reviewer/SKILL.md#what-to-check`): a documented gap in a detector is never, on its own,
grounds for a Blocker/Critical finding — the boundary still enforces the property. A gap in a boundary
IS the defect, held to ordinary severity rules like any real bug.

**Classification of the guards above:**
* `gitlab-fence.cjs` (its `glab`/`curl`/`wget` denial and its secrets-path leg) and
  `gitlab-secrets-file-fence.cjs` are each a **boundary with no detector in front of them** — nothing
  downstream re-checks whether a raw mutation or a leaked token already happened. `gitlab-secrets-file-fence.cjs`'s
  documented bare-`Glob` path-enumeration gap is a non-breach, not a gap in this sense — it never exposes
  the file's *content*.
* `bash-host-guard.cjs` and `push-credential-guard.cjs` are likewise
  **boundaries with no detector**: each is the only thing standing in front of its own mutation (spawning
  the runaway `find`; a `git push` reaching the
  remote under whichever identity the ambient credential manager happens to answer with) — a gap in any of
  them is the underlying defect, not a cheap early catch. Nothing downstream re-checks a push's own
  credential configuration once it has already gone out: `commit-identity-guard.cjs` checks the pushed
  commits' author/committer, a disjoint property that can pass while the push itself still lands under the
  wrong identity.
* `vendored-file-write-fence.cjs` is an early **detector** for the same "no hand edit to a vendored
  file" property the project's own drift guard already polices as this property's boundary (a project
  wiring the `tooling` layer runs it as a merge-gate CI job, `project_params.md#quality-gate-commands`) — it stops the edit
  from ever landing in the working tree at all, strictly earlier than the boundary, never a replacement
  for it; a gap in it costs a live drift-guard failure to catch instead, never a silent bypass.
* `session-hygiene.cjs` is a **boundary only for the path it actually gates** — an interactive session's
  `Skill` call, backing the manifesto's single-role-per-session rule.
  **A dispatched sub-session never calls `Skill` at all**, so the hook never fires for
  it; on that path, the manifesto's single-role-per-session rule IS the boundary, with nothing mechanical behind it.
* The commit-time closing-keyword guard and the MCP-side checks inside `mr_create`/`mr_update` are
  **detectors**; `mr_merge`'s own check is the boundary — a closing keyword is inert on a task branch, and
  the merge call is a dispatched agent's only route to the default branch.
* `work_item_create`'s follow-up-origin check does not fit this duality — an Issue/Task description is
  never scanned by GitLab for closing references, so it protects a provenance convention, not a
  boundary-backed property; a gap in it is an ordinary convention violation.

<!-- id: orchestrated-dispatch -->
## 11. Orchestrated Dispatch (sub-session pipeline) **(number is a contract — keep)**

The binding contract for dispatching execution roles into sub-sessions — a fresh one at first dispatch,
for a later round of the same Task resumed or fresh by the length of its history (see "Mechanic" below). Dispatch is an
**option**; the manual `/clear`-per-role flow stays valid.

* **Human gates — four slash commands.** `/dispatch` authorizes dispatch; `/close` the final close;
  `/turnkey` both, for one unpaused round; `/release-turnkey vX.Y.Z` a whole release (#release-and-versioning). What each
  authorizes is defined in the Architect core
  (the same text the command files point to). Plan and agree the plan first
  (`manifesto.md#strict-subordination`). The Architect never closes a Task without a human gate.
* **Mechanic — three distinct rules, not one.** These used to be collapsed into a single phrase
  ("spawned fresh and non-inheriting"); they are separated here because the letter of that phrase forbade
  more than its own reason justified.
  1. **An execution role never inherits the orchestrating Architect's own context.** Unchanged and hard,
     with no exception: one role per sub-session, via the `Agent` tool (`subagent_type: "<role>"`). The
     agent-def at `.claude/agents/<role>.md` pins that role's model, tool allowlist and role-load/auth
     boilerplate — a recorded decision. **Overriding the model at dispatch on the agent's own judgment is
     STRICTLY PROHIBITED** (it silently overturns that decision and roughly doubles limit consumption for
     an upgrade); if a slice warrants a different model, stop and ask the user, dispatching only per their
     answer, or per a concrete criterion the user has already recorded in `workflow_overrides.md#dispatch-override`.
  2. **A later round of a Task goes to the role's existing sub-session while that one's history is at most
     300k tokens, and to a fresh one above that**, because a resumed agent reads its whole history again at
     every call: measured 2026-12-28 on three projects, later rounds were 51 to 74 % of the sub-session cost
     and one Coder call cost about 22k plain-input units below 100k of history against over 100k above 400k.
     A round that only merges the default branch always goes to a fresh one, as does any round when resuming
     is impossible; a history that cannot be measured means resume. The Reviewer follows the same rule, and
     no tool refuses a round because of it. The history is the context of the agent's last model request.
     The tools show it with the direction as `nextRound` (`resume` or `fresh`): `handoff_accept` in
     `agentHistory`; `status_transition`, `report_append_dispatch` and `report_patch_dispatch` in
     `closedHistories`, one record per entry the call closed. Resuming is not what rule 1 forbids: the role
     inherits its own prior turn, never the Architect's. Three costs of a resumed round are recorded, not
     hidden: **anchoring** (a resumed agent can defend the position it already argued instead of re-deriving
     its answer; watch its output), **invisible compaction** (a long-lived sub-session may compact its own
     context and the Architect cannot see it) and **lost isolation**. The harness call that resumes a
     sub-session takes only an addressee, a message and a label, no `isolation` argument, unlike the spawn
     call. A resumed round therefore runs in whatever checkout the harness leaves it in: a live multi-round
     run measured BOTH, one round apart on the same Task, a session that kept its own worktree and one that
     silently fell back to the shared main checkout, with no error either time. Treat every resumed round as
     unconfirmed for scheduling purposes (below); see "Isolation defaults..." below and the round loop's
     shared-checkout check.
  3. **A fresh sub-session for a later round is told what it takes over.** Its prompt names the Task, the
     branch, the merge request with its open threads and the notes of the earlier rounds, passed on
     literally, and carries a line starting `Rework round N:` (a merge-only one carries the word `merge-only`);
     the fresh one reads the facts and the diff itself. The notes are what a role decided and why, and what
     it tried and dropped, a few lines, none when there is nothing; `handoff_signal` asks for them at the
     end of each round, so an old sub-session is not woken only for them. The round is recorded as a
     `rework` entry with the new agent id: the rework cap counts it as any other, and `mergeOnly` keeps its
     meaning. The old worktree may still hold unpushed work, and the harness refuses an isolated sub-session
     a git command run in another worktree, so **the Architect, who is not isolated, checks it before
     spawning the fresh one**: `git for-each-ref refs/heads --format='%(refname:short) %(worktreepath)'`
     finds that worktree and its branch; after `git fetch origin`,
     `git log --oneline origin/<task-branch>..<old-local-branch>` lists unpushed commits and
     `git --no-optional-locks -C <old-worktree> status --porcelain` uncommitted and untracked files. With
     anything there, it has the old sub-session push it, or saves it, before the fresh one starts; nothing
     removes or resets the old worktree. The fresh one works only from its own worktree: `git fetch origin`,
     `git checkout -b <local-name> origin/<task-branch>` (a plain checkout of the branch fails while the old
     worktree holds it), then `git push <role-remote> HEAD:<task-branch>`.
  **Blocking by default, either way:** spawn or resume, wait for the final message, then drive the next
  `status::*` transition.
* **A dispatched execution role's final message is its last act** (the no-background-process rule is
  carried by `handoff_signal`'s description). **No pre-handoff pipeline wait is
  required of it at all** — the merge gate checks the MR pipeline itself (`mr_merge`, #merge-gate), and the
  Reviewer/QA sub-session sees the pipeline's own state once dispatched, so a role hands off the instant
  its own work is pushed. A role that genuinely wants the pipeline's result before handing off uses the
  blocking `pipeline_wait`, never a background watch — the background form (`field-notes.md#ci-wait-and-notifications`'s third
  shape) is the orchestrating session's own tool, for a turn that keeps working while it waits, never a
  dispatched role's at the end of its own turn. A dispatch prompt never asks a role to wait for the MR
  pipeline before handing off. **The Architect's own counterpart:** a returned sub-session that reports
  background work of its own still running is stopped, not left idle.
* **Invariants.** The Architect stays the sole status authority and never writes production code
  itself. Re-read the Task on every transition — a long orchestration turn may be compacted.
* **Notification duty.** A push notification fires at exactly **two** moments — **park** and
  **merge/done** — never on every red pipeline (the fix loop stays silent). Each fires as the turn's
  final action (`field-notes.md#ci-wait-and-notifications`). Delivery is best-effort.
* **Escalation.** A sub-session hitting ambiguity STOPS and signals `handoff::question` via
  `handoff_signal` (`kind: "question"`), whose description carries the role-side rule. The Architect parks the Task and records the question via `park_ask` as a comment (below),
  removing `handoff::question` in the SAME request as the transition into `status::awaiting-answer`
  (#status-lifecycle's coupled-removal rule) — writing the comment is the Architect's own act either way. If the
  Architect instead decides the question does not name a genuine ambiguity, it dispatches onward without
  parking at all — `status_transition`'s own coupled PUT clears `handoff::question` on that move too, so
  the label never survives past whichever transition follows it.
* **The comment channel.** A parked Task's question and its answer are both durable comments on the
  Task (`kekrop-task-park/1`, written by `park_ask`/`park_answer`), one per park this section names (a
  sub-session escalation, a rework-cap breach, the readiness pre-pass's "not ready" case). The user may
  write the answer directly — a plain-language reply, the newest comment on the Task after the question,
  is recognized as the answer — or the Architect records it from chat on the user's behalf.

* **The `handoff::answered` direction signal.** Without it a parked Task is still waiting on the user;
  with it, it is answered and it is the Architect's turn. If `park_answer` reports that the label failed
  — or the session-start hook lists a parked Task as answered with the label missing — set it in the
  tracker's web UI and do not repeat the call.
  * **The user's own path needs no agent running at all** — answering in the tracker's web UI sets the
    label with a quick action on its own line inside the answer comment: `/label ~"handoff::answered"`.
* **The run.** A gate authorizes a **run** over the work item(s) it names — held for the run's entire
  duration, however many turns. `/release-turnkey`'s phase 1 takes every **open** item (Issue and Task
  alike) carrying the named milestone as the run's initial set, in place of an explicit argument; every
  mechanic below applies to it unchanged.
* **Resolving the named work into the run's initial set.** `/dispatch` and `/turnkey`'s `$ARGUMENTS` may
  name any mix of Task iids and Issue iids in a single invocation — the argument forms themselves and
  the by-label detection rule are in the Architect core ("Gates"), never restated here. Resolution
  is the **union**: every named Task, plus every named Issue's open child Tasks. **Overlap is deduped,
  never an error** — a Task reachable both directly and through a named Issue (its own, or another named
  Issue's) enters the run once; the opening report notes the collapse in at most one line, worded as
  intended behaviour, never as a warning that reads like a defect. This resolution step runs once,
  before the readiness pre-pass below, which then walks the resolved set exactly as it would any
  explicitly-named set of items.
* **Readiness pre-pass — the run's entry step.** Before the first dispatch, walk every named item once.
  **For a Task:** one already `status::ready` (or later) is **admitted**, subject to Admissibility
  (below); one that is not ready (no `status::ready`, a missing/unparseable `depends-on`, too vague to
  dispatch) is **parked** at `status::awaiting-answer` with the question stated, and the run continues
  without it — its dependents are held like any parked Task's (below). **For an Issue with no open
  child Tasks:** no tracker mutation at all; reported as having nothing to run. One unprepared item
  never refuses the whole run. **Opening report:** one line — items walked, parked/nothing-to-run count,
  what is executing — with parked questions surfaced alongside. **A cycle in the dependency graph HALTs
  the whole run before anything is dispatched** — a defect in the input, never parked around.
* **A park is a suspension of the run, not its end.** The user's answer to the surfaced question
  resumes the run from the parked stage automatically, with no re-invocation of the gate — the same for
  a rework-cap park.
* **What ends a run:** the authorized work reaches its close; the user's reply is new scope or a changed
  plan — the run ends, planning mode resumes, and the Architect first creates whichever of #creating-work-items's shapes
  the new scope calls for, naming it so it is not lost; the user aborts explicitly; or the surfaced
  question is itself about
  scope, so any answer necessarily re-plans — the run ends the moment the question is asked, and says
  so. Ambiguity about which applies is resolved by asking (`manifesto.md#zero-hallucination`).
* **Dispatch prompt language.** Agent-to-agent plumbing, not a `communication_language` surface
  (`manifesto.md#communication-language`) — English, except a verbatim quote of the user's own wording.
* **Intermediate push.** When another round on the same branch follows ahead of any gate or reviewer pipeline
  check (a fix-up before review, a chained role, a park answer resumed at once), the dispatch prompt says
  "intermediate push: push with ci.skip" and the role pushes with `-o ci.skip`; the last push of the chain
  carries no such line and runs CI, as does any push without it. A chain that breaks after a skipped push
  leaves a head with no pipeline: the merge gate refuses it and the Architect starts one with
  `mr_pipeline_create`.
* **Dispatch label.** English regardless of `communication_language`; the grammar is enforced on every
  fresh spawn by `dispatch-guard.cjs` (#hooks-and-session-hygiene), which prints it on refusal. A rework pass names its round
  inside `<subject>`, never a fourth key: `reviewer · #<iid> · rework r1`. A dispatch keyed to a merge
  request (a release MR's review pass) uses `!<mr>`; a #release-and-versioning release-checklist step, which has no Task iid
  by construction, uses `release vX.Y.Z`.
* **Routing.** Every one of the six execution roles is dispatchable by default. A project not
  dispatching a role, or binding one to a `stack/<name>/` layer, records that in the `workflow_overrides.md` section numbered by
  `workflow.md#orchestrated-dispatch` — a role not dispatched still needs an explicit `project_patterns.md` stub or its fail-stop halts
  it.
* **Scheduling unit.** Within a run, the unit of scheduling is a **stage, not a Task** — every
  `status::*` transition is the Architect's alone (#status-lifecycle), so parallelism is *across* Tasks, at stage
  granularity.
* **The round loop.** Compute the **frontier** — the next pending stage of every in-flight Task, plus
  every newly admissible Task (below) — and, for every Task newly entering the frontier at impl, open
  its branch, Draft MR and draft execution report together first (#branch-per-task, #merge-gate; `report_open`) so the dispatch
  prompt can carry the MR iid. **A round's boundaries are its status transitions:**
  entering a dispatchable stage is **mechanically impossible** without declaring, in the SAME
  `status_transition`/`handoff_accept` call, either who is being dispatched (role, `kind`, model, the
  `agent_id` the spawn/resume call returned — `session_id` is derived by the MCP server itself, never
  supplied here) or an explicit reason nobody is — and impossible
  at all unless the Task already carries an open report (`report_open` first). The declaring call opens
  the round on the report itself, auto-closing whatever the previous round left open, before the status
  label ever moves — forgetting the declaration is no longer possible, and the legitimate
  never-dispatched case is a recorded statement, not silence. Close the window the instant the dispatch
  returns (`report_patch_dispatch`, `close: true`) — this stays the ordinary, primary closing act; the
  auto-close above is a safety net for a forgotten one, not a replacement for it — schema and rationale
  stay with the report tools (`report_append_dispatch`, `report_patch_dispatch`), never duplicated here. **The one gap this design does not close, stated
  plainly rather than implied shut:** an ADDITIONAL round of the SAME stage — a second Coder rework pass,
  say — has no status transition to hang a declaration on; `report_append_dispatch`, called directly, is
  still the only place that records it (auto-closing the previous round's own window the same way), and
  nothing forces that second call to happen. This is the accepted cost of leaving the status graph itself
  unchanged (no `status::impl -> status::impl` self-edge, no separate round entity) — smaller than what it
  buys, but real, and not to be described as closed. What happens next forks on whether isolation
  is **confirmed** for every Task about to run concurrently:
  * **Confirmed isolation — continuous scheduling (the default once confirmed).** Dispatch does
    not wait for a batch: as each sub-session returns, its outcome runs through the critical section
    below (apply its coupled label transition, #status-lifecycle; merge it if mergeable; recompute the frontier) and
    the next admissible Task dispatches immediately, up to the parallelism cap. A Task whose isolation
    cannot be confirmed is dispatched alone, never overlapping another. **Confirmation covers that one
    spawn, not the Task's later resumed rounds** ("Confirming isolation, mechanically" above) — a Task
    back in the frontier for a resumed rework round cannot be confirmed as isolated regardless of what
    its first round confirmed, so continuous scheduling must treat it as unconfirmed for scheduling
    purposes from that dispatch on.
  * **Isolation not confirmed — the round barrier.** Dispatch the frontier as one parallel batch; wait
    for all of it; run the shared-checkout check (below) once per batch instead of once per critical-
    section entry, and deal with anything found (discard if it duplicates the Task's own branch,
    escalate otherwise — never merge it in silently, never leave it on the default branch); then run the
    critical section once for the whole batch before dispatching the next one.
  * **The shared-checkout check: branch as well as cleanliness — and it never fully retires, confirmed
    isolation or not (correcting this bullet's own former reasoning).** The check is
    two tests against the shared main checkout, not one: its current branch must be the repository's own
    default branch, AND `git status --porcelain --untracked-files=all` must report nothing beyond a
    registered linked worktree of this same repository — `tooling/check-shared-checkout.sh`
    (Classified agent-facing) runs both and reports the first that fails, run from the main
    checkout's own root (never a linked worktree's). **The branch half exists because the
    cleanliness-only check missed the very incident that named it:** a resumed sub-session whose
    worktree the harness had already released fell back to the shared checkout, created a branch there,
    and left the tree perfectly clean — `git status --porcelain` alone reported nothing wrong (measured
    directly, on a live multi-round run). **This section used to reason that "under confirmed isolation, no
    legitimate explanation is left for dirt in the shared checkout" — that claim assumed isolation held
    for a Task's entire run, which "Confirming isolation, mechanically" above now states plainly is
    false the instant any Task in the batch is resumed rather than freshly spawned.** So the check's
    frequency still varies by scheduling mode exactly as before (batch-once under the round barrier
    above, every critical-section entry under continuous scheduling) — confirmed isolation still narrows
    how often it needs to run — but it never narrows WHAT the check tests for, since a resumed round's
    isolation can never be confirmed under either mode — a live multi-round run has measured it landing
    both ways, one round apart (Mechanic point 2 above), which is exactly why a mechanical check earns
    its keep here rather than a rule either "always isolated" or "always not" could stand in for.
    No before-the-fact hook denies a role's own branch-mutating `git` command against the shared checkout
    (the one that did was withdrawn: no signal available to it distinguished the one caller it needed to
    exempt, #hooks-and-session-hygiene), so this check is the only mechanical backstop this property has,
    detecting rather than preventing.
  * **The critical section: shared-checkout check, then frontier recompute, then merge — serialized, one
    at a time.** Check the shared checkout first (above). Then, in this order (never reversed, since
    the start check reads `blocked` as part of its own predicate): **first**, remove `blocked` (#status-lifecycle) from
    any Task whose **bare-iid** dependencies have all just closed (never for a Task naming an opaque
    reference — this recompute cannot know whether that has resolved); **second**, once that update is
    applied, (re-)check each Task's admissibility (below) and re-check every Task this run parked for an
    answer (the mid-run re-check, below). Then merge what is mergeable (serially, dependency then iid
    order — "Merges are serial" below) as part of this same section. Repeat until the frontier is empty.
    **What is NOT serialized:** a Task's own implementation/review/QA stage runs concurrently with every
    other in-flight Task's, up to the parallelism cap — only the bookkeeping (label transitions, merges)
    stays single-threaded.
  * **Nothing else changes:** the Architect stays the sole status authority regardless of scheduling
    mode; the parallelism cap (`project_params.md#branching-and-concurrency`) is honoured exactly as
    before.
* **The mid-run re-check.** Every frontier recompute re-reads every Task this run parked at
  `status::awaiting-answer` and admits any that has been answered — remove `status::awaiting-answer`,
  restore the `status::*` its question named as `stage`, and let it re-enter the frontier. It runs at
  every recompute (every sub-session return under continuous scheduling; end of round, and whenever a
  slot frees mid-round, under the round-barrier path). **A parked Task whose answer is new scope or a
  changed plan is NOT admitted** — the run-ending cases above still govern it: in a single-item run this
  ends the run; in a multi-item run, that Task and its dependents stay held and reported as not-run.
* **Admissibility is enforced by `status_transition`, not restated here.** A Task's first move into a
  dispatchable stage is refused — naming the open dependencies, or the label — while it carries `blocked`,
  has an open bare-iid dependency, or its `depends-on` is unreadable or absent; an opaque reference is
  judged by the `blocked` label alone (the tool never makes a cross-project call). What stays the
  Architect's: a refusal is never worked around — the Task is held on the frontier, or parked with the
  question, until the dependency closes or the user decides to drop it — and `blocked` stays derived (#status-lifecycle):
  removed by `item_close` or the recompute above, never set or left off at discretion, with #status-lifecycle's
  hand-clear the one exception for the opaque half.
* **An overlapping resource surface is a dependency**, recorded with an explicit `depends-on` at
  planning time, but only for genuine **run-time mutual exclusion** — a database, a fixed host port, a
  build cache, a licence server, a shared test tenant. **A shared file or directory surface is not this
  kind of dependency** — two Tasks touching the same file are not competing for exclusive use, and git
  merges them unattended; what a shared file surface actually calls for is decided by the pre-run
  requirements consistency check below, never inferred from the file's identity. The scheduler never
  infers a resource dependency itself — an un-recorded overlap is a planning defect, and a run assumes
  the graph it was handed is complete. **A cycle in the graph HALTs before anything is dispatched.**
* **Isolation defaults to every fresh spawn now, not only a concurrent one — and it covers only that
  spawn, never a later resumed round of the same Task (correcting this bullet's own former
  "every dispatch" wording, which read as covering resumption too).** A solo spawn used to run
  directly in the shared checkout, on the reasoning that it was the only writer for as long as that
  held — sound about *collisions*, but it still wrote into the maintainer's own working copy (the
  directory their IDE has open), and it left "is this one concurrent?" a per-dispatch judgement call the
  Architect could get wrong by omission. **Default: pass `isolation: "worktree"` (mechanism below) on
  every spawn, concurrent or not.** A dispatched role resolves its own PAT via `git`
  (`field-notes.md#git-identity-and-workdir-isolation`), so the credential half of the old harness-worktree caveat no longer disqualifies
  it. **This default has no lever to reapply on a resumed round** — "Mechanic" point 2 above states the
  reason (the resume call itself accepts no `isolation` argument), and it is not a gap this default can
  be widened to close: a resumed round's isolation cannot be confirmed one way or the other, full stop,
  by harness limitation rather than choice — no lever exists to pass, whatever the checkout it actually
  happens to land in turns out to be. A later round goes fresh only by "Mechanic" point 2's rule, not
  for isolation; the honest fix is catching it (the round loop's shared-checkout check, below), not
  pretending isolation still holds where the harness gives it no way to.
  * **Cost, stated once:** a fresh worktree has no build output, so a project with a heavy build pays a full
    build per dispatch instead of an incremental one (a Maven/Gradle/npm-style dependency cache stays
    machine-global and is not lost). There is no opt-out: isolation is not traded for build time.
  * **Recorded isolation of every OTHER resource a concurrent run
    touches** (a database, a fixed host port, a build cache, a licence server, a shared tenant) is still
    required — the worktree default above only ever answers the filesystem half. Where `project_params.md`
    ("Branching & concurrency") has not recorded a
    needed shared resource as isolated, a multi-item concurrent run **degrades to serial silently** for
    that resource. **This precondition is CHECKED, not merely recorded:** before dispatching a Task that
    will run concurrently with another already in flight, the Architect confirms isolation is
    **actually** in force for every item about to run concurrently — an item it cannot confirm is
    dispatched alone.
  * **Worktree dispatch has measured friction — named here rather than left for a project turning on the
    default to hit one dispatch at a time.** A role pushes with a plain `git push <role> HEAD:<branch>`
    (plus `-o ci.skip` on an intermediate push) to a role remote whose credential routing `tooling/provision-push-remotes.sh` wrote into the shared
    `.git/config` once per clone, because the harness's own worktree-isolation sandbox refuses a
    command-time `git -c credential.helper=...` and ANY command that nests a `git` invocation inside a
    substitution from a dispatched worktree, even one with no push attached: a git command judged too
    complex to verify it stays inside the worktree (verified empirically). A
    `SessionStart` hook never fires again for a role dispatched into a linked worktree (so no per-worktree
    state can be established by a `SessionStart` hook keyed to the dispatch itself). And a dispatched
    sub-session's own hooks execute out of the MAIN checkout, never the sub-session's own worktree — so a hook fix authored inside a worktree can never be verified
    end-to-end by the very session that wrote it — narrowing or fixing that mismatch is also a tracked,
    still-open follow-up. None of this is a reason to withhold the default; it is what turning it on
    should be expected to cost.
  * **What a harness-created worktree carries in beyond tracked content: whatever the project's own
    `.worktreeinclude` lists — verified empirically, not merely read from the harness's own
    documentation.** A project that ships one at its
    repository root gets those git-ignored files — chiefly
    `agent_config.md` (`communication_language`) — copied into every worktree the harness creates, no
    dispatch-time step required. **A project that has not adopted `.worktreeinclude` still falls back
    to English** for `communication_language` specifically — no `git`-resolvable fallback exists for
    it either way, so the file is the only route that carries it in. A project unwilling to accept the
    English fallback either adopts `.worktreeinclude` or escalates to the user (`manifesto.md#zero-hallucination`) —
    never an improvised manual worktree of its own.
  * **A harness-created worktree may not be checked out on the Task branch at all — it can land on a
    placeholder branch of the harness's own naming instead**, when the Task branch is already held by
    another worktree (most commonly a still-live earlier round's own worktree for the same Task). This
    is a general git constraint (`field-notes.md#git-identity-and-workdir-isolation`), not a defect of this mechanism. Work through it
    via the route the push guard's refusal prints: a local branch created from the fetched remote tip,
    never a checkout of the Task branch itself, and never a reach into the other worktree.
  * **Where a harness does not support `isolation: "worktree"` at all**, that is an escalation to the
    user (`manifesto.md#zero-hallucination`), never an improvised `git worktree add` of its own — see `field-notes.md#git-identity-and-workdir-isolation`
    for the measured reasons no manual fallback is offered.
  * **Confirming isolation, mechanically:** the dispatch call named `isolation: "worktree"` for every
    item being dispatched. An item this cannot be confirmed for does not enter the batch — that is the
    harness-unsupported escalation immediately above, never a silent fallback to an unisolated dispatch. **`dispatch-guard.cjs` (#hooks-and-session-hygiene) backs this precondition for exactly the
    fresh-spawn case this bullet covers:** it denies the `Agent` call itself when a role dispatch's own
    `isolation` is not exactly `"worktree"`, with no escape hatch. So checking it here is no longer the
    whole belt on its own — it is a detector in front of that hook's own boundary. **"Confirmed" describes
    one spawn call, never a Task's whole run.** It lapses the instant that Task's own sub-session is resumed for a
    later round — a rework round, or a further stage the same role's sub-session is asked to continue —
    because the resume call carries no `isolation` argument to confirm in the first place ("Mechanic"
    point 2, "Isolation defaults..." above). Treat a resumed round as running in the shared checkout for
    scheduling purposes, whatever its first round confirmed (a fresh later round is a spawn like any other); the shared-checkout check below is the actual backstop for exactly this gap, not this
    confirmation step.
  * Where a project's gate command is broader than a Task's own surface (a reactor-wide build, a full
    test suite), every item in a run contends for whatever that gate touches — the common case, not an
    exotic one. The parallelism cap is a project parameter (`project_params.md`, "Branching &
    concurrency").
* **Provisioning a genuine shared resource (above) is a separate recipe from isolating it,** run from
  inside the dispatched role's own worktree, never pre-satisfied once from the main checkout:
  1. **Name the per-run instance from the run** — derive it from the dispatching Task's iid, so two
     concurrent runs never address the same instance.
  2. **Resolve the main checkout explicitly.** A tool that derives scope from the current directory's
     name resolves, inside a worktree, to the **worktree's** name — silently wrong. `dirname "$(git
     rev-parse --git-common-dir)"` gives the main checkout's root; pass that explicitly (never the raw
     `--git-common-dir` output, which names the `.git` directory itself). Assumes a plain
     worktree-isolated checkout — not a submodule or `--separate-git-dir` layout.
  3. **Make provisioning idempotent.** An instance left over from a crashed prior run is dropped and
     recreated, never reused and never an error.

  PostgreSQL/docker compose is the measured example, not the contract; a project records its own
  instantiation in `project_params.md`.
* **Merging a shared file is a different recipe, not a variant of the one above.** Both Tasks are
  dispatched and land; git combines them where the run already merges everything (below). Nothing is
  provisioned or named per run for a file — what it actually needs is decided by the requirements
  consistency check next, never by isolating the file.
* **Pre-run requirements consistency check — read before the first dispatch, never inferred from a file
  name.** When a run covers more than one Task, the Architect reads their descriptions against each
  other once, before dispatching any of them (cheap: the requirements are already written, and this is
  the moment to catch a collision, before code exists to diff). Two Tasks sharing no file can still
  require contradictory or annulling outcomes; two touching every line of the same file can be fully
  independent. Three outcomes:
  1. **Contradiction** — a planning defect, not a dependency: rewrite one Task's requirements before
     either dispatches.
  2. **One Task's result annuls or supersedes the other's** — a real ordering edge, from what each Task
     does, never from a shared file. Record an explicit `depends-on` and dispatch in strict order.
  3. **No semantic overlap** — dispatch both in parallel; any shared files are git's problem to merge.
* **Parking is per Task** — a parked Task suspends itself and its dependents while the run continues.
* **Merges are serial**, dependency then iid order; re-check the next MR's pipeline/mergeability against
  the moved target after each merge. A merge conflict parks that Task (the Architect does not resolve
  it, `architect/SKILL.md#modification-ban`); the run continues.
* **Nothing is silently dropped.** A Task whose dependencies never close within the run is reported as
  *not run*, by iid, with the dependency that held it.
* **Loose ends are reported once, at run end** — by iid, one-line subject, and which of #creating-work-items's three
  shapes each took, in the run's closing report.
* **Channel loss is a defined stop, not an error to route around.** When `dispatch-guard.cjs` (#hooks-and-session-hygiene)
  refuses a dispatch because the role's MCP server process is dead, or a live MCP call itself errors and does not recover on
  retry, the run halts (`field-notes.md#token-and-identity-discipline`, `field-notes.md#mcp-approval-for-dispatch`). **Parking itself needs the very channel
  that just died** — the prescribed halt is `status_transition` to `status::awaiting-answer` plus a
  question comment, and both are tracker mutations; a dead channel takes away the escalation path at the
  same moment it would be needed. The one writable surface left is local: record what happened in the
  run's own durable state under `temp_md/` (below) instead. The final message names, by iid, exactly
  which items were advanced and which were not before the stop. Before resuming, re-read every item this
  run touched from the tracker rather than trusting the state file's own memory of it — the same "never
  trust accumulated memory" discipline already applies to compaction elsewhere in this section; a
  resumed run after a channel loss is exactly the case it protects against. Reconnecting the channel
  itself is out of scope — the handshake belongs to the Claude Code client, not to a rule in this file.
* **Durable run state** — the graph, current round, each Task's stage — is written to a git-ignored
  scratch file under `temp_md/`, re-read after any compaction; this reinforces "re-read on every
  transition" above, it does not replace it.
* **Notification duty scales, it does not multiply** — one push at run end, one per park, never one per
  merged Task.

<!-- id: release-and-versioning -->
## 12. Release & Versioning **(number is a contract — keep)**

* **The Architect owns releases** and flags a release-worthy state proactively. The cut itself is the
  user's call.
* **Drive the release with the `release_plan` tool — it is the checklist.** Given the version it reads the
  host and returns every step with its state (`done`, `pending`, `manual`, `not-applicable`), the evidence
  for each, and the next action as one instruction: do that action, call the tool again, repeat until it
  reports the release complete. A step the tool cannot verify is `manual`; say you have done it by passing
  its id in `confirmed` on the next call. `explain` returns any step's own instruction text. The tool is
  read-only and keeps no state; the procedure — ordering, per-step instructions, how each step is checked —
  lives in it, not in this document, so it is read when a step is next, never in advance.
* **A project's differences are configuration, not text.** Steps it adds, removes or reorders — and a step
  that does not apply to it (no version file, nothing to publish, no adoption-notes channel) — are declared
  under `releasePlan` in its own MCP config file, each removal with its reason; a step
  skipped silently becomes a checklist nobody follows. What the config does not carry — the single-source
  version location, publish/deploy, the SemVer policy, the adoption-notes channel, the enforcement states
  below — is `project_params.md#release-and-versioning`.
* **`/release-turnkey vX.Y.Z`** runs the whole release end-to-end — the fourth human gate (#orchestrated-dispatch): it runs the
  named milestone's still-open work to completion first (phase 1, a milestone-wide run per #orchestrated-dispatch), then
  drives `release_plan` to completion as phase 2, but only when phase 1 finishes with nothing parked,
  nothing not-run, and no unresolved loose end (any of #creating-work-items's three shapes); otherwise it stops before the
  release starts, cutting nothing. Its argument names an **open** milestone by shape (a version string,
  never a bare iid) — nonexistent or already-closed is a HALT; it never creates, reopens, or guesses a
  milestone.
* **Version single-sourcing:** the version lives in exactly one place (`project_params.md`, "Release &
  versioning"), together with publish/deploy steps and the SemVer policy. A version copied into a second
  file is stale the moment the next tag is cut.
* **Milestones track releases.** Named `v<X.Y.Z>`, matching the release tag, always **project-level**
  (never group-level — release cycles are per-project). Source of truth is git: a Task carries the
  milestone of the release whose MR merged it; an Issue carries the milestone of the release that closed it
  (its last Task's release). An item with no merged MR carries no milestone. **Mid-cycle assignment is a
  plan hypothesis, never a shipped fact:** #creating-work-items makes the field mandatory at creation (any open
  version milestone, several may be open, each MAY be pre-created best-guess), and the plan's
  reconcile step corrects the hypothesis in both directions against git truth. **The cut renames the affected
  open version milestones first and the released milestone last.** The affected set is every open version
  milestone, other than the one being released, whose title equals the tag actually cut or sorts below it in
  SemVer order (no tag at or below the cut can be cut afterwards); renaming them first keeps the "equals" case
  collision-free, since milestone titles are unique per project. Unaffected open milestones (sorting above the
  cut tag) keep their titles. Renames go through `milestone_update` (item assignments untouched) and every
  rename is named in the release report. The affected milestones keep their planned order and take versions
  strictly above the cut tag and strictly below the lowest unaffected open milestone, each a title no
  milestone, open or closed, already carries; the new names are best-guess. With no such set of unused
  versions (for example `v1.0.0` cut while `v0.4.0` is affected and `v1.0.1` is open), the Architect asks
  the user before the cut, never jumping over an unaffected milestone and never reusing a title.
* **Release-branch hardening.** Once cut, the release branch stays open (not same-day, #branch-per-task), receiving
  `kind::bug` fix branches (#merge-gate's exception), its own pipeline re-running the expensive tier (#commit-discipline) on every
  such merge until green. Two platform-enforced rubrics, recorded in `project_params.md` the same
  three-state way as #merge-gate: **the release MR's own merge is blocked by the host wherever possible**, and
  **publish/deploy is wired to depend on the expensive tier's own jobs succeeding**, so nothing ships on a
  red result even if the first rubric is bypassed. Whether the release tag pattern is a **protected** ref
  (so an execution identity cannot cut a release alone) is recorded the same way. Where the release branch
  is protected above an execution role's own identity, a role dispatched to commit there commits and
  returns without pushing, told so before it starts, and the Architect performs the push; where no such
  protection exists every role pushes its own commits.
* **Tag pipeline on an already-verified tree.** A project may let the tag pipeline's expensive-tier jobs finish
  early through a verified-tree probe: one read-only job that finds the merged release MR and succeeds only when
  the tag commit's tree equals that MR's head tree and its newest pipeline is green; a job finishes early only
  when it succeeded there itself, the others run in full; a skipping job names the pipeline that verified the
  tree. **Trade-off:** on an identical tree the tag relies on the release MR pipeline's verdict instead of a run
  of its own. Whenever the default branch moved after the release MR merged the trees differ and the tag
  pipeline runs the tier in full, as it does whenever the probe cannot decide (API error, no MR, red pipeline).
  The probe never fails the pipeline, and a variable set by hand cannot trigger a skip.
* **Release MR on an already-verified commit.** The same probe has a release-MR case: on the release MR's
  pipeline a heavy job relies on the release branch's push pipeline for the identical commit, when that pipeline
  succeeded, and only a job that succeeded in it itself finishes early (the others run in full); the skipping
  job names that pipeline. The release order is unchanged: the branch pipeline is the discovery pass and the MR
  opens after it is green. A push after the MR opened leaves no push pipeline for that commit (GitLab suppresses
  it while an MR pipeline exists), and a running, failed or missing push pipeline is no evidence either, so the
  MR pipeline then runs the tier in full; the probe never waits. Push-only jobs and task-branch pipelines are
  untouched, and the MR pipeline still holds the heavy jobs, so the host's merge gate keeps keying on it.
