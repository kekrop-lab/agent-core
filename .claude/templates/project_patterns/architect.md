<!-- VENDORED from agent-core@v1.6.0 — do not edit here; open a task in agent-core -->
# Architect — Project Patterns (TEMPLATE)

**Fill-in template.** Copy to `.claude/skills/architect/project_patterns.md` and replace every
`<...>` placeholder. Do not edit this vendored copy in place — it is under the drift guard.

`architect/SKILL.md` HALTs if its `project_patterns.md` is absent or empty. If your project genuinely
does not use this role, the file still has to exist: replace the whole content with one line —
`Role not used in this project.` — plus a sentence saying why.

Most of this file is **pointers**, not restated content: `AGENTS.md` and `docs/repo_rules.md` stay
the single sources.

## Module map

* `<module>` — `<what it is responsible for; its Active/Frozen state per AGENTS.md Part 3>`
* `<...>`
* Full map / build order: `<pointer, e.g. AGENTS.md Part 2 or docs/repo_rules.md §8>`

## Document set of record (SKILL §4)

The portable `SKILL.md` names no document — this is where the design-of-record set is pinned.

* Design of record (what the system is): `<docs/....md>`
* Runtime/flow of record: `<docs/....md>`
* Mapping / decision log: `<docs/....md>`
* Build order & sequencing: `<the tracker — Issues as large steps, Tasks as slices — per
  docs/repo_rules.md §2/§3>`

## Tracker

* Host: `<https://gitlab.example.com>` — project `<group/path>`, id `<n>`.
* Label schema, `status::*` lifecycle, ownership: `docs/repo_rules.md` §2/§3.
* `<Any project-specific board/filter the Architect is expected to watch, e.g. the handoff::done
  inbox filter URL.>`

## Release mechanics

* Version single-source, checklist, SemVer policy: `docs/repo_rules.md` §12.
* `<Anything the Architect does by hand at a cut that the checklist cannot express.>`

## Task-close parameters (`.claude/task-close.md`)

* Severity thread-tag bindings: review — `<[Blocker] / [Major] / [Minor]>`; QA —
  `<[bug][Blocker] / ...>`. (Authoritative copies live in the Reviewer/QA `project_patterns.md`.)
* Route/status taxonomy: `docs/repo_rules.md` §3.
* Dashboard / reporting specifics: `<where reports are rendered, or "none">`.
* Deltas from the portable procedure: `<list them, or "none">`.
