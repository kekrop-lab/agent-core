<!-- VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core -->
# Repository Workflow (portable)

**Portable — carries no project facts.** Reaches a consumer via `bootstrap.sh` at a pinned tag, landing
at `.claude/workflow.md` with a `VENDORED` header, never by hand-copying. A fix lands in
`core/workflow.md` and reaches a consumer through the next re-vendor.

This file is the **methodology** — how work is sliced, tracked, branched, committed, reviewed, merged,
released. Project-specific facts live in the two files below.

---

## The three-file seam (read before §1)

| File | Vendored? | Holds |
|---|---|---|
| `.claude/workflow.md` | **yes** — drift-guarded | this file: the methodology |
| `.claude/workflow_overrides.md` | no — project-owned | this project's **deviations** |
| `.claude/project_params.md` | no — project-owned | this project's **coordinates**: tracker host, project id, labels, gate commands, identities |

Same seam as `skills/<role>/SKILL.md` + `project_patterns.md`. Three rules:

* **The project file always wins, wholesale, where it speaks** — no partial merge. Where silent, this
  file is the contract verbatim.
* `workflow_overrides.md` numbers its sections by the section it replaces, never its own sequence.
  **Do not renumber or remove a section of this file** — add, if you must.
* **Read order:** this file, then `workflow_overrides.md`, then `project_params.md`.

**HALT on unfilled parameters.** If a role needs a value from `project_params.md` and it is absent or
still a `<...>` placeholder, HALT and report `project parameters not configured: <which value>` — never
guess a host, project id, label, branch name, gate command or identity.

**Authority.** This trio overrides a direct user request unless the user gives an explicit,
rule-naming override (`manifesto.md` §9). A bare "do it" is not one.

---

## 1. Purpose & Scope

* This trio binds every role, every session, every tracked change.
* Tracker host, project id, default branch — `project_params.md` ("Tracker & repository coordinates").
  Never hardcode or guess either (the HALT rule above).
* Out of scope: project domain/stack/build/architecture (`AGENTS.md` Part 2), the per-module
  review-closure model (`module-lifecycle.md` + `module-lifecycle_overrides.md`, Part 3), and each
  role's stack instances (`skills/<role>/project_patterns.md`).

## 2. Work-Item Taxonomy **(referenced by number — keep)**

* **Issue** — a large step / boxed feature. Carries `issue::<...>`, `kind::<...>`, `repo::<...>`, and
  `depends-on` (§7, §11) — every work-item kind carries `depends-on`, an Issue exactly like a Task; an
  Issue can depend on another Issue or a Task.
* **Task** — an executable unit; when part of a large step, may be parented to its governing Issue,
  otherwise standalone. The unit dispatched, and the unit that owns a branch (§4) and MR (§6). Carries
  `kind::<...>`, `status::<...>` (§3), `module::<...>` where applicable, `depends-on`, and `repo::<...>`
  — the Task, not the Issue, is dispatched and boarded, so it needs the marker even though `repo::` is a
  group-level label. The Architect backfills a missing marker at the next tracker pass. **A Task's parent
  may only be an Issue** (never another Task, never a bare project), when there is one; most Tasks run
  standalone. No parent is set when the Task is independent work: a bug found outside a dispatch run, a
  direct fix not nested in a larger effort, or a §7 loose end that took the `follow-up` shape — never the
  child-Task shape §7's own fork also allows, which is parented to its Issue like any other child.
* **Label vocabulary is fixed and mechanical** — roles depend on the exact spellings.
  `tooling/provision-tracker.sh` creates it:
  * `kind::<...>` — minimal, mandatory, not closed: `chore`, `feature`, `bug`. A consumer MAY add its
    own, with the user's approval and a record in its own `project_params.md` — never silently (§3, §7).
  * `issue::<...>` — Issue-level classifiers (e.g. `backlog`, `planned`, `resolved`).
  * `module::<...>` — one per module, created organically. The Architect creates it, after asking the
    user (`label_create` is Architect-only). `module-lifecycle.md` §1-§2 defines what a module is and its
    Active/Frozen meaning; a project with no modules disables that model and carries no `module::*`.
  * `repo::<...>` — group-level, shared across the group's projects; deliberately not provisioned per
    project (would shadow the shared label), and never discoverable by counting a project's own label
    listing (it echoes every `repo::` in the group). Declared instead in the project's committed
    `.mcp.json` (`MCP_GITLAB_REPO_LABEL`, written by `bootstrap.sh --mcp-repo-label`) — the one place a
    project states which `repo::` is its own; §7's cross-project creation reads this declaration, never
    the label listing.
  * `status::<...>` — the lifecycle, §3.
  * `handoff::done`, `handoff::answered`, `review::approved`, `qa::passed`, `blocked`, `follow-up` —
    signalling labels. `blocked`'s lifecycle is §3 and §7 (creation) plus `task-close.md`'s sweep, never
    §6. `follow-up`'s lifecycle is §7 alone. `handoff::answered`'s lifecycle is §11's comment-channel
    section — `handoff::done`'s own mirror for the park state.
* **Which labels the project actually carries** — exact spellings, additions, omissions — is recorded in
  `project_params.md` ("Label vocabulary"). Renaming any label means auditing every reference to it in
  `.claude/`.

