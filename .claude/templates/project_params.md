<!-- VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core -->
# Project Parameters — this project's coordinates and values

**Project-owned. Not vendored, not drift-guarded — edit this file freely.** It ships once, seeded by
`bootstrap.sh` into `.claude/project_params.md` when that file does not exist yet; a later re-sync never
overwrites it. (The copy under `.claude/templates/` *is* vendored — never edit that one.)

This file is the third part of the workflow seam (`.claude/workflow.md` = the methodology,
`.claude/workflow_overrides.md` = this project's deviations, **this file** = this project's values). It
holds **no process prose**: nothing here says how work is done, only *which host*, *which id*, *which
command*, *which identity*.

**Unfilled = HALT (CRITICAL).** Every `<...>` below is an unanswered question, and `workflow.md` makes an
unanswered one a hard fail-stop: a role that needs a value it finds still in `<...>` form MUST halt with
`project parameters not configured: <which value>` rather than guess. A guessed host or project id
produces confident, wrong, hard-to-undo actions against a real tracker.

**What must be answered, and by when.** Every `<...>` is due eventually; the deadlines differ by section:

* §1 (tracker coordinates) and §7 (agent identities) — **before you dispatch any role**. These two are
  marked **MUST FILL** in their headings; nothing works without them.
* §6 (document set of record) — **before the first planning pass**, since it is the list an Architect
  reads before planning.
* §4 (quality gate commands) — **before the first commit**. "This project has no gate" is a legitimate
  answer; an invented command is not.
* §9 (release & versioning) — **before the first release**.

Only §3, §5 and §8 ship fully answered. §2 ships the label set the `tooling` layer provisions, with three
per-project slots (`module::`, `repo::`, and whether your instance's auto-created `status::closed` is
actually used) to fill in as your project acquires them. Change a shipped answer only where your project
genuinely differs, and delete nothing — an empty section reads as "unanswered".

---

## 1. Tracker & repository coordinates — **MUST FILL** (`workflow.md` §1, §3)

| Parameter | Value |
|---|---|
| GitLab host (base URL, no trailing `/api`) | `<https://gitlab.example.com>` |
| Project full path | `<group/subgroup/project>` |
| Numeric project id | `<123>` |
| Default branch | `<main>` |

