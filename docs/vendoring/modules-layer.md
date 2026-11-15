### VEN-MOD-1 — The module lifecycle is an opt-in layer, not part of the universal core
- **kind:** info

The module lifecycle model and its overrides template are not imported into the always-loaded chain: that would put module text, about two thirds of the universal core, into every session of every role whether or not the project had modules.
The model lives in `stack/modules/`, vendored only when a consumer selects it in `--layers`, and read through the same generic `index.md` role table the stack layers use. A consumer without the layer receives no module, freeze or review-closure text.

### VEN-MOD-2 — The modules layer has one file per role and every rule keeps its old section number
- **kind:** info

Files: `coder.md`, `review-closure.md` (Reviewer and QA), `architect.md` and, on demand, `freeze.md`; one imperative line per rule, each tagged `§N` with its old section number.
Old rule homes: section 0 (scope) in `architect.md`; section 1 (modules map, one change is one module) in `architect.md`, `coder.md`, `review-closure.md`; section 2 (Active and Frozen) in all three; section 3 (entry criteria, fixed freeze order) in `freeze.md`; section 4 (Bucket A and B, decision ledger) in `review-closure.md` and `architect.md`; section 5 (defect fix, re-open, re-freeze) in `architect.md`, `coder.md`, `review-closure.md`, `freeze.md`.

### VEN-MOD-3 — A numbered section of the project-owned override file replaces or amends the rules tagged with that number
- **kind:** info
- **depends:** VEN-SEAM-20, VEN-SEAM-21, VEN-SEAM-22

`.claude/module-lifecycle_overrides.md` is project-owned and wins: a `## N.` section replaces every rule tagged `§N` wholesale, and a `## N. (amend)` section changes only the rules it states, each as `Replaces <name>:` or `Adds:`, while every other rule tagged `§N` stays in force verbatim. The two forms, the naming of an amended rule and the HALT on a missing name are those of VEN-SEAM-20, VEN-SEAM-21 and VEN-SEAM-22. Each role file opens by telling its role to read it. Sections are numbered by the rule they replace and never renumbered, so an existing consumer override keeps meaning what it meant and a sequential numbering cannot make references lie silently.
The file is not imported into `AGENTS.md`. Its template lives in the layer, and the authoring guidance in `stack/modules/README.md`.

### VEN-MOD-4 — The overrides file is seeded only when the modules layer is selected
- **kind:** req

`.claude/module-lifecycle_overrides.md` is seeded from `.claude/stack/modules/templates/module-lifecycle_overrides.md`, only when the layer is selected, and ships filled with "no deviations". A project without modules records that with `"noModules": true` and does not select the layer.

### VEN-MOD-5 — The module-label rule lives in the architect file of the layer
- **kind:** info

A project without modules never sees the rule. `label_create` keeps refusing `module::*` for a project that declares `"noModules": true`, and keeps the user-agreement rule in its own description.

### VEN-MOD-6 — A bootstrap run warns about a dangling module-lifecycle import in a consumer synced before the layer existed
- **kind:** req

Such a consumer has its vendored `.claude/module-lifecycle.md` pruned as stale and keeps an `@module-lifecycle.md` import in its own `.claude/AGENTS.md` that loads nothing. The module-lifecycle state check at the end of `bootstrap.sh` warns about that import.

### VEN-MOD-7 — A bootstrap run warns when a project shows signs of modules while the layer is not selected
- **kind:** req

Signs: an override file with no active `## 0.` section, or a filled `## Module map` in the Architect's `project_patterns.md`, with `"noModules": true` not declared. A config that merely does not set `noModules` is used only as the silencing condition and is never a sign on its own: the shipped config template carries `"noModules": false`, so it would warn every fresh consumer.

### VEN-MOD-8 — Module rules live in the layer files, not in the manifesto, the cores or the templates
- **kind:** info

