<!-- id: freeze-procedure -->
# Modules — freezing a module (Architect, §3) <!-- check-references: allow -->

Read when you propose, run or re-run a freeze. Before using the rules below, read `.claude/module-lifecycle_overrides.md` when it exists: a plain section `## 3.` there replaces every rule below wholesale, and a section `## 3. (amend)` changes only the points it opens with `Replaces <name>:` or `Adds:` (every unstated rule stays in force; a `Replaces` naming a rule that does not exist is a HALT).

**Entry criteria — all of them; there is no partial freeze.**

1. Every Task carrying the module's `module::<name>` label is closed.
2. The expensive leg of the quality gate has been run at the freeze checkpoint and is clean (`manifesto.md#commit-discipline`, `workflow.md#commit-discipline`).
3. The module has an oracle: invariant tests that define "still correct" exist and are green. A module with no oracle cannot be frozen.
4. Its public contract is documented where the document set of record says it belongs.
5. The last review recorded zero open Blocker and zero open Major findings (the four-level severity scale of `reviewer/SKILL.md`: Blocker / Critical / Major / Minor).
6. The module's public API surface has been reviewed once, specifically for naming and contract stability. Leave a trace: a ledger entry, or a Task/MR reference on the freeze proposal.
7. Every remaining Bucket-B item is resolved by decision: a `closed-by-decision` or `WONTFIX` ledger entry with a one-line rationale. No open Bucket-B item survives a freeze.

**Freeze order — fixed, in this sequence.**

1. Land the final batch that resolves what is still open by decision, not by another iteration: clear the remaining Bucket-B items into the ledger (criterion 7).
2. Encode the recurring Bucket-A invariants as green tests (criterion 3).
3. Run the documentation pass over the module's public surface (criteria 4 and 6).
4. Only then mark the module Frozen on the module map.

**Recommended:** a correctness-only review pass immediately before the freeze — ignore style and documentation, hunt only for correctness defects against the module's contract. It is not an entry criterion unless `.claude/module-lifecycle_overrides.md` §3 makes it one. <!-- check-references: allow -->

**Re-freeze:** run this whole procedure from the top, after a re-open to Active.
