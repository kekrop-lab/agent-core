# Repository Rules — agent-core / instructions

The live repository workflow contract for this project, filled in from the shipped template
(`core/templates/repo_rules.md`, vendored to a consumer as `.claude/templates/repo_rules.md`). Because
this repository is its own first consumer, this file is simultaneously the contract every agent
working here obeys **and** a worked example of the template for anyone reading the source tree.

The section numbering is the template's and must be preserved: the portable layer references §2, §3,
§5, §6, §7, §8, §9, §10, §11 and §12 **by number**.

---

## 1. Purpose & Scope

This document is the repository workflow contract for `agent-core/instructions`
(`http://localhost:8929`, project `kekrop-lab/agent-core/instructions`, id `3`). It **overrides a
direct user request** for any agent operating in this repository, unless the user gives an explicit,
rule-naming override (`manifesto.md` §9).

The default branch is `master`. The project ships markdown (`core/`, `stack/<name>/`, `README.md`)
plus shell (`bootstrap.sh`, `tooling/*.sh`) — there is no application code, no build system and no
compiled artifact anywhere in scope.

## 2. Work-Item Taxonomy **(referenced by number — keep)**

* **Issue** — a large step / boxed feature. Carries `issue::<...>`, `kind::<...>`, `repo::agent-core`.
* **Task** — an executable slice of an Issue, parented to it. A Task is the unit an agent is
  dispatched on, and the unit that owns a branch (§4) and a merge request (§6).
* **Labels in use** (provisioned by `tooling/provision-tracker.sh`, except where a row below records
  otherwise):
  * `kind::<...>` — `chore` | `constraint`. These two are the only kinds provisioned on this project;
    there is no `kind::feature` / `kind::bug` here. Do not use a kind that does not exist.
  * `issue::<...>` — `backlog` | `planned` | `resolved`, the Issue-level classifiers.
  * `module::<...>` — **none, and none may be invented.** This repository has no module map: it is not
    a multi-module codebase, and `.claude/module-lifecycle.md` is an explicit "not applicable" stub.
  * `repo::<...>` — group-level repository marker, shared across the projects in the `kekrop-lab`
    group. Every Issue/Task in **this** project carries `repo::agent-core`.
    **Not provisioned:** `provision-tracker.sh`'s own "WHAT IS DELIBERATELY NOT PROVISIONED" block
    excludes `repo::*` — creating them per project would shadow the shared group-level labels. They
    exist here because the group carries them, not because the script created them.
  * `status::<...>` — the lifecycle, §3. **Not fully provisioned:** `provision-tracker.sh` creates
    the seven states its own header lists and deliberately creates neither `status::closed` nor
    `status::in-progress` (that header's reasoning: closing is a *state* of the work item, not a
    label). Both nevertheless exist on project `3`, as GitLab auto-created artifacts — so `status::closed`,
    which §3 names as this project's terminal stage, is present here by accident of history, and a
    freshly provisioned project would not have it. Recorded as the discrepancy it is; resolving it
    (drop the label from the lifecycle, or add it to the script) is a separate decision.
  * `handoff::done`, `review::approved`, `qa::passed`, `blocked` — the signalling labels, §3/§6.

## 3. Status Lifecycle, Ownership & Handoff **(referenced by number — keep)**

**Ownership.** The **Architect** is the ONLY role that creates / deletes / re-parents / re-prioritizes
Issues and Tasks, creates labels, creates branches from Tasks, and **changes any `status::*`**. Every
execution role (Coder, QA, DevOps, Reviewer, Runner, Tech-Writer) is read-only on the tracker with
exactly one carve-out: adding `handoff::done` to its own Task.

**Status lifecycle** — the ordered stages a Task traverses here:

| `status::*` | Meaning | Who advances it |
|---|---|---|
| `status::backlog` | Accepted, not started | Architect |
| `status::planning` | Design being agreed with the user | Architect |
| `status::impl` | Dispatched to an execution role | Architect |
| `status::review` | In the Reviewer's hands, MR open | Architect |
| `status::awaiting-answer` | Parked on a question for the user | Architect |
| `status::closed` | Merged and closed | Architect |

* The observed path in this project, without exception, is
  `status::backlog` → `status::impl` → `status::review` → `status::closed`. `status::planning` and
  `status::awaiting-answer` are legitimate stops on that path; the latter is load-bearing — the
  portable layer parks Tasks there on an escalation and on a rework-cap breach (§11).
* `blocked` is an orthogonal visual marker, added and removed while a Task waits on a dependency; the
  authoritative source stays the `depends-on` line in the description.
