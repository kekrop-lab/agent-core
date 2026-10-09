### REP-CLOSE-1 — Closing a Task is refused without a finalized, shape-valid and complete report
- **kind:** req
- **depends:** REP-CLOSE-2, REP-CLOSE-3

`item_close`'s Task arm refuses when the Task carries no report, when the report is still a draft, when it fails the schema shape check, or when it fails the completeness check (REP-CLOSE-2, REP-CLOSE-3).
The refusal names the missing step or field path.

### REP-CLOSE-2 — route, timing, pipelines and code may not stay null unless the caller asserts a reason
- **kind:** req

`report_finalize` refuses a `null` in any of the four, naming the field, unless the call's `assertedFields` argument supplies `{value, reason}` for it.
It refuses the assertion outright when mining already produced a real value, so it is an escape for genuinely missing data and never an override of a measured one.
Only the reason is persisted, as `report.assertedFields`.
The same non-null check is repeated at close time, so a later correction cannot reopen the gap.

### REP-CLOSE-3 — review, qa, mr and the token split are checked for completeness at close time only
- **kind:** req
- **depends:** REP-TOKEN-6

`review` or `qa` may be `null` only when `dispatches[]` has no entry for that role that lacks `finalizeUpperBound` (keyed on that marker, not on bare `autoClosed`); the server verifies this from the report itself.
`mr` may be `null` only when `outcome` is present.
The token-split presence rule (REP-TOKEN-6) also applies.
These run in `validateFinalizedCompleteness`, reused by `item_close`, and never inside `persistReport`.

### REP-CLOSE-4 — Completeness is split between write time and close time because one correction workflow needs the gap
- **kind:** info

`report_correct_mined_fields` with `outcome` exists to fix an interim "mr: null, no outcome yet" report after finalize and before close, so a write-time refusal of that state would foreclose it.
Correcting one of the four minable fields back to `null` is never legitimate, so that rule alone is enforced at both points.
A first version narrowed the rule to one field because test fixtures left the others null; the decision was that a fixture needing an update is a cost, never a reason to narrow a guarantee, and the fixtures were given real label-event history.

### REP-CLOSE-5 — Closing accepts the Task's terminal handoff in the same request as the terminal status removal
- **kind:** req

`item_close`'s Task arm removes `handoff::done` together with the terminal `status::*` in one request.
This is the documented terminal acceptance of the Reviewer's approving handoff, not label-stranding recovery.
A Task therefore carries `handoff::done` at `status::review` for the whole span between approval and close; "approved" is read from the MR's `review::approved` label.

### REP-CLOSE-6 — The terminal handoff is accepted by the close because both alternatives defeat an existing check
- **kind:** info

A `status::review -> status::review` self-loop was rejected: GitLab emits no label event when a label already present is added again, and one request naming a label in both add and remove has undefined behaviour.
An uncoupled `handoff::done` removal in `handoff_accept` was rejected because it blunts the `handoff_without_advance` finding of `tooling/check-status-transitions.cjs`, which is the signature of the coupled mechanic breaking.
The close always carries a `status::*` remove event, which that checker already counts as the coupling honoured.

### REP-CLOSE-7 — Closing a Task reports on its parent Issue and closes it when the Task was the last open child
- **kind:** req

`item_close` reads the parent's children from the hierarchy widget.
With no parent the result has no `parent` key.
With another open child the parent is left untouched and reported by name.
When the Task was the last open child the parent is closed through `closeIssueCoupled`, the same function the direct Issue-close arm uses; the `parent` key is present on both outcomes.

### REP-CLOSE-8 — The parent outcome is reported explicitly because closing an Issue is an event
- **kind:** info

An absent closure once went unnoticed for an hour, and a result that can state a closure that did happen makes a missing one visible sooner.
The no-parent case stays silent because a field saying "nothing happened" on every close is one readers learn to ignore.
The tool acts only on tracker facts it can read mechanically.

### REP-CLOSE-9 — Closing clears the blocked label on dependents it unblocks
- **kind:** req

`item_close` clears `blocked` on the dependents the close unblocks and reports what it cleared and what it kept.

### REP-CLOSE-10 — Close-time steps and judgment answers live in the tools, not in a document read at close
- **kind:** info
- **depends:** MCP-CLOSE-1, MCP-CLOSE-8

Each result names the next step: `report_finalize` names `item_close`, and `item_close` names the cleanup script (`tooling/task-cleanup.sh`, header and `nextSteps`).
The adoption-entry answer is the `adoptionEntryText` parameter description of `report_finalize`; the follow-ups answers are its `followUpsText` and `followUps` descriptions.
Per-project values come from config: `reworkCap`, `testsAdded` and `closeSteps`; severity tag bindings stay in the Reviewer and QA `project_patterns.md`.
Derivations are specified in MCP-CLOSE-1 to MCP-CLOSE-8.

### REP-CLOSE-11 — The close tools trigger no dashboard rebuild
- **kind:** info

Posting the finalized report is not followed by any tool-side step; dashboards mine the reports on their own schedule.
A project that wants a step after finalize or after close declares `closeSteps` (`afterFinalize`, `afterClose`) in its config, and the result of `report_finalize` or `item_close` then names it after the tool's own next step.
