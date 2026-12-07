<!-- VENDORED from agent-core@v2.48.0 — do not edit here; open a task in agent-core -->
# Recommended `workflow:rules` for a consumer's `.gitlab-ci.yml`

A consumer owns the `workflow:` section of its own `.gitlab-ci.yml`. This file ships the recommended
block as guidance only: `bootstrap.sh` never writes or rewrites a `workflow:` section, so a consumer
copies the block in by hand (or at least the `task/*` rule, which is the one that removes the wasted
pipelines). Adjust the release-branch rule to the project's own release-branch name.

What the block gives, in one line each:

* a pipeline created through the API for one on-demand job (the variable `ONDEMAND_JOB` is set on the `api` source, see the UI layers) runs
  even on a task branch, because the first rule lets it through; a project that selects no UI layer needs no such rule;
* a merge-request pipeline and a release tag pipeline run, because the merge gate and the release read them;
* a push to a task branch never starts a pipeline, so neither the pipeline on branch creation (a sha equal to the
  default branch) nor the push pipeline beside the merge-request pipeline on one sha exists, whatever the order of
  branch creation, first push and merge-request creation;
* a push to the release branch runs even with a merge request open, because its push pipeline carries the push-only
  release-checkpoint jobs (a dependency audit, a UI `*-release` job) that never run in a merge-request pipeline;
* a push to any other branch runs only while no merge request is open for it.

The order is the contract: the release-branch rule stands before the open-merge-request rule, or that rule drops it.

<!-- id: recommended-block -->
## The block

```yaml
workflow:
  rules:
    # API pipeline created for one on-demand job: runs on any branch, ahead of the task-branch rule below.
    - if: '$CI_PIPELINE_SOURCE == "api" && $ONDEMAND_JOB'
    # Merge-request pipeline: the one pipeline the merge gate reads.
    - if: '$CI_PIPELINE_SOURCE == "merge_request_event"'
    # Release tag vX.Y.Z: the release reads this pipeline.
    - if: '$CI_COMMIT_TAG =~ /^v[0-9]+\.[0-9]+\.[0-9]+$/'
    # Task branch push: never, it would be a branch-creation pipeline or a duplicate of the merge-request pipeline.
    - if: '$CI_COMMIT_BRANCH =~ /^task\//'
      when: never
    # Release branch push: its push pipeline carries the push-only release-checkpoint jobs; must stand before the next rule.
    - if: '$CI_COMMIT_BRANCH =~ /^chore\/release-v[0-9]+\.[0-9]+\.[0-9]+$/'
    # Other branch push with a merge request open: the merge-request pipeline covers the same sha.
    - if: '$CI_COMMIT_BRANCH && $CI_OPEN_MERGE_REQUESTS'
      when: never
    # Other branch push without a merge request: nothing else covers it, so it runs.
    - if: '$CI_COMMIT_BRANCH'
```
