### TOOL-IMG-1 — A job agent-core ships runs on a prebuilt image of the running project's own registry and installs no tool
- **kind:** req
- **depends:** VEN-CTR-1

Every job of the managed block of `.gitlab-ci.yml` and of every layer's CI fragment runs on a prebuilt, versioned image that already holds the tools the job needs. The job script runs no `apk add`, no `npm install`, `pnpm add` or `yarn add` of a tool, and no `curl | sh`.
The one install a job still runs is the project's own dependencies from its lockfile with the lockfile frozen.
The images are built by the pipeline of the project that runs the job, with the template of VEN-CTR-1, and stored in that project's own Container Registry. A consumer's pipeline therefore builds the shipped images it needs, and this repository's pipeline builds the same images for its own use.
Outside this rule are the jobs whose image the consumer chooses and that install nothing (`java-verify`, `java-agent-layers-check`, `java-qodana`, `java-dependency-check`) and the builder image of the template itself.

### TOOL-IMG-2 — `agent-core-base` holds Node 26, bash, git, coreutils and curl and is the image of every job that needs no more
- **kind:** req
- **depends:** TOOL-IMG-1

`agent-core-base` is the image of the two jobs `bootstrap.sh` generates (`instructions-drift`, `sync-instructions`) and of every layer job whose tools are within it: `docs-facts-check`, `docs-linked-fetch`, `docs-linked-compare`, `docs-linked-compare-release`, `requirements-change-gate`, `ui-linkage-check`, `ui-locale-check`, `ui-structure-check`, `angular-structure`, `react-structure`, `java-verified-tree-probe` and `tooling-weakened-tests`.
The set follows what each job's script uses: Node for the layer scripts and for `sync-instructions`, `git` for the jobs that read history or run `git ls-files`, `curl` for the verified-tree probe and `sync-instructions`, and `coreutils` for the GNU `sha256sum -c --strict` of `instructions-drift`.
A layer whose jobs need a tool beyond these has an image of its own and does not extend this one.

### TOOL-IMG-3 — `agent-core-ui-web` carries the browser and every pinned tool of the web layer and is the image of all its jobs
- **kind:** req
- **depends:** TOOL-IMG-1, UI-WEB-22, UI-FMT-3, UI-FMT-4, UI-BRD-30, UI-BRD-34, UI-BRD-72

The image is built on the official Playwright image of the Playwright version recorded in UI-WEB-22, so the browser build of that version is in it. It adds Node, Playwright, `@axe-core/playwright`, axe-core, stylelint, Style Dictionary, Prettier (UI-FMT-3), pnpm and Yarn, each at the exact version of the README table of UI-WEB-22. It holds no Storybook: Storybook is a dependency of the consumer's project, installed from its lockfile.
It is the image of `ui-web-tokens`, `ui-web-stylelint`, `ui-web-icons`, `ui-web-screenshots`, `ui-web-screenshots-release`, `ui-web-a11y`, `ui-web-a11y-release`, `ui-web-format` (UI-FMT-4), `ui-web-board` and `ui-web-board-release`, which install the consumer's dependencies, build its Storybook and open its stories in the browser (UI-BRD-30, UI-BRD-34, UI-BRD-72).
A test keeps every version in its Dockerfile equal to the table.

### TOOL-IMG-4 — `agent-core-ui-react-native` carries the browser and every pinned tool of the React Native layer and is the image of all its jobs
- **kind:** req
- **depends:** TOOL-IMG-1, UI-BRD-72, UI-RN-35, UI-FMT-3, UI-FMT-5

The image is built on the official Playwright image of the Playwright version recorded in UI-RN-35, so the browser build of that version is in it. It adds Node, Playwright, `@axe-core/playwright`, axe-core, ESLint, `@typescript-eslint/parser`, TypeScript, Prettier (UI-FMT-3), pnpm and Yarn, each at the exact version of the README table of UI-RN-35. It holds no Storybook and no react-native-web: both are dependencies of the consumer's project, installed from its lockfile.
It is the image of `ui-react-native-tokens`, `ui-react-native-lint`, `ui-react-native-screenshots`, `ui-react-native-screenshots-release`, `ui-react-native-a11y`, `ui-react-native-a11y-release`, `ui-react-native-format` (UI-FMT-5), `ui-react-native-board` and `ui-react-native-board-release` (UI-BRD-72).
A test keeps every version in its Dockerfile equal to the table.

