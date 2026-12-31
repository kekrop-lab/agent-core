### TOOL-HOOKS-1 — On Windows a Bash call that walks the MSYS root with a recursive walker is denied
- **kind:** req

`bash-host-guard.cjs` (PreToolUse on Bash, `win32` only) denies `find` and the other recursive walkers (`grep -r`/`-R`/`--recursive`, `rg`, `du`, `ls -R`, `tree`) aimed at `/`, `/proc` or `/proc/registry*`, including the `cd / && <walker> .` shape: Git-for-Windows maps `/proc/registry*` onto the live registry, so an unscoped walk can run very long and leave an orphaned process.
Non-recursive forms (`ls /`, `grep x /etc/hosts`) and walks of a project path stay allowed.
Off Windows it exits clean before reading stdin, because such a walk is only expensive there; on an unexpected payload or a tokenizer that fails to load it fails open.

### TOOL-HOOKS-2 — A commit-creating git command is denied unless its identity env vars are a pair recorded in the Agent identities table
- **kind:** req
- **depends:** TOOL-CRED-9

`commit-identity-guard.cjs` covers `commit`, `merge`, `pull`, `cherry-pick`, `revert`, `rebase`, `am` (each including `--continue`) and `commit-tree`; `stash` and `notes` are deliberately unguarded.
All four `GIT_AUTHOR_NAME`/`GIT_AUTHOR_EMAIL`/`GIT_COMMITTER_NAME`/`GIT_COMMITTER_EMAIL` must be present, and each name/email must be a pair recorded together in the Agent identities table of `project_params.md`, which the hook re-reads on every run (never cached, no literal identity in the script).
Forms that provably create no commit stay allowed (`--abort`, `--quit`, `merge --ff-only`, `--no-commit`, `--squash` and similar, each voided by a flag that can undo it); anything not listed fails closed.
A missing or unparsable table fails open.
A heredoc body is judged on the terms of TOOL-CRED-9: not judged only when its opener line has an exempt shape (its `git commit` is still judged), else judged; the deny message of a judged body says the command matches no exempt heredoc shape.

### TOOL-HOOKS-3 — A git alias is judged by what it expands to, and a repository-local user identity denies the commit
- **kind:** req

An alias is resolved from git's merged config (`git config -z --get-regexp '^alias\.'`, bounded by a timeout, read lazily and cached for the run), followed through chains, with `!cmd` bodies re-scanned; a body it cannot finish classifying fails closed, and an unreadable config means "no aliases known".
A second leg refuses the commit when the checkout carries a repository-local `user.name` or `user.email` (`--local` only, never global or system), because every worktree of one checkout shares one `.git/config` and a left-over value outlives the dispatch that set it.
It refuses and names the offending keys and the `git config --unset` remedy, and never clears the value itself; a bare `git config user.name <value>` command is not denied itself, only the next commit.

### TOOL-HOOKS-4 — A git commit message with a closing keyword, a non-Latin letter, a PowerShell here-string or a stdin message is denied
- **kind:** req

`commit-message-guard.cjs` reads the statically known message (`-m`, `-F <file>`, heredoc-fed `-F`, bundled `-am`) and denies a closing keyword next to an item reference (`Closes #N`, `Fixes #N`, ...), a letter of a non-Latin script (decided by Unicode script, so an em dash or a diacritic Latin letter is fine), a PowerShell here-string (`-m @'...'@`) and `-F -` / `--file=-`.
Every denial is answered the same way: write the English message to a file outside every worktree (in the OS temp directory, e.g. a `mktemp` file), run `git commit -F <file>`, then remove the file after the commit.
It does not resolve `-C`, `-c`, `--reuse-message`, `--reedit-message`, `--fixup` or an editor-composed message. It is the cheapest of three layers: `mr_merge` and the CI `closing-keyword-guard` job check the same property later.

### TOOL-HOOKS-5 — A git command that repoints a remote or carries a credential-shaped argument is denied in every session
- **kind:** req
- **depends:** TOOL-CRED-4, TOOL-CRED-5

`git-bans-guard.cjs` denies `git remote set-url` and the `git config [--replace-all] remote.<name>.url`/`pushurl` set forms (a plain `--get` read stays allowed), and any argument of the shape `://<user>:<secret>@` anywhere on a resolved `git` command line, matched by regex shape only and never echoing the matched value.
Every worktree shares one `.git/config`, so a rewritten remote URL repoints every other checkout's pushes. It binds the Architect's own session too, unlike a branch-state guard.
The sanctioned route for a credential is a role remote with repository-local credential routing (TOOL-CRED-4); the provisioning script that writes those remotes (TOOL-CRED-5) is a script run, not a repoint command on a session's command line.

