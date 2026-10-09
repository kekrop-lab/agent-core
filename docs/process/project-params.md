### PROC-PARAMS-1 — The kind::constraint, status::closed and status::in-progress labels were deleted despite anonymizing their history
- **kind:** info
- **depends:** PROC-WF-3

Deleting a label anonymizes `resource_label_events` rather than erasing it: every surviving row that named one of the three now reads `label: null` (PROC-WF-3).
The cost was accepted deliberately, in exchange for a vocabulary that no longer carries a kind the vendored model dropped or contradicts it with a terminal label of its own.

### PROC-PARAMS-2 — CI job facts are declared fields that a script compares with .gitlab-ci.yml, never prose claims
- **kind:** info

Prose about jobs drifted repeatedly: nine stale image and install claims were found once, and a syntax-heuristic classifier built to replace the prose was bypassed and re-patched twice more.
The ruling: a document that is checked mechanically must not be prose in an arbitrary style but checkable facts. `scripts/check-ci-params-drift.cjs` therefore parses only the declared `ci-job-facts` fields and compares them field by field with what `.gitlab-ci.yml` says.

### PROC-PARAMS-3 — Every read-or-compute-only CI job is interruptible so that a superseded pipeline is cancelled
- **kind:** info

`auto_cancel_pending_pipelines` was already enabled, yet superseded pipelines ran to completion and held runner slots: GitLab cancels a still-running pipeline only when every one of its jobs is `interruptible: true`, and the default is `false`.
The flag is drawn by consequence, not stage name: on every read or compute-only job, never on a job that writes externally (`publish-release`, `publish-maven-parent`, `sync-instructions`), since an aborted mid-write leaves state half-done.

### PROC-PARAMS-4 — A script that calls the GitLab API directly declares where it reaches, with what credential and why no MCP tool covers it
- **kind:** info

A direct API call from `tooling/` or `scripts/` is an invisible bypass of the MCP-only channel every role is fenced into; several missing tools surfaced only at a release cut, long after a script relied on their absence.
Every root-level `tooling/*.sh` and `tooling/*.cjs` carries a `Classified <bucket>` marker saying who may run it. The API-reaching subset adds a second declaration (WHERE, WITH WHAT CREDENTIAL, WHY NO TOOL), derived from those same headers, in the `script-api-facts` block checked by `scripts/check-script-api-facts-drift.cjs`.

### PROC-PARAMS-5 — The set of API-reaching scripts is found by a mechanical sweep of the real tree, not from prose
- **kind:** info

The sweep signals are the literal `api/v4`, `PRIVATE-TOKEN`, `https?.request(` and `fetch(`, deliberately narrower than a bare `curl` grep.
A prose summary rounded off a script that was described as a pure local processor but carried a live mode with the same `architect.pat` or `agent.pat` credential resolution; only the sweep found it.

### PROC-PARAMS-6 — A script is declared no-tool-possible for a structural reason and no-tool-yet only while an MCP tool is missing
- **kind:** info

Structural reasons: a CI-only context with no MCP server reachable, a different GitLab project than the server is pinned to (the public-mirror calls of `scripts/publish-release.sh`), or a standalone CLI that deliberately shares one code path between its CI and manual legs.
A `no-tool-yet` row is a real open debt until the tool lands; a script keeping its own call after a tool appears is not wrong when it adds classification or exit-code behaviour no tool call reproduces.

### PROC-PARAMS-7 — Commit-message closing keywords are denied by a PreToolUse hook on Bash, not by an MCP tool or a role-text step
- **kind:** info

`git` is deliberately outside `tooling/mcp-gitlab/`, so an MCP tool would have to widen the fence carve-out or duplicate `git commit`'s semantics. A prose step in the role text failed four times, because a role composing a commit body writes "fixes #N" without hesitation.
A hook intercepts the actual tool call mechanically. `tooling/hooks/commit-message-guard.cjs` reuses `shell-tokenize.cjs` and `command-resolve.cjs` for parsing and `closing-keywords.cjs` for the keyword rule, never a second hand-copied vocabulary.

### PROC-PARAMS-8 — A commit message is scanned raw, so it cannot quote a closing keyword even as an example
- **kind:** info

GitLab parses closing references of a commit message as raw text, never through a Markdown renderer: a backtick-quoted `Fixes #1` closed the issue anyway, so no masking of quoted spans is applied.
The refusal text states the two safe spellings: split the keyword, or reference the item as a plain `#N` with no keyword immediately before it.

