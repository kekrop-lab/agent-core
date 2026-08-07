<!-- VENDORED from agent-core@v1.9.0 — do not edit here; open a task in agent-core -->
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

* **Issue** — a large step / boxed feature. Carries `issue::<...>`, `kind::<...>`, `repo::<...>`.
* **Task** — an executable slice of an Issue, parented to it. A Task is the unit an agent is
  dispatched on, and the unit that owns a branch (§4) and a merge request (§6).
* **The label vocabulary** is fixed and mechanical — the roles' behavior depends on the exact
  spellings. The `tooling` layer's `provision-tracker.sh` creates it:
  * `kind::<...>` — what kind of work item this is (e.g. `chore`, `constraint`, and whatever else the
    project provisions).
  * `issue::<...>` — the Issue-level classifiers (e.g. `backlog`, `planned`, `resolved`).
  * `module::<...>` — one per module of the codebase; created organically as modules appear. **An agent
    MUST NOT invent one** — the Architect creates it, after asking the user (§3). What a module is, and
    what each module's Active/Frozen state means for review, is `module-lifecycle.md` §1-§2; a project
    with no modules disables that model in one line and carries no `module::*` label at all.
  * `repo::<...>` — group-level repository marker, shared across the projects in the group. Deliberately
    **not** provisioned per project: creating a project-level copy would shadow the shared group label.
  * `status::<...>` — the lifecycle, §3.
  * `handoff::done`, `review::approved`, `qa::passed`, `blocked` — the signalling labels, §3/§6.
* **Which of those the project actually carries** — the exact `kind::*`/`issue::*`/`status::*` spellings
  in use, and any label the project omits or adds — is recorded in `project_params.md`
  ("Label vocabulary"). Renaming any label above means auditing every reference to it in `.claude/`.

## 3. Status Lifecycle, Ownership & Handoff **(referenced by number — keep)**

**Ownership.** The **Architect** is the ONLY role that creates / deletes / re-parents / re-prioritizes
Issues and Tasks, creates labels, creates branches from Tasks, and **changes any `status::*`**. Every
execution role (Coder, QA, DevOps, Reviewer, Runner, Tech-Writer) is read-only on the tracker with
exactly one carve-out: adding `handoff::done` to its own Task.

**Status lifecycle** — the default stages a Task traverses, in order. These are the states
`provision-tracker.sh` creates; a project that uses a different set records it in `project_params.md`
("Label vocabulary"), and a project that routes Tasks through them differently records that in
`workflow_overrides.md` §3.

| `status::*` | Meaning | Who advances it |
|---|---|---|
| `status::backlog` | accepted, not started | Architect |
| `status::planning` | design being agreed with the user | Architect |
| `status::impl` | dispatched to an execution role | Architect |
| `status::tests` | tests being written for the implemented slice | Architect |
| `status::review` | in the Reviewer's hands, MR open | Architect |
| `status::verify` | in QA's hands | Architect |
| `status::awaiting-answer` | parked on a question for the user | Architect |

* **Closing is a *state* of the work item, not a label.** A finished Task is closed in the tracker; the
  lifecycle above deliberately has no `status::done`/`status::closed`. (Some instances auto-create such
  a label anyway — if the project genuinely uses one, it is recorded in `project_params.md`.)
* `status::awaiting-answer` is **load-bearing**: the portable layer parks Tasks there on an escalation
  and on a rework-cap breach (§11). Do not drop it.
* `blocked` is an orthogonal visual marker, added and removed while a Task waits on a dependency; the
  authoritative source stays the `depends-on` line in the description.
* A stage the project never uses (e.g. `status::verify` where QA is not dispatched) is *available*, not
  part of the route — do not send a Task through it without an explicit Architect decision.

**Handoff (`handoff::done`).** An execution role signals a finished step by **ADDING** `handoff::done`
to its own Task — never removing it, never touching any other label. The set of Tasks carrying it is
the Architect's inbox. Acting on a handoff is a **single coupled action**: verify the work, then
**remove `handoff::done` AND advance `status::*` together** — never one without the other, or the Task
is left inconsistent.

**Label mutation mechanic (CRITICAL — additive/subtractive only).** Always mutate labels with
`add_labels` / `remove_labels` (`<project-id>` from `project_params.md`):

```sh
# execution role, signalling a handoff (additive only):
glab issue update <iid> --label "handoff::done"

# Architect, acting on a handoff (one call = the coupled action):
glab api --method PUT projects/<project-id>/issues/<iid> \
  -f "remove_labels=handoff::done,status::<from>" -f "add_labels=status::<to>"
```

NEVER use a full-set replacement — `-f "labels=..."`, a `PUT` carrying a whole `labels` field, or a
GraphQL mutation setting `labelIds` wholesale. It silently clobbers every `module::*` and `status::*`
label already on the item.

## 4. Branch per Task

* One Task = one branch, named **`task/<iid>-<slug>`**, cut from the repository's default branch by the
  Architect. A release uses **`chore/release-v<X.Y.Z>`** instead (§12). A project that names branches
  differently records the pattern in `project_params.md` ("Branching & concurrency").