### TOOL-HOOKS-6 — A force push and a hook-skipping flag on git commit or push are denied unconditionally
- **kind:** req

Denied: `git push` with `-f`, `--force`, `--force-with-lease[=...]` or a positional `+<refspec>`; `--no-verify` on `git commit` or `git push`; and `git commit -n`. Never `git push -n`, which is `--dry-run` and harmless.
The hook runs before the user says anything, so it cannot see consent and does not try to detect it from chat text, an environment variable or a marker; the legitimate route is the user running the command in their own terminal, outside the Bash tool, and the blocked agent stops and asks.
Not recognized: bundled short flags (`-fn`), a script piped into a shell's stdin from anywhere other than a here-doc, and `git branch -D`.

### TOOL-HOOKS-7 — The git hooks recognize wrapped invocations and fail open when their own library cannot load
- **kind:** info
- **depends:** TOOL-PSG-1, TOOL-CRED-9

`git-bans-guard`, `push-credential-guard`, `commit-identity-guard` and the other Bash guards resolve each segment of a Bash call through `command-resolve.cjs` (env, `nice`/`nohup`/`command`/`xargs`/`timeout`, subshell, `sh -c`, `eval`), recurse into `$(...)`, backticks and here-doc bodies (`commit-identity-guard` and `push-credential-guard` skip a body whose opener line has an exempt shape, TOOL-CRED-9), and fail closed once the shared recursion bound is reached with content uninspected.
When `shell-tokenize.cjs` or `command-resolve.cjs` is missing or throws at load, they allow the call: a guard that dies at load would break every Bash call in a session, which is worse than the class of defect it exists to reduce.
This describes the Bash path; the same guards read a PowerShell call with the PowerShell tokenizer and deny what it cannot analyse (TOOL-PSG-1).

### TOOL-HOOKS-8 — gitlab-fence denies glab, direct curl or wget to the project's GitLab host, and any reference to the secrets directory in every session
- **kind:** req
- **depends:** TOOL-CTX-16, MCP-FENCE-17, MCP-FENCE-21, TOOL-HOOKS-28

`gitlab-fence.cjs` guards the Bash and PowerShell tools (MCP-FENCE-17) and is armed only when the committed `.mcp.json` names a determinable GitLab host. Each refusal names the `mcp__mcp-gitlab-<role>__*` tool to use instead.
`git` is the one carve-out, because the MCP does not cover git itself and the credential helper is invoked by git internally.
A secrets-directory path in any word of a Bash command is denied (TOOL-HOOKS-28).
`curl` or `wget` is denied when its URL host part is not statically known (a `$` or a backtick in the authority) and only when the call carries a `PRIVATE-TOKEN`, `JOB-TOKEN` or `Authorization` header (an unauthenticated call is not denied by this rule, whatever its path); a literal foreign host with a variable only in the path stays allowed. A host assigned literally earlier in the same command line is resolved before the literal host check, also inside a `( ... )` group.
A computed PowerShell web URL is denied unconditionally (MCP-FENCE-21).

### TOOL-HOOKS-28 — The gitlab-fence secrets-path check is a literal substring match and is blind to session type
- **kind:** info
- **depends:** TOOL-HOOKS-8, TOOL-CTX-16, MCP-FENCE-17

A secrets-directory path in any word of a Bash command (`git` excepted) is denied, including an assignment-only statement such as `X=<secrets-path>` and an assignment value; the rule applies on the PowerShell path too (MCP-FENCE-17).
The secrets-path check is a literal substring match with no shell-variable expansion: `$SECRETS_DIR/coder.pat` is invisible to it and only a literal `.claude/secrets/...` token is caught: `cd .claude` followed by a relative path, an 8.3 short name such as `CLAUDE~1`, and a directory held in a variable are not caught either. It is session-type-blind on purpose, because a PreToolUse payload carries no field that identifies a sub-session.
It catches confusion and drift; the boundary that holds is the credential (TOOL-CTX-16).

### TOOL-HOOKS-9 — A file-tool call that resolves into the secrets directory is denied, following symlinks and failing closed
- **kind:** req

