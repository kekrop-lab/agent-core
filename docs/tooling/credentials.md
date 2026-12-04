### TOOL-CRED-1 — A tooling script that authenticates against GitLab never puts a token on any command line
- **kind:** req
- **depends:** TOOL-CRED-4

A token readable in a process listing (`ps`) or landing in a log line is exposed whatever the command word is, so the rule covers `curl` and every other binary, not only `git`.
Every vendored `curl` script under `tooling/` that authenticates against GitLab passes the token as a small `curl` config fed through `-K`, never as `--header "PRIVATE-TOKEN: ..."` on the command line.
`git` pushes authenticate through a role remote's repository-local credential routing (TOOL-CRED-4).

### TOOL-CRED-2 — The curl config goes on stdin by default and into a temp file only when the request body already uses stdin
- **kind:** info
- **assets:** docs/assets/tooling/curl-auth-shapes.sh

`-K -` with the config piped on stdin (usually behind a small `curl_auth()` helper) is the default: the call has no body on stdin, or sends its body from a separate file (`--data-binary @<path>`, never `@-`, in the same call).
`-K "<file>"` is used only when the body is fed through stdin (`--data-binary @-`), so stdin cannot also carry the config.
The file lives in a directory the script already removes (a `mktemp -d` under an existing `trap ... EXIT`) and is never left behind.
A future script copies the shape from an existing vendored `curl_auth()` instead of re-deriving the choice.

### TOOL-CRED-3 — A GitLab instance accepts a request authenticated by a header from a temp-file config with the body on stdin
- **kind:** info

Verified empirically against a real instance: the header read from a temp file and a non-ASCII body sent from a separate file reached GitLab with the body intact byte for byte.
The temp-file shape is therefore not assumed by analogy with the stdin form.

### TOOL-CRED-4 — A role pushes with `git push <role> HEAD:<branch>` to a role remote, plain unless its prompt says intermediate push, carrying no `-c`, no substitution and no path
- **kind:** info
- **depends:** TOOL-CRED-5, TOOL-CRED-6, TOOL-CRED-7, TOOL-CRED-20, TOOL-CRED-23, TLS-7

The role remote `<role>` is a push-only remote whose url is `<scheme>://<role>@<host>[:<port>]/<path>.git`, scheme, host, port and path taken from `origin`; the credential routing for that url is repository-local configuration (TOOL-CRED-5), so the push command says nothing about credentials.
Every linked worktree shares the main checkout's `.git/config`, so a worktree needs no setup of its own, and a role selects its identity only by the remote it names.
Git sends the url's user as `username=` to the helper (TLS-7), which reads that role's PAT; the token is never an argument, an environment value or a file inside a worktree.
The role name is the stem of the PAT file name in the identities table of `project_params.md` (`tech-writer` for `tech-writer.pat`), not the GitLab username.
The one option a role's push may add is `-o ci.skip`, and only for an intermediate push (TOOL-CRED-20); every other option and name stays as TOOL-CRED-6, TOOL-CRED-7 and TOOL-CRED-23 list.

### TOOL-CRED-20 — An execution role pushes with `-o ci.skip` only when its dispatch prompt says "intermediate push", and with a plain push otherwise
- **kind:** req
- **depends:** TOOL-CRED-4, TOOL-CRED-21, PROC-WF-27

When the dispatch prompt says "intermediate push" (PROC-WF-27), the role pushes with `git push <role> HEAD:<branch> -o ci.skip`, which starts no pipeline for that push.
Without that line in the prompt the role does a plain `git push <role> HEAD:<branch>` (TOOL-CRED-4), which runs CI. A role never adds `-o ci.skip` on its own judgment.
The same rule binds every execution role, including the role's push reminder after a commit; the guard allows the option (TOOL-CRED-21).

### TOOL-CRED-5 — `tooling/provision-push-remotes.sh` writes each role's push remote and credential section into the repository-local config once per clone
- **kind:** req

