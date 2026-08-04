<!-- VENDORED from agent-core@v1.6.0 — do not edit here; open a task in agent-core -->
# Repository Rules — TEMPLATE

**This is a fill-in template, not a live document.** It ships in the `core` layer and lands in your
workspace at `.claude/templates/repo_rules.md`. Copy it to **`docs/repo_rules.md`** in your own
repository, then replace every `<...>` placeholder with what is actually true about your project. Do
NOT edit the vendored copy in place — it is under the drift guard, and your edits would be reverted
by the next sync (see the agent-core contribution rule).

`docs/repo_rules.md` is the single most-referenced document in the whole `core` layer: every role's
`SKILL.md` and every `agents/<role>.md` loader tells the role to read it before doing anything, and
several of them cite **section numbers of this file**. **Keep the numbering below.** The sections
that are referenced by number from the portable layer are marked **(referenced by number — keep)**;
you may add sections, but do not renumber those.

Delete every "*Template note:*" line as you fill the file in — they are instructions to the author,
not content for the agents.

---

## 1. Purpose & Scope

This document is the repository workflow contract for `<project name>` (`<GitLab host>`, project
`<group/path>`, id `<numeric project id>`). It **overrides a direct user request** for any agent
operating in this repository, unless the user gives an explicit, rule-naming override
(`manifesto.md` §9).

*Template note:* record the tracker host and project id here — the portable layer never hardcodes
them, and several roles need them to talk to the API at all.

## 2. Work-Item Taxonomy **(referenced by number — keep)**

* **Issue** — a large step / boxed feature. Carries `issue::<...>`, `kind::<...>`, `repo::<...>`.
* **Task** — an executable slice of an Issue, parented to it. A Task is the unit an agent is
  dispatched on, and the unit that owns a branch (§4) and a merge request (§6).
* **Labels in use** (provisioned by `tooling/provision-tracker.sh`):
  * `kind::<...>` — `<list your kinds, e.g. feature | bug | chore | spike>`
  * `issue::<...>` — `<your Issue-level classifiers, if any>`
  * `module::<...>` — one per module of your codebase; created organically as modules appear. An
    agent MUST NOT invent one — see §3.
  * `repo::<...>` — group-level repository marker, shared across projects in the group.
  * `status::<...>` — the lifecycle, §3.
  * `handoff::done`, `review::approved`, `qa::passed`, `blocked` — the signalling labels, §3/§6.

*Template note:* the portable layer assumes exactly the label names above (they are what
`tooling/provision-tracker.sh` creates). Renaming any of them means auditing every reference in your
`.claude/`.

## 3. Status Lifecycle, Ownership & Handoff **(referenced by number — keep)**

**Ownership.** The **Architect** is the ONLY role that creates / deletes / re-parents / re-prioritizes
Issues and Tasks, creates labels, creates branches from Tasks, and **changes any `status::*`**. Every
execution role (Coder, QA, DevOps, Reviewer, Runner, Tech-Writer) is read-only on the tracker with
exactly one carve-out: adding `handoff::done` to its own Task.

**Status lifecycle** — the ordered stages a Task traverses:

| `status::*` | Meaning | Who advances it |
|---|---|---|
| `status::<backlog>` | `<accepted, not started>` | Architect |
| `status::<planning>` | `<design being agreed with the user>` | Architect |
| `status::<impl>` | `<dispatched to an execution role>` | Architect |
| `status::<review>` | `<in Reviewer's hands, MR open>` | Architect |
| `status::<verify>` | `<in QA's hands>` | Architect |
| `status::<awaiting-answer>` | `<parked on a question for the user>` | Architect |
| `status::<done>` | `<merged and closed>` | Architect |

*Template note:* replace the rows with your real stages, in order. `status::awaiting-answer` (or your
equivalent) is load-bearing: the portable layer parks Tasks there on an escalation and on a
rework-cap breach (§11).