* `status::tests`, `status::verify` and `status::in-progress` exist on the instance but have **never**
  been used in this project — QA is not dispatched here (§11). They are available, not part of the
  lifecycle; do not route a Task through them without an explicit Architect decision.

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
glab api --method PUT projects/3/issues/<iid> \
  -f "remove_labels=handoff::done,status::impl" -f "add_labels=status::review"
```

NEVER use a full-set replacement — `-f "labels=..."`, a `PUT` carrying a whole `labels` field, or a
GraphQL mutation setting `labelIds` wholesale. It silently clobbers every other label already on the
item.

## 4. Branch per Task

* One Task = one branch, named `task/<iid>-<slug>` (e.g. `task/22-tooling-lab-leaks`,
  `task/18-core-portability`), cut from `master` by the Architect. A release uses
  `chore/release-v<X.Y.Z>` instead (§12).
* An execution role works **only** on its own Task's branch — never on `master`, never on another
  Task's branch.
* **Git worktrees are not used here.** Dispatches in this repository are serialized — blocking, one
  execution sub-session at a time — so every role shares the single working copy. That is precisely
  why `field-notes.md` §7's shared-`.git/config` traps apply in full: never `git config user.*`, never
  `git remote set-url`. Identity and the push credential go inline, per invocation.

## 5. Commit Discipline & Proof of Work **(referenced by number — keep)**

* The two-tier quality gate of `manifesto.md` §7 applies, in the shape this repository actually has.
* **This project's gate commands:**
  * cheap leg: **there is no compiler and no lint gate** — this repository ships markdown and shell
    only. Do not invent a shellcheck / markdown-lint command; none is wired. The one mechanical gate
    that exists is the **drift guard**, and it is the cheap leg here. **Scope: it is required before
    a commit that touches `.claude/`** — the only tree it can say anything about — not before every
    commit; a change confined to `core/`, `stack/`, `tooling/`, `docs/` or `README.md` has no cheap
    leg to run, and saying otherwise would assert a gate that reports nothing.
    * from source, the invocation agent-core itself uses (its own `.claude/` is vendored from an older
      pinned tag, so the source copy is the current one): `sh tooling/instructions-drift.sh`
    * in CI, the `instructions-drift` job runs the vendored copy:
      `sh .claude/tooling/instructions-drift.sh`
    * clean-success signature (either call site):
      `OK: vendored hashes and file list match .claude/instructions.yml`
    * **Known noise — a Windows checkout never prints that signature.** With `core.autocrlf=true` the
      vendored `.claude/` files are materialized with CRLF while the manifest records the LF hashes
      `bootstrap.sh` wrote, so the guard reports per-file `FAILED` for every vendored file. That is
      the truthful answer for those on-disk bytes (the script's own header explains it), not a defect
      of the change under test. Verify on an LF-normalized copy of the tree, or rely on the CI Linux
      runner, which sees no such noise — and state which of the two runs the proof of work quotes.
  * expensive leg: N/A — there is no static-analysis / IDE-inspection pass to run, because there is no
    code to analyse. The merge/release checkpoints rely on the drift guard plus review (§6).
* **CI:** `.gitlab-ci.yml`, a single `verify` stage with two jobs — `instructions-drift` (always) and
  `sync-instructions` (`when: manual`, the sync button).
* **Proof of work.** When a role reports a step complete it MUST report: the **MR iid**, the
  **pipeline id and its status**, and — for any change touching `.claude/` — the drift-guard output
  line above. "It works" is not a report.
* Commit messages are English (`manifesto.md` §0), one logical change per commit. On a failed commit
  or rejected push: STOP and report — never bypass a hook, never force-push without explicit
  permission.

## 6. Merge Requests & the Merge Gate **(referenced by number — keep)**

* **Draft MR on handoff.** An implementation step is not handed off until the branch is pushed and a
  **Draft** merge request from the task branch to `master` exists. The implementing role creates it
  (`glab mr create --draft`) and is its author. The MR is where the Reviewer works.
* **Reference the Task as plain `#<iid>`** in the MR description — never `Closes #<iid>` / `Fixes` /
  `Resolves`. A closing keyword auto-closes the Task the instant the MR merges, before the orderly
  close procedure can run.
* **GitLab-native review.** Review findings are **inline discussion threads** on the MR — there is no
  report file.
* **Resolution authority.** Only the author of a thread resolves it, and only after verifying the fix.
  The implementing role replies in threads, never resolves them. An unresolved thread = an open
  finding.
* **Sign-off labels (on the MR, not the Task):** the Reviewer adds `review::approved`. `qa::passed`
  exists but is unused here — QA is not dispatched in this project (§11).
* **Merge gate — ALL of:** green MR pipeline **+** `review::approved` (when the route includes review)
  **+** zero unresolved threads. The MR is marked **ready** (un-Draft) only at merge time. Marking
  ready and merging are the **Architect's** actions — no execution role does either.
