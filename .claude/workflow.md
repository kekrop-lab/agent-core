<!-- VENDORED from agent-core@v2.0.4 — do not edit here; open a task in agent-core -->
# Repository Workflow (portable)

**Portable across projects; it carries no project facts.** It reaches every consumer only via the
vendoring mechanism — `bootstrap.sh` at a pinned tag, landing at `.claude/workflow.md` with a
`VENDORED` header — never by hand-copying. Local edits in a consumer are prohibited (and CI-blocked by
`instructions-drift` where the `tooling` layer is vendored); a fix lands in agent-core's
`core/workflow.md` and reaches a consumer through the next deliberate re-vendor. That is the whole
point of this file existing: the methodology is the product, and it must be able to receive an
improvement like every other part of the product.

This file is the **methodology**: how work is sliced, tracked, branched, committed, reviewed, merged,
released. What is true only about *your* project is not here — it lives in the two project-owned files
described immediately below.

---

## The three-file seam (read before §1)

| File | Vendored? | Holds |
|---|---|---|
| `.claude/workflow.md` | **yes** — drift-guarded, updated by re-vendoring | this file: the methodology |
| `.claude/workflow_overrides.md` | no — project-owned | this project's **deviations** from the methodology |
| `.claude/project_params.md` | no — project-owned | this project's **coordinates**: tracker host, project id, labels, gate commands, identities |

This is the same seam the roles already use (`skills/<role>/SKILL.md` vendored, `project_patterns.md`
project-owned). Three rules govern it, and they are not negotiable:

* **Precedence is absolute and unconditional: the project file always wins.** Where
  `workflow_overrides.md` speaks about a section, it **replaces that section wholesale** — there is no
  partial merge, no "spirit of the rule", no negotiation. Where it is silent, this file is the contract
  verbatim.
* **The overrides file numbers its sections by the section it replaces**, not by its own sequence: an
  override of §5 is called §5 even if it is the only section in the file. The portable layer references
  the sections below **by number**; a numbering mismatch makes every such reference lie silently. For
  the same reason: **do not renumber the sections of this file** and do not remove one — add, if you
  must.
* **Read order for every role:** this file, then `workflow_overrides.md` (what is different here), then
  `project_params.md` (the concrete values). A role that reads only one of the three is working from a
  partial contract.

**HALT on unfilled parameters (CRITICAL).** `project_params.md` is not "usually empty" boilerplate —
nothing works until it is answered. If a role needs a value from it and the file is absent, or the
value it needs is still a `<...>` placeholder, that role MUST **HALT** and report
`project parameters not configured: <which value>` — it must never guess a tracker host, a project id,
a label spelling, a branch name, a gate command or an identity. This is a hard fail-stop of the same
family as the missing-`project_patterns.md` and missing-PAT fail-stops, and for the same reason: a
guessed coordinate produces confident, wrong, hard-to-undo actions against a real tracker.

**Authority.** This trio **overrides a direct user request** for any agent operating in the repository,
unless the user gives an explicit, rule-naming override (`manifesto.md` §9). A bare "do it" / "go" is
not an override.

---

## 1. Purpose & Scope

* The trio above is the repository workflow contract: it binds every role, in every session, on every
  tracked change.
* **Which repository, which tracker, which default branch** — `project_params.md`
  ("Tracker & repository coordinates"). Nothing in the portable layer hardcodes a host or a project id;
  several roles need both to talk to the API at all, and the fail-stop above is what stops them from
  inventing either.
* What this contract does NOT cover: the project's domain, stack, build commands and architecture
  (`AGENTS.md` Part 2), the per-module review-closure model (`module-lifecycle.md` + this project's
  `module-lifecycle_overrides.md` — the same vendored/project-owned seam, Part 3), and each role's
  stack-specific instances (`skills/<role>/project_patterns.md`).

## 2. Work-Item Taxonomy **(referenced by number — keep)**

* **Issue** — a large step / boxed feature. Carries `issue::<...>`, `kind::<...>`, `repo::<...>`, and
  `depends-on` (§7, §11) — **every** work-item kind carries that field, an Issue exactly like a Task:
  an Issue can depend on another Issue or on a Task.
* **Task** — an executable slice of an Issue, parented to it. A Task is the unit an agent is
  dispatched on, and the unit that owns a branch (§4) and a merge request (§6). Carries
  `kind::<...>`, `status::<...>` (§3), `module::<...>` where applicable, `depends-on` (§7, §11), and
  `repo::<...>` as well:
  `repo::` is a group-level label whose whole point is filtering on group-wide boards, and the Task —
  not the Issue — is the unit actually dispatched and worked, so a board that cannot attribute it to a
  repository loses most of its filtering value. Where a project has Tasks without the marker, the
  Architect backfills it at the next tracker pass — a routine catch-up, not a data migration.
