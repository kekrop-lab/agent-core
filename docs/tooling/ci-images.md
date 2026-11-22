### TOOL-IMG-1 — A job agent-core ships runs on a prebuilt image of agent-core's registry and installs no tool
- **kind:** req
- **depends:** VEN-CTR-1

Every job of the managed block of `.gitlab-ci.yml` and of every layer's CI fragment runs on a prebuilt, versioned image that already holds the tools the job needs. The job script runs no `apk add`, no `npm install`, `pnpm add` or `yarn add` of a tool, and no `curl | sh`.
The one install a job still runs is the project's own dependencies from its lockfile with the lockfile frozen.
The images are built by this repository's own pipeline with the template of VEN-CTR-1 and stored in this project's Container Registry.
Outside this rule are the jobs whose image the consumer chooses and that install nothing (`java-verify`, `java-agent-layers-check`, `java-qodana`, `java-dependency-check`) and the builder image of the template itself.

### TOOL-IMG-2 — `agent-core-base` holds Node 26, bash, git, coreutils and curl and is the image of every job that needs no more
- **kind:** req
- **depends:** TOOL-IMG-1

`agent-core-base` is the image of the two jobs `bootstrap.sh` generates (`instructions-drift`, `sync-instructions`) and of every layer job whose tools are within it: `docs-facts-check`, `docs-linked-fetch`, `docs-linked-compare`, `docs-linked-compare-release`, `requirements-change-gate`, `ui-linkage-check`, `ui-locale-check`, `angular-structure` and `java-verified-tree-probe`.
The set follows what each job's script uses: Node for the layer scripts and for `sync-instructions`, `git` for the jobs that read history or run `git ls-files`, `curl` for the verified-tree probe and `sync-instructions`, and `coreutils` for the GNU `sha256sum -c --strict` of `instructions-drift`.
A layer whose jobs need a tool beyond these has an image of its own and does not extend this one.

### TOOL-IMG-3 — `agent-core-ui-web` carries the browser and every pinned tool of the web layer and is the image of all its jobs
- **kind:** req
- **depends:** TOOL-IMG-1, UI-WEB-22

The image is built on the official Playwright image of the Playwright version recorded in UI-WEB-22, so the browser build of that version is in it. It adds Node, Playwright, `@axe-core/playwright`, axe-core, stylelint, Style Dictionary, pnpm and Yarn, each at the exact version of the README table of UI-WEB-22. It holds no Storybook: Storybook is a dependency of the consumer's project, installed from its lockfile.
It is the image of `ui-web-tokens`, `ui-web-stylelint`, `ui-web-icons`, `ui-web-screenshots`, `ui-web-screenshots-release`, `ui-web-a11y` and `ui-web-a11y-release`.
A test keeps every version in its Dockerfile equal to the table.

### TOOL-IMG-4 — `agent-core-ui-react-native` carries the browser and every pinned tool of the React Native layer and is the image of all its jobs
- **kind:** req
- **depends:** TOOL-IMG-1, UI-RN-35

The image is built on the official Playwright image of the Playwright version recorded in UI-RN-35, so the browser build of that version is in it. It adds Node, Playwright, `@axe-core/playwright`, axe-core, ESLint, `@typescript-eslint/parser`, TypeScript, pnpm and Yarn, each at the exact version of the README table of UI-RN-35. It holds no Storybook and no react-native-web: both are dependencies of the consumer's project, installed from its lockfile.
It is the image of `ui-react-native-tokens`, `ui-react-native-lint`, `ui-react-native-screenshots`, `ui-react-native-screenshots-release`, `ui-react-native-a11y` and `ui-react-native-a11y-release`.
A test keeps every version in its Dockerfile equal to the table.

### TOOL-IMG-5 — The shipped images are `agent-core-base`, `agent-core-ui-web` and `agent-core-ui-react-native`, `agent-core-ci` runs this repository's jobs, and own-job images exist beside them, each built from one Dockerfile
- **kind:** req
- **depends:** TOOL-IMG-2, TOOL-IMG-3, TOOL-IMG-4

Each image lives at `<registry>/kekrop-lab/agent-core/instructions/<name>`, `<registry>` being the registry host of the instance that holds this project, and is built from exactly one Dockerfile of this repository.
`agent-core-ci` is the image of this repository's own jobs and is named by no job that ships to a consumer.
A consumer pulls `agent-core-base` and the image of each layer it selected, and no other: one that selected no UI layer never pulls a UI image.
Own-job images, internal to this repository, exist beside these four.