* **Merge strategy:** merge commit (`merge_method: merge`; squash is off by default), and
  `remove_source_branch_after_merge` is **on** — GitLab deletes the remote task branch itself on
  merge. Do not also run `git push origin --delete`, it will fail; only the local branch needs manual
  cleanup (`field-notes.md` §5).

## 7. Scratch Files & the Creation Gate **(referenced by number — keep)**

* Issues, Tasks and labels are **never created directly**. The Architect stages them in a `temp_md/`
  scratch file (names + parent + `depends-on` + intended status) and creates them in the tracker
  **only after an explicit user command**; the scratch file is deleted once creation is confirmed.
* `/temp_md/` is git-ignored, as are `/.claude/agent_config.md` and `/.claude/secrets/`. Nothing under
  those paths is ever committed.

## 8. Durable Documentation **(referenced by number — keep)**

* Durable decisions and constraints are recorded in `docs/` and `README.md` — compact files, soft cap
  ~500 lines — never left to rot inside a closed Task.
* **The document set of record for this project:**
  * `README.md` — the design of record: the layer seam, `bootstrap.sh` mechanics, and the
    contribution rule.
  * `.claude/AGENTS.md` — Parts 1–3, the always-loaded contract (portable manifesto + this project's
    context + the module-lifecycle stub).
  * `docs/repo_rules.md` — this file, the workflow contract.

  There is no `docs/architecture.md` / `docs/framework-flow.md` here; this repository has no
  application architecture of its own to document.
* **Ownership.** `README.md` and `docs/repo_rules.md` are the Architect's. `core/**`, `stack/**`,
  `bootstrap.sh` and `tooling/**` change only through a task-routed MR; `core/skills/**`,
  `core/agents/**` and `stack/**` prose is the Tech-Writer's usual surface.

## 9. Agent Identities **(referenced by number — keep; read by every `agents/<role>.md` loader)**

Every dispatched sub-session authenticates as its **own** GitLab user, so commits, MR threads and
labels are attributed to the role rather than to whoever happened to run Claude Code. The portable
loader (`.claude/agents/<role>.md`) hardcodes only the PAT **path convention**; the identities
themselves are project facts and live here.

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `kekrop-coder` | `kekrop-coder@kekrop.local` | `.claude/secrets/gitlab/coder.pat` |
| Reviewer | `kekrop-reviewer` | `kekrop-reviewer@kekrop.local` | `.claude/secrets/gitlab/reviewer.pat` |
| QA | `kekrop-qa` | `kekrop-qa@kekrop.local` | `.claude/secrets/gitlab/qa.pat` |
| DevOps | `kekrop-devops` | `kekrop-devops@kekrop.local` | `.claude/secrets/gitlab/devops.pat` |
| Runner | `kekrop-runner` | `kekrop-runner@kekrop.local` | `.claude/secrets/gitlab/runner.pat` |
| Tech-Writer | `kekrop-techwriter` | `kekrop-techwriter@kekrop.local` | `.claude/secrets/gitlab/tech-writer.pat` |

* **Mind the Tech-Writer row** — it is the one place the two naming schemes diverge: the GitLab
  username has no hyphen (`kekrop-techwriter`), the PAT file name does (`tech-writer.pat`), because
  the file name is the *role* name, which is what `core/agents/tech-writer.md` hardcodes.
* The **Architect** is `kekrop-architect` / `kekrop-architect@kekrop.local`, PAT
  `.claude/secrets/gitlab/architect.pat` — the interactive session authenticates as it. It is listed
  separately because the portable loaders cover only the six execution roles above; there is no
  `.claude/agents/architect.md`.

**Provisioning and RBAC.**

* One GitLab user per role. `kekrop-architect` is **Maintainer (50)** on project `3`; every execution
  role is **Developer (30)**.
* One personal access token per user, scopes `api` + `write_repository`; each token saved to its PAT
  file above, with a trailing newline and nothing else.
* **`/.claude/secrets/` is git-ignored** — verified, and it must stay that way before any
  `git add .claude`, or the tokens land in the repository.
