### MCP-REG-1 — The MCP server is a plain Node process that Claude Code spawns per session, with no port, daemon or container
- **kind:** info

`tooling/mcp-gitlab/server.cjs` speaks line-delimited JSON-RPC 2.0 over its own stdin/stdout. Claude Code spawns it as a child for the lifetime of one session, like any command-line tool.
Registering the server tells Claude Code the launch command and its environment; it stands up no infrastructure.

### MCP-REG-2 — Project-scoped servers are declared in a tracked `.mcp.json` with one `mcp-gitlab-<role>` entry per role
- **kind:** info

`.mcp.json` sits at the repository root and is tracked normally. It carries no secret: host, numeric project id, role name and the `repo::*` label are all already-public project facts.

### MCP-REG-3 — bootstrap.sh generates or merges `.mcp.json`, and a consumer never hand-writes it
- **kind:** req

Each entry is derived from the role list the target's own vendored `.claude/tooling/mcp-gitlab/policy.cjs` exports as `ROLES`, never from a second hand-typed list. It launches the consumer's own vendored `.claude/tooling/mcp-gitlab/supervisor.cjs` (`--mcp-server-path` overrides this for a newly created entry only), which launches `server.cjs` next to it.
Why: a hand-copied entry can point at agent-core's own source-tree path instead of the consumer's vendored one.

### MCP-REG-4 — bootstrap.sh writes an entry for every role of the project's role set whether or not the project dispatches them
- **kind:** req
- **depends:** MCP-LROLE-4

An entry for a role the project never dispatches sits unused: no session's `tools:` frontmatter grants its tools, and no PAT file for it needs to exist. Which roles a project dispatches is the project's own routing choice and is not read by this step.

### MCP-REG-5 — The `--mcp-host` and `--mcp-project-id` flags are a pair, and passing exactly one is a usage error
- **kind:** req

Run bootstrap.sh from the consumer's working copy against a clone of the tag being vendored, with `--mcp-host <host> --mcp-project-id <id>`. The host takes no trailing `/api`. A host from one source paired with a project id from another is exactly the mismatched-coordinate guess this step rules out.

### MCP-REG-6 — Every generated or refreshed entry carries the connection env vars, and the project-config variable is always wired
- **kind:** req

Env: `MCP_GITLAB_HOST`, `MCP_GITLAB_PROJECT_ID`, `MCP_GITLAB_ROLE` and `MCP_GITLAB_PROJECT_CONFIG`. `MCP_GITLAB_REPO_LABEL` and `MCP_GITLAB_SECRETS_DIR` are written only when `--mcp-repo-label` / `--mcp-secrets-dir` was given on that run.
`--mcp-project-config` defaults to `.claude/mcp-gitlab-config.json`; the flag only changes the path and never opts out of wiring the variable.

### MCP-REG-7 — The `--mcp-*` flags are optional once project_params.md section 1 has its host and project id filled
- **kind:** req

A plain re-vendor (bootstrap.sh without flags, `/sync-instructions`, or the apply.sh/install.sh wrappers, which do not forward `--mcp-*`) reads "GitLab host" and "Numeric project id" from `.claude/project_params.md` section 1 and generates or refreshes `.mcp.json`. A row still left as `<...>` counts as absent; bootstrap.sh never guesses past an unanswered parameter.

### MCP-REG-8 — The `.mcp.json` step skips with an explanation, and does not fail the run, when neither flags nor a filled section 1 are available
- **kind:** req

This is the ordinary state of a genuinely first vendoring run, since that same run seeds project_params.md with placeholders. The step prints exactly why it skipped.

### MCP-REG-9 — An existing `.mcp.json` is merged and never clobbered
- **kind:** req

