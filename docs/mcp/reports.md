### MCP-REP-1 — A report's `branch` is explicit `null` or a real branch name, never a placeholder string
- **kind:** req

`report_open` and `report_correct_branch` validate with the same `validateBranchArgument`: explicit `null` (the Task never had a branch) or a non-empty branch name. An empty or whitespace string and a case- and whitespace-insensitive `"null"` or `"none"` are refused.

### MCP-REP-2 — `report_append_dispatch` stamps `started` from the server clock and persists `ended` as null
- **kind:** req
- **depends:** REP-DISP-19, REP-DISP-20, REP-DISP-21, REP-DISP-22

It appends one dispatch (role, kind, model; the token split may be left open for a dispatch in flight). The declared model is first checked against the role's pinned agent-definition model, refused on a family mismatch unless `overrideModel {reason}` is passed (REP-DISP-19, REP-DISP-22), and the result carries `modelVerification`, `modelCorrectedSeqs` and `modelUnverifiedSeqs` (REP-DISP-20, REP-DISP-21). `started` is the server's clock at the instant the call is handled, never caller input, and `ended` is always persisted `null` (window open). An entry carrying any key other than role, kind, model and the six token fields, in particular `started` or `ended`, is refused rather than silently dropped.

### MCP-REP-3 — `report_append_dispatch` auto-closes any other dispatch window that is still open
- **kind:** req

Before appending, every OTHER `dispatches[]` entry whose window is open is closed from the server's clock and marked `autoClosed: true`; the closed seqs come back as `closedSeqs`, `[]` in the ordinary case where the previous round was closed explicitly. It is a safety net for a forgotten close, not the primary closing path.

### MCP-REP-4 — `report_patch_dispatch` closes an appended entry's window and merges its token split, identified by `seq`
- **kind:** req

`patch.close: true` stamps `ended` from the server's clock, never caller input; token fields merge into the entry; no new entry is appended. A `close: true` call may carry `closeDelayed` (a `cause` of `channel-outage`, `orchestrator-delay` or `other`, plus a non-empty `reason`) recording that this close was delayed; it is accepted only with `close: true` and does not replace the stamped `ended`. A patch with any key other than `close`, `closeDelayed` or the six token fields, in particular `ended`, is refused.

### MCP-REP-5 — `report_finalize` mines route, timing, review, qa, pipelines and code from GitLab on every call
- **kind:** req

Mining is unconditional. `timing.closed` is the item's own `closed_at` when already closed, otherwise the call's clock. A supplied `fields` that is an empty object, and the literal string `"none"`, are refused; `fields` itself is optional. Only `code.tests_added`, `review.cap` and `qa.cap` (declared in `AUTHORED_SUBFIELDS` of `tools/lib/report-schema.cjs`) take a caller's value; any other caller value for a mined field is validated, then discarded.

### MCP-REP-6 — `report_finalize` sweeps a dispatch window still open and marks its end as an upper bound
- **kind:** req

An open `dispatches[]` entry does not block finalization: its `ended` is set to this call's clock, an honest upper bound, and the entry is marked `autoClosed: true` plus `finalizeUpperBound: true`, distinct from the plain `autoClosed` of an append-time close, which is a real measurement. The bounded seqs come back as `zeroedSeqs`. Once `draft` is `false`, `report_patch_dispatch` refuses that entry forever, which is why the sweep happens here.

### MCP-REP-7 — `report_finalize` resolves each dispatch's token split itself, from local journals first
- **kind:** req

