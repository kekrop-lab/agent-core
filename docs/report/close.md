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
The rule covers all four fields: a test double that leaves one null is updated, the guarantee is never narrowed to fit it.

### REP-CLOSE-5 — Closing accepts the Task's terminal handoff in the same request as the terminal status removal
- **kind:** req

`item_close`'s Task arm removes `handoff::done` together with the terminal `status::*` in one request.
This is the documented terminal acceptance of the Reviewer's approving handoff, not label-stranding recovery.
A Task therefore carries `handoff::done` at `status::review` for the whole span between approval and close; "approved" is read from the MR's `review::approved` label.

### REP-CLOSE-6 — The terminal handoff is accepted by the close itself because both alternatives would defeat an existing check
- **kind:** info

A `status::review -> status::review` self-loop is not used: GitLab emits no label event when a label already present is added again, and one request naming a label in both add and remove has undefined behaviour.
An uncoupled `handoff::done` removal in `handoff_accept` is not used because it blunts the `handoff_without_advance` finding of `tooling/check-status-transitions.cjs`, which is the signature of the coupled mechanic breaking.
The close always carries a `status::*` remove event, which that checker already counts as the coupling honoured.

### REP-CLOSE-7 — Closing a Task reports on its parent Issue and closes it only on the caller's explicit parent outcome
- **kind:** req
- **depends:** REP-CLOSE-12, REP-CLOSE-15

`item_close` reads the parent's children from the hierarchy widget.
With no parent the result has no `parent` key.
With another open child the parent is left untouched and reported by name.
When the Task was the last open child, the caller's `parentOutcome` (REP-CLOSE-12) decides: `close` closes the parent through `closeIssueCoupled`, the same function the direct Issue-close arm uses; `{next}` leaves the parent open; `{supersededBy}` closes the parent as handed over to one or more other open Issues (REP-CLOSE-15). The `parent` key is present on every outcome and states which happened. The parent is never closed without that explicit input.

### REP-CLOSE-8 — The parent outcome is reported explicitly because closing an Issue is an event
- **kind:** info
- **depends:** REP-CLOSE-12

A result that states a closure that did happen makes a missing one visible; an absent closure can otherwise go unnoticed.
The tool does not close the parent on its own: an Issue closed as an unrequested side effect would end work that may still be owed, so the close, whether plain or superseded, is always the caller's explicit `parentOutcome` (REP-CLOSE-12).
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

### REP-CLOSE-12 — The Task arm of `item_close` takes `parentOutcome`, required exactly when the Task is the last open child of its parent Issue
- **kind:** req
- **depends:** REP-CLOSE-15

The input is `"close"`, `{"next": <iid>}` or `{"supersededBy": <issueIid or array of issueIids>}` (REP-CLOSE-15), and the requirement holds for an open parent Issue at any status.
`next` must name an open Task that is a child of the same parent and is not the Task being closed; a closed item, a child of another parent, an Issue, the same Task and a nonexistent iid are each refused.
Absent while the Task is the last open child is refused, and the refusal names all three options.
While the parent has other open children `parentOutcome` is optional: `"close"` and `supersededBy` are refused and name the open children, and `next` is validated as above.
A Task with no parent refuses a given `parentOutcome` and is otherwise unchanged.
Every one of these refusals happens before any write, names the reason and states what to pass instead.

### REP-CLOSE-13 — With `parentOutcome` `close` the parent Issue's close gates are evaluated before any write
- **kind:** req
- **depends:** REP-CLOSE-12, REP-CLOSE-15, MCP-WI-22

The parent closes through the path of a direct Issue close with every gate that close has, the requirement check of MCP-WI-22 included.
Those gates run before the Task's own close writes anything: when the parent close would be refused, the Task close is refused too and nothing is written.
The refusal names the parent's reason and the alternatives: file the next Task and pass it as `next` (REP-CLOSE-12), or, when the parent's work moved to one or more other open Issues, pass `supersededBy` (REP-CLOSE-15), which does not run these delivery gates.

### REP-CLOSE-14 — The parent outcome is checked against a readable parent, and `close` is refused for a parent that is not open
- **kind:** req
- **depends:** REP-CLOSE-12

