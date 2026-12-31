### MCP-STAT-1 — `status_transition` is Architect-only and couples label removals into the same request
- **kind:** req

It changes a Task's `status::*` label. Resuming a Task out of `status::awaiting-answer` also removes `handoff::answered` in the same request, and every Task move clears `handoff::question` unconditionally, so both legitimate next moves of that label (into the park or into the next dispatch) need no separate call.

### MCP-STAT-10 — `status_transition` into `status::ready` refuses a `kind::bug` or `kind::change` Task without a valid Facts field when the docs layer is active
- **kind:** req
- **depends:** MCP-POL-10, MCP-WI-18

With `.claude/docs-facts.json` at the default branch (the layer test of MCP-WI-18), a move into `status::ready` refuses a Task of `kind::bug` or `kind::change` whose Facts field (MCP-POL-10) is absent, explicitly empty, or names an ID missing from the fact corpus at the default branch, either fact kind counting as existing. The refusal names the rule `facts-field` and which of the three cases applies, naming the missing ID. `kind::feature` and `kind::chore` are not required to carry the field. With the layer absent the same Task passes, and a config or lock read that fails other than with a 404 fails closed. Only the entry into `status::ready` is gated here; later edits of the field are validated by MCP-WI-18.

### MCP-STAT-2 — Entering a dispatchable status requires a round declaration and an open execution report
- **kind:** req

Entering `status::impl`, `status::tests`, `status::review` or `status::verify` (`DISPATCHABLE_TASK_STATUSES`) requires exactly one of `dispatch` (role, kind, model, agent_id) or `notDispatching` (a non-empty reason nobody is), and requires the Task to carry an OPEN `kekrop-task-report/1` report (otherwise it refuses naming `report_open`). `session_id` is derived by the server from `CLAUDE_CODE_SESSION_ID`, never caller input. The shared mechanic is `tools/lib/round-boundary.cjs`.

### MCP-STAT-3 — Opening a new round closes a dispatch window left open, and the report is written before the label
- **kind:** req

Before the new window opens, any dispatch window still open on the report is auto-closed. The report write happens BEFORE the label PUT, so a failure leaves the label untouched.

### MCP-STAT-4 — `handoff_signal` is an execution role's one tracker act per dispatch and adds exactly one signal label to its own Task
- **kind:** req
- **depends:** MCP-STAT-16, TOOL-MCPENF-2

`kind: "done"` (the default) adds `handoff::done`; `kind: "question"` adds `handoff::question` to escalate an ambiguity. Never both in one call. Two cases do not call it. In the Task-less release-step mode (MCP-STAT-16) the role makes no tracker call at all. The Runner is a helper inside another Task with no stage of its own: it has no `handoff_signal`, returns its result or its question in its final message, and the Architect transitions and parks (its matrix entry is reads only, TOOL-MCPENF-2).

### MCP-STAT-16 — A Tech-Writer dispatched for a release-plan step with no Task iid makes no tracker call and ends the dispatch with its final chat message
- **kind:** req

The mode applies when the Tech-Writer is dispatched for a `release_plan` step that carries no Task iid (today only the `release-notes` step). There is no own Task to signal on, so the role calls neither `handoff_signal` nor any other tracker tool. Its final chat message is the act that ends the dispatch: the result when the work is done, or the question when it hits an ambiguity. Every other Tech-Writer dispatch, and every other role's except the Runner's, is unchanged and still ends with `handoff_signal` on its own Task.

### MCP-STAT-5 — `handoff_accept` removes the handoff label and advances the status in one request, under the same round-declaration gate
- **kind:** req
- **depends:** MCP-STAT-2

It is the Architect's coupled removal and status advance. The round-declaration gate of MCP-STAT-2 applies when the target status is dispatchable, since accepting a handoff usually advances straight into the next dispatchable stage. It also clears `handoff::question` unconditionally on the same PUT, closing the case where a question was never cleared by an intervening `status_transition`.