### TOOL-IMG-5 — The shipped images are `agent-core-base`, `agent-core-ui-web` and `agent-core-ui-react-native`, `agent-core-ci` runs this repository's jobs, and own-job images exist beside them, each built from one Dockerfile
- **kind:** req
- **depends:** TOOL-IMG-2, TOOL-IMG-3, TOOL-IMG-4

Each image lives at `$CI_REGISTRY_IMAGE/<name>:<tag>` of the project that runs the pipeline, this repository included, and is built from exactly one Dockerfile.
`agent-core-ci` is the image of this repository's own jobs and is named by no job that ships to a consumer.
A consumer builds and pulls `agent-core-base` and the image of each layer it selected, and no other: one that selected no UI layer never builds or pulls a UI image.
Own-job images, internal to this repository, exist beside these four.

### TOOL-IMG-12 — A shipped image's Dockerfile is one file of the vendored tree, used by a consumer's build and by this repository's build
- **kind:** req
- **depends:** TOOL-IMG-5

The Dockerfile of a shipped image is a file of the vendored tree, so a consumer's build and this repository's build use the same file and no second copy exists: `agent-core-base` has `core/images/agent-core-base/Dockerfile`, vendored to `.claude/images/agent-core-base/Dockerfile`, and each UI image has `stack/<layer>/images/<name>/Dockerfile`, vendored to `.claude/stack/<layer>/images/<name>/Dockerfile` with its layer. The build context is the directory of the Dockerfile. This repository builds from the source path.

### TOOL-IMG-11 — An own-job image serves only this repository's project-owned jobs, is named `agent-core-own-<purpose>` and is built from `scripts/docker/<name>/Dockerfile`
- **kind:** req
- **depends:** TOOL-IMG-5, TOOL-IMG-7, TOOL-IMG-8, PROC-CIA-1

An own-job image is an image of this repository's own project-owned jobs whose tool set `agent-core-ci` does not match, so that the job keeps testing what it tests and installs no tool at run time (PROC-CIA-1).
It is internal to this repository: no shipped fragment, managed-block job or consumer default names it, and a consumer never pulls it.
It is named `agent-core-own-<purpose>`, `<purpose>` being lowercase words joined by hyphens that say what the tool set is for, and is built from `scripts/docker/<name>/Dockerfile`, a path of this repository only. The four images of TOOL-IMG-5 are the only ones without the `agent-core-own-` prefix.
Its tag, build job and tag check are those of every image (TOOL-IMG-7, TOOL-IMG-8).

### TOOL-IMG-6 — Each shipped image is referenced by one variable whose default is its full reference with an exact tag
- **kind:** req
- **depends:** TOOL-IMG-5

`AGENT_CORE_BASE_IMAGE` names `agent-core-base`, `UI_WEB_IMAGE` names `agent-core-ui-web` and `UI_RN_IMAGE` names `agent-core-ui-react-native`. The `image:` of every job of those images is its variable; a layer that reuses the base image uses `AGENT_CORE_BASE_IMAGE` and has no variable of its own.
The default is `$CI_REGISTRY_IMAGE/<name>:<tag>` with an exact tag, never `latest`: the image in the registry of the project that runs the job. A value set as a group or project CI/CD variable, or in the project hook of the job, wins over the default, so a consumer that already points the jobs at an image of its own keeps working unchanged.
`agent-core-ci` has no variable: this repository's own jobs name it with its tag, derived from `$CI_REGISTRY_IMAGE` and never from a hard-coded host.

### TOOL-IMG-7 — A tag is a version number, is never reused, and a Dockerfile change raises it together with every reference
- **kind:** req
- **depends:** TOOL-IMG-5

The tag of `agent-core-base`, `agent-core-ci` and every own-job image is a positive integer. The tag of each UI image has the form `v<X.Y.Z>-<N>`, `<X.Y.Z>` the Playwright version in the image and `<N>` a positive integer. A tag is never `latest`, a branch name or a commit SHA.
A pushed tag is never pushed again with other content, because a runner may keep an image it already pulled under that tag. A change to an image's Dockerfile raises that image's tag, and the same change raises the tag in the variable default and in every `image:` line that names it.
A new tool is therefore one change: a Dockerfile line, the tag bump and the references.

