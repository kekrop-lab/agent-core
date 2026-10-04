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

A read tool sharing the decision logic of `mr_merge` through `tools/lib/merge-gate.cjs`. It evaluates MR state, head pipeline, declared barrier jobs, approval and `qa::passed`, the `review::not-applicable` diff check, unresolved threads (counted) and closing keywords, each reported separately instead of refusing on the first failure. It never merges, un-drafts, labels, plays a job or posts a thread; an unplayed barrier job is reported as such.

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

It adds a single `review::approved` or `qa::passed` label; `action` must be the literal `"add"`, otherwise it is refused before any network call. Who may add which label is narrowed per role by `narrowApprovalLabelOnly` in `policy.cjs`. The sign-off labels live on the MR, never on the Task.
It sends `PUT .../merge_requests/:iid` with `add_labels` and no verify block; a label name is not free text, so the corruption class verification guards does not apply.

### MCP-MR-20 — The comment tools cover notes and discussion threads on work items and MRs
- **kind:** info

`comment_post`, `comment_update` and `comments_list` handle notes; `mr_thread_create`, `mr_thread_reply` and `mr_thread_resolve` handle MR discussion threads.

### MCP-MR-21 — `branch_create` validates the branch name pattern only, never that the task iid names a real Task
- **kind:** info

The branch tools are `branch_create`, `branch_get`, `branch_delete` and `branch_compare`. `branch_create` accepts the task-branch pattern `task/<iid>-<slug>`, the release-branch pattern and the other declared branch names, and does not look the iid up.