* An execution role works **only** on its own Task's branch — never on the default branch, never on
  another Task's branch.
* **Concurrency.** Two repo-writing sessions sharing one working copy will clobber each other
  (`field-notes.md` §7). The default is therefore to **serialize dispatches** — one execution
  sub-session at a time, sharing the single working copy; a project that runs them in parallel MUST
  isolate each with its own git worktree and record that in `project_params.md`.
* Either way, `field-notes.md` §7's shared-`.git/config` traps apply in full: never `git config
  user.*`, never `git remote set-url`. Identity and the push credential go inline, per invocation.

## 5. Commit Discipline & Proof of Work **(referenced by number — keep)**

* The two-tier quality gate of `manifesto.md` §7 applies: the **cheap leg** (compiler/lint clean) runs
  before **every** commit; the **expensive leg** (full static analysis / IDE inspection) runs at the
  merge, freeze and release checkpoints — the freeze one being an entry criterion of
  `module-lifecycle.md` §3, not an optional extra.
* **The gate commands themselves are project facts** — the exact command, its clean-success signature,
  the known-noise list — and live in `project_params.md` ("Quality gate commands"). A project whose gate
  has a different *shape* (no compiler at all, a leg scoped to part of the tree) records that deviation
  in `workflow_overrides.md` §5. **Do not invent a gate command**: asserting a gate that does not run is
  worse than admitting there is none.
* **Escalate on warnings — do NOT auto-commit.** Any warning: STOP, list them, hand the decision to the
  user (`manifesto.md` §7). Never suppress a warning to make the gate pass.
* **Proof of work.** When a role reports a step complete it MUST report evidence, never "it works". The
  portable minimum is: the **gate command run and its result line**, the **MR iid**, and the **pipeline
  id and its status**. A project that demands more (an artifact version, a coverage line) records it in
  `project_params.md`.
* Commit messages are English (`manifesto.md` §0), one logical change per commit. On a failed commit or
  rejected push: STOP and report — never bypass a hook, never force-push without explicit permission.

## 6. Merge Requests & the Merge Gate **(referenced by number — keep)**

* **Draft MR on handoff.** An implementation step is not handed off until the branch is pushed and a
  **Draft** merge request from the task branch to the **default branch** exists. The implementing role
  creates it (`glab mr create --draft`) and is its author. The MR is where the Reviewer and QA work.
* **Reference the Task as plain `#<iid>`** in the MR description — never `Closes #<iid>` / `Fixes` /
  `Resolves`. A closing keyword auto-closes the Task the instant the MR merges, before the orderly close
  procedure can run.
* **GitLab-native review and verify.** Review findings and QA bug reports are **inline discussion
  threads** on the MR — there is no report file. QA additionally commits a **red test** per encodable
  bug; the red pipeline is the intended block.
* **Resolution authority.** Only the author of a thread resolves it, and only after verifying the fix.
  The implementing role replies in threads, never resolves them. An unresolved thread = an open finding.
* **Sign-off labels (on the MR, not the Task):** the Reviewer adds `review::approved`; QA adds
  `qa::passed`.
* **Merge gate — ALL of:** green MR pipeline **+** `review::approved` (when the route includes review)
  **+** `qa::passed` (when the route includes a QA verify pass) **+** zero unresolved threads. The MR is
  marked **ready** (un-Draft) only at merge time. Marking ready and merging are the **Architect's**
  actions — no execution role does either.
* **Let the platform enforce what it can.** Wherever the hosting platform can block a merge on a leg of
  that gate by configuration — a passing pipeline, every discussion thread resolved — **turn it on**: a
  leg left to a human remembering to look is the unmeasurable gate §5 warns about, one layer up. Every
  leg therefore ends in one of three states, and all three are recorded in `project_params.md`
  ("Merge strategy"): host-**enforced**; **not enforceable** there, hence checked by hand; or
  **deliberately off** though the host could — legitimate, but only with its reason written next to it.
  The **Architect** fills those states in when `project_params.md` is first written and re-checks them
  against what the host answers at §12's actualization step (step 2) — a recorded "on" that someone has
  since switched off is worse than no record: the gate reads as enforced while nothing enforces it.
* **Merge strategy** (merge commit vs. squash, and whether the source branch is deleted on merge) is a
  project fact: `project_params.md` ("Merge strategy"). It changes the cleanup steps — see
  `field-notes.md` §5, and note that this GitLab CE requires an explicit `sha=` on the merge call.

## 7. Scratch Files & the Creation Gate **(referenced by number — keep)**

* Issues, Tasks and labels are **never created directly**. The Architect stages them in a `temp_md/`
  scratch file (names + parent + `depends-on` + intended status) and creates them in the tracker **only
  after an explicit user command**; the scratch file is deleted once creation is confirmed.
* `temp_md/` MUST be git-ignored, together with `.claude/agent_config.md` (machine-local) and
  `.claude/secrets/` (tokens — §9). Nothing under those paths is ever committed. Verify this **before**
  the first `git add .claude`.

