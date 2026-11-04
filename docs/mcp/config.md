### MCP-CONF-1 — The project config file named by `MCP_GITLAB_PROJECT_CONFIG` is loaded and validated once per process before any tool call
- **kind:** req

`loadAndCacheProjectConfig()` in `context.cjs`, called from `server.cjs` `main()`, loads and validates it exactly once against the schema tag `kekrop-mcp-gitlab-config/1` (`validateProjectConfig` in `policy.cjs`). Later readers get the cached value through `getProjectConfig()`, never a re-read, and no tool loads it lazily.

### MCP-CONF-2 — An absent project config is fatal at server startup, with no opt-out
- **kind:** req

`MCP_GITLAB_PROJECT_CONFIG` unset or blank, or naming a missing file, makes the loader throw, naming the env var and (when unset) the default path `.claude/mcp-gitlab-config.json`. `main()` turns that into one stderr line and exit 1, like every other bootstrap precondition. There is no grace period or warning-only mode, so a consumer cannot re-vendor past it unnoticed.

### MCP-CONF-3 — A present but invalid project config is fatal and names the offending field
- **kind:** req

Unreadable, unparsable or schema-invalid files fail startup: a required string or number missing or wrongly shaped, `roles`/`labels`/`naming`/`barrier`/`workItems` not objects, a malformed `naming["extra-branches"]` regex source, or a `barrier.jobs` entry that is not a non-empty, distinct job-name string. A freshly seeded template with every field still `<...>` is this case, not the absent one.

### MCP-CONF-4 — The project config is mandatory because optional wiring would leave features silently dead
- **kind:** info

Assignee derivation and `naming["extra-branches"]` read the config. A consumer with no config would get a feature that looks installed and does nothing, which is worse than a server that refuses to start until the config is filled in.

### MCP-CONF-5 — bootstrap.sh points `MCP_GITLAB_PROJECT_CONFIG` at the seeded config on every entry, so an unfilled template fails with a field-level message
- **kind:** req

The variable defaults to `.claude/mcp-gitlab-config.json`, the path the blank template is seeded to. After a re-vendor it therefore always points at the seeded file: filled, it loads; still blank, the invalid-config failure names the placeholder field instead of a vaguer "no variable set".

### MCP-CONF-6 — The config carries required connection fields and a role map whose optional `email` is read only by the doc-first merge gate
- **kind:** info
- **depends:** MCP-LROLE-10

