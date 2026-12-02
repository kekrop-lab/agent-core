### MCP-PLAN-1 — `release_plan` is an Architect-only, read-only, stateless tool that reports every release step and the next action
- **kind:** req

Input: `version` (`X.Y.Z` or `vX.Y.Z`), optional `confirmed` (ids of manual steps the caller has done) and `explain` (ids whose instruction text to include). Output: every step with `state` (`done`, `pending`, `manual` or `not-applicable`) and one line of `evidence`, a `summary` count, and the next action as one instruction (`next`, `nextAction`): the first step that is `pending` or `manual`. It mutates nothing and keeps nothing between calls.

### MCP-PLAN-2 — A step the tool cannot verify is `manual`, and a step's state comes only from its own check or `confirmed`
- **kind:** req

A step it cannot verify is `manual`, never guessed `done`; a GitLab failure while checking one step degrades that step to `manual` with the failure as evidence. There is no implication between steps: nothing is reported `done` because a later step is done. `confirmed` is the caller's word for a manual step on that call only. The release is complete only when no step is `pending` or `manual`.

### MCP-PLAN-3 — The built-in release steps run in a fixed order, each either checked against the host or manual
- **kind:** info
- **depends:** MCP-PLAN-21

1 `milestone-work-complete` (check), 2 `findings-read` (manual, never blocks), 3 `cut-branch` (check), 4 `docs-actualized` (check where it can, else manual), 5 `merge-gate-settings` (check against `expectedSettings`, else manual), 6 `version-file` (manual), 7 `release-verification` (manual), 8 `expensive-tier` (check), 9 `executed-tests` (check), 10 `adoption-notes` (manual always), 11 `ui-board-reviewed` (manual, present only when the project selects `stack/ui`, MCP-PLAN-21), 12 `release-mr-merged` (check), 13 `milestone-reconciled` (check), 14 `release-notes` (manual), 15 `tag-and-release` (check), 16 `publish` (check), 17 `local-sweep` (manual, always last). Without `stack/ui` the list is the same without step 11 and has 16 steps.
Steps and instruction texts live in `tooling/mcp-gitlab/tools/lib/release-plan-steps.cjs`, host reads in `release-plan-checks.cjs`.

### MCP-PLAN-4 — The `expensive-tier` step requires the newest pipeline of the release branch for its head commit to be `success`
- **kind:** req

It considers the release branch's branch pipelines plus the release MR's pipelines. A running pipeline and an awaiting-action pipeline each get their own instruction rather than a pass.

### MCP-PLAN-11 — The `executed-tests` step compares the executed test count of the release branch pipeline with that of the previous release's
- **kind:** req
- **depends:** MCP-PLAN-4

The current side is the pipeline `expensive-tier` reads (the newest pipeline for the head commit of the release branch), read only once it is `success`; its count is `total.count` of `GET .../pipelines/:id/test_report_summary`. The baseline side is the latest `success` pipeline listed with `ref=chore/release-vA.B.C`, where `vA.B.C` is the highest `vA.B.C` tag strictly below the released version in semver order (not string order). After the release MR merged and the branch was deleted, the step reads the same pipelines by ref and does not become `pending` for that reason alone.

### MCP-PLAN-18 — Each side of the `executed-tests` step follows the verified-tree evidence pipeline instead of a short-circuited selected pipeline
- **kind:** req
- **depends:** MCP-PLAN-11, VEN-VTP-1, VEN-VTP-4, VEN-VTP-5, VEN-VTP-6

Each side then follows the verified-tree evidence. When the selected pipeline carries a verified-tree probe job (VEN-VTP-1, VEN-VTP-6; the shipped job is `java-verified-tree-probe`, its artifact `verified-tree.env`, VEN-VTP-4) and that artifact holds `VERIFIED_TREE_VERDICT=verified` and a `VERIFIED_TREE_NONCE` equal to the selected pipeline's id, the side's count is `total.count` of the test report summary of the pipeline named by `VERIFIED_TREE_EVIDENCE_PIPELINE`, not of the selected one. The decision is read from the probe's verdict artifact, never from the heavy jobs' logs. With no probe job, a verdict other than `verified`, or a nonce that does not match the selected pipeline (the heavy jobs then ran in full, VEN-VTP-5), the selected pipeline itself is counted. The count is from one pipeline per side: the evidence pipeline replaces the selected one and is never added to it.

### MCP-PLAN-12 — The `executed-tests` step state follows the two counts, and a drop is closed only by the user's explicit acceptance
- **kind:** req
- **depends:** MCP-PLAN-2, MCP-PLAN-11

