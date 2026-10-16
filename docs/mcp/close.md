### MCP-CLOSE-1 — The project's `reworkCap` is written onto the report caps and is authoritative over a caller's value
- **kind:** req

`reworkCap: {"review": n, "qa": n}` is the number of Coder-Reviewer and Coder-QA rounds tolerated before a park. `report_finalize` writes it onto `review.cap` / `qa.cap`, over a caller-supplied `fields.review.cap` / `fields.qa.cap` (still accepted for backward compatibility). Undeclared: the caller's value, else `3`. A role never dispatched keeps a `null` section; no cap is invented.

### MCP-CLOSE-2 — The dispatch tools refuse a rework round beyond the cap
- **kind:** req
- **depends:** REP-DISP-17, REP-DISP-18

`status_transition`, `handoff_accept` and `report_append_dispatch` count rounds per (loop, implementer role) with the same cap value for each role. A pure master-merge round (`mergeOnly`) and a recorded `overrideCap` are specified in REP-DISP-17 and REP-DISP-18. This key is the single source of a project's cap: anything else that needs the cap reads it here.

### MCP-CLOSE-3 — `code.tests_added` is derived from `testsAdded` when declared, and is otherwise required from the caller
- **kind:** req

`testsAdded: {"fixed": n}` always yields `n` (a project with no discrete test methods declares `0`). `{"pattern": "<regex>", "paths": "<regex>"}` counts the lines ADDED by the merge request's diff (the text after the leading `+`; file headers, removed and context lines never count) that match the pattern, only in files whose new path matches the optional `paths` regex.
Declared values win over a caller's. Undeclared, `report_finalize` still refuses an absent number as `code-tests-added-required`.

### MCP-CLOSE-4 — A `pattern` count over a diff with no body is refused instead of undercounted
- **kind:** req

When GitLab sent no diff body (`collapsed` or `too_large`) for a file inside the counted paths, `report_finalize` refuses as `tests-added-unmeasurable`.

### MCP-CLOSE-5 — `closeSteps` entries are named verbatim in the `nextSteps` of the close tools
- **kind:** info

`closeSteps: {"afterFinalize": [...], "afterClose": [...]}` holds plain strings (for example an exact command). `report_finalize` and `item_close` name them in `nextSteps` after the tool's own next step. Each of the three close blocks may be absent or `null`, tolerates unknown keys such as `_comment`, and is refused by `validateProjectConfig` naming the key when malformed.

### MCP-CLOSE-6 — `report_finalize` derives the merge request when `mr` is omitted and refuses an ambiguous or unresolvable one
- **kind:** req
- **depends:** MCPT-35

The call needs only `taskIid`, `adoptionEntryText` (optional where MCPT-35 says so) and `followUpsText`. The MR is the one whose source branch is the report's branch: exactly one, and merged, is used (a lone closed or opened one is refused as `mr-not-merged`); several with exactly one merged use the merged one. Otherwise, or with no branch recorded, it refuses naming every candidate (`mr-ambiguous` / `mr-not-resolvable`). An explicit `mr` (an integer, or `null` for a decision-only Task) always wins.

### MCP-CLOSE-7 — `report_finalize` lists every value it took from somewhere other than the caller
- **kind:** req

The result's `derived` array carries `{field, value, from}` for each such value, so the source of every number is on the record.

### MCP-CLOSE-8 — The close order is carried by the `nextSteps` of each tool result
- **kind:** req

`report_finalize` returns `nextSteps` naming `item_close`. `item_close` returns `nextSteps` naming `sh .claude/tooling/task-cleanup.sh <branch> [<worktree-path>]` when the Task had a branch, followed by `--agents <id>[,<id>...]` carrying the distinct, plain-token `agent_id` of every dispatch in the Task's report (omitted when there is none), then the project's declared `closeSteps`.

### MCP-CLOSE-9 — The rules for the two judgment answers live in the tool parameter descriptions and in the refusal text
- **kind:** info
- **depends:** REP-SCHEMA-6, REP-SCHEMA-7, REP-SCHEMA-10, REP-SCHEMA-13

What an adoption entry is (and when "no adoption entry: <reason>" applies) and what counts as a follow-up (an explicit "no follow-ups" is an answer) are the parameter descriptions of `adoptionEntryText`, `followUpsText` and `followUps`. A missing answer's refusal says what to write. The report fields these answers fill are specified in REP-SCHEMA-10 and REP-SCHEMA-13, and the data principles behind the report in REP-SCHEMA-6 and REP-SCHEMA-7.

### MCP-CLOSE-10 — `report_finalize` refuses while the Task is parked at `status::awaiting-answer`
- **kind:** req
- **depends:** MCP-CLOSE-6

A Task carrying `status::awaiting-answer` cannot be finalized: the refusal is evaluated before any write, so the report and the Task stay unchanged. The fix text says to resume the Task to its `parkedFrom` stage first (or close it from its real stage) and to finalize after. The same Task at any other stage is finalized as before.
