### TOOL-HOOKRT-1 — A SessionStart hook does not fire again for a role dispatched into a linked worktree
- **kind:** info

A dispatched sub-session runs inside the same session and process as its top-level launch, so its transcript carries exactly one `SessionStart` attachment (at the true launch, cwd the main checkout).
Measured inside a dispatched sub-session: `CLAUDE_PROJECT_DIR` is empty in its Bash environment, `CLAUDE_CODE_CHILD_SESSION=1` is set and a `CLAUDE_CODE_SESSION_ID` exists.
Consequence: per-worktree state (for example `git config --worktree`) cannot be set by a `SessionStart` hook keyed to the dispatch.
A guard that must run once per worktree needs a trigger that fires at worktree creation or per invocation (a `PreToolUse` guard on the operation itself).
`.worktreeinclude` cannot help: it copies files into the working tree, never into the git admin directory.

### TOOL-HOOKRT-2 — A SessionStart entry without a matcher re-runs after a compaction and its output is in context once
- **kind:** info

Measured headless with a scratch project: after `/compact` the transcript carries a second `SessionStart:compact` attachment with the full payload, and the model counted the payload once.
An entry restricted to `startup` (as `version-check` deliberately is) is not re-run on `compact`.
Only a manual `/compact` was exercised; an automatic compaction was not provoked.
The Architect core is an output style, part of the system prompt, not a hook; the finding holds for any `SessionStart` hook whose text must survive a compaction.
Under Git Bash on Windows `MSYS_NO_PATHCONV=1` is needed so `/compact` is not rewritten into a path.

### TOOL-HOOKRT-3 — A dispatched sub-session's hooks run from the main checkout, so its own hook fix cannot be proven end to end by that session
- **kind:** info

`CLAUDE_PROJECT_DIR` is resolved once from the top-level session's project root and stays on the main checkout for the whole dispatch, whatever worktree the role works in.
A `tooling/hooks/*.cjs` edit made inside a worktree is therefore not exercised by that session's own Bash calls; only a session running in the main checkout (ordinarily the Architect at merge) runs the edited version.
Such a Task's "done when" cannot include "the fixed hook fires", only an oracle run directly against the source file under `node`, which is how the shell test suite exercises each guard.
Editing a hook from a worktree stays legitimate.

### TOOL-HOOKRT-4 — No environment variable or PreToolUse payload field distinguishes a dispatched sub-session from the interactive session
- **kind:** info
- **depends:** TOOL-HOOKS-15

`CLAUDE_CODE_CHILD_SESSION=1` is set in the top-level interactive session too, `CLAUDE_CODE_SESSION_ID` is identical in both, and `transcript_path` read inside a dispatched sub-session resolves to the orchestrating session's content.
A hook therefore cannot gate on identity: it gates on location (`cwd`, which works only for a worktree-isolated dispatch) or on the operation itself.
No hook gates a dispatched role's branch verbs for exactly this reason (see TOOL-HOOKS-15).

### TOOL-HOOKRT-5 — An isolated dispatch cannot prove a project hook against the main checkout
- **kind:** info

A harness-native guard refuses any `git` invocation redirected at the main checkout from a worktree-isolated session (`cd <main> && git ...` and `git -C <main> ...` alike, even a read-only one); its denial text matches nothing in `tooling/hooks/`.
A hook is proved from a vantage point that guard does not foreclose: a non-isolated dispatch, the main checkout's own interactive session, or a manually built oracle invoking the hook script directly.
`CLAUDE_PROJECT_DIR` is empty in a dispatched role's own Bash environment, isolated or not: the harness substitutes it only when it runs a hook command, so its absence there says nothing about whether a hook wired through it resolves.

### TOOL-HOOKRT-6 — An edit to the MCP server takes effect only after the top-level session restarts
- **kind:** info

`tooling/mcp-gitlab/server.cjs` loads every tool module once at startup through `require()` and caches them for the process lifetime; there is no hot reload or file watch.
A re-vendored tool fix is active only when it is in `.claude/` and the top-level session that spawned the server has been fully exited and restarted. Dispatching a sub-session does not restart it, because sub-sessions share the already-established MCP connections.
The failure is silent and affects every tool: a policy change, a new refusal or a bug fix stays inert until restart.
A sync that changes the server, the hooks or `settings.json` prints its own restart notice.

### TOOL-HOOKRT-7 — A hook or settings.json edit applies only to sessions that start after it, so a hook verdict is proved by running the script directly
- **kind:** info

A session's Bash calls run through the hooks `.claude/settings.json` wired at that session's own start; a hook edited or newly wired mid-session changes nothing for the session that made the change.
To prove a just-edited hook's verdict, invoke the hook script directly as a subprocess with the stdin JSON a real `PreToolUse` call would carry.
Re-testing through the live Bash tool in the same session would run the pre-edit hook (or none) and silently pass a change that is not yet in effect.

### TOOL-HOOKRT-8 — bootstrap.sh wires every shipped hook unconditionally except the two GitLab fences
- **kind:** req
- **depends:** TOOL-PSG-8

With the `tooling` layer selected, `bootstrap.sh` upserts into `.claude/settings.json`: `session-hygiene` (Skill), `bash-host-guard` (Bash), `glab-identity`, `commit-message-guard`, `commit-identity-guard`, `git-bans-guard`, `script-allowlist-guard`, `push-credential-guard` (these six on Bash|PowerShell, TOOL-PSG-8), `vendored-file-write-fence` (Write|Edit), `dispatch-guard` (Agent), `subagent-token-journal` (SubagentStop), `version-check` (SessionStart, startup), `parked-tasks` (SessionStart, startup|clear) and `session-name` (UserPromptSubmit).
`gitlab-fence.cjs` and `gitlab-secrets-file-fence.cjs` are wired only when the target has a committed `.mcp.json` naming a determinable GitLab host; otherwise a previously wired entry is removed on the same run.
A stale `PreToolUse` entry of the removed `worktree-isolation-guard.cjs` is dropped on a re-sync, logging `hook wiring: removed the PreToolUse entry of worktree-isolation-guard.cjs`.

### TOOL-HOOKRT-10 — project_params.md records which hooks are armed
- **kind:** info
- **depends:** TOOL-HOOKRT-8

`project_params.md` records which hooks are armed and any project-specific hook beyond the shipped ones.

### TOOL-HOOKRT-9 — after-command-hints is wired under both PostToolUse and PostToolUseFailure on the Bash and PowerShell matchers
- **kind:** req

`bootstrap.sh` wires the one shared `after-command-hints.cjs` hook unconditionally, as a `PostToolUse` entry and as a `PostToolUseFailure` entry, each with the matcher `Bash|PowerShell`.
The `stack/docs` impact hook is wired as a `PostToolUse` entry on `Edit|Write|MultiEdit` exactly when the layer's vendored hook file is present in the target, and removed otherwise, so deselecting the layer un-wires it on the same run.
