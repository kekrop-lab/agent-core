### MCPC-1 — `labels.cjs` and `log-paths.cjs` are the server-level modules behind `labels_ensure`/`label_create` and the two logs
- **kind:** info

Components of `tooling/mcp-gitlab/`, required, never registered as tools. `labels.cjs` holds the mandatory label families (kind, status, issue and the signalling labels such as `handoff::done`, `handoff::answered`, `handoff::question`) and the provisioning used by `tools/labels-ensure.cjs` and `tools/label-create.cjs`; it has no delete or rename function by design, and must list the same set as `tooling/provision-tracker.sh`.
`log-paths.cjs` `resolveLogDir()` gives `supervisor.cjs` and `call-journal.cjs` one log directory: `MCP_GITLAB_LOG_DIR` verbatim when set, else `.claude/logs/mcp-gitlab/` under the process's cwd.

### MCPC-2 — The other root modules of `tooling/mcp-gitlab/` are each described by one existing fact
- **kind:** info
- **depends:** MCP-DIAG-1, MCP-DIAG-2, MCP-DIAG-3, MCP-DIAG-10, MCP-DIAG-13, MCP-DIAG-15, MCP-DIAG-19, MCP-ID-2, MCP-ID-10, MCP-SAFE-1, MCP-SAFE-2, MCP-SAFE-6, MCP-VAL-1, MCP-WI-1, MCPC-1

Map from module to its fact: `bounded-log` MCP-DIAG-10, `call-journal` MCP-DIAG-3, `context` MCP-ID-2, `gitlab` (the HTTP client) MCP-SAFE-1, MCP-SAFE-2 and MCP-SAFE-6, `log-redact` MCP-DIAG-13, `policy` MCP-ID-10, `refusal-rule` MCP-DIAG-19, `report-guard` MCP-DIAG-15, `schema-validate` MCP-VAL-1, `server` MCP-DIAG-1, `supervisor` MCP-DIAG-2, `work-items` (the shared GraphQL and REST layer of the work-item tools) MCP-WI-1. `labels` and `log-paths` are MCPC-1.

### MCPC-3 — The `tools/lib` modules `admissibility`, `assignee` and `close-config` carry the start, assignee and close-config rules
- **kind:** info