### MCP-STAT-6 — `park_answer` adds `handoff::answered` as a second, sequential call and a failure between the two has no in-family recovery tool
- **kind:** req
- **depends:** MCP-STAT-1

It posts the answer comment, then adds the label; the two are not one atomic request. A failure between them is a refused tool result, never silent. `label_add`, `label_remove`, `work_item_update` and `work_item_create` structurally refuse the whole `handoff::` family, so recovery is a human or Architect action in the tracker, not a `park_answer` retry. Removal of the label on resume is the genuinely atomic part (MCP-STAT-1).

### MCP-STAT-7 — `sibling_issue_create` files a new Issue in another project's tracker, with labels limited to a fixed set
- **kind:** req

Architect-only and the one cross-project write. The target is named by full path (`targetPath`); labels are set only at creation and limited to `kind::`, `repo::*` and the target graph's own entry state.

### MCP-STAT-18 — `sibling_issue_create` carries the requirement field into the filed Issue and checks its syntax only
- **kind:** req
- **depends:** MCP-STAT-7, MCP-POL-11, MCP-WI-20, MCP-WI-21, MCP-WI-24, REQ-LIFE-8

The tool takes the same optional `requirements` list as `work_item_create` (MCP-WI-20) and writes the `kekrop-requirements/1` block into the filed Issue's English body, `[]` included. Only the syntax is validated (MCP-POL-11: a non-empty string per entry): the target's requirement corpus is not readable from the calling project, so the IDs are checked by the target's own `work_item_update` and `item_close` (MCP-WI-21, MCP-WI-24). An omitted `requirements` writes no block, which leaves the field absent in the target.

### MCP-STAT-8 — The sibling's `repo::*` label is read from its own committed `.mcp.json`, never inferred from its label listing
- **kind:** req

The tool reads the target's `.mcp.json` off its default branch through the repository files API (never a working tree that may not exist locally) and takes `MCP_GITLAB_REPO_LABEL` from `mcpServers.*.env`; every entry that declares the key must agree, or the call is refused. The label's existence in the target's label set is checked only as validation, to catch a renamed or stale label.
Why: `repo::*` is group-level, so a project's label listing returns every `repo::*` in the group and a count-based "exactly one" check refused every call.

### MCP-STAT-9 — Each `sibling_issue_create` refusal names what to fix
- **kind:** req

The refusals are: no `.mcp.json` at the target; the key declared nowhere; disagreeing declarations; a declared value that is not a `repo::*` name; a declared label absent from the target's own labels.

### MCP-STAT-11 — `handoff_accept` of a change or feature Task with an MR evaluates the doc-first kind, Facts and facts-first legs early and reports violations as warnings
- **kind:** req
- **depends:** MCP-STAT-5, MCP-MR-15, MCP-MR-32, MCP-MR-34, MCP-MR-35

It evaluates the legs of MCP-MR-34 (the change-facts leg for both kinds, and the feature-adds-fact leg for a feature) on the head of the Task branch, with the same reader the merge gate uses (the base and head locks of MCP-MR-32 and the Facts field as of that moment, MCP-MR-35). It also evaluates the facts-first leg (`doc-first-facts-first`, MCP-MR-15) on the commits of the MR: a commit that changes code and is not later than the first commit that touches a fact file is a violation, and so is one commit touching both. Each violation is one entry of a non-blocking `warnings` array in the result. A Task with no MR is not checked.

### MCP-STAT-12 — Each `handoff_accept` doc-first warning carries the rule, fact IDs and fix text the merge refusal would give
- **kind:** req
- **depends:** MCP-STAT-11, MCP-MR-36

The rule name (`doc-first-change-facts`, `doc-first-feature-adds-fact` or `doc-first-facts-first`), the offending fact IDs or, for the facts-first leg, the offending commit shas, and the fix text are those of the merge refusal for the same state, and every offender is listed. A clean Task, and a branch whose first fact commit precedes every code commit, yields no warnings.

### MCP-STAT-13 — The `handoff_accept` doc-first check never changes the accept and never refuses
- **kind:** req
- **depends:** MCP-STAT-5, MCP-STAT-11

