### MCP-MR-1 — `mr_discussions` counts threads and cannot read `blocking_discussions_resolved`
- **kind:** req

It returns `{totalDiscussions, resolvableCount, unresolvedCount, resolvedCount}` from the discussions list and never fetches the MR resource, so it cannot read `blocking_discussions_resolved`, which reads true unless the project enforces all-discussions-resolved. The merge gate's thread leg counts the same way.

### MCP-MR-2 — `mr_thread_list` returns every thread with its id, notes and diff position
- **kind:** req

Each thread carries its id and, per note, author, createdAt, body, resolvable, resolved and position (`{newPath, newLine}` for a DiffNote, otherwise null), paginated to the end. It is the read half `mr_thread_reply` and `mr_thread_resolve` need for their `discussionId`, and the unresolved threads are the rework list.

### MCP-MR-3 — An anchored thread must come back as a `DiffNote`
- **kind:** req

`mr_thread_create` verifies that a note created with a diff position has type `DiffNote`.

### MCP-MR-4 — MR titles and descriptions are English-only and may not carry a closing keyword
- **kind:** req

`mr_create` and `mr_update` refuse a title or description carrying a letter of a non-Latin script (`checkEnglishOnly`, the same Unicode-script definition as the commit-message hook) and a closing keyword, and refuse a NUL byte. `mr_update` checks the final combined title and description, so the untouched field cannot dodge the check.

### MCP-MR-5 — `mr_update` verifies every field a call changes with one re-fetch
- **kind:** req

A combined title-and-description update compares both fields against the single re-fetched MR object, so neither is left unverified.

### MCP-MR-6 — `mr_merge` sends the MR's full 40-character sha and reports, but never performs, local branch cleanup
- **kind:** req

The merge endpoint needs an explicit full `sha`, which `mr_merge` reads off the MR itself. Source-branch removal on merge is a per-project setting that `mr_merge` reports; anything git-side (local branch cleanup) is out of its scope.

### MCP-MR-7 — `mr_merge` refuses a closing keyword in the MR title, description or any commit message
- **kind:** req

A closing keyword auto-closes through two independent channels (MR title/description, and every commit message in the range) and `mr_merge` checks both. It is the boundary; `commit-message-guard.cjs` at commit time and `tooling/closing-keyword-guard.sh` in CI are detectors.

### MCP-MR-8 — `mr_merge` waits on a running or delayed head pipeline and on running declared barrier jobs within one call-wide budget
- **kind:** req

A head pipeline genuinely `running` or `delayed` (`scheduled`, `waiting_for_resource`) is waited on, never refused on sight, and so is the declared-barrier-jobs leg's "still running" bucket. Both share the poll loop in `tools/lib/pipeline-poll.cjs`. A caller merging repeat-calls `mr_merge` between attempts.

### MCP-MR-9 — `mr_merge` refuses at once on a pipeline that is manual or blocked, naming the blocking jobs
- **kind:** req

A head pipeline in the `awaiting-action` group (`manual`, `blocked`) is never waited on, because it will not move on its own. The refusal carries the distinct rule `pipeline-awaiting-action` and names the blocking job(s).

### MCP-MR-10 — `mr_merge` refuses a source branch that does not contain the target branch's current tip
- **kind:** req

Rule `branch-currency`, read through the repository branches and compare endpoints: a stale branch refuses naming both SHAs and the fix (merge the target into the source branch, wait for the new pipeline, call `mr_merge` again). It runs before any barrier job is played and before un-drafting. An API failure refuses rather than passes, and no config switch skips it; on a host with merged-results pipelines it simply passes.

### MCP-MR-11 — With `barrier.jobs` declared, `mr_merge` plays an unplayed barrier job and posts a thread naming a failed one
- **kind:** req

Each named job's own status in the head pipeline is checked before merging (see MCP-CONF-8). The mechanics are in the header of `tools/mr-merge.cjs`.

### MCP-MR-12 — `mr_merge_checks` is a read-only dry run of the same gate that reports pass, fail or not-applicable for every leg
- **kind:** req

A read tool sharing the decision logic of `mr_merge` through `tools/lib/merge-gate.cjs`. It evaluates MR state, head pipeline, declared barrier jobs, approval and `qa::passed`, the `review::not-applicable` diff check, the chore verdict leg (MCP-MR-22), unresolved threads (counted) and closing keywords, each reported separately instead of refusing on the first failure. It never merges, un-drafts, labels, plays a job or posts a thread; an unplayed barrier job is reported as such.

### MCP-MR-13 — `mr_merge_checks` never waits for a pipeline
- **kind:** req

A non-terminal head pipeline is reported as a failed leg immediately, using the non-waiting siblings of the pipeline-status and barrier-jobs legs, because a read-only call that blocked would no longer be a dry run. When the pipeline sits in the `awaiting-action` group it makes one extra non-mutating jobs-list read, so it reports the same `pipeline-awaiting-action` rule and blocking jobs `mr_merge` would refuse on.

### MCP-MR-14 — GitLab's own mergeability checks appear verbatim in a separate `host` section
- **kind:** req

`MergeRequest.mergeabilityChecks` (GraphQL, UPPER_SNAKE_CASE identifiers, statuses `SUCCESS`, `CHECKING`, `FAILED`, `INACTIVE`, `WARNING`) is rendered as received in `host`, never merged into the project's own `legs` list.

### MCP-MR-15 — The six doc-first legs are not-applicable unless the project config exists at the MR head
- **kind:** req

