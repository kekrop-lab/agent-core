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

`kind: "done"` (the default) adds `handoff::done`; `kind: "question"` adds `handoff::question` to escalate an ambiguity. Never both in one call.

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

### MCP-STAT-8 — The sibling's `repo::*` label is read from its own committed `.mcp.json`, never inferred from its label listing
- **kind:** req

The tool reads the target's `.mcp.json` off its default branch through the repository files API (never a working tree that may not exist locally) and takes `MCP_GITLAB_REPO_LABEL` from `mcpServers.*.env`; every entry that declares the key must agree, or the call is refused. The label's existence in the target's label set is checked only as validation, to catch a renamed or stale label.
Why: `repo::*` is group-level, so a project's label listing returns every `repo::*` in the group and a count-based "exactly one" check refused every call.

### MCP-STAT-9 — Each `sibling_issue_create` refusal names what to fix
- **kind:** req

The refusals are: no `.mcp.json` at the target; the key declared nowhere; disagreeing declarations; a declared value that is not a `repo::*` name; a declared label absent from the target's own labels.
