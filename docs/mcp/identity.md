### MCP-ID-1 — The server's role comes only from `MCP_GITLAB_ROLE` at launch, with no default and no ambient fallback
- **kind:** req
- **depends:** MCP-LROLE-4

An unset `MCP_GITLAB_ROLE` is a fail-stop, never an implicit identity. An unset or unrecognized value never falls through to the shared `glab` config or any other credential: it is validated against `ROLES` in `policy.cjs` (the core roles `architect`, `coder`, `devops`, `tech-writer`, `reviewer`, `qa`, `runner`, then the roles of the selected layers, MCP-LROLE-4) and refused by name when not a member.

### MCP-ID-2 — A GitLab client is built only by two zero-argument resolvers, so a call argument cannot change the role, host, project or secrets directory
- **kind:** req

`context.cjs` and `tools/lib/gitlab-context.cjs` are the only places that construct a client, and both read connection facts from `process.env` only. No tool module calls `createClient()`. A `role`, `host`, `projectId` or `secretsDir` key in call arguments is read by no handler and never reaches a request: a handler called directly ignores it, and through `tools/call` the schema check refuses the unrecognized key.

### MCP-ID-3 — A missing PAT file for the declared role is its own fail-stop and never falls back to another role's credential
- **kind:** req

`GitlabTokenError` names the exact file path. A stronger role's PAT file sitting next to the declared role's missing one changes nothing: only the declared role's own `<role>.pat` filename is ever read.

### MCP-ID-4 — The server reads its PAT from `<MCP_GITLAB_SECRETS_DIR>/<role>.pat`, by default under `.claude/secrets/gitlab`
- **kind:** info

The default is resolved relative to the directory Claude Code launched the process from: the main checkout for an interactive session, or the worktree root for a dispatched sub-session. This repository's own `.mcp.json` sets no override, so the default is right in either place.

### MCP-ID-5 — A worktree without its own PAT file falls back to the same role's PAT in the main checkout
- **kind:** req

When the cwd-relative candidate has no file for the declared role, `readPatFileInternal()` in `gitlab.cjs` reads the same role's PAT under the main checkout's `.claude/secrets/gitlab/`, found with `git rev-parse --path-format=absolute --git-common-dir` run by the server itself (not through the Bash tool, so the fence never sees it). Nothing is copied into a worktree, and the fallback never reaches another role's file.

### MCP-ID-6 — Both resolvers leave the secrets directory unset when the env var is absent, so gitlab.cjs alone decides default versus fallback
- **kind:** info

A literal default applied by a resolver would be a non-empty string that `gitlab.cjs` treats as an explicit override and never falls back from. That is why neither `context.cjs` nor `tools/lib/gitlab-context.cjs` applies one.

### MCP-ID-7 — The shell push path reaches the main checkout's PAT through the credential helper, with no copy into a worktree
- **kind:** info
- **depends:** TOOL-CRED-4, TOOL-CRED-5

`git` is the fence's one carve-out. A push goes to the role's remote (TOOL-CRED-4); the read-only credential helper selected by that remote's repository-local configuration reads the PAT from the main checkout's secrets directory, whose absolute path the provisioning script wrote once (TOOL-CRED-5). A worktree computes no path and needs no copy.

### MCP-ID-8 — Each role is a separate MCP server with namespaced tools, and a role's session is granted only its own server's tools
- **kind:** info

Tool names are `mcp__mcp-gitlab-<role>__<tool>`, never a bare name a caller could point at any server. Each role's agent definition (`core/agents/<role>.md`, or the file a layer role entry names) has a `tools:` frontmatter that grants the matching `mcp__mcp-gitlab-<role>` prefix only.
Two independent layers point at the same role: the allowlist stops a call from being offered, and the PAT-file fail-stop stops it from authenticating.

### MCP-ID-9 — The server's own role pinning is the permission boundary, not the harness tool allowlist
- **kind:** info

An agent holding Bash can speak JSON-RPC to `server.cjs` over stdio, around the allowlist. The permission model still holds because the server pins the role from its own launch environment, never from a call, so the session acts as its own role with that role's PAT and `ROLE_TOOL_MATRIX` narrowing.

### MCP-ID-10 — The role-to-tool permission matrix is data in policy.cjs and is enforced on every `tools/call` before the handler runs
- **kind:** req

`server.cjs` `handleToolsCall` calls `checkToolPermission` from `policy.cjs` for each `tools/call`. The data is `READ_TOOLS` (every role), `ARCHITECT_ONLY_TOOLS`, and the per-role write tools in `ROLE_TOOL_MATRIX`; the Architect has blanket access. `policy.cjs` is also the single source for label-name boundaries and legal status transitions.

### MCP-ID-11 — The structural permission sweeps check routing consistency only and say nothing about whether a tool applies a rule
- **kind:** info

`architect-only-consistency` checks that a name is reachable if and only if it is listed; `tool-modules-consistency` checks that every listed name has a real module. Invoked bare, both are vacuous, so they need the real inventory passed in (the shell test suite passes it). A green sweep is a completeness check on the permission tables, never coverage evidence.

### MCP-ID-12 — A held-back checkout dispatches roles with a stale tool allowlist, not only stale instructions
- **kind:** info

The harness resolves a dispatched `subagent_type` from the session's own project directory. An older checkout therefore loads an agent definition whose `tools:` frontmatter may lack the `mcp__mcp-gitlab-<role>` entry that the current master adds.