`gitlab-secrets-file-fence.cjs` (Read, Write, Edit, Glob, Grep; armed on the same condition as `gitlab-fence.cjs`) checks `file_path` for Read/Write/Edit, `path` and `pattern` for Glob, and `path` and the file-filter `glob` for Grep; the Grep content pattern is never checked, being text to search for.
A path is resolved lexically, de-prefixed of a Windows `\\?\` form, then through `fs.realpathSync` on the nearest existing ancestor (so a symlink or junction into the directory is caught), compared case-insensitively.
A path it can never confirm a real ancestor for is denied, accepting a false positive over a false allow.

### TOOL-HOOKS-10 — A Write or Edit of a file listed in the vendoring manifest is denied
- **kind:** req

`vendored-file-write-fence.cjs` (Write|Edit) resolves `file_path` lexically (case-insensitive, no `realpath`) and denies it when `.claude/instructions.yml` lists it; the manifest is parsed live, never a second list.
Never denied: the manifest itself (it never lists itself), project-owned neighbours under `.claude/` (`AGENTS.md`, `workflow_overrides.md`, `project_params.md`, `skills/<role>/project_patterns.md`, `agent_config.md`, `secrets/`) and everything outside `.claude/`, which is where a fix to a vendored file belongs.
It fails open on a missing, unreadable or malformed manifest, a wrong tool or an unexpected payload.

### TOOL-HOOKS-11 — A glab call without an inline GITLAB_TOKEN in its own segment is denied
- **kind:** req

`glab-identity.cjs` denies a `glab` invocation whose own segment carries no `GITLAB_TOKEN`, with `--version`, `--help`/`-h` and `config get` exempt by argument position.
`export GITLAB_TOKEN=...` as its own command satisfies later segments only; a `NAME=value` prefix satisfies only its own command; a bare assignment is inert.
It does not tell `glab auth login` from any other subcommand, so on a project without the MCP server adopted it would let `GITLAB_TOKEN=x glab auth login` through; where `gitlab-fence.cjs` is armed the blanket `glab` denial closes that.

### TOOL-HOOKS-12 — A Skill call is denied when the transcript already carries another role's banner
- **kind:** req
- **depends:** MCP-LROLE-17

`session-hygiene.cjs` (PreToolUse on Skill) denies a role skill invoked after a `[Claude Log | <Role>]` banner of a different role, with the canonical one-session-one-role block; any non-role skill passes untouched. The roles it knows are the seven core roles and the roles of the selected layers, whose banner spelling is derived from the role name (MCP-LROLE-17).
It rests on the banner marker alone, with no extra state, and fails open on any unexpected error, leaving the manifesto's single-role-per-session rule as the backstop.
A dispatched sub-session shares the orchestrating transcript lineage, so its own `Skill` call is denied as a side effect.

### TOOL-HOOKS-13 — An Agent dispatch of an execution role is denied unless its label, isolation and MCP server pass
- **kind:** req
- **depends:** MCP-LROLE-11

`dispatch-guard.cjs` (PreToolUse on Agent) checks only the execution roles: the six core ones (`coder`, `qa`, `reviewer`, `devops`, `runner`, `tech-writer`) and the roles of the selected layers (MCP-LROLE-11); every other `subagent_type` and `model` pass untouched.
It denies a `description` that does not match one of three forms with a middle dot and one space either side (`<role> · #<iid> · <subject>`, `<role> · !<mr> · <subject>`, `<role> · release vX.Y.Z · <subject>`), a role in the label that differs from `subagent_type`, an `isolation` that is not exactly `"worktree"`, and a target role whose MCP server is provably dead.
There is no escape-hatch marker; a deliberate non-isolated spawn means temporarily unwiring the hook. It fails open on any unexpected shape.

### TOOL-HOOKS-14 — The MCP liveness verdict refuses a dispatch only on positive evidence that every logged server launch is dead
- **kind:** req

`mcp-server-liveness.cjs` reads `<logDir>/<role>-supervisor.log` (one `starting` line per launch, a `heartbeat` every five minutes, a `child exited` line on exit) and probes each logged child pid with `process.kill(pid, 0)`.
`alive`: some launch has a live child and no exit line (evidence from any launch counts, since the log is shared by every session). `unknown`: no launch line could be read (never a refusal). `dead`: launches are logged and none has a live child, the only refusing verdict.
Every error direction lands on `alive` or `unknown` (a missed outage, never a false refusal); `MCP_GITLAB_LOG_DIR` counts only as seen in the hook's own process environment.

