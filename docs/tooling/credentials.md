### TOOL-CRED-1 — A tooling script that authenticates against GitLab never puts a token on any command line
- **kind:** req
- **depends:** TOOL-CRED-7

A token readable in a process listing (`ps`) or landing in a log line is exposed whatever the command word is, so the rule covers `curl` and every other binary, not only `git`.
Every vendored `curl` script under `tooling/` that authenticates against GitLab passes the token as a small `curl` config fed through `-K`, never as `--header "PRIVATE-TOKEN: ..."` on the command line.
`git` pushes use the read-only credential helper recipe instead (TOOL-CRED-7).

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

### TOOL-CRED-4 — The documented push recipe resolves the checkout root with a standalone git command and writes the secrets path as a literal
- **kind:** info

The recipe does not build a `$SECRETS_DIR` variable from a `$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")` substitution: the harness sandbox refuses it in an isolated worktree ("names git in a form too complex to verify that it stays inside the worktree").
Hiding the credential-helper value behind a shell variable satisfies the sandbox but fails `push-credential-guard.cjs`, whose tokenizer reads raw command text and needs the literal helper entry.
The recipe is therefore two commands: a plain `git rev-parse --path-format=absolute --git-common-dir` read directly, then one push command with the main checkout's `.claude/secrets/gitlab/<role>.pat` spelled out as a plain literal, with no variable and no substitution.

### TOOL-CRED-5 — The worktree sandbox refuses a git command captured by substitution but allows a plain one and a literal-valued variable
- **kind:** info

Measured by running each form as its own Bash call inside a live dispatched worktree:
* plain `git rev-parse --path-format=absolute --git-common-dir`: allowed.
* `X="$(git rev-parse ...)"` and the nested `dirname` form, as standalone assignments: refused, so any `git` invocation inside a substitution trips it.
* a literal-value assignment referenced later in the same command: allowed, so shell-variable use in general is not the trigger.

### TOOL-CRED-6 — The documented push recipe is a literal two-step command; the guard is not made variable-aware and the sandbox is not loosened
- **kind:** info

The guard's tokenizer does not resolve variables: the guard is not what blocks a substitution-built recipe, and a variable-aware guard would trust an unverifiable value instead of reading literal proof; its own header says matching variable expansion in a heuristic guard is undecidable in general.
The sandbox is not loosened: it is not owned by this repository and enforces a real boundary, since reaching the main checkout's secrets directory from a linked worktree is exactly a git operation outside the worktree.
The two-step shape pushes successfully from a dispatched worktree.

### TOOL-CRED-7 — A git push is denied unless its command line carries the empty credential-helper reset followed by a helper entry naming a PAT file
- **kind:** req

`push-credential-guard.cjs` checks the global options before `push`: a `-c credential.helper=` (empty value) and then a later `-c credential.helper=!...`; either half missing, or the reset not before the helper, denies.
Order matters because an empty value resets the helpers accumulated up to it.
A `--dry-run`/`-n` push is still checked, since it contacts the remote; every role is checked alike for the credential-helper recipe (the Architect is not carved out) and in any checkout, main or worktree.
A push that passes this recipe check is then subject to the separate commit-ownership leg.
The guard fails open if a library module cannot load and fails closed when its recursion bound is reached with content uninspected.

### TOOL-CRED-8 — The push guard's denial prints the two-step remedy with the denied push's own arguments
- **kind:** req

The deny message tells the caller to run the standalone `git rev-parse --path-format=absolute --git-common-dir` first and read its output directly (never capture it into a variable).
It then prints the push command with `<checkout-root>/.claude/secrets/gitlab/<role>.pat` as a template for the caller to fill with that output's parent directory; the printed file name is always the generic `<role>.pat (or agent.pat)` placeholder, never a resolved role's file.
The trailing `push` arguments are reused verbatim from the denied invocation, and the helper path is the vendored `.claude/tooling/git-credential-agent.sh`; the remote host stays a `<host>[:<port>]` placeholder.

### TOOL-CRED-9 — A document that quotes a git push recipe inside a Bash heredoc trips the push guard, so documents are authored with the Edit tool
- **kind:** info

The guard recurses into heredoc bodies and cannot tell document text that quotes a push command from a real one; removing the recursion would let a real push hide in a heredoc.
This is an accepted false positive, like the guard family's blindness to shell-variable expansion. The fix lives in how a document is authored: with the `Edit`/`Write` tool, never a Bash heredoc; the deny message states this when the refused push sits in a heredoc body.

### TOOL-CRED-10 — The push guard has no acting-role ownership leg because no signal tells a dispatched role's identity while it runs
- **kind:** info
- **depends:** TOOL-CRED-14

A leg requiring the named PAT file to be the acting role's `<role>.pat` (or `agent.pat`) would resolve the role from the last `[Claude Log | <Role>]` banner in an `assistant` transcript entry, but a dispatched sub-session's banner reaches the transcript only afterwards, in a `user`-type summary entry.
So the resolver would succeed confidently with the orchestrating Architect's banner and deny every correct push a dispatched role makes.
The commit-ownership leg (TOOL-CRED-14) is a different design: it keys on the pushed commits' identity, never on the acting role.
An acting-role ownership leg is not to be added without a transcript signal that reflects the dispatched role's identity while it runs.

### TOOL-CRED-11 — The commit set a push-PAT ownership rule can use is exact only for a single identity
- **kind:** info

Measured on scratch repositories over 18 push shapes, the set computable from the command alone (`git rev-list <src> --not --remotes=<remote>`) gives a single correct identity or an empty set for new branches, upstream pushes, merges of a fetched default branch, empty fast-forwards, tags, explicit sources and the `HEAD:<task-branch>` form.
Only the committers were measured; what a hook would do with them is reasoning.
It breaks for mixed or foreign identities: commits by several roles, a human plus a role, `--all`/`--mirror`, a push to a URL with no tracking refs (over-counts), and a command that `cd`s or uses `-C` (unresolvable, would have to fail open).