- `pending`: the current pipeline is not green yet or the release branch has none; the evidence says it waits for `expensive-tier`.
- `not-applicable`: a side's count is 0 or its report is absent or answers 404, there is no previous tag, or the previous release branch has no successful pipeline; the evidence is `test count not measurable: <which side and why>`. It is never a silent `done`.
- `manual`: any other read failure, with the error as evidence.
- `done`: the current count is greater than or equal to the baseline; the evidence states both counts and both pipeline ids.
A project may still record the step under `releasePlan.notApplicable`.

### MCP-PLAN-19 — The `executed-tests` evidence names, per side, the pipeline counted, the followed-from/to ids and the counting basis
- **kind:** req
- **depends:** MCP-PLAN-12, MCP-PLAN-18

The `done` evidence and the drop evidence state, per side, the pipeline actually counted; when it differs from the selected one, `followed verified-tree evidence from #<selected> to #<counted>`; and the counting basis: GitLab `test_report_summary` `total.count`, i.e. every JUnit test case uploaded by the pipeline's jobs (passed, failed, skipped and errored), which is not the sum of Maven's console `Tests run` lines.

### MCP-PLAN-20 — A failure while following the verified-tree evidence is `manual` or `not-applicable`, never a silent fall-back to the selected pipeline
- **kind:** req
- **depends:** MCP-PLAN-12, MCP-PLAN-18

- `not-applicable` also covers an evidence pipeline whose report is absent, answers 404 or counts 0; the evidence names that side, the selected pipeline and the evidence pipeline.
- `manual` also covers a probe job whose `verified-tree.env` cannot be read or parsed, and a verified verdict whose `VERIFIED_TREE_EVIDENCE_PIPELINE` is not numeric, with the error as evidence; the step never falls back silently to the short-circuited selected pipeline's count.

### MCP-PLAN-21 — The built-in manual step `ui-board-reviewed` exists only for a project that selects `stack/ui`, and sits between `adoption-notes` and `release-mr-merged`
- **kind:** req
- **depends:** MCP-PLAN-2, MCP-PLAN-3

`release_plan` lists `ui-board-reviewed` directly after `adoption-notes` and before `release-mr-merged`, so the owner's go on the release board comes after the release branch pipeline is green (`expensive-tier`) and before the release MR merges. The step is `manual` with no host check: it is never reported `done` by the tool, and the caller passes it in `confirmed` only after the owner's go. A project that does not select `stack/ui` has no such step in the list at all (the step is absent, not `not-applicable`).

### MCP-PLAN-22 — Whether `stack/ui` is selected is read from the `# layers:` line of `.claude/instructions.yml` at the default branch, and an unreadable source is a refusal naming the file
- **kind:** req
- **depends:** MCP-PLAN-21, VEN-ROLE-14

`stack/ui` is selected when the `# layers:` line of `.claude/instructions.yml` at the default branch lists it (the selection rule of VEN-ROLE-14, the same read the UI stale-debt guard makes). A file that does not exist (404) means not selected and the step is absent. Any other read failure, a missing or unparsable `# layers:` line included, makes the `release_plan` call refuse with an error naming `.claude/instructions.yml`; the step is never silently left out because the source could not be read.

### MCP-PLAN-23 — The `ui-board-reviewed` instruction sends the owner to the release board artifact of the release branch pipeline and records the owner's go
- **kind:** req
- **depends:** MCP-PLAN-21

The instruction text names the release branch `chore/release-v<X.Y.Z>` of the version asked about and tells the caller to open the release board artifact of that branch's pipeline: the job `ui-web-board-release` and/or `ui-react-native-board-release`, whichever the project runs (the names are fixed). It tells the caller to read the delta index of the board first, to put what changed in front of the owner, and to pass the step in `confirmed` only after the owner has given the go, never on the caller's own judgment.

### MCP-PLAN-24 — The `ui-board-reviewed` step can be marked not applicable through `releasePlan.notApplicable` like any other built-in step
- **kind:** req
- **depends:** MCP-PLAN-7, MCP-PLAN-21

A `notApplicable` entry keyed `ui-board-reviewed` makes the step `not-applicable` with the declared reason as evidence, and the release is then complete without it. The id is known to the `releasePlan` validation (`notApplicable`, `move`, `after`/`before`) in every project, whether or not the step is present: a project without `stack/ui` that names it gets no startup failure and no effect.

### MCP-PLAN-13 — An `executed-tests` drop stays `manual` until the user explicitly accepts the reason
- **kind:** req
- **depends:** MCP-PLAN-12

When the current count is below the baseline the step is `manual`, and the evidence states both counts and both pipeline ids. The instruction tells the Architect to list the milestone's merged MRs that removed test files or touched build or CI files and to put both counts and those suspects in front of the user. The step is passed in `confirmed` only after the user explicitly accepts the reason, never on the Architect's own judgment, and `confirmed` is accepted for the step in this state. No textual declaration (an MR description line or a config key) turns a drop into `done`.

### MCP-PLAN-5 — The `tag-and-release` and `milestone-reconciled` steps check for the finished artifacts
- **kind:** req