It runs in the main checkout, by a human or the Architect, and refuses a linked worktree and a non-http(s) `origin`. For every role of the identities table whose `<role>.pat`, or the shared `agent.pat`, exists in the secrets directory, it writes into `.git/config`:
* remote `<role>`, url taken from `origin` with the user `<role>@`, no fetch refspec (a push updates no tracking ref; `git fetch origin` does);
* a `[credential "<scheme>://<role>@<host>[:<port>]"]` section (scheme from `origin`): `helper =` (the empty reset), then `helper = !"<abs>/.claude/tooling/git-credential-agent.sh" "<host>[:<port>]" --by-user "<abs secrets dir>"`.
A re-run converges and duplicates no entry; a remote name already held by a different url is refused, non-zero, nothing written for it; the output names what was written. Before writing it refuses a path with `"`, `$`, a backtick, `\` or a newline, and an origin host that is not host characters plus an optional numeric port.

### TOOL-CRED-6 — The harness refuses a command-time credential injection in a worktree, so credential routing is persistent configuration and neither the guard nor the sandbox is loosened
- **kind:** req

Observed in a worktree: the sandbox refuses a `git` command carrying `-c credential.helper=...` and one captured by substitution (`X="$(git rev-parse ...)"`); a plain git command is allowed. The sandbox enforces a real boundary (the main checkout's secrets lie outside the worktree) and is not loosened.
The guard resolves no variables and accepts no command-time configuration; each of these is denied, since it can redirect the push to a url with no credential section, into the global credential manager: any `-c` or `--config-env` option; a `GIT_CONFIG` name or its `_COUNT`, `_KEY_<n>`, `_VALUE_<n>`, `_PARAMETERS`, `_GLOBAL`, `_SYSTEM` variants in the command text (prefix, export, `env`, `sh -c`, heredoc, `$env:`); a `--` push option not on the known list (git accepts abbreviated long options); a short cluster with `o`; the `--repo` family. A variable exported by an earlier call, and a `HOME`, `XDG_CONFIG_HOME` or `USERPROFILE` override swapping the global config, are invisible.

### TOOL-CRED-23 — The guard denies `--receive-pack` and `--exec` on a push in every option spelling, like the other command-time redirections of TOOL-CRED-6
- **kind:** req
- **depends:** TOOL-CRED-6, TOOL-CRED-22

Both options are denied: `--receive-pack=<cmd>` and `--exec=<cmd>` (the `=` form), `--receive-pack <cmd>` and `--exec <cmd>` (the space-separated form), and every abbreviated long-option prefix of either (`--receive-p=x`, `--ex=x`), since git accepts abbreviated long options.
A token after a bare `--` is a positional argument, not an option, and is not inspected: git stops option parsing there, so `--receive-pack=x` after it is a refspec.
Neither option is on the guard's known-option list: a role push to a provisioned role remote never needs one, so each is attack surface with no use, and the guard does not rely on the harness refusing them (TOOL-CRED-22).

### TOOL-CRED-22 — A push carrying `--receive-pack` or `--exec` was refused by the harness in one worktree-isolated session and ran in the main checkout under bypass-permissions
- **kind:** info
- **depends:** TOOL-CRED-6

Measured with git 2.55.0.windows.5, as `git push --dry-run <option> <role> HEAD:<branch>`, next to the `-c credential.helper` observation of TOOL-CRED-6.
In one worktree-isolated session the Claude Code harness refused a `git push` carrying `--receive-pack=<cmd>` and one carrying `--exec=<cmd>`, saying the option runs a program that cannot be verified. The permission mode of that session could not be determined.
In one run in the main checkout, in bypass-permissions mode, both pushes ran: neither the harness nor the guard refused them. Other permission modes were not measured.
The `-c credential.helper` comparison push was refused by the guard before the harness was reached, so the harness's own `-c` refusal was not re-observed in that run.
The guard does not rely on the harness refusing either option.

### TOOL-CRED-7 — A git push is denied unless its remote is a provisioned role remote
- **kind:** req
- **depends:** TOOL-CRED-5, TOOL-CRED-6, TOOL-CRED-14

`push-credential-guard.cjs` allows a `git push` only when the remote it names has a `<role>@` url and the config holds that url's credential section: the empty reset, then the agent helper (TOOL-CRED-5). `origin`, a bare push, a url or path as remote, an unknown remote and a remote without the section are denied: a `<role>@host` url with no section falls through to the global credential manager.
A remote with a `pushurl` is denied, as is every option and name TOOL-CRED-6 lists; the `-c credential.helper` recipe is not accepted: one push path exists and the deny message teaches no recipe a worktree role cannot run.
`--dry-run`/`-n` is checked; every role alike, in any checkout. A global `-C`, `--git-dir`, `--work-tree`, a `GIT_DIR`, `GIT_WORK_TREE` or `GIT_COMMON_DIR` name, a `cd` or a failed `git` call denies. A passing push meets TOOL-CRED-14.
The guard fails open if a library module cannot load and fails closed when its recursion bound is reached with content uninspected.

### TOOL-CRED-21 — The push guard allows exactly the push option `ci.skip` and denies every other push option
- **kind:** req
- **depends:** TOOL-CRED-6, TOOL-CRED-7, TOOL-CRED-14, TOOL-CRED-20, TOOL-CRED-23, PROC-WF-28

The guard allows exactly three spellings of the one option: `-o ci.skip`, `--push-option=ci.skip` and `--push-option ci.skip`.
Every other `-o` or `--push-option` value (such as `ci.variable=...`, `merge_request.create`, `foo`) is denied, and every other unknown option stays denied as TOOL-CRED-6 and TOOL-CRED-23 list, including a bundled short cluster with `o` (`-fo`).
The existing rules are unchanged: the remote must be a provisioned role remote (TOOL-CRED-7), and the commit-ownership leg (TOOL-CRED-14) applies to a push carrying the allowed option as to any other.
A push option is a server-side directive, so `ci.skip` is the single one let through: it only skips the pipeline of that push, and the merge gate covers a head left without one (PROC-WF-28).

### TOOL-CRED-8 — The push guard's denial prints the push command to run, with the denied push's own arguments, and the provisioning command when provisioning is missing
- **kind:** req
- **depends:** TOOL-CRED-5

The message prints `git push <role> <args>`, the arguments after the remote taken verbatim from the denied invocation (a placeholder refspec for a bare push), with `<role>` left as a placeholder.
When the remote is not provisioned (no such remote or no credential section), it also prints the provisioning command `sh .claude/tooling/provision-push-remotes.sh` and says to run it from the main checkout and that a dispatched role escalates to the Architect.
The message never prints a `-c` credential recipe, a `git rev-parse` step or a PAT path.
A `-c`/`--config-env` option, a `GIT_CONFIG*` name and an unrecognised or abbreviated option each get their own message, saying why it is refused.

### TOOL-CRED-9 — The push guard does not judge a heredoc body whose opener line has an exempt shape, and judges every other heredoc body
- **kind:** req
- **depends:** TOOL-CRED-7, TOOL-CRED-24, TOOL-CRED-25, TOOL-CRED-26, TOOL-CRED-28

A heredoc body is not judged only when its opener line has one of the three exact shapes of TOOL-CRED-24, under the line, body and context rules of TOOL-CRED-25, TOOL-CRED-26 and TOOL-CRED-28. The shape rule is one function shared by the fence, this guard and `commit-identity-guard`. A document that quotes a `git push` command through `cat > f <<'EOF'` is therefore allowed.
Every other heredoc keeps its body judged, fail-closed: a shell, `source`, `.`, `sudo`, `env`, `xargs`, an interpreter, an unknown command, or a pipe into any of them (`bash <<'EOF'`, `source /dev/stdin <<'EOF'`, `cat <<'EOF' | sh`), and any heredoc with an unquoted delimiter. A real push in the same command outside an exempt body is judged as any push (TOOL-CRED-7).
The deny message of a judged heredoc body says it was judged because the command matches no exempt heredoc shape, and keeps the `cat`/`tee`/Edit hint.

### TOOL-CRED-24 — An exempt heredoc has one of three exact shapes: `cat` or `tee` to a file, `git commit -F -`, or `git commit -m "$(cat <<'DELIM'`
- **kind:** req
- **depends:** TOOL-CRED-25, TOOL-CRED-26

