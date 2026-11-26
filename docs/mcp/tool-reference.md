### MCPT-1 — `health` confirms the role's MCP channel and reports the session id the server derives
- **kind:** req

A read tool every role may call, at any time. Input `ok`, which must be exactly `true`; anything else is a refused precondition returned as a tool result, not a transport error. On success the result names `sessionId`, the server's own `CLAUDE_CODE_SESSION_ID`, or `null` plus a non-empty `sessionIdWarning` when that variable is empty in the server's environment. It is dependency-free and calls no GitLab endpoint. Only a failed `health` call, or a call that itself errors, is evidence the channel is down; a tool missing from a prompt is not.

### MCPT-2 — `branch_get` reads one branch's head commit and protection state
- **kind:** req

A read tool for every role; `GET /repository/branches/:name`. Input `name`. An empty or missing name is refused before any request; a missing branch is GitLab's own error, reported as is. The result carries the head commit and whether the branch is protected.

### MCPT-3 — `branch_compare` lists the commits and the changed files between two refs and never returns diff text
- **kind:** req

A read tool for every role; `GET /repository/compare`. Inputs `from` (base) and `to` (target), each a branch, tag or commit sha; an empty one is refused before any request. The result is the commit list and a per-file changed-path summary.

### MCPT-4 — `branch_create` cuts a branch whose name matches a declared pattern, from a given ref or the live default branch
- **kind:** req
- **depends:** MCP-MR-21

Architect-only; `POST /repository/branches`. Input `name`, optional `ref`. The name must match the task-branch, release-branch, re-vendor or project `naming["extra-branches"]` pattern, else the refusal lists every pattern tried and no request is made (the Task iid is not checked against a real Task, MCP-MR-21). Without `ref` the project's default branch is looked up live; if that fails the call is refused.

### MCPT-5 — `branch_delete` deletes a branch by name without a naming check
- **kind:** req

Architect-only; `DELETE /repository/branches/:name`. Input `name`; empty is refused. There is no naming rule, so a leftover branch from an older convention can still be removed. Success returns `{deleted: <name>}`; GitLab's refusal (missing or protected branch) is reported as is. The local branch and worktree are never touched (`task-cleanup.sh` does that).

### MCPT-6 — `comments_list` returns a Task's conversation without its report comment
- **kind:** req

A read tool for every role. Inputs `taskIid` (a positive integer, else refused) and optional `maxPages`. It pages `/issues/:iid/notes` to the end and returns every comment except the `kekrop-task-report/1` comment, oldest first, including park questions and answers.

### MCPT-7 — `comment_post` posts one free-prose comment on a Task
- **kind:** req

Architect-only. Inputs `taskIid` and `text`; a non-positive iid or an empty text is refused. There is no schema and no other validation; the write is verified against the stored note. It is not an MR thread (`mr_thread_create`) and not a park question (`park_ask`).

### MCPT-8 — `comment_update` edits a Task's free-prose comment in place and refuses the report and park comments
- **kind:** req

Architect-only. Inputs `taskIid`, `noteId`, `text`; a non-positive id or an empty text is refused. It refuses a `noteId` that names the execution report or a `kekrop-task-park/1` question or answer, so those structured comments are only changed through their own tools.

### MCPT-9 — `item_block` adds the `blocked` label and is the only way it is set
- **kind:** req
- **depends:** MCP-WI-14

Architect-only. Input `iid` of a Task or Issue. It is idempotent: an item that already carries `blocked` succeeds with no write. A non-positive iid or an iid that does not exist on the project is refused. The label is removed again only by `item_unblock` or, when every dependency closes, by `item_close` (MCP-WI-14).

### MCPT-10 — `item_unblock` removes `blocked` only when every internal dependency is closed
- **kind:** req

Architect-only. Inputs `iid`, optional `externalResolved` and `resolvedBy`. It refuses, naming them, while any bare-iid `depends-on` entry is open, before anything else. For an item that also names an opaque reference, neither argument reports "ready, needs an explicit call" and writes nothing; `externalResolved: true` together with a non-empty `resolvedBy` is the caller's assertion, recorded on the item as a note, and clears the label; either argument alone is refused. `depends-on` is never edited.

