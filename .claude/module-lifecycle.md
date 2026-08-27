<!-- VENDORED from agent-core@v2.0.1 — do not edit here; open a task in agent-core -->
# Module Lifecycle & Review Closure (portable)

**Portable across projects; it carries no project facts.** It reaches every consumer only via the
vendoring mechanism — `bootstrap.sh` at a pinned tag, landing at `.claude/module-lifecycle.md` with a
`VENDORED` header — never by hand-copying. Local edits in a consumer are prohibited (and CI-blocked by
`instructions-drift` where the `tooling` layer is vendored); a fix lands in agent-core's
`core/module-lifecycle.md` and reaches a consumer through the next deliberate re-vendor.

This file and its project-owned counterpart are imported into `AGENTS.md` as **Part 3** and loaded
every session — unless this project has no modules and imports that counterpart alone. They answer one
question, and only that one: **when does review on a piece of the codebase stop?** Everything else —
how work is tracked, branched, committed and merged — is `workflow.md`; what the codebase *is* is
`AGENTS.md` Part 2.

---

## The two-file seam (read before §0)

| File | Vendored? | Holds |
|---|---|---|
| `.claude/module-lifecycle.md` | **yes** — drift-guarded, updated by re-vendoring | this file: the model |
| `.claude/module-lifecycle_overrides.md` | no — project-owned, seeded once by `bootstrap.sh` | this project's **deviations**, including "not applicable here" |

Same seam as `workflow.md` / `workflow_overrides.md`, and the same two non-negotiable rules:

* **Precedence is absolute and unconditional: the project file always wins.** Where the overrides file
  speaks about a section, it **replaces that section wholesale** — no partial merge, no "spirit of the
  rule", no negotiation. Where it is silent, this file is the contract verbatim.
* **The overrides file numbers its sections by the section it replaces**, not by its own sequence: an
  override of §4 is called §4 even if it is the only section in the file. The portable layer references
  these sections **by number** — a numbering mismatch makes every such reference lie silently. For the
  same reason: **do not renumber the sections below** and do not remove one.

**Switching the whole model off costs one line.** A project with no modules overrides §0 and nothing
else here applies — see §0.

## 0. Applicability **(referenced by number — keep)**

This model binds any codebase that has **modules**: parts of the source tree that are built, tested,
reviewed and declared done *as a whole*, and that other parts consume through a stated contract.

* **Default (this file, unoverridden): the project has modules, and §1-§5 bind every role.**
* A project without them — one deployable artifact with no internal contract, a single package, a
  docs-or-prose repository — records that in `module-lifecycle_overrides.md` §0, in one line. The rest
  of this file is then inert: nothing is ever frozen, no review mandate is narrowed, no `module::*`
  label exists.
* **The axis is the SHAPE of the codebase, never its language.** A polyglot monorepo of packages gets
  this model; a single-module service does not, whatever it is written in. What differs per stack are
  the build and test commands, and those live in `stack/<name>/` and `project_params.md` — never here.

## 1. The Module Map **(referenced by number — keep)**

* **Which modules exist, what each is responsible for, and what state each is in** (§2) is a project
  fact. It is recorded in the project's own documents — `project_params.md` ("Document set of record")
  names which one, and in practice it is the Architect's `project_patterns.md` module map or
  `AGENTS.md` Part 2. It is never restated here, and never guessed by an agent.
* Each module has exactly one **`module::<name>`** tracker label (`workflow.md` §2). Only the Architect
  creates one, after asking the user; **an agent MUST NOT invent a `module::*` label** to make a Task
  fit.
* **One change = one module** (`manifesto.md` §6). A Task that turns out to require a second module
  STOPS and asks — the freeze state of the second module is exactly the kind of thing that makes that
  question expensive to answer after the fact.
* A part of the tree that is **not on the map has no state**: treat it as Active and say so in the
  report, rather than assuming a freeze nobody recorded.

## 2. The Two States: Active and Frozen **(referenced by number — keep)**

**Active** — under construction. Its contract may still change, and the **full review mandate**
applies: every finding is actionable and any finding may block the merge (§4).