The numeric id is what every MCP tool call this project's roles make (and any `glab api
projects/<id>/...` call a human runs at a terminal) substitutes; find it on the project's
**Settings → General** page.

## 2. Label vocabulary (`workflow.md` §2, §3)

Default: exactly what the `tooling` layer's `provision-tracker.sh` creates. Edit only if your project
provisioned something else.

* `kind::` — `chore`, `feature`, `bug`
* `issue::` — `backlog`, `planned`, `resolved`
* `status::` — `backlog`, `planning`, `ready`, `impl`, `tests`, `review`, `verify`, `awaiting-answer`
* signalling — `handoff::done`, `handoff::answered`, `handoff::question`, `review::approved`, `qa::passed`,
  `blocked`, `follow-up`
* `module::` — created organically, one per module, by the Architect only. Currently in use: `<none yet>`
* `repo::` — group-level, shared across the group. This project's marker: `<repo::your-repo>`

Closing is a *state* of the work item, not a label (`workflow.md` §3). If your instance auto-created a
`status::closed` / `status::in-progress` label anyway, record here whether the project actually routes
Tasks through it: `<not used>`.

## 3. Branching & concurrency (`workflow.md` §4)

* Task branch pattern: `task/<iid>-<slug>`
* Release branch pattern: `chore/release-v<X.Y.Z>`
* Concurrency model: whether this project runs dispatches in parallel at all — **serialized, one
  dispatch at a time** or **parallel, up to the cap below**. This is independent of the isolation mode
  right below it: even a serialized project isolates each solo dispatch in its own worktree under that
  mode's default.
* Isolation mode (`workflow.md` §11): **always — every dispatch, solo or concurrent, gets its own git
  worktree** (the default) — or **concurrent-only — a worktree only for a dispatch that will actually
  run alongside another already in flight; a genuinely solo dispatch works directly in the shared
  checkout** (the opt-out; record it here if chosen). One-line cost of the default: a fresh worktree has
  no build output, so a project with a heavy build pays a full build per dispatch instead of an
  incremental one — a project opts out to save that build time, never for protection (the
  push-credential guard covers the shared checkout unconditionally, in either mode).
* Parallel dispatch cap (`workflow.md` §11): the maximum number of sub-sessions in flight at once —
  default **3** (one CI runner and the orchestrating session's own context each bind before the machine
  does). Record your project's value here if it differs from the default.
* Worktree preparation (`workflow.md` §11, `field-notes.md` §7): a worktree is a fresh checkout — it
  carries none of this repository's git-ignored files. Whoever prepares a worktree for a dispatch copies
  in the files the dispatched role reads (its PAT, the local agent config) **before** dispatching into
  it; name which files those are for your project: `<e.g. .claude/secrets/ and .claude/agent_config.md>`.
* Shared state outside the worktree (`workflow.md` §4, §11): the worktree only isolates the filesystem —
  name every other resource a concurrent run touches, so parallel dispatch is not authorized on a
  precondition that covers just one of the resources it actually shares (e.g. a database or other rig
  started from a committed compose file, a fixed host port, a shared build cache, a licence server, a
  shared tenant in a cloud service). `none — nothing is shared outside the worktree` is itself a
  complete, legitimate answer where there is no such resource.

## 4. Quality gate commands (`workflow.md` §5)

* Cheap leg (before every commit): `<command>` — clean-success signature: `<the exact line a pass prints>`
* Cheap leg in the merge-checkpoint pipeline (`workflow.md` §5): `<runs in CI — name the job | nothing to
  run — no compiler/lint gate exists | not run in CI — the reason, whether a deliberate decision or a
  tracked gap (e.g. "not yet wired — tracked in issue #N")>`
* Expensive leg (freeze / release checkpoints — never a merge gate for a task branch, `workflow.md` §5):
  `<command(s)>` — which category each belongs to (static analysis / SAST / DAST / e2e / other) and why,
  known noise deliberately ignored: `<list, and why>`, baseline / known-issues mechanism if the check
  supports deferral: `<name it, or "none">`
* Known-noise / platform caveats worth recording once: `<e.g. line-ending or locale effects on a
  Windows checkout>`
* Proof of work this project demands, beyond the portable minimum (gate result line + MR iid + pipeline
  id/status): `<nothing extra>`

If your project has no compiler and no lint gate, do **not** invent a command here — record the honest
answer, and put the shape of the deviation in `workflow_overrides.md` §5.

## 5. Merge strategy (`workflow.md` §6)

* Merge method: **merge commit** (squash off) — change if your project squashes.
* `remove_source_branch_after_merge`: **on** — GitLab deletes the remote task branch itself on merge, so
  never also run `git push origin --delete` (it fails); only the local branch needs manual cleanup. The
  `mr_merge` MCP tool reports which happened, so this never needs guessing at.
* Platform-enforced legs of the merge gate (`workflow.md` §6 — turn on what the host can enforce):
  * green pipeline required before merge: `<on | off — and if off, why>`
  * all discussion threads resolved before merge: `<on | off — and if off, why>`
  * any other leg the host enforces: `<name it, or "none">`
* Release-branch hardening rubrics (`workflow.md` §12 — same three states as above):
  * green pipeline required before the release MR merges: `<on | off — and if off, why>`
  * publish/deploy wired to depend on the expensive tier's jobs: `<on | off — and if off, why>`
  * release tag pattern (`v*`) protected against an execution identity: `<on | off — and if off, why>`

A leg left `off` is not a gap to hide: it is one of the three states §6 names — the host cannot enforce
it, or it could and this project deliberately has not turned it on. Either way the leg stays a check the
Architect performs by hand at merge time, so record it as off **with its reason**, rather than implying
the platform blocks it. These values go stale silently when someone flips a project setting: they are
re-checked against the host at §12's actualization step (step 2).

## 6. Document set of record (`workflow.md` §8)

The documents an Architect reads before planning, and who owns each:

* `README.md` — `<what it is of record for>` — owner: `<role>`
* `.claude/AGENTS.md` — Parts 1-3, the always-loaded contract — owner: Architect
* `.claude/workflow.md` + `.claude/workflow_overrides.md` + `.claude/project_params.md` — the workflow
  contract — owner: Architect (the vendored part changes only by re-vendoring)
* `.claude/module-lifecycle.md` + `.claude/module-lifecycle_overrides.md` — Part 3, the
  module-lifecycle contract — owner: Architect (the vendored part changes only by re-vendoring)
* `<docs/architecture.md — the design of record — owner: Architect>` (delete if your project has none)

**The module map** — which modules exist, what each is responsible for, and each one's Active/Frozen
state — is the one entry `module-lifecycle.md` §1 comes here to look up, so name its home explicitly:
`<which document holds it — e.g. .claude/skills/architect/project_patterns.md, or AGENTS.md Part 2>`
(delete this paragraph if your project has no modules — see `module-lifecycle_overrides.md` §0).

## 7. Agent identities — **MUST FILL** (`workflow.md` §9)

**Mode:** `<solo | per-role>`. Solo = one shared `.claude/secrets/gitlab/agent.pat` for every role;
per-role = one PAT file and one GitLab user per role. Both are permanent, legitimate choices.

*Solo mode:* fill one row and record `.claude/secrets/gitlab/agent.pat` as the PAT file for every role.
*Per-role mode:* fill all six.

| Role | GitLab username | Commit email | PAT file |
|---|---|---|---|
| Coder | `<user>` | `<email>` | `.claude/secrets/gitlab/coder.pat` |
| Reviewer | `<user>` | `<email>` | `.claude/secrets/gitlab/reviewer.pat` |
| QA | `<user>` | `<email>` | `.claude/secrets/gitlab/qa.pat` |
| DevOps | `<user>` | `<email>` | `.claude/secrets/gitlab/devops.pat` |
| Runner | `<user>` | `<email>` | `.claude/secrets/gitlab/runner.pat` |
| Tech-Writer | `<user>` | `<email>` | `.claude/secrets/gitlab/tech-writer.pat` |

The **Architect** is not dispatched as a sub-agent (there is no `agents/architect.md`); the interactive
session authenticates as `<user>` / `<email>`, PAT `.claude/secrets/gitlab/architect.pat`.

* Project role each user needs: `<Developer (30) for execution roles, Maintainer (40) for the Architect>`
* Token scopes: `api` + `write_repository`
* Token rotation: `<who rotates, on what cadence, and how a rotation is verified — or an honest "none">`
* `.claude/secrets/` is git-ignored: `<verified — before the first git add .claude>`

## 8. Project-specific hooks (`workflow.md` §10)

**None** beyond the five `bootstrap.sh` wires (`session-hygiene.cjs`, `glab-identity.cjs`,
`bash-host-guard.cjs`, `architect-default.txt`, `version-check.cjs`). For each one you add, record what
it blocks and where it lives.

## 9. Release & versioning (`workflow.md` §12)

* Version single-source: `<the one file and key that holds the version — or "none: the annotated git tag
  IS the release">`