### MCPT-11 — `item_reopen` reopens a closed Task or Issue and enters it at a legal status in one request
- **kind:** req

Architect-only; the reverse of `item_close`. Inputs `iid` and `to`, the status or issue label to enter. A Task's `to` must be a legal entry state; an Issue's must be a legal entry of the issue graph, and the same request removes the kept `issue::resolved`. Refused: an item that does not exist, one that is not a Task or Issue, one that is not closed, or a `to` that is not a legal re-entry.

### MCPT-12 — `item_unschedule` clears an item's milestone and de-plans an Issue in the same request
- **kind:** req

Architect-only; the only way to clear a milestone at all. Input `iid`. An Issue at `issue::planned` loses its milestone and moves to `issue::backlog` together; an Issue at `issue::backlog` loses the milestone only; an Issue at `issue::resolved` is refused; a Task loses the milestone and its status is untouched. It checks GitLab's live PUT response and refuses with a verification error when the milestone is still set.

### MCPT-13 — `job_log` returns the raw trace of one CI job
- **kind:** req

A read tool for every role; `GET /jobs/:id/trace`. Input `jobId`, a positive integer (else refused). The job id comes from `pipeline_jobs`. The result is the log text as GitLab returns it, with no parsing.

### MCPT-14 — `label_events` returns the complete label history of an item
- **kind:** req

A read tool for every role. Inputs `iid` (positive integer), `itemType` (`issue`, the default, or `merge_request`; any other value is refused) and optional `maxPages`. It pages `resource_label_events` to the end, so the list is never a truncated first page, and returns the raw events without mining or aggregating them.

### MCPT-15 — `labels_ensure` creates every missing mandatory label and touches no existing one
- **kind:** req

Architect-only; no input. It idempotently creates the kind, status, issue and signalling label families (the same colours and descriptions as `tooling/provision-tracker.sh`) and this server's configured `repo::*` label when absent; a label that exists is never edited, deleted or renamed. It is the only way a new signalling label reaches an already provisioned project.

### MCPT-16 — `milestone_create` creates a milestone and verifies it by read-back
- **kind:** req
- **depends:** MCP-REL-8

Architect-only; `POST /milestones`. Input `title` (non-empty, else refused), optional `description`, `dueDate`, `startDate`. The created milestone is re-read and compared. Later changes go through `milestone_update` (MCP-REL-8), `milestone_close` and `milestone_reopen`.

### MCPT-17 — `milestone_get` reads one milestone by its numeric id
- **kind:** req

A read tool for every role; `GET /milestones/:id`. Input `milestoneId`, the numeric `id`, not the display `iid`; a non-positive value is refused. A missing milestone is GitLab's own error.

### MCPT-18 — `milestone_list` lists the project's milestones, optionally by state
- **kind:** info

A read tool for every role. Optional inputs `state` (`active` or `closed`) and `maxPages`; it pages to the end by default. Each entry carries the numeric `id` that the other milestone tools take.

### MCPT-19 — `milestone_items` lists the Issues and Tasks assigned to one milestone and its open subset
- **kind:** req

A read tool for every role. Input `milestoneId` (positive integer, else refused), optional `maxPages`. The result is every item assigned to it plus the open-only subset, the list a release's milestone reconciliation reads.

### MCPT-20 — `milestone_close` closes a milestone only when none of its items is open
- **kind:** req
- **depends:** MCP-REL-13

Architect-only. Input `milestoneId`. It lists the milestone's items first and refuses, with no mutation, while any is open; otherwise it sets the milestone closed. `milestone_reopen` is the way back (MCP-REL-13).

### MCPT-21 — `mr_create` creates one merge request that is always a Draft, from a validated branch and description parts
- **kind:** req
- **depends:** MCP-MR-4

Available to the implementing roles (Coder, DevOps, Tech-Writer) and the Architect. Inputs `sourceBranch`, `targetBranch`, `title`, `description` of `{why, refs}`; `draft` is ignored. The source branch must match a declared pattern; the MR is created as a Draft with source-branch removal forced; a closing keyword or a non-Latin letter in the title or description is refused (MCP-MR-4). Before creating, it refuses when an open merge request already exists for the same source branch, naming that MR's iid and URL so the caller uses it; a branch whose only merge requests are merged or closed still gets a new one. A refusal names the rule.