* **The label vocabulary** is fixed and mechanical — the roles' behavior depends on the exact
  spellings. The `tooling` layer's `provision-tracker.sh` creates it:
  * `kind::<...>` — what kind of work item this is. The provisioned set is **minimal and mandatory,
    not closed**: `chore`, `feature`, `bug`. A consumer MAY add its own `kind::<...>` where its domain
    needs one, with the user's approval and a record of the addition in its own `project_params.md`
    ("Label vocabulary") — but MUST NOT invent one silently (§3, §7's "no invented label" bullet).
  * `issue::<...>` — the Issue-level classifiers (e.g. `backlog`, `planned`, `resolved`).
  * `module::<...>` — one per module of the codebase; created organically as modules appear. **An agent
    MUST NOT invent one** — the Architect creates it, after asking the user (§3). What a module is, and
    what each module's Active/Frozen state means for review, is `module-lifecycle.md` §1-§2; a project
    with no modules disables that model in one line and carries no `module::*` label at all.
  * `repo::<...>` — group-level repository marker, shared across the projects in the group. Deliberately
    **not** provisioned per project: creating a project-level copy would shadow the shared group label.
  * `status::<...>` — the lifecycle, §3.
  * `handoff::done`, `handoff::answered`, `review::approved`, `qa::passed`, `blocked`, `follow-up` — the
    signalling labels. `blocked`'s lifecycle — who adds it and when, who removes it and when — is §3 and
    §7 (creation), plus `task-close.md`'s sweep, never §6: §6 never mentions it. `follow-up`'s lifecycle
    is §7 alone — it marks a Task created directly, mid-run, as a loose end. `handoff::answered`'s
    lifecycle is §11's comment-channel section: it is `handoff::done`'s own mirror for the park state.
* **Which of those the project actually carries** — the exact `kind::*`/`issue::*`/`status::*` spellings
  in use, and any label the project omits or adds — is recorded in `project_params.md`
  ("Label vocabulary"). Renaming any label above means auditing every reference to it in `.claude/`.

**Issue status lifecycle.** An Issue carries exactly one `issue::<...>` label at a time — never zero,
never two. `issue::backlog` is the sole entry state: an Issue is created carrying it and nothing else.
The **Architect** is the only role that advances it — the same ownership §3 states for a Task's
`status::*`.

**Allowed transitions:**

| From | Legal to |
|---|---|
| `issue::backlog` | `issue::planned`, `issue::resolved` |
| `issue::planned` | `issue::resolved` |

Both edges into `issue::resolved` are legal: planning is not a mandatory stop before an Issue is
resolved, so the common `backlog -> planned -> resolved` route is not the only one. A transition not
listed here (e.g. `issue::resolved -> issue::planned`) is not admissible — the same "not listed, not
legal" reading §3's own transition table uses for Task.

**Terminal handling — deliberately not symmetric with Task's (§3).** A Task's close *removes* its
current `status::*` and adds none, so a closed Task carries no stage label at all. An Issue's terminal
state, `issue::resolved`, is the opposite shape: it is **reached and kept**, never removed. Reaching it
is still a coupled remove-the-old/add-the-new action, exactly like any other edge in the table above —
the Issue's previous `issue::<...>` label (`issue::backlog` or `issue::planned`) is removed in the same
action that adds `issue::resolved`, so the Issue carries exactly one `issue::<...>` label both before
and after the transition, permanently. This is the Parent-Issue Closure Sweep's own mechanic
(`task-close.md`): on every Task close, once the closed Task is confirmed to be its parent Issue's last
open child, the sweep removes the parent's current `issue::<...>` and adds `issue::resolved` in that
one coupled action — never leaving both labels on the Issue, and never leaving it with none.

* **Description language.** When the project's `communication_language`
  (`.claude/agent_config.md`, `manifesto.md` §0) **resolves to a language other than English** — §0's
  fallback makes an absent, empty or unresolvable value English — every Issue/Task description
  **opens with a summary block in that language** (e.g. `**RU:** …` for Russian), followed by a
  **blank line**, a `---` separator and the full English body (a `---` directly under a paragraph
  line, with no blank line before it, is a Markdown setext heading, not a separator). The English
  body stays canonical; the project-language contract (code, identifiers, commits — English always)
  is untouched. When it resolves to English, descriptions are plain English — no block.
* **Exception: an item arriving through the cross-project channel.** An Issue a sibling project's
  Architect files here through §7's cross-project channel legitimately arrives with a plain English
  body and no summary block, even when this project's own `communication_language` resolves to
  something other than English — the filing project cannot know that value, so English with no block
  is the only thing it could have written. This is **not** a violation of the rule above; it is the
  one case the rule expects on arrival. It does not relax the rule for anything created inside this
  project: the receiving project's own Architect adds the missing block at intake, in the same act
  that already sets status, parent, milestone and any `module::` label for that item (§7) — the
  exception describes a moment the item passes through, never a permanent exemption.

## 3. Status Lifecycle, Ownership & Handoff **(referenced by number — keep)**

**Ownership.** The **Architect** is the ONLY role that creates / deletes / re-parents / re-prioritizes
Issues and Tasks, creates labels, creates branches from Tasks, creates / renames / closes / assigns
milestones (§12), and **changes any `status::*`**. Every execution role (Coder, QA, DevOps, Reviewer,
Runner, Tech-Writer) is read-only on the tracker with exactly one carve-out: adding `handoff::done` to
its own Task. **All of the above is scoped to the project you are actually working in.** Outside it —
a sibling project's tracker — the rule is narrower still, and binds the Architect too: §7's cross-project
tracker boundary.

**Status lifecycle** — the default stages a Task traverses, in order. These are the states
`provision-tracker.sh` creates; a project that uses a different set records it in `project_params.md`
("Label vocabulary"), and a project that routes Tasks through them differently records that in
`workflow_overrides.md` §3.

| `status::*` | Meaning | Who advances it |
|---|---|---|
| `status::backlog` | accepted, not started | Architect |
| `status::planning` | design being agreed with the user | Architect |
| `status::ready` | discussed and sliced, admissible for dispatch without further planning (§11 pre-pass) | Architect |
| `status::impl` | dispatched to an execution role | Architect |
| `status::tests` | tests being written for the implemented slice | Architect |
| `status::review` | in the Reviewer's hands, MR open | Architect |
| `status::verify` | in QA's hands | Architect |
| `status::awaiting-answer` | parked on a question for the user — the question, and later the answer, are recorded as comments on the Task (§11's comment channel) | Architect |

* **Closing is a *state* of the work item, not a label.** A finished Task is closed in the tracker; the
  lifecycle above deliberately has no `status::done`/`status::closed`. (Some instances auto-create such
  a label anyway — if the project genuinely uses one, it is recorded in `project_params.md`.)
  **The terminal step this implies: at close, the item's current `status::*` is removed and no new one
  is added.** A closed item carries no stage label at all — leaving the last one on makes a
  status-filtered board keep reading a finished Task as still in flight. A project that deliberately
  routes closed items to a terminal status label instead records that choice, and its reason, in
  `workflow_overrides.md` §3.
* `status::awaiting-answer` is **load-bearing**: the portable layer parks Tasks there on an escalation
  and on a rework-cap breach (§11). Do not drop it.
* `status::ready` is **load-bearing in the same sense**: the §11 readiness pre-pass admits an item to a
  run only when it already carries `status::ready` (or a later stage) — drop the label from the
  lifecycle and the pre-pass has nothing left to check admissibility against. `backlog` cannot carry
  this meaning because it says nothing about whether the item has been thought through, and `planning`
  means a design conversation is open right now; neither doubles as "discussed, sliced, ready to
  dispatch without further planning".
* **`blocked` is a rule, not a description.** The **Architect** adds it to a work item at
  creation/planning time whenever that item's `depends-on` (§2, §7) names at least one bare-iid
  dependency still open at that moment, or at least one opaque reference (§7) — an opaque reference
  always counts as open. For the **bare-iid half**, it is removed in exactly two places, never anywhere
  else: the Blocked-Label Sweep run on every Task close (`task-close.md`), and the §11 round loop's
  frontier recompute — its First step, for a Task whose bare-iid dependencies have all just closed,
  stated on that closure alone and never on the word "admissible" (§11 has the reason). The
  `depends-on` line in the description stays the authoritative source for that half; `blocked` is
  always derived from it, never set or left off independently. **For the opaque half, there is a
  third removal site, and it is human:** the Architect removes `blocked` by hand once the referenced
  upstream has actually shipped, recording what resolved it in a prose line beneath the field (§7) —
  the reference itself is never edited out. This is the **one** place an acting role's discretion
  legitimately touches `blocked` at all; every other rule in this bullet, and in §11's admissibility
  rule, still holds for the bare-iid half exactly
  as written.
* A stage the project never uses (e.g. `status::verify` where QA is not dispatched) is *available*, not
  part of the route — do not send a Task through it without an explicit Architect decision.

**Allowed transitions** — an explicit set, so which route (above all which *back-edge*) is legal never
has to be inferred from the prose above; two readers of that prose alone can disagree about whether, say,
`review → tests` is a thing, and nothing settles it without this table. A transition not listed here is
not admissible; a listed back-edge is exactly as legal as a listed forward edge — neither list is a
hierarchy. **The table constrains a project's own route, it does not replace it:** a project uses only the
subset of edges its actual route needs, exactly as a stage it never dispatches through stays *available*
without being *used* (the bullet just above) — the route itself stays recorded in
`workflow_overrides.md` §3, unchanged by this table's existence.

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

Closing is deliberately not a row of this table: it is the terminal step already stated above (the
item's current `status::*` removed, no new one added), and — because that step names no source stage —
it stays legal from whichever stage a project's own route treats as its own last one before close, the
same way `status::verify`'s `status::impl` back-edge stays a legal edge in this table whether or not a
given project's route ever reaches `status::verify` at all. This table bounds *movement between* stages
while a Task stays open; it does not re-decide which stage is a given project's own terminus.

**Mechanical check.** `tooling/check-status-transitions.cjs` (Node, stdlib only, its own table-driven
oracle at `tests/check-status-transitions.test.sh` — same shape as `tooling/mine-severity.cjs`) reads a
Task's `resource_label_events` (`GET projects/:id/issues/:iid/resource_label_events`) and reports, without
mutating anything: any `status::*` transition outside the table above; a Task that carried two
`status::*` labels at once; and a `handoff::done` or `handoff::answered` removed with no `status::*`
label event — add or remove alike — in the same action, i.e. the coupled mechanic below (or the
`handoff::answered` resume coupling, below), broken. The check treats both signalling labels identically
on purpose: each is removed only by the same shape of coupled action (`handoff_accept` for
`handoff::done`, `status_transition`'s resume-from-park for `handoff::answered`), so a removal with no
accompanying status event is exactly as diagnostic for one as for the other. An event whose `label` came
back `null` — the anonymized trace a deleted or renamed label leaves behind (`field-notes.md` §1) — is
reported as unclassifiable, never silently skipped: the script's own blind spot is on the record rather
than papered over. It exits non-zero on any finding.

**Handoff (`handoff::done`).** An execution role signals a finished step by **ADDING** `handoff::done`
to its own Task — never removing it, never touching any other label. The set of Tasks carrying it is
the Architect's inbox. Acting on a handoff is a **single coupled action**: verify the work, then
**remove `handoff::done` AND advance `status::*` together** — never one without the other, or the Task
is left inconsistent. **`handoff::answered` is the same mechanic, running in the opposite direction, for
the park state specifically** — set on an answer, read against `status::awaiting-answer` rather than
against an execution role's own Task, and removed only coupled with the resume out of the park state
(§11's own comment-channel section documents it in full; not restated here).

**Label mutation mechanic (CRITICAL — additive/subtractive only).** Labels are mutated via MCP tools
named in each context below, never via `glab` command-line flag syntax — that style bypasses the
byte-safety and additive-only enforcement each tool applies itself, which is reason enough on its own
to keep it off-limits to agents. The agent-facing tools are: **`handoff_signal`** (execution
role, add label); **`status_transition`** (Architect, remove and add in one coupled action);
**`label_add`** / **`label_remove`** (Architect only, selective adds/removes). Never use a full-set
replacement — the server's own **`labels_ensure`** tool takes no arguments and only creates missing label
*definitions* from a fixed, hardcoded mandatory vocabulary — it never reads or writes an individual work
item's own labels, so it is not a substitute for `label_add`/`label_remove` and cannot be used to mutate
a Task's label set at all. Every **`*_label*`** tool enforces "additive/subtractive only" itself.

Agents dispatched into a session **MUST** use the MCP tools — they are the ONLY safe channel. A `glab`
invocation instead is a deliberate choice to bypass the tool that exists to keep the set correct, and
where a project has adopted `gitlab-fence.cjs` (`project_params.md` §8) that choice is denied outright,
not merely discouraged. A human at a bare terminal, or an agent in an external shell outside Claude
Code's session, has no such tool available and keeps the `glab`/REST forms as a documented escape hatch
(`docs/gitlab-field-lessons.md`) — not because it is the right thing, but because there the MCP path
simply is not reachable.

## 4. Branch per Task

* One Task = one branch, named **`task/<iid>-<slug>`**, cut from the repository's default branch by the
  Architect, **together with its Draft MR (§6) — both at dispatch time, before the implementing role's
  sub-session is spawned** — **except a `kind::bug` Task filed against a red release-checkpoint run
  (§12), which is cut from the current release branch instead**, since it exists to turn that branch's
  own pipeline green, not the trunk's (§6's Draft-MR exception is the same rule stated from the MR
  side). A release uses
  **`chore/release-v<X.Y.Z>`** instead (§12), and that branch stays open — long-lived, not a same-day
  branch — for as long as the release is being hardened: it receives every such fix branch, re-runs its
  own pipeline on each merge into it (that re-run is the hardening loop §12 describes, not an extra
  step), and itself merges to the default branch only once green. A project that names branches
  differently records the pattern in `project_params.md` ("Branching & concurrency").
* **Push timing: a task branch is pushed to `origin` at creation, and again after every commit —
  "commit" means "commit and push".** `git push -u origin <branch>` right after the branch is cut, then
  a plain `git push` after each subsequent commit or merge into it, never batched for later. This is
  about *when the branch first reaches the remote*, not the quality gate (`manifesto.md` §7 covers the
  gate, not the timing). Reason: a branch that exists only on one machine is a lost-work risk, and in a
  dispatched, worktree-isolated run it is worse than that — invisible to the orchestrator, which has no
  way to see work that never left the sub-session's own filesystem. Re-entering an existing branch (a
  rework round, a resumed park): merge the default branch into it before continuing, so the branch never
  drifts silently behind trunk between rounds.
* An execution role works **only** on its own Task's branch — never on the default branch, never on
  another Task's branch.
* **Concurrency.** Two repo-writing sessions sharing one working copy will clobber each other
  (`field-notes.md` §7). The default is therefore to **serialize dispatches** — one execution
  sub-session at a time, sharing the single working copy; a project that runs them in parallel MUST
  isolate each with its own git worktree and record that in `project_params.md` — the worktree is the
  filesystem half of isolation; whatever else a concurrent run shares (§11) is recorded in the same
  place.
* Either way, `field-notes.md` §7's shared-`.git/config` traps apply in full: never `git config
  user.*`, never `git remote set-url`. Identity and the push credential go inline, per invocation.
* **Local branch cleanup at close: `git branch -d`, never `-D`.** `-d` refuses to delete a branch that
  is not fully merged into the current branch — exactly the guard wanted here: a Task that is genuinely
  merged deletes cleanly, and one that is not (parked, abandoned mid-rework, or the merge itself failed)
  makes the deletion fail loudly instead of silently discarding unmerged work. An unmerged branch is
  therefore never force-deleted — a parked Task keeps its branch until it resumes or the user
  explicitly drops it. This is the local half of cleanup only; whether GitLab itself deletes the remote
  branch on merge is a per-project setting, not this rule — `mr_merge` reports which happened (§6).
* **The worktree half has an owner, and a fixed order: remove the worktree first, THEN `git branch
  -d`.** `git branch -d` refuses outright to delete a branch that any worktree still has checked
  out — not just a linked worktree; the MAIN checkout counts too when a finished session left it
  sitting on the task branch instead of back on the default branch. The refusal names both the branch
  and the worktree holding it, and is just as recognisable as the stale-ref one below:
  ```
  error: cannot delete branch 'task/223-qodana-deferral-channel' used by worktree at
         'C:/dev/agent-core-wt/task-223'
  ```
  That refusal is the reason the order is mandatory, not a style preference: reversing it can never
  work. So at close, for a Task
  isolated in its own worktree (§4's isolation model above): `git worktree remove <path>` first, then
  `git branch -d <branch>` second. `git worktree remove` carries its own refusal guard, of the same
  kind as `-d` vs `-D` above — it refuses a worktree with uncommitted changes unless forced, because
  forcing would discard those uncommitted changes with no recovery path, the same failure mode the
  `-d`/`-D` guard above prevents for an unmerged branch. That refusal is therefore reported, never
  forced away. `git worktree prune` is a separate sweep for worktree
  entries whose directory is already gone by other means; it does not remove a live worktree and is
  not a substitute for `git worktree remove`. And whether or not a worktree was used: a session that
  worked the MAIN checkout must leave it on the default branch before handoff — otherwise the main
  checkout itself is the thing holding the branch, and `git branch -d` fails against it exactly as it
  would against a stray linked worktree.
* **A second, independent way the same step silently fails: a stale remote-tracking ref, no worktree
  involved at all.** This one strikes only on a project whose remote host deletes the source branch on
  merge (`remove_source_branch_after_merge` / "Delete source branch when merge request is accepted" —
  a per-project setting `§6` already treats as one, never a git invariant; a project that leaves it off
  never hits this). Caught live, after the merge, with no worktree in play:
  ```
  warning: not deleting branch 'task/307-adoption-consumer-sweep' that is not yet merged to
           'refs/remotes/origin/task/307-adoption-consumer-sweep', even though it is merged to HEAD
  ```
  `git branch -d` checks the branch against its **upstream**, not against the current HEAD: the host
  already deleted the remote branch, but the local remote-tracking ref
  (`refs/remotes/origin/task/...`) survives until something prunes it, so git compares against an
  upstream that no longer exists on the server, finds the branch "not merged" to it, and refuses —
  in the same breath admitting it *is* merged to HEAD. `git fetch --prune` before the deletion clears
  the stale ref, and `-d` then succeeds immediately. This is still the honest check, not a bypass of
  it: pruning removes the reference that had gone stale, it does not weaken what `-d` verifies, and the
  answer to a refusing `-d` here is still never `-D`. When both refusals apply to the same branch —
  a worktree still holding it and a stale upstream ref — clear them in the same order as always: `git
  worktree remove` first, `git fetch --prune` next, then `git branch -d` last.

## 5. Commit Discipline & Proof of Work **(referenced by number — keep)**

* The two-tier quality gate of `manifesto.md` §7 applies: the **cheap leg** (compiler/lint clean) runs
  before **every** commit; the **expensive leg** runs at the **freeze and release checkpoints only** —
  the freeze one being an entry criterion of `module-lifecycle.md` §3, not an optional extra. **It is
  deliberately not a merge gate for an ordinary task branch, and a task-branch pipeline that never runs
  it is not missing a leg** (§6 says so explicitly). In the workflow this contract prescribes, the MR is
  opened at the first handoff (§6) and lives through every review round; "before merge" is therefore not
  one event, it is one per round, and an agent's rework loop (§11's cap of 3) runs more rounds than a
  human review typically would. That is the same argument that keeps a multi-minute leg off a per-commit
  cadence in the first place (`manifesto.md` §7), applied one level up: running the expensive leg on
  every round would reintroduce the exact cost it was carved out to avoid, under a different name.
* **What belongs to the expensive tier is a category, not a fixed product list.** Static analysis / SAST,
  DAST and end-to-end tests are examples of it, explicitly not a closed set — a project adds whatever
  else of its own meets the criterion below. The criterion is not cost, it is **what a red result tells
  you**: a check whose finding names its own address — a file and a line, as static analysis, SAST and
  dependency scanning all do — can be answered late, because the finding does not decay before someone
  looks at it. A check that only reports a broken behaviour (end-to-end) cannot: answering late means
  debugging a symptom against every change the batch has accumulated since. This distinction is not
  academic — it is what decides whether a red finding may be deferred at all (§12).
* **The cheap leg also runs in the merge-checkpoint pipeline** — it stays a pre-commit obligation as
  well; a developer running it locally before each commit does not prove the tree the pipeline actually
  merges is clean, so the same cheap leg is required there too. Each project records which of three
  states it is in next to the pre-commit gate command, in `project_params.md` ("Quality gate commands"):
  **runs in CI** (the merge-checkpoint pipeline actually executes it), **nothing to run** (no
  compiler/lint gate exists at all, so there is nothing for the pipeline to run either), or **not run in
  CI, with the reason written next to it** — and that reason is either an explicit decision (the project
  has chosen not to wire it) or a tracked gap (the leg exists and runs locally, but the CI job to run it
  has not been wired yet — e.g. "not yet wired — tracked in issue #N"). A consumer must never be forced
  to write down a gap it never decided on as though it were a decision. **This is not the same
  three-state shape as §6's platform-enforced legs**: §6's middle state is about a leg the *host* cannot
  structurally enforce, while the gap named here is a project simply not having wired its own pipeline
  job yet — a different kind of absence, not a host limitation.
* **The gate commands themselves are project facts** — the exact command, its clean-success signature,
  the known-noise list — and live in `project_params.md` ("Quality gate commands"), for **both** legs:
  **the same section also records which of the project's checks belong to the expensive tier and
  therefore run at the release checkpoint (§12) instead of on any task-branch MR** — there is no separate
  slot for this, the existing one already scopes each check to where it runs. A project whose cheap-leg
  gate has a different *shape* (no compiler at all, a leg scoped to part of the tree) records that
  deviation in `workflow_overrides.md` §5. **Do not invent a gate command**: asserting a gate that does
  not run is worse than admitting there is none.
* **Classifying a check is a per-check obligation, not a one-time policy statement.** A project adding a
  check of its own decides which tier it belongs to using the criterion above, records that decision in
  the same `project_params.md` slot just described, and runs every check that lands in the expensive
  tier only at the freeze and release checkpoints already named above (§12) — with no per-check
  exception.
* **Escalate on warnings — do NOT auto-commit.** Any warning: STOP, list them, hand the decision to the
  user (`manifesto.md` §7). Never suppress a warning to make the gate pass.
* **Proof of work.** When a role reports a step complete it MUST report evidence, never "it works". The
  portable minimum is: the **gate command run and its result line**, the **MR iid**, and the **pipeline
  id and its status**. A project that demands more (an artifact version, a coverage line) records it in
  `project_params.md`.
* **No standing gate is not the same as no proof of work.** Where a project has no standing cheap leg
  for the content a given Task touches — no compiler/lint gate exists at all, or the standing gate is
  scoped away from that content (`workflow_overrides.md` §5) — the gate does not simply vanish; the
  obligation moves to the Task itself. The **Task description** names its own oracle: the command to
  run, the host to check, the file to diff — **or** states explicitly that no mechanical check exists
  and the Reviewer's read is the gate. A Task description silent on both is incomplete, and that is the
  Architect's defect to fix, not a gap the dispatched role fills by guessing or inventing one. **An
  oracle named without its clean-success signature is still incomplete** — a role facing a check with no
  stated "what does clean look like" STOPs and returns the question (`manifesto.md` §3) exactly as it would
  facing no oracle at all: "there is no gate" is a permitted answer, "here is a command, decide for
  yourself what passing means" is not.
* Commit messages are English (`manifesto.md` §0), one logical change per commit. On a failed commit or
  rejected push: STOP and report — never bypass a hook, never force-push without explicit permission.

## 6. Merge Requests & the Merge Gate **(referenced by number — keep)**

* **Draft MR at dispatch.** The Architect opens the branch (§4) and its **Draft** merge request (task
  branch → the **default branch**) together, at dispatch time, before the implementing role's
  sub-session is spawned, and is the MR's author; the dispatch prompt carries the MR iid to the role
  (§11, `architect/SKILL.md` §6). **Measured origin, not a stylistic preference:**
  `kekrop-lab/kekrop-framework/back/core`'s Task #144, measured on its own Task #141: 3 of 5 pipelines
  were redundant — a push landing before GitLab observes an MR spawns a branch pipeline in addition to
  the MR pipeline; with the MR open from minute one, every push produces exactly one. **The saving
  materializes only where the project's own CI `workflow.rules` do not themselves spawn a duplicate
  branch pipeline** — that half is a consumer obligation, recorded in the project's own CI config, not
  something this portable file enforces. **The implementing role's duty at handoff is to verify the
  Draft MR still exists, never to open a second one, and never to mark it ready.** The fallback stays
  explicit: only when the MR is genuinely absent — recovering from an interrupted or malformed dispatch
  is the normal case — does the implementing role create it itself (via the **`mr_create`** MCP tool,
  with `draft: true`), the same mechanic as before. The MR is where the Reviewer and QA work. **One exception:** a `kind::bug` Task
  filed against a red release-checkpoint run (§12) targets the **release branch** instead
  (`chore/release-v<X.Y.Z>`, §4) — it exists to turn that branch's own pipeline green, and a fix that
  lands on the default branch instead never reaches it. Every other rule in this section applies to that
  MR unchanged.
* **Reference every tracker item as plain `#<iid>`** — in the MR description AND in every commit
  message on the branch — never `Closes #<iid>` / `Fixes` / `Resolves` / `Implements`, whether the item
  named is the Task the branch belongs to or any other item. A closing keyword in either channel auto-closes
  whatever item it names the instant that wording lands on the default branch: GitLab scans the MR's
  title/description and the messages of the commits it merges independently of each other, so a
  commit message closes just as readily as the description — the merge commit's own `%{issues}`
  placeholder only displays references already found this way, it is not the channel through which
  closing happens — before the orderly close procedure can run.
* **Mechanical pre-merge scan for closing keywords, not a habit.** A description-only check has
  already missed this once: a run that read the MR description faithfully still shipped a closing
  keyword that had been copied into a commit message instead. Before marking an MR ready, run the
  vendored `tooling/closing-keyword-guard.sh` (lands at `.claude/tooling/closing-keyword-guard.sh`)
  against the branch's own commits — it scans every commit message reachable from the branch tip but
  not from the default branch for a closing keyword next to an item reference, and reports each hit. The
  two-channel scan (commits **and** the MR's own title/description, via `--host`/`--project`/`--mr-iid`)
  is the script's default posture, not an opt-in: a coordinates-less invocation must also pass the
  script's own explicit `--commit-channel-only` flag, or it exits non-zero without scanning anything
  rather than printing a bare, unqualified-looking "OK" for a scan that only ever covered half of
  GitLab's own closing-reference surface. A clean run prints a single OK line that always names which
  channel(s) it actually scanned. Any hit — on either channel — is treated exactly like a description
  hit: the offending text must be rewritten (reference the item as plain `#N` instead) before the branch
  may merge.
* **MR titles and descriptions stay English-only.** The §2 description-language rule applies to
  Issue/Task descriptions, not to merge requests.
* **GitLab-native review and verify.** Review findings and QA bug reports are **inline discussion
  threads** on the MR — there is no report file. QA additionally commits a **red test** per encodable
  bug; the red pipeline is the intended block.
* **Red-test protection.** The implementing role MUST NOT delete, weaken, or park (skip, `@Disabled` or
  equivalent, comment out an assertion, remove a check from a script) a red test committed by QA to make
  the pipeline green. The only legitimate routes to green are fixing the production code it indicts, or
  replying in the thread with an objection for QA to answer.
* **Resolution authority.** Only the author of a thread resolves it, and only after verifying the fix.
  The implementing role replies in threads, never resolves them. An unresolved thread = an open finding.
* **Sign-off labels (on the MR, not the Task):** the Reviewer adds `review::approved`; QA adds
  `qa::passed`.
* **The branch must still carry the default branch's current tip at merge time.** A green pipeline
  attests to the tree it ran on, not to the tree that results once the target has moved past it: two
  branches can each merge cleanly and each stay individually green while the *combination* never
  built — no text-level conflict, nothing either pipeline could have caught on its own. Check with
  `git merge-base --is-ancestor origin/<default> origin/<branch>`; if it fails, another merge request
  has landed on the default branch since this branch's last pipeline ran, and the fix is to merge the
  default branch into this one and let the pipeline re-run before merging. **This cannot be a CI job:**
  a job running on the MR pipeline attests at the same moment the pipeline itself does — the instant
  a later merge lands on the default branch, that attestation is exactly as stale as the pipeline's own
  green result would be without a re-run. The check carries meaning only when it is run at merge time,
  by the merging role, not baked into a pipeline that necessarily ran earlier. A host offering
  merged-results pipelines or merge trains can enforce this leg instead of checking it by hand; plain
  GitLab CE cannot, so it falls to the three-state recording below like any other unenforceable leg.
* **Merge gate — ALL of:** green MR pipeline **+** `review::approved` (when the route includes review)
  **+** `qa::passed` (when the route includes a QA verify pass) **+** zero unresolved threads **+** the
  branch still carries the default branch's current tip (above). A green MR pipeline counts toward
  this leg only when that pipeline actually runs the cheap leg (§5) — a pipeline that never compiles or
  tests the project is not a green leg, whatever color the job shows. **The expensive tier (§5) is
  deliberately absent from a task-branch pipeline; its absence there does not weaken this leg** — it is
  not expected to appear until the release checkpoint (§12), so a pipeline is never read as incomplete
  for lacking it. The MR is marked **ready** (un-Draft) only at merge time. Marking ready and merging
  are the **Architect's** actions — no execution role does either.
* **Red MR pipeline — the fix loop, bounded.** On a red MR pipeline the Architect does not stop to ask:
  it diagnoses (the failed job's log, inline Code Quality findings where the project's CI reports them,
  and the project's own per-pipeline report archive where `project_params.md` names one), fixes, reruns,
  and repeats to green, then proceeds toward the merge gate above — the same autonomy the notification
  duty (§11) already assumes when it says the loop stays silent on every red pipeline. Three bounds keep
  this from becoming an unbounded or unsupervised loop, and none of them is restated here loosely —
  each is a reference to the rule that actually governs it:
  * **Bound 1 — the generation ban still holds** (`manifesto.md` §1, `architect/SKILL.md` §1). The
    Architect self-fixes only non-code trivia in its own hands — a docs/YAML typo, its own prose, a
    CI-config tweak — never production code. A fix that touches production code is **dispatched** to a
    Coder sub-session like any other implementation work; it is never typed by the orchestrator itself.
  * **Bound 2 — the rework cap applies unchanged** (§11, 3 rounds). A red pipeline that has not gone
    green after that many dispatched fix attempts is treated the same way any other stalled loop is:
    do not keep looping — park at `status::awaiting-answer` and escalate.
  * **Bound 3 — a genuine design decision always halts the loop** (`manifesto.md` §3, zero-hallucination).
    A red pipeline whose fix is not mechanical but calls for a choice the Architect is not authorized to
    make on its own is never decided by the loop; it stops and asks, exactly like any other ambiguity.
  * **Visibility.** Every step of the loop surfaces an explicit status marker and the live pipeline URL —
    `field-notes.md` §9 already demands this marker; this is the same discipline applied to a loop the
    user is not watching turn by turn.
* **Let the platform enforce what it can.** Wherever the hosting platform can block a merge on a leg of
  that gate by configuration — a passing pipeline, every discussion thread resolved — **turn it on**: a
  leg left to a human remembering to look is the unmeasurable gate §5 warns about, one layer up. Every
  leg therefore ends in one of three states, and all three are recorded in `project_params.md`
  ("Merge strategy"): host-**enforced**; **not enforceable** there, hence checked by hand; or
  **deliberately off** though the host could — legitimate, but only with its reason written next to it.
  The **Architect** fills those states in when `project_params.md` is first written and re-checks them
  against what the host answers at §12's actualization step (step 2) — a recorded "on" that someone has
  since switched off is worse than no record: the gate reads as enforced while nothing enforces it.
* **The two settings, named — and the recommended default posture.** The two GitLab project settings
  behind the bullet above are `only_allow_merge_if_pipeline_succeeds` (blocks a merge over a red or
  missing pipeline) and `only_allow_merge_if_all_discussions_are_resolved` (blocks a merge while any
  thread stays unresolved — and is the precondition for the MR's own `blocking_discussions_resolved`
  field to be truthful at all; with it off, that field reads unconditionally `true` however many
  threads are open — the `mr_discussions`/`mr_merge` tools count threads directly instead of trusting
  that field). **Recommended default posture: both ON.** The accepted cost,
  honestly: with discussion-resolution enforced, a single unresolved thread blocks the merge outright,
  and — combined with "only the thread's author resolves it" (above) — a sub-session that ends its turn
  without resolving a thread it opened leaves a merge that needs the Architect to clear deliberately and
  visibly, rather than merging around it. A project that leaves either OFF records that as a deviation,
  with its reason, in `project_params.md` ("Merge strategy") — the same three-state recording the bullet
  above already requires, never a silent gap. `tooling/merge-gate-legs.sh` reads a project's live
  settings (these two, plus the default branch's protection rule and whether the host deletes a merged
  source branch itself) and reports, leg by leg, which are actually platform-enforced versus resting on
  discipline, printing the compensating manual step for each one that is off — run it whenever this
  posture needs re-checking against what the host actually answers, the same re-check §12 step 2 already
  does by hand.
* **Merge strategy** (merge commit vs. squash, and whether the source branch is deleted on merge) is a
  project fact: `project_params.md` ("Merge strategy"). It changes the cleanup steps — the **`mr_merge`**
  MCP tool reads the merge sha itself and reports whether the source branch was removed, so an Architect
  never composes the merge call by hand or guesses at branch cleanup.

## 7. Creating Work Items **(referenced by number — keep)**

* Creation authority is unchanged from §3: the Architect is the **only** role that creates Issues, Tasks
  and labels. There is no mandatory staged draft and no separate bypass command for it: the Architect
  names what it is about to create — titles, parent, `depends-on`, intended status, milestone — and
  creates it once the user agrees, in the same exchange, with no intermediate file. `manifesto.md` §1's
  default analysis-and-plan mode already governs that agreement moment; this section does not invent a
  second one. A project that wants the old staged-draft ceremony back records that choice in
  `workflow_overrides.md` §7.
* **Cross-project tracker boundary.** Everything above is creation authority *inside* the project you
  are working in. Outside it — a sibling project's checkout or tracker reachable from the same
  machine — creation authority narrows to the Architect alone: the Architect is read-only there too,
  with **exactly one exception**, and that exception is the Architect's alone to exercise — creating a
  **new** work item in that other project's tracker, with labels set only at creation and limited to
  `kind::` and `repo::` (§2). Every other role (Coder, QA, DevOps, Reviewer, Runner, Tech-Writer) stays
  read-only outside the project it is working in, full stop, with no exception of its own: on finding
  something there worth reporting, it returns the finding in its final message instead of creating
  anything — the same "report, never create" rule §7's "Who creates one" already states for inside its
  own project (§3). Status, parent, milestone and any `module::` label on that new item are the
  receiving project's own Architect's call — setting them from outside is deciding another project's
  planning, not reporting into it. **The receiving side's own intake obligation.** Such an item
  arrives with a plain English body and no summary block, by construction (§2's exception above): the
  filing project cannot know the receiving project's `communication_language`. When that value resolves
  to something other than English, the receiving project's own Architect adds the description's summary
  block, in that language, in the SAME act that already sets status/parent/milestone/`module::` above —
  not a later tracker pass, not "eventually". The English body stays canonical and is never rewritten
  or translated away; §2's existing block/blank-line/`---`/English-body shape applies unchanged. This is
  the tracker-side twin of the filesystem boundary each
  `agents/*.md` loader already states ("the working directory you were given is the only tree you write
  to"): the two describe one rule, not two. Everything else is spelled out here, not left to a principle
  a role has to infer under pressure:
  * no file edit, commit, branch, push or merge request in another project's repository;
  * no other tracker mutation there — no `status::*` change, no close, no re-parent, no milestone
    assignment, no label change on an item that already exists, no comment or discussion-thread reply;
  * no label creation there — the new item is created carrying labels that already exist on the
    receiving project, never one invented for it.

  This binds the Architect exactly as hard as every execution role, and it binds even when the fix is
  one line and obviously correct: the fix still lands as a Task in that other project, planned in that
  project's own session — never patched in from here. It does not narrow this section's own sibling-bug
  channel below: a bug found outside an active Task run, reported from a sibling project, is still filed
  **here** — in this project's own tracker, by this project's own Architect, under the ordinary
  in-project creation authority above, never under this bullet's cross-project exception. The bug's own
  Task needs no cross-project write at all: "reported from a sibling project" names where the report came
  from, not where the resulting Task is filed — that stays this project's own, exactly like any other
  bug the Architect files under §7's first bullet. Nor does it narrow the `depends-on` opaque-reference
  form (§2 above, §11): recording an opaque cross-project token is a permanent note kept in this
  project's own tracker, never a mutation performed against the other one — no cross-project API call is
  introduced by either mechanism.
* **`depends-on` is recorded in the same machine-readable form it is later read in (§11), not left
  formless or written as free prose (e.g. a bold "Depends on:" sentence).** Its first line is a
  comma-separated list of tokens, or `depends-on: none`; free prose is allowed only on the lines that
  follow it. This applies to every work item created here, an Issue exactly like a Task (§2). A token is
  one of two kinds:
  * **Bare iid** — `#12` — an item in this project's own tracker. Resolved mechanically: satisfied when
    that item is closed.
  * **Opaque reference** — any token that does not match the bare-iid form `#<n>`. The recommended shape
    for an item in another GitLab project is `<group>/<project>#<iid>` (e.g.
    `kekrop-lab/kekrop-framework/back/core#282`); a non-tracker upstream (a library release, a vendor
    ship date) is written the same way, as free text. A token must not contain a comma, since the comma
    is the separator. **It is never satisfied mechanically, under any condition, ever** — no sweep, no
    frontier recompute, no run may treat it as closed, and nothing resolves it against another project's
    API: no cross-project API call is ever introduced by this field. **It is never edited out of the
    field** — `depends-on` is a permanent record of the dependency graph, including its cross-project
    edges.
* **Creation-time consequence.** An item created with `depends-on` naming at least one bare-iid
  dependency that is still open at creation time, or at least one opaque reference, is created carrying
  the `blocked` label (§3) — the Architect adds it as part of the same creation step, never as a
  follow-up. An opaque reference always counts as open at creation, so an item naming one is always
  created carrying `blocked`. An item whose `depends-on: none`, or whose named bare-iid dependencies are
  all already closed and which names no opaque reference, is created without it.
* **Where the project uses milestones** (`project_params.md`, "Milestones"; a project whose slot there
  records `none: this project cuts no releases` has no such field, and this bullet does not bind it —
  no override needed for that one field alone), **every created item carries a mandatory `milestone`
  value**, asked and recorded at creation time — it is never silently auto-assigned; making the value
  mandatory is what forces the question to be asked, not what answers it. Its value is either the open
  upcoming milestone (the default proposal for an item scoped to the next release; **if none is open yet,
  the Architect opens one at creation time** — a best-guess `v<X.Y.Z>`, renamed at the cut if the actual
  bump differs, without disturbing assignments already made — rather than leaving the field with no value
  to record) or an explicit `none` (backlog items; a pure tracker chore never carries one at all, per
  §12).
* `temp_md/` itself stays, and stays git-ignored, together with `.claude/agent_config.md`
  (machine-local) and `.claude/secrets/` (tokens — §9). Nothing under those paths is ever committed.
  Verify this **before** the first `git add .claude`. Its surviving use is §11's durable run state — the
  graph, the current round and each Task's stage, re-read after compaction — it is no longer a required
  staging step for creating work items.
* **Follow-ups — a named case of direct creation.** A loose end surfaced mid-run — an out-of-scope
  review/QA finding, something adjacent a Coder notices while implementing, an answer to a parked
  question that turns out to be new scope (§11), or a rework-cap breach whose real fix belongs in a
  separate Task — is created immediately, exactly like any other item this section covers: no
  confirmation beyond the ordinary creation authority above, no staged draft. Four constraints keep it
  from turning the backlog into noise indistinguishable from agreed-and-planned work:
  * a **marker label** — the project's own spelling, provisioned by `tooling/provision-tracker.sh` and
    recorded in `project_params.md` — so the set of follow-ups is filterable in one query, the user's
    way of reviewing in bulk what was created on their behalf;
  * **no milestone** — a follow-up is by definition unscheduled; assigning one would be a guess wearing
    the shape of a decision, not the mandatory-milestone bullet above applied honestly;
  * **`status::backlog`, always** — never `status::ready` (nobody has agreed it yet); **and
    `depends-on` records what is actually known, never a guess.** The ban is on an **inferred**
    dependency, not on the field itself. The two are told apart by one checkable test, not by
    how confident the creator feels: a dependency is **known** only when the named other item was
    **still open, or closing in the same act that surfaces the overlap**, at the moment the
    overlap was identified — filing the follow-up while its source's own run is still current
    counts, even where a separate mechanical constraint (a `follow-up` must carry `depends-on:
    none` at creation, above) delays the literal field write to a `work_item_update` made after
    that source has since closed — **and** the creator can point to a *concrete,
    already-observed* fact of one of the two kinds §11 itself recognizes as a real ordering edge:
    genuine run-time mutual exclusion over a shared resource (a database, a fixed host port, a
    build cache, a licence server, a shared test tenant — §11's resource-dependency bullet), or
    the follow-up's own outcome would annul or supersede the source Task's already-landed result
    (the same relationship §11's pre-run requirements consistency check names as its outcome 2,
    "one Task's result annuls or supersedes the other's"). **A shared file or directory surface,
    on its own, is not this kind of fact** (§11): touching the same file is not run-time mutual
    exclusion, and it says nothing by itself about whether either result would annul the other —
    what a shared file surface actually calls for is decided by the requirements-consistency check
    at planning time (§11), never recorded as a follow-up's `depends-on` after the fact. Both
    conditions above are load-bearing, not just the fact named: §11's own reason
    for this field is scheduling — a `depends-on` records an overlap that can still produce a
    merge conflict, or from which `blocked` (above) is derived. Once the named item has already
    closed before the overlap was ever identified, neither risk exists any more: there is nothing
    left to schedule concurrently and nothing left for `blocked` to derive. What remains at that
    point is provenance — which item this follow-up's subject matter traces to — and provenance
    belongs in the plain `#N` origin reference below, not in `depends-on`. This narrows only what
    a directly-created follow-up may record in this field at creation; it does not reopen
    `depends-on`'s own permanent-record rule above for an edge already recorded there by some
    other path — an already-recorded edge is never removed just because the item it names later
    closes. A dependency is **inferred**, and stays `none`, whenever the creator is instead
    reasoning about likely convenience, probable ordering, or "this probably wants to land after
    that" without a concrete fact of either kind above to name, or whenever it is genuinely unclear
    which of the two applies: on that uncertainty, record `none` rather than guess. `depends-on:
    none` remains the ordinary case for a follow-up with no such open, concretely-grounded source —
    which includes the common case of a follow-up filed only after the item it traces to has already
    closed;
  * **no invented label** — a `module::*`, or a `kind::*` the project does not already carry, stays the
    user's call exactly as §2/§3 already say; a follow-up that would need one is described in prose
    instead of blocked on a new label.

  Its origin — the Task or MR discussion it came out of — is named in its description as a plain `#N`
  reference, never a closing keyword (§6 above).
* **Who creates one.** The Architect, like every other work item named in this section — never the
  execution role that found the loose end. An execution role that surfaces one returns it in its final
  message, exactly the way it returns a question (§11); it does not create the item itself, because its
  tracker carve-out is `handoff::done` and nothing else (§3). "Created immediately" describes *when*,
  never *by whom*.
* **Recorded at the source, collected later.** The originating Task's closing report (`task-close.md`)
  records the follow-ups it produced — their iids, or an explicit "none" — the same mechanic already
  used there for the adoption-entry answer: the knowledge belongs to the Task that hit the loose end,
  not to whoever later collects the list, and re-deriving it afterward from a diff would be archaeology,
  not collection.
* **A second named case of direct creation: bugs — two channels, kept deliberately apart.** Which of the
  two a defect goes through turns on where it was found, not on how serious it is:
  * **Found outside an active Task run** — after a Task has already closed, in production, or reported
    from a sibling project — is filed as an ordinary Task carrying `kind::bug` (§2), created by the
    Architect under this section's creation authority above. No new ceremony beyond what this section
    already asks of any directly created item: `depends-on`, milestone and status rules apply unchanged.
  * **Found inside an active Task run is not a work item at all.** It never leaves that Task: an inline
    MR thread plus a committed red test per encodable bug (§6), fixed by the same Task that found it —
    filing a second Task for it would only split one fix across two places to track it.
  * **No route is prescribed for a `kind::bug` Task.** It is dispatched and routed exactly like any
    other Task — no mandatory red-test-first, no forced QA stage. A project that wants a stricter route
    for its bugs records that choice in `workflow_overrides.md`.
  * **`follow-up` and `kind::bug` are orthogonal and may sit on the same Task.** `follow-up` marks *how*
    an item was created (an unplanned, mid-run addition, §7 above); `kind::bug` marks *what* it is (a
    defect, §2). Neither implies the other.

## 8. Durable Documentation **(referenced by number — keep)**

* Durable decisions and constraints are recorded in `docs/` and `README.md` — compact files, soft cap
  ~500 lines — never left to rot inside a closed Task or a chat transcript.
* **The document set of record** — which documents an Architect must read before planning, and which
  role owns each — is a project fact, recorded in `project_params.md` ("Document set of record"). The
  portable layer deliberately names no `architecture.md`/`flow.md`: not every project has one.
* Four documents are part of that set in **every** project, by construction: `.claude/AGENTS.md`
  (Parts 1-3, always loaded), this file, `.claude/workflow_overrides.md` and
  `.claude/project_params.md`.
* **A durable document states what has been verified, and how — never a guarantee nobody actually
  tested.** A copy-paste example carries a placeholder, never a concrete value that will go stale the
  moment it is superseded; a statement about the past is not a claim about the present and needs no
  maintenance. The operative test: a line needs fixing when it **both** rots **and** is copy-pasted —
  one of the two alone does not. Which single file, if any, carries this project's own permitted
  current-version claim is a project fact, recorded in `project_params.md` ("Release & versioning").

## 9. Agent Identities **(referenced by number — keep; read by every `agents/<role>.md` loader)**

Every dispatched sub-session authenticates as its **own** GitLab user, so commits, MR threads and
labels are attributed to the role rather than to whoever happened to run Claude Code. The portable
loader (`.claude/agents/<role>.md`) hardcodes only the PAT **path convention**; **the identities
themselves are project facts and live in `project_params.md` ("Agent identities")** — username, commit
email and PAT file per role.

**Identity modes — solo vs. per-role.** Every loader reads its own role's PAT file first (e.g.
`.claude/secrets/gitlab/coder.pat`) and, if that file is absent or empty, falls back to one shared
`.claude/secrets/gitlab/agent.pat`. This is a plain file-presence fallback baked into each
`agents/<role>.md` — there is no config key that selects a mode and nothing to parse. Two shapes follow
from that one fallback:

* **Per-role mode** — six PAT files, one per role, each naming a distinct GitLab user. Commits, MR
  threads and labels attribute to the acting role individually.
* **Solo mode** — only `.claude/secrets/gitlab/agent.pat` exists; every role falls back to it and all six
  authenticate as the same GitLab user. Attribution collapses to that one identity, but every other
  mechanic here (fail-stop, additive-only labels, Draft MR at dispatch) applies unchanged.

Pick per-role when the project can carry six GitLab seats and wants role-level attribution; pick solo
when it can't. Both are legitimate, permanent choices — neither is a bootstrap default to graduate out
of. Which one this project uses is recorded in `project_params.md`.

**Provisioning and RBAC.** One GitLab user per role you actually dispatch (per-role mode) or one shared
user (solo mode); one personal access token per user, scopes `api` + `write_repository`, saved to its PAT
file with a trailing newline and nothing else. The project role each user needs, and the token
expiry/rotation policy, are recorded in `project_params.md`. **`.claude/secrets/` MUST be git-ignored**
before the first `git add .claude`, or the tokens are committed into the repository (§7).

**Privileged operations above the execution level.** Some platform operations sit above the project
role any execution identity holds, whatever its token scope — managing a project's CI/CD variables is
one measured case (`field-notes.md` §6). An execution role that hits such a wall escalates, exactly as
it would for any other ambiguity (§11); the point of recording the class here, rather than leaving each
occurrence to be rediscovered, is that it is expected and can be planned for at dispatch time. These
operations are the **Architect's** to perform, using its own, more-privileged identity.

**Rejected: provisioning execution roles at a level that clears this wall.** The obvious fix —
provision the affected role at Maintainer instead of Developer — is deliberately not the rule, for
reasons worth keeping on record so they are not re-litigated per project:

* GitLab CE has no "manage CI/CD variables" permission separable from Maintainer — there is no scalpel,
  only the whole role.
* Maintainer also grants push/merge to protected branches. A project whose protected default branch
  relies on "only a higher-privileged identity clears that bar" as a platform-enforced leg of its merge
  gate (§6 — "let the platform enforce what it can") would silently convert that leg back into human
  discipline the moment an execution role is raised to clear it.
* It also opens the secrets: the endpoint that returns a CI/CD variable's value is gated at the same
  level as managing them, and masking affects job-log output, not API reads. An execution identity
  provisioned at that level would hold standing read access to every masked variable in the project, not
  just the ability to manage them.

This follows from a fact `project_params.md` ("Agent identities") already has to record — the project
role each identity holds — so no new slot is added there, and no per-project restatement is required:
a consumer that provisions its roles differently is already covered by that existing record.

**Fail-stop.** A loader HALTs with "agent identity not configured" only once **both** its own role's PAT
file and the shared `agent.pat` fallback are missing or empty — it never falls back further, to the
ambient `glab` config, which is shared, user-global machine state (`field-notes.md` §6). Equally: never
`glab auth login` / `glab config set token` from an automated session — that config is shared machine
state and writing it swaps the identity of every other concurrent session.

## 10. Claude Code Hooks & Session Hygiene **(referenced by number — keep)**

* **One session = one role** (`manifesto.md` §8). Role handoff happens only through Tasks, never by
  switching role mid-session.
* **`session-hygiene.cjs`** (PreToolUse, matcher `Skill`) enforces it mechanically: it **denies** the
  `Skill` call when the transcript already carries a different role's `[Claude Log | <Role>]` banner.
  This is also why a dispatched sub-session loads its role by **reading** its `SKILL.md` instead of
  invoking the `Skill` tool — a sub-session shares the dispatching session's transcript lineage.
* **`architect-default.txt`** (SessionStart) prints the default-interactive-role banner.
* **`version-check.cjs`** (SessionStart, matcher `startup`) warns — never blocks — when the vendored pin
  is behind agent-core's latest release tag.
* **`glab-identity.cjs`** (PreToolUse, matcher `Bash`) enforces the inline-token discipline of §9
  mechanically: it **denies** a `glab` invocation that carries no inline `GITLAB_TOKEN` in the same
  command string, so a role that forgets the inline export is stopped before the call runs under the
  ambient shared identity, not caught after the fact by re-fetching and noticing the wrong author. It
  allows, with no token, the local-inspection forms that cannot reach the API (`glab --version`,
  `glab --help`/`-h`, `glab config get ...`) — everything else needs the token. Fails open (allows) on any
  unexpected payload, same discipline as `session-hygiene.cjs`.
* **`bash-host-guard.cjs`** (PreToolUse, matcher `Bash`) **denies** a `Bash` invocation that performs an
  unscoped walk of the MSYS root — `find /`, `find /proc` (including `/proc/registry*`), and the
  `cd / && find .` shape — because Git-for-Windows' MSYS layer maps `/proc/registry*` onto the live
  Windows registry, so an unscoped `find /` walks the whole registry tree through that mapping and can
  run for a very long time. It fires **only on a Windows host** (`process.platform === 'win32'`); on a
  POSIX host it exits clean, before even reading stdin, since no registry mapping exists there and
  denying the same command would be a behavioural change no POSIX consumer asked for. Fails open (allows)
  on any unexpected payload — wrong platform, malformed stdin, an exception anywhere in its matching
  logic — same discipline as `session-hygiene.cjs` and `glab-identity.cjs`.
* **`gitlab-fence.cjs`** (PreToolUse, matcher `Bash`) **denies**, in every session, a `glab` invocation
  outright, a `curl`/`wget` call reaching the project's own GitLab host, and any command referencing a
  path under the secrets directory — every operation this project needs has an
  `mcp__mcp-gitlab-<role>__*` counterpart instead. Wired **conditionally**: only when the target has a
  committed `.mcp.json` at its own git HEAD naming a determinable GitLab host (i.e. has adopted
  `tooling/mcp-gitlab/`); otherwise a previously-wired entry is actively removed rather than left
  dangling over an operation with no replacement in reach. See `project_params.md` §8 for this project's
  own armed/not-armed state.
* **`gitlab-secrets-file-fence.cjs`** (PreToolUse, matcher `Read|Write|Edit|Glob|Grep`) closes the same
  secrets-path property `gitlab-fence.cjs` enforces on `Bash`, on the harness's own file tools instead —
  none of which goes through Bash at all, so none of them was covered by that hook alone. **Denies** a
  `Read`/`Write`/`Edit` call whose `file_path`, or a `Glob`/`Grep` call whose `path`, resolves under the
  secrets directory — following the real filesystem (a relative path, a `..` segment, mixed separators,
  or a path reaching the secrets directory only through an existing symlink/junction are all caught
  alike), not a literal-string match — plus a `Glob`/`Grep` `pattern`/`glob` field that spells out a
  secrets-directory path segment on its own. Wired on the SAME condition as `gitlab-fence.cjs` (they are
  armed and removed together). A bare `Glob` with no `path` override and a pattern naming no path segment
  (e.g. a plain extension filter from the project root) is a known, accepted gap — it can enumerate a PAT
  file's own path, never its content; see that hook's own header comment.
* **`commit-message-guard.cjs`** (PreToolUse, matcher `Bash`) **denies** a `git commit` invocation whose
  statically-known new message text — from `-m`/`--message`, `-F`/`--file` (read from disk), or the
  bundled `-am` idiom — carries a closing-keyword reference next to an item reference, the commit-time
  counterpart of the merge-time/CI-pipeline checks named in `manifesto.md` §6/§7's own workflow bullets
  and §6 above. Reusing the guard script's own derived keyword pattern (never a second,
  hand-copied vocabulary), it does NOT resolve `-C`/`-c`/`--reuse-message`/`--reedit-message`/`--fixup`,
  nor an editor-based commit with no message flag at all, to text — those reuse or hand off to an
  existing/interactive message the after-commit channels remain the backstop for; see that hook's own
  header comment for the full, deliberately bounded list of what is and is not scanned. Wired
  **unconditionally**, like `bash-host-guard.cjs` — it has nothing to do with `tooling/mcp-gitlab/`
  adoption either way (`git` is `gitlab-fence.cjs`'s own one deliberate carve-out), so it is never gated
  on a committed `.mcp.json`.
* **`worktree-isolation-guard.cjs`** (PreToolUse, matcher `Bash`) **denies** a dispatched execution role's
  own `git checkout`/`switch`/`stash`/`reset`, or a force-moving `branch -f`/`--force`, when the call's own
  working directory is the shared main checkout rather than a worktree of its own — the mechanical half of
  §11's worktree-isolation precondition, closing the gap a real incident hit: nothing before this hook
  stopped a dispatched role from mutating the shared checkout's branch state at all, only instruction text
  said not to (`field-notes.md` §7). It never fires for the Architect's own interactive session — recovering
  a corrupted shared checkout is the Architect's own job, and a `PreToolUse` payload carries no field naming
  which role issued a call, so it reuses the same `[Claude Log | <Role>]` banner scan
  `session-hygiene.cjs` already relies on (the LAST banner in the shared transcript is read as the
  currently-active role) rather than inventing a new signal. Its refusal names the reason and says what to
  do instead: stop and escalate, exactly as the incident's own Coder did, never "fix" branch state from
  inside the dispatched session. See that hook's own header comment for the full reasoning, its
  best-effort limit on genuinely parallel dispatch, and why it fails open rather than closed on a broken
  dependency (unlike `gitlab-fence.cjs`, it protects a recoverable workflow property, not a hard
  credential/security boundary). Wired **unconditionally**, like `bash-host-guard.cjs` and
  `commit-message-guard.cjs` — it has nothing to do with `tooling/mcp-gitlab/` adoption either way.
* Those nine are wired into `.claude/settings.json` by `bootstrap.sh` when the `tooling` layer is
  selected. Any **project-specific** hook beyond them is recorded in `project_params.md`
  ("Project-specific hooks"), including what it blocks.

**Boundary vs. detector — how a gap in one of the guards above is judged.** Every guard here protects
some property — a rule GitLab, this project's tracker, or the host machine must never actually end up
violating. Where a property has more than one guard standing in front of it, exactly one of them is its
**boundary**: the leg positioned at the last point before the property could actually be violated, so a
gap in it IS the underlying defect, not a warning about one. Every other guard in front of that same
property is an **early detector**: it catches the identical mistake earlier, while it is still cheap to
fix, but a gap in a detector costs only lost time — the mistake it missed is still stopped by the
boundary standing behind it. A property can also have no boundary at all — a single guard standing
alone, nothing behind it — and that guard is then held to boundary rigor by necessity; the absence of a
second leg is itself worth recording, never quietly assumed away.

**The review consequence, stated so it is usable (`reviewer/SKILL.md` §5):** a documented gap in
a detector is never, on its own, grounds for a Blocker/Critical review finding — the property it watches
is still enforced by its own boundary, so the cost of the gap is a slower catch, not a live defect. A gap
in a boundary is the opposite: it IS the defect, held to the review process's ordinary severity rules for
a real bug, same as any other.

**Worked example — a closing keyword never landing an unintended close.** The record of an earlier round
having gotten this backwards, so the model is not restated in the abstract alone: a commit-time guard was
once fought over as though it were this property's boundary, at the cost of several rework rounds spent
hardening a leg whose actual job was only to catch the mistake early. The boundary is `mr_merge` (§6): it
re-fetches the MR's own title/description AND every commit in the range and refuses the merge on a hit,
and it is the boundary because a commit sitting on a task branch is inert — GitLab acts on a closing
keyword only once that text reaches the default branch, and the only route there for a dispatched agent
is the merge call itself (a project that also allows a human web-UI merge or a direct push records that
as a separate, deliberately out-of-scope route of its own — this file does not assume either is closed
off). Three legs sit in front of it, each an early detector for the identical property, cheaper in
ascending order of what a miss costs: `mr_create`/`mr_update`'s own closing-keyword check catches a
keyword the instant it is typed into a title or description, before the MR exists in that form at all;
the commit-time hook above catches one typed into a commit message, before the commit itself exists, so
a miss there costs a re-typed line, never an amend; a project's own CI pipeline check, where one is
wired (`project_params.md`, "Quality gate commands"), catches whatever both missed, once a pipeline
actually runs. None of the three needs to be complete for the property to hold — `mr_merge` still refuses
the merge if every one of them misses — so a documented, bounded gap in any of them (the deliberately
incomplete wrapper/launcher list the commit-time hook's own header keeps, for instance) is accepted as
exactly what it is: slower feedback, never a live risk of a wrongly closed item.

**The guards named above, classified the same way:**
* `gitlab-fence.cjs`'s `glab`/`curl`/`wget` denial, and its own secrets-path leg together with
  `gitlab-secrets-file-fence.cjs`, are each a **boundary with no detector in front of them** — nothing
  downstream re-checks whether a raw `glab`/`curl`/`wget` mutation or a leaked token already happened, so
  there is nothing positioned to catch either one *later*. The guard itself is the entire defense for the
  property it names, and a gap in it — a launcher/wrapper shape it fails to resolve, a path it fails to
  recognize — is the defect itself, which is why both have gone through several rounds of hardening
  (`command-resolve.cjs`'s extraction, e.g.) rather than being accepted as a known gap the way a
  detector's gaps are. The one documented exception stays a non-breach, not a gap: `gitlab-secrets-file-fence.cjs`
  letting a bare `Glob` enumerate a PAT file's own *path* is outside the property this guard actually
  protects (the file's *content* never appearing in the transcript), never a hole in it.
* `bash-host-guard.cjs` is the same shape — **a boundary with no detector** — because its whole value is
  stopping the offending `find` process from ever being spawned (its own header comment says so
  directly); once it runs, the cost (orphaned handles, a pinned core, until the host is cleaned up by
  hand or rebooted — `field-notes.md` §10) is already paid, and there is no cheaper, earlier catch that
  could have been missed instead.
* `worktree-isolation-guard.cjs` is likewise **a boundary with no detector standing before it**: nothing
  else here catches a dispatched role's branch-mutating command before it actually runs against the shared
  checkout. §11's own round-loop `git status --porcelain` check is a separate, AFTER-the-fact catch — it
  runs once a dispatch batch has already returned, not before the mutating command itself — so it is not a
  detector in this section's sense either; it is the mitigation that exists precisely because, before this
  hook, nothing stood in front of the mutation at all. A gap in this hook (an unrecognized global-flag
  shape ahead of the git subcommand, the banner-scan's own best-effort limit under genuinely parallel
  dispatch — both named in its own header comment) is the underlying defect, the same as
  `gitlab-fence.cjs`'s and `bash-host-guard.cjs`'s own no-detector guards above, not a cheap early catch
  with something behind it.
* `session-hygiene.cjs` is a **boundary only for the path it actually gates**: a `Skill` tool call inside
  an interactive session. Its own header names it "Layer 3, the only hard gate" of the one-session-one-role
  contract, standing behind two textual layers (the manifesto §8 preflight instruction, each role's own
  `SKILL.md` §0) that are its detectors — cheap, immediate, but unenforced, so a role that skips its own
  self-check is still stopped by the hook. **A dispatched sub-session is a different, and honestly
  weaker, case**: it never calls the `Skill` tool at all — its role loader reads `SKILL.md` directly
  (§11's own mechanic, precisely because a sub-session shares the dispatching session's transcript
  lineage) — so `session-hygiene.cjs` never fires for it, and there is no mechanical boundary standing
  behind the sub-session's own step-0 preflight in that path, on the one route that path actually uses.
  Per the "no boundary at all" rule stated earlier in this section, that preflight is therefore not a
  detector at all — a detector implies a boundary standing behind it, and here there is none — it **is**
  the boundary, held to boundary rigor by necessity: a gap in it (a bugged self-check, or the instruction
  skipped outright) is the underlying defect, not a cheap early catch, and is recorded here rather than
  left to be assumed as strong as the interactive path, since it is not.
* The commit-time closing-keyword guard (`commit-message-guard.cjs`) and the MCP-side closing-keyword
  checks inside `mr_create`/`mr_update` are **detectors** for the closing-keyword property, exactly as the
  worked example above states; `mr_merge`'s own check is that property's boundary.
* `work_item_create`'s follow-up-origin check (§7's "named as a plain `#N` reference, never a closing
  keyword") does not fit this duality at all, and is recorded here as such rather than forced into a
  slot it does not belong in: an Issue/Task description is never scanned by GitLab for closing references
  the way an MR or a commit message is, so the check protects a documentation/provenance convention, not
  a property that has a boundary standing behind it. A gap in it is an ordinary convention violation, at
  whatever severity the finding itself actually warrants — never inflated on the theory that a "detector"
  is missing its "boundary" when no boundary was ever at stake.

## 11. Orchestrated Dispatch (sub-session pipeline) **(referenced by number — keep)**

The binding contract for dispatching execution roles into fresh sub-sessions. Dispatch is an **option**;
the manual `/clear`-per-role flow stays valid.

* **Human gates — four slash commands.** Dispatch is authorized by the **`/dispatch`** slash command;
  the final close by **`/close`**; both together by **`/turnkey`** for a single unpaused round; or a whole
  release — a milestone's remaining work plus §12's checklist — by **`/release-turnkey vX.Y.Z`** (§12).
  See `.claude/commands/dispatch.md`, `.claude/commands/close.md`, `.claude/commands/turnkey.md` and
  `.claude/commands/release-turnkey.md` for exactly what each authorizes. Before any gate: plan and agree
  the plan (`manifesto.md` §1 default mode). The Architect never closes a Task without a human gate —
  `/close`, or a `/turnkey` that authorized the close in advance.
* **Mechanic.** One role per sub-session, spawned **fresh and non-inheriting** via the `Agent` tool with
  `subagent_type:"<role>"` (`coder` | `qa` | `devops` | `reviewer` | `runner` | `tech-writer`).
  Inheritance is forbidden, so an execution role never drags in the Architect's context. The agent-def at
  `.claude/agents/<role>.md` pins that role's model, tool allowlist and the role-load/auth boilerplate —
  that model pin is a **recorded decision**. Passing a `model` override at dispatch on the agent's own
  judgment is **STRICTLY PROHIBITED**: it silently overturns that decision and (for an upgrade) roughly
  doubles limit consumption. If the Architect believes a slice warrants a stronger (or weaker) model, that
  is an **escalation, never a decision**: stop before dispatching and ask the user — "Slice X looks heavy
  because [reason]. Dispatch with the default [model], or bump to [model]?" — and dispatch only per
  their answer. An override named by the user (in-session, or as a written per-project rule with a
  concrete criterion, recorded in `workflow_overrides.md` §11) is the only legitimate path. **Blocking by
  default:** spawn, wait for the final message, then drive the next `status::*` transition.
* **Invariants.** The Architect stays the sole status authority and does not write production code
  itself. **Re-read the Task on every transition** — a long orchestration turn may be compacted.
* **Notification duty.** The orchestration loop pushes a notification (the `PushNotification` tool:
  desktop toast; phone via Remote Control) at exactly **two** moments — **park** (a Task moves to
  `status::awaiting-answer`, i.e. a question now waits on the user) and **merge/done**. **Never** on
  every red pipeline — the autonomous fix loop stays silent. Ordering per `field-notes.md` §9 applies to
  **both**: each push fires as the turn's **final action** — the park push after the park itself, the
  surfaced question and the report are already in place; the merge/done push after the merge, the close
  procedure, all housekeeping and the final report — "push received" always means "the session is idle
  and the summary is ready". Delivery is best-effort by design (no external transports).
* **Rework cap = 3 rounds** per loop (Coder↔Reviewer, Coder↔QA, and the red-MR-pipeline fix loop, §6 —
  each fix-and-rerun attempt, self-fixed or dispatched, counts as one round). On exceeding it, do NOT
  keep looping: park at `status::awaiting-answer` and escalate to the user. A project that sets a
  different cap records it in `workflow_overrides.md` §11.
* **Escalation.** A sub-session that hits an ambiguity STOPS, mutates nothing on the tracker, and returns
  its question. The Architect parks the Task, surfaces the question, and records it as a comment on the
  Task — the comment channel below. The execution role's own tracker stance is unchanged by this: it
  still stops, mutates nothing, and returns its question in its final message; writing the comment is
  the Architect's act, because the tracker-mutation carve-out for an execution role is `handoff::done`
  and nothing else (§3).
* **The comment channel.** A parked Task's question and its answer are both durable comments on the Task
  itself — the trace that survives a session ending or being compacted, and that the user can write to
  from the browser at any moment while a run is live, without interrupting it. Every park this section
  names — a sub-session escalation, a rework-cap breach, or the readiness pre-pass's "not ready" case —
  writes this comment as part of the park itself. One recognizable shape covers both directions, so a
  reader cannot tell, and does not need to tell, whether an answer came through the browser or through
  chat — modeled on the structured-comment mechanic `.claude/task-close.md` already uses for the
  execution report, reused rather than reinvented: a short human-readable line followed by a fenced JSON
  block, schema `kekrop-task-park/1`:

  ```json
  {"schema": "kekrop-task-park/1", "kind": "question", "task": 42, "role": "coder",
   "stage": "impl", "asked": "<ISO8601>", "text": "<the question>"}
  ```

  `role` names who asked — the execution role for a sub-session escalation, `architect` for a park raised
  with no sub-session involved (a rework-cap breach, a readiness pre-pass "not ready" park). `stage` is
  the `status::*` the Task was parked from, so the mid-run re-check below knows where to restore it.

  An answer is a comment too, same schema, `"kind": "answer"`. Either the user writes it directly — a
  plain-language reply needs no JSON of its own, it is still recognized as the answer: the newest comment
  on the Task after the question — or the Architect records it from the chat transcript on the user's
  behalf, using the same shape and an explicit `"recorded_from_chat": true`:

  ```json
  {"schema": "kekrop-task-park/1", "kind": "answer", "task": 42,
   "answered": "<ISO8601>", "recorded_from_chat": true, "text": "<the answer>"}
  ```

  so a reader can always tell the two apart, and an Architect-authored answer is never presented as the
  user's own words.
* **Transcribe before acting.** A chat answer is not durable until it is written to the Task: the
  Architect records it via `park_answer` **BEFORE** acting on it in any way — resuming the Task,
  dispatching against it, anything. Acting on it first and transcribing "eventually" leaves the actual
  decision living only in a session transcript that ends; the whole point of the comment channel above is
  that the tracker, not the transcript, is the source of truth, and a source of truth written after the
  fact it was already acted on is not one.
* **The `handoff::answered` direction signal.** The comment channel above is truthful but silent about
  *direction*: nothing about `status::awaiting-answer` on its own says which of two opposite states a
  parked Task is actually in — "waiting on the user" and "the user answered, waiting on the Architect"
  are both spelled with the identical label. `handoff::answered` closes that gap, modelled directly on
  the existing `handoff::done` (above): additive, set by whoever produces the answer, and removed only in
  the same coupled action that consumes it — never on its own.
  * `status::awaiting-answer` **without** `handoff::answered` — still waiting on the user. This is the
    user's own board filter: *which Tasks still want something from me?*
  * `status::awaiting-answer` **with** `handoff::answered` — answered; the Architect's own inbox, exactly
    as the `handoff::done` set is an execution role's.
  * `park_answer` (the MCP tool) adds it right after posting the answer comment, when the Architect
    transcribes an answer from chat — but this is two sequential HTTP calls (post the note, then patch
    the label), never one atomic request; GitLab's REST API has no endpoint that does both together.
    **If the label patch fails after the note has already posted** (network blip, transient 5xx), the
    Task is left with the answer comment but no `handoff::answered` — `park_answer` still surfaces this
    loudly, as a refused tool result, so it is never silently lost at the call site. There is no other
    tool in this family to recover with, though: as of #345, `label_add`/`label_remove` and
    `work_item_update`/`work_item_create`'s own `labels` input all consult one shared structural-family
    guard and refuse the entire `handoff::` family on purpose (that family's own dedicated operations are
    `handoff_signal`/`handoff_accept`, neither of which touches `handoff::answered`). Before #345 this was
    NOT true for `work_item_update`/`work_item_create` — they never imported that guard at all, and their
    own hand-typed check covered only `kind::`/`status::`/`issue::`/`repo::`/`blocked` — so
    `park_answer`'s own `patchIssue` call is, as of #345, the ONLY path that can set it.
    Recovery is therefore outside this tool family — set the label directly in the tracker's own web UI —
    never a retry of `park_answer` itself, since the note it posts is not idempotent and a retry would
    duplicate the answer comment. **This failure is invisible to the non-agent-author fallback two bullets below**,
    because a chat-transcribed note is authored by the Architect's own agent identity, never the user's;
    the actual signature to look for on the awaiting-answer board is a Task whose newest comment parses
    as a `kekrop-task-park/1` answer (regardless of author) while `handoff::answered` is still absent.
  * **The user's own path needs no agent running at all** — this is the design's deliberately
    zero-infrastructure half, and it is written here because this is where the user will actually look
    for how to answer. Answering directly in the tracker's web UI sets the label with a GitLab quick
    action on its own line inside the answer comment itself: `/label ~"handoff::answered"`.
  * It is removed only coupled with the resume, never on its own: the resume out of
    `status::awaiting-answer` (`status_transition` called with `parkedFrom`) clears `handoff::answered`
    in the SAME request that moves the status back to the stage it was parked from — this direction (the
    removal, on resume) genuinely is the single-request coupling discipline this section already applies
    to `handoff::done` and `handoff_accept`; only the add side above is the honest, weaker, two-call
    guarantee.
* **Session-start awareness pass (the Architect's own first-action duty, not a hook).** The mid-run
  re-check (below) only runs while a run is actually open — the ordinary case of a run ending on a park
  leaves nothing scanning for an answer that lands afterward, as a plain tracker comment, with nobody
  watching until the user raises it again themselves. Closing that gap costs one of two shapes, and the
  choice is deliberate, not left open for each project to re-litigate: a real `SessionStart` hook (a
  script, plus a live GitLab read and a credential on **every** session start, including a dispatched
  execution role's own sub-session, which never has any use for this fact at all) against an explicit
  first-action duty in the Architect's own contract (free — an ordinary tool call the Architect already
  has reachable — but only as strong as the Architect actually performing it, every time, unenforced by
  any mechanism). **The duty wins.** A hook's cost is paid on every session of every role regardless of
  whether that session is even the Architect's own interactive one, to surface a fact only the Architect
  ever acts on; a documented first-action duty costs nothing extra on top of a tool call the role already
  makes routinely, and it asks no more trust of the Architect than this same section already places in it
  for every other read-then-decide step here (the readiness pre-pass, the mid-run re-check itself). So:
  **at the start of an interactive session, before anything else, the Architect lists every open Task
  carrying `status::awaiting-answer` and reports which of them also carry `handoff::answered`** (answered
  — the Architect's own inbox, act on these first) **and which do not** (still waiting on the user, report
  and move on) — the same distinction the label exists to make visible, read once at session start
  instead of only mid-run.
  * **The same pass catches the forgotten quick action.** A parked Task's newest comment being from a
    non-agent author **is** the answer, regardless of whether `handoff::answered` actually landed — the
    user is the only non-agent identity this tracker ever sees, so a human-authored comment on a Task
    nobody else is touching has no other explanation. The pass therefore also flags a parked Task whose
    newest comment's author is not one of this project's own agent identities (§9) but which carries no
    `handoff::answered` — the belt-and-braces for the one weak spot the quick-action design has: a user
    who plain-replies with no `/label` line at all. This is not optional the way the hook-vs-duty
    trade-off above was a choice between two shapes — it is the one check that keeps the zero-
    infrastructure design honest.
  * **The non-agent-author check above cannot catch `park_answer`'s own failure window (#341).** `park_answer`
    sets `handoff::answered` in a second, separate call after posting the note (see above) — when that
    second call fails, the newest comment is still authored by the Architect's own agent identity, not
    the user, so the non-agent-author heuristic never fires for it. The pass therefore ALSO flags a
    parked Task whose newest comment parses as a `kekrop-task-park/1` answer — of either kind, own-author
    or not — while `handoff::answered` is absent: that pattern is this specific failure's signature,
    independent of who posted the note. Recovery has to happen outside this tool family (no MCP tool can
    set `handoff::answered` on its own — see above), never a retry of `park_answer` (its note is not
    idempotent).
* **The run.** A gate (`/dispatch`, `/close`, or `/turnkey`) authorizes a **run** over the work item(s) it
  names — the unit the authorization is scoped to, not a turn, not a round, not a single dispatch batch.
  The authorization holds for the run's entire duration, however many turns that takes. **A
  milestone-wide run names its work differently, without changing anything else in this section:**
  `/release-turnkey`'s phase 1 (`.claude/commands/release-turnkey.md`) takes every **open** item —
  Issue and Task alike — carrying the named milestone as the run's initial item set, in place of an
  explicit Task/Tasks/Issue argument. Every mechanic below — the readiness pre-pass, the frontier, the
  round loop, admissibility, per-Task parking and the comment channel, the mid-run re-check, follow-up
  handling — applies to that set unchanged; only where the work list comes from differs.
* **Readiness pre-pass — the run's entry step.** Before the first dispatch of a run, walk every item the
  invoking gate names (a Task, several Tasks, or an Issue's open children) exactly once. **For a Task:**
  one already carrying `status::ready` (or already in flight at a later stage) is **admitted** to the
  round loop below, subject to the Admissibility rule below (every bare iid closed and the Task not
  carrying `blocked`; the opaque half is governed by the label alone); a Task that
  is not ready — no `status::ready`, a missing or unparseable `depends-on`, a slice too vague to dispatch
  — is **parked** at `status::awaiting-answer` with the question stated, and the run continues without
  it; its dependents are held exactly as any parked Task's are (below). **For an Issue argument with no
  open child Tasks:** there is no Task to carry `status::awaiting-answer` on, so this produces **no
  tracker mutation at all** — it is reported in the opening report as having nothing to run, and the run
  continues without it. One unprepared item never refuses the whole run — that is the entire point of
  the pre-pass existing as a distinct step ahead of the round loop, rather than folded into it. **Opening
  report:** before any dispatch, the run states in one line how many items were walked, how many were
  parked (waiting on an answer) or reported as having nothing to run, and what is being executed — not a
  table, not a per-item essay; the parked items' questions are surfaced alongside it. **A cycle in the
  dependency graph still HALTs the whole run before anything is dispatched** (below) — that is a defect
  in the input, not an item that can be parked around.
* **A park is a suspension of the run, not its end.** When a sub-session escalates and the Architect parks
  the item at `status::awaiting-answer` and surfaces the question (the bullet above), the run stays open.
  The user's answer to *that* question resumes the run from the parked stage automatically — with no
  re-invocation of the gate. The same holds for the **rework-cap park**: an answer that says how to
  proceed resumes the run.
* **What ends a run** — stated explicitly, or the rule above degenerates into "the gate never closes":
  * the authorized work reaches its close (the normal end);
  * the user's reply is not an answer to the surfaced question but **new scope or a changed plan** — the
    run ends, `manifesto.md` §1 planning mode resumes, and a fresh gate is required for whatever is
    agreed next. The scope itself is not lost in the meantime: before returning to planning, the
    Architect creates a follow-up (§7) naming it, so a run that ends this way still leaves a trace in
    the tracker rather than only in the transcript;
  * the user aborts explicitly;
  * the surfaced question is itself about scope, so that any answer necessarily re-plans — the run ends
    the moment the question is asked, and the question says so.
  Ambiguity about which of these applies is resolved by asking, never by assuming either way
  (`manifesto.md` §3).
* **Dispatch prompt language.** A dispatch prompt is agent-to-agent plumbing, not a
  `communication_language` surface (`manifesto.md` §0): write it in English regardless of the project's
  configured language, except for a verbatim quote of the user's own wording or requirement text, which
  keeps its original language.
* **Dispatch label.** The short human-facing label of a dispatched sub-session follows `role · #iid ·
  subject` — role first, then the Task iid, then a few words of subject — so a watcher can tell which
  role is running and on what without opening the session. A rework pass names its round:
  `reviewer · #120 · rework r1`. Worked examples: `coder · #120 · CI hook seeding`,
  `devops · #121 · java-verify split`. Like the dispatch prompt itself (the bullet above), the label is
  agent-to-agent plumbing: English regardless of `communication_language`.
* **Routing.** By default every one of the six execution roles is dispatchable. A project that does not
  dispatch a role at all, or that binds a role to a particular `stack/<name>/` layer, records that in
  `workflow_overrides.md` §11 — and note that a role not dispatched still needs an explicit
  `project_patterns.md` stub saying so, or its own fail-stop halts it.
* **Dependency-aware parallel runs — scheduling unit.** Within a run (above), the unit of scheduling is a
  **stage, not a Task**: every `status::*` transition is the Architect's alone (§3), so a single Task's
  own pipeline cannot fit inside one sub-session. Parallelism is therefore *across* Tasks, at stage
  granularity — Task A can be in review while Task B is still in impl.
* **The round loop.** Compute the **frontier** — the next pending stage of every in-flight Task, plus
  every newly admissible Task (below) — and, for every Task newly entering the frontier at its first
  (impl) stage, **open its branch and Draft MR together first** (§4, §6) so the dispatch prompt below
  can carry the MR iid. What happens next forks on whether isolation is confirmed (below) for every Task
  about to run concurrently:
  * **Confirmed isolation — continuous scheduling (the default once Task #356's confirmation step passes).**
    Dispatch does not wait for a whole batch: as each sub-session returns, its own outcome runs through
    the critical section below (apply its coupled `remove handoff::done` + `status::*` advance, §3; merge
    it if mergeable; recompute the frontier) and the next admissible Task is dispatched immediately, up
    to the parallelism cap — nobody waits for a slower sibling still mid-stage. A Task whose own isolation
    cannot be confirmed is never folded into this: it is dispatched alone, with nothing else in flight
    concurrently, exactly as "Parallel dispatch requires recorded isolation" below already requires: that
    rule is what continuous scheduling reads to decide, per Task, whether it may overlap with what is
    already running.
  * **Isolation not confirmed — the round barrier, unchanged.** Where a run's harness cannot confirm
    `isolation: "worktree"` (no harness support, and the manual recipe's own `git worktree list` check
    does not name a distinct worktree per item), the run degrades to the same shape continuous scheduling
    replaces: dispatch
    the frontier as **one parallel batch** (several `Agent` calls in a single message); wait for all of
    them; **check the shared main checkout for unexpected modifications** — `git status --porcelain` is
    the cheap form, run once per returned batch, before the next step and before any `status::*`
    transition — and deal with anything it finds: discard it when it duplicates what the Task's own
    branch already carries, escalate otherwise; never merge it in silently and never leave it sitting on
    the default branch (the mechanics — one shared `.git/config`, a second repo-writing session colliding
    with a worktree-isolated one — are `field-notes.md` §7, not restated here; this check is the
    orchestrator's own mechanical half of the write-boundary rule stated to each dispatched role in its
    own agent-def); then run the same critical section below once, for the whole batch, before dispatching
    the next one. **This is the one place the round barrier survives, and it survives on purpose:**
    without confirmed isolation, dirt appearing in the shared checkout while agents are still running is
    indistinguishable from another session's unfinished work — the wait is what makes the shared-checkout
    check meaningful at all. A project whose harness never confirms isolation therefore never loses this
    check; it only ever loses the wait once isolation IS confirmed (below).
  * **The shared-checkout check relocates under confirmed isolation; it is not retired.**
    `worktree-isolation-guard.cjs` (§10) is not a substitute for it, and is not claimed to be one:
    the hook denies only a role's own `git checkout`/`switch`/`stash`/`reset` and a force-moving
    `branch -f`/`--force`, issued through the `Bash` tool, against the shared main checkout — §10 itself
    classifies that as the guard's own narrower property, with no detector standing in front of it for
    that property alone. It fires on none of: an Edit/Write-tool write by absolute path into the shared
    checkout; `git add`/`commit`/`mv`/`rm`/`push` there; a plain `cp`/`sed -i`/`rm`; or
    `git -C <mainCheckout> checkout ...` run from a worktree's own cwd (the hook's own documented gap,
    §10). The retired per-batch `git status --porcelain` sample caught **any** unexpected modification of
    the shared checkout, by any mechanism — a strictly broader property than the guard's own, and one
    nothing else stands in front of. What confirmed isolation actually changes is not what needs
    watching, but *why the watch is now unambiguous*: with every dispatched role writing only inside its
    own worktree, no legitimate explanation is left for dirt in the shared checkout — under the
    round-barrier fallback a stray modification could still be another session's unfinished work; under
    confirmed isolation it can only be a violation. That argues for keeping the sample and running it
    MORE often, not for dropping it: it relocates into the critical section itself (below) and runs once
    per entry to that section — every return under continuous scheduling, once per batch under the
    fallback — rather than once per whole batch, with the identical handling the fallback path already
    uses (discard it when it duplicates what the returning Task's own branch already carries, escalate
    otherwise; never merge it in silently and never leave it sitting on the default branch). This is
    strictly more frequent, and therefore strictly more informative, than the per-batch sampling it
    replaces, never less — a relocation, not a narrowing.
  * **The critical section: shared-checkout check, then frontier recompute, then merge — serialized, one
    at a time, never overlapping with itself.** This is the only part of dispatch that stays serial once
    isolation is confirmed; the sub-sessions themselves do not (below). Before anything else, check the
    shared main checkout for unexpected modifications — `git status --porcelain` — the relocated sample
    described above, run on every entry to this section rather than once per batch, and handled exactly as
    the round-barrier fallback already handles it (discard/escalate, above). Then the frontier recompute
    proceeds, in two ordered steps, never the reverse, because Admissibility (below) now reads `blocked`
    as part of its own predicate —
    triggering the label's removal on "just became admissible" would check that predicate against the
    very label the removal is about to change: a bare-iid Task still carrying `blocked` could never clear
    it this way, since admissible requires the label already gone and the old wording only removed the
    label once admissible, with no error raised on the resulting deadlock. **First**, remove `blocked`
    (§3) from any Task whose **bare-iid** dependencies have all just closed — a criterion stated on the
    bare-iid half alone, never on the word "admissible" — but never for a Task whose `depends-on` names at
    least one opaque reference (§7): this recompute has no way to know whether that reference has actually
    been resolved, and removing the label there would be exactly the guess §3's hand-clear exists to
    prevent. **Second**, only once that label update is applied, (re-)check each Task's admissibility
    (below) for entry to the frontier, and re-check every Task this run parked at `status::awaiting-answer`
    for an answer (the mid-run re-check, below). Then merge what is mergeable (serially, dependency then
    iid order, "Merges are serial" below) — merging is part of this same one-at-a-time section, not a
    separate queue that could run alongside a second recompute. Two returning sub-sessions never recompute
    or merge at the same instant; each queues for this section in turn. Repeat until the frontier is
    empty. **What this section does NOT serialize:** a Task's own implementation/review/QA stage runs
    concurrently with every other in-flight Task's own stage, up to the parallelism cap — that concurrency
    is the entire point of removing the wait-for-the-whole-batch barrier; only the bookkeeping around it
    (label transitions, merges) stays single-threaded.
  * **Nothing else about the round loop changes.** The Architect stays the sole status authority — a
    returning sub-session never applies its own `status::*` transition, continuous scheduling only changes
    *when* the Architect applies it relative to other Tasks in flight, never *who* does. The parallelism
    cap (`project_params.md`, "Branching & concurrency") is honoured exactly as before: continuous
    scheduling fills a freed slot as soon as the critical section frees it, it never raises the cap itself.
* **The mid-run re-check.** The frontier recompute above gains one step: re-read every Task this run
  parked at `status::awaiting-answer` and admit any that has been answered (per the comment channel
  above) — remove `status::awaiting-answer`, restore the `status::*` its question comment named as
  `stage`, and let it re-enter the frontier from there. It runs at every recompute the critical section
  above performs: under continuous scheduling that is every time a sub-session returns (an answer is
  picked up at the very next recompute, never held behind a round that no longer exists); under the
  degraded round-barrier path it runs at the end of each round, and additionally the moment a dispatch
  slot frees while a round is still in flight — so an answer does not sit idle behind the round's slowest
  Task either way. Stated as a cost, not hidden: this is one tracker read per parked Task per
  recompute — the run is already re-reading Tasks on every transition (the invariant above), so the
  shape is not new. **A parked Task whose answer turns out to be new scope or a changed plan is NOT
  admitted by this step** — the run-ending cases above still govern it exactly as if the answer had
  arrived at any other point: in a single-item run this ends the run and returns to planning; within a
  multi-item run, that Task and its dependents stay held and are reported as not-run while the rest of
  the run continues, per the per-Task parking rule above.
* **Admissibility.** A Task is admissible when every **bare iid** named in its `depends-on:` field is
  **closed** and the Task does not carry `blocked`. For a Task whose `depends-on` names only bare iids
  this changes nothing observable — both legs derive from the same source — but for a Task naming at
  least one **opaque reference** (§7) the label is the only signal that can exist, so it becomes
  authoritative there: such a Task is never admissible while `blocked` is still on it, however its
  bare-iid dependencies read. `blocked` (§3) stays a derived, orthogonal marker for the bare-iid half —
  *derived* means mechanically computed from `depends-on` on the fixed rule of §3/§7 (added at creation
  when a named dependency is still open, removed by the close sweep or the critical section's own
  frontier recompute), never optional decoration and never set or left off at an acting role's discretion
  there. For the opaque half, §3 names the one legitimate exception to that same sentence: the
  Architect's hand-clear.
  The description field is authoritative for the bare-iid half; `blocked` is authoritative for the
  opaque half. The field's machine-readable form is fixed (§7): its first line is a comma-separated list
  of bare-iid and/or opaque tokens, or `depends-on: none` — free prose is allowed only on the lines that
  follow it. An unparseable or absent value is **HALT-and-ask**, never a guess (`manifesto.md` §3).
  **Admissibility is project-local by construction: this rule and the run that applies it never make a
  cross-project API call** — the opaque half is checked only by reading the label already on the Task,
  never by resolving the reference itself.
* **An overlapping resource surface is a dependency**, recorded with an explicit `depends-on` at
  planning time — but only where the overlap is genuine **run-time mutual exclusion**: a database, a
  fixed host port, a build cache, a licence server, a shared test tenant cannot both be held by two
  concurrent runs at once, so the answer is isolating one from the other (the recipe below). **A shared
  file or directory surface is not this kind of dependency.** Two Tasks touching the same file are not
  competing for exclusive use of anything — both changes land, and git merges them, usually unattended.
  The file's name is also a poor predictor of a real ordering edge in either direction: a shared file
  with no actual conflict gets serialized for nothing, while a real conflict spread across several files
  with no name in common produces no signal at all. What a shared file surface actually calls for is
  decided by the pre-run requirements consistency check below, never by the file's identity. The
  scheduler never infers a resource dependency of the genuine kind above — a gate does not plan — so an
  un-recorded overlap is a planning defect, and a run is entitled to assume the graph it was handed is
  complete. **A cycle in the graph HALTs before anything is dispatched.**
* **Parallel dispatch requires recorded isolation of every resource a concurrent run touches, worktree
  included** (§4). Where a project has not recorded it in `project_params.md` ("Branching &
  concurrency"), a multi-item run **degrades to serial silently** — parallelism is never assumed. **This
  precondition is CHECKED, not merely recorded (Task #356):** a line in `project_params.md` nobody reads
  back at dispatch time is not a confirmation — that gap is exactly what let a real incident through
  (`project_params.md` §3 named worktree isolation as this project's own concurrency model; nothing ever
  read that line back before the parallel dispatch that corrupted a live run). Before dispatching a Task
  that will run concurrently with another already in flight — a batch under the round-barrier fallback,
  or any overlapping dispatch under continuous scheduling (above) — the Architect confirms isolation is
  ACTUALLY in force for every item about to run concurrently — not assumed from the config value alone —
  per the mechanism below; an item it cannot confirm is dispatched alone, with nothing else in flight
  concurrently, never overlapping another whose isolation is unconfirmed.
  * **Mechanism: the `Agent` tool's `isolation: "worktree"` parameter**, when the harness in use supports
    it, is the primary way to satisfy this precondition — pass it on every dispatch that will run
    alongside another in the same parallel batch. It supersedes the harness-worktree caveat this bullet
    used to carry (below): the credential half of "no such moment to copy anything in" is **already
    solved** — a dispatched role resolves its own PAT via `git`, never a worktree-local copy
    (`field-notes.md` §7, "A role dispatched into a linked worktree needs no PAT file copied into it";
    `project_params.md` §3 records this project's own instance of it) — so a harness-created worktree with
    no pre-dispatch copying moment is no longer disqualifying for that credential.
  * **What a harness-created worktree still cannot carry in: the git-ignored local `agent_config.md`
    (`communication_language`, `manifesto.md` §0).** Unlike the PAT, this file has no `git`-resolvable
    fallback — nothing about it is derivable from the repository's own git state, so there is no
    equivalent trick to reach for. **The accepted, deliberate answer (Task #356): a role dispatched this
    way falls back to English for its user-facing text**, exactly as `manifesto.md` §0 already specifies
    for "file absent" generally — this is now a **named consequence of choosing `isolation: "worktree"`**,
    not an accident a project discovers later. A project unwilling to accept an English-only dispatched
    role does not use the harness-native mechanism for that role: it falls back to the manual recipe below
    instead, which keeps the pre-dispatch moment `agent_config.md` needs.
  * **Where the harness does not support `isolation: "worktree"` at all**, the manual recipe stands:
    whoever prepares the worktree creates it with `git worktree add` and copies in the git-ignored files a
    dispatched role reads **before** dispatching into it — the copied set is **the dispatched role's own
    credential** — `.claude/secrets/gitlab/<role>.pat`, or the shared `agent.pat` where the project runs
    the solo-mode identity shape (§9) — no longer strictly needed given the `git`-resolved fallback above,
    but still harmless to copy — **plus** the local agent config (`agent_config.md`, which this recipe's
    own pre-dispatch moment CAN still carry in, unlike the harness-native path above) — never the secrets
    directory wholesale: a directory copy hands every dispatched role every other role's authority, exactly
    what per-role identities (§9) exist to prevent.
  * **Confirming isolation, mechanically, before the batch:** either the dispatch call itself named
    `isolation: "worktree"` for every item in the batch (the harness's own contract is the confirmation),
    or, for the manual recipe, `git worktree list` names a distinct worktree for every item about to be
    dispatched. An item satisfying neither is not isolated — it does not enter this batch; see "the round
    loop" above for where this check sits relative to the frontier recompute. **`worktree-isolation-guard.cjs`**
    (§10 above) is the mechanical backstop behind this precondition, not a substitute for
    checking it here: it denies a dispatched execution role's own branch-mutating git command against the
    shared main checkout, so a role that ends up there anyway (this precondition skipped, or a harness
    that silently declined the parameter) still cannot reproduce the incident — but a run that never checks
    isolation at all still degrades every item to a slow, single-writer batch of one, needlessly, which is
    why the check belongs here and not only in the backstop.
  * Where a project's gate command is broader than a Task's own surface — a reactor-wide build,
    a full test suite — every item in a run contends for
    whatever that gate touches, including a Task that changed nothing near it; this is the common case,
    not an exotic one, and it is what turns a narrow rig limitation into a run-wide constraint. The number
    of sub-sessions in flight at once is a project parameter, recorded in `project_params.md`
    ("Branching & concurrency").
* **Recording a genuine shared resource's name (above) is not the same question as what to do with
  it — this is the recipe for the second question, and it is the "isolate it" recipe, not the "merge
  it" one below.** A project whose `project_params.md` names a resource that lives outside every
  worktree (a database, a rig started from a committed compose file, any other stateful service a
  concurrent run touches) still needs to provision it per run without colliding with another run or
  with the resource's own prior, possibly crashed, state. **Provisioning it is the dispatched role's own
  step, run from inside its worktree** — never a precondition the Architect pre-satisfies once from the
  main checkout, which only re-creates the single-shared-instance collision this section exists to
  avoid. Three parts, each stack-neutral:
  1. **Name the per-run instance from the run, not from the checkout.** Derive it from the dispatching
     Task's iid (e.g. a resource/container/database name embedding `task-<iid>`) so two concurrent runs
     can never address the same instance, and the instance's owner is legible from its own name alone.
  2. **Resolve the main checkout explicitly — the silent failure mode.** A tool that derives its own
     scope from the current directory's name, rather than being told it, resolves inside a worktree to
     the **worktree's** name, not the repository's — it then addresses a scope that does not exist,
     silently, while whatever it was actually meant to reach sits under the main checkout's name instead
     (the measured case: docker compose names its project after the directory holding the compose file
     it walks up to find, unless told otherwise). `git rev-parse --git-common-dir` (identical from every
     worktree) resolves the shared **`.git` directory itself**, not the checkout's working-tree root —
     verified empirically (from a worktree, it prints the main checkout's `.git`, e.g.
     `/repo/.git`, never `/repo`). Handing that raw path to a tool that expects a directory to walk (e.g.
     `docker compose --project-directory`) points it at `.git`, where no compose file exists, silently
     reintroducing the very failure mode this bullet exists to close. Take the parent of that path
     instead — `dirname "$(git rev-parse --git-common-dir)"` — and pass THAT explicitly to the tool;
     never the raw `--git-common-dir` output. This assumes `.git` is an ordinary subdirectory of the
     checkout root — true for a plain worktree-isolated checkout like this project's own
     (`project_params.md` §3) — and not itself a `.git` **file** (as inside a submodule) or a bare /
     `--separate-git-dir` layout, where the repository has no fixed on-disk relationship to a working
     tree and this derivation does not apply.
  3. **Make provisioning idempotent, deliberately.** An instance left over from a crashed prior run is
     dropped and recreated, never reused and never treated as an error: reusing it reintroduces exactly
     the shared, possibly mid-reset state the per-run naming above exists to prevent, and failing loudly
     on "already exists" would require a human to clean up before every next run, defeating the point of
     unattended parallel dispatch.

  PostgreSQL and docker compose are the measured example this recipe was harvested from, not the
  contract — the recipe itself names no stack, and a project records its own instantiation of it (the
  actual command, the actual resource kind) in its own `project_params.md`, not here.
* **Merging a content-overlap surface (a shared file) is a different recipe from the one above, not a
  variant of it.** Two Tasks editing the same file are never isolated from each other the way step 1-3
  above isolates a database instance — both are dispatched, both land, and git combines them at the
  point the run already merges everything anyway (below, "Merges are serial"). There is nothing to
  provision and nothing to name per run for a file: doing so would only serialize work git would have
  combined unattended. What a shared file surface actually needs is decided once, before either Task is
  dispatched, by the pre-run requirements consistency check next — never by isolating the file itself.
* **Pre-run requirements consistency check — read before the first dispatch of a run, not inferred from
  a file name.** When a run covers more than one Task, the Architect reads their descriptions — never
  their code, which does not exist yet — against each other once, before dispatching any of them. This
  is cheap by construction: the requirements are already written down, and the right moment to catch a
  collision is while the graph is still being decided, not after implementation has produced something
  to diff. It replaces a shared file as the signal (above): two Tasks that share no file at all can
  still require contradictory or mutually-annulling outcomes, and two Tasks that touch every line of the
  same file can be entirely independent in what they require. There are exactly three outcomes, and they
  are not interchangeable:
  1. **The requirements contradict each other** — this is not a dependency at all, it is a **planning
     defect**. Recording an ordering edge would only hide the contradiction behind a merge order and let
     both Tasks proceed as if it did not exist; the fix is to rewrite one Task's requirements before
     either is dispatched.
  2. **One Task's result annuls or supersedes the other's** (one Task's output would be silently undone
     or made meaningless by the other landing after it) — this is a real ordering edge, but the reason
     is what each Task does, never a file they happen to share. Record an explicit `depends-on` and
     dispatch in strict order.
  3. **No semantic overlap** — dispatch both in parallel. Whatever files they happen to share are git's
     problem to merge (above), not the graph's.
* **What catches a silently wrong merge where no executable gate exists.** Outcome 3 above, or an
  ordinary git merge of two Tasks whose requirements never collided at all, can still land wrong without
  anything failing loudly: most of what a project like this one merges is prose, configuration or
  instruction text, with no compiler and no test able to indict a bad combination of two clean edits.
  `depends-on` cannot catch this either — it orders two Tasks against each other, it never verifies what
  either one actually produced. The catch for this failure mode is a **mechanical document-versus-reality
  check**: a script that reads the merged artifact's current, real state and compares it against what
  the documentation claims about it, run as its own gate rather than assumed from "the merge was clean".
  A project builds one of these per surface once that surface is identified as prone to this failure;
  it is not a byproduct of dependency tracking, and narrowing the resource-dependency rule above to
  genuine mutual exclusion, without building this, trades a known, budgeted cost (serializing on a
  file name) for an unmeasured one (a silently wrong prose or configuration merge nothing catches).
* **Parking is per Task**, distinct from the run-level suspension above: a parked Task suspends itself
  and its dependents while the rest of the run continues.
* **Merges are serial**, in dependency order and then iid order; after each merge, re-check the next
  MR's pipeline and mergeability against the moved target branch. A merge conflict parks that Task — the
  Architect does not resolve it (`architect/SKILL.md` §1) — and the run continues with the rest.
* **Nothing is silently dropped.** A Task whose dependencies never close within the run is reported as
  *not run*, by iid, with the dependency that held it. The rework cap above stays per Task, unchanged.
* **Follow-ups are reported once, at run end.** Every follow-up created during the run — via §7's
  direct-creation path, whichever Task or park produced it — is listed together, by iid and a one-line
  subject, as part of the run's closing report: one place to look, rather than a notification per item.
* **Durable run state.** The graph, the current round and each Task's stage are written to a git-ignored
  scratch file under `temp_md/`, re-read after any compaction — this reinforces, and does not replace,
  "re-read the Task on every transition" above; the tracker stays the source of truth
  (`field-notes.md` §9).
* **Notification duty scales, it does not multiply.** One push when the run ends, and one per park —
  never one per merged Task; each still fires as the turn's final action, per the notification-duty rule
  above.

## 12. Release & Versioning Checklist **(referenced by number — keep)**

* **The Architect owns releases** and flags a release-worthy state **proactively**. The cut itself is the
  user's call.
* **Driving the checklist.** The steps below can be run by hand, one at a time, or driven end-to-end by
  the **`/release-turnkey vX.Y.Z`** command (`.claude/commands/release-turnkey.md`) — the fourth human
  gate of the orchestrated-dispatch contract (§11, `architect/SKILL.md` §6-§7). It runs the named
  milestone's still-open work to completion first (phase 1, the milestone-wide run named in §11 above),
  then this checklist, unabbreviated, as phase 2 — but only when phase 1 finishes with nothing parked,
  nothing not-run, and no unresolved follow-up; any of those instead stops the command before this
  checklist starts at all, cutting nothing. Its argument names an **open** milestone by shape (a version
  string, never a bare iid) — one that does not exist, or is already closed, is a HALT: this command
  never creates, reopens, or guesses at a milestone on its own initiative.
* **Version single-sourcing:** the version lives in exactly one place, recorded in `project_params.md`
  ("Release & versioning"), together with any publish/deploy steps and the project's SemVer policy. A
  version string copied into a second file is stale the moment the next tag is cut.
* **Milestones track releases.** A milestone is named `v<X.Y.Z>`, matching the release tag, and is
  always **project-level** — never group-level: release cycles are per-project and a group-level
  milestone would collide version numbers across sibling projects. Semantics is "shipped in
  `v<X.Y.Z>`", and the source of truth is git, not dates or intentions: a Task carries the milestone of
  the release whose MR merged it; an Issue carries the milestone of the release that closed it (the
  release of its last Task). An item with no merged MR — a pure tracker chore — carries no milestone.
  **Mid-cycle assignment is a plan hypothesis, never a shipped fact.** §7 makes the **field** mandatory
  at creation time: the upcoming milestone MAY be created ahead of the cut (a best-guess next version,
  renamed at the cut if the actual bump differs — renaming preserves every assignment already made), and
  every newly created item is assigned **that milestone** or explicitly `none`, so the tracker reads by
  version mid-cycle. **Already-open Tasks/Issues MAY likewise be assigned the upcoming milestone at any
  moment** — that is the same plan hypothesis as a newly created item's, reconciled at the cut by step 8 below
  exactly the same way. That hypothesis is never a substitute for step 8 below: git truth is established
  only at the cut, by the release-checklist's reconciliation sweep, which corrects the hypothesis in both
  directions — adding what shipped and undoing what didn't. Milestone create/rename/close/assign is
  Architect-only, the same authority family as `status::*` (§3).
* **Release-branch hardening — what a project records, not what this file decides for it.** Once cut,
  the release branch is not a same-day branch (§4): it stays open, receiving `kind::bug` fix branches
  (§6's Draft-MR exception), and its own pipeline re-runs the expensive tier (§5) on every such merge
  until it is green. Two platform-enforced rubrics follow from "let the platform enforce what it can"
  (§6) and are recorded here rather than re-argued: **the release MR's own merge is blocked by the host
  wherever the host can do that** — the same mechanism §6 already asks a project to turn on for a
  task-branch MR, applied to the release MR instead of assumed away because it is the last one; and
  **the publish/deploy step (step 10 below) is wired to depend on the expensive tier's own jobs
  succeeding**, so nothing ships on a red result even if the first rubric were somehow bypassed. This
  second rubric presupposes the expensive tier's own jobs actually exist on whichever pipeline performs
  publish/deploy — a `needs:` naming a job that pipeline never creates has nothing to attach to. Both,
  plus whether the release tag pattern is a **protected** ref (so an execution identity cannot cut a
  release on its own), are recorded in `project_params.md` the same way §6's other platform-enforced legs
  already are — **enforced**, **not enforceable here**, or **deliberately off** — never left implicit.
* **Who pushes to the release branch.** A release branch can be protected above the identities its own
  execution roles hold — the same fact `project_params.md` records for its push/merge access levels,
  alongside the tag-protection fact just above. Where that is so, a role dispatched for a checklist step
  that commits on the release branch (steps 2, 3, 4 and 9 below) commits its work and returns; it does
  not push, and it is told so before it starts rather than discovering it against a rejected push.
  **The Architect performs the push to the release branch** in that case — the same authority already
  dispatching this checklist. Where a project's release branch carries no such protection, this bullet is
  inert and every role pushes its own commits as usual (§4-§5).
* **Checklist, in order:**
  1. cut branch `chore/release-v<X.Y.Z>` from the default branch — **Architect**
  2. actualize the README and every version-referencing document — and re-check the merge-gate
     enforcement states recorded in `project_params.md` ("Merge strategy") against what the host
     actually answers (§6), via the `project_settings_get` MCP tool where the project's own tool family
     provides one (Architect-only; see `docs/mcp-gitlab.md` "Operations — reference index")
  3. set the single-source version to `X.Y.Z` — dispatched to **DevOps** (skip where there is no
     version file to set)
  4. run the release-verification recipe at the target version — **DevOps** reports the proof (§5)
  5. the release branch's own pipeline runs the expensive tier (§5) — this is a **discovery, not a
     confirmation**, so the branch is cut (step 1) with enough lead time to absorb what it finds. Read a
     red result and file each finding as an ordinary `kind::bug` Task, per §7's "found outside an active
     Task run" path; triage every one into exactly one of:
     * **fix now** — assigned this release's milestone, on a branch cut from the release branch (§4's
       exception) and merged back into it once its own MR is green;
     * **accept for now** — filed the same way, **and** recorded in the check's own baseline /
       known-issues set, so the gate still fails on anything not already in that set. This is never
       "merge past a red pipeline" — it is an explicit, reviewable act that leaves a tracker item behind,
       and closing the Task removes the baseline entry. It is available only to a check whose finding
       names its own address (§5); a failing end-to-end test has no honest baseline of this kind — the
       only way to defer one is disabling it, a visibly different and much worse act, and it must be
       marked as such, with the Task that justifies it referenced at the disable site;
     * **defer to a later release** — next milestone, or none.
     Re-run the release branch's pipeline after every such merge; this step is not done while it is red —
     the release MR (step 6) does not open on a red release branch.
  6. open the MR and merge it to the default branch — **Architect**
  7. tag `v<X.Y.Z>` — **Architect**
  8. create the milestone `v<X.Y.Z>` — or rename the best-guess pre-created one, which preserves its
     existing assignments — then **reconcile** it against git truth, in both directions: sweep-assign it
     to every Task whose MR merged since the previous tag and every Issue whose last Task shipped in
     this release (see the milestone bullet above), **and** sweep off every item that was assigned it
     mid-cycle but did not ship in this release — remove it outright, or move it to the next milestone
     if the item is still open and carried over. **The sweep is confirmed mechanically, not by
     recollection**: an incomplete milestone reads exactly like a complete one, and step 9 below trusts
     whatever this step leaves behind — so run the `tooling/` layer's reconciliation script (vendored to
     `.claude/tooling/milestone-reconcile.sh`) against the milestone title and the previous tag before
     closing it. It derives git truth from the GitLab merge-request API, not from merge-commit subject
     lines: it enumerates the project's merged MRs targeting the default branch **and** the release branch
     this release was cut on (step 1) — validating the shape of every paginated page it reads, and
     following GitLab's own pagination header rather than guessing "end of results" from an empty page —
     and decides range membership by commit ancestry of each MR's
     actual landing commit (its `merge_commit_sha`, or `squash_commit_sha` where the project squashed)
     against the previous tag and the release ref — a mechanism that holds under any merge strategy a
     project uses (merge commit, squash, or fast-forward; see §6), unlike scanning for merge commits
     themselves. **The release-branch enumeration exists because step 5's "fix now" path lands a Task's MR
     on the release branch, never the default branch:** a script that only looked at the default branch
     would misreport every such Task as "milestoned but not merged" — a guaranteed false positive on the
     checklist's own prescribed path, on every release that fixed anything, not an edge case; the release
     branch it enumerates defaults to `chore/release-<milestone>` (§4's pattern) and is itself a parameter,
     overridden in `project_params.md` the same way the two branch-pattern regexes below are. Each in-range
     MR from either enumeration is sorted into exactly one of three buckets by its source branch alone —
     there is no description-text fallback, since a description routinely names other Tasks in prose or an
     unrelated section number that only looks like one: **attributed** (the `task/<iid>-<slug>` pattern of
     §4 matched — its Task iid is compared against milestone truth below), **excluded** (a non-task branch
     pattern matched instead — default the release branch of §4, `chore/release-v<X.Y.Z>`; both patterns
     are parameters, overridden in `project_params.md` on a project that names branches differently — these
     carry no Task and no milestone by design and never block, but are counted and listed so a Task MR on a
     misnamed branch can never vanish into the same hole), or **unattributable** (neither pattern matched,
     or the landing commit itself could not be pinned down with confidence — reported, never silently
     dropped from the comparison). It prints four lists — **merged but unmilestoned** (an attributed Task
     that shipped but is missing the milestone: the exact failure mode this step exists to catch),
     **milestoned but not merged** (a mid-cycle plan hypothesis, workflow.md §12, that carries the milestone
     with no matching landing commit in range), **unattributable** as defined above, and a fourth,
     **never-blocking** list, **no-diff decisions** (below) — exiting non-zero while any of the first three
     is non-empty (the excluded count/list, and the no-diff-decisions list, are reported alongside but
     never block).
     **A Task can correctly land in "milestoned but not merged" with nothing to fix at all: it shipped a
     decision instead of a diff** (a real Task with a real result — investigated, concluded, and correctly
     wrote no code — e.g. a hypothesis tested against the live instance and disproved, confirming other
     work already in place; its branch is deleted and its MR never merged, exactly as a genuine
     reconciliation failure would look on the surface). The oracle that tells the two apart is never the
     branch, which proves nothing once deleted — it is the Task's own **finalized execution report**
     (`core/task-close.md`'s `outcome` field): every iid in the raw "milestoned but not merged" diff is
     classified against its own report by four rules, applied in this order — (1) `code.commits > 0` with
     no matching merge always blocks (a genuine miss, stronger than checking nothing); (2) `code.commits ==
     0` with an `outcome` recorded does NOT block, and is printed in the fourth, non-blocking **no-diff
     decisions** list instead; (3) `code.commits == 0` with no `outcome` recorded blocks (a no-diff Task
     that never recorded why); (4) `outcome: absorbed` additionally requires the named absorbing iid to
     itself be a merged landing commit in this SAME range — verified mechanically, never taken on the
     claim alone, since it is the one outcome value that asserts something about another Task's own work;
     unverified, it still blocks. A Task that was simply decided against, rather than investigated to a
     conclusion, never reaches this classification at all: its milestone is removed and it never appears in
     git truth to begin with — the existing "decided not to do" mechanism, not duplicated here. Step 8 is
     not done while any of the first three lists is non-empty, unless every remaining entry is explicitly
     justified (e.g. a Task closed with no MR at all, which correctly carries no milestone and so never
     appears in git truth to begin with). Then close the milestone — **Architect**
  9. write release notes for `v<X.Y.Z>`. Source is the version milestone's closed items as reconciled
     by step 8 — the complete and exact content of the release, by construction **once step 8's blocking
     lists are confirmed empty (or every remaining entry explicitly justified) — never on an unreconciled
     milestone, which is a guess wearing the shape of a source of truth**; no commit-log mining,
     no memory. **A Task that shipped a decision instead of a diff is included the same as any other
     reconciled item — step 8's own no-diff-decisions list is where this step reads WHICH Tasks those
     are and why (`outcome`, `core/task-close.md`), never re-derived here from an empty commit range: the
     knowledge already exists at that Task's own close, the same "collect, never re-derive" discipline
     this step already applies to the adoption-notes channel below.** Assembly is dispatched to
     **Tech-Writer**: one line per shipped item, rewritten for the
     reader (what changes for a consumer, never a raw copy of a tracker title), grouped by the project's
     own layer/module structure, internal housekeeping (self-maintenance chores) collapsed into a single
     line or omitted, no tracker iid links (the items are internal to this tracker); the SemVer bump and
     its one-line rationale lead the text. The **Architect** reviews the draft and records it as the
     platform's Release object on the tag, where the host has one — in the order above, once step 7's
     tag already exists. **Where the host has none, the annotated tag message is the only channel, and
     the order above does not hold for that case:** assembly and review happen before step 7 instead, so
     the reviewed text is what `git tag -a` is created with — never appended to an already-created tag
     afterward, since rewriting a pushed tag needs a force-push, which is not a step of this checklist
     to take without the explicit authorization `AGENTS.md` §7 requires.

     **A project publishing to more than one host orders the whole release by its strictest channel,
     never per channel.** Where at least one channel mints its Release from the annotated tag message (the
     case just above) and at least one other channel has a genuine Release object, assembly and review
     still happen before step 7, for every channel alike — the tag-message channel's own text is what the
     genuine-Release-object channel also receives once step 7's tag exists. The reason is the same one
     that drives the single-channel case: the tag message is write-once for this checklist's purposes, and
     the checklist forbids the force-push that would let it be corrected afterward. There is no version of
     this where a project assembles or reviews the notes twice, once per channel.

     **The same step also settles a project's adoption-notes channel, where it keeps one — a second,
     narrower artifact, never a rename of the first.** Such a channel is one file per release, named for
     its tag (e.g. `v<X.Y.Z>.md`), inside whatever directory the project designates for the purpose
     (recorded in `project_params.md`), holding one entry per shipped item that gives a consumer
     something to actively decide — a value to set, a hook to fill in, a default that changed under
     them — never a restatement of what merely changed. **Where the decision an entry describes can only
     be acted on by running something, the entry carries that command itself, verbatim and ready to
     run — never a description of it:** an entry that says a new capability is available and leaves the
     reader to reconstruct the invocation has not been written, it has been announced. Where a project
     keeps one, walk the same reconciled milestone's closed Tasks and read each one's closing report
     (`task-close.md`) for its recorded adoption-entry answer — **a consumer that vendors the `tooling`
     layer reads it back through `report_get`'s own `adoptionEntryText` field** (`task-close.md`'s
     Adoption-Entry Recording section; #346 closed the gap where `report_finalize` wrote this answer on
     every close but no tool could read it back): a Task that introduced a consumer-facing
     knob records, at its own close, either the entry text already drafted in the project's own fixed
     shape for such entries, or an explicit "no entry needed" with its reason. This step **collects**
     those recorded answers; it never authors an entry from the diff or the milestone list itself — the
     knowledge belongs to the Task that shipped the knob, not to whoever runs this checklist, and
     re-deriving it here would be archaeology, not collection. Where at least one collected entry is
     non-empty, create (or extend)
     this release's file from them; where none is, the file stays absent — a missing file is the normal,
     majority case for most releases, not a gap to explain away. No CI job needs to assert that a release
     has such a file: a missing one is legitimate and common, so a presence-only check would just be
     noise that gets disabled; this numbered step is the enforcement a project that keeps the channel
     accepts instead.
     **Keep the two artifacts distinguishable in the text, never merge them back into one:** release
     notes are prose written for a human reader about what changed — one line per shipped item, grouped
     for readability, no action implied. An adoption entry is a decision a consumer must make, written to
     be read equally by a human and by an agent, with an explicit consequence stated for ignoring it.
     Assembly of both is the same **Tech-Writer** dispatch, from the same reconciled milestone, in the
     same pass; review of both is the **Architect's**, before either is published, on the same release
     branch as the rest of this checklist's work. A project that keeps no such channel skips this
     paragraph entirely, same as any other step this checklist names that does not apply
     (`workflow_overrides.md` §12).
  10. publish/deploy, per `project_params.md` — the expensive-tier dependency named above ("Release-branch
      hardening") gates this step
* Steps that do not apply to the project (no version file, nothing to build, nothing to publish, no
  milestones in use) are recorded as such in `workflow_overrides.md` §12 — skipped silently, they turn
  into an unmeasurable checklist nobody follows.
