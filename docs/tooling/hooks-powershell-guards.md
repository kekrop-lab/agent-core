### TOOL-PSG-1 — git-bans-guard applies its rules to a PowerShell call
- **kind:** req
- **depends:** TOOL-HOOKS-5, TOOL-HOOKS-6, TOOL-HOOKS-29, TOOL-HOOKS-33, TOOL-PS-1, TOOL-PS-2, TOOL-PS-4, TOOL-PS-6

`git-bans-guard.cjs` guards the PowerShell tool as well as Bash, and applies the same refusals as TOOL-HOOKS-5 and TOOL-HOOKS-6: a remote repoint, a credential-shaped argument, a force push and a hook-skipping flag; its fifth leg, the termination of processes by name (TOOL-HOOKS-29, TOOL-HOOKS-33), applies to a PowerShell call as well.
It splits a PowerShell command with the shared PowerShell tokenizer, so PowerShell quoting and escaping are resolved, and a `git` reached as `& git` or `Start-Process git` is judged like a plain `git`.
A PowerShell command the tokenizer cannot analyse is denied (TOOL-PS-6).

### TOOL-PSG-2 — commit-message-guard applies its rules to a PowerShell call
- **kind:** req
- **depends:** TOOL-HOOKS-4, TOOL-PS-1, TOOL-PS-2, TOOL-PS-4, TOOL-PS-6

`commit-message-guard.cjs` guards the PowerShell tool as well as Bash, and denies the same messages as TOOL-HOOKS-4: a closing keyword, a non-Latin letter, a here-string and a stdin message.
A message given with `-m` in PowerShell quoting (single quotes, double quotes, a backtick escape) is read as the text PowerShell would pass, and a `git commit` reached as `& git` or `Start-Process git` is checked like a plain one.
A PowerShell command the tokenizer cannot analyse is denied (TOOL-PS-6).

### TOOL-PSG-3 — commit-identity-guard applies its rules to a PowerShell call
- **kind:** req
- **depends:** TOOL-HOOKS-2, TOOL-HOOKS-3, TOOL-PS-1, TOOL-PS-2, TOOL-PS-4, TOOL-PS-6

`commit-identity-guard.cjs` guards the PowerShell tool as well as Bash, and requires of a PowerShell commit-creating git command the identity of TOOL-HOOKS-2 and the clean repository-local configuration of TOOL-HOOKS-3.
The four identity variables are read in their PowerShell form, `$env:<NAME> = '<value>'` earlier in the same call, in place of the Bash `NAME=value` prefix; a pair not recorded in the Agent identities table, or a missing variable, denies.
A commit command reached as `& git` or `Start-Process git` is judged like a plain one.
A PowerShell command the tokenizer cannot analyse is denied (TOOL-PS-6).

### TOOL-PSG-4 — push-credential-guard applies its rules to a PowerShell call
- **kind:** req
- **depends:** TOOL-CRED-7, TOOL-CRED-14, TOOL-PS-1, TOOL-PS-2, TOOL-PS-4, TOOL-PS-6

`push-credential-guard.cjs` guards the PowerShell tool as well as Bash: a PowerShell `git push` is denied unless its remote is a provisioned role remote (TOOL-CRED-7), and the commit-ownership leg of TOOL-CRED-14 applies to it unchanged.
The remote, the push arguments, any `-c` option and any `$env:GIT_CONFIG*` name are read after PowerShell quoting is resolved, and a push reached as `& git` or `Start-Process git` is checked like a plain one.
A PowerShell command the tokenizer cannot analyse is denied (TOOL-PS-6).

### TOOL-PSG-5 — script-allowlist-guard applies its rules to a PowerShell call
- **kind:** req
- **depends:** TOOL-CTX-8, TOOL-CTX-9, TOOL-PS-1, TOOL-PS-2, TOOL-PS-4, TOOL-PS-6

`script-allowlist-guard.cjs` guards the PowerShell tool as well as Bash, and applies the allowlist of TOOL-CTX-8 and TOOL-CTX-9 to a `.sh` or `.cjs` file directly in `tooling` or `.claude/tooling` that a PowerShell command runs.
A script run through `& <path>` or `Start-Process` is judged by its path like a script run from Bash.
A PowerShell command the tokenizer cannot analyse is denied (TOOL-PS-6).

### TOOL-PSG-6 — glab-identity applies its rule to a PowerShell call
- **kind:** req
- **depends:** TOOL-HOOKS-11, TOOL-PS-1, TOOL-PS-2, TOOL-PS-4, TOOL-PS-6

`glab-identity.cjs` guards the PowerShell tool as well as Bash, and denies a PowerShell `glab` call whose own command carries no `GITLAB_TOKEN`, with the exemptions of TOOL-HOOKS-11.
A token set as `$env:GITLAB_TOKEN = '<value>'` earlier in the same call counts as the inline token of a Bash `GITLAB_TOKEN=<value>` prefix, and `& glab` or `Start-Process glab` is judged like a plain `glab`.
A PowerShell command the tokenizer cannot analyse is denied (TOOL-PS-6).

### TOOL-PSG-7 — bash-host-guard stays on the Bash tool only, on purpose
- **kind:** req
- **depends:** TOOL-HOOKS-1, TOOL-PSG-1, TOOL-PSG-2, TOOL-PSG-3, TOOL-PSG-4, TOOL-PSG-5, TOOL-PSG-6

`bash-host-guard.cjs` is wired for Bash and not for PowerShell, and returns allow for any other tool.
It guards the Git-for-Windows mapping of `/proc/registry*` onto the live registry (TOOL-HOOKS-1), and a PowerShell call has no such mapping: a walk of `/` or `/proc` there is an ordinary path walk of the current drive.
The exclusion is deliberate, not a gap in the PowerShell coverage of the six other PreToolUse shell guards (TOOL-PSG-1 to TOOL-PSG-6).

### TOOL-PSG-8 — bootstrap.sh wires the six PowerShell-aware guards with the matcher Bash|PowerShell
- **kind:** req
- **depends:** TOOL-HOOKRT-8, TOOL-PSG-1, TOOL-PSG-2, TOOL-PSG-3, TOOL-PSG-4, TOOL-PSG-5, TOOL-PSG-6, TOOL-PSG-7

`bootstrap.sh` writes the `PreToolUse` entries of `git-bans-guard`, `commit-message-guard`, `commit-identity-guard`, `push-credential-guard`, `script-allowlist-guard` and `glab-identity` with the matcher `Bash|PowerShell`, and a re-sync turns an earlier `Bash` entry of these into that matcher.
The `bash-host-guard` entry keeps the matcher `Bash` (TOOL-PSG-7).
This repository's own `.claude/settings.json` carries the same matchers.