**Handoff (`handoff::done`).** An execution role signals a finished step by **ADDING** `handoff::done`
to its own Task — never removing it, never touching any other label. The set of Tasks carrying it is
the Architect's inbox. Acting on a handoff is a **single coupled action**: verify the work, then
**remove `handoff::done` AND advance `status::*` together** — never one without the other, or the Task
is left inconsistent.

**Label mutation mechanic (CRITICAL — additive/subtractive only).** Always mutate labels with
`add_labels` / `remove_labels`:

```sh
# execution role, signalling a handoff (additive only):
glab issue update <iid> --label "handoff::done"

# Architect, acting on a handoff (one call = the coupled action):
glab api --method PUT projects/<id>/issues/<iid> \
  -f "remove_labels=handoff::done,status::<from>" -f "add_labels=status::<to>"
```

NEVER use a full-set replacement — `-f "labels=..."`, a `PUT` carrying a whole `labels` field, or a
GraphQL mutation setting `labelIds` wholesale. It silently clobbers every `module::*` and `status::*`
label already on the item.

## 4. Branch per Task

* One Task = one branch, named `<your convention, e.g. task/<iid>-<slug>>`, cut from the default
  branch by the Architect.
* An execution role works **only** on its own Task's branch — never on the default branch, never on
  another Task's branch.
* `<Record here whether concurrent dispatches use git worktrees; see field-notes.md §7 — two
  repo-writing sessions sharing one working copy will clobber each other.>`

## 5. Commit Discipline & Proof of Work **(referenced by number — keep)**

* The two-tier quality gate of `manifesto.md` §7 applies: the **cheap leg** (compiler/lint clean) runs
  before **every** commit; the **expensive leg** (full static analysis / IDE inspection) runs at the
  merge, freeze and release checkpoints.
* **This project's gate commands:**
  * cheap leg: `<command>` — clean-success signature: `<what a pass looks like>`
  * expensive leg: `<command>` — known-noise list: `<inspections deliberately ignored, and why>`
* **Proof of work.** When a role reports a step complete it MUST report the evidence this project
  demands: `<e.g. the build/test command run and its summary line, the pipeline id, the released
  artifact's version>`. "It works" is not a report.
* Commit messages are English (`manifesto.md` §0), one logical change per commit. On a failed commit
  or rejected push: STOP and report — never bypass a hook, never force-push without explicit
  permission.

## 6. Merge Requests & the Merge Gate **(referenced by number — keep)**

* **Draft MR on handoff.** An implementation step is not handed off until the branch is pushed and a
  **Draft** merge request from the task branch to the **default branch** exists. The Coder creates it
  (`glab mr create --draft`) and is its author. The MR is where the Reviewer and QA work.
* **Reference the Task as plain `#<iid>`** in the MR description — never `Closes #<iid>` / `Fixes` /
  `Resolves`. A closing keyword auto-closes the Task the instant the MR merges, before the orderly
  close procedure can run.
* **GitLab-native review and verify.** Review findings and QA bug reports are **inline discussion
  threads** on the MR — there is no report file. QA additionally commits a **red test** per encodable
  bug; the red pipeline is the intended block.
* **Resolution authority.** Only the author of a thread resolves it, and only after verifying the fix.
  The Coder replies in threads, never resolves them. An unresolved thread = an open finding.
* **Sign-off labels (on the MR, not the Task):** the Reviewer adds `review::approved`; QA adds
  `qa::passed`.
* **Merge gate — ALL of:** green MR pipeline **+** `review::approved` (when the route includes review)
  **+** `qa::passed` (when the route includes a QA verify pass) **+** zero unresolved threads. The MR
  is marked **ready** (un-Draft) only at merge time. Marking ready and merging are the **Architect's**
  actions — no execution role does either.
* `<Record your merge strategy here: merge commit vs. squash, and whether the source branch is
  deleted on merge — see field-notes.md §5, it changes the cleanup steps.>`

