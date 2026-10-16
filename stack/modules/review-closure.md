# Modules — Reviewer and QA: review closure

Applies to a project with modules. Before using the rules below, read `.claude/module-lifecycle_overrides.md` when it exists: a plain section `## N.` there replaces every rule tagged `§N` below wholesale, and a section `## N. (amend)` changes only the points it opens with `Replaces <name>:` or `Adds:` (every unstated rule stays in force; a `Replaces` naming a rule that does not exist is a HALT); an active `§0` "not applicable" switches this file off. <!-- check-references: allow -->

* §1 Read the module's state on the module map, in the document `project_params.md#document-set-of-record` names. A part of the tree that is not on the map is Active.
* §4 Put every finding in exactly one bucket by one test: is there an oracle?
* §4 Bucket A has an oracle: a compiler error or warning, a lint or static-analysis finding, a failing invariant test, a reproducible defect against a documented contract, or a violation of a written rule. It closes when the oracle goes green. QA's committed red test is the canonical Bucket-A artefact.
* §4 Bucket B has no oracle: judgment — naming, decomposition, a cleaner shape, speculative generality, behavior nobody specified.
* §4 A Bucket-A claim names its oracle: the command, the test or the gate line.
* §4 The bucket is a property of the finding, not of your confidence: "certainly wrong, but nothing can demonstrate it" is Bucket B.
* §4 Never promote a Bucket-B finding by rewording it. The one path from B to A is a failing invariant test that captures it, normally written as its own Task on a re-opened module.
* §2 On an Active module every finding is actionable and any finding may block the merge.
* §2 §4 On a Frozen module review closes on Bucket A only: Bucket A blocks, Bucket B does not.
* §4 On a Frozen module still open the Bucket-B thread, then resolve it at once as non-blocking, and name it in your final summary to the Architect, who decides whether it earns its own Task. Never make it a rework round against the current MR.
* §4 On a Frozen module, before opening a Bucket-B thread check the module's decision ledger. Never re-report a finding the ledger already holds for that module.
* §4 The ledger's location is a project fact, recorded in `.claude/module-lifecycle_overrides.md` or beside the module map; look it up, never guess it.
* §5 An MR that grows the scope of a Frozen module without a recorded re-open to Active is a Bucket-A finding.