### TOOL-HOOKS-15 — No hook denies a dispatched role's shared-checkout branch verbs, because no predicate separates a dispatched role from the interactive session
- **kind:** info
- **depends:** TOOL-HOOKRT-8

A hook denying a dispatched role's `checkout`/`switch`/`stash`/`reset`/`branch -f` against the shared checkout while exempting the Architect has no signal to key on: every candidate fails by measurement, the transcript banner (resolves to the orchestrating Architect), `CLAUDE_CODE_CHILD_SESSION` (set in the interactive session too), `CLAUDE_CODE_SESSION_ID` (identical in both) and `transcript_path`.
Denying whenever any linked worktree exists is not used: it would block the Architect's recovery exactly when it is needed.
A re-sync drops a consumer's stale wiring entry of a worktree-isolation hook (TOOL-HOOKRT-8).

### TOOL-HOOKS-16 — The advisory and journaling hooks never block a tool call
- **kind:** info

`version-check.cjs` (SessionStart, startup) compares the pinned tag with the latest release, serves a dated cached warning when the live lookup fails, and always exits 0. `parked-tasks.cjs` (SessionStart, startup and clear) lists open Tasks parked at `status::awaiting-answer` in three buckets and prints nothing when none is parked.
`after-command-hints.cjs` appends hint text from a table of rows (`id`, `tools`, `on`, `match`, `hint`) and never denies. `subagent-token-journal.cjs` (SubagentStop) appends one line per finished dispatch from `agent_transcript_path` and never fails a dispatch.
### TOOL-HOOKS-17 — The shared hook libraries have no registration of their own
- **kind:** info
- **depends:** TOOL-CRED-9, TOOL-CRED-28