`tag-and-release` is done only when an annotated tag AND its Release object exist (created together by `release_create`). `milestone-reconciled` is done when the milestone is closed; `milestone_close` refuses while items are open, and the reconcile script is the instruction. `publish` is done when the newest pipeline on the tag is `success`.

### MCP-PLAN-14 — The `local-sweep` step is the last built-in release step, manual, and follows `publish`
- **kind:** req
- **depends:** MCP-PLAN-2, MCP-PLAN-3, MCP-PLAN-21

`release_plan` lists `local-sweep` after `publish` as its final built-in step, whether or not the conditional `ui-board-reviewed` step (MCP-PLAN-21) is present. It is `manual` and has no host check, so it is never reported `done` by the tool; the caller passes it in `confirmed` once the action below was run. Its instruction text names the release branch `chore/release-v<X.Y.Z>` for the version asked about.

### MCP-PLAN-15 — The `local-sweep` action first cleans the release branch's own worktrees and local branch with the task-cleanup script
- **kind:** req
- **depends:** MCP-PLAN-14

The instruction tells the caller to run `sh .claude/tooling/task-cleanup.sh chore/release-v<X.Y.Z>`. The release branch is not a Task, so closing a Task never runs that cleanup for it; this step is the only place it happens. Every safety rule of the task-cleanup script applies unchanged to this call, and the step widens none of them.

### MCP-PLAN-16 — The `local-sweep` action then removes everything already merged into the default branch and lists the rest, with the reason, for the caller to decide
- **kind:** req
- **depends:** MCP-PLAN-15

After the cleanup, the instruction tells the caller to run the removing mode of `tooling/task-cleanup.sh`. It removes every clean, unlocked linked worktree whose HEAD is merged into the default branch, every orphan folder under `.claude/worktrees/`, and every local branch merged into the default branch. Each remaining linked worktree and local branch is listed with the reason it stays: an unmerged HEAD or branch, uncommitted changes, untracked files, a lock, or a folder that could not be deleted. The criterion is "merged into the default branch", never "commits are on a remote ref".
The instruction tells the caller to run it only when no execution sub-session of this project is live (a just-spawned worktree sits at the default branch tip and counts as merged). The caller then decides on each listed item itself, removing it only when its work is known to be finished or worthless, and asks the owner about any item it cannot decide.

### MCP-PLAN-17 — The `local-sweep` step can be marked not applicable through `releasePlan.notApplicable` like any other step
- **kind:** req
- **depends:** MCP-PLAN-7, MCP-PLAN-14

A `notApplicable` entry keyed `local-sweep` makes the step `not-applicable` with the declared reason as evidence, and the release is then complete without it.

### MCP-PLAN-6 — The `adoption-notes` step is always manual and only reports the notes file as evidence
- **kind:** req

The declared `adoptionNotesPath` file's existence is evidence, never a pass. The instruction names the `milestone-reconcile-adoption.sh` undercount check, to be confirmed once run.

### MCP-PLAN-7 — A project declares release-plan differences in its own validated `releasePlan` config block
- **kind:** req

The block is validated at server startup; an unknown key, step id or placeholder fails the server naming it. Keys: `notApplicable` (`{"<step id>": "<reason>"}`, reported `not-applicable`), `steps` (added steps), `move` (reorders, applied after the inserts), `adoptionNotesPath` (for example `adoption/{tag}.md`) and `expectedSettings`. Strings may use `{version}`, `{tag}`, `{branch}` (the release branch) and `{default}`.

### MCP-PLAN-8 — An added release step names its position and an optional check of one of two kinds
- **kind:** req

An added step is `{id, title, instruction, after | before, check}`; without `after`/`before` it is placed at the end. `check` is optional: `{"kind":"pipeline-job","job":"<CI job>","ref":"<ref>"}` (the newest pipeline of `ref`, default the release branch, that contains the job; its status must be `success`) or `{"kind":"mr-merged","sourceBranch":"<branch>"}`. Without a check the step is manual.

### MCP-PLAN-9 — `expectedSettings` names the five project settings the `merge-gate-settings` step compares with the host
- **kind:** req

They are `mergeMethod`, `squashOption`, `removeSourceBranchAfterMerge`, `onlyAllowMergeIfPipelineSucceeds` and `onlyAllowMergeIfAllDiscussionsAreResolved`. With none declared the step is manual and shows the live values as evidence.

### MCP-PLAN-10 — This repository's own release plan marks two steps not applicable and adds its own preconditions
- **kind:** info

The block lives in `.claude/mcp-gitlab-config.json`: steps 6 and 7 are not applicable; the rule-hit report, `assemble-cores`, the `revendor-rehearsal` job and the local `contract-check` are preconditions; the re-vendor follows the tag; the tag and Release are created together by construction.
