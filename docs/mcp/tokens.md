### MCP-TOK-1 — Four tools manage the access tokens and the deploy tokens of the pinned project and of an ancestor group, and leave other token kinds out
- **kind:** info
- **depends:** MCP-SINK-1

`token_list`, `token_create`, `token_rotate` and `token_revoke` act on project access tokens, group access tokens, project deploy tokens and group deploy tokens; each call names the kind and level with the type `project_access`, `group_access`, `project_deploy` or `group_deploy`. The personal access tokens of other users and the agents' own PATs are not managed by these tools. A secret these tools issue goes to a sink and is never returned (MCP-SINK-1).

### MCP-TOK-2 — The project-level token tools are served to the Architect and DevOps, the group-level calls to the Architect only
- **kind:** req
- **depends:** MCP-TOK-1

A `project_access` or `project_deploy` call is served on the Architect and DevOps servers. A `group_access` or `group_deploy` call is served on the Architect server only; the DevOps server refuses it. No other execution role is served any of the four tools. The project-level grant to DevOps rests on the Maintainer access that role holds on the project; a group token, access or deploy, is never within it.

### MCP-TOK-3 — A group-level token call is refused before any network call while `groupWrites` is off or when the group is not an ancestor
- **kind:** req
- **depends:** MCP-TOK-2, MCP-CONF-15, MCP-CONF-16, MCP-CONF-17, MCP-ADM-9

`token_list`, `token_create`, `token_rotate` and `token_revoke` with type `group_access` or `group_deploy` follow the group-level rule of MCP-ADM-9: with `groupWrites` absent or `false` the call is refused naming the key and the config file, and a target group that the ancestor guard (MCP-CONF-17) refuses, or a default that does not exist (MCP-CONF-16), is refused too. Both refusals are decided from the config alone, so no request is sent. Group tokens, access or deploy, are therefore listed only where `groupWrites` is on.

### MCP-TOK-4 — `token_list` returns each token's attributes and never a value
- **kind:** req
- **depends:** MCP-TOK-2, MCP-TOK-9

Each entry carries the id, name, scopes, the access level for an access token, the username for a deploy token, expiry, whether the token is active or revoked, and when it was last used. A revoked access token is listed with its revoked state; a revoked deploy token is not listed at all (MCP-TOK-9), so the revoked state never appears on a deploy-token entry. The token value is not part of any entry.

### MCP-TOK-5 — `token_create` requires an expiry and validates it against GitLab's limit before any request
- **kind:** req
- **depends:** MCP-TOK-2, MCP-TOK-14

The call takes the type, a name, the scopes, an access level (access types only) and `expiresAt`, a date written `YYYY-MM-DD`. An absent `expiresAt`, a value that is not such a date, a date before today (UTC) and a date more than 400 days ahead are refused, naming the rule, before any request is sent. There is no default expiry and no non-expiring token. A shorter limit set by the GitLab instance is GitLab's own refusal, which also comes before anything is issued. On `token_rotate` of an access token `expiresAt` is optional and, when given, follows the same rule; for a deploy token it follows MCP-TOK-14.

### MCP-TOK-6 — `token_create` and `token_rotate` require a sink, checked before any request, and return metadata only
- **kind:** req
- **depends:** MCP-TOK-5, MCP-SINK-1, MCP-SINK-2, MCP-SINK-3, MCP-SINK-5, MCP-SINK-7

The call must name a sink (MCP-SINK-1). A missing sink, a malformed one, a file sink outside `secretSinkDirs`, a create whose target already exists and a group sink refused by MCP-SINK-5 are all refused before the request that would issue the token, so a refusal issues nothing. The result holds the id, name, scopes, expiry and the sink written (MCP-SINK-7), and never the value.

### MCP-TOK-7 — `token_rotate` of an access token uses GitLab's rotate endpoint and overwrites the sink with the new value
- **kind:** req
- **depends:** MCP-TOK-6, MCP-SINK-3, MCP-SINK-4

For `project_access` and `group_access` the rotate request revokes the old value at once and issues a new one for the same token. The new value replaces the content of the file or the variable named by the sink, which is the one case where a sink may replace an existing target (MCP-SINK-3, MCP-SINK-4). The result is the metadata of the rotated token with its new expiry.

### MCP-TOK-8 — A sink failure after a token was issued or rotated yields the issued-then-lost error
- **kind:** req
- **depends:** MCP-TOK-6, MCP-TOK-7, MCP-TOK-15, MCP-SINK-6

When the write to the sink fails after `token_create` or an access-token `token_rotate` has been accepted by GitLab, the error is the one of MCP-SINK-6: it says the token was issued and is lost, names it by id and name, and gives the recovery, which is to rotate it again. It never carries the value. A deploy-token rotate whose sink write fails follows MCP-TOK-15 instead.