Required: `schema` (equal to the tag), `host`, `projectPath` and `defaultBranch` (non-empty strings), `projectId` (a positive integer), `labels` (object) and `roles` (object, `role -> {username, patFile}`; a layer role's key has the same shape, MCP-LROLE-10).
Optional `roles[<role>].email` is the role's commit email; only the doc-first merge gate reads it, for `roles["tech-writer"]`.

### MCP-CONF-7 — Every optional config block is optional, and the loader only checks shape for most of them
- **kind:** info

Optional blocks: `naming` (`extra-branches` array; `pre-release-tag` regex source), `barrier` (`jobs`), `workItems`, `noModules`, `reworkCap`, `testsAdded`, `closeSteps`, `releasePlan`, `reviewNotApplicable` (`logicPaths` array). Absent, `null` or `{}` all mean "declares nothing". The loader is a machine-readable statement of the project's vocabulary, not a second copy of the label or identity rules.

### MCP-CONF-8 — `barrier.jobs` makes the merge gate check each named CI job individually in the covered pipelines
- **kind:** info

`mr_merge` checks each declared job's own status in the MR's covered pipelines (the head pipeline and the latest branch pipeline, only of the MR head sha), plays an unplayed one, and posts an MR thread naming a failed one. `mr_merge_checks` reads the same config through the shared evaluator `tools/lib/merge-gate.cjs` but never plays a job or posts a thread.

### MCP-CONF-9 — With `workItems.usesMilestones` true, `work_item_create` refuses an item that names no milestone
- **kind:** req

The item must carry `milestoneId` or the explicit `noMilestone: true`; a `follow-up` Task is exempt. The default is `false`.

### MCP-CONF-10 — A Task's English body must state its completion condition under a declared heading
- **kind:** req

`workItems.completionHeadings` is a non-empty array of distinct heading strings, default `["Done when", "Oracle"]`. `work_item_create`, and `work_item_update` when the description changes, refuse a Task whose English body has none of them. An Issue is never checked.

### MCP-CONF-11 — A `module::*` label is refused when the project declares it has no modules
- **kind:** req

With `"noModules": true`, `label_create` refuses any `module::*` name case-insensitively and makes no network call. `false`, `null` or absent means undeclared, and `module::*` is allowed.

### MCP-CONF-12 — `reviewNotApplicable.logicPaths` lets a project declare which paths hold its executable logic for the review::not-applicable diff leg
- **kind:** req

The optional config key `reviewNotApplicable.logicPaths` is an array of entries, each either a directory prefix ending in `/` or an exact file path. An entry ending in `/` matches every path under that directory; an entry without a trailing `/` matches only that exact file path. When present, the `review::not-applicable` diff leg of the merge gate refuses an MR whose diff touches any path matching an entry. Matching is case-sensitive and byte-exact, with no path normalization. A renamed file is checked by both its old and its new path. When the key is absent, `null` or the block is `{}`, the built-in list applies unchanged: the prefixes `tooling/`, `core/`, `stack/` and the exact file `bootstrap.sh`.

### MCP-CONF-13 — The config loader refuses an invalid `reviewNotApplicable.logicPaths`, naming the rule
- **kind:** req

At config load, `reviewNotApplicable.logicPaths` is refused when it is an empty array, when any entry is not a string, or when any entry is an absolute path or contains a `..` segment. Each refusal names the violated rule. A present but invalid value never silently falls back to the built-in list. Entries must be normalized repo-relative POSIX paths, so the loader also refuses an entry with a leading `./` or any `.` or empty segment (such as `a//b`), an entry containing a backslash, and an entry with leading or trailing whitespace.

### MCP-CONF-14 — The review::not-applicable refusal names the path list applied and its source
- **kind:** req

When the diff leg refuses, its text lists the entries actually applied and states their source: `config` when `reviewNotApplicable.logicPaths` supplied them, `built-in default` otherwise. `mr_merge` and `mr_merge_checks` report the same list and source, as both use the shared evaluator.

### MCP-CONF-15 — The optional `groupWrites` key switches the group-level tools on, defaults to off and is validated at startup
- **kind:** req

`groupWrites` is a boolean in the project config. Absent means `false`. Any other type (a string, a number, `null`) makes `validateProjectConfig` fail startup, naming the key. Only a consumer that needs the group-level tools sets it to `true`; everywhere else the server stays closed to its group.

### MCP-CONF-16 — The target group of a group-level tool defaults to the parent group of the configured `projectPath`
- **kind:** req

When the call names no `group`, the target is `projectPath` with its last path segment removed. A `projectPath` with no parent group (a project in a user namespace or at the top level) leaves no default, so a call without `group` is refused. The result is decided from the config alone, before any network call.

### MCP-CONF-17 — An explicit `group` is accepted only when it is an ancestor of the configured `projectPath`
- **kind:** req

The `group` is a full path. It is accepted when `projectPath` starts with that path followed by `/`, so the parent group and every group above it qualify. A sibling group, a descendant, an unrelated group, the project path itself and a path that merely shares a name prefix are refused, naming the rule. The check runs from the config alone, before any network call, in one shared module that every group-level tool uses.

### MCP-CONF-18 — The optional `secretSinkDirs` key lists the directories a file sink may write into, and is validated at startup
- **kind:** req

`secretSinkDirs` is an array of absolute paths in the project config. Absent means an empty list, so every file sink is refused. Any other shape makes `validateProjectConfig` fail startup, naming the key: not an array, an entry that is not a non-empty string, an entry that is not an absolute path, or a duplicate entry. The file sink checks its target against this list.
