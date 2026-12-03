### CI-WFR-1 — The vendored CI guidance recommends one `workflow:rules` block and does not write it into a consumer's file
- **kind:** req
- **depends:** CI-WFR-3

The vendored CI guidance ships a recommended `workflow:rules` block with the reason for each rule. A consumer owns its own `workflow:` section: agent-core ships the block as guidance only and never writes or rewrites it in a consumer's `.gitlab-ci.yml`. The adoption entry tells a consumer to add the block, or at least the rule of CI-WFR-3.

### CI-WFR-2 — In the recommended block, a merge-request pipeline and a release tag `vX.Y.Z` pipeline run
- **kind:** req

A pipeline whose source is `merge_request_event` runs. A tag pipeline runs when the tag matches `vX.Y.Z` (three dot-separated numbers). These are the pipelines the merge gate and the release read.

### CI-WFR-3 — In the recommended block, a push to a `task/*` branch never starts a pipeline
- **kind:** req

A push pipeline on a branch matching `task/*` is dropped (`when: never`), whatever the order of branch creation, first push and merge-request creation. Two kinds of pipeline are removed with it: the branch-creation pipeline, run on a sha equal to the default branch, and the duplicate push pipeline beside the merge-request pipeline on one sha. No gate reads either of them; the merge-request pipeline is the one a gate reads.

### CI-WFR-4 — In the recommended block, a push to the release branch `chore/release-vX.Y.Z` runs
- **kind:** req
- **depends:** CI-WFR-3, VEN-DEPCHK-2

A push pipeline on a branch matching `chore/release-vX.Y.Z` runs, even while a merge-request is open for it. Its push pipeline carries the push-only release-checkpoint jobs, for example `java-dependency-check` (VEN-DEPCHK-2) and the UI `*-release` jobs, which never run on a merge-request pipeline. This rule stands before the open-merge-request rule for other branches, or that rule would drop it.

### CI-WFR-5 — In the recommended block, a push to any other branch never starts a pipeline while a merge-request is open for it, else it runs
- **kind:** req
- **depends:** CI-WFR-3, CI-WFR-4

For a branch push matching neither CI-WFR-3 nor CI-WFR-4: when `$CI_OPEN_MERGE_REQUESTS` is set the push pipeline is dropped, because the merge-request pipeline covers the same sha; when no merge-request is open it runs.

### CI-WFR-6 — In the recommended block, an API pipeline that names `ONDEMAND_JOB` runs, ahead of the `task/*` rule
- **kind:** req
- **depends:** CI-WFR-3, UI-WEB-142

The first rule of the block is `- if: '$CI_PIPELINE_SOURCE == "api" && $ONDEMAND_JOB'`, which lets a pipeline created for one on-demand job run (UI-WEB-142). Without it the `task/*` rule drops that pipeline, because an `api` pipeline on a branch has `CI_COMMIT_BRANCH` set and the Designer works on a task branch.
A project that selects no UI layer needs no such rule.
