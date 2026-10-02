# Authoring hooks, MCP tools and scripts — what a maintainer must know

For whoever changes `tooling/hooks/`, `tooling/mcp-gitlab/` or a `tooling/*.sh`/`scripts/*` script that
authenticates against GitLab. A role that merely *uses* the shipped tooling never needs this page; it was
moved out of `core/field-notes.md` and `core/workflow.md` because it shipped to every consumer, none of
whom write hooks. The Coder and DevOps roles here are pointed at it from their own `project_patterns.md`.

The text in sections 1 to 4 is moved verbatim from `core/field-notes.md` and `core/workflow.md` (section 1 in the
form the field notes had after their later compression, which already points the long account of the
identity-signal measurements at `docs/decisions/field-notes.md` §7). Where it says "this section", "the
preceding bullet" or "§7"/"§11", it means `core/field-notes.md`; the bullets keep their original order.

## 1. How hooks run in a dispatched sub-session

* **A `SessionStart` hook does not fire again for a role dispatched into a linked worktree — measured
  directly, not inferred from the MCP-approval behaviour above (§11) — that finding and this one share
  the same underlying cause (the dispatched sub-session runs inside the same session/process as the
  top-level launch, inheriting its state), they simply answer differently: MCP tools are already
  available there, a fresh `SessionStart` is not.** Read from inside a genuinely dispatched sub-session's
  own environment: `CLAUDE_PROJECT_DIR` is **empty** in that Bash tool's process environment, alongside
  `CLAUDE_CODE_CHILD_SESSION=1` and a `CLAUDE_CODE_SESSION_ID` — **neither of which distinguishes a
  dispatched sub-session from its own top-level interactive launch; see this section's own later bullet**
  on identity signals — and the
  session's own JSONL transcript (`~/.claude/projects/<project>/<sessionId>.jsonl`) carries
  exactly ONE `hookName: "SessionStart:*"` attachment for the entire session's lifetime — at the
  session's true top-level launch, with `cwd` the main checkout, never a second one at the point a
  Coder/Reviewer/etc. role is dispatched into a worktree. **Consequence: no `git config --worktree ...`
  (or any other per-worktree state) can be established by a `SessionStart` hook keyed to the dispatch
  itself** — there is no dispatch-time `SessionStart` event to hook at all in this harness's actual
  dispatch mechanism (a dispatched role continues inside the SAME session/process that already ran its
  one `SessionStart`, in the main checkout, rather than spawning a fresh session of its own inside the
  worktree). A guard that needs to run once per worktree, before a dispatched role's first git operation
  in it, needs a different trigger than `SessionStart` — one that actually fires at worktree-creation
  time (the harness's own worktree setup — a `.worktreeinclude`
  cannot help here either, since it only copies files into the working tree, never into
  the git admin directory a `--worktree`-scoped config lives in) or per-invocation (a `PreToolUse` guard
  on the operation itself), never a session-lifecycle hook a dispatched sub-session never re-enters.
