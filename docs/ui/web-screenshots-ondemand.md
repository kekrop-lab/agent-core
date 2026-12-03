### UI-WEB-135 — The job `ui-web-screenshots-ondemand` runs only in an API pipeline that names it in `ONDEMAND_JOB`
- **kind:** req
- **depends:** UI-WEB-33, UI-WEB-34, UI-WEB-35, UI-WEB-136

`.claude/stack/ui-web/ci/ui-web-screenshots-ondemand.yml` defines `ui-web-screenshots-ondemand` in the `verify` stage with `needs: [ui-web-image-build]`. It extends `.ui-web-screenshots-defaults` and then the hook of UI-WEB-136, so its image is the `UI_WEB_IMAGE` of the other two screenshot jobs (UI-WEB-35).
Its only rule is `$CI_PIPELINE_SOURCE == "api" && $ONDEMAND_JOB == "ui-web-screenshots-ondemand"`, automatic and with no `changes` filter. The job is in no merge request, push, tag or release pipeline, and in no `api` pipeline that does not name it.
It is not `interruptible`, so GitLab's cancelling of redundant pipelines never cancels it.

### UI-WEB-136 — The job extends the empty project hook `.ui-web-screenshots-ondemand-project`, and the layer sets no `resource_group`
- **kind:** req
- **depends:** UI-WEB-35, UI-WEB-135, UI-LAY-8, CI-FP-4

The job extends `.ui-web-screenshots-ondemand-project` last, so a value set there wins. The hook is empty in the layer, and `bootstrap.sh` seeds it once into the consumer's `.gitlab-ci.yml` outside the managed block, as it seeds the hook of every other job of the layer.
The hook is where the consumer sets `resource_group`, `tags`, `UI_RENDER_WORKERS` (UI-LAY-8) and `UI_WEB_IMAGE`, the last with the value of the hooks of the other two screenshot jobs (UI-WEB-35). No fragment of the layer sets a `resource_group`.

### UI-WEB-137 — The mode `ondemand` of the job script installs, builds Storybook and runs `compare` for the named elements only
- **kind:** req
- **depends:** UI-WEB-33, UI-WEB-41, UI-WEB-42, UI-WEB-49, UI-WEB-126, UI-WEB-134, UI-WEB-138

`sh .claude/stack/ui-web/tooling/ui-web-screenshots-job.sh ondemand` is the script of the job. It runs in this order: the version preflight (UI-WEB-49), the reading and the check of the element list (UI-WEB-138), the install of the consumer's dependencies (UI-WEB-42), the Storybook build with the command of UI-WEB-33, and `compare --elements ui-web-screenshots/elements.txt --out ui-web-screenshots`.
It never runs `select`, never passes `--release` and never passes `--renderer` (UI-WEB-41). Its stories are judged as in any run without `--release` (UI-WEB-126), and its exit status is that of the step that ended it: 0 clean, 1 findings, 2 a usage error or a bad config.

### UI-WEB-138 — The elements come from `UI_WEB_ONDEMAND_ELEMENTS`, and an ID that is no palette element is exit 2 before the install
- **kind:** req
- **depends:** UI-WEB-32, UI-WEB-137, UI-PAL-1

The variable `UI_WEB_ONDEMAND_ELEMENTS` holds element IDs separated by commas. The job writes them, sorted and without duplicates, one per line, to `ui-web-screenshots/elements.txt`. An unset or empty variable, or an entry that is not an element ID, is exit 2 naming the problem.
`node .claude/stack/ui-web/tooling/ui-web-screenshots.cjs check-elements --elements <file> [--root <dir>]` checks every ID against the palette of the tree at `--root` (default the current directory). It reads only the linkage config and the palette passports there, and builds no code linkage map, so a tree holding just those files is enough. An ID that is no element of the palette is exit 2 naming every such ID; with every ID valid it prints one OK line and exits 0.
The job runs it before the install, so a refused list builds no Storybook and starts no browser.

### UI-WEB-139 — The job publishes the same artifact layout and the same findings as the merge request job, for the named elements
- **kind:** req
- **depends:** UI-SCB-2, UI-WEB-30, UI-WEB-68, UI-WEB-128, UI-WEB-137