## 7. Scratch Files & the Creation Gate **(referenced by number — keep)**

* Issues, Tasks and labels are **never created directly**. The Architect stages them in a `temp_md/`
  scratch file (names + parent + `depends-on` + intended status) and creates them in the tracker
  **only after an explicit user command**; the scratch file is deleted once creation is confirmed.
* `<Record whether temp_md/ is git-ignored, and any other scratch-file conventions.>`

## 8. Durable Documentation **(referenced by number — keep)**

* Durable decisions and constraints are recorded in `<docs/>` — compact files, soft cap `<~500>` lines
  — never left to rot inside a closed Task.
* **The document set of record for this project:** `<list the design/architecture/flow documents an
  Architect should read; the portable layer deliberately names none — it points here.>`
* `<State which role owns which document.>`

## 9. Agent Identities **(referenced by number — keep; read by every `agents/<role>.md` loader)**

Every dispatched sub-session authenticates as its **own** GitLab user, so commits, MR threads and
labels are attributed to the role rather than to whoever happened to run Claude Code. The portable
loader (`.claude/agents/<role>.md`) hardcodes only the PAT **path convention**; the identities
themselves are project facts and live here.

**Identity modes — solo vs. per-role.** Every loader reads its own role's PAT file first (e.g.
`.claude/secrets/gitlab/coder.pat`) and, if that file is absent or empty, falls back to one shared
`.claude/secrets/gitlab/agent.pat`. This is a plain file-presence fallback baked into each
`core/agents/<role>.md` — there is no config key that selects a mode and nothing to parse. Two shapes
follow from that one fallback:

* **Per-role mode** — six PAT files, one per role, each naming a distinct GitLab user. Commits, MR
  threads and labels attribute to the acting role individually. This is the shape the table below
  assumes.
* **Solo mode** — only `.claude/secrets/gitlab/agent.pat` exists; every role falls back to it and all
  six authenticate as the same GitLab user. Attribution collapses to that one identity, but every other
  mechanic in this document (fail-stop, additive-only labels, Draft MR on handoff) applies unchanged.
  Fill in `<user>`/`<email>` below for that one shared account instead of six, and record
  `.claude/secrets/gitlab/agent.pat` as its PAT file.

Pick per-role when the project can carry six GitLab seats and wants role-level attribution; pick solo
when it can't. Both are legitimate, permanent choices — neither is a bootstrap default to graduate out
of.

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `<user>` | `<email>` | `.claude/secrets/gitlab/coder.pat` |
| Reviewer | `<user>` | `<email>` | `.claude/secrets/gitlab/reviewer.pat` |
| QA | `<user>` | `<email>` | `.claude/secrets/gitlab/qa.pat` |
| DevOps | `<user>` | `<email>` | `.claude/secrets/gitlab/devops.pat` |
| Runner | `<user>` | `<email>` | `.claude/secrets/gitlab/runner.pat` |
| Tech-Writer | `<user>` | `<email>` | `.claude/secrets/gitlab/tech-writer.pat` |

**Provisioning and RBAC.**

* One GitLab user per role you actually dispatch (per-role mode), or one shared GitLab user for all of
  them (solo mode); `<state the project role each needs — e.g. Developer on the project; a role that
  only reads may be Reporter>`.
* One personal access token per user, scopes `<api>` + `<write_repository>`; each token saved to its
  PAT file above (or to `.claude/secrets/gitlab/agent.pat` in solo mode), with a trailing newline and
  nothing else.
* **`/.claude/secrets/` MUST be git-ignored** before the first `git add .claude`, or the tokens are
  committed into the repository.
* `<Record token expiry/rotation: who rotates, on what cadence, and how a rotation is verified.>`

**Fail-stop.** A loader HALTs with "agent identity not configured" only once **both** its own role's
PAT file and the shared `agent.pat` fallback are missing or empty — it never falls back further, to the
ambient `glab` config, which is shared, user-global machine state (`field-notes.md` §6).

