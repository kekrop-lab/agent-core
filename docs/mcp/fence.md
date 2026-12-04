### MCP-FENCE-1 — The fence catches confusion and drift, not a session that deliberately works around it
- **kind:** info

`tooling/hooks/gitlab-fence.cjs` and the sibling script-execution guard `tooling/hooks/script-allowlist-guard.cjs` catch a role that misread an instruction, a script run out of its context, or an undeclared new script. A wrapper script that runs a fenced command is not detectable by heuristics over shell text. The boundary that holds is the credential: a script classified for CI or a human terminal fails from a session because it has no token, not because a hook refused it.

### MCP-FENCE-2 — Any `glab` invocation is denied regardless of arguments or wrapping
- **kind:** req
- **depends:** MCP-FENCE-17

`gitlab-fence.cjs` is a `PreToolUse` hook on the Bash and PowerShell tools, wired by bootstrap.sh, and runs in every session including the interactive Architect. A PowerShell call is held to the same rule (MCP-FENCE-17). For a Bash call it resolves past a leading `env`, re-tokenizes and re-checks a `sh -c` / `bash -c` argument recursively, and resolves the launchers `timeout`, `nohup`, `nice`, `command`, `xargs`, `exec` and `find -exec` (in any position, chained or combined) through `PROCESS_WRAPPER_RESOLVERS`. The refusal names the tool families to use instead.

### MCP-FENCE-3 — The wrapper list is a bounded enumeration, not a claim of completeness
- **kind:** info
- **depends:** MCP-FENCE-2, MCP-FENCE-24, MCP-FENCE-28

The command word is also resolved after the shell reserved words `then`, `do`, `else`, `elif`, `if`, `while`, `until`, `time`, `{`, `!`, a `case` arm head, and after `sudo` with its options (MCP-FENCE-2 applies there). Not covered: `setsid`, `flock` and any other launcher not yet demonstrated as a live bypass. The same holds for the admin-binary list of MCP-FENCE-24 (MCP-FENCE-28). The hook's own header ("Why an enumeration, and what it does not catch") explains why no wrapper-name-free structural rule was found safe.

### MCP-FENCE-4 — A `curl` or `wget` call to the project's GitLab host is denied, and a call to an unrelated host is allowed only while the host is determinable
- **kind:** req
- **depends:** MCP-FENCE-18

A `curl` or `wget` whose URL host part is not statically known (a `$` or a backtick in the authority: a variable or a command substitution) is denied only when the call carries a `PRIVATE-TOKEN`, `JOB-TOKEN` or `Authorization` header; an unauthenticated call is not denied by this rule, whatever its path. A literal foreign host with a variable only in the path or query stays allowed. A host assigned literally earlier in the same command line is resolved before the literal host check, also inside a `( ... )` group of that line.
The rule covers a Bash call and, with the PowerShell web commands of MCP-FENCE-18, a PowerShell call. The host set is every `mcpServers.*.env.MCP_GITLAB_HOST` in the `.mcp.json` committed at the current branch's git HEAD, in both scheme-qualified and bare `host[:port]` form, plus the `localhost`, `127.0.0.1` and `::1` aliases (same port) of whichever one is configured.

### MCP-FENCE-5 — When the GitLab host cannot be determined the fence denies every `curl` and `wget`
- **kind:** req

A missing or malformed `.mcp.json`, or one declaring more than one distinct `MCP_GITLAB_HOST`, puts the leg into a "host indeterminate" state in which every `curl`/`wget` is denied, unrelated hosts included. A guard whose job is telling the GitLab host apart from everything else must not guess "not the GitLab host" because its own configuration broke.

### MCP-FENCE-6 — The fence reads `.mcp.json` from git HEAD, so an uncommitted edit cannot disarm it
- **kind:** req

The check runs `git show HEAD:.mcp.json`, never the working tree, because the hook guards shell-tool calls only (Bash and PowerShell) and a working-tree edit made with Edit or Write would silently disarm it. Limit: a session can still `git commit` a rewritten `.mcp.json`, but that is an auditable act in the repository history. The hook job therefore needs `git` on `PATH`.

### MCP-FENCE-7 — Loopback host-alias coverage is a list, not a proof of completeness
- **kind:** info