`command-resolve.cjs` (wrapper unwrapping), `shell-tokenize.cjs` (quote-, order-, here-doc- and substitution-aware tokenizer), `gitlab-host-discovery.cjs` (the "does this project have a determinable GitLab host" answer, used by `gitlab-fence.cjs` and by `bootstrap.sh`'s arming decision), `native-path.cjs` (MSYS to native win32 path translation), and `identity-table.cjs` (the agent-identities table of `project_params.md`, required by `commit-identity-guard.cjs` and `push-credential-guard.cjs`) and `kill-by-name-rules.cjs` (the matching rules of the kill-by-name leg, required by `git-bans-guard.cjs`) are required by the guards and wired nowhere.
`shell-tokenize.cjs` also holds the one allow-list of exempt heredoc shapes, `exemptHeredocBodies(commandText)`: the raw text of one command string in, the character ranges of the bodies not judged out (none under TOOL-CRED-28); the fence and both guards call it (TOOL-CRED-9).

### TOOL-HOOKS-18 — `parked-tasks.cjs` sorts open parked Tasks into three headed buckets and makes only read requests
- **kind:** req

Each Task at `status::awaiting-answer` goes under `ANSWERED (handoff::answered) — act on these first`; under `ANSWERED, handoff::answered MISSING`, when it lacks that label and its newest non-system comment is from a non-agent author or is a `kekrop-task-park/1` answer (recognized from the JSON object, in the current `<details>` shape and the older bare-fence shape alike, never from the prose); or under `WAITING on the user`. The recovery text for the missing label names the tracker web UI and says never to repeat `park_answer`.
A system note newer than the question is not a user comment. With only waiting Tasks there is no act-first heading, and with nothing parked the hook prints nothing and exits 0. It sends only GET requests with the PAT header, and a Task already carrying `handoff::answered` triggers no notes request.

### TOOL-HOOKS-19 — `parked-tasks.cjs` fails open with one line and is silent for a project without an architect server
- **kind:** req

On HTTP 401, a refused connection, a server that hangs past the overall deadline (the output names the deadline, for example `1500 ms`), a missing PAT file or an unreadable agent-identity config, the hook prints exactly one line starting `Parked-Tasks check did not run: ` and exits 0, so the session is never blocked, and the token appears in neither stdout nor stderr.
A project that declares no `mcp-gitlab-architect` server has no tracker channel to ask: the hook is silent, which is not a failure.
The overall deadline is 8000 ms by default, overridden by a nonzero number in `PARKED_TASKS_TEST_DEADLINE_MS` (a test seam; unset, empty, non-numeric or zero keeps the default), which the hook reads from its own process environment, set by whoever launches the session, never from a command string.

### TOOL-HOOKS-20 — `version-check.cjs` warns when the pin is behind the latest tag and caches every successful live lookup
- **kind:** req

On a live success with the pinned tag behind, the hook prints `WARN agent-core: pinned <pin>, latest <latest>` with no cache marker; with the pin current it stays silent. Either way it writes `.claude/version-check-cache.json` with `source`, `latest` and a `checkedAt` timestamp, and it exits 0.

### TOOL-HOOKS-21 — `version-check.cjs` answers from a same-source cache when the live lookup fails or times out, and stays silent without one
- **kind:** req

When `git ls-remote` fails or times out and the cache is for the same source, the warning is served from it marked `(cached, checked <date>)`. A timeout keeps the hook near its lookup budget (about 1 s under a 1000 ms override against a 5 s hang), never the full hang.
With no cache, a cache that is not valid JSON, or a cache recorded for another source, the hook prints nothing. It exits 0 in every case.
The live lookup's budget is 5000 ms by default, overridden by a nonzero number in `VERSION_CHECK_TEST_LS_REMOTE_TIMEOUT_MS` (a test seam; unset, empty, non-numeric or zero keeps the default), which the hook reads from its own process environment, set by whoever launches the session, never from a command string. It does not change the background refresh's separate 30000 ms budget.

### TOOL-HOOKS-22 — `version-check.cjs` refreshes the cache in the background after a failed live lookup and survives a failed cache write
- **kind:** req

When the live lookup fails, a background retry writes the fresh `latest` into the cache for the next session, while the hook's own run still exits 0.
The cache is written to a temporary file and renamed. If the rename fails (forced by a directory at the cache path), the hook still exits 0, leaves that directory untouched, and leaves no `.version-check-cache.json.*.tmp` file behind.

### TOOL-HOOKS-23 — `subagent-token-journal.cjs` appends one journal line per finished dispatch with the numbers `mine-dispatch-tokens.cjs` computes
- **kind:** req

For a well-formed `SubagentStop` payload the hook appends exactly one line, schema `dispatch-token-journal/1`, with the five token numbers, `started`, `ended` and the `agent_transcript_path` as provenance; the numbers equal those of `mine-dispatch-tokens.cjs --agent-id` over the same transcript. A `description` of the form `<role> · #<iid> · <title>` supplies `task`, `role` and `kind`; a payload with no string `description` still journals, with those three null.
The hook prints nothing on stdout.

### TOOL-HOOKS-24 — `subagent-token-journal.cjs` never fails a dispatch
- **kind:** req

Whatever the payload or the disk, the hook exits 0 and writes nothing to stderr: malformed stdin, no `agent_transcript_path`, a transcript file that no longer exists (no journal file is created), a transcript with a truncated line in the middle (one line is still journaled from the readable lines) and a journal path blocked by a directory.

### TOOL-HOOKS-25 — A resumed agent's second stop journals only that round's own usage
- **kind:** req

For two `SubagentStop` payloads with the same `agent_id` over a transcript that grew in between, the second journal line carries the delta against the first line's numbers, not the cumulative transcript total, and its `started` equals the first line's `ended`. The earlier line is found by `agent_id`.

### TOOL-HOOKS-26 — Every child process a hook waits on synchronously carries an explicit timeout
- **kind:** req
- **depends:** TOOL-HOOKS-27

Every call in `tooling/hooks/*.cjs` that starts a child process and waits for it (`execFileSync`, `execSync`, `spawnSync`, or an awaited asynchronous child) passes a `timeout` in its options, so a hung child (`git` on a lock, a stalled helper) cannot hang the agent's command with it. A timeout is not a new outcome: the hook takes the same direction it takes when that call fails for any other reason (TOOL-HOOKS-27).
A detached child the hook does not wait on is exempt: the background refresh `spawn(...).unref()` in `version-check.cjs` has no timeout of its own, and the hook never waits for it.

### TOOL-HOOKS-27 — On a child-process timeout or failure a hook takes the direction its call site already documents
- **kind:** req
- **depends:** TOOL-HOOKS-21

Each synchronous call sits in a `try`/`catch` (or checks the result status) and a timeout lands in that failure branch. `commit-identity-guard.cjs` (local `user.*` lookup, alias table), `identity-table.cjs` (repository root), `push-credential-guard.cjs` (the `git remote` and `git rev-list` ownership lookups) and `gitlab-host-discovery.cjs` (`git show HEAD:.mcp.json`) yield nothing and the guard allows: no violation, no aliases, no table, no ownership verdict, and a `null` "could not determine".
`after-command-hints.cjs` (placeholder-worktree probe) yields `null`, so no hint. `version-check.cjs` (`git ls-remote`) serves the same-source cache when there is one (TOOL-HOOKS-21).
The two `cygpath -w` calls (`tryCygpathW` in `commit-message-guard.cjs` and in `native-path.cjs`) return `null` on a failure, and `toNativePath` then falls back to the single-drive-letter regex (`/c/dev` to `C:/dev`); any other mount, such as `/tmp`, is returned unchanged.

### TOOL-HOOKS-29 — A command that terminates processes by name or image is denied in a Bash and a PowerShell call on every platform
- **kind:** req
- **depends:** TOOL-HOOKS-7, TOOL-PSG-1

The fifth leg of `git-bans-guard.cjs` (PreToolUse on Bash and PowerShell; matching rules in the library `kill-by-name-rules.cjs`) denies a command whose target is selected by process name or image instead of by PID. It applies off Windows too, because a Bash session on any host can run `pkill`, and a Windows Bash session can run `taskkill`.
Denied forms: `taskkill` with `/IM <image>` (any image, with or without `/F`, `/T`; `/IM`, `-IM` and the MSYS-escaped `//IM`, case-insensitive) or with `/FI "IMAGENAME eq <image>"`; `pkill`; `killall`; `Stop-Process -Name` and its alias `spps -Name`; a `Get-Process <name>` (also `gps`) pipeline into `Stop-Process`/`spps`; `wmic process where name=... delete` and `... call terminate`.
The match holds when the command is quoted, chained after `&&`, `||`, `;` or `|`, wrapped (TOOL-HOOKS-7) or reached through `& cmd` / `Start-Process` in PowerShell (TOOL-PSG-1).

### TOOL-HOOKS-30 — Termination by an explicit PID and every unrelated command stay allowed
- **kind:** req
- **depends:** TOOL-HOOKS-29

Allowed: `kill <pid>` (with or without a signal), `taskkill /PID <pid>` (with or without `/F`, `/T`), `Stop-Process -Id <pid>`, `Get-Process -Id <pid> | Stop-Process`, and `wmic process where processid=<pid> delete`.
Read-only name lookups stay allowed: `pgrep`, `tasklist`, `Get-Process <name>` without a terminating stage.
A command that merely contains a denied word as an argument or in text (`echo pkill`, `grep killall file`, a commit message quoting `taskkill /IM`) is not a termination command and is untouched.
A kill whose PIDs come from a by-name lookup is a by-name kill and is denied, so the PID form is allowed only for a PID that is not derived from a name.
The accepted gaps of a static pass over one command line are recorded in the facts that follow the rule.

### TOOL-HOOKS-31 — The denial names the matched form, the right way and the reason
- **kind:** req
- **depends:** TOOL-HOOKS-29

The deny message names the form that matched (for example `taskkill /IM`, `pkill`, `Stop-Process -Name`), so the agent sees which part of its command to change.
It states the right way: run the probe under a timeout, record the PID of the process you started, and terminate only that PID (`kill <pid>`, `taskkill /PID <pid>`, `Stop-Process -Id <pid>`).
It states the reason: termination by name kills every process of that name on the host, including the MCP servers of every role and the other sessions, with no sign in the session that caused it.
The message names no project, consumer or user, and never echoes the image or process name from the command.

### TOOL-HOOKS-32 — An unreadable command is handled like the sibling guards: Bash allows, PowerShell denies
- **kind:** req
- **depends:** TOOL-HOOKS-7, TOOL-PS-6, TOOL-PS-7, TOOL-HOOKS-29

On the Bash path the rule fails open (TOOL-HOOKS-7): a payload of an unexpected shape, or a shell tokenizer that is missing or throws at load, allows the call, because a guard that dies at load would break every Bash call and the guarded class is narrow.
On the PowerShell path a command the PowerShell tokenizer cannot analyse is denied (TOOL-PS-6) with the rephrase advice of the sibling guards; the reason is the one of TOOL-PS-7, that a command word can hide in forms a static pass cannot rule out.
A failure inside the rule is never a deny on the Bash path and never an allow of an unanalysable PowerShell command.
On the PowerShell path a `kill-by-name-rules.cjs` that fails to load is a deny too (the load-failure message names it), and the unanalysable-command message names the termination of processes by name next to the git refusals it already lists.

### TOOL-HOOKS-33 — The rule is the fifth leg of `git-bans-guard.cjs`, and a kill whose PIDs come from a by-name lookup is denied
- **kind:** req
- **depends:** TOOL-HOOKS-29, TOOL-HOOKS-31, TOOL-PSG-1

`git-bans-guard.cjs` has five legs (remote repoint, credential-shaped argument, force push, hook-skipping flag, kill by name or image); the fifth runs after the git legs, on the same resolved command line, and starts no extra hook process.
Denied by-name lookups feeding a kill: `kill $(pgrep <name>)`, `` kill `pidof <name>` ``, `pgrep <name> | xargs kill`, a variable assigned from such a lookup earlier in the same command (`P=$(pgrep <name>); kill $P`); in PowerShell `Stop-Process -Id (Get-Process <name>).Id`, a `$_` or `$PSItem` target of a `Stop-Process` counts only in a call that has a `Get-Process` without `-Id`, and a named variable target only when it was assigned from such a `Get-Process` in the same call; an explicit PID variable assigned in a separate statement passes.
The message of the leg names the matched form and never the image or process name (TOOL-HOOKS-31).

### TOOL-HOOKS-39 — A PowerShell variable assigned from a by-name `Get-Process` list of ids counts as a looked-up PID
- **kind:** req
- **depends:** TOOL-HOOKS-33

A variable assigned from `@(Get-Process <name> | % Id)` or from `$(Get-Process <name>).Id`, used as the target of a later `Stop-Process`, is a PID derived from a name and is denied like the other name-fed forms.

### TOOL-HOOKS-34 — The kill-by-name rule has a list of accepted undetected forms
- **kind:** info
- **depends:** TOOL-HOOKS-33, TOOL-HOOKS-40

Not caught, as accepted gaps of a static pass over one command line:
- a kill inside a script file;
- a by-name lookup other than `pgrep`, `pidof` and `Get-Process` feeding a kill (`ps | grep | awk | xargs kill`, `pgrep <name> | while read p; do kill $p; done`);
- a PowerShell kill through .NET or CIM (`$_.Kill()`, `Invoke-CimMethod ... Terminate`);
- `skill` and `snice`, which also select by name;
- a launcher with a positional argument before the command (`chrt`, `taskset`), `find -exec`, `watch` and `parallel`;
- the further forms of TOOL-HOOKS-40.

### TOOL-HOOKS-40 — The kill-by-name rule also leaves launchers, `case` branches, stdin scripts, variable command words and `foreach` loops undetected
- **kind:** info
- **depends:** TOOL-HOOKS-33

Not caught, as further accepted gaps of a static pass over one command line:
- the launchers `unshare`, `nsenter` and `script -c`;
- a kill inside a `case` branch (`case x in x) pkill y;; esac`);
- a script fed on stdin (`| sh`, `<<<`);
- a command word held in a variable (`K=pkill; $K x`);
- a PowerShell `foreach` loop variable over a by-name `Get-Process` result.

### TOOL-HOOKS-35 — A `tskill` by name, any non-PID `taskkill /FI` filter and `Stop-Process -ProcessName` are denied like the other by-name forms
- **kind:** req
- **depends:** TOOL-HOOKS-29

Also denied: `tskill <name>` (a numeric `tskill <pid>` stays allowed); `taskkill /FI` with any filter other than a PID filter and no `/PID`, because a filter such as one on the user selects many processes (`/FI "PID eq <n>"` and `/PID <n> /FI ...` stay allowed); and `Stop-Process -ProcessName`, the alias of `-Name`, with every prefix from `-Pr`.

### TOOL-HOOKS-36 — The kill-by-name rule sees through the launchers `ionice`, `stdbuf`, `pkexec`, `busybox` and `su -c`
- **kind:** req
- **depends:** TOOL-HOOKS-29, TOOL-HOOKS-7, TOOL-HOOKS-34

On top of the wrappers the shared resolver unwraps (TOOL-HOOKS-7), the rule unwraps `ionice`, `stdbuf`, `pkexec`, `busybox <applet>` and `su [user] -c "<command>"` (the string after `-c` is read as a command line); `flock` (both `<file> <command>` and `-c "<command>"`) and `runuser` (`-c "<command>"` and `-u <user> -- <command>`) are unwrapped the same way, so a by-name kill behind one of them is denied like the bare command.
Launchers with a positional argument before the command are not unwrapped (TOOL-HOOKS-34).

### TOOL-HOOKS-37 — `pkill` and `pgrep` that select by parent, group, session or pidfile, and the command lookups, stay allowed
- **kind:** req
- **depends:** TOOL-HOOKS-29, TOOL-HOOKS-30

`pkill` with `-P`, `-g`, `-s` or `-F` and no pattern word selects by relation or pidfile rather than by name and is allowed, as is the same `pgrep` option feeding a kill; with a pattern word it is still denied, and `pkill -u` is denied.
Clustered short options count as the same selectors (`-fP 5`, `-lP5` are PID-scoped).
The lookups `command -v`, `command -V`, `which` and `type` are read-only and untouched; `command -v` and `-V` count as a lookup only when `command` is the resolved command word.

### TOOL-HOOKS-38 — The shared command resolver skips the shell reserved words before the command word, for every guard that uses it
- **kind:** req
- **depends:** TOOL-HOOKS-7

`command-resolve.cjs` skips `then`, `do`, `else`, `elif`, `if`, `while`, `until`, `!`, `{` and `time` (also `time -p`) in front of the command word, so a command after one of them (`if x; then git push --force; fi`) is judged as the plain command.
Every guard that resolves a segment through it sees the same command, so the force-push, hook-skipping, remote-repoint and credential legs of `git-bans-guard.cjs` and the kill-by-name leg cover these shapes alike.

### TOOL-HOOKS-41 — The session-name hook names the project by the folder of the main checkout
- **kind:** req

`session-name.cjs` (UserPromptSubmit) names a session after its project and topic. The project is the folder name of the repository's main checkout, also when the session runs in a linked worktree or in a subfolder of a checkout; it is never the folder name of the worktree or of the subfolder.
A submodule is a repository of its own, so the project there is the submodule's checkout folder.
Outside a git repository there is no project, and the hook sets no name. The same holds in a linked worktree of a repository whose main checkout cannot be read from its files: a bare one, or one with a separate git directory and no `core.worktree`.

### TOOL-HOOKS-42 — A session is named `<project> · <topic>` once a topic exists
- **kind:** req
- **depends:** TOOL-HOOKS-41, TOOL-HOOKS-43

The name is the project (TOOL-HOOKS-41), a space, a middle dot, a space and the topic. The topic is the title the harness made for the session, never the first words of a message.
The topic is that title cleaned, with white space collapsed and control and format characters dropped, and cut to 80 characters; a title that is empty after that is no topic.
The hook sets no name before a topic exists, because the harness makes no title of its own once a name is set. The topic appears after the first prompt, so a session with a single prompt is not renamed.
A name of the hook's own (TOOL-HOOKS-43) follows a later topic of the harness if one appears; in the harness as measured none does, so the name keeps its first topic. The project prefix is never doubled, also when the prompt is a message of another session.

### TOOL-HOOKS-43 — The session-name hook never changes a name the user gave
- **kind:** req
- **depends:** TOOL-HOOKS-41

A title of the harness is the one the harness made itself; it is the source of the topic and is never taken for a name of the user.
The hook's own name is only the one it last gave this session, which it remembers beside the session transcript, outside the project.
Every other name that was set, by `--name` or `/rename`, is the user's and stays unchanged, also one that is the project (TOOL-HOOKS-41) alone or `<project> · <topic>`.

### TOOL-HOOKS-44 — The session-name hook never blocks or delays a prompt
- **kind:** req
- **depends:** TOOL-HOOKS-42

The hook reads only a bounded part of the session transcript, so a very large transcript does not delay the prompt.
On any failure, an unreadable or broken transcript included, it sets no name, writes no refusal and exits 0.

### TOOL-HOOKS-45 — Two sessions of one project may carry one name
- **kind:** info
- **depends:** TOOL-HOOKS-42

The name (TOOL-HOOKS-42) is not unique: two sessions of one project with one topic carry the same one. This is accepted, because a neighbouring session is found by its folder and not by its name.