### PROC-PARAMS-9 — The commit-message guard fails closed when its parsing modules cannot load and leaves named shapes to the two after-commit legs
- **kind:** info

Deleting or corrupting `command-resolve.cjs` once disabled the whole hook silently. It now denies any command whose raw text contains the word `commit`, and `gitlab-fence.cjs` denies the entire command, each deciding independently.
The shapes it cannot see (reused or edited messages, an interactive editor, a `-F` file created in the same command, unrecognized process launchers, runtime-substituted arguments) are listed in the hook's own header and are covered by `mr_merge` over the whole commit range and the CI job `closing-keyword-guard`.

### PROC-PARAMS-10 — Commit identity is enforced by a PreToolUse hook that prevents, not by a CI job that reports
- **kind:** info

A CI job over the merged range only reports after the commit exists on a pushed branch, and a spoiled attribution is repairable only by a force-push that the release checklist does not authorize.
`tooling/hooks/commit-identity-guard.cjs` intercepts every commit-creating git verb (`commit`, `commit-tree`, `merge`, `pull`, `cherry-pick`, `revert`, `rebase`, `am`) before it runs. Forms that provably create no commit stay allowed; anything not listed as such fails closed.

### PROC-PARAMS-11 — The identity guard requires all four GIT_AUTHOR and GIT_COMMITTER variables inline as a pair recorded together in the identities table
- **kind:** info

The variables must be set in the same command string (an earlier `export` or a prefix on the segment, the prefix winning), and name plus email must come from one row of the role table in `.claude/project_params.md#agent-identities`, never a name from one row and an email from another.
The table is re-read live at check time, so the hook carries no literal username or email.

### PROC-PARAMS-12 — The identity guard fails open on a missing module or an unreadable identities table, deliberately
- **kind:** info

Unlike the commit-message guard, whose fail-closed leg was earned by a live Reviewer measurement, no bypass through this hook has been measured, and fail-open is the family default (`glab-identity.cjs`, `bash-host-guard.cjs`): a guard that blocks every commit over its own missing dependency is worse than the defect it reduces.
A table that is missing, unparsable or still placeholders is a data-source failure and also allows. Accepted gap: an identity variable passed as an argument of a wrapper (`env GIT_AUTHOR_NAME=x git commit`) is not captured. Revisit if a rework round measures a live bypass.

### PROC-PARAMS-13 — The two GitLab fences arm only where their MCP replacement is present
- **kind:** info

Unlike the other hooks, which are wired unconditionally, `gitlab-fence.cjs` and `gitlab-secrets-file-fence.cjs` have no replacement beyond the separately adopted `tooling/mcp-gitlab/` server, so arming them without it would deny operations with nothing in reach to do them.
`bootstrap.sh` therefore wires them only when a committed `.mcp.json` at git HEAD names a determinable GitLab host, through the same `discoverGitlabHostResult()` the fence itself uses. Otherwise they stay unwired or are disarmed, the direction that never leaves a consumer denied with no replacement. This repository is such a consumer and is armed.

### PROC-PARAMS-14 — Pre-approval of the role MCP servers is specified by the registration facts
- **kind:** info
- **depends:** MCP-REG-11, MCP-REG-12, MCP-REG-13, MCP-REG-14

The decision was made after a dispatched sub-session found every `mcp-gitlab-*` server pending approval. The mechanism, its gating, the trust step that no file can perform and the worktree behaviour are MCP-REG-11 to MCP-REG-14; nothing about it is restated here.

### PROC-PARAMS-15 — Protecting chore/release-v* is kept and exposes every protected CI/CD variable to that pipeline
- **kind:** info

Every job of a pipeline on a protected ref sees every protected variable, `PUBLIC_PUBLISH_TOKEN` included; before the protection only `master` and `v*` tags reached them. The cost was accepted deliberately.
Lowering the protection was not an option: the exposure comes from the ref being protected, not from who may push to it.

### PROC-PARAMS-16 — The Architect pushes the release branch, and a dispatched role commits and returns
- **kind:** info
- **depends:** PROC-PARAMS-15

The alternative, lowering `push_access_level` to Developer so that every execution identity could push the release branch, was rejected: it would change nothing about the variable exposure of PROC-PARAMS-15, and it is a live, Owner-only, separately authorized settings mutation.
The chosen route is documentation only: the Architect's Owner (50) level clears the Maintainer (40) bar.
