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