### MCPT-22 — `mr_get` reads one merge request's own fields
- **kind:** req

A read tool for every role; `GET /merge_requests/:iid`. Input `mrIid`. The result carries title, description, state, draft flag, `sha`, `diff_refs`, `web_url` and the other fields GitLab returns; its head `sha` is what `mr_merge` pins. An invalid iid is refused naming `mr_get`.

### MCPT-23 — `mr_list` lists merge requests, by default the open ones
- **kind:** req

A read tool for every role. Optional inputs `sourceBranch`, `targetBranch`, `state` (`opened` by default, `closed`, `merged`, `all`) and `maxPages`; it pages to the end.

### MCPT-24 — `mr_thread_reply` adds a reply to an existing MR thread and never anchors it
- **kind:** req

Available to the implementing roles, Reviewer, QA and the Architect. Inputs `mrIid`, `discussionId`, `body`; the discussion id comes from `mr_thread_list`. A reply is never a diff note, so no anchor is asserted. This is how an implementer answers a finding; it never resolves one.

### MCPT-25 — `mr_thread_resolve` marks one MR thread resolved, for its own author only
- **kind:** req

Available to Reviewer, QA and the Architect. Inputs `mrIid`, `discussionId`. There is no unresolve. The permission gate in front of the handler compares the thread's author with the caller, both read live from GitLab, and refuses a thread another identity opened; the handler itself does no such check.

### MCPT-26 — `park_ask` posts the `kekrop-task-park/1` question comment on a Task
- **kind:** req
- **depends:** MCP-STAT-6

Architect-only. Inputs `taskIid`, `role`, `stage`, `text`. It refuses an unknown role, a stage not shaped `status::*` and an empty text, naming the rule; the answer side is `park_answer` (MCP-STAT-6).
The posted comment, question or answer, has three parts in order: a header line in the project's `communication_language` (English and Russian are recognized, English is the fallback) naming who asks and at which stage; the `text` as plain markdown prose; the unchanged `kekrop-task-park/1` JSON object in a fenced block inside a collapsed `<details>` element. Readers parse both this shape and the older one (a fixed English line followed by a fenced JSON object). The prose is never parsed: the JSON is the single source for tools.

### MCPT-27 — `pipeline_get` reads one pipeline's status
- **kind:** req

A read tool for every role; `GET /pipelines/:id`. Input `pipelineId`, a positive integer (else refused). The result carries id, kind, status, duration in seconds and timestamps, and a `testSummary` object with the total, success, failed, skipped and error counts of the pipeline's test report summary, read with the same reader `release_plan`'s executed-tests step uses. `testSummary` is `null` when the pipeline has no test report. A failed summary read never fails the call: the pipeline fields are still returned, with `testSummary: null` and a `testSummaryError` string. There is no extra input parameter. It answers from the state right now; `pipeline_wait` is the tool that waits.

### MCPT-28 — `pipeline_list` lists pipelines, optionally by ref and status
- **kind:** req

A read tool for every role. Optional inputs `ref`, `status`, `perPage` (default 20) and `maxPages`. Left at the defaults it returns a bounded window of the newest pipelines, never an error for a long history; an explicit `maxPages` walks toward the real end and refuses when that bound is hit.

### MCPT-29 — `report_get` returns a Task's parsed execution report with its close answers
- **kind:** req

A read tool for every role. Input `taskIid`. The result is the parsed `kekrop-task-report/1` object together with `adoptionEntryText` and `followUpsText` (both `null` before finalization) and `legacyAnswersUnrecoverable` (true only for a report migrated from the old prose format whose answers could not be recovered). It refuses when the Task has no report comment.

### MCPT-30 — `tag_delete` deletes a tag by name and reports GitLab's refusal as is
- **kind:** req
- **depends:** MCP-REL-6

Architect-only; `DELETE /repository/tags/:name`. Input `name`; empty is refused. There is no naming check and no existence probe, and a protected-tag rule's refusal is returned verbatim. It never touches a Release (`release_delete`, MCP-REL-6).

