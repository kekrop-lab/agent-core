### MCP-CONF-1 — The project config file named by `MCP_GITLAB_PROJECT_CONFIG` is loaded and validated once per process before any tool call
- **kind:** req

`loadAndCacheProjectConfig()` in `context.cjs`, called from `server.cjs` `main()`, loads and validates it exactly once against the schema tag `kekrop-mcp-gitlab-config/1` (`validateProjectConfig` in `policy.cjs`). Later readers get the cached value through `getProjectConfig()`, never a re-read, and no tool loads it lazily.

### MCP-CONF-2 — An absent project config is fatal at server startup, with no opt-out
- **kind:** req

`MCP_GITLAB_PROJECT_CONFIG` unset or blank, or naming a missing file, makes the loader throw, naming the env var and (when unset) the default path `.claude/mcp-gitlab-config.json`. `main()` turns that into one stderr line and exit 1, like every other bootstrap precondition. There is no grace period or warning-only mode, so a consumer cannot re-vendor past it unnoticed.

### MCP-CONF-3 — A present but invalid project config is fatal and names the offending field
- **kind:** req

Unreadable, unparsable or schema-invalid files fail startup: a required string or number missing or wrongly shaped, `roles`/`labels`/`naming`/`barrier`/`workItems` not objects, a malformed `naming["extra-branches"]` regex source, or a `barrier.jobs` entry that is not a non-empty, distinct job-name string. A freshly seeded template with every field still `<...>` is this case, not the absent one.

### MCP-CONF-4 — A project config that was absent by default became mandatory because optional wiring left features silently dead
- **kind:** info

Tolerating an absent file was right while no feature read it. Once assignee derivation and `naming["extra-branches"]` consumed it, a consumer upgrading with no config got a feature that looked installed and did nothing, which is worse than a server that refuses to start until the config is filled in.

### MCP-CONF-5 — bootstrap.sh points `MCP_GITLAB_PROJECT_CONFIG` at the seeded config on every entry, so an unfilled template fails with a field-level message
- **kind:** req

The variable defaults to `.claude/mcp-gitlab-config.json`, the path the blank template is seeded to. After a re-vendor it therefore always points at the seeded file: filled, it loads; still blank, the invalid-config failure names the placeholder field instead of a vaguer "no variable set".

### MCP-CONF-6 — The config carries required connection fields and a role map whose optional `email` is read only by the doc-first merge gate
- **kind:** info

Required: `schema` (equal to the tag), `host`, `projectPath` and `defaultBranch` (non-empty strings), `projectId` (a positive integer), `labels` (object) and `roles` (object, `role -> {username, patFile}`).
Optional `roles[<role>].email` is the role's commit email; only the doc-first merge gate reads it, for `roles["tech-writer"]`.

### MCP-CONF-7 — Every optional config block is optional, and the loader only checks shape for most of them
- **kind:** info

Optional blocks: `naming` (`extra-branches` array; `pre-release-tag` regex source), `barrier` (`jobs`), `workItems`, `noModules`, `reworkCap`, `testsAdded`, `closeSteps`, `releasePlan`. Absent, `null` or `{}` all mean "declares nothing". The loader is a machine-readable statement of the project's vocabulary, not a second copy of the label or identity rules.

### MCP-CONF-8 — `barrier.jobs` makes the merge gate check each named CI job individually in the head pipeline
- **kind:** info

`mr_merge` checks each declared job's own status in the MR's head pipeline, plays an unplayed one, and posts an MR thread naming a failed one. `mr_merge_checks` reads the same config through the shared evaluator `tools/lib/merge-gate.cjs` but never plays a job or posts a thread.

### MCP-CONF-9 — With `workItems.usesMilestones` true, `work_item_create` refuses an item that names no milestone
- **kind:** req

The item must carry `milestoneId` or the explicit `noMilestone: true`; a `follow-up` Task is exempt. The default is `false`.

### MCP-CONF-10 — A Task's English body must state its completion condition under a declared heading
- **kind:** req

`workItems.completionHeadings` is a non-empty array of distinct heading strings, default `["Done when", "Oracle"]`. `work_item_create`, and `work_item_update` when the description changes, refuse a Task whose English body has none of them. An Issue is never checked.

### MCP-CONF-11 — A `module::*` label is refused when the project declares it has no modules
- **kind:** req

With `"noModules": true`, `label_create` refuses any `module::*` name case-insensitively and makes no network call. `false`, `null` or absent means undeclared, and `module::*` is allowed.
