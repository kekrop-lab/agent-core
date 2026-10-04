### MCP-PLAN-1 — `release_plan` is an Architect-only, read-only, stateless tool that reports every release step and the next action
- **kind:** req

Input: `version` (`X.Y.Z` or `vX.Y.Z`), optional `confirmed` (ids of manual steps the caller has done) and `explain` (ids whose instruction text to include). Output: every step with `state` (`done`, `pending`, `manual` or `not-applicable`) and one line of `evidence`, a `summary` count, and the next action as one instruction (`next`, `nextAction`): the first step that is `pending` or `manual`. It mutates nothing and keeps nothing between calls.

### MCP-PLAN-2 — A step the tool cannot verify is `manual`, and a step's state comes only from its own check or `confirmed`
- **kind:** req

A step it cannot verify is `manual`, never guessed `done`; a GitLab failure while checking one step degrades that step to `manual` with the failure as evidence. There is no implication between steps: nothing is reported `done` because a later step is done. `confirmed` is the caller's word for a manual step on that call only. The release is complete only when no step is `pending` or `manual`.

### MCP-PLAN-3 — The built-in release steps run in a fixed order, each either checked against the host or manual
- **kind:** info

1 `milestone-work-complete` (check), 2 `findings-read` (manual, never blocks), 3 `cut-branch` (check), 4 `docs-actualized` (check where it can, else manual), 5 `merge-gate-settings` (check against `expectedSettings`, else manual), 6 `version-file` (manual), 7 `release-verification` (manual), 8 `expensive-tier` (check), 9 `adoption-notes` (manual always), 10 `release-mr-merged` (check), 11 `milestone-reconciled` (check), 12 `release-notes` (manual), 13 `tag-and-release` (check), 14 `publish` (check).
Steps and instruction texts live in `tooling/mcp-gitlab/tools/lib/release-plan-steps.cjs`, host reads in `release-plan-checks.cjs`.

### MCP-PLAN-4 — The `expensive-tier` step requires the newest pipeline of the release branch for its head commit to be `success`
- **kind:** req

It considers the release branch's branch pipelines plus the release MR's pipelines. A running pipeline and an awaiting-action pipeline each get their own instruction rather than a pass.

### MCP-PLAN-5 — The `tag-and-release` and `milestone-reconciled` steps check for the finished artifacts
- **kind:** req

`tag-and-release` is done only when an annotated tag AND its Release object exist (created together by `release_create`). `milestone-reconciled` is done when the milestone is closed; `milestone_close` refuses while items are open, and the reconcile script is the instruction. `publish` is done when the newest pipeline on the tag is `success`.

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

The block lives in `.claude/mcp-gitlab-config.json`: steps 6 and 7 are not applicable; the rule-hit report, `assemble-cores`, the behavioural pre-release run, the `revendor-rehearsal` job and the local `contract-check` are preconditions; the re-vendor follows the tag; the tag and Release are created together by construction.