## 8. Durable Documentation **(referenced by number — keep)**

* Durable decisions and constraints are recorded in `docs/` and `README.md` — compact files, soft cap
  ~500 lines — never left to rot inside a closed Task or a chat transcript.
* **The document set of record** — which documents an Architect must read before planning, and which
  role owns each — is a project fact, recorded in `project_params.md` ("Document set of record"). The
  portable layer deliberately names no `architecture.md`/`flow.md`: not every project has one.
* Four documents are part of that set in **every** project, by construction: `.claude/AGENTS.md`
  (Parts 1-3, always loaded), this file, `.claude/workflow_overrides.md` and
  `.claude/project_params.md`.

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
  mechanic here (fail-stop, additive-only labels, Draft MR on handoff) applies unchanged.

Pick per-role when the project can carry six GitLab seats and wants role-level attribution; pick solo
when it can't. Both are legitimate, permanent choices — neither is a bootstrap default to graduate out
of. Which one this project uses is recorded in `project_params.md`.

**Provisioning and RBAC.** One GitLab user per role you actually dispatch (per-role mode) or one shared
user (solo mode); one personal access token per user, scopes `api` + `write_repository`, saved to its PAT
file with a trailing newline and nothing else. The project role each user needs, and the token
expiry/rotation policy, are recorded in `project_params.md`. **`.claude/secrets/` MUST be git-ignored**
before the first `git add .claude`, or the tokens are committed into the repository (§7).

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
* Those three are wired into `.claude/settings.json` by `bootstrap.sh` when the `tooling` layer is
  selected. Any **project-specific** hook beyond them is recorded in `project_params.md`
  ("Project-specific hooks"), including what it blocks.

## 11. Orchestrated Dispatch (sub-session pipeline) **(referenced by number — keep)**

The binding contract for dispatching execution roles into fresh sub-sessions. Dispatch is an **option**;
the manual `/clear`-per-role flow stays valid.

* **Human gates.** Dispatch is authorized by the **`/dispatch`** slash command and the final close by
  **`/close`** — see `.claude/commands/dispatch.md` and `.claude/commands/close.md` for exactly what each
  authorizes. Before `/dispatch`: plan and agree the plan (`manifesto.md` §1 default mode). The Architect
  never self-closes a Task.
* **Mechanic.** One role per sub-session, spawned **fresh and non-inheriting** via the `Agent` tool with
  `subagent_type:"<role>"` (`coder` | `qa` | `devops` | `reviewer` | `runner` | `tech-writer`).
  Inheritance is forbidden, so an execution role never drags in the Architect's context. The agent-def at
  `.claude/agents/<role>.md` pins that role's model, tool allowlist and the role-load/auth boilerplate; an
  optional model override may be passed per dispatch. **Blocking by default:** spawn, wait for the final
  message, then drive the next `status::*` transition.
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
* **Rework cap = 3 rounds** per loop (Coder↔Reviewer, Coder↔QA). On exceeding it, do NOT keep looping:
  park at `status::awaiting-answer` and escalate to the user. A project that sets a different cap records
  it in `workflow_overrides.md` §11.
* **Escalation.** A sub-session that hits an ambiguity STOPS, mutates nothing on the tracker, and returns
  its question. The Architect parks the Task and surfaces the question.
* **Routing.** By default every one of the six execution roles is dispatchable. A project that does not
  dispatch a role at all, or that binds a role to a particular `stack/<name>/` layer, records that in
  `workflow_overrides.md` §11 — and note that a role not dispatched still needs an explicit
  `project_patterns.md` stub saying so, or its own fail-stop halts it.

## 12. Release & Versioning Checklist **(referenced by number — keep)**

* **The Architect owns releases** and flags a release-worthy state **proactively**. The cut itself is the
  user's call.
* **Version single-sourcing:** the version lives in exactly one place, recorded in `project_params.md`
  ("Release & versioning"), together with any publish/deploy steps and the project's SemVer policy. A
  version string copied into a second file is stale the moment the next tag is cut.
* **Checklist, in order:**
  1. cut branch `chore/release-v<X.Y.Z>` from the default branch — **Architect**
  2. actualize the README and every version-referencing document — and re-check the merge-gate
     enforcement states recorded in `project_params.md` ("Merge strategy") against what the host
     actually answers (§6)
  3. set the single-source version to `X.Y.Z` — dispatched to **DevOps** (skip where there is no
     version file to set)
  4. run the release-verification recipe at the target version — **DevOps** reports the proof (§5)
  5. open the MR and merge it to the default branch — **Architect**
  6. tag `v<X.Y.Z>` — **Architect**
  7. write release notes for `v<X.Y.Z>` (what changed, and which layer(s)/module(s) it touched) and
     record them alongside the tag — **Architect**
  8. publish/deploy, per `project_params.md`
* Steps that do not apply to the project (no version file, nothing to build, nothing to publish) are
  recorded as such in `workflow_overrides.md` §12 — skipped silently, they turn into an unmeasurable
  checklist nobody follows.
