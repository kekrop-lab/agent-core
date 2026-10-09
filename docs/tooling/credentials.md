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

The earlier recipe built a `$SECRETS_DIR` variable from a `$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")` substitution.
Two Coders in isolated worktrees hit the same wall: the harness sandbox refuses it ("names git in a form too complex to verify that it stays inside the worktree").
Hiding the credential-helper value behind a shell variable satisfies the sandbox but fails `push-credential-guard.cjs`, whose tokenizer reads raw command text and needs the literal helper entry.
The recipe is therefore two commands: a plain `git rev-parse --path-format=absolute --git-common-dir` read directly, then one push command with the main checkout's `.claude/secrets/gitlab/<role>.pat` spelled out as a plain literal, with no variable and no substitution.

### TOOL-CRED-5 — The worktree sandbox refuses a git command captured by substitution but allows a plain one and a literal-valued variable
- **kind:** info

Measured by running each form as its own Bash call inside a live dispatched worktree:
* plain `git rev-parse --path-format=absolute --git-common-dir`: allowed.
* `X="$(git rev-parse ...)"` and the nested `dirname` form, as standalone assignments: refused, so any `git` invocation inside a substitution trips it.
* a literal-value assignment referenced later in the same command: allowed, so shell-variable use in general is not the trigger.

### TOOL-CRED-6 — The push-recipe fix rewrites the documented recipe instead of making the guard variable-aware or loosening the sandbox
- **kind:** info

Rejected: teaching the guard's tokenizer to resolve a simple variable. The guard was not what blocked the old recipe, and a variable-aware guard would trust an unverifiable value instead of reading literal proof; its own header says matching variable expansion in a heuristic guard is undecidable in general.
Rejected: loosening the sandbox. It is not owned by this repository and enforces a real boundary: reaching the main checkout's secrets directory from a linked worktree is exactly a git operation outside the worktree.
The change that carried the decision was itself pushed from a dispatched worktree with the new two-step shape and succeeded.

### TOOL-CRED-7 — A git push is denied unless its command line carries the empty credential-helper reset followed by a helper entry naming a PAT file
- **kind:** req

`push-credential-guard.cjs` checks the global options before `push`: a `-c credential.helper=` (empty value) and then a later `-c credential.helper=!...`; either half missing, or the reset not before the helper, denies.
Order matters because an empty value resets the helpers accumulated up to it.
A `--dry-run`/`-n` push is still checked, since it contacts the remote; every role is checked alike (the Architect is not carved out) and in any checkout, main or worktree.
The guard fails open if a library module cannot load and fails closed when its recursion bound is reached with content uninspected.

### TOOL-CRED-8 — The push guard's denial prints the two-step remedy with the denied push's own arguments
- **kind:** req

The deny message tells the caller to run the standalone `git rev-parse --path-format=absolute --git-common-dir` first and read its output directly (never capture it into a variable).
It then prints the push command with `<checkout-root>/.claude/secrets/gitlab/<role>.pat` as a template for the caller to fill with that output's parent directory; `<role>.pat` is the resolved role's basename when known, a generic placeholder otherwise.
The trailing `push` arguments are reused verbatim from the denied invocation, and the helper path is the vendored `.claude/tooling/git-credential-agent.sh`; the remote host stays a `<host>[:<port>]` placeholder.

### TOOL-CRED-9 — A document that quotes a git push recipe inside a Bash heredoc trips the push guard, so documents are authored with the Edit tool
- **kind:** info

The guard recurses into heredoc bodies and cannot tell document text that quotes a push command from a real one; removing the recursion would let a real push hide in a heredoc.
This is an accepted false positive, like the guard family's blindness to shell-variable expansion. The fix lives in how a document is authored: with the `Edit`/`Write` tool, never a Bash heredoc; the deny message states this when the refused push sits in a heredoc body.

### TOOL-CRED-10 — The push guard has no PAT-ownership leg because no signal tells a dispatched role's identity while it runs
- **kind:** info

The removed leg required the named PAT file to be the acting role's `<role>.pat` (or `agent.pat`). It resolved the role from the last `[Claude Log | <Role>]` banner in an `assistant` transcript entry, but a dispatched sub-session's banner reaches the transcript only afterwards, in a `user`-type summary entry.
So the resolver succeeded confidently with the orchestrating Architect's banner and denied every correct push a dispatched role made.
A role-ownership leg is not to be re-added without a transcript signal that reflects the dispatched role's identity while it runs.

### TOOL-CRED-11 — A push-PAT ownership rule keyed on the pushed commits' identity is not sound and was not implemented
- **kind:** info

Measured on scratch repositories over 18 push shapes, the set computable from the command alone (`git rev-list <src> --not --remotes=<remote>`) gives a single correct identity or an empty set for new branches, upstream pushes, merges of a fetched default branch, empty fast-forwards, tags, explicit sources and the `HEAD:<task-branch>` form.
Only the committers were measured; what a hook would do with them is reasoning, and no hook was prototyped.
It breaks for mixed or foreign identities: commits by several roles, a human plus a role, `--all`/`--mirror`, a push to a URL with no tracking refs (over-counts), and a command that `cd`s or uses `-C` (unresolvable, would have to fail open).

### TOOL-CRED-12 — Such a rule would refuse the Architect's mandatory push of other roles' release-branch commits
- **kind:** info

On a protected release branch a dispatched role commits and returns without pushing; the Architect pushes commits whose committer is a role's identity with `architect.pat`. Requiring the PAT to match the commits' role refuses that push at every release, and the same shape appears when the Architect recovers a role's unpushed commits.
Rebased or amended commits make author and committer disagree (author coder, committer architect).

### TOOL-CRED-13 — Loosening the ownership rule cannot repair it, so the prose rule never to use another role's token stays
- **kind:** info

1. Exempting `architect.pat` removes the false refusal and also the main catch: a role pushing with the Architect's more privileged token would pass.
2. The signal is the commits' identity, not the pusher's: the Architect pushing with `coder.pat` the Coder's commits looks identical to the Coder pushing them. The rule could only detect "a role pushed its own commits with another role's token".
3. Keying on author instead of committer, or skipping unknown identities, each trades one false refusal for another hole.
Decision: `push-credential-guard.cjs` is unchanged and the workflow's one-line rule "never use another role's token" stays. A weakened variant (committers must match the PAT's role unless it is `architect.pat`) is possible but narrow; whether it is worth a hook is the Architect's and the user's call.
