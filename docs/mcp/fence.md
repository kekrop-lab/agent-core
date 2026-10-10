### MCP-FENCE-1 — The fence catches confusion and drift, not a session that deliberately works around it
- **kind:** info

`tooling/hooks/gitlab-fence.cjs` and the sibling script-execution guard `tooling/hooks/script-allowlist-guard.cjs` catch a role that misread an instruction, a script run out of its context, or an undeclared new script. A wrapper script that runs a fenced command is not detectable by heuristics over shell text. The boundary that holds is the credential: a script classified for CI or a human terminal fails from a session because it has no token, not because a hook refused it.

### MCP-FENCE-2 — Any `glab` invocation is denied regardless of arguments or wrapping
- **kind:** req

`gitlab-fence.cjs` is a `PreToolUse` hook on the Bash tool, wired by bootstrap.sh, and runs in every session including the interactive Architect. It resolves past a leading `env`, re-tokenizes and re-checks a `sh -c` / `bash -c` argument recursively, and resolves the launchers `timeout`, `nohup`, `nice`, `command`, `xargs`, `exec` and `find -exec` (in any position, chained or combined) through `PROCESS_WRAPPER_RESOLVERS`. The refusal names the tool families to use instead.

### MCP-FENCE-3 — The wrapper list is a bounded enumeration, not a claim of completeness
- **kind:** info

Not covered: `setsid`, `sudo`, `flock` and any other launcher not yet demonstrated as a live bypass. The hook's own header ("Why an enumeration, and what it does not catch") explains why no wrapper-name-free structural rule was found safe.

### MCP-FENCE-4 — A `curl` or `wget` call to the project's GitLab host is denied, and a call to an unrelated host is allowed only while the host is determinable
- **kind:** req

The host set is every `mcpServers.*.env.MCP_GITLAB_HOST` in the `.mcp.json` committed at the current branch's git HEAD, in both scheme-qualified and bare `host[:port]` form, plus the `localhost`, `127.0.0.1` and `::1` aliases (same port) of whichever one is configured.

### MCP-FENCE-5 — When the GitLab host cannot be determined the fence denies every `curl` and `wget`
- **kind:** req

A missing or malformed `.mcp.json`, or one declaring more than one distinct `MCP_GITLAB_HOST`, puts the leg into a "host indeterminate" state in which every `curl`/`wget` is denied, unrelated hosts included. A guard whose job is telling the GitLab host apart from everything else must not guess "not the GitLab host" because its own configuration broke.

### MCP-FENCE-6 — The fence reads `.mcp.json` from git HEAD, so an uncommitted edit cannot disarm it
- **kind:** req

The check runs `git show HEAD:.mcp.json`, never the working tree, because the hook guards Bash only and a working-tree edit made with Edit or Write would silently disarm it. Limit: a session can still `git commit` a rewritten `.mcp.json`, but that is an auditable act in the repository history. The hook job therefore needs `git` on `PATH`.

### MCP-FENCE-7 — Loopback host-alias coverage is a list, not a proof of completeness
- **kind:** info

Not covered: a custom `/etc/hosts` alias, an IPv4-mapped IPv6 literal, a reverse proxy or SSH port-forward, and a container-internal hostname resolving to the same instance (this project's CI has that shape through `PRIVATE_API_V4_URL_OVERRIDE`). The hook knows three spellings of "this machine, this port" and nothing about network topology.

### MCP-FENCE-8 — A command that references a path under the secrets directory is denied as a class, except `git`
- **kind:** req

Any command (`git` excepted) whose command word or argument tokens reference `.claude/secrets` is denied, not a fixed list of reader binaries: `awk`, `sed`, `grep`, `python3 -c` and a `curl -F file=@<pat-path>` upload all read or exfiltrate the file, so a list of reader binaries cannot be complete. That includes `cp`/`mv` of a PAT file into a worktree, which is never needed because worktrees fall back to the main checkout's file.

### MCP-FENCE-9 — The one carve-out is `git`, and anything else that seems to need one is a missing MCP tool
- **kind:** info

The MCP does not cover a real working tree; the credential half of push and pull is `tooling/git-credential-agent.sh`, invoked by `git` itself and never naming a PAT path on a command line a session composes. Every refusal message names the tool family to reach for instead of the hook growing a wider exception list.

### MCP-FENCE-10 — The fence is deliberately blind to session type
- **kind:** info

A `PreToolUse` payload carries no field identifying a sub-session, so an "is this the interactive session" carve-out would have had to invent a signal. The hook reads only the command string (and, indirectly, `.mcp.json`), so no future payload field can grant an exemption by accident.

### MCP-FENCE-11 — A second hook denies the file tools Read, Write, Edit, Glob and Grep on anything under the secrets directory
- **kind:** req

`tooling/hooks/gitlab-secrets-file-fence.cjs` denies a call whose `file_path` (Read/Write/Edit) or `path` (Glob/Grep) resolves through real filesystem resolution under `.claude/secrets`; relative paths, `..`, mixed separators and symlinks or junctions are caught alike. Glob's `pattern` and Grep's `glob` are also checked by literal substring. It is wired on the same condition as gitlab-fence.cjs, so both arm and disarm together.

### MCP-FENCE-12 — A bare Glob with no path segment can still list the PAT file's path but never its content
- **kind:** info

Claude Code's Glob does not honour `.gitignore`, so a pattern such as `*.pat` searched from the project root enumerates `.claude/secrets/gitlab/<role>.pat`. That reveals only existence and location, already documented in project_params.md; the tools that can return content, Read and Grep, are the ones the hook closes.

### MCP-FENCE-13 — The only agent-composed route past the fence is a human running the command in an external terminal
- **kind:** info

The agent may compose the command as text; a human pastes it into their own shell outside Claude Code. Pasting it back with the `!` prefix still goes through Bash and is denied. The server has no `gitlab_raw` passthrough: a hatch reachable by an agent is a hole in the door, and the manual cost is the pressure that gets the missing tool added. The declared script channel is routine, not a last resort.

### MCP-FENCE-14 — The hooks are an early error message, and a missing credential is the real boundary for CI-only scripts
- **kind:** info

Scripts under `tooling/` and `scripts/` that reach GitLab outside the MCP server and authenticate with a masked, protected CI variable and no PAT fallback (`scripts/publish-release.sh`, `scripts/contract-check.cjs`) cannot run from any session. Those deliberately session-reachable (`tooling/sync-instructions.sh`, `tooling/closing-keyword-guard.sh`) fall back to the architect or agent PAT as the documented local counterpart of the CI path.

### MCP-FENCE-15 — The fence is armed only where `.mcp.json` is committed, so "no alternative to the MCP" holds for an adopted consumer, not for the instruction set
- **kind:** info

bootstrap.sh wires the two fences conditionally on a committed `.mcp.json` at HEAD naming a determinable host; a fresh consumer has neither wired. A previously wired entry is actively removed when the condition stops holding (disarming leaves an operation with a replacement, arming over nothing leaves one without).

### MCP-FENCE-16 — The fence resolves `sh -c` but cannot see inside a script file
- **kind:** info
- **depends:** MCP-COV-7

Vendored scripts such as `tooling/post-mr-note.sh`, `tooling/merge-gate-legs.sh` and `tooling/sync-instructions.sh` reach the GitLab host with `curl` through one authenticated `curl -K -` wrapper each, which keeps the token off the command line by feeding the header through stdin. The fence is a boundary against a direct call and a non-boundary one level down; the set of such scripts is the declared, drift-checked inventory of MCP-COV-7.