**Frozen** — declared complete for its current scope: the contract is stable, the Tasks are closed, the
oracle is green (§3). A Frozen module is **not read-only and not archived** — it is **narrow**:

* review closes on **Bucket A only** (§4);
* the change surface is a defect fix, or an explicit recorded re-open to Active (§5).

**Why the narrowing exists.** A stable module attracts unbounded "while we are here" polish, and a
review with no terminating condition is a review nobody finishes — the module is re-litigated on every
MR that brushes past it. Bucket A is a terminating condition that a machine can check, which is the
only kind that survives contact with a real backlog. Freezing is not a reward, not a quality badge and
not a ban on touching the code; it is where review stops.

## 3. Freezing a Module **(referenced by number — keep)**

**Entry criteria — ALL of them. There is no partial freeze.**

1. Every Task carrying that `module::<name>` is closed.
2. The **expensive leg** of the quality gate has been run *at the freeze checkpoint* and is clean
   (`manifesto.md` §7, `workflow.md` §5) — the freeze is one of the checkpoints that leg fires at (see
   those two sections for the current, authoritative set), precisely so a module is never frozen on the
   cheap leg alone.
3. The module has an **oracle**: the invariant tests that define "still correct" exist and are green.
   A module with no oracle **cannot be frozen** — narrowing review to an empty bucket is not narrowing,
   it is disabling review.
4. Its public contract is documented where the document set of record says it belongs.
5. **The last review recorded zero open Blocker and zero open Major findings**, on the canonical
   four-level severity scale (`reviewer/SKILL.md` §5, `qa/SKILL.md` §5): Blocker / Critical / Major /
   Minor. Of the criteria in this list, this is the one that can be **checked against a number** instead
   of judged — it names an exact count, not a qualitative state.
6. **The module's public API surface has been reviewed once, specifically for naming and contract
   stability** — a distinct pass from criterion 4's documentation, and from the correctness-only pass
   recommended below. Like its siblings in this list, this pass leaves a trace: recorded as a ledger
   entry (§4) or a Task/MR reference on the freeze proposal.
7. **Every remaining Bucket-B item is explicitly resolved** — either a `closed-by-decision` or a
   `WONTFIX` entry in the module's decision ledger (§4), each carrying a one-line rationale. No open
   Bucket-B item silently survives a freeze: an item nobody has closed either way is not evidence the
   module is ready, it is evidence nobody has looked yet.

**Freeze order — fixed, in this sequence, not left to the freezer's discretion:**

1. Land the final batch resolving what is still open **by decision, not by another round of
   iteration** — clearing remaining Bucket-B items into the ledger (§4) as `closed-by-decision` or
   `WONTFIX` entries (criterion 7), not by re-reviewing them again hoping for a different verdict.
2. Encode the recurring Bucket-A invariants as green tests — turning criterion 3's oracle from a
   declared property into one that is actually exercised.
3. Run the documentation pass over the module's public surface (criteria 4 and 6).
4. Only then mark the module Frozen.

**Why this order, and not some other order that touches the same four things.** Silencing the reviewer —
landing the decision batch, step 1 — before the automated safety net of step 2 exists does not close
Bucket A, it hides it: a Bucket-A finding with no oracle behind it yet is still open, whatever a
reviewer was told to stop reporting.

**Recommended: a correctness-only review pass immediately before freezing.** Ignore style and
documentation for this one pass; hunt only for correctness defects against the module's contract. A
clean pass is the evidence that what remains genuinely is Bucket B — judgment, not a correctness gap
wearing Bucket B's label because nobody looked hard enough. This pass is recommended, not itself an
entry criterion: a project that wants it as a hard gate says so in `module-lifecycle_overrides.md` §3.

**Who.** The **Architect** proposes the freeze, and it is surfaced to the user like a release cut — a
freeze is a deliberate, recorded decision, never a silent one. The new state goes on the module map
(§1) the moment it is agreed. A freeze is also a **release-readiness trigger** (`workflow.md` §12,
`architect/SKILL.md` §7): a module reaching Frozen is one of the standing reasons to ask whether it is
time to cut a version.

