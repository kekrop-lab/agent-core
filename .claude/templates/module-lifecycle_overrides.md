<!-- VENDORED from agent-core@v2.0.15 — do not edit here; open a task in agent-core -->
# Module Lifecycle Overrides — this project's deviations from the vendored model

**Project-owned. Not vendored, not drift-guarded — edit this file freely.** It ships once, seeded by
`bootstrap.sh` into `.claude/module-lifecycle_overrides.md` when that file does not exist yet; a later
re-sync never overwrites it. (The copy under `.claude/templates/` *is* vendored — never edit that one.)

This file is the project-side half of the module-lifecycle seam. Both halves are imported into
`AGENTS.md` as **Part 3** and loaded every session — unless this project has no modules and imports
this file alone:

* `.claude/module-lifecycle.md` — the vendored model, §0-§5 (Active/Frozen, Bucket A / Bucket B).
* **this file** — where this project does something **different**.

## How this file is read (the two rules that make it work)

1. **Precedence is absolute and unconditional: this file always wins.** A section written here
   **replaces the vendored section of the same number wholesale** — no partial merge, no negotiation.
   Where this file is silent, `module-lifecycle.md` is the contract verbatim.
2. **Number each section by the vendored section it replaces**, never by its own sequence. An override
   of `module-lifecycle.md` §4 is written here as `## 4.` even if it is the only section in the file.
   The portable layer references those sections **by number**; numbering them 1, 2, 3 as they are added
   makes every such reference lie silently.

Say *why* in every override — a deviation without a reason is indistinguishable from a mistake, and the
next reader will "fix" it.

---

> **Upgrading a project that predates this seam — read before you accept the section below.** If your
> repository used to carry a hand-written `.claude/module-lifecycle.md` (most often a "no modules here"
> stub), re-vendoring has just replaced it with the portable model, and the default below now asserts
> the *opposite* of what that stub said. Nothing checks that flip — it is silent, and it is the real
> hazard here; the overwritten text itself is still in your git history. Carry the old answer over: for
> "no modules", delete the section below and uncomment the one-line §0 further down.

## No project-specific deviations

This project has modules and follows the vendored model (`.claude/module-lifecycle.md` §0-§5) as
written. Its module map, each module's Active/Frozen state, and its Bucket-B decision ledger
(`module-lifecycle.md` §4) are **not** deviations and are **not** recorded here — they live where
`.claude/project_params.md` ("Document set of record") says, next to the module map they sit beside.

Delete this section as soon as you write a real override below.

---

## No modules in this project? Delete the section above and uncomment the one line below

That is the whole answer — the model switches off at §0 and §1-§5 become inert: nothing is ever frozen,
no review mandate is narrowed, and no `module::*` label exists (the vendored `workflow.md` §2 already
says so for a project with no modules — no second override is needed there).

<!--
## 0. Applicability — override

**Not applicable — this project has no modules** (`<reason in one clause>`): §1-§5 are inert here.
-->

## Writing any other override — worked shapes (delete what you do not use)

Examples, not active rules: an override only takes effect once it is uncommented and the "No
project-specific deviations" section above is deleted.

<!--
## 3. Freezing a Module — override

Additional entry criterion before a module may be frozen: `<what, and why this project needs it>`.
The freeze decision is recorded in `<which document>`.

## 4. Review Closure: Bucket A / Bucket B — override

On a Frozen module, `<which class of Bucket-B finding>` blocks after all: `<why — e.g. it is the one
judgment call this project cannot afford to defer>`.

## 4. Review Closure: Bucket A / Bucket B — the ledger's location

This project's Bucket-B decision ledger is kept `<where, if not where "Document set of record" already
says — e.g. inline in this file, right below this line, when the project has no other module-map
document to put it beside>`.

### `<module::name>` ledger

| Date | Finding | Decision | Rationale | Decided by |
|---|---|---|---|---|
| `<YYYY-MM-DD>` | `<one-line finding>` | closed-by-decision / WONTFIX | `<one-line reason>` | `<who>` |
-->