The `ui-web-screenshots/` directory is published as UI-WEB-68 says, on a green job and on a red one alike, with the 14-day expiry of the other two screenshot jobs. It holds the element list, the proposed baselines `<ID>/<state>.png` (UI-SCB-2), the story images and the difference images, of the named elements only. No Storybook build is published (UI-WEB-128).
The findings and their order are those of UI-WEB-30. A `STALE-BASELINE` or a `MISSING-BASELINE` turns the job red, and the proposed baselines are in the artifact all the same.

### UI-WEB-140 — The job prints one timing line for each of its steps that ran
- **kind:** req
- **depends:** UI-WEB-137

After each of the steps `install`, `build` and `render` (the `compare`) the job prints `ui-web-screenshots-ondemand: phase <step> <N>s`, N being the whole seconds the step took. A step that did not run prints no line.
The lines are informational: they change no finding, no file and no exit code.

### UI-WEB-141 — A baseline the job proposes is as valid as one of the full job, and committed unchanged it clears the next full run for that element
- **kind:** req
- **depends:** UI-WEB-25, UI-WEB-26, UI-WEB-28, UI-WEB-33, UI-WEB-34, UI-WEB-35, UI-WEB-139

A proposed baseline is the rendering of the Designer's sample (UI-WEB-25) by the engine and the image of the full job, within the tolerance of UI-WEB-28, which is unchanged. Committed unchanged as `design/baselines/<state>.png` of the entity folder, it makes the next `ui-web-screenshots` run for that element print no `STALE-BASELINE` and no `MISSING-BASELINE`.
The job writes no baseline itself (UI-WEB-26), and its pipeline is no merge check: only the pipelines of UI-WEB-33 and UI-WEB-34 judge a merge.

### UI-WEB-142 — The on-demand pipeline is an API pipeline with two variables, and holds the layer image build and the on-demand job alone
- **kind:** req
- **depends:** UI-WEB-135, UI-WEB-138, UI-WEB-143, UI-WEB-144

The pipeline is created through the GitLab API on the branch with `ONDEMAND_JOB=ui-web-screenshots-ondemand` and `UI_WEB_ONDEMAND_ELEMENTS`. In it, every job of a layer fragment except the on-demand job and `ui-web-image-build` has the leading rule `- if: '$CI_PIPELINE_SOURCE == "api" && $ONDEMAND_JOB'` with `when: never`.
So the pipeline holds `ui-web-image-build`, which builds the layer image when it is absent, and the on-demand job, and no other job of a layer. A project variable named `ONDEMAND_JOB` changes no merge request, push or tag pipeline, because the rule names the `api` source.

### UI-WEB-143 — The exclusion rule stands on every job of every fragment under `ci/` that core and the layers ship, but the two
- **kind:** req
- **depends:** UI-WEB-142

Every job defined in a file under a `ci/` directory of core or of a layer (`stack/ui-web`, `stack/ui-react-native`, `stack/ui`, `stack/angular`, `stack/java`, `stack/docs` and the others) carries the rule of UI-WEB-142 first, whatever layers a consumer selects; the job's other rules follow it unchanged. A job with no `rules` gets that rule and then `- when: on_success`.
The exceptions are `ui-web-screenshots-ondemand` and `ui-web-image-build`. A layer test reads every such file and fails on a job that lacks the rule or on a job that is excepted without being listed.

### UI-WEB-144 — A consumer excludes its own jobs, and lets the API pipeline through its `workflow:rules`, by two entries
- **kind:** req
- **depends:** UI-WEB-142, UI-WEB-143, CI-WFR-3, CI-WFR-6

A project of a UI layer puts the rule of UI-WEB-142 first in the `rules` of every job of its own (a job with no `rules` gets it and then `- when: on_success`), and the rule of CI-WFR-6 first in its `workflow:rules`. A job of its own that `needs` an excluded job carries the rule too, or GitLab refuses to create the pipeline.
A consumer that does neither still gets a correct on-demand job and artifact, besides every job of its own that the rule did not exclude; on a `task/*` branch under the recommended block of CI-WFR-3 without the second entry, GitLab creates no pipeline at all.

