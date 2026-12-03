### CI-FP-1 — A heavy per-commit job declares the paths it reads and on a merge request pipeline runs only when the merge request changes one of them
- **kind:** req

A heavy per-commit job is one whose run costs minutes of runner time on every commit (an install, a build, a browser run). Such a vendored job carries a `rules:` entry that matches a merge-request-event pipeline only when the merge request changes at least one path of the job's own input list, compared with the default branch. A merge request that changes none of them gets a pipeline without the job.
A consumer-owned heavy per-commit job follows the same shape.

### CI-FP-2 — The input list of a job always includes the job's own machinery and errs wide
- **kind:** req
- **depends:** CI-FP-1

Besides the paths the job reads, the list always names the job's CI fragment, the layer's directory under `.claude/stack/<layer>/` (its tooling and config schema), `.gitlab-ci.yml`, the package manifest and the lock file the job installs from, and the layer's config files. A change to any of them can change the job's verdict, so it must run the job.
A path the job might read is in the list. No folder is assumed inert by its name: `docs/` may hold mockups or a requirements package that a job reads, so a docs folder as a whole is never excluded.

### CI-FP-3 — A filtered job runs with no input filter on the default-branch push pipeline, and on release-branch and tag pipelines where its rules include them
- **kind:** req
- **depends:** CI-FP-1, UI-BRD-70, UI-BRD-71

A job that has the input filter of CI-FP-1 also has a `rules:` entry for a push to the default branch with no filter, so every such job runs there whatever files the commit changed, and a wrong input list is caught there. On a release-branch or tag pipeline it runs with no filter wherever its rules already include that pipeline. Only the merge-request-event entry carries the input filter.
A job that has no report-only mode keeps none: when it runs it blocks, and the filter only decides whether it is in the pipeline. The two board jobs are the exception: on a merge request pipeline the filter offers them as manual jobs that never block (UI-BRD-70), and the push rule of the React Native board makes it a manual job (UI-BRD-71).

### CI-FP-4 — The layout-dependent part of the input list is a consumer-set override with a documented default
- **kind:** req
- **depends:** CI-FP-2

Where the paths a job reads depend on the consumer's layout (style sources, token sources, stories, mockups), the fragment reads that part from a value the consumer sets, and the layer's documentation states the default and how to override it. The machinery part of CI-FP-2 is not overridable.

### CI-FP-5 — The light guard jobs stay unconditional
- **kind:** req
- **depends:** CI-FP-1, UI-WEB-142

The jobs that read docs or requirement IDs and cost seconds (`docs-facts-check`, `ui-linkage-check`, `ui-locale-check`, `ui-structure-check`, `requirements-change-gate` and the `docs-linked-*` jobs) carry no input filter: wherever their other rules put them, a merge request pipeline included, they run whatever files the merge request changes, except in the on-demand pipeline of UI-WEB-142, which holds none of them.

### CI-FP-6 — A job left out of a merge request pipeline by its filter is not a failure of the merge gate
- **kind:** req
- **depends:** CI-FP-1, MCP-MR-39

A pipeline that is green without the job passes the pipeline leg of the merge gate. A job that carries the input filter is never declared as a barrier job: the scope of a barrier job lives inside the job, never in `rules:` or `changes:` (MCP-MR-39), so a barrier job that no covered pipeline holds is refused.

### CI-FP-7 — A wrong input list lets a merge request merge unchecked, and the default-branch pipeline catches it after the merge
- **kind:** info
- **depends:** CI-FP-1, CI-FP-2, CI-FP-3

This is the accepted price of the fast path: a path the job reads but its list omits lets a merge request merge with the job skipped, and the pipeline of the default branch, which runs the job unconditionally, turns red right after the merge. The remedy is to add the path to the list, which is why the list errs wide (CI-FP-2).