* **A `SessionStart` hook entry with no `matcher` fires again after a context compaction, and its
  output is in context exactly once — measured, headless.** Probe: a scratch project outside any
  repository whose only `SessionStart` entry (no `matcher`) `cat`s a text payload (then the assembled Architect core); one
  `claude -p` turn, then `claude -p "/compact" --resume <sessionId>` (the slash command is honoured
  in headless mode; under Git Bash on Windows set `MSYS_NO_PATHCONV=1`, or the shell rewrites
  `/compact` into a filesystem path and it is sent to the model as plain text), then a third `--resume`
  turn asking about the context. Result: the transcript carries `hook_success:SessionStart:startup`
  at launch and a second `hook_success:SessionStart:compact` attachment right after the
  `compact_boundary`, carrying the full core; the compact summary itself does not contain the core;
  and asked to count the occurrences of a line that exists only in the core, the model answered one
  (and quoted that section's first line). So the core survives a compaction **only because the entry
  has no `matcher`** (or one that admits `compact`): an entry restricted to `startup` — as the
  `version-check` entry deliberately is — is not re-run on `compact`, and the Architect would carry on
  without its rules and nothing would say so. Only a manual `/compact` was exercised; an automatic
  compaction is the same `compact` source in the harness's documented event list but was not provoked.
  This is no longer how the Architect core is carried: it is delivered as an output style, part of the
  system prompt, which needs no re-injection after a compaction and has no hook-output size cap
  (`docs/reference.md`, "The Architect output style"). The finding still holds for any SessionStart
  hook whose text must survive a compaction.
* **A dispatched sub-session's own `PreToolUse`/`PostToolUse`/etc. hooks execute from `$CLAUDE_PROJECT_DIR`,
  which resolves to the MAIN checkout, never the sub-session's own worktree — verified directly, a
  consequence of the same fact the bullet above already established (the dispatched sub-session runs
  inside the SAME session/process as the top-level launch, which started in the main checkout, and never
  spawns a fresh process of its own rooted at the worktree).** Every hook entry this project wires in
  `.claude/settings.json` (or that a consumer's own copy carries after `bootstrap.sh`) names its script
  as `node "$CLAUDE_PROJECT_DIR/.../tooling/hooks/<hook>.cjs"` — that variable is resolved ONCE, from the
  top-level session's own project root, and stays pinned there for the dispatch's entire lifetime,
  whatever worktree the dispatched role is actually given to work in. **Consequence: a hook FIX authored
  by editing a `tooling/hooks/*.cjs` file inside a worktree can never be verified end-to-end by the very
  session that wrote it** — that session's own Bash tool calls keep running against the UNCHANGED
  main-checkout copy of the hook for the rest of its dispatch, regardless of what its own worktree now
  contains; only a session actually running IN the main checkout (ordinarily the Architect, at the point
  it merges the fix) ever exercises the edited version. This is not a reason to avoid editing a hook from
  a worktree — it is why such a Task's own "done when" cannot include "and I confirmed the fixed hook
  actually fires", only a manually-constructed oracle run directly against the source file under `node`
  (exactly what this project's own `tests/*-guard.test.sh` family already does, deliberately never
  relying on the harness's own hook dispatch to prove a fix).
* **No environment variable and no `PreToolUse` payload field distinguishes a dispatched sub-session
  from the Architect's own interactive session — a hook cannot gate on identity.**
  `CLAUDE_CODE_CHILD_SESSION=1` is set in the top-level interactive session's Bash environment too;
  `CLAUDE_CODE_SESSION_ID` is identical in both (a dispatched sub-session runs inside the same
  session/process as its launch and is never issued an id of its own); `transcript_path` read from inside
  a dispatched sub-session resolves to the orchestrating session's content, not its own. Gate on
  location (`cwd`; works only for a worktree-isolated dispatch) or on the operation itself instead. The measurements and the withdrawn guard they
  ended: `docs/decisions/field-notes.md` §7.
* **An isolated dispatch cannot test a project hook against the main checkout: a harness-native guard
  refuses, unconditionally, any `git` invocation redirected at the main checkout from a
  worktree-isolated session** (`cd <main-checkout> && git ...` and `git -C <main-checkout> ...` alike,
  even for a command that would mutate nothing; its denial text, "this agent is isolated in the
  worktree ...", matches nothing in `tooling/hooks/`). Prove a hook from a vantage point that guard does
  not foreclose: a non-isolated dispatch, the main checkout's own interactive session, or a
  manually-constructed oracle invoking the hook script directly.
* **`CLAUDE_PROJECT_DIR` is EMPTY in a dispatched role's own Bash environment, isolated or not.** The
  harness substitutes it itself when it invokes a hook's command, so a role must never expect to read it
  from its own Bash tool calls, and its absence there says nothing about whether a hook wired through it
  resolves.

## 2. A token never goes on argv — the `curl -K` shapes for scripts

The one-sentence rule stays in `core/field-notes.md` §7; the two script shapes live here.

* **A token never goes on any command line (argv), not only `git`'s — it is about the process list and
  the log, not about which binary is being invoked.** A token readable via a process listing (`ps`) or landing in
  a log line is exactly as exposed whether the command word is `git push`, `curl`, or anything else; there
  is nothing about this reasoning that is particular to git. Every vendored `curl` script in this
  repository's own `tooling/` directory that authenticates against GitLab keeps the token off argv the
  same way: a small `curl` config fed through `-K`, never `--header "PRIVATE-TOKEN: ..."` on the command
  line. Two shapes of that config are both legitimate, chosen by whether the call's own request body
  already claims stdin:
  * **`-K -`, the config piped on stdin** (`printf 'header = "PRIVATE-TOKEN: %s"\n' "$TOKEN" | curl -K -
    "$@"`, usually behind a small `curl_auth()` helper) — the default, used whenever the call has no body
    on stdin of its own (a GET) or sends its body from a separate file (`--data-binary @path`, never
    `@-`, in the same call).
  * **`-K "$file"`, the config in a real temp file** — used ONLY when the call's own request body is
    itself already being fed to curl via stdin (`--data-binary @-`), so stdin cannot also carry the
    auth config. The file lives in a directory the script already cleans up (a `mktemp -d` under an
    existing `trap ... EXIT`), never left behind. Verified empirically that a real GitLab
    instance accepts a request built this way — header from a temp file, non-ASCII body from a separate
    file — with the body surviving byte-for-byte; this is not merely assumed to work by analogy with the
    stdin form.
  Both shapes are checked into version control as the single source: a future script reads them off an
  existing vendored `curl_auth()` (or the `-K "$file"` variant where stdin is already spoken for) rather
  than re-deriving the choice.

## 3. When an edit to a hook or the MCP server takes effect

`tooling/mcp-gitlab/server.cjs` loads every tool module once at process startup via `require()` and
caches them in a Map for the process's lifetime. Every "tools/call" request uses that same
loaded-at-startup registry; there is no hot-reload or file watch mechanism.

* **When a re-vendor lands a tool fix, the running server process still has the old, pre-vendor code
  cached in memory.** Both conditions must hold before the fix takes effect: the re-vendor has landed in
  `.claude/`, **and** the **TOP-LEVEL session** (which spawned the MCP server process) has been fully
  exited and restarted so the server reloads its modules. Dispatching a fresh sub-session inside the
  still-running top-level session does not restart the server — a dispatched sub-session shares the
  top-level session's already-established MCP connections (§11), so it inherits the same stale
  `require()`-cached modules. The failure mode is silent: a consumer syncs, sees the new code in
  `.claude/`, reasonably expects new behaviour, and gets the old one with no signal explaining why. It
  affects every tool in the family, not only the one that prompted this — a policy change, a new
  refusal, a fixed bug, all of it stays inert until restart.
* **The identical session-start caveat applies to a `PreToolUse`/`PostToolUse` hook and to
  `.claude/settings.json` itself, not only to the MCP server above.** A session's own Bash tool calls run
  through whichever hooks `.claude/settings.json` wired in AT THAT SESSION'S OWN START; a hook file
  edited, or `.claude/settings.json` re-pointed, mid-session takes effect only for a session that starts
  AFTER the change lands, never for the one that made it. Proving a just-edited hook's own verdict
  therefore means invoking the hook script directly as a subprocess, feeding it the same stdin JSON shape
  a real `PreToolUse` call would — never editing the hook/`settings.json` and re-testing through the live
  Bash tool in the same session, which would still be running the pre-edit hook (or none at all, if the
  hook was newly wired) and would silently pass a change that has not actually taken effect yet.

A sync that changes the MCP server, the hooks or `settings.json` prints its own restart notice
(`core/field-notes.md` §12); the paragraphs above are the reason and the proof method for a maintainer.

## 4. How the shipped hooks are wired

The core rule — the shipped hooks are wired by `bootstrap.sh`, and `project_params.md` §8 records which
are armed — stays in `core/workflow.md` §10. The full original bullet:

* The hooks under `tooling/hooks/` are wired into `.claude/settings.json` by `bootstrap.sh` when the
  `tooling` layer is selected — unconditionally (`after-command-hints.cjs` under both PostToolUse and PostToolUseFailure, on the Bash and PowerShell matchers), except `gitlab-fence.cjs` and
  `gitlab-secrets-file-fence.cjs`, which are wired only when the target has a committed `.mcp.json` naming a
  determinable GitLab host (otherwise a previously-wired entry is actively removed; `project_params.md` §8
  records the armed state). Each hook's refusal text and header comment state what it denies and why. Any
  project-specific hook beyond them is recorded in `project_params.md` ("Project-specific hooks"),
  including what it blocks.
