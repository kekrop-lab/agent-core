<!-- VENDORED from agent-core@v2.0.14 — do not edit here; open a task in agent-core -->
# Architect — Project Patterns (TEMPLATE)

**Fill-in template — seeded, not copied by hand.** `bootstrap.sh` seeds this content straight into
`.claude/skills/architect/project_patterns.md` (this preamble stripped) the first time this layer is
vendored; open that seeded file and replace every `<...>` placeholder there. Do not edit this vendored
copy in place — it is under the drift guard.

`architect/SKILL.md` HALTs if its `project_patterns.md` is absent or empty, **and equally if a value
the role actually needs is still in `<...>` placeholder form** — so the seeded file always has to exist
and be genuinely answered, not merely present. When there is nothing to fill in, two one-line answers
are legitimate — and they say different things, so pick the true one, not the convenient one:

* **The role is not used in this project.** Replace the whole content with
  `Role not used in this project.` plus a sentence saying why.
* **The role is used, it just has no project-specific delta** — the generic `SKILL.md` contract is
  enough as written. Replace the whole content with `Role used as-is: no project-specific delta.` plus
  a sentence saying why. **Plausible on a single-module project:** there is no module map to write,
  and the document set and release mechanics are already recorded in `.claude/project_params.md` §6
  and §9 — most of this file is pointers to that file anyway.

Keep both phrases verbatim, so the two situations stay distinguishable at a glance.

Most of this file is **pointers**, not restated content: `AGENTS.md` and the workflow contract
(`.claude/workflow.md` + `.claude/workflow_overrides.md` + `.claude/project_params.md`) stay the
single sources.

## Module map

* `<module>` — `<what it is responsible for; its Active/Frozen state per AGENTS.md Part 3>`
* `<...>`
* Full map / build order: `<pointer, e.g. AGENTS.md Part 2 or .claude/workflow.md §8>`

## Document set of record (SKILL §4)

The portable `SKILL.md` names no document. The set itself is a project coordinate every role may need,
so it is pinned once in **`.claude/project_params.md` ("Document set of record")** — read it there, and
record below only what is specific to the Architect's use of it.

* Design of record, runtime/flow of record, mapping / decision log: `.claude/project_params.md`.
* Build order & sequencing: the tracker — Issues as large steps, Tasks as slices — per
  `.claude/workflow.md` §2/§3.
* `<Anything the Architect reads before planning that is NOT in that set, e.g. an external spec.>`

## Tracker

* Host, project path and numeric id: `.claude/project_params.md` §1 (single source — do not copy the
  values here; a copy goes stale silently).
* Label schema, `status::*` lifecycle, ownership: `.claude/workflow.md` §2/§3.
* `<Any project-specific board/filter the Architect is expected to watch, e.g. the handoff::done
  inbox filter URL.>`

## Release mechanics

* Release checklist and ownership: `.claude/workflow.md` §12, plus any deviation in
  `.claude/workflow_overrides.md` §12.
* Version single-source, publish/deploy steps, SemVer policy: `.claude/project_params.md` §9.
* `<Anything the Architect does by hand at a cut that the checklist cannot express.>`

## Task-close parameters (`.claude/task-close.md`)

* Severity thread-tag bindings: canonical form is `[Severity: Blocker | Critical | Major | Minor]`
  (review) / `[bug][Severity: Blocker | Critical | Major | Minor]` (QA); the bare `[Blocker]` /
  `[Critical]` / `[Major]` / `[Minor]` form (optionally `[bug]`-prefixed) mines to the same bucket.
  `<confirm which form this project's Reviewer/QA actually emit>`. (Authoritative copies live in the
  Reviewer/QA `project_patterns.md`.)
* Route/status taxonomy: `.claude/workflow.md` §3.
* Dashboard / reporting specifics: `<where reports are rendered, or "none">`.
* Deltas from the portable procedure: `<list them, or "none">`.