A plain word is one or more of `A-Za-z0-9._/@%+=:,-`; no other character is plain. The command word is exactly `cat`, `tee` or `git`: no path, wrapper or prefix except the one S2 and S3 allow.
S1: `cat` or `tee` (its only option is `-a`), plain words, at most one output redirection `>` or `>>` to a plain word, and one heredoc opener, in any order.
S2: `git commit`, plain words, the pair `-F -`, and one heredoc opener.
S3: `git commit`, plain words, then `-m "$(cat <<'DELIM'` as the last token of the line; TOOL-CRED-26 gives the close.
S2 and S3 may be preceded by `GIT_AUTHOR_NAME=`, `GIT_AUTHOR_EMAIL=`, `GIT_COMMITTER_NAME=` and `GIT_COMMITTER_EMAIL=` assignments of a plain word, each at most once.
`commit-identity-guard` still judges the `git commit` of S2 and S3 as any commit; only the body is skipped. The rule is the same in the push guard, `commit-identity-guard` and the fence.

### TOOL-CRED-25 — The opener line of an exempt heredoc is one strict simple command with a quoted plain-word delimiter
- **kind:** req

The opener line starts a line (leading spaces and tabs allowed) and holds only the tokens of its shape, separated by spaces or tabs. It holds none of: `;` `&` `|` `(` `)` `{` `}` `#` `$`, a backslash, a backtick, a `<` other than the heredoc operator, a `>` outside the S1 redirection, a quote other than the one around the delimiter, a digit before a redirection (`2>`), a blank inside the operator, a carriage return or any other control character. The fixed `"$(` and the `)"` close of S3 are the only exceptions.
The operator is `<<` or `<<-` with the delimiter, a plain word, in single or double quotes right after it: `<<'DELIM'`, `<<"DELIM"`, `<<-'DELIM'`, `<<-"DELIM"`.
An unquoted or partly quoted delimiter (`<<EOF`, `<<\EOF`, `<<E"O"F`) matches no shape: the shell expands `$( )` and backticks in such a body, so it is not data and stays judged.

