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

### MCP-MR-8 — `mr_merge` waits on a running or delayed covered pipeline and on running declared barrier jobs within one call-wide budget
- **kind:** req
- **depends:** MCP-MR-38, MCP-MR-47

A covered pipeline (MCP-MR-38: the head pipeline or the latest branch pipeline, of the MR head sha) genuinely `running` or `delayed` (`scheduled`, `waiting_for_resource`) is waited on, never refused on sight, and so is the declared-barrier-jobs leg's "still running" bucket. So is the absence of any covered pipeline for a just-pushed head, only within a bounded grace period (MCP-MR-47): `mr_merge` waits for one to appear within the same budget, and when none appears before the budget ends it refuses with a retryable outcome naming the head sha that has no pipeline, without calling the GitLab merge API. Both share the poll loop in `tools/lib/pipeline-poll.cjs`. A caller merging repeat-calls `mr_merge` between attempts.

### MCP-MR-9 — `mr_merge` refuses at once on a pipeline that is manual or blocked, naming the blocking jobs
- **kind:** req
- **depends:** MCP-MR-38

A covered pipeline (MCP-MR-38) in the `awaiting-action` group (`manual`, `blocked`) is never waited on, because it will not move on its own. The refusal carries the distinct rule `pipeline-awaiting-action` and names the blocking job(s).

### MCP-MR-10 — `mr_merge` refuses a source branch that does not contain the target branch's current tip
- **kind:** req

Rule `branch-currency`, read through the repository branches and compare endpoints: a stale branch refuses naming both SHAs and the fix (merge the target into the source branch, wait for the new pipeline, call `mr_merge` again). It runs before any barrier job is played and before un-drafting. An API failure refuses rather than passes, and no config switch skips it; on a host with merged-results pipelines it simply passes.

### MCP-MR-11 — With `barrier.jobs` declared, `mr_merge` plays an unplayed barrier job and posts a thread naming a failed one
- **kind:** req
- **depends:** MCP-CONF-8

Each named job's own status in the covered pipelines is checked before merging (see MCP-CONF-8). The mechanics are in the header of `tools/mr-merge.cjs`.

### MCP-MR-12 — `mr_merge_checks` is a read-only dry run of the same gate that reports pass, fail or not-applicable for every leg
- **kind:** req
- **depends:** MCP-LOOK-4, MCP-MR-15, MCP-MR-22, MCP-MR-29, MCP-MR-38

A read tool sharing the decision logic of `mr_merge` through `tools/lib/merge-gate.cjs`. It evaluates MR state, the covered pipelines (MCP-MR-38), declared barrier jobs, approval and `qa::passed`, the `review::not-applicable` diff check, the doc-first legs (MCP-MR-15), the chore verdict leg (MCP-MR-22), the bug verdict leg (MCP-MR-29), with `stack/ui` selected the baseline look-accepted leg (MCP-LOOK-4), unresolved threads (counted) and closing keywords, each reported separately instead of refusing on the first failure. It never merges, un-drafts, labels, plays a job or posts a thread; an unplayed barrier job is reported as such.

### MCP-MR-13 — `mr_merge_checks` never waits for a pipeline
- **kind:** req
- **depends:** MCP-MR-38

A non-terminal covered pipeline (MCP-MR-38) is reported as a failed leg immediately, using the non-waiting siblings of the pipeline-status and barrier-jobs legs, because a read-only call that blocked would no longer be a dry run. When the pipeline sits in the `awaiting-action` group it makes one extra non-mutating jobs-list read, so it reports the same `pipeline-awaiting-action` rule and blocking jobs `mr_merge` would refuse on.

### MCP-MR-14 — GitLab's own mergeability checks appear verbatim in a separate `host` section
- **kind:** req

`MergeRequest.mergeabilityChecks` (GraphQL, UPPER_SNAKE_CASE identifiers, statuses `SUCCESS`, `CHECKING`, `FAILED`, `INACTIVE`, `WARNING`) is rendered as received in `host`, never merged into the project's own `legs` list.

