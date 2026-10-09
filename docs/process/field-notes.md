### PROC-NOTES-1 — core/field-notes.md has no sections 4 and 5 and its remaining sections keep their numbers
- **kind:** info

The `glab` and shell mechanics those sections documented (GraphQL argument encoding, the MR-thread shell recipe, merge and closing shell mechanics) are now performed by MCP tools, or were defects of `glab`'s own argument handling.
Renumbering would break every reference to the file by number, in its own siblings and beyond; the gap costs less. Sections 1-3 keep only what no tool can close (a consequence, not a call) and general Windows, shell and encoding lore; section 6 keeps only the rules that outlive `glab`.

### PROC-NOTES-2 — The shell-level traps of the glab era do not exist on the MCP channel
- **kind:** info

Host resolution from the working directory and a token that does not persist between shell calls are not traps on either channel: the MCP server resolves its own host and holds its own credential for its process lifetime, and a project's declared script channel resolves its own credential the same way, independently.

### PROC-NOTES-3 — A PreToolUse hook cannot tell a dispatched sub-session from the Architect's interactive session
- **kind:** info

No environment variable and no field of the hook's payload (`tool_name`, `tool_input`, `cwd`, `transcript_path`) distinguishes the two.
`CLAUDE_CODE_SESSION_ID` read inside a dispatched sub-session equals the top-level session's id, because the sub-session runs inside the same session and is never issued an id of its own. `transcript_path` read inside a sub-session resolves to the orchestrating session's content.

### PROC-NOTES-4 — CLAUDE_CODE_CHILD_SESSION means launched by Claude Code, never dispatched
- **kind:** info
- **depends:** PROC-WF-6

The variable is set in the top-level interactive session's own Bash environment too.
A hook keyed on it was once measured to receive it in a non-isolated dispatch, for one branch-mutating verb in the main checkout, and that was misread as evidence that it identifies a dispatch. A one-off non-isolated Runner dispatch probed exactly this. The guard built on that reading denied the Architect's own main-checkout work (PROC-WF-6).

### PROC-NOTES-5 — A worktree-isolated dispatch cannot measure the project hooks against the main checkout
- **kind:** info

From inside an isolated Bash call, both `cd <main-checkout> && git ...` and `git -C <main-checkout> ...` are denied by a harness-native guard, even with the sandbox override on. Its wording matches nothing in `tooling/hooks/*.cjs`.
It acts before and regardless of the project hook's verdict, even for a subcommand that mutates nothing, so an isolated dispatch's denial says nothing about the project's own hook. Proving anything about a hook needs a vantage point that guard does not foreclose.

### PROC-NOTES-6 — CLAUDE_PROJECT_DIR is empty in a dispatched role's Bash environment, yet hooks still resolve
- **kind:** info

It is empty even when the dispatch is not worktree-isolated. Every hook is wired as `node "$CLAUDE_PROJECT_DIR/tooling/hooks/<hook>.cjs"` and still resolves and runs, because the harness substitutes the variable itself when it invokes a hook's command, from state held independently of the role's shell.

### PROC-NOTES-7 — git push is deliberately not covered by the CI wake-up forms
- **kind:** info

A push is a shell command, not a tool, and wrapping `git` in an MCP tool only to carry a wake-up reminder is not worth the surface. The obligation moves onto the tools that are the next step anyway: nobody waits on a pipeline for its own sake but in order to merge, hand off or tag, and those are tool calls.
A `PostToolUse` hook on Bash that recognised a push and nudged the agent to arrange a wait was considered and is not being built; the option is closed, not merely unconsidered.

### PROC-NOTES-8 — Nothing mechanical catches an agent that goes quiet while a pipeline runs
- **kind:** info

A hook sees the tool calls that happen, never the one that does not, so there is no event for "an agent went quiet while a pipeline was running". The three wake-up forms make arranging a wake-up cheap, and the ceiling of `pipeline_wait` makes forgetting impossible inside a bounded wait. An agent that skips arranging one is not caught by any hook here.
This is a stated limit: an unenforceable rule written down honestly beats one that implies a mechanical backstop it does not carry.

### PROC-NOTES-9 — Orphaned find.exe from an unscoped find on a Windows Git-Bash host is diagnosed from the process list
- **kind:** info

An unscoped `find /` walks the live registry mount and leaves orphaned `find.exe` processes with dead parents holding tens of millions of handles; it recurred on the same machine within a day, so it is a trap and not a one-off.
Diagnostic for a human, after the fact: `Get-CimInstance Win32_Process -Filter "Name='find.exe'"`, compare each `ParentProcessId` to the live process list, and kill every process whose parent no longer exists.