Not covered, in either fence: a custom `/etc/hosts` alias, an IPv4-mapped IPv6 literal, a trailing-dot host (`localhost.`), a shortened or decimal IPv4 spelling (`127.1`, a decimal integer), `0.0.0.0`, a bracketed all-zero IPv6 literal (`[0:0:0:0:0:0:0:1]`), a leading-zero port, a reverse proxy or SSH port-forward, and a container-internal hostname resolving to the same instance (this project's CI has that shape through `PRIVATE_API_V4_URL_OVERRIDE`). The hook knows three spellings of "this machine, this port" and nothing about network topology.

### MCP-FENCE-8 — A command that references a path under the secrets directory is denied as a class, except `git`
- **kind:** req
- **depends:** MCP-FENCE-19

Any command (`git` excepted), in a Bash or a PowerShell call (MCP-FENCE-19), whose command word or argument tokens reference `.claude/secrets` is denied, and so is a reference in any other word of the command, including an assignment-only statement (`X=<secrets-path>`) and an assignment value; this is not a fixed list of reader binaries: `awk`, `sed`, `grep`, `python3 -c` and a `curl -F file=@<pat-path>` upload all read or exfiltrate the file, so a list of reader binaries cannot be complete. That includes `cp`/`mv` of a PAT file into a worktree, which is never needed because worktrees fall back to the main checkout's file.

### MCP-FENCE-9 — The one carve-out is `git`, and anything else that seems to need one is a missing MCP tool
- **kind:** info
- **depends:** MCP-FENCE-28

The MCP does not cover a real working tree; the credential half of push and pull is `tooling/git-credential-agent.sh`, invoked by `git` itself and never naming a PAT path on a command line a session composes. Every refusal message names the tool family to reach for instead of the hook growing a wider exception list. The one need with no tool is instance settings, a maintainer step in the GitLab UI (MCP-FENCE-28).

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

### MCP-FENCE-16 — The fence resolves `sh -c` and the other nested shells but cannot see inside a script file
- **kind:** info
- **depends:** MCP-COV-7, TOOL-PS-10

Vendored scripts such as `tooling/post-mr-note.sh`, `tooling/merge-gate-legs.sh` and `tooling/sync-instructions.sh` reach the GitLab host with `curl` through one authenticated `curl -K -` wrapper each, which keeps the token off the command line by feeding the header through stdin. The fence is a boundary against a direct call and a non-boundary one level down; the set of such scripts is the declared, drift-checked inventory of MCP-COV-7.
For a PowerShell call the same limit applies to a script file run with `pwsh -File`; the other known gaps of the PowerShell fence are listed in TOOL-PS-10.

### MCP-FENCE-17 — A PowerShell call is checked by the same three rules as a Bash call, after the shared PowerShell tokenizer
- **kind:** req
- **depends:** TOOL-PS-1, TOOL-PS-6, MCP-FENCE-4, MCP-FENCE-8, MCP-FENCE-21, MCP-FENCE-22, MCP-FENCE-30

`gitlab-fence.cjs` splits a PowerShell command with the shared PowerShell tokenizer and applies to every command it yields the three rules it applies to a Bash call: any `glab` is denied, a web call to the project's GitLab host is denied, and a reference to a path under the secrets directory is denied.
`git` is the one carve-out, exactly as for a Bash call.
A PowerShell command the tokenizer cannot analyse is denied (TOOL-PS-6), unlike a Bash command the Bash tokenizer cannot analyse; the one Bash case denied as unanalysable is a glob character in a command word (MCP-FENCE-30).
The refusal names the tool families to use instead.
The secrets-path addition of MCP-FENCE-8 applies on this path too: a secrets path in any word, including an assignment-only statement, is denied.
A web call with a computed URL is denied unconditionally by MCP-FENCE-21, with no credential-header condition.
A raw-text check (MCP-FENCE-22) runs before this parse.

### MCP-FENCE-18 — A PowerShell web call to the GitLab host is denied, to an unrelated host allowed, and to every host denied while the host is indeterminate
- **kind:** req
- **depends:** MCP-FENCE-5, TOOL-PS-3, TOOL-PS-4

The PowerShell web commands of TOOL-PS-3 (`Invoke-RestMethod`, `Invoke-WebRequest`, their aliases, `curl.exe`, `wget.exe`), whether called directly or through `Start-Process` (TOOL-PS-4), are denied when an argument names the GitLab host.
The host set is discovered exactly as for a Bash `curl`: from the `.mcp.json` committed at git HEAD, with its loopback aliases.
A web call to an unrelated host is allowed.
While the host cannot be determined (MCP-FENCE-5) every PowerShell web call is denied, unrelated hosts included.

### MCP-FENCE-19 — A PowerShell command that references a path under the secrets directory is denied, except `git`
- **kind:** req
- **depends:** TOOL-PS-1

Any PowerShell command (`git` excepted) whose command word or argument tokens reference `.claude/secrets`, or any other word of it, including an assignment-only statement and an assignment value, is denied, whichever cmdlet, alias or native program reads it: `Get-Content`, `gc`, `type`, `cat`, `Copy-Item` and `Select-String` are all refused as a class, with no list of reader commands.
The reference is found in the tokens after quoting and escapes are resolved, and inside the nested shells and script blocks the tokenizer recurses into.

### MCP-FENCE-20 — The fence is wired with the matcher `Bash|PowerShell`, by bootstrap.sh and in this repository's own settings
- **kind:** req

`bootstrap.sh` writes the `gitlab-fence.cjs` `PreToolUse` entry with the matcher `Bash|PowerShell`, under the same arming condition as before (a committed `.mcp.json` naming a determinable host).
This repository's `.claude/settings.json` carries the same matcher for `tooling/hooks/gitlab-fence.cjs`.
`tooling/check-hooks-wired.cjs` accepts the entry.
`gitlab-secrets-file-fence.cjs` guards the file tools and is not affected.

### MCP-FENCE-21 — A PowerShell web call whose URL argument is computed is denied, because the host cannot be determined
- **kind:** req
- **depends:** MCP-FENCE-5, MCP-FENCE-18, TOOL-PS-6

When a PowerShell web command (the commands of MCP-FENCE-18) has an argument that is computed instead of literal, the call is denied as unanalysable (TOOL-PS-6), whatever host the computation would give.
Computed means a variable (`$u`, `$env:NAME`), a subexpression, a parenthesised expression, string concatenation and a splatted argument (`@args`).
This is the stance of MCP-FENCE-5 applied to one call: a host that cannot be read is treated as possibly the GitLab host.
A computed value of a parameter that never carries the URL (`-Headers`, `-Body`, `-Method`, `-OutFile`, `-Credential` and the like) does not make the call computed: `irm 'https://example.com' -Headers $h` is allowed, `irm $u -Headers $h` is denied.
A web call whose arguments are all literal and name an unrelated host stays allowed.

### MCP-FENCE-22 — For a PowerShell call the fence first denies on the raw command text, before and independently of parsing
- **kind:** req
- **depends:** MCP-FENCE-4

Before the PowerShell tokenizer runs, the fence compares the raw command text, case-insensitively and with the backtick characters removed, against these markers and denies the call when any is present: any host name of the host set of MCP-FENCE-4, a `glab` word, a path under the secrets directory (`.claude/secrets`), and a `gitlab-rails`, `gitlab-rake` or `gitlab-psql` word.
The check does not depend on the parse succeeding, so a command the tokenizer rejects, misreads or never reaches (a comment, a redirection, a wrapper it does not know, a future syntax) is still denied when it contains a marker.

### MCP-FENCE-23 — The raw-text backstop accepts false positives on text that merely mentions a marker
- **kind:** info
- **depends:** MCP-FENCE-22

A PowerShell call that only mentions a marker is denied too: an `echo` of the word `glab`, a comment naming the host, a here-string that quotes a secrets path.
This is accepted on purpose.
The parser has been bypassed repeatedly through forms it did not model, and a text match closes those gaps by construction, where the cost of a refused call is a rephrase.

### MCP-FENCE-30 — On the Bash tool a glob character in a command word makes the command unanalysable and it is denied
- **kind:** req
- **depends:** MCP-FENCE-2, TOOL-PS-19

The shell expands a `*`, `?` or `[` in a command word, so `C:/dir/gl*.exe mr list`, `/usr/bin/gl?b mr list` and `./[g]lab` reach `glab` without the word ever being spelled, and the rule of MCP-FENCE-2 cannot see it.
A Bash call with such a character in a command word is therefore unanalysable for the fence and is denied with the "could not be analysed" refusal.
The rule applies to the command word wherever the fence resolves one: a plain command, the text of `sh -c` / `bash -c`, and the program after `env`, `command` and the other launchers of MCP-FENCE-2.
A glob in an ordinary argument, such as `ls *.md`, `git add docs/*.md` or `grep foo *.txt`, is not affected.
TOOL-PS-19 is the PowerShell counterpart.

### MCP-FENCE-31 — A heredoc body is exempt from the Bash glob rule only when its opener line has an exempt shape
- **kind:** info
- **depends:** MCP-FENCE-30, TOOL-CRED-24

The glob rule of MCP-FENCE-30 does not apply to the body of a heredoc whose opener line has one of the three exact shapes of TOOL-CRED-24 (`cat` or `tee` to a file, `git commit -F -`, `git commit -m "$(cat <<'DELIM'`). Every other body is checked as shell code, so a glob command word in the body of `source /dev/stdin <<'EOF'`, `. /dev/stdin <<'EOF'`, `sudo bash <<'EOF'`, `cat <<'EOF' | sh`, or of a heredoc with an unquoted delimiter is denied.
A commit message heredoc such as `git commit -F - <<'EOF'` or `git commit -m "$(cat <<'EOF' ... EOF)"` that contains `*`, `?` or `[x]` stays allowed.
The rule is fail-closed: a body that matches no shape is checked.

### MCP-FENCE-34 — The fence takes the exempt bodies from the shape function shared with the push and commit guards and has no exemption rule of its own
- **kind:** req
- **depends:** MCP-FENCE-31, TOOL-CRED-25, TOOL-CRED-26, TOOL-CRED-28

The bodies exempt from the glob rule are exactly the bodies the shared function returns, under the opener-line, body and context rules of TOOL-CRED-25, TOOL-CRED-26 and TOOL-CRED-28; a command that voids the exemption there (compound syntax, a quote before the opener line) has every heredoc body checked here too.
The fence adds no consumer list, no git condition and no substitution rule.

### MCP-FENCE-33 — The Bash glob rule exempts arithmetic text, a `name[idx]=value` assignment and comments, and does not catch brace expansion or extglob
- **kind:** info
- **depends:** MCP-FENCE-30, MCP-FENCE-31

The glob rule of MCP-FENCE-30 does not apply to arithmetic text or to a `name[idx]=value` assignment. Arithmetic is exactly: a `$((...))` body whose first `(` closes at the body's last character, `(( ))` as a command, and the `for ((...))` header.
`$( (cmd); other )` and `$((cmd); other)` are subshells and are checked as commands; a backtick body is never arithmetic. A command substitution nested inside arithmetic is checked as a command, so `echo $(( 1 + $(/usr/bin/gl* mr list) ))` is denied.
A `#` that opens a word outside quotes starts a comment that runs to the end of the line, at top level and inside `$( )` and backtick bodies: its characters (apostrophes, `[`, `*`) neither change quoting nor count as command words.
Known limits: brace expansion (`gl{a,x}b`) and extglob (`gl@(ab)`) in a command word are not caught.

### MCP-FENCE-32 — The Bash glob rule exempts `case` patterns and follows `time` and assignment prefixes to the real command word
- **kind:** info
- **depends:** MCP-FENCE-30, MCP-FENCE-33

A `case` pattern list (`a*)`, `a*|b?)`, `[0-9]*)`) is not a command word and is exempt from the glob rule of MCP-FENCE-30; the body of an arm after its `)` is checked normally.
`time` (also `time -p`) and a leading assignment prefix, either an array element such as `a[1]=2` or a plain `FOO=1`, are skipped to reach the real command word, so `time gl* x` and `a[1]=2 gl* x` are denied.
Known limit, in addition to those of MCP-FENCE-33: a lone glob word after a `;` inside a `case` arm, immediately before the next arm's pattern line, is read as a pattern alternative and is not denied.

### MCP-FENCE-24 — On the Bash tool the fence denies the GitLab container's admin binaries: `gitlab-rails`, `gitlab-rake`, `gitlab-psql` and `gitlab-backup restore`
- **kind:** req
- **depends:** MCP-FENCE-2

These four commands reach the instance database and configuration outside every MCP tool, so a Bash call that runs one is denied.
The denial holds however the command is reached: directly, through `docker exec` or `docker compose exec` (any container name, any flags), or inside a nested `sh -c` / `bash -c` argument, which the fence re-checks recursively (MCP-FENCE-2).
`gitlab-rails` is denied for every subcommand (`runner`, `console`, `dbconsole` and the rest).
`gitlab-rake` is denied except for two read-only tasks that stay allowed (named by the allowlist fact).
`gitlab-backup` is denied only with the `restore` subcommand.
After a container `exec`, every following word is checked: a word whose basename (path stripped) is exactly one of the four binaries is the guarded binary whatever its position or the flags before it, so combined or unknown container flags cannot hide it, and the verdict applies to the words after it.

### MCP-FENCE-25 — On the Bash tool the allowed admin commands are `gitlab-rake gitlab:check`, `gitlab-rake gitlab:env:info`, `gitlab-backup create`, `gitlab-ctl` and `pg_dump`
- **kind:** req
- **depends:** MCP-FENCE-24

Of the admin commands of MCP-FENCE-24, only two `gitlab-rake` tasks stay allowed: `gitlab:check` and `gitlab:env:info`, which only report.
Allowed beside them, because they do not match the denied list: `gitlab-backup create`, `gitlab-ctl` with any subcommand, and `pg_dump` (for example against a registry database container).
Every other `docker exec` and `docker compose exec` command, such as `docker ps` or a container status query, is allowed, whichever container it names.
Any other `gitlab-rake` task, including `gitlab:backup:create`, is denied.

### MCP-FENCE-26 — On the PowerShell tool the raw-text backstop wins, so the allowed `gitlab-rake` tasks are denied there too
- **kind:** req
- **depends:** MCP-FENCE-17, MCP-FENCE-22, MCP-FENCE-23, MCP-FENCE-24, MCP-FENCE-25

A PowerShell call whose text contains a `gitlab-rails`, `gitlab-rake` or `gitlab-psql` word is denied by the raw-text check of MCP-FENCE-22 before any parse, including `gitlab-rake gitlab:check` and `gitlab-rake gitlab:env:info`.
This false positive is accepted for consistency with MCP-FENCE-23: the two read-only tasks are run through the Bash tool, where MCP-FENCE-25 allows them.
`gitlab-backup restore` has no word in the raw-text markers, so the PowerShell parse of MCP-FENCE-17 denies it, directly, through `docker exec` / `docker compose exec`, or through a nested shell. The position-independent match of MCP-FENCE-24 applies there too.
The allowed commands of MCP-FENCE-25 other than the two `gitlab-rake` tasks stay allowed on the PowerShell tool.

### MCP-FENCE-27 — The refusal for an admin binary names the MCP tool to use where one exists, otherwise says the step is a maintainer step in the GitLab UI
- **kind:** req
- **depends:** MCP-FENCE-24

The denial message of MCP-FENCE-24 points at the MCP tool family that covers the need: group and project variables, tokens, runners.
Where no tool exists it states that the step is a maintainer step in the GitLab UI, and for `gitlab-backup restore` that it is not an agent action.
It does not suggest a different way to reach the same binary.

### MCP-FENCE-28 — Instance settings are a maintainer step in the GitLab UI, and the blocked admin list is a bounded enumeration
- **kind:** info
- **depends:** MCP-FENCE-3, MCP-FENCE-24

No MCP tool changes instance (Admin Area) settings such as artifact retention, sign-up or size limits: they are a maintainer step in the GitLab UI.
A later agent need is met by opening one narrow tool for it, never by allowing `gitlab-rails` again.
`gitlab-backup restore` is not an agent action at all, because it overwrites the whole instance.
The list of MCP-FENCE-24 is an enumeration in the sense of MCP-FENCE-3: a raw `psql` run inside the container, or any other binary that reaches the same database, is not caught.
