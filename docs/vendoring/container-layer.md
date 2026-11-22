### VEN-CTR-1 — The hidden image-build job template reaches every consumer through the managed block, and the container layer is the opt-in documentation of using it
- **kind:** req
- **depends:** VEN-BOOT-4, VEN-SEAM-9

The CI fragment that defines the hidden job `.container-image-build` is part of core: its source is `core/ci/container-image-build.yml`, and `bootstrap.sh` splices it into the managed block of `.gitlab-ci.yml` (VEN-SEAM-9) of every consumer, with or without `stack/container` selected, because the shipped image-build jobs extend it. It is the only definition of the job in this repository.
`stack/container` stays an opt-in layer selected through `--layers` like every other stack layer, with its own `index.md` and `README.md` that document the template for a consumer who builds images of its own; it ships no second copy of the fragment, and a consumer that does not select it still has the template.
The template is language-neutral: a Java backend and an Angular frontend use it the same way.

### VEN-CTR-2 — A consumer parameterizes `.container-image-build` through variables only
- **kind:** req
- **depends:** VEN-CTR-1

A consumer job is `extends: .container-image-build` plus variables, with no script of its own. The variables select the Dockerfile path, the build context, the destination image and tag, an optional digest-file path (the pushed image digest is written there when set), an optional layer-cache repository (layer caching is used only when set) and an optional skip-if-present switch. With the switch set, the job first asks the destination registry whether the destination image and tag exist and exits 0 without building when they do; with it unset, the job always builds. The shipped build jobs set it. With the switch set and `$CI_REGISTRY_IMAGE` empty (Container Registry disabled), the job fails with one line that says to enable the Container Registry in the project settings.
Every variable has a documented default or is documented as required, and the layer's `README.md` lists them.

### VEN-CTR-3 — The template names no host and every coordinate is a variable
- **kind:** req
- **depends:** VEN-CTR-2

The template contains no host name of any GitLab instance, registry or mirror. A registry or mirror coordinate comes from a CI variable (predefined ones such as `$CI_REGISTRY` included) with a documented default, so the template works unchanged on any GitLab instance.

### VEN-CTR-4 — The build runs unprivileged and without the Docker socket
- **kind:** req
- **depends:** VEN-CTR-1

The build job needs neither a privileged container nor access to a Docker socket, and the template never asks for either. The builder runs as an ordinary job container; a runner with `privileged` off and no socket mounted builds the image.

### VEN-CTR-5 — The builder is the osscontainertools kaniko fork, image `martizih/kaniko`, `-debug` variant, at an exact pinned version
- **kind:** req
- **depends:** VEN-CTR-1

The template builds with the osscontainertools fork of kaniko (`github.com/osscontainertools/kaniko`), image `martizih/kaniko` on Docker Hub, in its `-debug` variant because a GitLab job needs a shell in the image. The image reference carries an exact version tag, never `latest` and never a floating tag.
The builder sits behind this one template, so replacing it is one edit in agent-core and none in a consumer.

### VEN-CTR-6 — The chosen builder was checked for maintenance and the observation is recorded
- **kind:** info
- **depends:** VEN-CTR-5

Observed on `2026-11-21` from the public GitHub API and the Docker Hub API: the repository `osscontainertools/kaniko` is not archived (`archived: false`) and was last pushed to on `2026-11-21`. Its latest release is `v1.29.1`, published `2026-11-08`; the five newest releases are `v1.29.1`, `v1.29.0` (`2026-10-25`), `v1.28.6` (`2026-10-11`), `v1.28.5` (`2026-09-20`) and `v1.28.4` (`2026-08-31`). `martizih/kaniko` carries the tags `v1.29.1` and `v1.29.1-debug`, last updated `2026-11-09`.
The check is a snapshot and does not replace re-checking when the pin changes.

### VEN-CTR-7 — The fork is effectively single-maintainer, an accepted risk
- **kind:** info
- **depends:** VEN-CTR-5

The fork has one active maintainer; the contributor discussion is `osscontainertools/kaniko#301`, closed in favour of a discussion thread. Any builder can be abandoned, which is accepted; the risk is contained by VEN-CTR-5 (one template, one edit to swap).

### VEN-CTR-8 — The Chainguard kaniko fork is not used because it publishes no free versioned images
- **kind:** info
- **depends:** VEN-CTR-5

The Chainguard fork offers no free versioned image, and an unpinned `latest` is not acceptable (VEN-CTR-5); the template therefore does not use it.

### VEN-CTR-9 — `DOCKERHUB_MIRROR` points the build at a Docker Hub mirror without per-project wiring
- **kind:** req
- **depends:** VEN-CTR-2

When the CI variable `DOCKERHUB_MIRROR` is set and non-empty, the template passes it to the builder as its registry mirror (`--registry-mirror`, equivalently `KANIKO_REGISTRY_MIRROR`), so base images are fetched from the mirror. When it is unset or empty, no mirror is passed and base images are pulled from Docker Hub directly. A consumer sets the variable once, for example at group level; no job of its own mentions it.
### VEN-CTR-10 — The build trusts exactly two hosts as plain-HTTP registries, `$CI_REGISTRY` and the `DOCKERHUB_MIRROR` host, and never skips TLS globally
- **kind:** req
- **depends:** VEN-CTR-3, VEN-CTR-9

The builder is told to accept an insecure (plain-HTTP) registry for exactly two hosts, each scoped on its own: `$CI_REGISTRY`, so a project registry served without TLS can be pushed to, and the host (with its port, if any) of `DOCKERHUB_MIRROR` when that variable is set and non-empty (VEN-CTR-9), so a mirror served over plain HTTP is used and not silently bypassed by a fallback to Docker Hub. With `DOCKERHUB_MIRROR` unset or empty, only `$CI_REGISTRY` is trusted. No other host is made insecure, and no global TLS-verification skip is ever set.