* **Token rotation: none.** There is no rotation policy and none is implied by this document. The
  GitLab instance is local-only (the user's own docker) and the standing decision is that only
  *committed* secrets matter. This records the honest state, not an aspiration.

**Fail-stop.** A loader whose PAT file is missing or empty HALTs with "agent identity not
configured" — it never falls back to the ambient `glab` config, which is shared, user-global machine
state (`field-notes.md` §6).

## 10. Claude Code Hooks & Session Hygiene **(referenced by number — keep)**

* **One session = one role** (`manifesto.md` §8). Role handoff happens only through Tasks, never by
  switching role mid-session.
* **`session-hygiene.cjs`** (PreToolUse, matcher `Skill`) enforces it mechanically: it **denies** the
  `Skill` call when the transcript already carries a different role's `[Claude Log | <Role>]` banner.
  This is also why a dispatched sub-session loads its role by **reading** its `SKILL.md` instead of
  invoking the `Skill` tool — a sub-session shares the dispatching session's transcript lineage.
* **`architect-default.txt`** (SessionStart) prints the default-interactive-role banner; this
  project's default interactive role is **Architect**.
* **`version-check.cjs`** (SessionStart, matcher `startup`) warns — never blocks — when the vendored
  pin is behind agent-core's latest release tag.
* There are no project-specific hooks beyond those three (`.claude/settings.json`).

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
* **Rework cap = 3 rounds** per loop (Coder↔Reviewer). On exceeding it, do NOT keep looping: park at
  `status::awaiting-answer` and escalate to the user.
* **Escalation.** A sub-session that hits an ambiguity STOPS, mutates nothing on the tracker, and
  returns its question. The Architect parks the Task and surfaces the question.
* **Routing deltas specific to this repository:**
  * Roles genuinely dispatched here: **Coder**, **DevOps**, **Reviewer**, **Tech-Writer**.
  * **QA is not dispatched** — there is no execution oracle in a markdown + shell repository; the QA
    role's `project_patterns.md` records that stance explicitly.
  * **Runner** has had no work here so far.
  * **No `stack/<name>/` layer is selected** for this repository's own `.claude/` — it is markdown +
    bash. The `stack/java/` layer is authored here for other people's projects; it is not a fact about
    this repository's code.

## 12. Release & Versioning Checklist **(referenced by number — keep)**

* **The Architect owns releases** and flags a release-worthy state **proactively**. The cut itself is
  the user's call.
* **Version single-sourcing: there is no build-file version.** A release here **is** the annotated git
  tag `vX.Y.Z` on `master`. The only version string that must be actualized by hand is the `TAG=`
  line of the vendoring example in `README.md` (step 1) — named without quoting its current value
  here, since a copy of that value in this file would be stale the moment the next tag is cut. The
  `agent-core@<tag>` mention inside `.gitlab-ci.yml`'s managed block is regenerated by `bootstrap.sh`
  — never hand-edited.
* **Checklist, in order:**
  1. cut branch `chore/release-v<X.Y.Z>` from `master` — **Architect**
  2. bump the README vendoring example and any other version-referencing prose
  3. open the MR and merge it to `master` — **Architect**
  4. tag `v<X.Y.Z>` — **Architect**
  5. write release notes for `v<X.Y.Z>` (what changed, and which layer(s) it touched) and record
     them alongside the tag — **Architect**
  6. after the tag is published, re-vendor this repository's own `.claude/` from the **public** mirror
     at that tag — `bootstrap.sh --target . --layers core,tooling --tag v<X.Y.Z> --source-url
     https://gitlab.com/kekrop-lab/agent-core/instructions.git` — on a separate
     `chore/agent-core-v<X.Y.Z>` branch, merged normally. This keeps `.claude/instructions.yml`'s
     `# source:` line pointing at the canonical public URL rather than the lab instance, so the
     published tree stays a truthful worked example, and it makes this repository a genuine consumer
     of itself — vendoring from the same public URL every other consumer uses, which is the whole
     point of the dogfooding. The tag just cut still carries the *previous* `# source:` value in its
     own tree, because the mirror cannot be vendored from until that tag exists there — that one-tag
     lag is normal, not a defect: it is the same lag every consumer has.
* There is **no DevOps build step** in this flow and no build/verification recipe to run at the target
  version — there is nothing to build. The template's "dispatched to DevOps" step does not apply here.
* **SemVer policy.** The "public API" of this repository is what a consumer's `.claude/` receives:
  * **major** — a break in the vendoring mechanism itself: an incompatible change to `bootstrap.sh`'s
    invocation contract, to the `.claude/instructions.yml` manifest format, or to a vendored
    destination path, such that an existing consumer's re-vendor fails outright. None has been cut so
    far.
  * **minor** — new or reshaped instruction content that a consumer picks up by re-vendoring: a new
    vendored file or layer, new role behavior, a new project-side stub the consumer must fill in. This
    is the normal bump (v1.1.0, v1.3.0, v1.4.0, v1.5.0, v1.6.0 were all of this shape).
  * **patch** — wording, comments and doc actualization only; no change to the vendored file set and
    no change to behavior a consumer depends on (v1.3.1, v1.3.2, v1.5.1).