The label removal, the status advance and the round-declaration gate of MCP-STAT-5 behave as without the check, whether or not warnings are present. If an input of the check cannot be read (the lock, the branch head or the Task), the accept still succeeds and the result carries one warning saying the check could not run.

### MCP-STAT-14 — `handoff_accept` does not run the doc-first check for a bug or chore Task
- **kind:** req
- **depends:** MCP-STAT-11

Only `kind::change` and `kind::feature` Tasks are checked. A `kind::bug` or `kind::chore` Task is accepted with no doc-first evaluation and no doc-first warning; its legs stay at the merge gate only.

### MCP-STAT-15 — The `handoff_accept` tool description names the `warnings` array
- **kind:** req
- **depends:** MCP-STAT-11

The description the tool publishes says the result may carry `warnings` from the doc-first check and that they never block the accept.

### MCP-STAT-20 — A successful `handoff_accept` result names the history of the agent whose round it ends
- **kind:** req
- **depends:** MCP-STAT-5, PROC-PLATFORM-6, REP-TOKEN-22

The result carries `agentHistory`, one history record (REP-TOKEN-22) for the round being accepted: the report's `dispatches[]` entry with the highest `seq` as the report stood before the call. It is present whatever the target status and whether or not the call opens a round. Its `nextRound` says where a later round of that agent goes (PROC-PLATFORM-6); a merge-only round goes to a fresh sub-session whatever it says.
Measuring never refuses and never changes the accept: the labels, the status, the round gate and every other result field are as without it, also when the report or the transcript cannot be read.

### MCP-STAT-21 — `status_transition`, `report_append_dispatch` and `report_patch_dispatch` name the history of each entry they close
- **kind:** req
- **depends:** MCP-REP-3, MCP-REP-4, MCP-STAT-3, REP-TOKEN-22

A successful result of each carries `closedHistories`, an array with one history record (REP-TOKEN-22) for each entry the call closed, in `seq` order: for `status_transition` the entries left open that its move into a dispatchable status closes (MCP-STAT-3), for `report_append_dispatch` the entries of `closedSeqs`, for `report_patch_dispatch` with `close: true` the patched entry. It is `[]` when the call closed none. Measuring never refuses the call and never changes what it writes.
This is how the size reaches the Architect where `handoff_accept` is not called: a next role inside the same status, or a review that sends the Task back by `status_transition`.

### MCP-STAT-22 — Every `handoff_signal` result asks the role for its notes of the round
- **kind:** req
- **depends:** MCP-STAT-4

A successful result, for `done` and for `question`, also when the label was already there, carries `notesRequest`: a non-empty text asking the role to end its final message with what it decided and why, and what it tried and dropped, in a few lines, and with no notes when there is nothing; it says the notes are allowed after a status line the role's contract fixes. The request lives in the result alone, not in a role text or a tool description, and changes nothing about the signal.

### MCP-STAT-19 — `status_transition` of an Issue into `issue::planned` is refused while the Issue has no open child Task
- **kind:** req
- **depends:** MCP-POL-3

The check reads the Issue's children and counts the open Tasks; with none, the transition is refused before any write.
The refusal names `work_item_create` with `parent` as the way to give the Issue an open Task first.
An Issue with at least one open child Task passes this check and is judged by the graph rules of MCP-POL-3 alone.

### MCP-STAT-17 — `status_transition` refuses the target `issue::resolved` on an Issue and names `item_close`
- **kind:** req
- **depends:** MCP-POL-3, MCP-WI-19

On an Issue, a move whose target is `issue::resolved` is refused whatever the Issue's current state, with no label written. The refusal says that closing is `item_close` and names it, in the same style as the refusal of an empty target. `issue::resolved` on an open Issue is a state only `item_close` produces, and only together with the close. The issue graph itself still lists the edges into `issue::resolved`: `item_close` validates its own close against them, so the refusal belongs to `status_transition` alone.
