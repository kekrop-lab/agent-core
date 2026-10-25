### MCP-RUN-1 — Six tools manage CI runners: list, create, update, delete, and enable or disable for a project
- **kind:** info

`runner_list`, `runner_create`, `runner_update`, `runner_delete`, `runner_enable_for_project` and `runner_disable_for_project`. They act on the runners of the pinned project, on group runners of an ancestor group, and on other projects inside the ancestor groups. They never return a runner authentication token.

### MCP-RUN-2 — The runner tools for the pinned project are served to the Architect and DevOps only
- **kind:** req

Listing, creating, updating and deleting a project runner of the pinned project, and enabling or disabling a runner on the pinned project, are served to the Architect and DevOps. No other execution role (Coder, Reviewer, QA, Runner, Tech-Writer) is served any runner tool, and the deny-by-default role tool matrix refuses them there. DevOps is limited to the pinned project: it cannot reach a group runner or another project.

### MCP-RUN-3 — A group runner or another project's runner call is Architect-only, needs `groupWrites`, and is refused before any network call otherwise
- **kind:** req
- **depends:** MCP-CONF-15, MCP-CONF-16, MCP-CONF-17, MCP-ADM-9, MCP-RUN-2

A call for a group runner of an ancestor group, and a call that enables or disables a runner on a project other than the pinned one, are served to the Architect only. Each is refused with no network call while `groupWrites` is absent or false, and the refusal names the key and the config file. A group that is not an ancestor of `projectPath`, and a project path that does not lie inside an ancestor group, are refused by the ancestor guard with no network call.

### MCP-RUN-4 — `runner_list` returns each runner's attributes and the projects that have it enabled, and never a token
- **kind:** req
- **depends:** MCP-RUN-2, MCP-RUN-3

Per runner: id, description, type (instance, group or project), tags, whether it runs untagged jobs, whether it is protected (its `access_level`), whether it is paused, its online status, and the projects that have it enabled. No authentication token is part of the result, whatever GitLab returns.

### MCP-RUN-5 — `runner_create` creates a project or group runner with the requested description, tags, untagged flag, access level and paused state
- **kind:** req
- **depends:** MCP-RUN-2, MCP-RUN-3, MCP-RUN-7

The runner is a project runner of the pinned project or a group runner of the ancestor group named by the call. The values GitLab applied are what the result reports (MCP-RUN-7). The call sets the description, the tags, whether the runner runs untagged jobs, the `access_level` (`ref_protected` or `not_protected`) and whether it starts paused. Any other `access_level` is refused before any request.

### MCP-RUN-6 — `runner_create` hands the authentication token only to a `file` sink, and refuses a variable sink before any request
- **kind:** req
- **depends:** MCP-SINK-1, MCP-SINK-2, MCP-SINK-3, MCP-SINK-4, MCP-SINK-6, MCP-RUN-5

A sink is required. A `variable` sink is refused, naming the rule, and so is a missing sink or a file sink the secret-sink checks refuse; each refusal happens before the request that would create the runner, so nothing is issued. The token's one consumer is the runner registration on the host, which reads a file. The file write follows the secret-sink facts, including the issued-then-lost error when the write fails after the runner was created.

### MCP-RUN-7 — The `runner_create` result is metadata only, and the token never appears anywhere
- **kind:** req
- **depends:** MCP-SINK-7, MCP-RUN-6

The result carries the runner id, description, type, tags, access level, paused state and the sink target path. The values reported are those GitLab applied, read back after the token is stored. When that read fails, the requested values stand in, the result says so with `detailsUnavailable`, and the create still succeeds. The authentication token is absent from every result, error, thrown exception's text and the call journal, on success, on refusal and on failure after the runner was created, as MCP-SINK-7 requires.

### MCP-RUN-8 — `runner_update` changes tags, paused state, `access_level` and description of one runner by id
- **kind:** req
- **depends:** MCP-RUN-2, MCP-RUN-3

Only the fields the call names change. The result is the runner's metadata, never a token. Its role split and refusals are those of MCP-RUN-2 and MCP-RUN-3. A project runner that is also enabled on another project is refused, the refusal naming those projects and pointing to `runner_disable_for_project`, because an update would reach beyond the project. The scope check reads the runner and then acts, as GitLab has no conditional update, and it relies on the runner's `projects` list being complete.

### MCP-RUN-9 — `runner_delete` removes one runner by id
- **kind:** req
- **depends:** MCP-RUN-2, MCP-RUN-3

It removes a runner, including a duplicate left by a failed registration, without a manual step. A runner that does not exist is reported as such, not as success. Its role split and refusals are those of MCP-RUN-2 and MCP-RUN-3. A project runner that is also enabled on another project is refused, naming those projects and pointing to `runner_disable_for_project`, because a delete removes the runner for every project. The scope check reads the runner and then acts, as GitLab has no conditional delete, so a project enabled in between is affected too; it relies on the runner's `projects` list being complete.

### MCP-RUN-10 — `runner_enable_for_project` and `runner_disable_for_project` toggle one runner on one project
- **kind:** req
- **depends:** MCP-RUN-2, MCP-RUN-3

On the pinned project the Architect and DevOps may enable or disable a runner. On any other project inside the ancestor groups only the Architect may, under MCP-RUN-3. A project path outside the ancestor groups is refused before any network call.

### MCP-RUN-11 — A 403 from a runner call names the role GitLab requires
- **kind:** req
- **depends:** MCP-RUN-2, MCP-RUN-3

A bare 403 is rewritten to say which GitLab role the operation needs (Maintainer on the project for a project runner, Owner on the group for a group runner), so it is not read as a bad token. The message contains no token.

### MCP-RUN-12 — DevOps registers a runner on the host from the sink file inside the command and then verifies it with `runner_list`
- **kind:** req
- **depends:** MCP-RUN-6, MCP-RUN-4

The registration command reads the token from the sink file within the command itself (for example `--token "$(cat <file>)"`) and never prints it, echoes it or puts the literal value in a command line or a log. After registering, the Architect or DevOps checks with `runner_list` that the runner is listed and online.