### TOOL-CRED-28 — No body of a command is exempt when its text around the heredocs holds compound syntax, or text the tokenizer and the shell may read differently
- **kind:** req
- **depends:** TOOL-CRED-24

Even for a matching opener line, no body of the command is exempt when any of these holds, read from the raw text with no regard to quoting:
- the line before the opener line (outside an exempt body) ends in a backslash;
- the text before the opener line, outside earlier exempt opener lines, bodies and S3 close lines, holds a quote, backtick, backslash, `#`, `$`, `<`, `{`, `}`, `(` or `)`;
- the text outside exempt bodies, apart from the fixed `"$(` and `)"` of S3, holds `{`, `}`, `(`, `)`, a process substitution, or one of the whole words `if then elif else fi while until for do done case esac select function coproc`.
The last item keeps a group or loop from piping the output of `cat` or `tee` into a shell (`{`, newline, `cat <<'EOF'` ... `EOF`, newline, `} | sh`). The rule is coarse and fails closed: a later line with a parenthesis, such as `git commit -m "x (y)"`, turns the exemption off for the whole command.

### TOOL-CRED-26 — An exempt body runs from the line after the opener to the exact terminator line, and S3 closes with a `)"` line
- **kind:** req

The body starts on the line after the opener line and ends before the first line equal to the delimiter (for `<<-`, after removing leading tabs only). The match is exact: trailing blanks or a carriage return do not end it. A body with no such line is not exempt.
S3 matches only when the line right after the terminator is `)"` at the line start, optionally followed by blanks and plain words. Any other character after `)"`, or any other next line, means S3 does not match and the body stays judged.
Lines after the terminator (after the `)"` line for S3) are judged as without a heredoc. One command may hold several exempt heredocs; each is matched and bounded on its own.