### MCPT-31 — `work_item_get` returns one Task or Issue parsed into parts, never raw markdown
- **kind:** req

A read tool for every role. Input `iid`. The result has the description split into summary and English body with legacy and language-block flags, `dependsOn` as `{format, entries, raw}` (absent and an explicit "none" are distinct formats), labels grouped by family, parent, milestone, children and the assignee as `{username, id}` or `null`.

### MCPT-32 — `work_item_list` lists Tasks and Issues by state, labels, milestone title or parent
- **kind:** req
- **depends:** MCP-WI-3

A read tool for every role. Optional inputs `state` (`opened` or `closed`), `labels` (ANDed), `milestoneTitle`, `parent` (children read from the hierarchy widget) and `maxPages`. Each result is `{iid, title, state, type, labels, milestone}`; with `parent` given, the `state` word is mapped to GraphQL's vocabulary (MCP-WI-3). On both paths, with and without `parent`, any `state` other than `opened` or `closed` is refused before any request, naming the invalid state and the allowed values.

### MCPT-33 — `report_open` creates a Task's draft execution report at its first dispatch, or reuses the open draft
- **kind:** req
- **depends:** MCP-REP-1

Architect-only. Inputs `taskIid`, `issue`, `branch`. It posts the draft `kekrop-task-report/1` comment. A Task that already has an open draft gets that same note back, with `branch` and `issue` refreshed and `reused: true`, so one Task never holds two reports and the draft's `dispatches[]` survive. A finalized report is refused, pointing to `report_append_dispatch` and `report_finalize`. `branch` may be an explicit `null`; an empty string or a placeholder such as `"null"` or `"none"` is refused (MCP-REP-1).

### MCPT-34 — `report_finalize` closes a Task's open report from two caller answers and everything else it derives
- **kind:** req
- **depends:** MCP-REP-5, MCPT-35

