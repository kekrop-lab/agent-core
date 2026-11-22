### MCP-ADM-1 — The CI/CD variable tools never echo a written value and have a delete counterpart that is verified by read-back
- **kind:** req

`variable_list` omits values, `variable_get` returns one named key including its value, `variable_set` creates or updates and never echoes the sent value back. `variable_delete` removes one variable. The Architect's server serves all four; the DevOps server serves only `variable_list`, `variable_set` and `variable_delete`.

### MCP-ADM-2 — A bare 403 from a variable tool is rewritten to name the project role that is too low
- **kind:** req

`withPermissionFloorHint` in `context.cjs` rewrites it, because CI/CD variables need a project role above Developer and the API's bare 403 reads as a bad token. On the DevOps server the message names that the DevOps identity must be a project Maintainer.

### MCP-ADM-3 — `project_settings_get` reads exactly six project fields and nothing else
- **kind:** req

Architect-only, no arguments (host and project come from the session's context). It reads `merge_method`, `squash_option`, `remove_source_branch_after_merge`, `only_allow_merge_if_pipeline_succeeds`, `only_allow_merge_if_all_discussions_are_resolved` and `default_branch` off `GET /projects/:id`, never the whole object. It is a narrow single-purpose read, not a generic "GET any project field" pass-through: a missing operation is a missing tool, never grounds to open a general channel.

### MCP-ADM-4 — `project_settings_set` writes only the named merge-gate settings and verifies them by read-back
- **kind:** req

The same fields minus `default_branch` (a different blast radius: protected-branch rules and every open MR's target), each optional, at least one required. Only what is named is sent, an unrecognized key is refused, and GitLab's vocabulary is validated before any request. A field that fails to land is refused naming the before, requested and after values.

### MCP-ADM-5 — `time_tracking_get` returns a Task's billed time and every individual timelog entry
- **kind:** req

Architect-only and read-only, input `taskIid` only. It returns `timeStats` (`timeEstimateSeconds`, `totalSpentSeconds`) and each entry's numeric `id`, `gid`, author `username`, signed `seconds` (a subtraction is negative), `spentAt`, `summary` and `noteId`.

### MCP-ADM-6 — `time_tracking_correct` makes exactly one correction per call and refuses an invalid one before any write
- **kind:** req

Either `deleteTimelogId` (the numeric id the getter lists; an id that is not one of THIS Task's entries is refused) or `adjustSeconds` (a signed, non-zero amount added as a new entry with an optional `summary`; a subtraction larger than the current total is refused).

### MCP-ADM-7 — A time-tracking correction is reported successful only when the read-back shows exactly the expected change
- **kind:** req

The tool reads time tracking before and after. A deletion must remove the entry and move the total and count by exactly that entry; an adjustment must add exactly one entry with the sent seconds and summary and move the total by exactly that amount. Anything else, including a concurrent billing between the reads, is a refused result naming both totals.

### MCP-ADM-8 — Timelogs are listed and deleted through GraphQL and adjusted through REST because that is what the instance supports
- **kind:** info

Measured live on the CE instance: REST has no list or delete for individual timelogs (only totals-only `time_stats`), so listing and deleting use GraphQL (`Issue.timelogs`, `timelogDelete`). A signed adjustment uses REST `add_spent_time` with an explicit `"<N>s"` duration, because GraphQL `timelogCreate` refuses a negative amount. A `/spend` quick action posted through `comment_post` is not a correction path, since nothing confirms its effect. The record is in `tools/lib/time-tracking.cjs`, and the read shape is checked against the live instance by the `graphql-time-tracking` point of `scripts/contract-check.cjs`.

### MCP-ADM-9 — Every group-level tool is refused before any network call while `groupWrites` is not true
- **kind:** req

`group_variable_list`, `group_variable_get`, `group_variable_set` and `group_variable_delete` are Architect-only. While the config key `groupWrites` is absent or `false`, each is refused with no network call, and the refusal names the key and the config file. A refused target group (not an ancestor of `projectPath`) is likewise refused with no network call.

### MCP-ADM-10 — `group_variable_list` returns each group variable's attributes and never a value
- **kind:** req

Per variable: key, variable type, `protected`, `masked`, `hidden`, `raw`, environment scope and description. The `value` field is never part of the result, whatever the variable's visibility.

### MCP-ADM-11 — `group_variable_get` returns one variable by key and environment scope, with its value
- **kind:** req

It mirrors `variable_get`: the variable is addressed by key and environment scope, and the value is returned. A hidden variable's value is reported as unavailable, never as an empty string.

### MCP-ADM-12 — `group_variable_set` upserts by key and environment scope and never echoes or journals the value
- **kind:** req
- **depends:** MCP-ADM-26

`value` is required. The variable is created or updated, addressed by (key, `environmentScope`). Optional: `environmentScope`, `protected`, `masked`, `maskedAndHidden`, `raw`, `variableType`, `description`. Neither the result nor the call journal holds any part of the value. Deleting is `group_variable_delete` (MCP-ADM-26).

### MCP-ADM-13 — `group_variable_set` validates the key and a masked value before any request
- **kind:** req

The key shape is checked against GitLab's rule for variable keys. The value is checked against GitLab's masking rules when `masked` or `maskedAndHidden` is set, and also when an existing masked or hidden variable is updated with `masked` omitted; an explicit `masked: false` is exempt. A violation is refused with the violated rule named, with no network call and with no part of the value in the message.

### MCP-ADM-14 — `maskedAndHidden` applies only at creation, so a call that would change an existing variable's visibility is refused
- **kind:** req

`maskedAndHidden` can only be set when the variable is created. When the variable already exists, a call that would change its visibility is refused with that reason and nothing is written.

### MCP-ADM-15 — A bare 403 from a group variable tool is rewritten to name the missing group role
- **kind:** req

The API's bare 403 reads as a bad token, so the message names the group role the call needs. Group variables need the Owner role on the group, reading included.

### MCP-ADM-16 — No execution role can call any group-level variable tool
- **kind:** req

`group_variable_list`, `group_variable_get`, `group_variable_set` and `group_variable_delete` are absent from every execution role's matrix entry, so the deny-by-default check refuses them for Coder, DevOps, Reviewer, QA, Runner and Tech-Writer whatever the config says.

### MCP-ADM-21 — The DevOps server serves `variable_list`, `variable_set` and `variable_delete` for the project and never `variable_get`
- **kind:** req
- **depends:** MCP-ADM-1, MCP-ADM-25

These tools act on the project's variables only; no group variable is reachable from the DevOps server. `variable_get` is refused by the role tool matrix on the DevOps server because it returns a value, and no tool on that server returns a variable value. `variable_set` keeps its guarantees of MCP-ADM-1: it never echoes the sent value and validates the key. The coder, reviewer, qa, runner and tech-writer servers serve none of these tools. `variable_delete` keeps the guarantees of MCP-ADM-25.

### MCP-ADM-22 — DevOps is the one execution role provisioned as a project Maintainer
- **kind:** req

The DevOps identity is a project Maintainer, for project-level CI/CD administration. Every other execution role stays a project Developer. Group-level operations stay the Architect's. A secret that is not handed to agents stays a step in the GitLab UI.

### MCP-ADM-23 — On the DevOps server a 403 from a variable tool names the Maintainer requirement
- **kind:** req
- **depends:** MCP-ADM-2, MCP-ADM-22

When `variable_list`, `variable_set` or `variable_delete` is answered with a bare 403 on the DevOps server, the rewritten message says that the DevOps identity must be a project Maintainer. A consumer whose DevOps member is still a Developer gets this message from those three tools, and no other tool's behaviour changes.

### MCP-ADM-24 — The Maintainer role of the DevOps identity requires the default branch to allow push to No one
- **kind:** req
- **depends:** MCP-ADM-22

The precondition is that the default branch's protected rule allows push to No one, so a change reaches it only through a merge request. Without it a Maintainer token used outside the MCP server could push straight to the default branch and bypass the merge gate.

### MCP-ADM-25 — `variable_delete` removes one project CI/CD variable by key and environment scope and is served to the Architect and DevOps
- **kind:** req
- **depends:** MCP-ADM-1, MCP-ADM-27, MCP-ADM-28

`key` is required; `environmentScope` is optional. The tool acts on the pinned project's variables only. The Architect and DevOps servers serve it; the coder, reviewer, qa, runner and tech-writer servers do not. The result never holds a variable value. How the variable is chosen is MCP-ADM-27 and when the call counts as done is MCP-ADM-28.

### MCP-ADM-26 — `group_variable_delete` removes one group CI/CD variable by key and environment scope and is served to the Architect only
- **kind:** req
- **depends:** MCP-ADM-9, MCP-ADM-16, MCP-ADM-27, MCP-ADM-28, MCP-CONF-15, MCP-CONF-16, MCP-CONF-17

`key` is required; `environmentScope` and `group` are optional. It is refused with no network call while `groupWrites` is not true, and when the target group is not an ancestor of `projectPath` (MCP-ADM-9, MCP-CONF-15..17). No execution role can call it (MCP-ADM-16). Variable choice is MCP-ADM-27 and completion is MCP-ADM-28, both applied to the group's variables. The result never holds a variable value.

### MCP-ADM-27 — A variable delete addresses exactly one variable by key and environment scope and refuses an ambiguous or missing target
- **kind:** req

With `environmentScope` given, the variable is the one with that key and that scope. With no scope given, a key present under exactly one scope selects that variable. A key present under several scopes is refused, and the refusal names every scope it exists under. A key absent under the given scope, or absent altogether, is refused naming the key and the scope, and is never reported as success. A refused call deletes nothing.

### MCP-ADM-28 — A variable delete is reported successful only when a read-back shows the variable gone
- **kind:** req
- **depends:** MCP-ADM-4

After the delete request the tool reads the variables again. If the variable with that key and scope is no longer present, the call succeeds. If it is still present, the call is refused and the refusal names what is still there (key and scope, never the value). The same read-back pattern verifies a project settings write in MCP-ADM-4.

### MCP-ADM-29 — `container_registry_get` reads the project's `container_registry_access_level` and nothing else
- **kind:** req
- **depends:** MCP-ADM-3

Architect-only, no arguments (host and project come from the session's context). It reads the one field `container_registry_access_level` off `GET /projects/:id`, never the whole object. It is a narrow single-purpose read like MCP-ADM-3, not a pass-through for other project fields.

### MCP-ADM-30 — `container_registry_set` writes only `container_registry_access_level` and verifies it by read-back
- **kind:** req
- **depends:** MCP-ADM-4, MCP-ADM-33

Architect-only. `container_registry_access_level` is required and is validated against GitLab's vocabulary (`disabled`, `private`, `enabled`) before any request. The tool reads the value before the write and after it. A value that fails to land is refused naming the before, requested and after values, the same contract as `project_settings_set` (MCP-ADM-4).

### MCP-ADM-31 — `job_token_allowlist_list` returns every entry of the project's CI/CD job token inbound allowlist
- **kind:** req

Architect-only and read-only, no arguments. It reads the inbound allowlist of the pinned project, groups and projects both, and returns for each entry its kind (group or project), its numeric id and its path. A project with no entries returns an empty list, never an error. The list is read to the end across pages (MCP-PAG family).

### MCP-ADM-32 — `job_token_allowlist_add` and `job_token_allowlist_remove` change exactly one group or project entry per call
- **kind:** req
- **depends:** MCP-ADM-31, MCP-ADM-33

Architect-only. Each call names exactly one target, either a group or a project; naming both or neither is refused before any request. The tool acts on the pinned project's inbound allowlist only. Adding an entry that is already listed, or removing one that is not, is refused naming the target and is never reported as success. A target the instance does not know is refused with the instance's reason. A refused call changes nothing.

### MCP-ADM-33 — A registry or job-token write is reported successful only when the read-back shows exactly the expected state
- **kind:** req
- **depends:** MCP-ADM-4, MCP-ADM-28

`container_registry_set`, `job_token_allowlist_add`, `job_token_allowlist_remove` and `registry_cleanup_policy_set` read the state before the write and again after it, and never report success from the write request's status code alone. An add must leave the target listed, a remove must leave it absent, and in both cases the other entries must be unchanged. When the read-back disagrees, the call is refused and names the before, the requested and the after state. A concurrent change between the reads is a refused result too, never a success.

### MCP-ADM-34 — `registry_cleanup_policy_get` reads the project's container expiration policy fields and nothing else
- **kind:** req

Architect-only, no arguments. It reads the `container_expiration_policy` object off `GET /projects/:id` and returns its fields as GitLab names them (`enabled`, `cadence`, `keep_n`, `older_than`, `name_regex`, `name_regex_keep`), never the rest of the project object. A field GitLab omits is reported as absent, never invented.

### MCP-ADM-35 — `registry_cleanup_policy_set` writes only the named expiration policy fields and refuses an invalid one before any request
- **kind:** req
- **depends:** MCP-ADM-33, MCP-ADM-34

Architect-only. The writable fields are the ones MCP-ADM-34 returns, each optional, at least one required. Only what is named is sent, an unrecognized key is refused, and GitLab's vocabulary and types are validated before any request, with no network call on a violation. A field that fails to land is refused naming the before, requested and after values (MCP-ADM-33).

### MCP-ADM-36 — The registry, job-token allowlist and cleanup-policy tools are served to the Architect only
- **kind:** req
- **depends:** MCP-ADM-16, MCP-COV-8

`container_registry_get`, `container_registry_set`, `job_token_allowlist_list`, `job_token_allowlist_add`, `job_token_allowlist_remove`, `registry_cleanup_policy_get` and `registry_cleanup_policy_set` are absent from every execution role's matrix entry and are not read tools, so the deny-by-default check refuses them for Coder, DevOps, Reviewer, QA, Runner and Tech-Writer. Each has a row in the coverage registry (MCP-COV-8), and the coverage matrix drift check fails the pipeline while one is missing.