### TOOL-IMG-11 — An own-job image serves only this repository's project-owned jobs, is named `agent-core-own-<purpose>` and is built from `scripts/docker/<name>/Dockerfile`
- **kind:** req
- **depends:** TOOL-IMG-5, TOOL-IMG-7, TOOL-IMG-8, PROC-CIA-1

An own-job image is an image of this repository's own project-owned jobs whose tool set `agent-core-ci` does not match, so that the job keeps testing what it tests and installs no tool at run time (PROC-CIA-1).
It is internal to this repository: no shipped fragment, managed-block job or consumer default names it, and a consumer never pulls it.
It is named `agent-core-own-<purpose>`, `<purpose>` being lowercase words joined by hyphens that say what the tool set is for, and is built from `scripts/docker/<name>/Dockerfile`, as the shipped images are. The four images of TOOL-IMG-5 are the only ones without the `agent-core-own-` prefix.
Its tag, build job and tag check are those of every image (TOOL-IMG-7, TOOL-IMG-8).

### TOOL-IMG-6 — Each shipped image is referenced by one variable whose default is its full reference with an exact tag
- **kind:** req
- **depends:** TOOL-IMG-5

`AGENT_CORE_BASE_IMAGE` names `agent-core-base`, `UI_WEB_IMAGE` names `agent-core-ui-web` and `UI_RN_IMAGE` names `agent-core-ui-react-native`. The `image:` of every job of those images is its variable; a layer that reuses the base image uses `AGENT_CORE_BASE_IMAGE` and has no variable of its own.
The default is the reference of the image in this project's registry with an exact tag, never `latest`. A consumer points the jobs at its own registry by setting the variable, as a group or project variable or in the project hook of the job.
`agent-core-ci` has no variable: this repository's own jobs name it with its tag, derived from `$CI_REGISTRY_IMAGE` and never from a hard-coded host.

### TOOL-IMG-7 — A tag is a version number, is never reused, and a Dockerfile change raises it together with every reference
- **kind:** req
- **depends:** TOOL-IMG-5

The tag of `agent-core-base`, `agent-core-ci` and every own-job image is a positive integer. The tag of each UI image has the form `v<X.Y.Z>-<N>`, `<X.Y.Z>` the Playwright version in the image and `<N>` a positive integer. A tag is never `latest`, a branch name or a commit SHA.
A pushed tag is never pushed again with other content, because a runner may keep an image it already pulled under that tag. A change to an image's Dockerfile raises that image's tag, and the same change raises the tag in the variable default and in every `image:` line that names it.
A new tool is therefore one change: a Dockerfile line, the tag bump and the references.

### TOOL-IMG-8 — Each image is built by its own job only when its Dockerfile changes, and a job on a changed image waits for the build
- **kind:** req
- **depends:** TOOL-IMG-5, TOOL-IMG-7, VEN-CTR-2, VEN-CTR-4

Each image, an own-job image included, has one build job in this repository's pipeline that extends `.container-image-build` (VEN-CTR-2) with the image's Dockerfile, destination and tag (TOOL-IMG-7) and runs only when that Dockerfile changes. The build needs neither a privileged container nor a Docker socket (VEN-CTR-4).
A job that runs on an image whose Dockerfile the same pipeline changes waits for that image's build job, so it never starts before the image exists.

### TOOL-IMG-9 — Jobs of the projects of the `kekrop-lab` group pull the images with their job token
- **kind:** info
- **depends:** TOOL-IMG-5, TOOL-IMG-6

The job token allowlist of this project holds the group `kekrop-lab`, so a job of any project of that group pulls the images of TOOL-IMG-5 from this project's registry with its own job token.
A project outside the group sets the three image variables of TOOL-IMG-6 to an image in its own registry.
The setting is a project setting of the GitLab instance, set by the infrastructure owner of the instance (the `kekrop-lab/infra` project), not by a role of this repository and not by a file in it.

### TOOL-IMG-10 — The registry cleanup policy never deletes a version tag
- **kind:** info
- **depends:** TOOL-IMG-7

The cleanup policy of this project's Container Registry never deletes a version tag, whether a positive integer or `v<X.Y.Z>-<N>` (TOOL-IMG-7). It deletes only non-version tags, such as probe or temporary tags, and untagged manifests.
So every default of an image variable in any release, and every tag this repository's own `.gitlab-ci.yml` names, keeps resolving.
The policy is a project setting of the GitLab instance, set by the infrastructure owner of the instance (the `kekrop-lab/infra` project), not by a role of this repository and not by a file in it.