When the parent Issue cannot be read (it does not exist or its read fails), the Task close is refused before any write, because the parent outcome cannot be checked; the refusal says nothing was written and to retry the close.
`parentOutcome` `"close"` or `{"supersededBy"}` on a parent that is already closed is always refused; which refusal applies depends on its other open children. With none, the refusal names the parent's state and tells the caller to omit `parentOutcome`; with some, the open-children refusal of REP-CLOSE-12 applies and names them.
`{"next": <iid>}` stays allowed for a closed parent and is validated as in REP-CLOSE-12, because a non-open parent has no close to perform.
For a closed parent no `parentOutcome` is required, even when the Task is its last open child.

### REP-CLOSE-15 — `parentOutcome` `{"supersededBy": <issueIid or array>}` closes the parent Issue as handed over to one or more other open Issues, accepted where `"close"` is and only for valid successors
- **kind:** req
- **depends:** REP-CLOSE-12, REP-CLOSE-14

The outcome is accepted exactly where `"close"` is, and refused as `"close"` is otherwise (REP-CLOSE-12, REP-CLOSE-14). Nothing is moved or re-parented.
`supersededBy` is a positive integer or an array of 1 to 20 distinct positive integers; an integer is a one-element array. An empty or longer array, a duplicate and a non-positive or non-integer entry are each refused.
Each successor must exist in this project's tracker, be an Issue (carry an `issue::*` label), be open, and not be the parent itself; a Task, a closed item, a nonexistent iid and the parent are refused. One refusal names every failing successor, its reason and what to pass instead.
Every refusal of this outcome, those of its follow-on facts, the malformed-shape refusal (`supersededBy` with `next` or an extra key) and the no-parent refusal included, happens before any write and states that nothing was written. A direct Issue-close variant, a successor in another project and re-parenting are not part of it.

### REP-CLOSE-16 — With `supersededBy` the parent's requirements must be covered by the union of the successors' fields, and the parent's delivery checks do not run
- **kind:** req
- **depends:** REP-CLOSE-15, MCP-WI-22, MCP-WI-23, MCP-WI-28, MCP-WI-38

Where the requirements layer is configured (the condition of MCP-WI-22) and the parent's requirement field lists IDs, every one of them must appear in at least one successor's requirement field (coverage by the union of the successors' fields); otherwise the close is refused, naming the missing IDs and the fix (add them to any of the successors' fields with `work_item_update`). An empty `[]` parent field passes this check. Without the layer the check does not exist.
The delivery checks of MCP-WI-23 to MCP-WI-28 and the guard of MCP-WI-38 do not apply to the parent in this arm: the parent claims no delivery, it hands its requirements to its successors, whose own closes run those checks.

### REP-CLOSE-18 — With `supersededBy` the requirement check fails closed when a state it needs cannot be read
- **kind:** req
- **depends:** REP-CLOSE-16

With the requirements layer configured, the close is refused before any write, states that nothing was written and names what could not be read, when the layer state cannot be loaded, when the parent's requirement field cannot be read, or when any successor's requirement field cannot be read; the refusal names that successor.
A state that cannot be read is never taken as "passes": the parent could otherwise hand over requirements it cannot be shown to have passed on.
With the layer off the check does not exist, so an unreadable requirement field on the parent does not refuse the close.

### REP-CLOSE-17 — `supersededBy` closes the Task and the parent, marks the parent with one comment and a relates-to link to each successor, and reports it
- **kind:** req
- **depends:** REP-CLOSE-15, REP-CLOSE-16, REP-CLOSE-7, REP-CLOSE-8

After the checks of REP-CLOSE-15 and REP-CLOSE-16 pass, the Task closes as in REP-CLOSE-7 and the parent closes through `closeIssueCoupled` with its usual label and status cleanup.
One comment on the parent names every successor in the order given ("superseded by #A, #B"), and one relates-to link joins the parent and each successor.
The result's `parent` key states the superseded outcome and names the successors in `supersededBy`, always an array, also for a single successor given as an integer (REP-CLOSE-8).
The comment and the links are written after the Task and the parent have closed. When a write fails the call does not fail and nothing is undone: the `parent` key reports `comment`, or that successor's `link` (reported per successor), as false with the error text, so a closed parent without its mark is visible.
An existing relates-to link counts as present: a success, and that successor's `link` is true.
