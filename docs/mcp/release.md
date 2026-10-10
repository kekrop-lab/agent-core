### MCP-REL-1 — `tag_create` accepts a final `vX.Y.Z` tag or a release-candidate `vX.Y.Z-rc.N` tag and names which it created
- **kind:** req

N is an integer from 1; the result names the kind, `release` or `pre-release`. A project may replace the default rc pattern `^v\d+\.\d+\.\d+-rc\.[1-9]\d*$` with its own regex source under `naming["pre-release-tag"]` in `.claude/mcp-gitlab-config.json`; a malformed value fails server startup naming the key.

### MCP-REL-2 — A release-candidate tag is not a release cut
- **kind:** info

An rc tag starts the project's tag pipeline (for example a test-stand deploy). The final tag and its Release are created only on the user's release decision. `tag_delete` has no naming rule, so it also deletes a mistaken rc tag.

### MCP-REL-3 — `release_create` takes final tags only and always sends a non-empty tag message
- **kind:** req

An rc name is refused with a pointer to `tag_create`. GitLab mints a LIGHTWEIGHT tag when `tag_message` is empty, so the tool always sends one: the optional `tagMessage`, defaulting to the effective release title (`name` when non-empty, else `tagName`). An explicitly passed empty or whitespace-only `tagMessage` is refused up front with no network call.

### MCP-REL-4 — `release_create` confirms the tag object is annotated after the write
- **kind:** req

A separate `GET .../repository/tags/<tag>`, distinct from the built-in `verify` re-fetch of `/releases/:tag` that checks the Release description, confirms the tag has a non-empty `message`. A lightweight tag at that point is a refused result saying the Release was created but the tag was not genuinely annotated.

### MCP-REL-5 — `attachToExistingTag` is a repair mode that requires the tag to exist and always warns that the tag pipeline already ran
- **kind:** req

With `attachToExistingTag: true` (default `false`) the tag is REQUIRED to exist, refused naming the tag otherwise; `ref` and `tagMessage` are refused if given. The lightweight-tag check reports rather than refuses, since a lightweight tag is the state being repaired. The success result always carries a `warning`: the tag pipeline already ran with no Release object to read, so the publish target (`scripts/publish-release.sh` or anything reading the Release synchronously) must be checked by hand. GitLab's refusal when a Release already exists reaches the caller verbatim.

### MCP-REL-6 — `release_delete` removes only the Release object, and `release_update` edits only an existing Release's description and name
- **kind:** req

`release_delete` never deletes the underlying tag; `tag_delete` is separate. `release_update` (Architect-only) changes `description` and/or `name` through `PUT .../releases/:tag_name`, never `released_at`, milestones, asset links or the tag. It GETs first and refuses naming the tag when no Release exists, so it never creates one. `tag_delete` and `release_delete` report GitLab's own refusal (for example a protected tag) verbatim.

### MCP-REL-7 — `release_get` and `release_list` are read tools for every role and keep an absent Release distinct from an empty description
- **kind:** req

`release_get` reads one Release by tag name and refuses naming the tag when none exists; a Release whose description is the empty string returns normally with `description: ""`. `release_list` paginates to the complete set.

### MCP-REL-8 — `milestone_update` changes a milestone's title and/or description only
- **kind:** req

At least one is required. It never touches state or item assignments, and there is no separate rename tool. The milestone tools are `milestone_create`, `milestone_list`, `milestone_get`, `milestone_items`, `milestone_update`, `milestone_close` and `milestone_reopen`; `milestone_close` refuses while items are open.

### MCP-REL-9 — `protected_branches_list` and `protected_tags_list` are read tools for every role and return an empty list when nothing is protected
- **kind:** req

They read `GET .../protected_branches` (pattern or name, push and merge access levels, `allow_force_push`) and `GET .../protected_tags` (pattern or name, `create_access_levels`), paginate to the end, and are strictly read-only. Reading who may push exposes no credential, unlike a CI/CD-variable read.

### MCP-REL-10 — `protected_branch_protect` creates a rule, reports an identical one as unchanged, and refuses to change a different one
- **kind:** req

Architect-only. A rule with no match for the exact `name` is created (`{before: null, after: <rule>}`); a matching rule with the same push level, merge level and force-push flag, each a plain role-level grant, succeeds with no write; any difference, including a rule scoped to a user or group, is refused showing the current and requested rule side by side and saying changing or removing a rule is a human's act in the GitLab UI.

### MCP-REL-11 — `protected_branch_protect` accepts only the three plain role levels and defaults force-push to off
- **kind:** req

`pushAccessLevel` and `mergeAccessLevel` accept `0` (No one), `30` (Developers + Maintainers) or `40` (Maintainers) and are refused by name otherwise. `allowForcePush` defaults to `false` when omitted, never silently `true`.

### MCP-REL-12 — Updating or unprotecting a protected branch, and any protected-tag write, have no tool by decision
- **kind:** info

GitLab CE's update path is awkward and the generic update (unprotect, then re-protect) leaves the branch genuinely unprotected for a window. Weakening acts are left to a human; protected tags stay read-only.

### MCP-REL-13 — `milestone_reopen` moves a closed milestone back to active, is Architect-only, and sends no write for an already-active one
- **kind:** req

It reads the milestone by numeric id and sends `PUT .../milestones/:id` with `state_event=activate` only when it is not active; an already-active milestone succeeds, is reported as already active, and gets no write. It exists because a closed milestone's title cannot be reused by `milestone_create` and `milestone_update` never touches state.