* This project's one permitted hand-written current-version claim (`workflow.md` §8 — a durable document
  states what has been verified, never a guarantee nobody tested, and a copy-paste example carries a
  placeholder, not a value that goes stale): `<the single file and line allowed to name the current
  version in prose — e.g. a "TAG=" line in a README quick-start — or "none: no file states the current
  version in prose">`. Every other version-referencing mention in this project's docs stays a
  placeholder or a statement about the past — never a second concrete literal.
* Other version-referencing prose that must be actualized by hand at a release: `<list, or "none">`
  (this is not a second place to answer the bullet above: whatever is listed here must itself be a
  placeholder or a statement about the past, never a second concrete current-version literal — that
  single permitted claim belongs in the slot above, and only one file is allowed to hold one)
* Release-verification recipe run at the target version: `<command, or "none — nothing to build">`
* Publish/deploy steps after the tag: `<list, or "none">`
* Publication channel(s) for step 9's release notes (`workflow.md` §12 step 9): `<list every host this
  project publishes a Release/tag to, and for each one whether it has a genuine Release object or mints
  its Release from the annotated tag message instead — a project naming more than one channel here, with
  at least one of the latter shape, follows step 9's strictest-channel ordering for the whole release, not
  per channel>`
* Adoption notes channel (`workflow.md` §12's adoption-notes-assembly bullet, assembled on the release
  branch before step 6, never inside step 9): `<none | directory path, e.g. adoption/>`
* SemVer policy — what counts as **major** / **minor** / **patch** in this project:
  `<major: ...; minor: ...; patch: ...>`
* **Milestones** — are they used at all (`workflow.md` §7 fixes the mandatory-field behavior at
  staging, §12 fixes the level and the naming scheme; do not restate either here): `<in use, one per
  release — or "none: this project cuts no releases">`