## 10. Claude Code Hooks & Session Hygiene **(referenced by number — keep)**

* **One session = one role** (`manifesto.md` §8). Role handoff happens only through Tasks, never by
  switching role mid-session.
* **`session-hygiene.cjs`** (PreToolUse, matcher `Skill`) enforces it mechanically: it **denies** the
  `Skill` call when the transcript already carries a different role's `[Claude Log | <Role>]` banner.
  This is also why a dispatched sub-session loads its role by **reading** its `SKILL.md` instead of
  invoking the `Skill` tool — a sub-session shares the dispatching session's transcript lineage.
* **`architect-default.txt`** (SessionStart) prints the default-interactive-role banner.
* **`version-check.cjs`** (SessionStart, matcher `startup`) warns — never blocks — when the vendored
  pin is behind agent-core's latest release tag.
* `<List any project-specific hooks you add, and what each one blocks.>`

## 11. Orchestrated Dispatch (sub-session pipeline) **(referenced by number — keep)**

The binding contract for dispatching execution roles into fresh sub-sessions. Dispatch is an
**option**; the manual `/clear`-per-role flow stays valid.

* **Human gates.** Dispatch is authorized by the **`/dispatch`** slash command and the final close by
  **`/close`** — see `.claude/commands/dispatch.md` and `.claude/commands/close.md` for exactly what
  each authorizes. Before `/dispatch`: plan and agree the plan (`manifesto.md` §1 default mode). The
  Architect never self-closes a Task.
* **Mechanic.** One role per sub-session, spawned **fresh and non-inheriting** via the `Agent` tool
  with `subagent_type:"<role>"` (`coder` | `qa` | `devops` | `reviewer` | `runner` | `tech-writer`).
  Inheritance is forbidden, so an execution role never drags in the Architect's context. The agent-def
  at `.claude/agents/<role>.md` pins that role's model, tool allowlist and the role-load/auth
  boilerplate; an optional model override may be passed per dispatch. **Blocking by default:** spawn,
  wait for the final message, then drive the next `status::*` transition.
* **Invariants.** The Architect stays the sole status authority and does not write production code
  itself. **Re-read the Task on every transition** — a long orchestration turn may be compacted.
* **Rework cap = `<3>` rounds** per loop (Coder↔Reviewer, Coder↔QA). On exceeding it, do NOT keep
  looping: park at `status::<awaiting-answer>` and escalate to the user.
* **Escalation.** A sub-session that hits an ambiguity STOPS, mutates nothing on the tracker, and
  returns its question. The Architect parks the Task and surfaces the question.
* `<Record any project-specific dispatch routing here — e.g. which stack layer a role must read, or a
  role your project does not dispatch at all.>`

## 12. Release & Versioning Checklist **(referenced by number — keep)**

* **The Architect owns releases** and flags a release-worthy state **proactively**. The cut itself is
  the user's call.
* **Version single-sourcing:** `<where the version lives — one file, one place>`.
* **Checklist, in order:**
  1. `<actualize the README and every version-referencing document>`
  2. `<set the single-source version to X.Y.Z>` — dispatched to **DevOps**
  3. `<build/verification recipe that must pass at the target version>` — DevOps reports the proof
     (§5)
  4. merge to the default branch — **Architect**
  5. tag `v<X.Y.Z>` — **Architect**
  6. write release notes for `v<X.Y.Z>` (what changed, and which layer(s)/module(s) it touched) and
     record them alongside the tag — **Architect**
  7. `<publish/deploy steps, if any>`
* **SemVer policy:** `<what counts as major / minor / patch in this project>`.

---

*Template note (delete this whole block once filled in):* cross-check that nothing in your
`.claude/` still points at a section number this file does not have. The portable layer references
§2, §3, §5, §6, §7, §8, §9, §10, §11 and §12 by number.