Order: the local dispatch-token journal a `SubagentStop` hook wrote at dispatch end (`tooling/dispatch-token-journal.cjs`), then the local sub-agent transcript (`tooling/mine-dispatch-tokens.cjs`'s attribution), and only when neither has data a machine-readable reason from the closed set in `tools/lib/token-split-reason.cjs`, written onto `tokensUnavailable`. It is never a refusal; the free-text `tokensUnavailable` argument is gone and is refused by name if passed.

### MCP-REP-8 — `MCP_GITLAB_CLAUDE_PROJECTS_DIR` moves the local-transcript root, and only through the server's environment
- **kind:** req

It overrides the default `~/.claude/projects` and is used verbatim. It is never a tool argument: no tool's `inputSchema` accepts a root or path for it, so a caller cannot redirect the server at a directory of its choosing and feed it a fabricated measurement. The report tests point it at a directory that deliberately does not exist, so a test run never scans the machine's real transcript history.

### MCP-REP-17 — `MCP_GITLAB_AGENTS_DIR` moves the agent-definition directory the model pin is read from, and only through the server's environment
- **kind:** req
- **depends:** REP-DISP-19, REP-DISP-21

The directory holding `<role>.md` is `MCP_GITLAB_AGENTS_DIR` used verbatim when set and non-empty, else `<cwd>/.claude/agents`; it is never a tool argument. A role name that is not a plain token (path separators, dots) is never turned into a path. Where the pin is read from decides whether the model check of REP-DISP-19 runs at all: a missing file or directory is "unverified" (REP-DISP-21), not a refusal.

### MCP-REP-9 — `report_finalize` refuses a null mined field that has no matching `assertedFields` entry
- **kind:** req

When mining leaves `route`, `timing`, `pipelines` or `code` null, the call refuses naming the field unless `assertedFields` maps it to `{value, reason}`. An assertion for a field that mining already computed is refused; only the reason is persisted, as `report.assertedFields`. `item_close` re-runs the same non-null check, so `report_correct_mined_fields` cannot reopen the gap after finalize.

### MCP-REP-10 — Every report write is validated by the shipped schemas before it is persisted
- **kind:** req

`persistReport` in `tools/lib/report-persist.cjs` is the single chokepoint. It validates the assembled document against `tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json` always and, once `draft` is `false`, also against `kekrop-task-report-1-finalized.schema.json` (composed with `allOf` and a local `$ref`, adding only a stricter `required` list), before rendering or writing the note. A non-conforming document is refused and never persisted.

### MCP-REP-11 — The stricter completeness bar is a close-time gate and not a write-time one
- **kind:** info
- **depends:** REP-CLOSE-3, REP-CLOSE-4

`review` and `qa` null only when undispatched, `mr` null only when `outcome` is present, and the token-split presence rule are enforced only in `item_close`'s Task arm, so `report_correct_mined_fields` can follow an interim-then-fix workflow. The decision record is REP-CLOSE-3 and REP-CLOSE-4.

### MCP-REP-12 — `report_correct_mined_fields` is the only way to change a mined field of a finalized report and records every change
- **kind:** req

It appends one entry to the report's `corrections` array: `at` (server-stamped), the caller's `reason`, and the superseded `from` and new `to` value of every field touched. It is never a silent overwrite, and it refuses a report still in draft.

### MCP-REP-13 — `report_correct_authored_text` corrects only the authored answers and records them in the same corrections array
- **kind:** req

It covers `adoptionEntryText`, `followUpsText` and `followUps`, which are authored prose or its structured sibling rather than mined computations. Same `{at, reason, fields: {from, to}}` shape. It refuses a draft report, a missing or empty `reason`, and a `fields` object that is missing, empty, or names any other key.

### MCP-REP-14 — `report_correct_dispatch_entry` corrects a dispatch's role, kind or model by `seq`, on a draft report too
- **kind:** req

Only those three fields are correctable. `started` and `ended` stay permanently uncorrectable, `seq` stays immutable and the token fields move only through `report_patch_dispatch`; each is refused by name. It applies to a draft because these fields are typed by hand at dispatch time and a typo is caught on a report still open. It refuses an unknown `seq`, a missing or empty `reason`, an empty or unrecognized-key `fields`, an unrecognized `role`/`kind`/`model`, and a call where every value already equals the stored one.

### MCP-REP-15 — `report_correct_branch` repairs a stored branch value, on a draft report too
- **kind:** req
- **depends:** MCP-REP-1

A report whose `report_finalize` never succeeded keeps the branch `report_open` wrote, and finalize mines the diff before persisting, so a bogus stored branch would block finalization with no other repair path. The correction shares the corrections array and shape of its siblings and accepts only what MCP-REP-1 allows.

### MCP-REP-16 — `findReportNote` returns the one report note of a Task, reads a missing `draft` key as finalized, and refuses a duplicate
- **kind:** req

Given a Task's notes, `findReportNote` returns `null` for no `kekrop-task-report/1` note, an empty list included. A report with `draft: true` or `draft: false` comes back as stored.
A report fence with no `draft` key comes back with `draft: false`, never `undefined`, because `report_open` has always written the key, so its absence can only mean a note written before the field existed; every other key of it is unchanged.
Two or more report notes on one Task are an error that names every matching note id, whatever their draft states, never a silent pick of one. A Task with exactly one such note, draft or without a `draft` key, does not trigger it.