### TOOL-IMG-8 — Each image has one build job in the pipeline of the project that runs it
- **kind:** req
- **depends:** TOOL-IMG-5, TOOL-IMG-7, TOOL-IMG-12, VEN-CTR-1, VEN-CTR-2

Each shipped image has one build job that extends `.container-image-build` (VEN-CTR-2) with the image's Dockerfile (TOOL-IMG-12), the destination `$CI_REGISTRY_IMAGE/<name>` and the tag (TOOL-IMG-7). In a consumer's managed block the job exists for `agent-core-base` always and for `agent-core-ui-web` and `agent-core-ui-react-native` only when that layer is selected; selecting `stack/container` is not needed (VEN-CTR-1). An own-job image has one such build job in this repository's pipeline.

### TOOL-IMG-13 — A build job builds its image only when `<name>:<tag>` is absent from the project registry
- **kind:** req
- **depends:** TOOL-IMG-8, VEN-CTR-4, UI-WEB-142, UI-WEB-149

A build job carries no other rule, `only`, `except` or `when` than the exclusion rule of UI-WEB-142 followed by `- when: on_success`, which only keeps it out of a pipeline created for one on-demand job (UI-WEB-149); the rest of this fact holds for every other pipeline.
The job first asks the project registry whether `<name>:<tag>` exists. Present, it exits 0 without building. Absent, it builds and pushes: on the first pipeline after a sync that raised the tag, and after the project's own cleanup policy removed the tag. This holds in every pipeline source a job on the image runs in: branch, merge request, default branch, tag and the manual `sync-instructions`. The build needs neither a privileged container nor a Docker socket (VEN-CTR-4).

### TOOL-IMG-14 — Every shipped job on an image waits for that image's build job in the same pipeline
- **kind:** req
- **depends:** TOOL-IMG-6, TOOL-IMG-8

Every shipped job on an image, that is every job whose `image:` is the variable of that image (TOOL-IMG-6), lists the image's build job in `needs:` in the same pipeline, so it never starts before the image exists and the first pipeline after a sync is green without a retry.

### TOOL-IMG-15 — A disabled Container Registry fails the build job with one line, and two pipelines may build the same tag
- **kind:** req
- **depends:** TOOL-IMG-8, TOOL-IMG-13

When `$CI_REGISTRY_IMAGE` is empty because the project's Container Registry is disabled, the build job fails with one line that says to enable the Container Registry in the project settings, and falls back to no other registry.
Two pipelines that both find the same tag absent may both build and push it. This is accepted and not locked against: both builds come from the same Dockerfile at the same tag, so the pushed content is the same.

### TOOL-IMG-9 — A consumer needs no allowlist, no variable and no access to a kekrop-lab host to get the images
- **kind:** info
- **depends:** TOOL-IMG-5, TOOL-IMG-6, TOOL-IMG-13

A consumer's jobs pull the images from the consumer's own project registry, which its own pipeline filled (TOOL-IMG-13), so no CI job token allowlist entry, no CI/CD variable and no layer selection beyond the ones it already has is needed. The only precondition is that the project's Container Registry is enabled, which GitLab does by default.
No file a consumer receives names `kekrop-lab/agent-core/instructions` as an image location.

### TOOL-IMG-10 — The cleanup policy of this repository's registry never deletes a version tag
- **kind:** info
- **depends:** TOOL-IMG-7, TOOL-IMG-13

The cleanup policy of this project's Container Registry never deletes a version tag, whether a positive integer or `v<X.Y.Z>-<N>` (TOOL-IMG-7). It deletes only non-version tags, such as probe or temporary tags.
So every tag this repository's own `.gitlab-ci.yml` names keeps resolving.
Untagged manifests are not removed by the policy but by the online garbage collection of the GitLab instance.
The policy is a project setting set by the Architect of this project through its tool, not by the infrastructure project `kekrop-lab/infra` and not by a file of this repository. A consumer's registry has its own policy, set by the consumer; a tag it removes is built again by the next pipeline (TOOL-IMG-13).