**No implicit freeze.** A module does not become Frozen because it has been quiet, because its Issue
closed, or because someone called it "done" in a chat. Absent a recorded state it is Active (§1).

## 4. Review Closure: Bucket A / Bucket B **(referenced by number — keep)**

Every review or QA finding falls into exactly one bucket, and the test is mechanical — **is there an
oracle?**

* **Bucket A — a finding with an oracle.** Something already fails, or can be made to fail on demand: a
  compiler error or warning, a finding from the project's lint/static-analysis gate, a failing invariant
  test, a reproducible defect against a documented contract, a violation of a rule written in this
  contract. Closure is mechanical: the oracle goes green. QA's committed red test (`workflow.md` §6) is
  the canonical Bucket-A artifact.
* **Bucket B — a finding with no oracle.** Judgment: naming, decomposition, a cleaner shape,
  speculative generality, behavior nobody specified. Bucket B is legitimate and often the most valuable
  half of a review — but nothing mechanical can say when it is closed, which is exactly why it is
  bounded by module state.

**The closure rule:**

| Module state | Bucket A | Bucket B |
|---|---|---|
| **Active** | blocks — resolve before merge | blocks — the full review mandate applies |
| **Frozen** | blocks — unchanged | **does not block** |

On a Frozen module the Reviewer still **opens** the Bucket-B thread — the trace is the point — and
immediately **self-resolves** it as non-blocking (`reviewer/SKILL.md` §5), then names it in the final
summary to the Architect, who decides whether it earns its own Task. It never becomes a rework round
against the current MR.

**The Bucket-B decision ledger.** A Bucket-B finding closed **by decision** rather than by an oracle
does not simply vanish once its thread is self-resolved — it is recorded, so a freeze can be audited
later and the same finding is never re-reported against a module that has already settled it. Each
entry names, at minimum:

* the module and the finding, in one line — specific enough that a later reviewer recognizes it as the
  same finding, not a fresh one that merely reads similarly;
* the decision — **closed-by-decision** (accepted as-is, not going to change) or **`WONTFIX`** — and its
  one-line rationale (§3's entry criterion 7);
* who decided it, and when.

**A re-open (§5) that touches the same module adds to the ledger; it never edits or removes an existing
entry.** Where a re-open's own scope would otherwise call a prior decision back into question, the
re-open states explicitly which entries it does **not** reopen — silence is not evidence a decision
still holds, an explicit statement is.

**A reviewer MUST NOT re-report a finding already present in the module's ledger against that module
while it is Frozen** — checking the ledger before opening a Bucket-B thread is part of this section's
Frozen-module review closure, exactly as checking the oracle is part of Bucket A's. This is the rule the
ledger exists to buy: without it, the ledger is a diary nobody consults and every freeze re-litigates
the findings the previous one already settled.

**Where a project keeps its ledger is a project fact**, recorded in `module-lifecycle_overrides.md`,
next to the module map it sits beside (§1).

**Two rules that keep this honest:**

* **The bucket is a property of the finding, not of the reviewer's confidence.** "I am certain this is
  wrong, but nothing can demonstrate it" is Bucket B. A Bucket-A claim MUST name its oracle — the
  command, the test, the gate line.
* **A Bucket-B finding is never promoted by rewording it.** The one legitimate path from B to A is
  writing the invariant test that captures it and watching it fail — normally as its own Task, on a
  module re-opened per §5.

## 5. Changing a Frozen Module **(referenced by number — keep)**

* **A defect fix is normal and does not thaw the module.** It lands on an ordinary Task branch and is
  reviewed under §4's narrowed closure; the state stays Frozen.
* **New scope requires an explicit re-open to Active**, decided and recorded exactly like a freeze
  (§3) and **before** the implementing Task is dispatched. An MR that quietly grows the scope of a
  Frozen module is itself a Bucket-A finding: it violates this section, which is an oracle.
* **Re-freezing runs §3 from the top**, expensive leg included. A module never falls back into Frozen
  just because the work stopped.