### MCP-TOK-9 — `token_revoke` revokes one token by id at the named level
- **kind:** req
- **depends:** MCP-TOK-2

The call names the type, any of the four, and the token id and revokes exactly that token. A revoked access token (project, group or personal) remains visible to `token_list` and is marked revoked; a revoked deploy token (project or group) is removed from `token_list`, because GitLab CE no longer returns it. The call needs no sink and returns the id and name of the revoked token.

### MCP-TOK-10 — A 403 from GitLab on a token call names the role GitLab requires
- **kind:** req
- **depends:** MCP-TOK-2

For a `project_access` or `project_deploy` call the error names the project Maintainer role, and for a `group_access` or `group_deploy` call the group Owner role, as the role the acting identity lacks.
### MCP-TOK-11 — The token value never appears in a result, an error, a thrown exception's text or the call journal
- **kind:** req
- **depends:** MCP-TOK-3, MCP-TOK-5, MCP-TOK-6, MCP-TOK-8, MCP-TOK-14, MCP-TOK-15, MCP-TOK-16, MCP-SINK-7

This holds for all four tools and all four types on every path: success, refusal before issue (MCP-TOK-3, MCP-TOK-5, MCP-TOK-6), failure after issue (MCP-TOK-8) and every outcome of a deploy-token rotate (MCP-TOK-15, MCP-TOK-16).

### MCP-TOK-12 — Deploy tokens are handled with the types `project_deploy` and `group_deploy`, under the same role split and group guard as access tokens
- **kind:** req
- **depends:** MCP-TOK-1, MCP-TOK-2, MCP-TOK-3

`token_list`, `token_create`, `token_revoke` and `token_rotate` accept the types `project_deploy` and `group_deploy`. The roles served and the refusals before any network call are those of MCP-TOK-2 and MCP-TOK-3: `project_deploy` on the Architect and DevOps servers, `group_deploy` on the Architect server only and only under `groupWrites` and the ancestor guard.

### MCP-TOK-13 — `token_create` of a deploy token takes a name, scopes, an optional username and a required expiry, and needs a sink
- **kind:** req
- **depends:** MCP-TOK-5, MCP-TOK-6, MCP-TOK-12

The call takes the type, a name, the scopes, an optional `username` and `expiresAt`. A deploy token has no access level, so none is accepted. `expiresAt` follows MCP-TOK-5 and the sink rules follow MCP-TOK-6, so a refusal issues nothing and the result holds the metadata and the sink written, never the value.

### MCP-TOK-14 — `token_rotate` of a deploy token creates a new token, writes it to the sink with overwrite, then revokes the old one
- **kind:** req
- **depends:** MCP-TOK-5, MCP-TOK-6, MCP-TOK-7, MCP-TOK-12, MCP-TOK-17, MCP-SINK-3, MCP-SINK-4

GitLab has no rotate endpoint for deploy tokens, so the call takes the old token's id, a sink and `expiresAt`, and works in this order: it reads the old token's name, scopes and username; it creates a new deploy token with that name, scopes and username and the requested expiry; it writes the new value to the sink, replacing the existing target (MCP-SINK-3, MCP-SINK-4); only then does it revoke the old token. `expiresAt` is required and follows MCP-TOK-5, because a deploy token has no default expiry. A refusal of the sink or of `expiresAt` comes before the create request. The old token's state decides whether the call proceeds (MCP-TOK-17). The result holds the metadata of the new token, the id of the revoked old one and the sink written, never the value.

### MCP-TOK-15 — When the sink write of a deploy-token rotate fails, the new token is revoked and the old one keeps working
- **kind:** req
- **depends:** MCP-TOK-14

The call revokes the new token it has just created, does not touch the old token, and reports that nothing changed: the old token is not revoked and the sink holds whatever it held before the call. The error carries no value.

### MCP-TOK-16 — When the revoke of the old token of a deploy-token rotate fails, the result reports both ids and the follow-up
- **kind:** req
- **depends:** MCP-TOK-14

The call reports the id of the new token and the id of the old one, states that the new value is already in the sink and that the old token is not revoked, and names the follow-up `token_revoke` with the old id. It carries no value.

### MCP-TOK-17 — A deploy-token rotate refuses an already revoked old token and rotates an expired one normally
- **kind:** req
- **depends:** MCP-TOK-14

A revoked deploy token is no longer returned by GitLab, so an old token that was already revoked is not found, and a call naming it is refused as not found, naming the id, before any request that issues a secret; a deliberately revoked token is therefore never revived. An old token that is expired but not revoked is rotated normally, which is the usual renewal: the order of MCP-TOK-14 applies and the expired token is revoked last.