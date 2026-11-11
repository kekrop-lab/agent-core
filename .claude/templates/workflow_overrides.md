<!-- VENDORED from agent-core@v2.24.3 — do not edit here; open a task in agent-core -->
# Workflow Overrides — this project's deviations from the vendored methodology

**Project-owned. Not vendored, not drift-guarded — edit this file freely.** It ships once, seeded by
`bootstrap.sh` into `.claude/workflow_overrides.md` when that file does not exist yet; a later re-sync
never overwrites it. (The copy under `.claude/templates/` *is* vendored — never edit that one.)

This file is the project-side half of the workflow seam:

* `.claude/workflow.md` — the vendored methodology.
* **this file** — where this project does something **different**.
* `.claude/project_params.md` — this project's coordinates and values.

## How this file is read (the two rules that make it work)

1. **Precedence is absolute and unconditional: this file always wins.** A plain `## N.` section written here
   **replaces the vendored section of the same number wholesale** (the default) — no "spirit of the
   rule", no negotiation. A section headed `## N. (amend)` (a title may follow the marker) changes only the points it
   states, each opening with `Replaces <name>:` (the vendored bullet's leading bold phrase, or its first
   words quoted) or `Adds:` (never naming a vendored point); every unstated point stays in force
   verbatim, and a `Replaces` naming a point absent from the vendored section is a HALT, never read as an
   addition. Write a partial edit ("§N applies, except ...") as an amend section, or the rest of §N is dropped. Where this
   file is silent, `workflow.md` is the contract verbatim.
2. **Number each section by the vendored section it replaces**, never by its own sequence. An override
   of `workflow.md#commit-discipline` is written here as `## 5.` even if it is the only section in the file. The
   portable layer references those sections **by number**; numbering them 1, 2, 3 as they are added
   makes every such reference lie silently.

Keep an override to the smallest section that carries the change, and say *why* — a deviation without a
reason is indistinguishable from a mistake, and the next reader will "fix" it.

---

## No repository-specific deviations

This project follows the vendored methodology (`.claude/workflow.md`) as written, with no
deviations. Its concrete values — tracker host, project id, label vocabulary, gate commands, agent
identities — are **not** deviations and are **not** recorded here: they live in
`.claude/project_params.md`.

Delete this section as soon as the first real override is written below.

---

## Writing an override — worked shapes (delete what you do not use)

The three shapes below are the ones that actually occur. They are examples, not active rules: an
override only takes effect once you delete the "No repository-specific deviations" section above and
write your own, using the vendored section's own number as the heading.

<!--
<!-- id: commit-discipline-override -->
## 5. Commit Discipline & Proof of Work — override

The cheap leg is **scoped**, not universal: `<gate command>` reports on `<subtree>` only, so it is
required before a commit that touches `<subtree>` and is not run otherwise. A change outside it has no
cheap leg. Reason: `<why — e.g. the repository ships prose and shell, there is no compiler>`.
The expensive leg is N/A here: `<reason>`.

Or, where there is no standing cheap leg at all — `<why — e.g. the repository ships prose and shell,
there is no compiler>` — this override records only that absence; it does not, and cannot, waive
`workflow.md#commit-discipline`'s per-Task obligation that follows from it. Each Task's own description still names
its oracle (the command to run, the host to check, the file to diff) or states explicitly that no
mechanical check exists and the Reviewer's read is the gate — dropping the standing gate must never
drop proof of work along with it.

<!-- id: dispatch-override -->
## 11. Orchestrated Dispatch — override

Roles dispatched in this project: `<list>`. **`<role>` is not dispatched** — `<reason, e.g. there is
no execution oracle to verify against>`; its `project_patterns.md` records that stance explicitly, so
the role's own fail-stop does not fire on an empty file.

<!-- id: release-override -->
## 12. Release & Versioning — override

Steps this project removes, adds or reorders are declared under `releasePlan` in its MCP config file (the
`release_plan` tool walks them, each removal recorded with its reason), not here. Record here only a
release deviation that configuration cannot express: `<what, and why it belongs to this project — or
delete this section>`.
-->