### TOOL-CRED-12 — An ownership rule without an Architect exemption would refuse the Architect's mandatory push of other roles' release-branch commits
- **kind:** info

On a protected release branch a dispatched role commits and returns without pushing; the Architect pushes commits whose committer is a role's identity with `architect.pat`. Requiring the PAT to match the commits' role refuses that push at every release, and the same shape appears when the Architect recovers a role's unpushed commits.
Rebased or amended commits make author and committer disagree (author coder, committer architect).

### TOOL-CRED-13 — Exempting `architect.pat` leaves a known hole, and the signal is the commits' identity, not the pusher's
- **kind:** info
- **depends:** TOOL-CRED-14, TOOL-CRED-16

1. Exempting `architect.pat` removes the false refusal at a release and also the main catch for that token: a role pushing with the Architect's more privileged token passes.
2. The signal is the commits' identity, not the pusher's: the Architect pushing with `coder.pat` the Coder's commits looks identical to the Coder pushing them. The rule detects only "commits of one role pushed with another non-architect role's token".
3. Keying on author instead of committer, or treating an unknown identity as a role, each trades one false refusal for another hole; the leg therefore keys on the committer and allows an unlisted identity (TOOL-CRED-16).
Decision: the weakened ownership rule is in force as `push-credential-guard.cjs`'s commit-ownership leg (TOOL-CRED-14); the workflow's prose rule never to use another role's token stays beside it.

### TOOL-CRED-14 — A push naming `<role>.pat` is denied when a pushed commit's committer role differs from that PAT's role
- **kind:** req
- **depends:** TOOL-CRED-7, TOOL-CRED-12, TOOL-CRED-16, TOOL-CRED-17

For a `git push` that carries the credential-helper recipe naming `<role>.pat`, the guard resolves the roles of the commits being pushed and denies the push when any one of them differs from `<role>`.
The leg runs only after the recipe check of TOOL-CRED-7 passes, and only when the helper entry names a PAT file of the form `<role>.pat`.
`architect.pat` is exempt: the Architect pushes other roles' commits on protected release branches (TOOL-CRED-12).
`agent.pat` is exempt too: it is the shared fallback credential every role uses when its own `<role>.pat` is absent, so it names no role and the leg has nothing to compare a commit's role against.
The cases that allow the push without a decision and the deny message are separate facts (TOOL-CRED-16, TOOL-CRED-17).

### TOOL-CRED-15 — The pushed commit set is computed from the command alone and each commit's committer is resolved to a role through the identities table
- **kind:** req
- **depends:** TOOL-CRED-11

The set is `git rev-list <src> --not --remotes=<remote>`, with the source and remote taken from the push command (the shapes are measured in TOOL-CRED-11), run in the repository the command targets.
Each commit's committer identity (name and email) is matched against the identities table of the project's `project_params.md`, the same table the commit-identity guard reads, read from the repository root.
The commit's role is the table row that matches; the author is not consulted.

### TOOL-CRED-16 — The ownership leg allows the push without a decision whenever the commit set or a role cannot be established
- **kind:** req
- **depends:** TOOL-CRED-19

Each of these cases allows the push:
1. the commit set cannot be computed (the shapes are listed in TOOL-CRED-19);
2. the commit set is empty (a new branch with nothing new, a tag push);
3. a committer identity is not in the table (a human);
4. the identities table is missing or unreadable.
For item 3 the judgement is per commit: a commit with an unlisted identity has no role and is skipped, while the other commits of the push are still checked.

### TOOL-CRED-17 — The ownership deny message names the commits' role, the PAT's role and the fix
- **kind:** req

The message names the role of the offending commits, the role of the PAT, and the fix: push with the commits' own role's PAT.
For a push mixing two roles' commits under one non-architect PAT, the message names both commit roles and says that each role's commits are pushed separately with that role's own PAT, since one non-architect PAT cannot carry both.

### TOOL-CRED-18 — The ownership leg's known limits are stated, not fixed
- **kind:** info
- **depends:** TOOL-CRED-13, TOOL-CRED-14

1. A role pushing with `architect.pat` passes, because that token is exempt.
2. A push mixing two roles' commits under one non-architect PAT is denied, whichever role the PAT belongs to.
3. The leg compares the commits' identity with the PAT, not the acting role (TOOL-CRED-13): the Architect pushing a role's commits with that role's own PAT passes.
4. A role pushing another role's commits with `agent.pat` passes, because that token is exempt (TOOL-CRED-14), like `architect.pat`.

### TOOL-CRED-19 — The push shapes whose commit set the ownership leg does not compute
- **kind:** req

Each of these shapes allows the push, because the commit set is not "what the refspecs name" or the repository is not the one the hook sees:
1. `--all`, `--mirror`, `--delete`/`-d`, `--tags` or `--prune` among the push arguments;
2. `--repo=<x>`; a bare push (no positional argument); a remote that is a URL or path rather than a name, or a name `git remote` does not list;
3. a refspec with an empty source (`:dst`, a ref deletion), a source starting with `-`, or a glob source (`*`, `?`, `[`);
4. a global `-C`, `--git-dir` or `--work-tree` before `push`, or a `cd`/`pushd` anywhere in the command;
5. a git call (`git remote`, `git rev-list`) that fails or exceeds its time bound: 5000 ms by default, overridden by a positive integer in `PUSH_CREDENTIAL_GUARD_GIT_TIMEOUT_MS` (a test seam; unset or non-positive keeps the default), which the hook reads from its own process environment, set by whoever launches the session, never from the pushed command string.