Architect-only. Required: `taskIid`, `followUpsText`, `adoptionEntryText` (optional per MCPT-35). Optional: `mr` (an integer, or `null` for a decision-only Task, which then needs `outcome` `no-change` or `absorbed` with `absorbedBy`, accepted only when mined `code.commits` is 0), `followUps`, `fields` (only `code.tests_added` when the project declares no `testsAdded` rule), `assertedFields`. It mines the GitLab-side fields itself (MCP-REP-5), records the answers, sets `mr` and flips `draft` to false.
Refused: a report not open or already finalized, a missing required answer, a malformed `fields` or `outcome` (an empty object or `"none"` too), the removed `tokensUnavailable`, a report failing the shipped schema (field path named).
The result lists `derived` (each value and its source), `zeroedSeqs`, `notes`, `resolvedSeqs`, `closeTimeBackfill` and `nextSteps` (`item_close`, then the project's steps). Afterwards a mined field changes only through `report_correct_mined_fields`.

### MCPT-35 — `report_finalize` makes `adoptionEntryText` optional when the project records `adoption-notes` as not applicable
- **kind:** req
- **depends:** MCPT-34

When the project's release configuration records `adoption-notes` in `releasePlan.notApplicable` (the signal `release_plan` reports as `not-applicable`), `adoptionEntryText` may be omitted. An omitted value is stored as a fixed not-applicable marker, distinct from `null` (nobody answered); a supplied value is still accepted and stored as given.
A project that does not record that entry keeps the argument required: a missing `adoptionEntryText` is refused as in MCPT-34. `followUpsText` stays required in every project.

### MCPT-36 — `job_artifact_get` downloads a CI job's artifacts to local disk for every role and returns only paths and sizes
- **kind:** req
- **depends:** MCPT-37, MCPT-38

A tool on every role's server; it is read-only toward GitLab and writes only local files. Input `jobId`, a positive integer (else refused), and an optional `path`. The job is looked up on the pinned project only; a job of any other project is "job not found".
The result lists each written file's local path and byte size and never the file's content; the agent reads the file with its own tools. Nothing is returned inline whatever the size.

### MCPT-37 — `job_artifact_get` with `path` streams one artifact file and without `path` unpacks the whole archive
- **kind:** req

With `path`: `GET /jobs/:id/artifacts/*path` is streamed to `temp_md/artifacts/<jobId>/<path>`, and the result carries that one file. A `path` that is absolute, has a `..` segment, has a drive letter or resolves outside `temp_md/artifacts/<jobId>/` is refused as an unsafe path before any request.
Without `path`: `GET /jobs/:id/artifacts` (the zip) is streamed to disk, then unpacked into `temp_md/artifacts/<jobId>/`; the result lists every file written. A download is never buffered whole in memory.
The download follows at most 5 redirects (GitLab hands artifacts to object storage) and sends the token only to the origin the call started at. A malformed redirect `Location`, one that is not http(s), more than 5 redirects, a stalled body that times out and a connection dropped mid-body each end the call as a refusal carrying that error text, and the partial file is removed. Any other non-2xx answer to the download is refused under the rule `download-failed` with GitLab's status.

### MCPT-38 — `job_artifact_get` writes under `temp_md/artifacts/<jobId>/` of the server's launch directory and a repeat call overwrites
- **kind:** req
- **depends:** MCP-ID-4

The destination is resolved against the directory the server was launched from, the same resolution as MCP-ID-4: the worktree root for a dispatched role, the main checkout for the Architect. A repeat call for the same job replaces the files it writes and leaves no stale copy of them.

### MCPT-39 — `job_artifact_get` unpacks zips with an in-house reader that accepts stored and deflate entries only
- **kind:** req

The reader uses only Node's built-in `zlib`: no npm dependency and no system `unzip` or `tar`. It accepts stored and deflate entries. Any other entry (encrypted, an unsupported compression method, a zip64 structure the reader does not support, or a symbolic link) is refused under the rule `unsupported-entry` naming the entry and the reason. An archive that is not a readable zip (no end-of-central-directory record, a truncated or malformed record, a bad local header, data past the end of the file, or an entry that inflates to a size other than the one it declares) is refused under the rule `archive-unreadable`.

### MCPT-40 — `job_artifact_get` refuses an archive entry whose path leaves the destination or collides with another and writes nothing from that archive
- **kind:** req

Every entry path is checked before any entry is written. An absolute path, a `..` segment, a drive letter or a path that resolves outside `temp_md/artifacts/<jobId>/` is refused (zip-slip) naming the entry. The refusal is of the whole archive: no file from it is written.
A collision is refused the same way, before anything is written, under the rule `conflicting-entry` naming the entry: two entries with the same name, a path used as both a file and a directory, a directory where a file goes, or a file where a directory goes (also against what already exists on disk). In `path` mode a `path` that is an existing directory is refused likewise, before any request.
A filesystem failure while writing (for example a permission error) is refused under the rule `write-failed` naming the error code and the system call; the files and directories this call created are removed, and a file it was about to replace keeps its old content.

### MCPT-41 — `job_artifact_get` refuses an archive whose inflated bytes exceed 1 GB
- **kind:** req

The total is counted from the bytes actually inflated, never from the sizes the archive declares. When it passes the cap (1 GB) the call is refused naming the size cap, and the unpacking stops.

### MCPT-42 — `job_artifact_get` removes `temp_md/artifacts/<jobId>/` directories older than 7 days at the start of every call
- **kind:** req

Before it does anything else, each call removes the job directories directly under `temp_md/artifacts/` whose mtime is older than 7 days; a younger one is kept. It never removes or touches anything outside `temp_md/artifacts/`.

### MCPT-43 — `job_artifact_get` names the cause of every refusal
- **kind:** req
- **depends:** MCPT-37, MCPT-39, MCPT-40

Each cause is its own refusal, and the refusal names its rule: `job-not-found` (on the pinned project), `no-artifacts`, `artifacts-expired`, `path-not-in-archive`, `size-cap-exceeded`, `unsafe-entry-path`, `unsupported-entry`, `archive-unreadable`, `conflicting-entry`, `write-failed` and `download-failed` (the last four and the transport failures: MCPT-37, MCPT-39, MCPT-40). A download that fails in transport is refused with its error text and no rule. A refusal is a tool result carrying the cause, not a transport error.
