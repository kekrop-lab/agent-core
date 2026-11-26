### TOOL-AUDIT-1 — A prohibition counts as enforced only when a named mechanism backs it, and a partial mechanism names its gap
- **kind:** info

The standard of evidence for auditing prose prohibitions against mechanisms: a row names a specific mechanism (file, matcher, refusal text or behaviour, read from the code) or says "no mechanism: load-bearing prose". "Surely a hook catches that" is never a row.
Where a mechanism covers only part of a prohibition, the row says so and names the gap: a partial mechanism presented as a full one is the failure the audit exists to prevent.
Verdicts: MECH (mechanism-enforced), PARTIAL (mechanism exists, gap named), NONE (load-bearing prose).

### TOOL-AUDIT-2 — The prohibition sweep reads each surface end to end and uses keywords only as a second-pass check
- **kind:** info

Surfaces swept: the workflow, the field notes, the report contract, the module lifecycle and every role skill. Each is read section by section in heading order, and every sentence that states a restriction, exclusivity or ban is extracted, then judged normative (binds an agent's action) or incidental (describes a tool).
The anchor words (`must not`, `never`, `only`, `exclusively`, `cannot`, `prohibited`, `refuses`, `sole`, `-only`) are a double-check: bare counts both over-generate (the great majority of hits are incidental) and under-generate (a ban such as "marking ready and merging are the Architect's actions alone" names no anchor word).
A restatement in several surfaces, such as the closing section shared by six role skills, is folded into one row.

### TOOL-AUDIT-3 — The sweep cannot see a restriction conveyed only through structure
- **kind:** info

A rule carried by a state-machine diagram, a table with no "must"/"never"/"only" wording or an example that implies it would not surface in a read for normative sentences. None of the swept surfaces was found to carry a prohibition in that shape (even where a graph like `TASK_GRAPH` exists, it lives in `policy.cjs`), but that is a limit of the method, not a claim that no such case can arise.

### TOOL-AUDIT-4 — Role and tracker authority is mostly mechanism-enforced, through the role matrix and the git and GitLab-CLI hooks
- **kind:** info
- **depends:** TOOL-HOOKS-5, TOOL-HOOKS-6, TOOL-HOOKS-8, TOOL-HOOKS-10, TOOL-HOOKS-12, TOOL-MCPENF-1

Enforced by `policy.cjs` default-deny (TOOL-MCPENF-1, -2): execution roles are read-only on the tracker apart from adding `handoff::done`; only the Architect creates Issues, Tasks and labels, changes `status::*`, closes, merges, tags and handles milestones; a transition off the declared graph is inadmissible.
Enforced by hooks: no `glab`, direct `curl`/`wget` to the host or secrets-path reference (TOOL-HOOKS-8, -9); no `--no-verify`, force push, remote repointing or credential on a git command line (TOOL-HOOKS-5, -6); no write to a vendored file (TOOL-HOOKS-10); no `Skill` mid-session role switch (TOOL-HOOKS-12).
Closing keywords are caught in layers: `commit-message-guard` (detector), `mr_create`/`mr_update` (detector), CI `closing-keyword-guard` (detector), `mr_merge` (boundary).
A post-hoc tag correction is stopped by `tag_create` refusing an existing tag and by the force-push leg (TOOL-HOOKS-6), which is not branch-specific.

### TOOL-AUDIT-5 — Resolution and sign-off authority follow from which tools a role has, not from instructions
- **kind:** info
- **depends:** TOOL-MCPENF-2

The Coder, DevOps and Tech-Writer cannot resolve a thread at all (`mr_thread_resolve` absent); Reviewer and QA resolve only their own threads, and add only their own approval label (TOOL-MCPENF-2, -3). No execution role can un-draft or merge an MR.
The Reviewer and Runner agent definitions grant no `Write` or `Edit` tool, so "read-only on the filesystem" and the Runner's "zero fix" policy hold at the harness tool-allowlist level; the Tech-Writer has `Edit` with no file-type or path restriction.

### TOOL-AUDIT-6 — Several git prohibitions are only partly covered or not covered by any mechanism
- **kind:** info
- **depends:** TOOL-HOOKS-3, TOOL-HOOKS-5, TOOL-HOOKS-15

`git config user.name/email` set is not denied as an invocation: it is caught only at the next commit-creating command by the repository-local identity leg (TOOL-HOOKS-3). `git remote set-url` and the `remote.<name>.url` set forms are denied (TOOL-HOOKS-5).
Not covered by any hook: `git branch -D` (the prose says `-d`), forcing `git worktree remove`, a manual `git worktree add` fallback, and switching branches or stashing in a shared working copy, since no hook can tell a dispatched role from the Architect (TOOL-HOOKS-15).
A role working only on its own Task's branch, and never reaching into another worktree through Read, Write or Edit, is likewise instruction-level discipline.

### TOOL-AUDIT-7 — Credential and secrets-path discipline is partly mechanism and partly load-bearing prose
- **kind:** info
- **depends:** TOOL-HOOKS-5, TOOL-HOOKS-8

Mechanism: a literal secrets path in any word of a command, including an assignment-only statement or an assignment value (TOOL-HOOKS-8), the token on a git command line (TOOL-HOOKS-5), `glab auth login`/`glab config set token` (blanket `glab` denial where `gitlab-fence` is armed, TOOL-HOOKS-8), cancelling or retrying pipelines only through MCP tools.
Prose only: which credential a call actually used (never reach for another role's or a stronger identity's token on a permission floor); a secrets directory held in a variable (`$SECRETS_DIR/<role>.pat`), which the fence's literal substring match cannot see; keeping `.claude/secrets/` out of `.worktreeinclude`, which has no validator.
A confirmed-dead MCP server is still not grounds for a hand-built `glab`/`curl` call: the fence is a static command-shape check, indifferent to server health.

### TOOL-AUDIT-8 — Tracker-discipline rules about timing and need are discretion, not mechanism
- **kind:** info
- **depends:** TOOL-MCPENF-6

No tool checks: when the Architect may touch `blocked` (the two named moments); that a close happens only after a human gate; that an MR which must never merge is actually closed (only who may close is enforced); that a follow-up label is needed or not invented; that an opaque `depends-on` token holds no comma (the schema bars free prose, not a comma).
Every other label mutation outside `blocked` is covered by TOOL-MCPENF-6. Who pushes to a protected release branch is enforced only where GitLab branch protection is configured. The push to a protected release branch is driven by `release_plan`, not by the Architect core.

### TOOL-AUDIT-9 — Content-quality and scope rules have no mechanism and cannot get one from a static check
- **kind:** info

Unenforced: a weakened, disabled or removed test (red-test protection, `@Disabled` parking), warnings in gate output (never auto-commit, never suppress), an invented gate command, a self-decided dispatch-time `model` override (`dispatch-guard.cjs` deliberately never inspects `model`), the shape of chat output, a suggested destructive action, a reworded review finding, and the Architect not writing production code.
Also unenforced because they would need a role-specific path fence nobody has built: the Coder, DevOps, QA and Tech-Writer production-code or business-logic isolation rules, and the cross-project filesystem and git boundary (no hook or hosting mechanism confines a session to one project's checkout).
### TOOL-AUDIT-10 — The module-lifecycle rules have almost no mechanical counterpart
- **kind:** info
- **depends:** TOOL-HOOKS-10, TOOL-MCPENF-9

Only the label-creation restriction applies: an execution role cannot create any label, and `label_create` refuses a `module::*` name where the project config declares `"noModules": true`.
Nothing checks that a module has an oracle before it is frozen, that no open Bucket-B item survives a freeze, that a reviewer does not re-report a ledger finding or promote a finding by rewording, or that new scope on a frozen module follows an explicit re-open before dispatch.
A local edit to the vendored file is blocked by TOOL-HOOKS-10 and caught by the drift job (TOOL-MCPENF-9); renumbering or removing a section is convention only.

### TOOL-AUDIT-11 — The unenforced prohibitions fall into three groups
- **kind:** info

(1) Content-quality judgments no static check can see: a weakened test, a suggested destructive action, a reworded finding, an invented gate command.
(2) Discretion about when an otherwise permitted mutation is appropriate: the timing of a `blocked` hand-clear, a freeze's entry criteria, which worktree state is safe to force.
(3) Workspace and file-scope boundaries that would need a role-specific path fence: business-logic isolation for DevOps, QA and Tech-Writer, and the cross-project filesystem boundary.