**Issue status lifecycle.** `issue::backlog` is the sole entry state. Only the **Architect** advances it
(§3's Task ownership, restated for Issue), via the `status_transition` tool's coupled remove-old/add-new
request.

**Allowed transitions:**

| From | Legal to |
|---|---|
| `issue::backlog` | `issue::planned`, `issue::resolved` |
| `issue::planned` | `issue::resolved` |

Both edges into `issue::resolved` are legal — planning is not a mandatory stop. A transition not listed
is not admissible (same reading as §3's table).

**Terminal handling — not symmetric with Task's (§3).** A Task's close removes its `status::*` and adds
none. An Issue's terminal state, `issue::resolved`, is **reached and kept**, never removed, via the same
coupled remove-old/add-new action as any other edge above — so an Issue always carries exactly one
`issue::<...>` label. This is the **Parent-Issue Closure Sweep** (`task-close.md`): on every Task close,
if the Task carries a parent Issue, once it is confirmed to be that parent Issue's last open child, the
sweep removes the parent's current `issue::<...>` and adds `issue::resolved` in one coupled action. A
Task with no parent does not trigger the sweep.

* **Description language.** When `communication_language` (`.claude/agent_config.md`, `manifesto.md`
  §0) resolves to a language other than English, every Issue/Task description opens with a summary
  block in that language (e.g. `**RU:** …`), a blank line, a `---` separator, then the full English
  body (a `---` with no blank line before it is a Markdown setext heading, not a separator). The
  English body stays canonical. When it resolves to English, descriptions are plain English, no block.
* **Exception: an item arriving through the cross-project channel (§7)** legitimately carries a plain
  English body and no summary block even when this project's `communication_language` is non-English —
  the filing project cannot know that value. This is expected on arrival, not a violation: the
  receiving Architect adds the missing block at intake, in the same act that sets status, parent
  (if warranted), milestone and any `module::` label (§7).

## 3. Status Lifecycle, Ownership & Handoff **(referenced by number — keep)**

**Ownership.** The **Architect** is the ONLY role that creates/re-parents/re-prioritizes Issues and
Tasks, creates labels, creates branches from Tasks, creates/renames/closes/assigns milestones (§12), and
changes any `status::*`. This is scoped to the project you are working in — outside it, the rule
narrows further and binds the Architect too (§7's cross-project boundary). **There is deliberately no
deletion authority for an Issue or a Task, for anyone, ever** — closing (with its status-label sweep),
re-parenting, and the `blocked` family already cover every legitimate reason to retire one
(`docs/decisions/workflow.md` §3 records the argument).

**Status lifecycle** — the default stages, in order (`provision-tracker.sh` creates these; a project
using a different set or route records it in `project_params.md`/`workflow_overrides.md` §3):

| `status::*` | Meaning | Who advances it |
|---|---|---|
| `status::backlog` | accepted, not started | Architect |
| `status::planning` | design being agreed with the user | Architect |
| `status::ready` | discussed and sliced, admissible for dispatch (§11 pre-pass) | Architect |
| `status::impl` | dispatched to an execution role | Architect |
| `status::tests` | tests being written for the implemented slice | Architect |
| `status::review` | in the Reviewer's hands, MR open | Architect |
| `status::verify` | in QA's hands | Architect |
| `status::awaiting-answer` | parked on a question, recorded as Task comments (§11) | Architect |

* **Closing is a state, not a label** — there is no `status::done`/`closed`. **At close, the item's
  current `status::*` is removed and none is added**; a closed item carries no stage label. A project
  routing closed items to a terminal label instead records that, and why, in `workflow_overrides.md`
  §3.
* `status::awaiting-answer` and `status::ready` are **load-bearing** — the former is where §11 parks a
  Task on escalation or a rework-cap breach; the latter is what §11's readiness pre-pass checks before
  admitting a Task to a run. Neither may be dropped from a project's lifecycle.
* **`blocked` is a rule, not a description.** The Architect adds it, via `item_block`, at creation/planning
  time whenever `depends-on` (§2, §7) names at least one bare-iid dependency still open, or at least one
  opaque reference (always counts as open). For the **bare-iid half** it is removed, via `item_unblock`,
  only in two places: the Blocked-Label Sweep on Task close (`task-close.md`), and the §11 round loop's
  frontier recompute (stated on closure alone, never on "admissible"). `depends-on` stays the authoritative
  source; `blocked` is always derived from it. **For the opaque half**, the Architect clears it through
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
* A stage the project never routes through stays *available*, not *used* — don't send a Task through it
  without an explicit Architect decision.

**Allowed transitions** — a listed back-edge is exactly as legal as a listed forward edge. A project uses
only the subset its own route needs (`workflow_overrides.md` §3); a stage it skips stays available
without being used.

| From | Legal to |
|---|---|
| `status::backlog` | `status::planning`, `status::ready` |
| `status::planning` | `status::ready`, `status::tests`, `status::impl` |
| `status::ready` | `status::tests`, `status::impl` |
| `status::tests` | `status::impl` |
| `status::impl` | `status::review` |
| `status::review` | `status::impl` (rework), `status::verify` |
| `status::verify` | `status::impl` (rework) |
| any in-flight stage | `status::awaiting-answer` |
| `status::awaiting-answer` | the exact stage it was parked from — never an arbitrary one |

Closing is not a row: it is the terminal step above, and stays legal from whichever stage a project's
route treats as its last one before close — this table only bounds movement between stages while a Task
stays open.

**Mechanical check.** `tooling/check-status-transitions.cjs` audits a Task's status-label history
against the table above and the handoff coupling below, without mutating anything — see its own header
comment for exactly what it flags, including its treatment of an anonymized label event
(`field-notes.md` §1).

**Handoff (`handoff::done` and `handoff::question`).** An execution role signals
the end of a dispatch in exactly one of two ways, both by **ADDING** a label to its own Task via the
widened `handoff_signal` tool (`kind`, default `"done"`) — never removing either one, never touching
any other label: `handoff::done` (`kind: "done"`) when the step finished, or `handoff::question`
(`kind: "question"`) when it hit an ambiguity and is escalating instead (§11's own Escalation bullet —
this is the sub-session's one tracker act there, replacing an earlier "stops, mutates nothing" text).
The set of Tasks carrying either label is the Architect's inbox. Acting on either is a **single coupled
action**: for `handoff::done`, verify the work, then remove it AND advance `status::*` together
(`handoff_accept`). For `handoff::question`, the Architect's next move on the Task removes it in the
SAME request, whichever move that turns out to be — into the park (`status::awaiting-answer`, if the
ambiguity is real) or straight into the next dispatch (if it decides otherwise) — `status_transition`'s
own coupled PUT clears it unconditionally either way, never a bare `label_remove` (structurally refused
for the whole `handoff::` family regardless). **`handoff::answered` is the same mechanic in reverse
for the park state** — set on an answer, read against `status::awaiting-answer`, removed only coupled
with the resume (§11's comment-channel section has the full mechanic).

**The Task's LAST handoff is accepted by closing it, not by advancing its status.** `item_close`'s
Task arm removes `handoff::done` in the SAME request as the terminal `status::*` removal — the close
itself is the coupled action; there is no stage move to make just to shed the label. Consequence: a
Task legitimately carries `handoff::done` at `status::review` for as long as it sits between the
Reviewer's approval and the merge — read whether it is approved off the MR's own `review::approved`
label, never off the Task's status.

**Label mutation mechanic (CRITICAL — additive/subtractive only, never a full-set replacement).**
Labels move only through `handoff_signal`, `status_transition`, `label_add`/`label_remove`, and
`labels_ensure` — see each tool's own description for who may call it and exactly what it does. A human
at a bare terminal, or an agent outside Claude Code's session, has no MCP tool and keeps `glab`/REST as
a documented escape hatch (`docs/gitlab-field-lessons.md`) only because the MCP path is unreachable
there.

## 4. Branch per Task

* One Task = one branch, **`task/<iid>-<slug>`**, cut from the default branch by the Architect together
  with its Draft MR (§6) — both at dispatch time, before the implementing role's sub-session spawns —
  **except a `kind::bug` Task filed against a red release-checkpoint run (§12)**, cut from the current
  release branch instead, since it exists to turn that branch's pipeline green. A release itself uses
  **`chore/release-v<X.Y.Z>`** (§12): long-lived while the release is hardened, receiving every such fix
  branch, re-running its own pipeline on each merge, merging to the default branch only once green. A
  project naming branches differently records the pattern in `project_params.md`.
* **Push timing: "commit" means "commit and push."** `git push -u origin <branch>` right after the
  branch is cut, then a plain `git push` after every subsequent commit or merge into it, never batched —
  a branch that never left one machine is a lost-work risk, and invisible to a dispatched orchestrator.
  Re-entering an existing branch (rework, a resumed park): merge the default branch into it first.
* An execution role works only on its own Task's branch — never the default branch, never another
  Task's.
* **Concurrency.** Two repo-writing sessions sharing one working copy will clobber each other
  (`field-notes.md` §7); the default is to **isolate every fresh spawn in its own git worktree**, solo or
  concurrent — never a later resumed round of the same Task, which the harness's own resume call has no
  lever to isolate (§11 states the mechanism, why a resumed round is the one exception, the recorded
  project opt-out back to concurrent-only isolation, and what else a concurrent run shares). Whichever
  mode is in force, `field-notes.md` §7's shared-`.git/config` traps apply: never `git config user.*`,
  never `git remote set-url`; identity and push credential go inline, per invocation.
* **Local cleanup at close: `git branch -d`, never `-D`.** `-d` refuses to delete a branch not fully
  merged into the current one — an unmerged branch (parked, abandoned mid-rework, a failed merge) is
  never force-deleted; a parked Task keeps its branch until it resumes or the user drops it. This is the
  local half only — whether GitLab deletes the remote branch on merge is a per-project setting
  (`mr_merge` reports which, §6).
* **Fixed order: remove the worktree first, then `git branch -d`.** `git branch -d` refuses outright
  while any worktree — including the MAIN checkout — still has the branch checked out
  (`error: cannot delete branch '<b>' used by worktree at '<path>'`). For a Task isolated in its own
  worktree: `git worktree remove <path>` first, `git branch -d <branch>` second. `git worktree remove`
  itself refuses uncommitted changes unless forced — never force it blind. A worktree `git status`
  reports as dirty is not always real work: it can come back with zero actual changed lines regardless
  of what produced that state. The named, permitted exit (mechanics and the untracked-files case:
  `field-notes.md` §7): save `git diff HEAD` to a file OUTSIDE the worktree — never inside the tree
  `--force` is about to remove, or the saved patch goes with it — and check its size first. Empty —
  nothing to lose, `--force` is safe and reversible in principle because the patch was captured.
  Non-empty — the patch is saved, but discarding it is never this role's own call: STOP and ask the
  user, never force past it silently. `git worktree prune` sweeps only
  already-gone worktree entries; it is not a substitute. Whether or not a worktree was used: a session
  that worked the MAIN checkout must leave it on the default branch before handoff, or the main checkout
  itself blocks the deletion the same way a stray worktree would. **The same recipe covers the harness's
  own `worktree-agent-<id>` placeholder branch (`field-notes.md` §7) too, as its own object — never
  assumed covered by "the branch" above**, since the placeholder is a different branch from the Task
  branch itself: `git worktree remove <path>` first, `git branch -d worktree-agent-<id>` second, the
  same `-d`, never `-D` — a placeholder can hold unmerged work exactly like a Task branch can.
* **A second, independent failure: a stale remote-tracking ref**, on a project whose host deletes the
  source branch on merge (`remove_source_branch_after_merge`, §6) — with no worktree involved at all
  (`warning: not deleting branch '<b>' that is not yet merged to 'refs/remotes/origin/<b>', even though
  it is merged to HEAD`). `git branch -d` checks the branch against its **upstream**, not HEAD; the host
  already deleted the remote branch but the local tracking ref survives until pruned. `git fetch --prune`
  before the deletion clears it, and `-d` then succeeds — still the honest check, never `-D`.
* **A third, independent failure: a stale LOCAL default branch.** `git branch -d` also checks the branch
  against the **current** branch's own tip, not only the upstream above — measured directly in this
  repository's main checkout: after an MR merged and after `git fetch --prune`, `git branch -d
  task/387-check-task-numbers-tooling` still refused with "not fully merged", because local `master` had
  not itself been fast-forwarded yet — `-d` was comparing against the stale local tip, not the remote's.
  `git merge --ff-only origin/master` (or an equivalent update of the checked-out default branch) before
  the deletion clears it, and `-d` then succeeds immediately. **The full order when every failure can
  apply:** `git worktree remove`, then `git fetch --prune`, then bring the local default branch up to
  date, then `git branch -d`.

## 5. Commit Discipline & Proof of Work **(referenced by number — keep)**

* **Three placements (`manifesto.md` §7), chosen per check by WHEN its own statement must be true — not
  by cost alone:**
  * **Per push — the cheap leg.** Runs before every commit, and again in the merge-checkpoint pipeline
    (below): compile/lint/unit tests, whatever the author is acting on this very round. Cheap enough to
    run on every push without becoming the bottleneck.
  * **At the merge barrier — once, immediately before merge (§6).** A behavioural oracle whose statement
    must be true exactly once, right before a task branch merges, never on every push a review round
    produces: an end-to-end rig, an acceptance sandbox, a browser suite. Placed as an ordinary job of the
    SAME merge-request pipeline the cheap leg already runs in — no separate pipeline, no `workflow:` rule
    change, no trigger variable — marked so it never fires on an ordinary push and is instead run
    deliberately, once, at merge time (§6's own mechanism). **This placement is not a per-round rerun** —
    the defect the freeze/release leg below is carved away from does not recur here, because a barrier
    job is never triggered by the push itself, only by the deliberate act of merging.
  * **At the freeze (`module-lifecycle.md` §3) and release (§12) checkpoints — the expensive leg.** The
    full static-analysis/IDE-inspection pass, and any full cross-module suite: a check whose statement is
    about the WHOLE tree, not one feature, proved once per release, never per branch, and never a merge
    gate for an ordinary task branch (§6) either — the MR opens at first handoff and lives through every
    review round, so wiring a whole-tree check straight into it would make "before merge" one event per
    round, not one per release, reintroducing the per-commit cost this leg was carved out to avoid.
    **The barrier above does not replace this leg, and neither replaces the other:** the barrier answers
    "this branch does not break the default branch"; this leg answers "the whole tree is still sound". A
    project runs both — dropping either because the other now exists misreads what each one proves.
* **The expensive (release/freeze) tier is a category, not a fixed list** — static analysis/SAST, DAST
  and full cross-module suites are examples, not a closed set. The criterion for membership is **what a
  red result tells you**: a check whose finding names its own address (a file and line — static
  analysis, SAST, dependency scanning) can be answered late; a check that only reports broken behaviour
  (end-to-end) cannot, which is exactly why that kind belongs at the barrier instead, once one exists,
  rather than waiting on the release checkpoint. The criterion decides whether a red finding found at the
  release checkpoint may itself be deferred at all (§12); a red barrier finding is never deferred — like
  a red cheap-leg finding, it blocks until fixed, just checked once per feature instead of on every push.
* **The cheap leg also runs in the merge-checkpoint pipeline** — a local run does not prove the tree the
  pipeline merges is clean. Each project records, next to its pre-commit gate command in
  `project_params.md` ("Quality gate commands"), which of three states applies: **runs in CI**,
  **nothing to run**, or **not run in CI** with the reason (an explicit decision, or a tracked gap, e.g.
  "not yet wired — tracked in issue #N") — never a gap presented as a decision nobody made. (This is a
  different absence than §6's platform-enforced-leg states: there the *host* cannot enforce; here the
  *project* has not wired its pipeline yet.) The same section records which checks belong to the barrier
  and to the expensive tier, and where each barrier job is declared (§6), for all three legs. A cheap-leg
  gate of a different shape (no compiler, scoped to part of the tree) is recorded as a deviation in
  `workflow_overrides.md` §5. **Do not invent a gate command** — asserting one that does not run is
  worse than admitting there is none. Classifying a check into one of the three placements is a per-check
  obligation, using the criterion above, every time — never a one-time policy statement.
* **Escalate on warnings — do NOT auto-commit.** Any warning: STOP, list it, hand the decision to the
  user. Never suppress a warning to make the gate pass.
* **Proof of work.** A role reporting a step complete MUST report evidence, never "it works": the
  portable minimum is the gate command's result line, the MR iid, and the pipeline id and status. A
  project demanding more (an artifact version, a coverage line) records it in `project_params.md`.
* **No standing gate is not the same as no proof of work.** Where a project has no standing cheap leg
  for the content a Task touches, the obligation moves to the **Task description**, which must name its
  own oracle — the command to run, the host to check, the file to diff — or state explicitly that no
  mechanical check exists and the Reviewer's read is the gate. Silence on both is the Architect's defect
  to fix, never a gap the dispatched role fills by guessing. **An oracle named with no clean-success
  signature is equally incomplete** — a role facing that STOPs and returns the question
  (`manifesto.md` §3): "there is no gate" is a permitted answer, "decide for yourself" is not.
* Commit messages are English, one logical change per commit. On a failed commit or rejected push: STOP
  and report — never bypass a hook, never force-push without explicit permission.

## 6. Merge Requests & the Merge Gate **(referenced by number — keep)**

* **Draft MR at dispatch.** The Architect opens the branch (§4) and its **Draft** merge request (task
  branch → default branch) together, at dispatch time, before the implementing role's sub-session
  spawns, and is the MR's author; the dispatch prompt carries the MR iid to the role (§11). **Why:** a
  push landing before GitLab observes an MR for that branch spawns a plain branch pipeline in addition
  to the MR pipeline; with the MR open from the first push, every push produces exactly one instead —
  the measured evidence behind this rule is `docs/decisions/workflow.md` §6. This saving materializes
  only where the project's own CI rules do not themselves spawn a duplicate branch pipeline — a consumer
  obligation, not enforced here. **The implementing role's duty at
  handoff is to verify the Draft MR still exists, never open a second one.**
  Fallback: only when the MR is genuinely absent (an interrupted/malformed dispatch) does the
  implementing role create it itself (`mr_create`, `draft: true`). The MR is where the Reviewer and QA
  work. **Exception:** a `kind::bug` Task filed against a red release-checkpoint run (§12) targets the
  **release branch** instead (`chore/release-v<X.Y.Z>`, §4), to turn that branch's own pipeline green;
  every other rule below applies to it unchanged.
* **Mechanical pre-merge scan for closing keywords, not a habit** — a description-only check has
  already missed one hidden in a commit message. Before marking an MR ready, run
  `tooling/closing-keyword-guard.sh` against the branch's own commits (every commit reachable from the
  tip but not the default branch) and the MR's own title/description (`--host`/`--project`/`--mr-iid`)
  — the two-channel scan is the default posture; a coordinates-less invocation must pass
  `--commit-channel-only` explicitly or the script exits non-zero rather than print a bare "OK" for a
  half-coverage scan. A clean run's single OK line names which channel(s) it scanned. Any hit, either
  channel, must be rewritten to a plain `#N` before the branch may merge.
* **MR titles and descriptions stay English-only** — §2's description-language rule is for Issue/Task
  descriptions, not MRs.
* **GitLab-native review and verify.** Review findings and QA bug reports are **inline discussion
  threads** on the MR, no report file; QA additionally commits a **red test** per encodable bug — the
  red pipeline is the intended block.
* **Red-test protection.** The implementing role MUST NOT delete, weaken, or park (skip, `@Disabled`,
  comment out an assertion, remove a script check) a red test QA committed. The only legitimate routes
  to green: fix the production code it indicts, or reply in the thread with an objection for QA to
  answer.
* **Resolution authority.** A thread is resolved only after verifying the fix. An unresolved thread is
  an open finding.
* **The branch must still carry the default branch's current tip at merge time** — a green pipeline
  attests to the tree it ran on, not to the tree that results once the target has moved past it; two
  branches can each merge cleanly and stay individually green while the *combination* never built, with
  nothing either pipeline could have caught. Check `git merge-base --is-ancestor origin/<default>
  origin/<branch>`; on failure, merge the default branch into this one and let the pipeline re-run
  before merging. **This cannot be a CI job** — a pipeline job attests at the moment it runs, and goes
  stale the instant a later merge lands; the check has meaning only run at merge time, by the merging
  role. A host offering merged-results pipelines or merge trains can enforce this leg instead; plain
  GitLab CE cannot, so it falls to the three-state recording below like any other leg.
* **Merge gate.** `mr_merge` (Architect-only) is the gate — see its own description for the exact legs
  it enforces, its refusal-on-first-failing-leg behavior, and its un-draft-then-merge act; it does not
  cover the branch-currency leg above, checked separately. A green pipeline counts only when it actually
  ran the cheap leg (§5) — a pipeline that never compiles or tests is not green whatever colour it shows.
  The expensive (release/freeze) tier (§5) is deliberately absent from a task-branch pipeline and never
  weakens this gate — it belongs at the release checkpoint (§12) instead. **The barrier tier (§5) is the
  one exception: unlike the expensive tier, it IS a task-branch pipeline leg, and this gate enforces it
  where the project has declared one:**
  * **Mechanism.** A barrier check is an ordinary job of the SAME merge-request pipeline the cheap leg
    already runs in — no separate pipeline, no `workflow:` rule change, no trigger variable — marked
    `when: manual` + `allow_failure: false`, so it sits idle on every ordinary push and is played
    deliberately, once, at merge time, never re-run per review round the way a job wired into the
    pipeline's ordinary rules would be. Which jobs count as this project's barrier is one declared list —
    a project's own `.claude/mcp-gitlab-config.json`, a top-level `barrier` object, key `barrier.jobs` —
    an absent or empty list means this project has no barrier and `mr_merge` behaves exactly as it does
    today. Where declared, the gate refuses on a barrier job still unplayed, played and red, or missing
    from the pipeline outright (a job whose own `rules:` stopped matching — a renamed variable, a
    `changes:` filter — is a broken barrier, never read as a pass: an honestly-green pipeline that never
    ran the job looks identical from outside to one that ran it and passed, and only the declared list
    tells the two apart).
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
    new status, no new label, the same shape as any other MR-side rework (§6's own red-test/red-pipeline
    handling above). **It counts toward §11's rework cap of 3 as its OWN loop** — a fourth loop under the
    identical limit, tracked separately from Coder↔Reviewer, Coder↔QA and the red-MR-pipeline fix loop
    above, never folded into any of the other three and never exempt from the cap either.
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
    the user's to make — never a Task's own to flip in passing ("Let the platform enforce what it can"
    below still governs where this setting is left off).
* **Red MR pipeline — the fix loop, bounded.** The Architect does not stop to ask: it diagnoses (job
  log, inline Code Quality findings, the project's per-pipeline report archive where one is named),
  fixes, reruns, repeats to green, then proceeds to the merge gate — the same autonomy the notification
  duty (§11) assumes (the loop stays silent on every red pipeline). Three bounds:
  * **Bound 1 — the generation ban still holds** (`manifesto.md` §1). The Architect self-fixes only
    non-code trivia (a docs/YAML typo, its own prose, a CI-config tweak); a production-code fix is
    dispatched to a Coder sub-session.
  * **Bound 2 — the rework cap applies unchanged** (§11, 3 rounds); beyond that, park at
    `status::awaiting-answer` and escalate.
  * **Bound 3 — a genuine design decision always halts the loop** (`manifesto.md` §3); if the fix
    requires an unauthorized choice, stop and ask.
  * **Visibility.** Every step surfaces an explicit status marker and the live pipeline URL
    (`field-notes.md` §9).
* **Let the platform enforce what it can.** Wherever the host can block a merge on a gate leg by
  configuration, turn it on — a leg left to a human remembering is the unmeasurable gate §5 warns
  against. Every leg ends in one of three recorded states (`project_params.md`, "Merge strategy"):
  **host-enforced**; **not enforceable, hence checked by hand**; or **deliberately off**, with its
  reason. The Architect fills these in when `project_params.md` is first written and re-checks them
  against what the host actually answers at §12's actualization step — a stale "on" is worse than no
  record.
* **The two settings:** `only_allow_merge_if_pipeline_succeeds` and
  `only_allow_merge_if_all_discussions_are_resolved` (the precondition for the MR's own
  `blocking_discussions_resolved` field to be truthful at all — with it off that field always reads
  `true`, so the `mr_discussions`/`mr_merge` tools count threads directly instead of trusting it).
  **Recommended default: both ON** — the accepted cost is that a single unresolved thread blocks the
  merge outright, and a sub-session that ends its turn without resolving its own thread leaves a merge
  the Architect must clear deliberately. A project leaving either OFF records that deviation and its
  reason in `project_params.md` ("Merge strategy").
* **Re-checking this posture against the live host draws on two MCP reads plus one script — the raw
  data and the interpretation are two different jobs, not one tool duplicating another.**
  `project_settings_get` (Architect-only) returns the six raw `GET /projects/:id` fields behind the two
  settings above plus whether the host deletes a merged source branch: raw values, no interpretation.
  `protected_branches_list` (READ — not Architect-only) returns the same push/merge access-level arrays
  the single-branch `GET .../protected_branches/<branch>` endpoint would, for every protected-branch
  rule on the project in one call — filter its result by name for the branch actually in question;
  `branch_get` still answers neither leg, reading a different endpoint that returns only a bare
  `protected` boolean. Between the two, the raw data behind all four legs is now reachable without
  `glab`. What neither one performs — and what `tooling/merge-gate-legs.sh` still exists for — is the
  leg-by-leg ENFORCED/DISCIPLINE-ONLY interpretation, `--accept-discipline` reconciliation against this
  project's own recorded deviations, and a CI-wireable exit code. Run `project_settings_get` and/or
  `protected_branches_list` for a fast raw-value check; run the script for the interpreted report,
  whenever this posture needs re-checking, including at §12's own release-checkpoint re-check.
* **Merge strategy** (merge commit vs. squash, and whether the source branch is deleted on merge) is a
  project fact (`project_params.md`, "Merge strategy"). The **`mr_merge`** MCP tool reads the merge sha
  and reports whether the source branch was removed — the Architect never composes the merge call by
  hand or guesses at cleanup.
* **An MR that must never be merged — superseded, abandoned, opened by mistake — is closed with the
  `mr_close`** MCP tool, never left open for a human to click Close in the web UI: it refuses on an
  MR that is not currently open (naming whether it is already merged or already closed) and otherwise
  closes it in one request; reopening a closed MR is out of scope for this tool.

## 7. Creating Work Items **(referenced by number — keep)**

* Creation authority is unchanged from §3. No mandatory staged draft, no separate bypass command — the
  Architect names what it is
  about to create (titles, parent if applicable, `depends-on`, intended status, milestone) and creates it
  once the user agrees, in the same exchange (`manifesto.md` §1's default analysis-and-plan mode governs
  that moment). A project wanting the old staged-draft ceremony back records that in `workflow_overrides.md`
  §7.
* **Cross-project tracker boundary.** Outside the project you are working in, creation authority narrows
  to the Architect alone, and even the Architect is read-only there with **exactly one exception**:
  creating a **new** work item in the sibling tracker, labels set only at creation and limited to
  `kind::`, `repo::` and the target type's own entry state (§2's sole entry state for an Issue,
  `issue::backlog`) — the `repo::` value resolved from the **target's own** `.mcp.json`
  declaration, never inferred from its label listing (group-level, so it lists every `repo::` in the
  group). Every other role stays read-only outside its own project, full stop: it reports a finding in
  its final message instead of creating anything. Parent (if applicable), milestone and any `module::`
  label on the new item, plus every transition **out of** the entry state it already arrives in, are the
  receiving project's own Architect's call, never set from outside. **Receiving-side intake:** such an
  item arrives already carrying that entry state — set at creation, alongside `kind::`/`repo::`, never a
  later pass — and a plain English body, no summary block (§2's exception, since the filing project
  cannot know the receiving `communication_language`). Intake is the receiving Architect adding the
  language block, in that language, together with parent/milestone/`module::` and the first transition
  out of the entry state; the English body itself is never rewritten or translated. This is the tracker-side twin of the
  filesystem write-boundary every `agents/*.md` loader already states. Concretely, and binding the
  Architect exactly as hard as any execution role, even for a one-line obviously-correct fix (it still
  lands as a Task filed and planned in the other project's own session):
  * no file edit, commit, branch, push or MR in another project's repository;
  * every other cross-project tracker mutation is mechanically impossible: `sibling_issue_create` is
    the only tool reaching another project's tracker — the server is pinned to one
    `MCP_GITLAB_PROJECT_ID` and `gitlab-fence.cjs` denies the CLI escape route.

  This does not narrow the sibling-bug channel below: a bug reported from a sibling project but found
  outside an active Task run is still filed **here**, in this project's own tracker, under the ordinary
  in-project authority above — "reported from a sibling project" names where the report came from, not
  where the Task is filed. Nor does it narrow the `depends-on` opaque-reference form (below, §11):
  recording an opaque cross-project token is a permanent note kept in this project's own tracker, never
  a mutation against the other one.
* **`depends-on` is recorded in the same machine-readable form it is read in (§11).**
  Its first line is a comma-separated list of tokens, or `depends-on: none`; free prose is allowed only
  on the lines that follow it (`work_item_create`/`work_item_update`'s `dependsOn` argument is
  schema-typed, so a free-text sentence cannot land in that slot). Applies to every work item, an Issue
  exactly like a Task (§2). A token is:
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
  1. **Resource edge** — genuine run-time mutual exclusion over a shared resource (§11's own list: a
     database, a fixed host port, a build cache, a licence server, a shared test tenant). A shared file or
     directory surface alone is not this kind — §11 decides what a shared file actually calls for, never
     this test.
  2. **Result edge** — one item's outcome would annul or supersede another item's result, whether that
     result has already landed or has yet to be produced (§11's pre-run requirements-consistency check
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
  created carrying `blocked` (§3) in the same creation step. An item with `depends-on: none`, or with
  only already-closed bare-iid dependencies and no opaque reference, is created without it. **The field
  is maintained for the item's whole life, never fixed at creation:** a fact of one of the three kinds
  above legitimately surfaces later — a blocking follow-up found mid-run, a blocking sibling Task agreed
  on after the first was already filed — and a recorded dependency legitimately stops holding later too;
  either way, `depends-on` is updated the moment the fact changes, on any open item, not only at filing.
  Outside a dispatch run's own close sweep / frontier recompute (§11's admissibility rule, which already
  keeps the bare-iid half of `blocked` derived automatically inside a run), keeping `blocked` in step with
  a `depends-on` edit made at any other time is the Architect's own duty, performed in the same act as
  that edit — the derived label follows the field, but nothing here performs that follow automatically
  outside the run mechanic just cited.
* **Where the project uses milestones** (`project_params.md`, "Milestones"; a project recording "none:
  this project cuts no releases" is exempt from this bullet with no override needed), every created item
  carries a **mandatory** `milestone` value, asked and recorded at creation — never silently
  auto-assigned. Its value is the open upcoming milestone (opened at creation, best-guess `v<X.Y.Z>`,
  if none is open yet — renamed at the cut without disturbing assignments already made) or an explicit
  `none` (backlog items; a pure tracker chore never carries one, per §12).
* `temp_md/`, `.claude/agent_config.md` and `.claude/secrets/` stay git-ignored; nothing under them is
  ever committed — verify before the first `git add .claude`. `temp_md/`'s surviving use is §11's durable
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
    open around it — the existing Parent-Issue Closure Sweep already holds an Issue open for as long as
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
  * **no invented label** — a follow-up needing a new `module::*`/`kind::*` is described in prose
    instead.

  A `follow-up` Task and a new Issue (Q2's two branches) both name their origin in the description as a
  plain `#N` reference, never a closing keyword (§6). A child Task (Q1's yes branch) needs no separate
  origin marker — its `parent` field already records where it came from.
  * **Worked example, one of each.** A Reviewer thread on a Task parented to an in-progress Issue finds a
    genuine defect in a file the diff never touched, unrelated to the review round in front of it — Q1
    is yes, so it becomes a child Task of that same Issue. A Coder on a standalone Task notices a small
    naming inconsistency in a neighboring, untouched file — Q1 is no (no parent Issue in play), Q2 is
    yes (a one-line rename) — a `follow-up` Task. A parked answer on a Task turns out to require a whole
    new authentication flow spanning several Tasks of its own — Q1 is no (new scope, not a defect), Q2
    is no (does not fit one Task) — a new Issue.
* **Who creates one.** The execution role that found the loose end returns the finding in its final
  message, exactly as it returns a question (§11), rather than creating the item itself, whichever of the
  three shapes above it turns out to be; its own tracker carve-out is `handoff::done` and nothing else
  (§3). "Created immediately" describes *when*, never *by whom*, and never *which shape*.
* **Recorded at the source, collected later.** The originating Task's closing report (`task-close.md`)
  records the loose ends it produced — iids, which of the three shapes each took, or an explicit "none" —
  the same mechanic used for the adoption-entry answer, so the knowledge is never re-derived afterward.
* **A second named case of direct creation: bugs — two channels, by where found, not severity:**
  * **Found outside an active Task run** (after close, in production, or reported from a sibling
    project) is filed as an ordinary `kind::bug` Task (§2) under the ordinary creation authority above —
    `depends-on`, milestone and status rules apply unchanged.
  * **Found inside an active Task run is not a work item at all** — an inline MR thread plus a committed
    red test per encodable bug (§6), fixed by the same Task that found it.
  * **No route is prescribed for a `kind::bug` Task** — dispatched and routed like any other; a project
    wanting a stricter route records that in `workflow_overrides.md`.
  * **`follow-up` and `kind::bug` are orthogonal** and may sit on the same Task — one marks *how* it was
    created, the other *what* it is.

## 8. Durable Documentation **(referenced by number — keep)**

* Durable decisions and constraints are recorded in `docs/` and `README.md` — compact, soft cap ~500
  lines — never left to rot in a closed Task or chat transcript.
* **The document set of record** — which documents an Architect reads before planning, and who owns
  each — is a project fact (`project_params.md`, "Document set of record"). Four are part of it in
  every project by construction: `.claude/AGENTS.md`, this file, `.claude/workflow_overrides.md` and
  `.claude/project_params.md`.
* **A durable document states what has been verified, and how — never a guarantee nobody tested.** A
  copy-paste example carries a placeholder, never a concrete value that will go stale. A line needs
  fixing only when it **both** rots **and** is copy-pasted. Which file, if any, carries this project's
  permitted current-version claim is a project fact (`project_params.md`, "Release & versioning").
* **An instruction carries rules, not rationale.** It states only what to do, what not to do, and how
  to do it; "why" belongs in it only as a last resort, and only where that "why" itself answers "how" or
  "when" — i.e. the rule cannot be applied correctly without it. Decisions taken, alternatives weighed,
  and history and rationale belong in `docs/` instead, mirroring the instruction files' own structure
  and names so where to look is obvious (e.g. `docs/decisions/<same name>.md`), kept apart from any
  topical documents `docs/` already holds so the two do not collide.
* **Provenance, history and the reasoning behind a decision belong in `docs/` instead** (see the
  bullet above), where a tracker number is appropriate and allowed — never inside a vendored
  instruction file itself (the `check-task-numbers` CI job enforces this for a vendored file: no
  `#<number>` naming a tracker item, this project's own or any other's, may appear in one, since a
  vendored file ships into a consumer with its own tracker and its own numbering, where such a
  reference resolves to nothing). **This rule is about
  instruction prose, not code:** a comment inside a vendored *script* is not an instruction file
  and is not covered — nobody reads a shipped script as a contract, the consumer just runs it, so a
  tracker number in its comments costs the consumer nothing and gives the maintainer real defect
  provenance instead.
* **Mechanics belong to whatever implements them** — an MCP tool, a `PreToolUse` hook, a CI job, a
  script. **Instructions own intent**: why a step exists, when it applies, who performs it. An
  instruction points at the implementation; it does not restate how the implementation works. Where a
  rule is mechanically enforced, the enforcement is the source of truth and the instruction says what
  the enforcement is *for* — never the reverse: a rule an instruction itself defines (a status graph, a
  label vocabulary) stays written out in full even where a tool also happens to enforce it, since the
  tool is downstream of the instruction there, not the other way around. The scope is deliberately wider
  than any one implementation kind — a false claim about what a *hook* covers is exactly as much a
  violation as one about a tool.

## 9. Agent Identities **(referenced by number — keep; read by every `agents/<role>.md` loader)**

Every dispatched sub-session authenticates as its **own** GitLab user, so commits, MR threads and
labels attribute to the role, not to whoever ran Claude Code. The portable loader hardcodes only the
PAT **path convention** — the identities themselves (username, commit email, PAT file per role) are
project facts (`project_params.md`, "Agent identities").

**Identity modes.** Every loader reads its own role's PAT file first and, if absent or empty, falls
back to one shared `.claude/secrets/gitlab/agent.pat` — a plain file-presence fallback, no config key.
* **Per-role mode** — six PAT files, one per role, each a distinct GitLab user; attribution is per role.
* **Solo mode** — only `agent.pat` exists; every role falls back to it and shares one identity.
  Attribution collapses, but every other mechanic (fail-stop, additive-only labels, Draft MR at
  dispatch) applies unchanged.

Both are legitimate, permanent choices, recorded in `project_params.md`.

**Provisioning and RBAC.** One GitLab user per dispatched role (per-role) or one shared user (solo);
one PAT per user, scopes `api` + `write_repository`, saved to its file with a trailing newline and
nothing else. Project role and token expiry/rotation policy are recorded in `project_params.md`.
**`.claude/secrets/` MUST be git-ignored** before the first `git add .claude`.

**Privileged operations above the execution level** — managing a project's CI/CD variables is the
measured case (`field-notes.md` §6) — sit above any execution identity's project role, whatever its
token scope. An execution role that hits such a wall escalates like any other ambiguity (§11); the
**Architect** performs it, using its own more-privileged identity.

**Rejected: provisioning execution roles at a level that clears this wall instead.** GitLab CE has no
"manage CI/CD variables" permission separable from Maintainer, which also grants push/merge to
protected branches — raising an execution role to clear the wall would silently convert a
platform-enforced merge-gate leg (§6) back into human discipline, and would grant standing read access
to every masked variable (the value-read endpoint is gated at the same level; masking only affects
job-log output, not API reads). This follows from the project-role fact `project_params.md` already
records, so no new slot or restatement is required.

**Fail-stop.** A loader HALTs with "agent identity not configured" only once **both** its own role's
PAT and the shared `agent.pat` are missing or empty — it never falls back further, to the ambient
`glab` config (shared, user-global state, `field-notes.md` §6). Never run `glab auth login` / `glab
config set token` from an automated session — that swaps the identity of every other concurrent
session.

## 10. Claude Code Hooks & Session Hygiene **(referenced by number — keep)**

* **One session = one role** (`manifesto.md` §8) — handoff only through Tasks.
* **`session-hygiene.cjs`** (PreToolUse, `Skill`) enforces "one session = one role" (above) on the
  interactive `Skill`-invocation path. A dispatched sub-session never calls `Skill` at all — it loads its
  role by **reading** `SKILL.md` instead — so this hook never fires for it (see "Boundary vs. detector"
  below for what covers that path instead). Mechanics: the hook's own header comment.
* **`architect-default.txt`** (SessionStart) prints the default-interactive-role banner.
* **`version-check.cjs`** (SessionStart, `startup`) warns — never blocks — when the vendored pin is
  behind agent-core's latest tag. Caches a successful lookup at
  `<project>/.claude/version-check-cache.json` (git-ignored); when the live lookup itself fails (a
  timeout included), warns from that cache instead, marked `(cached, checked <date>)`, and starts a
  detached background refresh so the next session's cache is fresh even when this one's live call was
  not.
* **`glab-identity.cjs`** (PreToolUse, `Bash`) denies a `glab` invocation carrying no inline credential
  of its own, so a forgotten export never silently runs under the ambient shared identity
  (`field-notes.md` §6). Fails open on any unexpected payload. Mechanics: the hook's own header comment.
* **`bash-host-guard.cjs`** (PreToolUse, `Bash`, Windows only) denies the unscoped filesystem walk that
  Git-for-Windows' MSYS layer maps onto the live Windows registry (`field-notes.md` §10). Fails open off
  Windows and on any unexpected payload. Mechanics: the hook's own header comment.
* **`gitlab-fence.cjs`** (PreToolUse, `Bash`) denies, in every session, every raw route to GitLab this
  project's MCP tools already cover instead — `glab`, a `curl`/`wget` reaching the project's host, and
  any reference to a path under the secrets directory. Wired only when the target has a committed
  `.mcp.json` naming a determinable GitLab host; otherwise a previously-wired entry is actively removed
  (`project_params.md` §8 records the armed state). Mechanics: the hook's own header comment and
  `docs/mcp-gitlab.md`.
* **`gitlab-secrets-file-fence.cjs`** (PreToolUse, `Read|Write|Edit|Glob|Grep`) closes the same
  secrets-path property on the harness's own file tools. Wired on the same condition as
  `gitlab-fence.cjs`. A bare, path-less `Glob` still enumerating a PAT file's own *path* (never its
  content) is a known, accepted gap (see "Classification" below). Mechanics: the hook's own header
  comment.
* **`commit-message-guard.cjs`** (PreToolUse, `Bash`) denies a `git commit` whose statically-known new
  message carries a closing-keyword reference next to an item reference — the commit-time counterpart of
  §6/§7's merge-time checks. Known gap: a message composed indirectly (reused, re-edited, or typed into
  an external editor) is not resolved to text. Wired unconditionally. Mechanics: the hook's own header
  comment.
* **`commit-identity-guard.cjs`** (PreToolUse, `Bash`) denies a `git commit` whose author/committer
  identity is missing, or not a pair actually recorded together in `project_params.md` §7's own
  agent-identity table (read live, at check time) — the mechanical counterpart of the prose-only "export
  identity before every commit" instruction every execution role's own agent-def already carries. Wired
  unconditionally. Mechanics: the hook's own header comment.
* **`worktree-isolation-guard.cjs`** (PreToolUse, `Bash`) — **WITHDRAWN, unconditionally allows,
  permanently.** It used to deny a dispatched sub-session's own branch-mutating git commands run against
  the shared main checkout, gated on `CLAUDE_CODE_CHILD_SESSION` in the process environment (believed to
  identify a dispatched context, never a resolved role — its earlier transcript-banner mechanism, "ROLE
  RESOLUTION REMOVED", had already been measured to resolve confidently to the orchestrating Architect's
  own last banner from inside a dispatch, every time). **That environment-variable gate was itself
  disproven**, measured directly in the TOP-LEVEL interactive Architect session's own Bash environment, not
  only a dispatched one (`field-notes.md` §7) — the variable identifies "launched by Claude Code", never
  "dispatched", so the guard denied the Architect's own ordinary main-checkout work. No replacement signal
  was found: `CLAUDE_CODE_SESSION_ID` is identical between a dispatched sub-session and its own top-level
  launch (measured directly), and `transcript_path` — the one remaining `PreToolUse` payload field — is
  exhausted by the same evidence already on record for the banner mechanism (its content, read from inside
  a dispatched sub-session, is not scoped to that sub-session either). No environment variable and no
  payload field this project has ever found distinguishes the Architect's own interactive session from a
  dispatched one. A signal-free alternative was weighed too, not merely a Claude-Code one: denying a
  branch-mutating verb whenever any linked worktree exists at all (plain `git worktree list`, no session
  signal needed) was rejected on its own merits — it would deny the Architect's own recovery work at
  exactly the moment an active worktree-isolated dispatch makes that recovery necessary. There is nothing
  left to narrow this hook's gate down to. Still wired (never deleted, so
  `check-hooks-wired.cjs` has nothing to flag and a future genuine signal has a home to land in), reduced to
  a single unconditional `allow()`. The invariant it used to enforce mechanically — a dispatched execution
  role never switches, stashes, or resets the shared checkout, or force-moves a branch there — is enforced
  by instruction text alone now, exactly as before this hook first existed. Mechanics: the hook's own header
  comment.
* **`git-bans-guard.cjs`** (PreToolUse, `Bash`) denies, unconditionally, in every session: repointing the
  shared push remote, a credential-shaped argument anywhere on a `git` command line (detected by shape
  alone, never by reading a real secret), a force-push, and `--no-verify`. The force-push and
  `--no-verify` legs are legitimate only with the user's own explicit, separately-exercised permission,
  which this hook cannot see, so it refuses unconditionally regardless. A sibling of
  `worktree-isolation-guard.cjs` (branch state) and `commit-identity-guard.cjs` (commit attribution), not
  a merge into either — its own subject (the network, and bypassing this project's own gates) is disjoint
  from both, and unlike `worktree-isolation-guard.cjs` it fires for every session. Mechanics: the hook's
  own header comment.
* **`vendored-file-write-fence.cjs`** (PreToolUse, `Write|Edit`) denies a `Write`/`Edit` whose target path
  is one `.claude/instructions.yml` lists — the file-tool counterpart to the drift guard, stopping a hand
  edit before it lands rather than only reporting the resulting drift afterward. Fails open on an absent
  or unparsable manifest. Wired unconditionally. Mechanics: the hook's own header comment.
* **`script-allowlist-guard.cjs`** (PreToolUse, `Bash`) turns the script channel into an ALLOWLIST rather
  than a denylist: a script invocation resolving directly under a `tooling`/`.claude/tooling` directory is
  denied unless that script's own header carries a `Classified agent-facing`/`Classified hybrid` marker —
  a script with no marker at all, or one classified `human-only`/`ci-only`/`vendoring-engine`, is denied,
  including a script this hook has simply never heard of. A sixth bucket, `architect-only`, is neither of
  those two flat dispositions: it is conditionally permitted based on the Bash call's own cwd rather than
  identity — denied from inside a linked worktree, permitted from the main checkout. Catches confusion and
  drift (a role that misread an instruction, a script run out of its own context, a new undeclared
  script); does NOT catch a session that deliberately writes a wrapper around a fenced script or pipes one
  into a shell by hand — that hole cannot be closed by heuristics over shell text, the same concession
  `gitlab-fence.cjs`'s own header already makes for shell-variable expansion. Fails open on a
  missing/throwing shared module. Wired unconditionally. Mechanics: the hook's own header comment.
* **`push-credential-guard.cjs`** (PreToolUse, `Bash`) denies a resolved `git push` invocation unless its
  own command line carries both halves of the read-only credential-helper recipe (`field-notes.md` §7): a
  leading `-c credential.helper=` reset, then a `-c credential.helper='!...'` entry naming a PAT file. It
  originally also denied a recipe naming a PAT file other than the resolved acting role's own; that
  second leg was removed once measurement showed the identical role-resolution defect
  `worktree-isolation-guard.cjs` also removed its own use of — both hooks shared `active-role.cjs`'s
  resolver, which resolves to the orchestrating Architect from inside every dispatched sub-session,
  never the dispatched role's own identity. `active-role.cjs`'s resolver is still reused here, but only
  cosmetically now — to name a
  PAT file in the deny message's own ready-to-paste remedy, never to gate anything. Fires for EVERY
  session, the Architect's own included — unlike `worktree-isolation-guard.cjs`'s own narrower scope, an
  Architect pushing bare has the identical defect. Wired unconditionally. Mechanics: the hook's own
  header comment.
* **`dispatch-guard.cjs`** (PreToolUse, `Agent`) denies a role dispatch (`subagent_type` one of the six
  execution roles) whose label does not match the "Dispatch label" grammar above, whose label names a
  role other than the `subagent_type` actually passed, or whose `isolation` is not exactly
  `"worktree"` — the mechanical backstop for both §11 disciplines the Architect's attention alone used
  to carry unassisted. Every other `subagent_type` is allowed untouched; no escape hatch for a
  deliberately non-isolated spawn (a temporary unwiring of this hook is the only route). Fails open on
  any unexpected payload. Mechanics: the hook's own header comment.
* These fifteen are wired into `.claude/settings.json` by `bootstrap.sh` when the `tooling` layer is
  selected. Any project-specific hook beyond them is recorded in `project_params.md` ("Project-specific
  hooks"), including what it blocks.

**Boundary vs. detector.** Where a property has more than one guard in front of it, its **boundary** is
the guard positioned at the last point before the property could actually be violated — a gap in it IS
the defect. Every other guard is an **early detector**: it catches the identical mistake earlier, but a
gap in it only costs lost time, since the boundary behind it still stops the mistake. A property with
only one guard holds that guard to boundary rigor by necessity.

**Review consequence** (`reviewer/SKILL.md` §5): a documented gap in a detector is never, on its own,
grounds for a Blocker/Critical finding — the boundary still enforces the property. A gap in a boundary
IS the defect, held to ordinary severity rules like any real bug.

**Worked example.** A closing keyword is inert on a task branch — GitLab acts on it only once it
reaches the default branch, and for a dispatched agent the only route there is the merge call itself.
`mr_merge` (§6) is therefore this property's **boundary**: it re-fetches the MR's title/description and
every commit in range and refuses the merge on a hit. `mr_create`/`mr_update`'s own check, the
commit-time hook above, and a project's own CI check (where wired) are each an early **detector** for
the same property, in ascending order of cost-per-miss — none needs to be complete, since `mr_merge`
still refuses regardless.

**Classification of the guards above:**
* `gitlab-fence.cjs` (its `glab`/`curl`/`wget` denial and its secrets-path leg) and
  `gitlab-secrets-file-fence.cjs` are each a **boundary with no detector in front of them** — nothing
  downstream re-checks whether a raw mutation or a leaked token already happened. `gitlab-secrets-file-fence.cjs`'s
  documented bare-`Glob` path-enumeration gap is a non-breach, not a gap in this sense — it never exposes
  the file's *content*.
* `bash-host-guard.cjs`, `worktree-isolation-guard.cjs` and `push-credential-guard.cjs` are likewise
  **boundaries with no detector**: each is the only thing standing in front of its own mutation (spawning
  the runaway `find`; a branch-mutating command against the shared checkout; a `git push` reaching the
  remote under whichever identity the ambient credential manager happens to answer with) — a gap in any of
  them is the underlying defect, not a cheap early catch. Nothing downstream re-checks a push's own
  credential configuration once it has already gone out: `commit-identity-guard.cjs` checks the pushed
  commits' author/committer, a disjoint property that can pass while the push itself still lands under the
  wrong identity.
* `vendored-file-write-fence.cjs` is an early **detector** for the same "no hand edit to a vendored
  file" property the project's own drift guard already polices as this property's boundary (a project
  wiring the `tooling` layer runs it as a merge-gate CI job, `project_params.md` §4) — it stops the edit
  from ever landing in the working tree at all, strictly earlier than the boundary, never a replacement
  for it; a gap in it costs a live drift-guard failure to catch instead, never a silent bypass.
* `session-hygiene.cjs` is a **boundary only for the path it actually gates** — an interactive session's
  `Skill` call, standing behind two textual detectors (the manifesto §8 preflight, each role's own
  `SKILL.md` §0). **A dispatched sub-session never calls `Skill` at all**, so the hook never fires for
  it; on that path, the role's own step-0 preflight IS the boundary, with nothing mechanical behind it.
* The commit-time closing-keyword guard and the MCP-side checks inside `mr_create`/`mr_update` are
  **detectors**; `mr_merge`'s own check is the boundary (the worked example above).
* `work_item_create`'s follow-up-origin check does not fit this duality — an Issue/Task description is
  never scanned by GitLab for closing references, so it protects a provenance convention, not a
  boundary-backed property; a gap in it is an ordinary convention violation.

## 11. Orchestrated Dispatch (sub-session pipeline) **(referenced by number — keep)**

The binding contract for dispatching execution roles into sub-sessions — a fresh one at first dispatch,
resumed across that same Task's later rounds where possible (see "Mechanic" below). Dispatch is an
**option**; the manual `/clear`-per-role flow stays valid.

* **Human gates — four slash commands.** `/dispatch` authorizes dispatch; `/close` the final close;
  `/turnkey` both, for one unpaused round; `/release-turnkey vX.Y.Z` a whole release (§12). See
  `.claude/commands/*.md` for exactly what each authorizes. Plan and agree the plan first
  (`manifesto.md` §1). The Architect never closes a Task without a human gate.
* **Mechanic — three distinct rules, not one.** These used to be collapsed into a single phrase
  ("spawned fresh and non-inheriting"); they are separated here because the letter of that phrase forbade
  more than its own reason justified.
  1. **An execution role never inherits the orchestrating Architect's own context.** Unchanged and hard,
     with no exception: one role per sub-session, via the `Agent` tool (`subagent_type: "<role>"`). The
     agent-def at `.claude/agents/<role>.md` pins that role's model, tool allowlist and role-load/auth
     boilerplate — a recorded decision. **Overriding the model at dispatch on the agent's own judgment is
     STRICTLY PROHIBITED** (it silently overturns that decision and roughly doubles limit consumption for
     an upgrade); if a slice warrants a different model, stop and ask the user, dispatching only per their
     answer, or per a concrete criterion the user has already recorded in `workflow_overrides.md` §11.
  2. **Resuming a role's own already-dispatched sub-session across the rounds of the SAME Task is the
     norm, not a deviation.** It is not the case the rule above forbids: the role inherits its own prior
     turn, never the Architect's, so nothing about "never inherits the Architect's context" is touched by
     continuing a round-2 message inside the same sub-session that did round 1. Prefer it over a fresh
     dispatch per round. The reason is economic and measured, not stylistic: a rework round resumed inside
     the existing sub-session has cost on the order of tens of thousands of tokens, while a fresh dispatch
     pays the full role-load/auth/contract-reading cost again on **every** round — an order of magnitude
     more, before the round's own work even starts. Three costs come with this choice and are recorded, not
     hidden, because a real trade was made: **anchoring** — a resumed agent can defend the position it
     already argued in an earlier round, moving only under successive outside pressure rather than
     re-deriving its own answer fresh — **invisible compaction** — a long-lived sub-session may
     compact its own context mid-run, and the orchestrating Architect has no way to see that this
     happened; a role that has silently lost detail looks identical to one that never had it — and
     **lost isolation**, a third cost this section used to omit entirely. The harness call
     that resumes a sub-session takes only an addressee, a message and a label — no `isolation`
     argument exists on it at all, unlike the spawn call that opens a Task's first round (below). A
     resumed round therefore cannot be confirmed as re-entering the worktree its first round may have
     had — it runs in whatever checkout the harness leaves it in, and that outcome is not guaranteed
     either way: a live multi-round run has measured BOTH, one round apart on the same Task — a resumed
     session that kept its own worktree, and a later resumed session that silently fell back to the
     shared main checkout instead, with no error and no refusal either time. This is a harness fact
     about the resume call itself, not an Architect choice or an omission fixable by passing anything —
     treat every resumed round as unconfirmed for scheduling purposes (below), never as inheriting its
     first round's isolation either way; see "Isolation defaults..." below for the same gap stated from
     the spawn side, and the round loop's shared-checkout check for how a role landing in the shared
     checkout unnoticed is caught.
  3. **A fresh sub-session is the documented fallback for when resumption is genuinely impossible** — the
     prior sub-session's process is gone, or the harness offers no way to resume it — never a default
     reached for out of caution about point 2's costs. Do not treat a resumable session as unresumable
     merely because anchoring or compaction is a risk; those costs are the reason to watch the resumed
     round's own output, not a reason to discard the cheaper path.
  **Blocking by default, either way:** spawn or resume, wait for the final message, then drive the next
  `status::*` transition.
* **A dispatched execution role never ends its own turn with a background process it started still
  running** — a pipeline watch or anything else. Its final message is its last act: whatever it started,
  it has either waited for in the foreground or already stopped. **No pre-handoff pipeline wait is
  required of it at all** — the merge gate checks the MR pipeline itself (`mr_merge`, §6), and the
  Reviewer/QA sub-session sees the pipeline's own state once dispatched, so a role hands off the instant
  its own work is pushed. A role that genuinely wants the pipeline's result before handing off uses the
  blocking `pipeline_wait`, never a background watch — the background form (`field-notes.md` §9's third
  shape) is the orchestrating session's own tool, for a turn that keeps working while it waits, never a
  dispatched role's at the end of its own turn. A dispatch prompt never asks a role to wait for the MR
  pipeline before handing off. **The Architect's own counterpart:** a returned sub-session that reports
  background work of its own still running is stopped, not left idle.
* **Pre-dispatch availability check.** Before dispatching to a role, call `health` on that role's own
  MCP server. A failed probe means: do not dispatch — report it instead. Partial availability is real,
  not hypothetical — a run has been measured with `architect` up and every one of the six execution-role
  servers down. Dispatching an execution role into that state spawns a sub-session that can do the work
  and then has no way to signal it back — no `handoff::done`, no MR thread, no escalation — leaving the
  tracker silently un-advanced once the sub-session's final message comes back: the worst of the
  available failure modes, because nothing looks wrong.
* **Round-boundary pulse.** At the boundary of every round of a multi-item or orchestrated run
  (`/turnkey`, `/release-turnkey`, a dispatch batch), call `health` again before the next round
  dispatches. No run shape is exempted — the probe is cheap, and carving out an exception by run size is
  deliberately not done. This catches a channel that died mid-run at the next round boundary rather than
  at whatever arbitrary call happens next.
* **Invariants.** The Architect stays the sole status authority and never writes production code
  itself. Re-read the Task on every transition — a long orchestration turn may be compacted.
* **Notification duty.** A push notification fires at exactly **two** moments — **park** and
  **merge/done** — never on every red pipeline (the fix loop stays silent). Each fires as the turn's
  final action (`field-notes.md` §9). Delivery is best-effort.
* **Rework cap = 3 rounds** per loop (Coder↔Reviewer, Coder↔QA, the red-MR-pipeline fix loop §6, the
  red-barrier fix loop §6 — each its own loop, each attempt counts as one round). Beyond that: park and
  escalate. A different cap is recorded in
  `workflow_overrides.md` §11.
* **Escalation.** A sub-session hitting ambiguity STOPS, adds `handoff::question`
  to its own Task via `handoff_signal` (`kind: "question"`) — its ONE tracker act for a STOP, mirroring
  `handoff::done` for a finished step — and returns its question in its final message; it mutates nothing
  else. The Architect parks the Task and records the question via `park_ask` as a comment (below),
  removing `handoff::question` in the SAME request as the transition into `status::awaiting-answer`
  (§3's coupled-removal rule) — writing the comment is the Architect's own act either way. If the
  Architect instead decides the question does not name a genuine ambiguity, it dispatches onward without
  parking at all — `status_transition`'s own coupled PUT clears `handoff::question` on that move too, so
  the label never survives past whichever transition follows it. The execution role's own carve-out is
  now `handoff::done` **or** `handoff::question` (§3) — never both in the same call, and never any other
  label.
* **The comment channel.** A parked Task's question and its answer are both durable comments on the
  Task — written by every park this section names (a sub-session escalation, a rework-cap breach, the
  readiness pre-pass's "not ready" case). One shape covers both directions, modelled on
  `task-close.md`'s execution-report mechanic: a short human-readable line followed by a fenced JSON
  block, schema `kekrop-task-park/1`:

  ```json
  {"schema": "kekrop-task-park/1", "kind": "question", "task": 42, "role": "coder",
   "stage": "impl", "asked": "<ISO8601>", "text": "<the question>"}
  ```

  `role` names who asked (the execution role, or `architect` for a park with no sub-session). `stage` is
  the `status::*` parked from, for the resume below.

  An answer is a comment with the same schema, `"kind": "answer"`. The user may write it directly — a
  plain-language reply is recognized as the answer, the newest comment on the Task after the question —
  or the Architect records it from chat on the user's behalf with `"recorded_from_chat": true`:

  ```json
  {"schema": "kekrop-task-park/1", "kind": "answer", "task": 42,
   "answered": "<ISO8601>", "recorded_from_chat": true, "text": "<the answer>"}
  ```

* **Transcribe before acting.** A chat answer is recorded via `park_answer` **before** acting on it in
  any way — the tracker, not the transcript, is the source of truth.
* **The `handoff::answered` direction signal.** `status::awaiting-answer` alone does not say which
  direction a parked Task is in. `handoff::answered` closes that gap, modelled on `handoff::done`:
  additive, set by whoever produces the answer, removed only in the coupled resume action.
  * **Without** it — still waiting on the user (the user's own board filter).
  * **With** it — answered, the Architect's own inbox.
  * `park_answer` adds it right after posting the answer comment when the Architect transcribes from
    chat — two sequential HTTP calls, never atomic. **If the label patch fails after the note has
    posted**, the Task is left with the comment but no label; `park_answer` surfaces this as a refused
    tool result. No other tool can set `handoff::answered` (`label_add`/`label_remove` and
    `work_item_update`/`work_item_create` all refuse the whole `handoff::` family) — recovery is
    setting the label directly in the tracker's web UI, never a retry of `park_answer` (its note is not
    idempotent and would duplicate). This failure is invisible to the non-agent-author check below,
    since a chat-transcribed note is Architect-authored, not the user's — look instead for a Task whose
    newest comment parses as a `kekrop-task-park/1` answer while `handoff::answered` is still absent.
  * **The user's own path needs no agent running at all** — answering in the tracker's web UI sets the
    label with a quick action on its own line inside the answer comment: `/label ~"handoff::answered"`.
  * Removed only coupled with the resume: `status_transition` called with `parkedFrom` clears
    `handoff::answered` in the SAME request that restores the parked stage.
* **Session-start awareness pass (the Architect's own first-action duty, not a hook).** The mid-run
  re-check (below) only runs while a run is open, so an answer arriving after a run ended sits unwatched
  until the user raises it again. Closing that gap is a documented first-action duty rather than a
  `SessionStart` hook (a hook would pay its cost on every session of every role for a fact only the
  Architect ever acts on): **at the start of an interactive session, before anything else, the
  Architect lists every open Task carrying `status::awaiting-answer`** and reports which also carry
  `handoff::answered` (act on these first) and which do not (still waiting on the user).
  * **The same pass catches the forgotten quick action.** A parked Task's newest comment being from a
    non-agent author (the user is the only non-agent identity this tracker ever sees) **is** the answer
    regardless of whether `handoff::answered` landed — the pass flags such a Task if the label is still
    absent.
  * **This cannot catch `park_answer`'s own failure window** — there the newest comment is still
    Architect-authored. The pass therefore also flags a parked Task whose newest comment parses as a
    `kekrop-task-park/1` answer (either author) while `handoff::answered` is absent — that pattern is
    this specific failure's signature. Recovery is the same as above: the tracker's web UI, never a
    `park_answer` retry.
* **The run.** A gate authorizes a **run** over the work item(s) it names — held for the run's entire
  duration, however many turns. `/release-turnkey`'s phase 1 takes every **open** item (Issue and Task
  alike) carrying the named milestone as the run's initial set, in place of an explicit argument; every
  mechanic below applies to it unchanged.
* **Resolving the named work into the run's initial set.** `/dispatch` and `/turnkey`'s `$ARGUMENTS` may
  name any mix of Task iids and Issue iids in a single invocation — the argument forms themselves and
  the by-label detection rule are `.claude/commands/dispatch.md` and `.claude/commands/turnkey.md`'s own
  "Argument forms" (identical text in both, deliberately never restated a third time here). Resolution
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
  plan — the run ends, planning mode resumes, and the Architect first creates whichever of §7's shapes
  the new scope calls for, naming it so it is not lost; the user aborts explicitly; or the surfaced
  question is itself about
  scope, so any answer necessarily re-plans — the run ends the moment the question is asked, and says
  so. Ambiguity about which applies is resolved by asking (`manifesto.md` §3).
* **Dispatch prompt language.** Agent-to-agent plumbing, not a `communication_language` surface
  (`manifesto.md` §0) — English, except a verbatim quote of the user's own wording.
* **Dispatch label.** Exactly three admissible forms, English regardless of `communication_language`,
  the separator a single U+00B7 MIDDLE DOT with exactly one space either side — nothing else is
  admissible (mechanically enforced on every fresh spawn by `dispatch-guard.cjs`, §10):
  * `<role> · #<iid> · <subject>` — a Task dispatch, the ordinary case (unchanged):
    `coder · #<iid> · engineering bar`.
  * `<role> · !<mr> · <subject>` — a dispatch keyed to a merge request rather than a Task (a release
    MR's review pass): `reviewer · !<mr> · release review`.
  * `<role> · release vX.Y.Z · <subject>` — a §12 release-checklist step, which has no Task iid by
    construction: `tech-writer · release vX.Y.Z · assemble release notes`.
  `<role>` is one of `coder | qa | reviewer | devops | runner | tech-writer`; `<subject>` is non-empty
  and does not begin with whitespace. A rework pass still names its round inside `<subject>`, never a
  fourth key: `reviewer · #<iid> · rework r1`. **The role named in the label always equals the
  `subagent_type` actually passed** — this is checked, not merely conventional (`dispatch-guard.cjs`
  below).
* **Routing.** Every one of the six execution roles is dispatchable by default. A project not
  dispatching a role, or binding one to a `stack/<name>/` layer, records that in `workflow_overrides.md`
  §11 — a role not dispatched still needs an explicit `project_patterns.md` stub or its fail-stop halts
  it.
* **Scheduling unit.** Within a run, the unit of scheduling is a **stage, not a Task** — every
  `status::*` transition is the Architect's alone (§3), so parallelism is *across* Tasks, at stage
  granularity.
* **The round loop.** Compute the **frontier** — the next pending stage of every in-flight Task, plus
  every newly admissible Task (below) — and, for every Task newly entering the frontier at impl, open
  its branch, Draft MR and draft execution report together first (§4, §6; `report_open`) so the dispatch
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
  stay in `task-close.md`, never duplicated here. **The one gap this design does not close, stated
  plainly rather than implied shut:** an ADDITIONAL round of the SAME stage — a second Coder rework pass,
  say — has no status transition to hang a declaration on; `report_append_dispatch`, called directly, is
  still the only place that records it (auto-closing the previous round's own window the same way), and
  nothing forces that second call to happen. This is the accepted cost of leaving the status graph itself
  unchanged (no `status::impl -> status::impl` self-edge, no separate round entity) — smaller than what it
  buys, but real, and not to be described as closed. What happens next forks on whether isolation
  is **confirmed** for every Task about to run concurrently:
  * **Confirmed isolation — continuous scheduling (the default once confirmed).** Dispatch does
    not wait for a batch: as each sub-session returns, its outcome runs through the critical section
    below (apply its coupled label transition, §3; merge it if mergeable; recompute the frontier) and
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
    **`worktree-isolation-guard.cjs` (§10) is withdrawn** — it used to
    add a narrower, before-the-fact denial of a role's own branch-mutating `git` command against the
    shared checkout, layered on top of this after-the-fact sample; no signal available to it ever
    distinguished the one caller it needed to exempt (§10), so this check is the only mechanical
    backstop this property has, detecting rather than preventing.
  * **The critical section: shared-checkout check, then frontier recompute, then merge — serialized, one
    at a time.** Check the shared checkout first (above). Then, in this order (never reversed, since
    Admissibility reads `blocked` as part of its own predicate): **first**, remove `blocked` (§3) from
    any Task whose **bare-iid** dependencies have all just closed (never for a Task naming an opaque
    reference — this recompute cannot know whether that has resolved); **second**, once that update is
    applied, (re-)check each Task's admissibility (below) and re-check every Task this run parked for an
    answer (the mid-run re-check, below). Then merge what is mergeable (serially, dependency then iid
    order — "Merges are serial" below) as part of this same section. Repeat until the frontier is empty.
    **What is NOT serialized:** a Task's own implementation/review/QA stage runs concurrently with every
    other in-flight Task's, up to the parallelism cap — only the bookkeeping (label transitions, merges)
    stays single-threaded.
  * **Nothing else changes:** the Architect stays the sole status authority regardless of scheduling
    mode; the parallelism cap (`project_params.md`, "Branching & concurrency") is honoured exactly as
    before.
* **The mid-run re-check.** Every frontier recompute re-reads every Task this run parked at
  `status::awaiting-answer` and admits any that has been answered — remove `status::awaiting-answer`,
  restore the `status::*` its question named as `stage`, and let it re-enter the frontier. It runs at
  every recompute (every sub-session return under continuous scheduling; end of round, and whenever a
  slot frees mid-round, under the round-barrier path). **A parked Task whose answer is new scope or a
  changed plan is NOT admitted** — the run-ending cases above still govern it: in a single-item run this
  ends the run; in a multi-item run, that Task and its dependents stay held and reported as not-run.
* **Admissibility.** A Task is admissible when every **bare iid** in its `depends-on:` is **closed** and
  it does not carry `blocked`. For a Task naming at least one **opaque reference**, the label is the
  only signal that can exist, so it becomes authoritative there — never admissible while `blocked` is on
  it, regardless of bare-iid state. `blocked` (§3) stays derived for the bare-iid half (added at
  creation when a dependency is open, removed by the close sweep or the frontier recompute), never set
  or left off at discretion; for the opaque half, §3's Architect hand-clear is the one exception. The
  `depends-on` field is authoritative for the bare-iid half; `blocked` for the opaque half. An
  unparseable or absent value is HALT-and-ask, never a guess. **This rule never makes a cross-project
  API call** — the opaque half is checked only against the label already on the Task.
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
  (`field-notes.md` §7), so the credential half of the old harness-worktree caveat no longer disqualifies
  it. **This default has no lever to reapply on a resumed round** — "Mechanic" point 2 above states the
  reason (the resume call itself accepts no `isolation` argument), and it is not a gap this default can
  be widened to close: a resumed round's isolation cannot be confirmed one way or the other, full stop,
  by harness limitation rather than choice, for as long as this project resumes rather than re-spawns
  per round — no lever exists to pass, whatever the checkout it actually happens to land in turns out
  to be. Nothing here is asking a Task to
  be re-dispatched fresh every round instead — that would trade this cost for the order-of-magnitude one
  point 2 already recorded; the honest fix is catching it (the round loop's shared-checkout check,
  below), not pretending isolation still holds where the harness gives it no way to.
  * **A project whose build makes this expensive records an explicit opt-out** in `project_params.md`
    ("Branching & concurrency") and reverts to the previous **concurrent-only** mode: isolate a Task only
    when it will actually run alongside another already in flight, and dispatch a genuinely solo Task
    directly in the shared checkout. A fresh worktree has no build output — a Maven/Gradle/npm-style
    dependency cache stays machine-global and is not lost, but compiled output is not carried over, so a
    heavy build pays a full build per dispatch under the always-isolate default instead of an incremental
    one under this opt-out. **That opt-out costs build time, never protection: the push-credential guard
    (§6, `field-notes.md` §7) covers the shared checkout unconditionally, in either mode.**
  * **Whichever isolation mode is in force, recorded isolation of every OTHER resource a concurrent run
    touches** (a database, a fixed host port, a build cache, a licence server, a shared tenant) is still
    required — the worktree default above only ever answers the filesystem half, under `always` exactly
    as under `concurrent-only`. Where `project_params.md` ("Branching & concurrency") has not recorded a
    needed shared resource as isolated, a multi-item concurrent run **degrades to serial silently** for
    that resource. **This precondition is CHECKED, not merely recorded:** before dispatching a Task that
    will run concurrently with another already in flight, the Architect confirms isolation is
    **actually** in force for every item about to run concurrently — an item it cannot confirm is
    dispatched alone. This check is unconditional on isolation mode; only the filesystem half above ever
    varied by mode.
  * **Worktree dispatch has measured friction — named here rather than left for a project turning on the
    default to hit one dispatch at a time.** The push recipe this file and every `agents/<role>.md` print
    resolves the secrets-directory path from a bare, standalone `git rev-parse` command whose printed
    output is then spelled out as a plain literal — never captured into a shell variable via a `$(...)`
    substitution — because the harness's own worktree-isolation sandbox refuses ANY command that nests a
    `git` invocation inside a substitution from a dispatched worktree, even one with no push attached: a
    git command judged too complex to verify it stays inside the worktree (verified empirically;
    `docs/decisions/worktree-push-recipe.md` records the measurements). That is also the one shape
    verified to satisfy this project's own push-credential guard, whose tokenizer needs
    the literal `-c credential.helper=!"..."` text to actually appear, unhidden behind a variable. A
    `SessionStart` hook never fires again for a role dispatched into a linked worktree — `field-notes.md`
    §7 already records this and its consequence (no per-worktree state can be established by a
    `SessionStart` hook keyed to the dispatch itself). And a dispatched sub-session's own hooks execute
    out of the MAIN checkout, never the sub-session's own worktree — `field-notes.md` §7 also records
    this now — so a hook fix authored inside a worktree can never be verified
    end-to-end by the very session that wrote it — narrowing or fixing that mismatch is also a tracked,
    still-open follow-up. None of this is a reason to withhold the default; it is what turning it on
    should be expected to cost.
  * **What a harness-created worktree carries in beyond tracked content: whatever the project's own
    `.worktreeinclude` lists — verified empirically, not merely read from the harness's own
    documentation; format and mechanics: `field-notes.md` §7.** A project that ships one at its
    repository root gets those git-ignored files — chiefly
    `agent_config.md` (`communication_language`) — copied into every worktree the harness creates, no
    dispatch-time step required. **A project that has not adopted `.worktreeinclude` still falls back
    to English** for `communication_language` specifically — no `git`-resolvable fallback exists for
    it either way, so the file is the only route that carries it in. A project unwilling to accept the
    English fallback either adopts `.worktreeinclude` or escalates to the user (`manifesto.md` §3) —
    never an improvised manual worktree of its own.
  * **A harness-created worktree may not be checked out on the Task branch at all — it can land on a
    placeholder branch of the harness's own naming instead**, when the Task branch is already held by
    another worktree (most commonly a still-live earlier round's own worktree for the same Task). This
    is a general git constraint (`field-notes.md` §7), not a defect of this mechanism. Work through it
    via the recipe there: a local branch created from the fetched remote tip, never a checkout of the
    Task branch itself, and never a reach into the other worktree.
  * **Where a harness does not support `isolation: "worktree"` at all**, that is an escalation to the
    user (`manifesto.md` §3), never an improvised `git worktree add` of its own — see `field-notes.md`
    §7 for the measured reasons no manual fallback is offered.
  * **Confirming isolation, mechanically:** the dispatch call named `isolation: "worktree"` for every
    item being dispatched (the always-isolate default), or for every item about to run concurrently (the
    concurrent-only opt-out). An item this cannot be confirmed for does not enter the batch — under the
    always-isolate default, that is the harness-unsupported escalation immediately above, never a silent
    fallback to an unisolated dispatch. `worktree-isolation-guard.cjs` (§10), which used to back this
    precondition, is withdrawn — but **`dispatch-guard.cjs` (§10) now backs it again, for exactly the
    fresh-spawn case this bullet covers:** it denies the `Agent` call itself when a role dispatch's own
    `isolation` is not exactly `"worktree"`, with no escape hatch. So checking it here is no longer the
    whole belt on its own — it is a detector in front of that hook's own boundary. **"Confirmed" describes
    one spawn call, never a Task's whole run.** It lapses the instant that Task's own sub-session is resumed for a
    later round — a rework round, or a further stage the same role's sub-session is asked to continue —
    because the resume call carries no `isolation` argument to confirm in the first place ("Mechanic"
    point 2, "Isolation defaults..." above). Treat a Task past its first round of a given role's
    dispatch as running in the shared checkout for scheduling purposes, whatever its first round
    confirmed; the shared-checkout check below is the actual backstop for exactly this gap, not this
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
* **What catches a silently wrong merge where no executable gate exists.** Most of what a project like
  this merges is prose/config/instructions, with no compiler or test to indict a bad combination of two
  clean edits — outcome 3 above, or any ordinary merge, can land wrong with nothing failing loudly.
  `depends-on` cannot catch this either — it orders Tasks, never verifies output. The catch is a
  **mechanical document-versus-reality check**: a script comparing the merged artifact's real state
  against what the documentation claims, run as its own gate. A project builds one per surface once that
  surface is identified as prone to this failure.
* **Parking is per Task** — a parked Task suspends itself and its dependents while the run continues.
* **Merges are serial**, dependency then iid order; re-check the next MR's pipeline/mergeability against
  the moved target after each merge. A merge conflict parks that Task (the Architect does not resolve
  it, `architect/SKILL.md` §1); the run continues.
* **Nothing is silently dropped.** A Task whose dependencies never close within the run is reported as
  *not run*, by iid, with the dependency that held it.
* **Loose ends are reported once, at run end** — by iid, one-line subject, and which of §7's three
  shapes each took, in the run's closing report.
* **Channel loss is a defined stop, not an error to route around.** When a pre-dispatch or
  round-boundary `health` call (above) fails, or a live MCP call itself errors and does not recover on
  retry, the run halts (`field-notes.md` §6, §11). **Parking itself needs the very channel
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

## 12. Release & Versioning Checklist **(referenced by number — keep)**

* **The Architect owns releases** and flags a release-worthy state proactively. The cut itself is the
  user's call.
* **Driving the checklist.** Run by hand, or end-to-end by **`/release-turnkey vX.Y.Z`** — the fourth
  human gate (§11) — which runs the named milestone's still-open work to completion first (phase 1, a
  milestone-wide run per §11), then this checklist unabbreviated as phase 2, but only when phase 1
  finishes with nothing parked, nothing not-run, and no unresolved loose end (any of §7's three shapes);
  otherwise it stops before
  the checklist starts, cutting nothing. Its argument names an **open** milestone by shape (a version
  string, never a bare iid) — nonexistent or already-closed is a HALT; it never creates, reopens, or
  guesses a milestone.
* **Version single-sourcing:** the version lives in exactly one place (`project_params.md`, "Release &
  versioning"), together with publish/deploy steps and the SemVer policy. A version copied into a
  second file is stale the moment the next tag is cut.
* **Milestones track releases.** Named `v<X.Y.Z>`, matching the release tag, always **project-level**
  (never group-level — release cycles are per-project). Source of truth is git: a Task carries the
  milestone of the release whose MR merged it; an Issue carries the milestone of the release that
  closed it (its last Task's release). An item with no merged MR carries no milestone.
  **Mid-cycle assignment is a plan hypothesis, never a shipped fact:** §7 makes the field mandatory at
  creation (the upcoming milestone MAY be pre-created, best-guess, renamed at the cut without disturbing
  assignments if the bump differs), and an already-open item MAY be assigned it at any moment — reconciled
  at the cut by step 8, which corrects the hypothesis in both directions.
* **Release-branch hardening.** Once cut, the release branch stays open (not same-day, §4), receiving
  `kind::bug` fix branches (§6's exception), its own pipeline re-running the expensive tier (§5) on
  every such merge until green. Two platform-enforced rubrics, recorded in `project_params.md` the same
  three-state way as §6: **the release MR's own merge is blocked by the host wherever possible**, and
  **publish/deploy (step 10) is wired to depend on the expensive tier's own jobs succeeding**, so
  nothing ships on a red result even if the first rubric is bypassed — this presupposes those jobs
  actually exist on whichever pipeline performs publish/deploy. Whether the release tag pattern is a
  **protected** ref (so an execution identity cannot cut a release alone) is recorded the same way.
* **Who pushes to the release branch.** Where the release branch is protected above an execution role's
  own identity (`project_params.md`), a role dispatched for a checklist step that commits there (steps
  2, 3, 4, 9, and the adoption-notes-assembly point below) commits and returns without pushing — told so
  before it starts. **The Architect performs that push.** Where no such protection exists, this is inert
  and every role pushes its own commits.
* **Adoption-notes assembly happens on the release branch, before step 6 — never inside step 9 — where
  the project keeps that channel at all** (`project_params.md`'s adoption-notes-channel value). The file
  records a decision a consumer must make (`task-close.md`'s adoption-entry answer), and it is a real
  file in the repository (e.g. `adoption/v<X.Y.Z>.md`) — committing it needs a branch to commit it on.
  Step 8's reconciliation runs after step 6 merges the release branch to the default branch; on a
  consumer with `remove_source_branch_after_merge` on, that branch is already gone by then, so a step
  that waited for step 8 before writing the file would have nothing left to write it on (found this way,
  empirically, on a release whose branch happened to survive only because it was separately protected).
  The fix is not "reconcile earlier" — step 8's git-truth confirmation genuinely cannot run before the
  merge it confirms — it is assembling the file at the one point in the checklist where the release's
  *content* is already final even though step 8's bookkeeping has not run yet: **step 5 does not let
  step 6 open until the release branch's own pipeline is green with nothing further queued for it**, so
  by that point every Task shipping in this release — including every "fix now" bug landed mid-triage —
  is already closed with a finalized report. Assemble the file there: walk the milestone's currently
  closed Tasks, read each one's recorded adoption-entry answer (`task-close.md` — a consumer vendoring
  `tooling` reads it back via `report_get`'s `adoptionEntryText`), and where at least one collected entry
  is non-empty, write/extend the file **on the release branch**, so it merges into the default branch as
  part of step 6's own MR like every other release-branch commit, rather than needing a merge target of
  its own that step 6 has already destroyed. Where the decision can only be acted on by running
  something, the entry carries that command verbatim. Where none is non-empty, the file stays absent —
  the normal, majority case, never a gap a CI job needs to assert against. **Confirmed mechanically, not
  by counting:** run `tooling/milestone-reconcile-adoption.sh` (against the milestone title) before this
  bullet is done — the sibling of step 8's own `tooling/milestone-reconcile.sh`, comparing this same set
  of recorded adoption-entry answers against the file just assembled, so a Task's answer never silently
  fails to make it in (the incident that motivated this bullet: 18 recorded, 1 in the file, caught only
  by a human who happened to count). **This bullet is not done while that script's undercount check
  blocks, unless every entry the count reports missing is explicitly justified** — the identical escape
  step 8 already gives its own blocking lists ("unless every remaining entry is explicitly justified").
  The ordinary, expected cause of an undercount is a legitimate CONSOLIDATION — several recorded entries
  folded by the Tech-Writer into one `## ` section for readability, never by itself a silently-dropped
  answer — versus a genuine gap; see the script's own header for a worked example and for why the
  reverse direction (more sections than recorded entries) stays purely informational and never gates
  this bullet at all. Assembled by **Tech-Writer**; reviewed by the **Architect**, same as the release
  notes below. A project keeping no such channel skips this bullet, same as any other step named here
  that does not apply (`workflow_overrides.md` §12).
  **A Task whose adoption entry is recorded only after the release branch has already merged** — a
  report finalized late, or an item step 8's reconciliation later sweeps INTO the milestone that this
  assembly pass never saw — is never retrofitted into the file just merged and tagged: editing a release
  already cut to add a footnote rewrites that release's own history for no real gain. It ships in the
  **next** release's adoption-notes file instead, with a one-line note naming which version actually
  carried its code — the same tolerance step 8 already extends to a Task whose citizenship in a release
  does not perfectly match the branch it happened to land on.
* **Checklist, in order:**
  1. cut branch `chore/release-v<X.Y.Z>` from the default branch — **Architect**
  2. actualize the README and every version-referencing document, and re-check the merge-gate
     enforcement states (`project_params.md`) against what the host actually answers, via the tools §6
     names for that re-check
  3. set the single-source version to `X.Y.Z` — **DevOps** (skip where there is no version file)
  4. run the release-verification recipe at the target version — **DevOps** reports the proof (§5)
  5. the release branch's own pipeline runs the expensive tier (§5) — a **discovery, not a
     confirmation**, so the branch is cut (step 1) with enough lead time to absorb findings. File each
     red finding as an ordinary `kind::bug` Task (§7's "found outside an active Task run" path) and
     triage into exactly one of:
     * **fix now** — this release's milestone, on a branch cut from the release branch (§4's exception),
       merged back once its own MR is green;
     * **accept for now** — filed the same way, **and** recorded in the check's own baseline/known-issues
       set, so the gate still fails on anything not already in it. Never "merge past a red pipeline" — an
       explicit, reviewable act leaving a tracker item; closing the Task removes the baseline entry.
       Available only to a check whose finding names its own address (§5) — a failing end-to-end test has
       no honest baseline; the only way to defer one is disabling it, visibly marked, with the justifying
       Task referenced at the disable site;
     * **defer to a later release** — next milestone, or none.
     Re-run the release branch's pipeline after every such merge; step 6 does not open on a red release
     branch. **No sub-agent is in flight here, and no merge yet exists to hang a wait on — of every step
     in this checklist, this is the one where forgetting to arrange a wake-up is invisible until a human
     notices** (the incident this whole discipline traces back to: the Architect pushed the release
     branch, reported the pipeline "running", and stopped, with nothing scheduled to speak next). Arrange
     one explicitly, per `field-notes.md` §9's own forms: `pipeline_wait` for a single bounded check, or
     the background script (`tooling/pipeline-wait.sh`) when the expensive tier is expected to run long,
     or when there is other checklist work to get on with meanwhile.
  6. open the MR and merge it to the default branch — **Architect**, repeat-calling `mr_merge` until it
     merges (`field-notes.md` §9) — this step's own wait is already covered by that loop, nothing further
     needs arranging here. Mirroring step 5's own gate just
     above: step 6 does not open until the adoption-notes-assembly bullet above is done — including its
     own `tooling/milestone-reconcile-adoption.sh` confirmation and, where it fires, that check's
     documented explicit-justification override — never performed as a side-effect of this step, and
     never skipped as mere descriptive context above it. A project keeping no adoption-notes channel
     skips this gate the same way it skips the bullet itself (`workflow_overrides.md` §12).
  7. tag `v<X.Y.Z>` — **Architect**, together with step 9's Release object where the host offers one, via
     `release_create` (atomic by construction — see its own description); this step does not actually
     run until step 9's text is reviewed.
  8. create the milestone `v<X.Y.Z>` (or rename the pre-created best-guess one, preserving its
     assignments), then **reconcile** it against git truth, both directions: sweep-assign it to every
     Task whose MR merged since the previous tag and every Issue whose last Task shipped this release,
     **and** sweep off every item assigned it mid-cycle but not shipped — removed outright, or moved to
     the next milestone if still open. Before that run, refresh the working copy's own tags with
     `git fetch --tags --force` — a plain `git fetch --prune` never updates a tag that already exists
     locally, so a local tag can silently point somewhere the remote's does not; the script itself now
     refuses a `--previous-tag` that is not an ancestor of `--release-ref`, turning a stale tag into a
     refusal instead of a plausible-looking but wrong reconciliation report. **Confirmed mechanically,
     not by recollection:** run `tooling/milestone-reconcile.sh` (against the milestone title and the
     previous tag) before closing it. It derives git truth from the GitLab MR API, not merge-commit
     subject lines: it enumerates
     merged MRs targeting the default branch **and** the release branch this release was cut on (step 1
     — needed because step 5's "fix now" path lands a Task's MR there, never on the default branch), and
     decides range membership by commit ancestry of each MR's actual landing commit
     (`merge_commit_sha`/`squash_commit_sha`) against the previous tag and the release ref — holding
     under any merge strategy (§6). Each in-range MR sorts into exactly one bucket **by source branch
     alone**, never description text: **attributed** (`task/<iid>-<slug>` matched, §4 — its Task iid
     compared against milestone truth), **excluded** (a non-task pattern matched, default
     `chore/release-v<X.Y.Z>` — counted and listed, never blocks), or **unattributable** (neither
     matched, or the landing commit could not be pinned — reported, never dropped). Both branch patterns
     are parameters, overridden in `project_params.md`. It prints four lists — **merged but
     unmilestoned** (an attributed Task shipped but missing the milestone — the failure this step
     exists to catch), **milestoned but not merged** (a hypothesis with no matching landing commit),
     **unattributable**, and the never-blocking **no-diff decisions** (below) — exiting non-zero while
     any of the first three is non-empty.
     **A Task can correctly land in "milestoned but not merged" with nothing to fix — it shipped a
     decision instead of a diff** (investigated and concluded, correctly wrote no code). The oracle is
     never the branch (proves nothing once deleted) but the Task's own finalized report
     (`task-close.md`'s `outcome` field), classified by four rules in order: (1) `code.commits > 0` with
     no matching merge always blocks; (2) `code.commits == 0` with an `outcome` recorded does NOT block,
     goes to the no-diff-decisions list; (3) `code.commits == 0` with no `outcome` blocks; (4)
     `outcome: absorbed` additionally requires the named absorbing iid to itself be a merged landing
     commit in the SAME range, verified mechanically — unverified still blocks. A Task simply decided
     against (never investigated to a conclusion) never reaches this classification — its milestone is
     removed and it never appears in git truth. Step 8 is not done while any of the first three lists is
     non-empty, unless every remaining entry is explicitly justified. Then close the milestone —
     **Architect**
  9. write release notes for `v<X.Y.Z>`, sourced from the version milestone's closed items as reconciled
     by step 8 — **only once step 8's blocking lists are empty or every entry justified**, never from an
     unreconciled milestone; no commit-log mining. A no-diff-decision Task is included the same as any
     other reconciled item, read from step 8's own list (never re-derived here). Assembled by
     **Tech-Writer**: one line per shipped item rewritten for the reader, grouped by the project's
     layer/module structure, internal housekeeping collapsed or omitted, no tracker iid links; the SemVer
     bump and its rationale lead the text. The **Architect** reviews the draft, then runs step 7 with it —
     one call minting the tag and its Release together where the host offers one, or the reviewed text
     becoming `git tag -a`'s own message where it does not; either way, review finishes before the tag
     exists. **A project publishing to more than one host** orders by its strictest channel: every
     channel's own review finishes before step 7 runs, never done twice.

     **Keep this distinguishable from the project's adoption-notes channel, where it keeps one** — a
     second, narrower artifact, never a rename of this one: release notes are prose about what changed,
     grouped for readability, sourced and assembled here; an adoption entry is a decision the consumer
     must make, with an explicit consequence for ignoring it, assembled **earlier, on the release
     branch, before step 6** — see the "Adoption-notes assembly" bullet above, not this step.
  10. publish/deploy, per `project_params.md` — gated by the expensive-tier dependency above.
* Steps that do not apply (no version file, nothing to build/publish, no milestones) are recorded as
  such in `workflow_overrides.md` §12 — skipped silently, they become an unmeasurable checklist nobody
  follows.
