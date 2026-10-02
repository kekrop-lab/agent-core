# Decision — the module lifecycle is the opt-in `stack/modules` layer (#729)

Origin: #715 (the universal core), decided with the user on 2026-10-02. Absorbs #733.

## Problem

`core/templates/AGENTS.md` used to import `core/module-lifecycle.md` (13 678 chars) and the overrides template
`core/templates/module-lifecycle_overrides.md` (4 383 chars, more than half of it authoring guidance) into
the always-loaded chain, so every session of every role in every consumer carried about 18K chars of module
lifecycle — two thirds of the universal core — whether or not the project had modules, and whatever the role.
The module-label rule was scattered across the lifecycle model, `core/workflow.md` §2, `label_create` and
`/onboard`.

## Decision

1. **A layer, not a core.** The model moved to `stack/modules/`, vendored only when a consumer selects it in
   `--layers`, read through the same generic `index.md` role table the stack layers use. A consumer without
   the layer receives no module, freeze or review-closure text.
2. **One file per role, one imperative line per rule.** `coder.md`, `review-closure.md` (Reviewer and QA),
   `architect.md` and, on demand, `freeze.md`. Every rule keeps its old section number as a `§N` tag.
3. **The override seam is unchanged in meaning.** `.claude/module-lifecycle_overrides.md` is still
   project-owned and still wins: a `## N.` section replaces every rule tagged `§N`, wholesale. Each role file
   opens by telling its role to read it. Section numbers are kept so an existing consumer override keeps
   meaning what it meant. The file is no longer imported into `AGENTS.md`; its template moved into the layer
   (seeded only when the layer is selected) and its authoring guidance into `stack/modules/README.md`.
4. **The module-label rule lives in `architect.md`.** A project without modules never sees it;
   `label_create` keeps refusing `module::*` for a project that declares `"noModules": true`, and keeps the
   user-agreement rule in its own description.
5. **Loud failure for the silent flip.** A consumer synced before the layer existed loses
   `.claude/module-lifecycle.md` (pruned as stale) and keeps a dangling `@module-lifecycle.md` import. The
   end of a `bootstrap.sh` run warns about the dangling import, and about a project that shows signs of
   modules (an override file with no active `## 0.` section, or a filled `## Module map` in the Architect's
   `project_patterns.md`) while the layer is not selected and `"noModules": true` is not declared. The
   third sign the task named — `noModules` merely not set — is used only as the silencing condition: the
   shipped config template carries `"noModules": false`, so treating it as a sign on its own would warn every
   fresh consumer.