### UI-WEB-145 — The layer README recommends two render resource groups, and states that screenshots and accessibility no longer overlap
- **kind:** req
- **depends:** UI-LAY-8, UI-LAY-11, UI-WEB-136

`stack/ui-web/README.md` recommends exactly two groups, set as `resource_group` in the project hooks: one shared by the render jobs of full pipelines (`.ui-web-screenshots-project`, `.ui-web-screenshots-release-project`, `.ui-web-board-project`, `.ui-web-board-release-project`, `.ui-web-a11y-project` and `.ui-web-a11y-release-project`), and one for `.ui-web-screenshots-ondemand-project` alone.
It gives the reason: a group has no priority, so an on-demand job in the shared group waits behind whole pipelines, and in a group of its own it waits for other on-demand jobs only. It states the cost: in a full pipeline the screenshot and accessibility jobs no longer run side by side.
At most two render jobs run at once (UI-LAY-8 to UI-LAY-11), one in each group, so one slot always belongs to on-demand jobs.

### UI-WEB-146 — The on-demand run needs only the agent's own clone and the GitLab API access it already has, and no self-hosted feature
- **kind:** info
- **depends:** UI-WEB-35, UI-WEB-136, UI-WEB-142, MCP-PIPE-13

The run creates a pipeline with variables on a branch, reads its jobs and downloads a job artifact, all through the GitLab API, and reads the palette of the pushed commit from the agent's own git clone (MCP-PIPE-13). It adds no runner, no registry beyond the layer image the project builds for its other jobs (UI-WEB-35), and no instance setting, so it works on gitlab.com and on a self-hosted instance, from any host an agent runs on.
The job runs on the project's runner like the other screenshot jobs, and a runner `tags` list belongs in its hook (UI-WEB-136).

### UI-WEB-147 — A browser test of this repository proves the on-demand baselines clear the next full run on a fixture palette
- **kind:** req
- **depends:** UI-WEB-26, UI-WEB-33, UI-WEB-137, UI-WEB-141

A test run in the layer image with the real browser by the `playwright` test group, never with `--renderer`, uses a fixture palette of two elements that have a sample and a committed baseline each. It changes the sample of one, and a full `compare` prints `STALE-BASELINE` for it. It runs the mode `ondemand` for that element, with the install and the Storybook build set by `UI_WEB_INSTALL` and `UI_WEB_STORYBOOK_BUILD` to fixture commands.
It checks that the other element has no file in the output, copies the proposed baseline unchanged into the fixture's `design/baselines`, and a full `compare` on the fixture then prints no `STALE-BASELINE` and no `MISSING-BASELINE` and exits 0.

### UI-WEB-148 — The layer's tests prove the job, its refusal, its absence from other pipelines, its hook and the exclusion rule
- **kind:** req
- **depends:** UI-WEB-135, UI-WEB-136, UI-WEB-138, UI-WEB-143

The tests of the layer prove: the job renders only the named elements; an unknown ID is exit 2 before the install and before any render; the job is in no merge request, push, tag or release pipeline and in no `api` pipeline without `ONDEMAND_JOB`; the job extends `.ui-web-screenshots-ondemand-project`; the hook is seeded into a consumer; and every job of UI-WEB-143 but the two exceptions carries the exclusion rule.

### UI-WEB-149 — The three jobs of the managed block that `bootstrap.sh` writes carry the exclusion rule too, and `sync-instructions` stays manual and non-blocking
- **kind:** req
- **depends:** UI-WEB-142, UI-WEB-143, TOOL-IMG-13

`agent-core-base-image-build`, `instructions-drift` and `sync-instructions`, the jobs of the managed block in the consumer's `.gitlab-ci.yml`, carry the rule of UI-WEB-142 first, so none of them runs in the on-demand pipeline. Their other rules follow it unchanged.
`sync-instructions` stays a manual job with `allow_failure: true`, so it never blocks a pipeline. A test reads the block `bootstrap.sh` writes and fails on one of the three jobs that lacks the rule.
