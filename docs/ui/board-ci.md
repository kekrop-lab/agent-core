### UI-BRD-70 — On a merge request pipeline `ui-web-board` and `ui-react-native-board` are manual jobs that never block, and a project variable makes them automatic
- **kind:** req
- **depends:** UI-BRD-17, UI-BRD-18, UI-BRD-20, UI-BRD-21, CI-FP-1, CI-FP-4

Where the input filter of UI-BRD-20 or UI-BRD-21 matches, the merge-request-event rule gives the job `when: manual` and `allow_failure: true`, so the pipeline does not wait for it: the job runs only when it is played, and the run exposes the board as UI-BRD-17 says. Where the filter matches nothing, the pipeline holds no such job.
The variable `UI_WEB_BOARD_AUTO` (web) or `UI_RN_BOARD_AUTO` (React Native), set to `true` as a CI/CD variable of the project or its group, gives the job as an automatic job that blocks when it fails, under the same filter. It is unset by default, and any value other than `true` leaves the job manual.

### UI-BRD-71 — On a push to the default branch `ui-web-board` is automatic and `ui-react-native-board` is manual, and `UI_RN_BOARD_AUTO` makes the second automatic
- **kind:** req
- **depends:** UI-BRD-17, UI-BRD-18, UI-BRD-50, UI-BRD-55, UI-BRD-70

The push rule of `ui-web-board` is automatic with no input filter, in the incremental mode of UI-BRD-50; `UI_WEB_BOARD_AUTO` has no effect on it.
The push rule of `ui-react-native-board` has no input filter and gives `when: manual` and `allow_failure: true`, because the job cannot reuse the Storybook build of a screenshot job (UI-BRD-55): the job runs when it is played. `UI_RN_BOARD_AUTO` set to `true` as a CI/CD variable (UI-BRD-70) gives it as an automatic job that blocks when it fails, building as it builds on a merge request.

### UI-BRD-72 — The jobs `ui-web-board-release` and `ui-react-native-board-release` build the board automatically on a release branch push and on a release tag push
- **kind:** req
- **depends:** UI-BRD-12, UI-BRD-17, UI-BRD-18, UI-BRD-30, UI-BRD-70, UI-WEB-34, UI-WEB-49

`ui-web-board-release` (in `ui-web-board.yml`) and `ui-react-native-board-release` (in `ui-rn-board.yml`) have a `rules:` entry for a push to a branch `chore/release-vX.Y.Z` and one for a push of a tag `vX.Y.Z`, as `ui-web-screenshots-release` has (UI-WEB-34), and no other: never a merge request or any other branch. The entries carry no input filter and no `when:` or `allow_failure:`, so the job is automatic and a failed build fails it.
Each job extends the defaults of its board job and then its own project hook, `.ui-web-board-release-project` or `.ui-react-native-board-release-project`, runs on the same image and publishes the same artifact with `expose_as` as the job of UI-BRD-17 or UI-BRD-18. It installs the dependencies and builds Storybook as UI-BRD-30 and UI-BRD-18 say. `ui-web-board-release` begins with the version preflight of UI-WEB-49; `ui-react-native-board-release` has none, as it runs no browser (UI-BRD-12).

### UI-BRD-73 — A release board job builds in the delta mode, which needs git in its image and network access to `origin`
- **kind:** req
- **depends:** UI-BRD-38, UI-BRD-40, UI-BRD-42, UI-BRD-44, UI-BRD-72, MCP-PLAN-23

`ui-web-board-release` and `ui-react-native-board-release` run `ui-board.cjs build` in a git work tree, so the marks of UI-BRD-40 and the page `delta.html` of UI-BRD-42 are built against the previous release tag of UI-BRD-38, the one before the tag on a tag pipeline.
The clone of a pipeline is shallow, so the build deepens it first and fetches the tags from `origin` (UI-BRD-44): the image holds `git`, and the runner reaches `origin` over the network. A fetch that fails is exit 2 of the job (UI-BRD-44), never a board with no marks.
The release plan sends the owner to the artifact of these jobs on the release branch pipeline (MCP-PLAN-23).

### UI-BRD-74 — Every board job passes the creation time of its pipeline as `--build-time`
- **kind:** req
- **depends:** UI-BRD-45, UI-BRD-47, UI-BRD-72

`ui-web-board`, `ui-web-board-release`, `ui-react-native-board` and `ui-react-native-board-release` run `ui-board.cjs build` with `--build-time` set to the value of the predefined variable `CI_PIPELINE_CREATED_AT`, which is UTC in the form UI-BRD-45 takes. The pages of every board of one pipeline therefore show one build time, and a rerun of a job shows the time of the pipeline and not the time of the rerun.

### UI-BRD-75 — An intermediate board is the artifact of a manual board job on a merge request pipeline or, for React Native, on the default-branch pipeline, played by the Architect
- **kind:** info
- **depends:** UI-BRD-17, UI-BRD-20, UI-BRD-21, UI-BRD-70, UI-BRD-71, MCP-PIPE-4

A manual board job (UI-BRD-70, UI-BRD-71) exists in two places only: the merge request pipeline, which is the head pipeline of an open merge request, and the default-branch push pipeline of React Native. It is played with `job_play` (MCP-PIPE-4); the artifact is then exposed as UI-BRD-17 says, on the merge request for a merge request pipeline.
A task branch's own push pipeline holds no board job, so a branch with no open merge request has none to play. A merge request pipeline whose filter of UI-BRD-20 or UI-BRD-21 matched nothing holds none either.
The web default-branch board is automatic (UI-BRD-71), and its artifact is on the latest default-branch pipeline.

### UI-BRD-76 — The rules of `ui-web-board` are a merge request pipeline, filtered and manual, and a push to the default branch, unfiltered and automatic
- **kind:** req
- **depends:** UI-BRD-17, UI-BRD-20, UI-BRD-70, UI-BRD-71, UI-BRD-72

The `rules:` of `ui-web-board` are a merge request pipeline, filtered as UI-BRD-20 says and manual as UI-BRD-70 says, and a push to the default branch with no filter, automatic as UI-BRD-71 says. A release pipeline is not among them: its job is `ui-web-board-release` (UI-BRD-72).