### TOOL-CRED-27 — A document written by an exempt heredoc and run by a later command is not tracked
- **kind:** info

`cat > x.sh <<'EOF' ... EOF` followed by `sh x.sh`, and an alias or function that redefines `cat` or `tee`, are not seen: the exemption judges the shape of the opener line, not what a later command does with the file it wrote.
Configuration set outside the command is not tracked either: an editor, hook or alias configured beforehand, such as `core.editor` or `GIT_EDITOR` that a `git commit` or `git notes` without `-F` launches on the inherited stdin.
This is an accepted limit, like the guard family's blindness to shell-variable expansion. A `git push` or `git commit` is judged only when its text is in the command itself, not in the written file.

### TOOL-CRED-10 — The push guard has no acting-role ownership leg because no signal tells a dispatched role's identity while it runs
- **kind:** info
- **depends:** TOOL-CRED-14

A leg requiring the pushed role remote to be the acting role's own would resolve the role from the last `[Claude Log | <Role>]` banner in an `assistant` transcript entry, but a dispatched sub-session's banner reaches the transcript only afterwards, in a `user`-type summary entry.
So the resolver would succeed confidently with the orchestrating Architect's banner and deny every correct push a dispatched role makes.
The commit-ownership leg (TOOL-CRED-14) is a different design: it keys on the pushed commits' identity, never on the acting role.
An acting-role ownership leg is not to be added without a transcript signal that reflects the dispatched role's identity while it runs.

### TOOL-CRED-11 — The commit set a push ownership rule can use is exact only for a single identity
- **kind:** info

Measured on scratch repositories over 18 push shapes, the set computable from the command alone (`git rev-list <src> --not --remotes=<remote>`) gives a single correct identity or an empty set for new branches, upstream pushes, merges of a fetched default branch, empty fast-forwards, tags, explicit sources and the `HEAD:<task-branch>` form.
Only the committers were measured; what a hook would do with them is reasoning.
It breaks for mixed or foreign identities: commits by several roles, a human plus a role, `--all`/`--mirror`, a push to a URL with no tracking refs (over-counts), and a command that `cd`s or uses `-C` (unresolvable).

### TOOL-CRED-12 — An ownership rule without an Architect exemption would refuse the Architect's mandatory push of other roles' release-branch commits
- **kind:** info

On a protected release branch a dispatched role commits and returns without pushing; the Architect pushes commits whose committer is a role's identity to the `architect` remote. Requiring the remote's role to match the commits' role refuses that push at every release, and the same shape appears when the Architect recovers a role's unpushed commits.
Rebased or amended commits make author and committer disagree (author coder, committer architect).

### TOOL-CRED-13 — Exempting the `architect` remote leaves a known hole, and the signal is the commits' identity, not the pusher's
- **kind:** info
- **depends:** TOOL-CRED-14, TOOL-CRED-16

1. Exempting the `architect` remote removes the false refusal at a release and also the main catch for that token: a role pushing to the `architect` remote, with the Architect's more privileged token, passes.
2. The signal is the commits' identity, not the pusher's: the Architect pushing the Coder's commits to the `coder` remote looks identical to the Coder pushing them. The rule detects only "commits of one role pushed to another non-architect role's remote".
3. Keying on author instead of committer, or treating an unknown identity as a role, each trades one false refusal for another hole; the leg therefore keys on the committer and allows an unlisted identity (TOOL-CRED-16).
Decision: the weakened ownership rule is in force as `push-credential-guard.cjs`'s commit-ownership leg (TOOL-CRED-14); the workflow's prose rule never to use another role's token stays beside it.

### TOOL-CRED-14 — A push to role remote `<role>` is denied when a pushed commit's committer role differs from that remote's role
- **kind:** req
- **depends:** TOOL-CRED-7, TOOL-CRED-12, TOOL-CRED-16, TOOL-CRED-17