The multi-module edit lock and the freeze wording of the expensive gate leg are in `stack/modules/coder.md` section 1 and `freeze.md`, not in `core/manifesto.md`, which keeps the gap at section 6. The Coder, Reviewer and Architect cores carry no one-module, Frozen-observation or freeze-trigger lines.
`core/workflow.md` sections 1, 2, 5 and 7 and `core/templates/project_params.md` say nothing module-specific; `/onboard` writes a `## Module map` into the Architect's `project_patterns.md` only when the answer is "modules".

### VEN-MOD-9 — Frozen narrows review to the checkable bucket because unbounded review never terminates
- **kind:** info

A stable module attracts unbounded polish, and a review with no terminating condition is re-litigated on every MR that brushes past it. Bucket A (a finding with an oracle) is a terminating condition a machine can check. Freezing is not a reward, a quality badge or a ban on touching the code; it is where review stops.
A module with no oracle cannot be frozen: narrowing review to an empty bucket disables review.

### VEN-MOD-10 — The freeze order is fixed so that silencing the reviewer never hides an open Bucket A
- **kind:** info

Landing the decision batch (step 1) before the automated safety net of step 2 exists would hide Bucket A, not close it: a finding with no oracle behind it yet is still open whatever the reviewer was told to stop reporting.
The expensive leg runs at the freeze so a module is never frozen on the cheap leg alone. Entry criterion 5 is a number because it is the one criterion checked against a count instead of judged.

### VEN-MOD-11 — The decision ledger keeps a closed Bucket B finding auditable and a re-open names what it does not reopen
- **kind:** info

A Bucket-B finding closed by decision must not vanish with its resolved thread: recorded, a freeze can be audited later and the finding is never re-reported; without the "do not re-report" rule the ledger is a diary nobody consults and every freeze re-litigates the previous one.
A re-open states which entries it does not reopen, because silence is not evidence a decision still holds.

### VEN-MOD-12 — A second module in a Task is asked about before acting and the axis is the codebase shape
- **kind:** info

The freeze state of the second module is what makes the question expensive to answer after the fact, so a Task that needs one stops and asks. The axis for having modules is the shape of the codebase, never its language: a polyglot monorepo of packages has modules, a single-module service does not. Build and test commands per stack live in `stack/<name>/` and `project_params.md`.

### VEN-MOD-13 — Section 6 of the layer's architect file names the home of each cross-cutting concern before a module's Task is ready
- **kind:** req
- **depends:** VEN-MOD-2, VEN-MOD-3

`stack/modules/architect.md` carries the rule as its own section `§6`, so a consumer `## 1.` override of the module map cannot drop it silently; `module-lifecycle_overrides.md` can replace or amend `§6` like any other section (VEN-MOD-3).
The rule applies before `status::ready` of (a) the Task that creates a module and (b) a Task that brings into an existing module a cross-cutting concern that module did not need before. Sections `§0` to `§5` keep their numbers (VEN-MOD-2).

### VEN-MOD-14 — For each cross-cutting concern a module needs, the Architect names its source module and package or records that the module owns it
- **kind:** req

The list of concerns is the consumer's own (examples: caller identification, authorization, error answers, paging, idempotency, locale), kept in its design of record (`project_params.md#document-set-of-record`), beside the module map.

### VEN-MOD-15 — A consumer with no cross-cutting concerns record gets one built with the user at the first Task the rule applies to
- **kind:** req

When the consumer has no such record yet, the Architect builds it with the user at the first Task the rule applies to and records it before that Task goes to `status::ready`.

### VEN-MOD-16 — A concern whose only implementation is private to another module is a design decision for the user
- **kind:** req

The decision is to move the implementation to a shared, public place, or to let the new module own the concern. It is recorded on the Task and is never left for the implementer to discover.

### VEN-MOD-17 — A new cross-cutting concern adds a row to the record
- **kind:** req

Each new concern adds a row to the consumer's cross-cutting concerns record.
