# Modules — Coder

Applies to a project with modules. Before using the rules below, read `.claude/module-lifecycle_overrides.md` when it exists: a plain section `## N.` there replaces every rule tagged `§N` below wholesale, and a section `## N. (amend)` changes only the points it opens with `Replaces <name>:` or `Adds:` (every unstated rule stays in force; a `Replaces` naming a rule that does not exist is a HALT); an active `§0` "not applicable" switches this file off. <!-- check-references: allow -->

* §1 One Task changes one module. When the Task needs a second module, STOP: list the modules and the change in each, and wait for the user's approval.
* §1 Read the module's state on the module map, in the document `project_params.md#document-set-of-record` names. Never guess a state.
* §1 A part of the tree that is not on the map has no state: treat it as Active and say so in your summary.
* §2 A Frozen module is narrow, not read-only: change it only to fix a defect.
* §5 Never widen the scope of a Frozen module. New scope needs a recorded re-open to Active made before your Task was dispatched; when the Task needs it and none is recorded, STOP and ask.
