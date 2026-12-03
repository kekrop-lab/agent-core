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

### MCP-PIPE-11 — `ui_screenshots_run`, held by the Designer and the Architect, starts one on-demand screenshot pipeline on a pushed branch
- **kind:** req
- **depends:** MCP-PIPE-10, MCP-LROLE-2, UI-DSG-3, UI-WEB-135, UI-WEB-142

Inputs `ref` (a branch) and `elements` (an array of element IDs). It creates one pipeline with `POST projects/:id/pipeline` on `ref` with the variables `ONDEMAND_JOB=ui-web-screenshots-ondemand` and `UI_WEB_ONDEMAND_ELEMENTS`, the IDs joined with commas, and returns its id and web URL. It uses the agent's own token and the project's API only.
The Designer holds it through `add` in its layer entry (UI-DSG-3), the Architect holds every tool, and no other role holds it. It is a tool of its own and no mode of `mr_pipeline_create`, which is Architect-only, takes an MR and sets no variable.

### MCP-PIPE-12 — `ui_screenshots_run` refuses, naming the cause and creating no pipeline, a branch, a list or a branch head it cannot run
- **kind:** req
- **depends:** MCP-PIPE-11, MCP-PIPE-13, MCP-PIPE-14

Before any POST it refuses: a `ref` that is no branch of the project or is the default branch; an empty `elements` or an entry that is no element ID; an ID that the palette of the branch head does not contain, naming every such ID (MCP-PIPE-13); a branch head that holds no `.claude/stack/ui-web/ci/ui-web-screenshots-ondemand.yml`; a head sha that cannot be had in the local git object store even after a fetch, naming the cause (MCP-PIPE-13).
No refusal rests on the size of the repository.
The IDs are sorted and deduplicated before the check. Giving both `ref` with `elements` and `pipelineId` (MCP-PIPE-14), or neither, is refused too.

### MCP-PIPE-13 — The tool reads the palette of the exact pushed head from the caller's local git object store, never the working tree or the index
- **kind:** req
- **depends:** MCP-PIPE-11, UI-WEB-138

The tool resolves the head sha of `ref` through the API and reads that sha only from the local git object store of the caller's clone, fetching it first when it is missing. It never reads the working tree or the index, so an uncommitted edit or another checked-out branch changes nothing, and the content is the commit the pipeline runs.
It lists the paths of that commit and extracts only the palette passports and the config the palette reader opens into a fresh temporary directory outside any repository. No archive is downloaded and no repository-size cap applies: the cost follows the number of passports. The vendored `check-elements` of UI-WEB-138 runs on that directory with `--root`.
An element not yet pushed is unknown to the tool and refused, and the refusal tells the caller to push first. The directory is removed when the call ends, whatever its outcome.

### MCP-PIPE-14 — `ui_screenshots_run` waits for the pipeline like `pipeline_wait` and returns what the caller needs to fetch the artifact
- **kind:** req
- **depends:** MCP-PIPE-5, MCP-PIPE-7, MCP-PIPE-11, MCP-PIPE-12

After the creation the tool waits for the pipeline for at most `timeoutSeconds` (default 45, refused above 55). The outcome is `running` with the pipeline id and web URL, or `done` once the pipeline has ended, with its status and the id, status, `queuedSeconds` and `durationSeconds` of the job `ui-web-screenshots-ondemand`.
`done` names the next step: `job_artifact_get` with that job id, whose `ui-web-screenshots/<ID>/<state>.png` files are the proposed baselines, which a red job has as well. Given `pipelineId` alone the tool starts nothing and waits again; an ended pipeline with no such job says so and names no job id.

### MCP-PIPE-15 — `ui_screenshots_run` returns GitLab's refusal of the creation verbatim and lists the jobs of the pipeline it did not expect
- **kind:** req
- **depends:** MCP-PIPE-11, UI-WEB-144, CI-WFR-6

A refusal of GitLab to create the pipeline is returned verbatim under the rule `pipeline-create`, and for a pipeline filtered out by `workflow:rules` with the hint of CI-WFR-6. After a creation the tool reads the pipeline's jobs once and lists in `unexpectedJobs` every job other than `ui-web-image-build` and `ui-web-screenshots-ondemand`: a job of the consumer's own without the exclusion of UI-WEB-144.
The list is a warning and never fails the call.
