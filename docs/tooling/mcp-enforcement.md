### TOOL-MCPENF-1 — The MCP server denies by default: an execution role may call only reads plus the tools its own matrix entry lists
- **kind:** info

`policy.cjs`'s `ROLE_TOOL_MATRIX` and `checkToolPermission` refuse any tool absent from a role's entry, so a tool added later cannot silently widen a role's authority. Only the Architect has blanket access (`FULL_ACCESS_ROLES = ['architect']`).
No execution role's entry carries the tracker-mutating tools (`work_item_create`/`work_item_update`, `label_*`, `labels_ensure`, `status_transition`, `handoff_accept`, `item_*`, `mr_merge`, `mr_close`, `tag_*`, `release_*`, `milestone_*`, `variable_*`, `sibling_issue_create`).
The detailed tool contracts are the MCP area's subject; this fact records which mechanism enforces the role prohibitions.

### TOOL-MCPENF-2 — Each execution role's matrix entry grants a fixed small set of tools, with narrowing where methodology narrows
- **kind:** info

Coder, DevOps and Tech-Writer: reads, `handoff_signal`, `mr_create`/`mr_update` (narrowed to Draft, `narrowMrDraftOnly`) and `mr_thread_reply`. They have no `mr_thread_resolve` and no `mr_label_verify`: the tool is absent, not narrowed.
Reviewer and QA: reads, `handoff_signal`, `mr_thread_create`, `mr_thread_reply`, `mr_thread_resolve` (own threads only) and `mr_label_verify` (add-only, and only the role's own labels: Reviewer `review::approved`, `review::no-behaviour-change` and `review::bug-confirmed`, QA `qa::passed`). Runner: reads only, with no `handoff_signal` because it has no stage of its own.
`handoff_signal` has no narrowing: "own Task only" is deliberately unenforced, as the tool's own description says.

### TOOL-MCPENF-3 — A thread is resolved only by its own author, decided from GitLab and never from the call's arguments
- **kind:** info

`narrowResolveOwnThreadOnly` reads `context.threadAuthorRole`, which `server.cjs` resolves live before the permission check: it compares the thread's real author with the identity `GET /user` returns for the PAT in use, so no caller-supplied claim is in the chain and no username-to-role table is needed.
A missing `mrIid`/`discussionId`, an unknown discussion or any lookup failure leaves the context empty and the call is refused: the lookup fails closed.

### TOOL-MCPENF-4 — mr_create always makes a Draft and mr_update never changes an MR's draft state
- **kind:** info

`mr_create` creates the MR as a Draft whatever the `draft` argument or the title says, and refuses a closing keyword or a non-Latin letter in the final title or description; if GitLab does not report the result as a draft it refuses to report success.
`mr_update` keeps the state it read before writing: a draft stays a draft (a changed title keeps the `Draft:`/`WIP:` prefix), a non-draft stays non-draft (the title is sent as given).
So no execution-role tool path can un-draft an MR; the un-draft and merge action belongs to `mr_merge`.

### TOOL-MCPENF-5 — mr_merge is Architect-only and checks every leg in one call, un-drafting only after all pass
- **kind:** info
- **depends:** MCP-MR-38, MCP-LOOK-4

Legs, in a fixed order with the first failure refusing before any mutation: state, the covered pipelines (the head pipeline and the latest branch pipeline, only of the MR head sha, MCP-MR-38; a running or delayed pipeline, or none yet for the head sha, is waited on, a manual or blocked one refuses immediately with `pipeline-awaiting-action`), branch currency, declared barrier jobs, approval labels, with `stack/ui` selected the baseline look-accepted leg (MCP-LOOK-4), zero unresolved threads counted from the discussions (never `blocking_discussions_resolved`), no closing keyword in the title, description or any commit in range, and an explicit full 40-character `sha` read from the MR.
Un-drafting happens inside the same call, after the other legs passed. `mr_merge_checks` is its read-only dry run.

### TOOL-MCPENF-6 — The structural label families are refused outside their own coupled tools
- **kind:** info

`label_add`, `label_remove`, `work_item_create` and `work_item_update` refuse the families `status::`, `issue::`, `kind::`, `repo::`, `blocked`, `handoff::`, `review::`, `qa::` and `follow-up` up front; only `status_transition`, `handoff_accept`, `handoff_signal`, `item_block`/`item_unblock` and `park_answer` touch them, each as a narrow coupled operation.
`label_create` refuses a structural name and a `module::*` name where the project config declares `"noModules": true`. `labels_ensure` takes no target iid, so it cannot change an item's labels by construction.
`validateLabelSet` enforces exactly one `status::`, `repo::` and `kind::` label on a full label set; `validateStatusTransition` with `TASK_GRAPH`/`ISSUE_GRAPH` refuses a move off the declared edges, and the remove-old plus add-new is one coupled request.

### TOOL-MCPENF-7 — The report tools refuse a caller-supplied dispatch window, an omitted mined-field answer and an outcome with commits
- **kind:** info

`report_append_dispatch` and `report_patch_dispatch` stamp `started`/`ended` from the server's clock and refuse a caller-supplied value. `report_finalize` refuses an omitted or empty `fields`, validates every mined field against the JSON Schema (a prose value in place of a structured one is refused), and accepts an `outcome` only when this call's `code.commits` is exactly 0.
`tag_create` refuses an existing tag and never moves one. Report behaviour is specified by the report area's facts.

### TOOL-MCPENF-8 — The server is pinned to one project and sibling_issue_create and the opt-in group-level tools are the only cross-project writes
- **kind:** info

`MCP_GITLAB_PROJECT_ID` is read once at process start (`requireEnv`, a positive integer) and is never re-read or accepted as a per-call argument, so every REST and GraphQL call is scoped to that one project for the server's lifetime.
With `gitlab-fence.cjs` denying `glab`, `curl` and `wget`, no cross-project tracker mutation is possible except `sibling_issue_create`, which takes an explicit `targetPath`, and the group-level tools of the second exception (the next fact), which act on an ancestor group only and only where `groupWrites` is on. A file edit, commit, branch, push or MR in another project's repository is not confined by any mechanism.

### TOOL-MCPENF-9 — The instructions-drift job reports a vendored file whose bytes differ from the manifest and is blind outside .claude
- **kind:** info
- **depends:** TOOL-ROOT-15

`tooling/instructions-drift.sh` runs `sha256sum -c --strict` over every file `.claude/instructions.yml` lists plus a `git ls-files`-driven completeness check and the comparison of `.claude/project-layout.json` with the manifest line `# app-root:` (TOOL-ROOT-15); it reports and never mutates.
It is a merge gate only insofar as the project's pipeline-success merge setting is on. Its scope is exactly `.claude/`: it says nothing about `core/`, `stack/`, `tooling/`, `tests/`, `docs/`, `README.md` or `bootstrap.sh`.

### TOOL-MCPENF-10 — The gating CI jobs are detectors or regression tests, and branch protection is a platform mechanism outside this repository
- **kind:** info

`closing-keyword-guard` is a detector for the closing-keyword property (`mr_merge` is the boundary). `check-task-numbers` enforces that vendored `*.md` under `core/`, `stack/` and `tooling/` carry no task-number reference. `check-hooks-wired` verifies every shipped hook file is wired in the vendored `settings.json`: a meta-check on the hooks' deployment, not a prohibition of its own.
Each `*-test` job is a regression test of one mechanism above, not an enforcement mechanism over ordinary work.
GitLab branch protection and a PAT scoped below Maintainer are real where a project configures them, but are not code this repository ships or this tree can verify.

### TOOL-MCPENF-11 — The Architect has a second cross-project exception: the group-level tools on ancestor groups of the pinned project
- **kind:** req

Where the config key `groupWrites` is `true`, the Architect's `group_variable_*` tools act on a group that is the parent or a higher ancestor of the pinned project's `projectPath`, and on no other group. The server's instruction text and the Architect's rule "outside this project read-only" both name this exception next to `sibling_issue_create`. Where `groupWrites` is absent or `false`, the exception does not exist.