### MCP-MR-15 — The ten doc-first legs are not-applicable unless the project config exists at the MR base or the MR head
- **kind:** req
- **depends:** MCP-MR-43

`doc-first-branch`, `doc-first-code-needs-docs`, `doc-first-facts-first`, `doc-first-author`, `doc-first-req-coverage`, `doc-first-bug-evidence`, `doc-first-bug-facts-kept`, `doc-first-existing-facts-kept`, `doc-first-change-facts` and `doc-first-feature-adds-fact` are evaluated by both merge tools through `evaluateDocFirstLegs` in `tools/lib/doc-first-gate.cjs` and are all `not-applicable` unless `.claude/docs-facts.json` exists at the MR base or the MR head (MCP-MR-43). A config read that fails other than with a 404 fails closed as `doc-first-inputs`. The contract is `stack/docs/docs-facts.md` sections 15.5 and 15.6.

### MCP-MR-16 — The doc-first gate takes the Task kind from the source branch's Task and refuses an undeclared branch
- **kind:** req
- **depends:** VEN-KIND-4, VEN-KIND-9

The kind is the `kind::` label of the Task named by a `task/<iid>-...` source branch, read at merge time. A declared non-task branch (`validateBranchName`'s release, re-vendor and `naming["extra-branches"]` set) gets the author check only; a branch outside the declared set, or a Task with no resolvable `kind::` (none, several, or one outside the accepted set of VEN-KIND-9), is refused. A layer kind selects the legs of the core kind it follows (VEN-KIND-4), except `chore-no-behaviour-change`, which only the label `kind::chore` itself selects.
The kind selects the doc-first legs (the numbers are the checks of `stack/docs/docs-facts.md` 15.5):
- feature: checks 1-4, 10 (`doc-first-change-facts`) and 12 (`doc-first-feature-adds-fact`);
- change: checks 1-4 and 10 (`doc-first-change-facts`);
- bug: checks 2-5, 8 (`bug-confirmed`) and 11 (`doc-first-bug-facts-kept`);
- chore: checks 3, 4, 7 (`chore-no-behaviour-change`) and 9 (`doc-first-existing-facts-kept`).

### MCP-MR-17 — The doc-first author check reads the Tech-Writer's commit email from the project config, never a hardcoded value
- **kind:** req
- **depends:** REQ-ANL-16

The email is `roles["tech-writer"].email`, read at check time from the project config file at the tip of the MR's target branch, never from the config the server loaded at start. Only when `.claude/docs-facts.json` is absent at the target-branch tip (the MR introduces the docs layer) is it read from the project config at the MR head. When the target branch has the docs layer, the MR head's config is never consulted, so an MR cannot name its own author as the Tech-Writer. A target-branch config that cannot be read other than with a 404, or does not parse, fails closed as `doc-first-inputs`.
When the email is absent in the chosen source while a fact-file commit exists, the gate refuses naming that key.
A commit that touches only files of a selected requirements package is judged by REQ-ANL-16 instead.

### MCP-MR-18 — `mr_close` closes an MR that must never be merged, in one request
- **kind:** req

For a superseded, abandoned or mistakenly opened MR. It refuses naming whether the MR is already merged or already closed, and never reopens.

### MCP-MR-19 — `mr_label_verify` adds one sign-off label to an MR and never removes a label
- **kind:** req

It adds a single `review::approved`, `qa::passed`, `review::no-behaviour-change` or `review::bug-confirmed` label; `action` must be the literal `"add"`, otherwise it is refused before any network call. Who may add which label is narrowed per role by `narrowApprovalLabelOnly` in `policy.cjs`. The sign-off labels live on the MR, never on the Task.
It sends `PUT .../merge_requests/:iid` with `add_labels` and no verify block; a label name is not free text, so the corruption class verification guards does not apply.

### MCP-MR-20 — The comment tools cover notes and discussion threads on work items and MRs
- **kind:** info

`comment_post`, `comment_update` and `comments_list` handle notes; `mr_thread_create`, `mr_thread_reply` and `mr_thread_resolve` handle MR discussion threads.

### MCP-MR-21 — `branch_create` validates the branch name pattern only, never that the task iid names a real Task
- **kind:** info

The branch tools are `branch_create`, `branch_get`, `branch_delete` and `branch_compare`. `branch_create` accepts the task-branch pattern `task/<iid>-<slug>`, the release-branch pattern and the other declared branch names, and does not look the iid up.

### MCP-MR-22 — A `kind::chore` Task's task branch is refused without the `review::no-behaviour-change` label
- **kind:** req
- **depends:** MCP-MR-12, MCP-MR-16, VEN-KIND-4

Both `mr_merge` and `mr_merge_checks` evaluate a leg under the rule `chore-no-behaviour-change`, through `tools/lib/merge-gate.cjs`. The leg applies only when the Task's own label is `kind::chore`, not to a layer kind that follows `chore` (VEN-KIND-4). When the leg applies and the MR carries no `review::no-behaviour-change` label, `mr_merge` refuses naming the rule, and `mr_merge_checks` reports it failed. With the label the leg passes. The leg is independent of the approval leg: `review::approved` does not satisfy it, and the label does not satisfy `review::approved`.

### MCP-MR-23 — The chore verdict leg is not-applicable outside a `kind::chore` task branch with a Reviewer in a docs-layer project
- **kind:** req
- **depends:** MCP-MR-15, MCP-MR-16, MCP-MR-22

The leg is `not-applicable`, never `pass`, for each of: a task branch whose Task is `kind::feature`, `kind::bug`, `kind::change` or a layer kind, one that follows `chore` included; a declared non-task branch (release, re-vendor, `naming["extra-branches"]`); a project with `.claude/docs-facts.json` at neither the MR base nor the MR head; an MR whose review is waived by `review::not-applicable` (the label is present and `review::approved` is not), because the `not-applicable-diff` leg already proves mechanically that the diff changes no executable logic, and nobody, the Architect included, sets the verdict label for it. The layer is detected exactly as for the doc-first legs. Where the Task kind cannot be resolved the doc-first legs already refuse, and this leg adds no second refusal.

### MCP-MR-24 — The `review::no-behaviour-change` label lives on the MR with the same lifetime as `review::approved`
- **kind:** req
- **depends:** MCP-MR-19, MCP-MR-22

It is a Reviewer sign-off label added to the MR with `mr_label_verify`, never to the Task, and no tool removes it. A new push does not clear it, exactly as it does not clear `review::approved`; no leg compares it to the head commit. The label is part of the vocabulary `labels_ensure` creates, so it exists in every project that has the label vocabulary.

### MCP-MR-27 — A bug MR that adds, removes, edits or demotes a fact is refused under `doc-first-bug-facts-kept`
- **kind:** req
- **depends:** MCP-MR-15, MCP-MR-16, MCP-MR-32

The leg is measured over the base lock and the head lock (MCP-MR-32), never over the MR diff. A bug MR may add no fact, remove none, edit none (a changed body fingerprint) and demote none (`kind` `req` to `info`); each such fact is named by its ID in the refusal. A change of `kind` from `info` to `req`, an added or removed `depends` entry and a changed `assets` entry on an existing fact are metadata and are not refused. The leg does not look at who authored the commit. It applies to a `kind::bug` task branch only; `mr_merge_checks` reports the same refusal as a failed leg.

### MCP-MR-28 — Every new test reference of a bug MR must name a fact listed in the Task's Facts field, else it is refused under `doc-first-bug-evidence`
- **kind:** req
- **depends:** MCP-MR-15, MCP-MR-35

The new test references are the pairs (test file, fact ID) present in the head lock and absent from the base lock, the same set `doc-first-bug-evidence` already requires to be non-empty for a bug MR. Each of them whose fact ID is not in the Task's Facts field is refused, naming the test file and the fact ID. An absent or empty field lists nothing, so any new reference is refused. A listed fact the new test does not reference is not a refusal.

### MCP-MR-29 — A bug Task's task branch is refused without the `review::bug-confirmed` label under the rule `bug-confirmed`
- **kind:** req
- **depends:** MCP-MR-12, MCP-MR-16

Both `mr_merge` and `mr_merge_checks` evaluate the leg through `tools/lib/merge-gate.cjs`. When it applies and the MR carries no `review::bug-confirmed` label, `mr_merge` refuses naming the rule and the missing label, and `mr_merge_checks` reports it failed. With the label the leg passes. The leg is independent of the approval leg and of `review::no-behaviour-change`: no other label satisfies it, and it satisfies none of them.

### MCP-MR-30 — The bug verdict leg is not-applicable outside a bug task branch with a Reviewer in a docs-layer project
- **kind:** req
- **depends:** MCP-MR-15, MCP-MR-16, MCP-MR-23, MCP-MR-29

The leg is `not-applicable`, never `pass`, for each of: a task branch whose Task is `kind::feature`, `kind::chore` or `kind::change`; a declared non-task branch (release, re-vendor, `naming["extra-branches"]`); a project with `.claude/docs-facts.json` at neither the MR base nor the MR head; an MR whose review is waived by `review::not-applicable` (the label is present and `review::approved` is not). These are the exemptions of MCP-MR-23. Where the Task kind cannot be resolved the doc-first legs already refuse, and this leg adds no second refusal.

### MCP-MR-31 — The `review::bug-confirmed` label lives on the MR with the same lifetime as `review::approved`
- **kind:** req
- **depends:** MCP-MR-19, MCP-MR-29

It is a Reviewer sign-off label added to the MR with `mr_label_verify`, never to the Task, and no tool removes it. A new push does not clear it, and no leg compares it to the head commit. The Reviewer may add it, QA may not.

### MCP-MR-32 — A fact is edited when its body changes or its kind goes `req` to `info`, and removed when absent from the head lock
- **kind:** req
- **depends:** MCP-MR-15, MCP-MR-27, MCP-MR-33, MCP-MR-34

Edited: the ID is present in both locks with a different body fingerprint, or with `kind` `req` in the base lock and `info` in the head lock (a demotion drops the coverage obligation, so it is a visible decision). Removed: the ID is present in the base lock and absent from the head lock. A change of `kind` from `info` to `req`, an added or removed `depends` entry and a changed `assets` entry (an entry added, removed or replaced, or a repo-file asset's content hash) are metadata, never an edit. The sets are measured over the two locks, never over the diff text. An absent base lock is an empty lock, so nothing is then edited or removed. The sets are shared by the legs of MCP-MR-27, MCP-MR-33 and MCP-MR-34.

### MCP-MR-33 — A chore MR that edits or removes an existing fact is refused under `doc-first-existing-facts-kept`
- **kind:** req
- **depends:** MCP-MR-16, MCP-MR-32, MCP-MR-34, REQ-ANL-19

The facts of a selected requirements package are left out of the leg for a requirements Task (REQ-ANL-19).
Every edited or removed fact (MCP-MR-32) is named by its ID in the refusal; a needed edit makes the item a `kind::change`, or a `kind::feature` when the MR also adds a fact. Adding a fact and the metadata changes of MCP-MR-32 are not refused by this leg (the author check of a chore is separate). The leg applies to the task branches of `kind::chore` and of a layer kind that follows `chore`; a feature MR may edit existing facts when it lists them (MCP-MR-34).

### MCP-MR-34 — A change or feature MR must list every fact it edits or removes in the Task's Facts field, else it is refused under `doc-first-change-facts`
- **kind:** req
- **depends:** MCP-MR-16, MCP-MR-32, MCP-MR-35

Each edited or removed fact (MCP-MR-32) absent from the field is refused by its ID, for a change and for a feature alike; a feature that only adds facts needs no listing. A fact listed in the field that the MR does not edit or remove is not a refusal. A change MR with no edited or removed fact is refused, the refusal saying none was found. A change MR that adds a fact is refused under `doc-first-change-facts`, because it is a feature. A feature MR that adds no fact is refused under `doc-first-feature-adds-fact`, because it is not a feature. Checks 1-4 (MCP-MR-16) apply as for a feature. The listing applies to `kind::change` and `kind::feature` task branches; the other refusals apply to the kind named.

### MCP-MR-35 — The Task's Facts field is read at merge time; a malformed one fails closed as `doc-first-inputs`
- **kind:** req
- **depends:** MCP-MR-15, MCP-MR-16, MCP-MR-28, MCP-MR-34, MCP-POL-10

The legs of MCP-MR-28 and MCP-MR-34 read the field from the Task as it is when the merge tool runs, through the parser of MCP-POL-10, never from a copy taken at `status::ready`; a field edited after admission counts. An absent field is an empty list. A malformed field refuses as `doc-first-inputs` rather than passes. A Task read that fails refuses under `doc-first-branch` (MCP-MR-16), because the kind and the field come from that same read.

### MCP-MR-36 — A refusal of a doc-first kind leg names its rule and the offending file, fact ID or missing label, identically in both merge tools
- **kind:** req
- **depends:** MCP-MR-12, MCP-MR-27, MCP-MR-29, MCP-MR-33, MCP-MR-34

`mr_merge` refuses and `mr_merge_checks` reports a failed leg, each carrying the rule (`doc-first-bug-facts-kept`, `doc-first-bug-evidence`, `bug-confirmed`, `doc-first-existing-facts-kept`, `doc-first-change-facts`, `doc-first-feature-adds-fact`) and the file path, fact ID or label name that caused it. Every offender is listed, not only the first.

### MCP-MR-37 — `review::bug-confirmed` is part of the label vocabulary, so `labels_ensure` creates it in an already provisioned project
- **kind:** req
- **depends:** MCP-MR-24, MCPC-1

The label is in the catalogue of `labels.cjs` and in `tooling/provision-tracker.sh`, which must list the same set (MCPC-1), with the same colour family and a description as the other `review::` sign-off labels. Running `labels_ensure` on a project that lacks it creates only that label and edits none.

### MCP-MR-38 — The pipeline leg of both merge tools covers only pipelines of the MR head sha: its head pipeline and the latest branch pipeline
- **kind:** req

A pipeline is covered only when its sha equals the MR's current head sha. The covered pipelines of an MR are its head pipeline, when that pipeline's sha is the head sha, plus the newest pipeline with source `push` on the MR's source branch whose sha is the head sha, when one exists (counted once when the head pipeline is itself that pipeline). A pipeline for any other sha is never covered, so neither the head pipeline of a superseded commit nor a branch pipeline of one can block or pass the MR. `mr_merge` and `mr_merge_checks` read the covered set through the shared `tools/lib/merge-gate.cjs`, and the leg passes only when every covered pipeline is `success`.
This closes the case where a job with `rules: if $CI_PIPELINE_SOURCE == "merge_request_event"` makes a one-job MR pipeline the head pipeline while the jobs without `rules:` run only in the branch pipeline of the same commit: a green head pipeline no longer hides a running or red branch pipeline.

### MCP-MR-39 — A named barrier job is looked up in every covered pipeline, and a covered pipeline lacking it is skipped
- **kind:** req
- **depends:** MCP-MR-8, MCP-MR-11, MCP-MR-38, MCP-CONF-8

Each job declared in `barrier.jobs` is looked up by name in each covered pipeline; a pipeline that holds no job of that name is skipped, and the gate fails only when no covered pipeline holds it, as it does today for a head pipeline alone. Every occurrence found must pass: a running one is waited on (MCP-MR-8), an unplayed one is played by `mr_merge` only (never by `mr_merge_checks`), and a failed one is refused with the thread of MCP-MR-11, naming the pipeline it belongs to.

### MCP-MR-40 — A refusal on a covered pipeline names that pipeline's id and URL; with no branch pipeline for the sha the covered set is the head pipeline of that sha alone
- **kind:** req
- **depends:** MCP-MR-9, MCP-MR-38, MCP-MR-42, MCP-MR-47

A `skipped` pipeline of the head sha is ignored while any non-skipped pipeline of that sha exists (MCP-MR-47). A covered pipeline that is `failed`, `canceled`, `manual` or `blocked` (any terminal or resting status other than `success`) refuses `mr_merge`, and `mr_merge_checks` reports the leg failed; both name that pipeline's id and web URL and say whether it is the head pipeline or the branch pipeline. The manual/blocked refusal keeps the rule `pipeline-awaiting-action` (MCP-MR-9). When no `push` pipeline exists for the head sha, the covered set is the head pipeline alone, provided its sha is the head sha, and its outcomes are the ones above, including for a project whose MR pipelines carry every job. When neither exists, the leg is not passing (MCP-MR-42, MCP-MR-47). An API failure reading the branch pipelines refuses rather than passes.

### MCP-MR-41 — The doc-first legs `doc-first-code-needs-docs` and `doc-first-facts-first` count a changed path as code unless it is a fact file, the lock, a translation, a linked lock copy or a non-Markdown file under a docs path
- **kind:** req
- **depends:** MCP-MR-15

A changed path is a code change unless it is one of these, which both legs ignore exactly like the lock:
- a fact file: a Markdown file under a `docsPaths` directory, or an asset file of a fact;
- the lock (`lockPath`);
- a path under the translation tree (`translationPath`);
- the `copyPath` of any `linkedRepositories` entry (a linked repository's lock copy);
- a non-Markdown file inside a `docsPaths` directory, such as a `.gitkeep`, except where that docs path is `.` (the repository root).

Where a docs path is `.` (the repository root) the last item does not apply, since every file would then be non-code; only the explicit items apply. A non-Markdown file outside every docs path is code.

### MCP-MR-42 — With no pipeline for the MR head sha the pipeline leg does not pass: `mr_merge` waits for one, `mr_merge_checks` reports it, both naming the sha
- **kind:** req
- **depends:** MCP-MR-8, MCP-MR-13, MCP-MR-38, MCP-MR-47

When no covered pipeline exists and the head is still within the bounded grace period of MCP-MR-47 (GitLab has not yet created the pipeline for the new head sha), the leg does not pass. `mr_merge` waits for one to appear within the call-wide budget of MCP-MR-8; when none appears before the budget ends it refuses with a retryable outcome naming the head sha that has no pipeline, and never calls the GitLab merge API. `mr_merge_checks` never waits (MCP-MR-13): it reports the leg failed at once, naming that head sha.

### MCP-MR-43 — The doc-first legs read `.claude/docs-facts.json` at both the MR base and the MR head, and a path is not code unless neither config says it is
- **kind:** req
- **depends:** MCP-MR-15

The legs read the config at the MR base (the target-branch side that already supplies the base lock) and at the MR head, so an MR cannot reclassify its own paths by editing its config. Both present: a changed path is not a code change only when it is not one under the base config and under the head config; any doubt resolves to code. Absent at the base, present at the head (the MR adopts the layer): the head config alone applies. Present at the base, absent at the head (the MR removes it): the legs are still evaluated, by the base config. Absent at both: `not-applicable` (MCP-MR-15). A read of either side that fails other than with a 404, or a config that does not parse, fails closed as `doc-first-inputs`.

### MCP-MR-44 — The fact-file reading of the doc-first checks keeps each check applying: check 1 takes both configs, check 2 is evaluated per config
- **kind:** req
- **depends:** MCP-MR-41, MCP-MR-43

A path is exempt from the code count (fact file, lock, translation path, linked lock copy, non-Markdown file in a docs path, asset) only when it is exempt under both configs; a path is the lock only when both configs name it. `doc-first-code-needs-docs` takes a path as a fact file only when both configs say so, since fewer fact files make it bite harder. `doc-first-facts-first` is not monotone in the fact-file set (a smaller set can make it not apply and pass), so it is evaluated once under each present config, with that config's own fact-file and code predicates, and fails if any evaluation fails.

### MCP-MR-45 — The author legs take a path as a fact file when either config says so; each side's lock is read at its own `lockPath`
- **kind:** req
- **depends:** MCP-MR-17, MCP-MR-43, MCP-MR-44, REQ-ANL-16

`doc-first-author` and the requirements-package author leg (REQ-ANL-16) take a path as a fact file when either config says so, so more commits need the author's email. A side whose config is absent uses the other side's config. Each side's lock is read at its own config's `lockPath`; the asset paths stay the union of the base and head locks.

### MCP-MR-46 — The `handoff_accept` warning and the merge gate classify paths identically, each item judged under the base and the head config
- **kind:** req
- **depends:** MCP-MR-41, MCP-MR-43, MCP-MR-44, MCP-STAT-11

The `handoff_accept` warning (MCP-STAT-11) and the merge gate classify paths identically, both through `evaluateDocFirstLegs`. Each item of MCP-MR-41 is judged under the base and the head config together (MCP-MR-43, MCP-MR-44): a path is exempt only when exempt under both (`doc-first-facts-first` evaluates each config separately, MCP-MR-44).

### MCP-MR-47 — `mr_merge` and `mr_merge_checks` refuse a head whose pipelines are all `skipped`, or that has none once a bounded grace period has passed, under the rule `pipeline-not-run`
- **kind:** req
- **depends:** MCP-MR-8, MCP-MR-13, MCP-MR-38

A `skipped` pipeline of the head sha (push or MR source) counts as "not run" only while no non-skipped pipeline exists for that sha; once one exists, every skipped pipeline of that sha is ignored by the pipeline legs and the normal rules apply. A head whose pipelines are all `skipped`, or that has no pipeline after a bounded grace period for a just-pushed head, can never go green by waiting. Both tools refuse it under the rule `pipeline-not-run`, not a running or awaiting-action rule. `mr_merge` refuses without calling the GitLab merge API and without waiting out the rest of its call-wide budget (MCP-MR-8); `mr_merge_checks` reports the leg failed under the same rule at once (MCP-MR-13).

### MCP-MR-48 — The refusal of MCP-MR-47 names the sha and the next step: start a merge-request pipeline for the MR with `mr_pipeline_create`
- **kind:** req
- **depends:** MCP-MR-8, MCP-MR-42, MCP-MR-47, MCP-PIPE-10

The `pipeline-not-run` refusal names the head sha and its state (all pipelines `skipped`, or no pipeline past the grace period) and states the next step: the Architect starts a merge-request pipeline for the MR with `mr_pipeline_create` (MCP-PIPE-10) and then repeats the merge. A head with no pipeline still within the grace period keeps reading as running (MCP-MR-8, MCP-MR-42), so a pipeline GitLab is genuinely about to create is never refused early.

### MCP-MR-49 — Check 4 covers a requirement of the package through the implementation facts that name it
- **kind:** req
- **depends:** MCP-MR-16, REQ-ANL-19, REQ-CHK-3, REQ-CHK-13

An added or changed `req` fact under the package path (REQ-CHK-3) is covered when at least one fact outside the package that names it in `depends` has a test reference in the head lock. This is the coverage `docs-facts` states (REQ-CHK-13), so the two tools agree. The test may predate the MR: the MR need not add or change a test for the requirement.
A requirement that no implementation fact names, or whose naming facts all lack a test reference at head, is refused under `doc-first-req-coverage`. The refusal names the requirement and says how to cover it: name it in the `depends` of an implementation fact and reference that fact from a test.
A `req` fact outside the package keeps the direct rule: a test reference of its own ID at head. The exemption of a `requirements` Task (REQ-ANL-19) is unchanged.
