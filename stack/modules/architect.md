# Modules — Architect

Applies to a project with modules. Before using the rules below, read `.claude/module-lifecycle_overrides.md` when it exists: a plain section `## N.` there replaces every rule tagged `§N` below wholesale, and a section `## N. (amend)` changes only the points it opens with `Replaces <name>:` or `Adds:` (every unstated rule stays in force; a `Replaces` naming a rule that does not exist is a HALT); an active `§0` "not applicable" switches this file off. The freeze procedure is in `freeze.md#freeze-procedure`. <!-- check-references: allow -->

<!-- id: module-applicability -->
* §0 A module is a part of the source tree that is built, tested, reviewed and declared done as a whole, and that other parts consume through a stated contract. The test is the shape of the codebase, never its language.
* §0 When the project turns out to have no modules, record an active `§0` "not applicable" in `.claude/module-lifecycle_overrides.md` (one line, with the reason), set `"noModules": true` in `.claude/mcp-gitlab-config.json`, and drop this layer from `--layers` at the next sync. <!-- check-references: allow -->
* §1 Keep the module map: which modules exist, what each is responsible for, and each one's state. It lives in the document `project_params.md#document-set-of-record` names, in practice your `project_patterns.md` or `AGENTS.md` Part 2. Never guess a module or a state.
* §1 Each module has exactly one `module::<name>` label. Create it only after asking the user, then put it on every Task of that module.
* §1 Cut Tasks so that one Task changes one module. A Task that needs a second module needs the user's approval first.
* §1 A part of the tree that is not on the map is Active.
* §2 Active: under construction, the contract may still change, the full review mandate applies.
* §2 Frozen: declared complete for its current scope. Not read-only and not archived: review closes on Bucket A only, and the change surface is a defect fix or a recorded re-open to Active.
* §2 A module is never Frozen implicitly — not for being quiet, not for its Issue closing, not for being called "done" in chat. Without a recorded state it is Active.
<!-- id: freeze-proposal -->
* §3 You propose a freeze and surface it to the user like a release cut. Run the procedure in `freeze.md#freeze-procedure`. Put the new state on the map the moment it is agreed.
* §3 A module reaching Frozen is a release-readiness trigger: ask whether it is time to cut a version.
* §4 A Bucket-B observation reported on a Frozen module is yours to triage: decide whether it earns its own Task.
* §4 Record every Bucket-B finding closed by decision in the module's ledger. An entry names the module and the finding in one line (specific enough that a later reviewer recognises it), the decision (`closed-by-decision` or `WONTFIX`) with a one-line rationale, and who decided it and when.
* §4 The ledger's location is a project fact: record it in `.claude/module-lifecycle_overrides.md` or beside the module map.
<!-- id: reopen-and-refreeze -->
* §5 A defect fix on a Frozen module is an ordinary Task and does not thaw it.
* §5 New scope on a Frozen module needs an explicit re-open to Active, decided and recorded like a freeze, before the implementing Task is dispatched.
* §5 A re-open adds to the ledger and never edits or removes an entry. State explicitly which entries it does not reopen.
* §5 Re-freezing runs the whole freeze procedure (`freeze.md#freeze-procedure`) from the top, expensive leg included. Work stopping never returns a module to Frozen.
<!-- id: cross-cutting-concerns -->
* §6 Before `status::ready` of the Task that creates a module, and of a Task that brings into an existing module a cross-cutting concern that module did not need before, name where each such concern comes from.
* §6 For each cross-cutting concern the module needs, name the module and package it takes the concern from, or record that the module owns it. The list of concerns is the project's own (examples: caller identification, authorization, error answers, paging, idempotency, locale), kept as a "cross-cutting concerns and their home" record in the document `project_params.md#document-set-of-record` names, beside the module map.
* §6 When the project has no such record yet, build it with the user at the first Task this section applies to, and record it before that Task goes to `status::ready`.
* §6 A concern whose only implementation is private to another module is a design decision for the user: move it to a shared, public place, or let the new module own it. Record the decision on the Task; never leave it for the implementer to discover.
* §6 A new cross-cutting concern adds a row to the record.
* A follow-up that needs a new `module::*` label is described in prose instead of the label being invented.