For a `git push` that passes the allowance check of TOOL-CRED-7, the guard takes the role from the username of the remote's url, resolves the roles of the commits being pushed and denies the push when any one of them differs from it.
The leg runs only after that allowance check passes.
`architect` is exempt: the Architect pushes other roles' commits on protected release branches (TOOL-CRED-12).
No other role is exempt: the remote names the role even when the shared `agent.pat` serves it, so a role without its own PAT file is checked like any other.
The cases that allow the push without a decision and the deny message are separate facts (TOOL-CRED-16, TOOL-CRED-17).

### TOOL-CRED-15 — The pushed commit set is computed from the command alone and each commit's committer is resolved to a role through the identities table
- **kind:** req
- **depends:** TOOL-CRED-11

The set is `git rev-list <src> --not --remotes` (every remote-tracking ref), the source taken from the push command (the shapes are measured in TOOL-CRED-11), run in the repository the command targets. The narrower `--remotes=<remote>` is not used: a role remote is push-only, so it has no tracking refs and the branch's whole history, other roles' commits included, would be counted.
Each commit's committer identity (name and email) is matched against the identities table of the project's `project_params.md`, the same table the commit-identity guard reads, read from the repository root.
The commit's role is the table row that matches; the author is not consulted.

### TOOL-CRED-16 — The ownership leg allows the push without a decision whenever the commit set or a role cannot be established
- **kind:** req
- **depends:** TOOL-CRED-7, TOOL-CRED-19

In each of these cases the ownership leg lets the push through (the allowance check of TOOL-CRED-7 is separate and still applies):
1. the commit set cannot be computed (the shapes are listed in TOOL-CRED-19);
2. the commit set is empty (a new branch with nothing new, a tag push);
3. a committer identity is not in the table (a human);
4. the identities table is missing or unreadable.
For item 3 the judgement is per commit: a commit with an unlisted identity has no role and is skipped, while the other commits of the push are still checked.

### TOOL-CRED-17 — The ownership deny message names the commits' role, the remote's role and the fix
- **kind:** req

The message names the role of the offending commits, the role of the remote, and the fix: push to the commits' own role's remote.
For a push mixing two roles' commits to one non-architect remote, the message names both commit roles and says that each role's commits are pushed separately to that role's own remote, since one non-architect remote cannot carry both.

### TOOL-CRED-18 — The ownership leg's known limits are stated, not fixed
- **kind:** info
- **depends:** TOOL-CRED-13, TOOL-CRED-14

1. A role pushing to the `architect` remote passes, because that remote is exempt.
2. A push mixing two roles' commits to one non-architect remote is denied, whichever role the remote belongs to.
3. The leg compares the commits' identity with the remote's role, not the acting role (TOOL-CRED-13): the Architect pushing a role's commits to that role's own remote passes.

### TOOL-CRED-19 — The push shapes whose commit set the ownership leg does not compute
- **kind:** req
- **depends:** TOOL-CRED-7

Each of these shapes passes the ownership leg, because the commit set is not "what the refspecs name" or the repository is not the one the hook sees; a push that reaches the leg already passed the allowance check of TOOL-CRED-7, which denies a bare push, a url or path as remote, an unlisted remote and a global `-C`, `--git-dir`, `--work-tree` or `cd`:
1. `--all`, `--mirror`, `--delete`/`-d`, `--tags` or `--prune` among the push arguments;
2. `--repo=<x>`;
3. a refspec with an empty source (`:dst`, a ref deletion), a source starting with `-`, or a glob source (`*`, `?`, `[`);
4. a failed or timed-out `git rev-list` of the ownership leg (the allowance check denies a failed `git` call, TOOL-CRED-7); bound 5000 ms by default, overridden by a positive integer in `PUSH_CREDENTIAL_GUARD_GIT_TIMEOUT_MS` (a test seam; unset or non-positive keeps the default), which the hook reads from its own process environment, set by whoever launches the session, never from the pushed command string.
