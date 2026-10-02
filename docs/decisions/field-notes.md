# Decisions & History — `core/field-notes.md`

Companion to `core/field-notes.md`, mirroring its section numbers. The instruction keeps the rule or fact
a role needs; the measurements, incidents and history behind it live here. Nothing here is read by any
checker; a stale note here blocks no pipeline.

---

## Numbering gap — §4 and §5

`core/field-notes.md` has no §4 or §5, deliberately: every `glab`/shell mechanic they documented
(GraphQL argument encoding, the MR-thread byte-safe shell recipe, merge/closing shell mechanics) is now
either performed by an MCP tool directly, or was a defect of `glab`'s own argument handling that stopped
mattering once the shell stopped being the primary channel. Renumbering the sections that remain would
break every reference to the file by number, in its own siblings and beyond; the gap costs less. The
retired recipes were not deleted: they moved to `docs/gitlab-field-lessons.md`. §1-§3 kept only what a
tool can never close (a consequence, not a call) or general Windows/shell/encoding lore; §6 kept only the
behavioural rules that outlive `glab`; §7-§10 were untouched because git is not GitLab and none of it
moved into the server.

## §6 — what the old introduction said

The shell-level traps §6 used to document (host resolution from cwd, the token not persisting between
shell calls) do not exist on either channel — the MCP server resolves its own host and holds its own
credential for its process lifetime, and a project's declared script channel resolves its own credential
the same way, independently. The retired mechanics are in `docs/gitlab-field-lessons.md`.

## §7 — identity signals for a hook: the account of the measurements

**Question:** can a `PreToolUse` hook tell a dispatched sub-session from the Architect's own interactive
session? **Answer: no.** The hook that was built on the answer
(`worktree-isolation-guard.cjs`, history in `docs/decisions/workflow.md` §10) is withdrawn.

* **A `checkout`/`switch`/`stash`/`reset`-denying hook keyed on `CLAUDE_CODE_CHILD_SESSION` DID receive
  that variable in its own spawned process — measured, for one branch-mutating verb, in the main
  checkout, from a NON-isolated dispatch.** A role dispatched with no worktree isolation, working
  directly in the main checkout, ran `git checkout <a-nonexistent-ref>`; the hook denied it, citing
  itself and the shared-checkout rule. That measured only that the variable reaches the hook's process
  for that one verb in that one configuration, and it was recorded as such at the time. It was NOT
  evidence that the variable distinguishes a dispatched sub-session from the Architect's own session —
  but the guard built on it was read that way, and the gap went unnoticed until the guard denied the
  Architect's own ordinary work in the main checkout.
* **What the further measurement showed.** `CLAUDE_CODE_CHILD_SESSION=1` is set in the TOP-LEVEL
  interactive session's own Bash environment too. So is `CLAUDE_CODE_SESSION_ID`: read from inside a
  dispatched sub-session it is IDENTICAL to the top-level session's id, not one minted for the dispatch
  — a dispatched sub-session runs inside the SAME session/process as its own top-level launch, so it is
  never issued an id of its own to gate on. No field the hook's `PreToolUse` payload carries
  (`tool_name`, `tool_input`, `cwd`, `transcript_path`) distinguishes the two either: `transcript_path`
  read from inside a dispatched sub-session resolves to the orchestrating session's own content, the
  identical shape already recorded for the transcript-banner mechanism the hook used before it switched
  to the environment variable.
* **A signal-free alternative was weighed and rejected on its own merits, not for lack of a signal:**
  denying a branch-mutating verb in the main checkout whenever any linked worktree exists (plain `git
  worktree list`, no Claude-Code signal) would deny the Architect's own recovery work at exactly the
  moment an active worktree-isolated dispatch makes that recovery necessary.
* **That measurement could only be taken non-isolated, because an ISOLATED dispatch cannot take it at
  all — a separate, harness-native guard forecloses the attempt before the project's hook is consulted.**
  From inside a worktree-isolated Bash tool call, both `cd <main-checkout> && git checkout <ref>` and
  `git -C <main-checkout> checkout <ref>` were denied identically, even with the sandbox override on,
  which rules out ordinary OS-level sandboxing as the cause. The denial text ("this agent is isolated in
  the worktree ..., Refusing to run it — a worktree-isolated agent's git operations must target its own
  worktree") matches nothing in `tooling/hooks/*.cjs` (grepped the whole tree) and is entirely different
  wording from the project hook's own `denyMessage()`, which cites its originating Task by number. It
  intercepts a `git` invocation redirected at the main checkout UNCONDITIONALLY, before and regardless of
  the project hook's verdict, even for a subcommand that would mutate nothing. Keeping the two guards
  distinct is what let a genuine third outcome be recognised instead of forcing the result into one of two
  anticipated readings: an isolated dispatch's denial says nothing about the project's own hook, and
  proving anything about that hook needs a vantage point the harness guard does not foreclose.
* **`CLAUDE_PROJECT_DIR` is EMPTY in a dispatched role's own Bash environment even when NOT
  worktree-isolated** — not only the isolated-dispatch fact. Every hook entry is wired as
  `node "$CLAUDE_PROJECT_DIR/tooling/hooks/<hook>.cjs"`, yet the hook above still resolved and ran against
  a real path and produced its denial: the harness substitutes the variable itself at the point it invokes
  a hook's command, from state the hook-invocation channel holds independently of the role's own shell.

## §9 — why `git push` is not covered, and the honest limit

* **`git push` is deliberately not covered by the wake-up forms — recorded so the gap is not reopened.** A
  push is a shell command, not a tool, and wrapping `git` in an MCP tool solely to carry a wake-up
  reminder is not worth the surface it would add. The obligation moves instead onto the tools that are
  the next step anyway: nobody waits on a pipeline for its own sake, they wait in order to merge, hand
  off, or tag, and those are all tool calls. A `PostToolUse` hook on Bash that recognised a push and
  nudged the agent to arrange a wait was considered and is not being built — the option is visibly
  closed, not merely unconsidered.
* **The honest limit: nothing mechanical catches the remaining cases.** A hook sees the tool calls that
  happen, never the one that does not — there is no event for "an agent went quiet while a pipeline was
  running". The three forms make arranging a wake-up cheap, and `pipeline_wait`'s own ceiling makes
  forgetting impossible inside a bounded wait, but an agent that skips arranging one in the first place is
  not something any hook here can catch. This is a known, stated limit, never a guarantee it does not have
  — an unenforceable rule written down honestly is worth more than one that silently implies a mechanical
  backstop it does not carry.

## §10 — the `find /` incident, and the manual diagnostic

* **Measured, maintainer's machine, 2026-08-18, Windows 11, 32 GB RAM, 32 logical cores:** seven orphaned
  `find.exe`, launched between 13:24 and 18:07, all with dead parents — 30,870,379 handles held,
  `\Memory\Pool Paged Bytes` at 9.85 GB, 1.9 GB free physical memory, six of 32 cores pinned at 100%,
  17.2 cumulative CPU-hours (oldest process: 4.8 CPU-hours). After killing them: paged pool 1.11 GB, free
  physical memory 6.2 GB, zero cores pinned. **The trap recurs — it is not a one-off episode:** later the
  same day, around 19:00, while this entry was being planned, four further orphaned `find.exe` were found
  and killed on the same machine — 2.85 million handles between them; paged pool went from 1.82 GB to
  1.25 GB and free physical memory returned to 7.2 GB.
* **Diagnostic (after the fact, for a human):** `Get-CimInstance Win32_Process -Filter "Name='find.exe'"`,
  compare each result's `ParentProcessId` against the live process list, and kill every one whose parent
  process no longer exists.