Required by tool modules, invisible to the server's tool scan. `admissibility.cjs`: a Task's first move out of `status::planning` or `status::ready` into a dispatchable stage needs every bare-iid dependency closed and no `blocked` label (opaque references are judged by the label alone); later moves are not gated. `assignee.cjs`: derives the assignee from the declared dispatch (the role's user, the Architect for `notDispatching` and for the park) and sets it in the same single PUT as the labels, resolving the role through `GET /projects/:id/users?search=`. `close-config.cjs`: reads the optional `reworkCap`, `testsAdded` and `closeSteps` keys of the project config for `report_finalize` and `item_close`; a declared value wins over a caller's.

### MCPC-4 — The `tools/lib` modules `logged-windows` and `close-time-backfill` apply spent-time billing for dispatch windows
- **kind:** info

`logged-windows.cjs`: the Architect's side of billing in `handoff_accept`, applying the `{seq, seconds}` pairs a role reported in its own `handoff_signal` result as a marker on the report note, because only the note's author may edit it. `close-time-backfill.cjs`: at close, bills a dispatch window whose role never signalled; a window already billed (a `timeLogged` marker or a handoff signal at or after its start) or closed late is skipped with a recorded reason, never billed by wall-clock.

### MCPC-5 — The `tools/lib` modules `handler-utils`, `notes` and `mr-support` are the shared plumbing of the report, comment and MR tools
- **kind:** info

`handler-utils.cjs`: `okResult`/`errorResult` shaping and the wrapper that resolves the connection context, builds the client and turns anything escaping into a refused result. `notes.cjs`: list (paginated to the end, oldest first), create and update of notes through `/projects/:id/issues/:iid/notes`, every write verified by `gitlab.cjs`. `mr-support.cjs`: description assembly from validated parts, source-branch validation through `policy.cjs`, inline `position` construction, paginated unresolved-thread counting and the commit-message closing-keyword scan of `mr_merge`.

### MCPC-6 — The `tools/lib` modules `mergeability-checks`, `protected-branch-shape` and `park-schema` each serve one tool family
- **kind:** info

`mergeability-checks.cjs`: GitLab's own `mergeabilityChecks` list (GraphQL, upper-snake identifiers), kept as the separate `host` section of `mr_merge_checks`. `protected-branch-shape.cjs`: the one reshaping of `GET protected_branches` shared by `protected_branches_list` and `protected_branch_protect`. `park-schema.cjs`: validation and rendering of the `kekrop-task-park/1` question and answer comments (`question`, `answer`, a role from `ROLES`).

### MCPC-7 — The `tools/lib` modules `language-config`, `non-latin-script` and `user-label-guard` are shared text and label rules
- **kind:** info

`language-config.cjs`: reads `communication_language` from `.claude/agent_config.md` at call time, falling back to the main worktree's copy; used by the Issue-intake language gate and the summary-language check of `work_item_create`/`work_item_update`. `non-latin-script.cjs`: the one test whether a text carries letters of a non-Latin script (by Unicode script, not "non-ASCII"), shared by `commit-message-guard.cjs`, `mr_create`/`mr_update` and the Cyrillic-summary check. `user-label-guard.cjs`: the one refusal of a structural label family (`status::`, `issue::`, `kind::`, `repo::`, `blocked`, `handoff::`, `review::`, `qa::`, `follow-up`) for `label_add`, `label_remove`, `work_item_create` and `work_item_update`.

### MCPC-8 — The `tools/lib` modules `session-id` and `token-split-completeness` define two dispatch-entry facts once
- **kind:** info

`session-id.cjs`: derives the dispatch `session_id` from the server's own `CLAUDE_CODE_SESSION_ID`; a caller-supplied value is ignored, never refused. `token-split-completeness.cjs`: the one predicate for whether a `dispatches[]` entry already carries a complete, measured six-field token split, or the legacy scalar-only shape; callers use it to protect a complete entry from being overwritten.

### MCPC-9 — The remaining `tools/lib` modules are each described by one existing fact
- **kind:** info
- **depends:** MCP-ADM-8, MCP-ID-2, MCP-MR-7, MCP-MR-12, MCP-MR-15, MCP-PIPE-5, MCP-PLAN-3, MCP-POL-10, MCP-REP-5, MCP-REP-10, MCP-STAT-2, MCP-STAT-10, MCP-VAL-4, MCP-WI-6, MCP-WI-18, REP-DISP-7, REP-DISP-14, REP-DISP-17, REP-MINE-1, REP-TIME-8, REP-TOKEN-4

Map from module to its fact: `closing-keywords` MCP-MR-7, `doc-first-gate` MCP-MR-15, `facts-field` MCP-POL-10 (the pure Facts-field format: parse, serialize and validate, with no `require`, loaded by `policy.cjs`), `facts-layer` MCP-WI-18 and MCP-STAT-10 (layer detection, the corpus check on a write and the `status::ready` admission; required only by `work_item_create`, `work_item_update` and `status_transition`), `gitlab-context` MCP-ID-2, `label-event-reconcile` REP-TIME-8, `merge-gate` MCP-MR-12, `pipeline-poll` MCP-PIPE-5, `release-plan-checks` and `release-plan-steps` MCP-PLAN-3, `report-mining` REP-MINE-1, `report-persist` MCP-REP-10, `report-schema-store` MCP-VAL-4, `report-schema` MCP-REP-5, `rework-cap` REP-DISP-17, `round-boundary` MCP-STAT-2, `time-tracking` MCP-ADM-8, `token-split-reason` REP-TOKEN-4, `token-split-resolve` REP-DISP-7, `window-usability` REP-DISP-14, `work-item-checks` MCP-WI-6.

### MCPC-10 — `MCP_GITLAB_AGENT_CONFIG` makes `language-config.cjs` read one named file instead of looking `agent_config.md` up
- **kind:** info
- **depends:** MCPC-7

A non-blank `MCP_GITLAB_AGENT_CONFIG` in the server's process environment (set by whoever launches the server; a test seam, never a tool argument) names the file to read verbatim, with no cwd or main-worktree lookup. A blank or whitespace-only value is ignored and the normal lookup applies.
A named path that cannot be read gives the same result as an absent `agent_config.md`: the project counts as English, with no error.
