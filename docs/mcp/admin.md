### MCP-ADM-1 — The CI/CD variable tools never echo a written value and have no delete counterpart
- **kind:** req

Architect-only: `variable_list` omits values, `variable_get` returns one named key including its value, `variable_set` creates or updates and never echoes the sent value back. No delete tool exists, a deliberate decision recorded in each module's header.

### MCP-ADM-2 — A bare 403 from a variable tool is rewritten to name a project role below Maintainer
- **kind:** req

`withPermissionFloorHint` in `context.cjs` rewrites it, because CI/CD variables need a project role above Developer and the API's bare 403 reads as a bad token.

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

Measured live on the CE instance: REST has no list or delete for individual timelogs (only totals-only `time_stats`), so listing and deleting use GraphQL (`Issue.timelogs`, `timelogDelete`). A signed adjustment uses REST `add_spent_time` with an explicit `"<N>s"` duration, because GraphQL `timelogCreate` refuses a negative amount. A `/spend` quick action posted through `comment_post` is not a correction path, since nothing confirms its effect. The record is in `tools/lib/time-tracking.cjs`, and the read shape is pinned by the `graphql-time-tracking` point of `scripts/contract-check.cjs`.
