### MCP-PIPE-1 — `pipeline_jobs` lists one pipeline's jobs so that `job_log` and `job_retry` can be given a job id
- **kind:** req

Each job carries id, name, stage, status, duration and web URL. The other read tools are `pipeline_get`, `pipeline_list` and `job_log`.

### MCP-PIPE-2 — `pipeline_retry` and `job_retry` are Architect-only, and a retried job gets a new id
- **kind:** info

`job_retry` returns a NEW job id, unlike `pipeline_retry`, whose pipeline id is unchanged (documented in the tool's own header).

### MCP-PIPE-3 — `pipeline_cancel` and `job_cancel` read the target's status first and refuse when it is already terminal
- **kind:** req

Architect-only. Each reads the current status with a GET (not GitLab's POST response), refuses naming the actual status when terminal, and only then issues the cancel POST; a nonexistent id 404s at that precheck. One pipeline or job per call by explicit id: no "cancel every pipeline on the branch", no cascade, no automation.

### MCP-PIPE-4 — `job_play` plays one manual or scheduled job and refuses any other status before the POST
- **kind:** req

Architect-only, `POST .../jobs/:job_id/play`. It refuses naming the actual status when the job is not `manual` or `scheduled`. On exactly an HTTP 400 "Unplayable Job" response (a freshly created pipeline can answer so for a few seconds after the job turned `manual`), it re-reads the job and, while the job is still `manual` or `scheduled`, retries the play with a short backoff for a bounded total of about 30 seconds, then returns the last error unchanged. Any other error, or a job no longer playable, returns at once with no further POST. When retries happened, the result states their count. `job_retry` is no substitute: it 403s "Job is not retryable" against a job that never ran. `job_play` deliberately does not expose GitLab's `job_variables_attributes`; add it only once a real caller names the need.

### MCP-PIPE-5 — `pipeline_wait` classifies a pipeline into five status groups and treats an unknown status as running
- **kind:** req

A read tool shared with `tooling/pipeline-wait.sh` and `mr_merge` through `tools/lib/pipeline-poll.cjs`. `success`; `failed`/`canceled`/`skipped` (outcome `non-success`); `manual`/`blocked` (outcome `awaiting-action`, also terminal, naming the blocking job(s) in `waitingJobs`, `null` only when that extra read failed); `scheduled`/`waiting_for_resource` (the `delayed` group, not terminal, still waited on like `running` but visible in `statusGroup`); everything else is `running`, including an unrecognized future status, and is never terminal.

### MCP-PIPE-6 — `pipeline_wait` returns a distinct `timeout` outcome that means "still running, call again"
- **kind:** req

`timeout` is never folded into `non-success` or `awaiting-action`. Its payload carries `pipelineId`, `status`, `statusGroup`, `elapsedSeconds`, `pollCount` and `webUrl`, so a repeat call needs no `pipeline_get`. Repeat-calling is the intended mode: every outcome leaves the calling agent awake mid-turn. `elapsedSeconds` climbing while `status` and `pollCount` do not move marks a stuck pipeline.

### MCP-PIPE-7 — `pipeline_wait` refuses a `timeoutSeconds` above 55 and never sleeps past its own deadline
- **kind:** req

`timeoutSeconds` defaults to 45. The 55-second cap sits under the harness's 60-second hard wall-clock limit per call; a longer value could never return the graceful `timeout` outcome because the client aborts first. Every poll sleep is clamped to the time left before the deadline, so a call exceeds its `timeoutSeconds` by at most one status read, whatever `pollIntervalSeconds` is, which therefore needs no upper bound.

### MCP-PIPE-8 — `pipeline_wait` resolves its pipeline from exactly one of a pipeline id or an MR iid
- **kind:** req

With `mrIid` the MR's head pipeline is read once at the start and never re-resolved mid-wait; an MR with no head pipeline is refused.

### MCP-PIPE-9 — `pipeline_wait` is for waits that are the point, not for the `mr_merge` loop
- **kind:** info

`mr_merge` waits on its own pipeline leg, so a caller about to merge repeat-calls `mr_merge`. `pipeline_wait` is for a release or tag pipeline watched for findings, someone else's pipeline, or CI on a branch nobody is about to merge. `tooling/pipeline-wait.sh` remains for a wait longer than the cap, and a slow poll does not starve a concurrent `tools/call` on the same server process.

### MCP-PIPE-10 — `mr_pipeline_create`, Architect-only, starts a merge-request pipeline for an open MR and returns its id and URL
- **kind:** req
- **depends:** MCP-MR-47, MCP-MR-48

Architect-only, via GitLab's create-MR-pipeline API. It takes the MR iid, reads the MR first and refuses a merged or closed MR, naming its state, before any POST. On success it returns the new pipeline's id and web URL. It is the next step the merge gate names for a head whose pipelines are all `skipped` or absent (MCP-MR-48); once it runs, the skipped ones are ignored by the gate (MCP-MR-47). One MR per call, no cascade.