6. **The manifesto text left too (#735).** The `core/manifesto.md` rules this decision first left in place — the
   multi-module edit lock (old §6) and the freeze wording of the expensive gate leg (old §7) — had already been
   dropped by the one-line compression (#715); their rule lives in `stack/modules/coder.md` §1 and
   `stack/modules/freeze.md`. The manifesto keeps the gap at §6 (no reference to it remains), and the remaining
   "freeze" / "cross-module" wording in `core/workflow.md` §5 and `core/templates/project_params.md` is now neutral.

## Rationale kept out of the instructions

* **Why the Frozen narrowing exists.** A stable module attracts unbounded "while we are here" polish, and a
  review with no terminating condition is a review nobody finishes: the module is re-litigated on every MR
  that brushes past it. Bucket A is a terminating condition a machine can check, the only kind that survives a
  real backlog. Freezing is not a reward, not a quality badge and not a ban on touching the code; it is where
  review stops.
* **Why the freeze order is fixed.** Silencing the reviewer (landing the decision batch, step 1) before the
  automated safety net of step 2 exists does not close Bucket A, it hides it: a Bucket-A finding with no oracle
  behind it yet is still open, whatever a reviewer was told to stop reporting.
* **Why a module with no oracle cannot be frozen.** Narrowing review to an empty bucket is not narrowing, it
  is disabling review.
* **Why the ledger exists.** A Bucket-B finding closed by decision must not vanish with its resolved thread:
  recorded, a freeze can be audited later and the same finding is never re-reported; without the "do not
  re-report" rule it is a diary nobody consults and every freeze re-litigates what the previous one settled.
* **Why a re-open states which entries it does not reopen.** Silence is not evidence a decision still holds.
* **Why the one-module rule asks before acting.** The freeze state of the second module is exactly what makes
  the question expensive to answer after the fact.
* **Why §3 criterion 5 is a number.** It is the one criterion that can be checked against a count instead of
  judged.
* **Why the expensive leg runs at the freeze.** So a module is never frozen on the cheap leg alone.
* **Why the axis is the shape of the codebase.** A polyglot monorepo of packages has modules; a single-module
  service does not, whatever it is written in. Build and test commands differ per stack and live in
  `stack/<name>/` and `project_params.md`.
* **Why the override is numbered by the rule it replaces.** The layer refers to its rules by number; a
  sequential numbering makes every such reference lie silently.

## Rule inventory — where every rule of the old `core/module-lifecycle.md` went

| Old § | Rule | New place |
|---|---|---|
| seam | The overrides file is project-owned and wins; a section replaces the model's section of the same number wholesale | every role file's opening line; `stack/modules/README.md` "The override file"; the seeded template |
| seam | Number override sections by the section they replace; never renumber the model's sections | `stack/modules/README.md`; the seeded template; the `§N` tags themselves |
| seam | Switching the model off costs one line | `architect.md` §0; `README.md` worked shape "No modules" |
| 0 | The model binds a codebase with modules (parts built, tested, reviewed and declared done as a whole, consumed through a stated contract) | `architect.md` §0; `README.md` "Who needs this layer" |
| 0 | A project without modules records that in one line and nothing else applies | `architect.md` §0 (the layer is dropped from `--layers`); every role file ("an active `§0` switches this file off") |
| 0 | The axis is the shape of the codebase, never its language | `architect.md` §0; `README.md` |
| 1 | Which modules exist, their responsibility and state are a project fact in the document set of record, never guessed | `architect.md` §1; `coder.md` §1; `review-closure.md` §1 |
| 1 | Exactly one `module::<name>` label per module, created only after asking the user, by the Architect | `architect.md` §1 |
| 1 | One change = one module; a Task that needs a second STOPS, lists the modules and the change in each, and asks | `coder.md` §1; `architect.md` §1 (cut Tasks to one module) |
| 1 | A part of the tree not on the map is Active, and the report says so | `coder.md` §1; `review-closure.md` §1; `architect.md` §1 |
| 2 | Active: contract may change, full review mandate applies | `architect.md` §2; `review-closure.md` §2 |
| 2 | Frozen: declared complete, contract stable, narrow rather than read-only; review closes on Bucket A only; change surface is a defect fix or a recorded re-open | `architect.md` §2; `coder.md` §2; `review-closure.md` §2 |
| 2 | Why the narrowing exists | this file |
| 3 | Entry criteria 1-7, all of them, no partial freeze | `freeze.md` |
| 3 | Fixed freeze order, 1-4 | `freeze.md` |
| 3 | Why this order | this file |
| 3 | Recommended correctness-only pass before freezing; a project may make it a hard gate in its §3 override | `freeze.md` |
| 3 | The Architect proposes a freeze and surfaces it to the user like a release cut; the state goes on the map when agreed | `architect.md` §3 |
| 3 | A freeze is a release-readiness trigger | `architect.md` §3 (and removed from the Architect core's trigger list) |
| 3 | No implicit freeze; absent a recorded state a module is Active | `architect.md` §2 |
| 4 | Bucket A (oracle) and Bucket B (no oracle) definitions; QA's committed red test is the canonical A artefact | `review-closure.md` §4 |
| 4 | Closure table: Active blocks on A and B; Frozen blocks on A only | `review-closure.md` §2/§4 |
| 4 | On a Frozen module open the Bucket-B thread, self-resolve it as non-blocking, name it in the summary; never a rework round | `review-closure.md` §4 (and removed from the Reviewer core) |
| 4 | The Architect decides whether such a finding earns its own Task | `architect.md` §4 |
| 4 | The decision ledger: entry fields, `closed-by-decision` / `WONTFIX`, who and when | `architect.md` §4 |
| 4 | A re-open adds to the ledger, never edits or removes; states which entries it does not reopen | `architect.md` §5 |
| 4 | A reviewer never re-reports a ledger finding on a Frozen module; check the ledger before opening a Bucket-B thread | `review-closure.md` §4 |
| 4 | The ledger's location is a project fact | `review-closure.md` §4; `architect.md` §4 |
| 4 | The bucket is a property of the finding, not of confidence; a Bucket-A claim names its oracle | `review-closure.md` §4 |
| 4 | A Bucket-B finding is never promoted by rewording; the path from B to A is a failing invariant test, normally its own Task on a re-opened module | `review-closure.md` §4 |
| 5 | A defect fix is normal and does not thaw the module | `architect.md` §5; `coder.md` §2 |
| 5 | New scope needs an explicit, recorded re-open to Active before the implementing Task is dispatched | `architect.md` §5; `coder.md` §5 |
| 5 | An MR that quietly grows a Frozen module's scope is a Bucket-A finding | `review-closure.md` §5 |
| 5 | Re-freezing runs §3 from the top, expensive leg included; work stopping never re-freezes | `architect.md` §5; `freeze.md` |

Other module rules found outside the model file:

| Where | Rule | New place |
|---|---|---|
| `core/workflow.md` §2 | Tasks carry `module::<...>` where applicable | removed; `architect.md` §1 |
| `core/workflow.md` §2 | `module::<...>` — the model defines a module and its Active/Frozen meaning | removed; `architect.md` §0-§2 |
| `core/workflow.md` §2 | A project with no modules declares `"noModules": true` so `label_create` refuses `module::*` | `architect.md` §0; `stack/modules/README.md`; the config template and `/onboard` |
| `core/workflow.md` §1 | The per-module review-closure model is out of the workflow's scope | removed with the model |
| `core/workflow.md` §5 | The expensive leg fires at the freeze checkpoint | `freeze.md` criterion 2; §5 now names the release checkpoint and "any other checkpoint the project declares" |
| `core/workflow.md` §7 | A follow-up needing a new `module::*` label is described in prose | `architect.md`; §7 keeps the rule for `kind::*` and any other user label |
| Coder core | Never change more than one module in one Task | `coder.md` §1 (removed from the core) |
| Reviewer core | On a Frozen module an observation without an oracle goes in the final message instead of blocking | `review-closure.md` §4 (removed from the core) |
| Architect core | A module freezing is a release-readiness trigger; the project map names a module map | `architect.md` §3 (both removed from the core) |
| `core/templates/project_params.md` | The `module::` label slot; the module-lifecycle document-set entries; the module-map paragraph | removed; the layer's role files point at the document set of record |
| `core/templates/project_patterns/architect.md`, `reviewer.md` | A `## Module map` section; a "Module lifecycle" line | removed; `/onboard` writes the map when the answer is "modules" |

## Budget

The universal core dropped from 27 100 to 8 435 chars (`scripts/core-budgets.json`); the layer's per-role load
is the role's own file only.