`doc-first-branch`, `doc-first-code-needs-docs`, `doc-first-facts-first`, `doc-first-author`, `doc-first-req-coverage` and `doc-first-bug-evidence` are evaluated by both merge tools through `evaluateDocFirstLegs` in `tools/lib/doc-first-gate.cjs` and are all `not-applicable` unless `.claude/docs-facts.json` exists at the MR head. A config read that fails other than with a 404 fails closed as `doc-first-inputs`. The contract is `stack/docs/docs-facts.md` sections 15.5 and 15.6.

### MCP-MR-16 — The doc-first gate takes the Task kind from the source branch's Task and refuses an undeclared branch
- **kind:** req

The kind is the `kind::` label of the Task named by a `task/<iid>-...` source branch. A declared non-task branch (`validateBranchName`'s release, re-vendor and `naming["extra-branches"]` set) gets the author check only; a branch outside the declared set, or a Task with no resolvable `kind::`, is refused.

### MCP-MR-17 — The doc-first author check reads the Tech-Writer's commit email from the project config, never a hardcoded value
- **kind:** req

The email is `roles["tech-writer"].email`. When it is absent while a fact-file commit exists, the gate refuses naming that key.

### MCP-MR-18 — `mr_close` closes an MR that must never be merged, in one request
- **kind:** req

For a superseded, abandoned or mistakenly opened MR. It refuses naming whether the MR is already merged or already closed, and never reopens.

### MCP-MR-19 — `mr_label_verify` adds one sign-off label to an MR and never removes a label
- **kind:** req

It adds a single `review::approved`, `qa::passed` or `review::no-behaviour-change` label; `action` must be the literal `"add"`, otherwise it is refused before any network call. Who may add which label is narrowed per role by `narrowApprovalLabelOnly` in `policy.cjs`. The sign-off labels live on the MR, never on the Task.
It sends `PUT .../merge_requests/:iid` with `add_labels` and no verify block; a label name is not free text, so the corruption class verification guards does not apply.

### MCP-MR-20 — The comment tools cover notes and discussion threads on work items and MRs
- **kind:** info

`comment_post`, `comment_update` and `comments_list` handle notes; `mr_thread_create`, `mr_thread_reply` and `mr_thread_resolve` handle MR discussion threads.

### MCP-MR-21 — `branch_create` validates the branch name pattern only, never that the task iid names a real Task
- **kind:** info

The branch tools are `branch_create`, `branch_get`, `branch_delete` and `branch_compare`. `branch_create` accepts the task-branch pattern `task/<iid>-<slug>`, the release-branch pattern and the other declared branch names, and does not look the iid up.

### MCP-MR-22 — A chore Task's task branch is refused without the `review::no-behaviour-change` label
- **kind:** req
- **depends:** MCP-MR-12, MCP-MR-16

Both `mr_merge` and `mr_merge_checks` evaluate a leg under the rule `chore-no-behaviour-change`, through `tools/lib/merge-gate.cjs`. When the leg applies and the MR carries no `review::no-behaviour-change` label, `mr_merge` refuses naming the rule, and `mr_merge_checks` reports it failed. With the label the leg passes. The leg is independent of the approval leg: `review::approved` does not satisfy it, and the label does not satisfy `review::approved`.

### MCP-MR-23 — The chore verdict leg is not-applicable outside a chore task branch with a Reviewer in a docs-layer project
- **kind:** req
- **depends:** MCP-MR-15, MCP-MR-16, MCP-MR-22

The leg is `not-applicable`, never `pass`, for each of: a task branch whose Task is `kind::feature` or `kind::bug`; a declared non-task branch (release, re-vendor, `naming["extra-branches"]`); a project without `.claude/docs-facts.json` at the MR head; an MR whose review is waived by `review::not-applicable` (the label is present and `review::approved` is not), because the `not-applicable-diff` leg already proves mechanically that the diff changes no executable logic, and nobody, the Architect included, sets the verdict label for it. The layer is detected exactly as for the doc-first legs. Where the Task kind cannot be resolved the doc-first legs already refuse, and this leg adds no second refusal.

### MCP-MR-24 — The `review::no-behaviour-change` label lives on the MR with the same lifetime as `review::approved`
- **kind:** req
- **depends:** MCP-MR-19, MCP-MR-22

It is a Reviewer sign-off label added to the MR with `mr_label_verify`, never to the Task, and no tool removes it. A new push does not clear it, exactly as it does not clear `review::approved`; no leg compares it to the head commit. The label is part of the vocabulary `labels_ensure` creates, so it exists in every project that has the label vocabulary.

### MCP-MR-25 — The executed-test-count leg refuses a head pipeline that ran fewer tests than the target branch, unless the MR description declares the removal
- **kind:** req

In `mr_merge` and in its dry run `mr_merge_checks`, the `test-count` leg compares `total.count` of the MR head pipeline's test report summary with that of the latest successful pipeline on the target branch, looked up with `ref=<target_branch>` and `status=success`. Fewer tests with no declaration is refused with rule `test-count` naming both counts, and the dry run reports it as fail. Equal or more passes and both counts are stated.
A description line beginning `Tests-removed:` with a non-empty reason declares a deliberate removal: the leg passes and the dry run reports the `declaredReason`. The key is case-insensitive and a CRLF description works; an empty reason, a mid-line mention and a different key are not declarations.

### MCP-MR-26 — A test count that cannot be measured never blocks a merge
- **kind:** req

The `test-count` leg is `not-applicable` with a `test count not measurable` reason, and the merge proceeds, when the MR side or the target side has no report (GitLab answers a count of 0, never an error, for a pipeline that uploaded none), when the `test_report_summary` request fails with 404, when the target branch has no successful pipeline, or when listing that branch's pipelines fails.
In the dry run a head pipeline that is still running is also not measurable: its report is not final, so it is never compared.