An `mcpServers` entry not named `mcp-gitlab-<role>` survives every re-run untouched. For an existing `mcp-gitlab-<role>` entry only its `env` keys are refreshed (`MCP_GITLAB_HOST`, `_PROJECT_ID`, `_ROLE`, `_PROJECT_CONFIG`; `_REPO_LABEL` / `_SECRETS_DIR` only when given on that run). `command` and `args` are read once at creation and never rewritten.
Why: a customized launch command survives, and this repository's own source-tree entry survives its own re-vendor without a special case.

### MCP-REG-10 — The fences arm from the `.mcp.json` committed at git HEAD, so generation takes two passes
- **kind:** req

Generating `.mcp.json` in the working tree does not arm gitlab-fence.cjs or gitlab-secrets-file-fence.cjs: the arming check reads `git show HEAD:.mcp.json`, never the working-tree copy. The sequence is generate, commit `.mcp.json`, then re-run bootstrap.sh (or `/sync-instructions`).
Why: reading the working tree is a live bypass, since a session could edit `MCP_GITLAB_HOST` to a decoy with the Edit tool, which the Bash-only fence does not cover.

### MCP-REG-11 — bootstrap.sh pre-approves the role servers by writing an explicit `enabledMcpjsonServers` list into the committed `.claude/settings.json`
- **kind:** req

The `mcp-gitlab-<role>` names come from the same `ROLES` export as `.mcp.json`. Wiring is gated on the condition gitlab-fence.cjs uses (a committed `.mcp.json` at git HEAD naming a determinable host) and is reported on every run as `ARMED`, `DISARMED`, `NOT wired` or `ARMING CHECK FAILED`. An unrelated existing `enabledMcpjsonServers` entry is merged, never touched.

### MCP-REG-12 — A registered server stays "Pending approval" until workspace trust and server pre-approval both hold
- **kind:** info

Pending servers are never connected, so every `mcp__mcp-gitlab-<role>__*` tool is absent. A dispatched sub-session cannot answer the approval dialog and is covered by the outer top-level session's approval.
Trust is one interactive step per machine: run `claude` in the project's top-level checkout once and accept its prompt before the first dispatch. Never do this inside a worktree.

### MCP-REG-13 — Pre-approval uses the committed explicit server list, not a blanket flag or a local settings file
- **kind:** info

Measured: once trust holds, `enabledMcpjsonServers` and `enableAllProjectMcpServers`, in committed `settings.json` or git-ignored `settings.local.json`, all behave identically; before trust none works.
The committed explicit list is used because it alone reaches a consumer through bootstrap.sh and survives a fresh clone, and a blanket flag would auto-approve whatever a future `.mcp.json` entry adds, unreviewed.

### MCP-REG-14 — Workspace trust cannot be seeded by any committed file, and a worktree needs no settings of its own
- **kind:** info

Trust is `hasTrustDialogAccepted` on the directory's entry in `~/.claude.json`. Non-interactive `-p` mode does not grant it: "skipped" means silently treated as untrusted.
A linked worktree has no entry of its own and no `settings.local.json`, yet a role dispatched there reaches the MCP tools through the outer session's connections. Do not copy settings files into a worktree.

### MCP-REG-15 — A re-vendored server fix takes effect only after the top-level session restarts
- **kind:** req

`server.cjs` loads every tool module once at startup and caches it for the process lifetime; there is no hot reload or file watch. `tooling/apply.sh` therefore ends its output with a "RESTART THE CLAUDE CODE SESSION" notice listing the changed server, hook, `settings.json` and `.mcp.json` files whenever the sync touched any, and the CI sync job carries the same notice into the bump-MR description.

### MCP-REG-16 — The server keeps no state a restart could lose, so a restart is always a valid recovery
- **kind:** info
- **depends:** MCP-MR-53, MCP-MR-60

The process lives exactly as long as the session that spawned it. What it holds in memory, the reuse of MCP-MR-53 and the marks of MCP-MR-60, is only a shortcut. A restart has nothing to migrate or replay, and a fresh process needs nothing its `.mcp.json` entry does not already carry.
