# Container Layer — README (human-facing)

**Not auto-read.** This file is for the person deciding whether to vendor `stack/container` into a consumer, and for whoever wires a build job. A role reads `index.md` (the machine-facing routing table) and the file it points at.

## Who needs this layer

A project that builds a container image in CI, whatever its language: a Java backend and an Angular frontend use the template the same way. A project that builds no image needs nothing from it.

* **Selecting it:** `--layers core,tooling,stack/container`. A consumer that does not select it receives none of its text.
* **What it holds:** one CI fragment, `ci/container-image-build.yml`, spliced into the managed block of `.gitlab-ci.yml`. It defines the hidden job `.container-image-build`. Nothing runs until a job of the consumer extends it.
* **No privileged mode, no Docker socket:** the builder runs as an ordinary job container, so a runner with `privileged` off and no socket mounted builds the image.
* **Builder:** the osscontainertools fork of kaniko, image `martizih/kaniko`, `-debug` variant, at one exact version, set in the template. Swapping the builder is one edit in agent-core and none in a consumer.

## Using the template

```yaml
build-image:
  extends: .container-image-build
  stage: build
  variables:
    IMAGE_BUILD_DOCKERFILE: docker/Dockerfile
    IMAGE_BUILD_TAG: "$CI_COMMIT_REF_SLUG"
```

The job has no script of its own. It sets its own `stage:`, `rules:` and `tags:`; the template fixes none of them.

## Variables

| Variable | Default | Meaning |
|---|---|---|
| `IMAGE_BUILD_DOCKERFILE` | `Dockerfile` | Dockerfile path |
| `IMAGE_BUILD_CONTEXT` | `$CI_PROJECT_DIR` | build context |
| `IMAGE_BUILD_IMAGE` | `$CI_REGISTRY_IMAGE` | destination image, without a tag |
| `IMAGE_BUILD_TAG` | `$CI_COMMIT_SHORT_SHA` | destination tag |
| `IMAGE_BUILD_DIGEST_FILE` | empty | when set, the pushed image digest is written to this path |
| `IMAGE_BUILD_CACHE_REPO` | empty | when set, layers are cached in this repository; empty means no layer cache |
| `DOCKERHUB_MIRROR` | unset | when set and non-empty, passed to the builder as its registry mirror; unset or empty pulls Docker Hub directly |

`DOCKERHUB_MIRROR` is set once, for example as a group CI/CD variable; no consumer job mentions it. To turn the mirror off for one project while the group sets it, define a project-level CI/CD variable `DOCKERHUB_MIRROR` with an empty value: a project variable overrides a group one. A `variables:` entry in `.gitlab-ci.yml` does not work, because a group or project CI/CD variable wins over it. The push credentials are the job's own `CI_REGISTRY_USER` and `CI_REGISTRY_PASSWORD`.

## Registry trust

The build accepts a plain-HTTP registry for exactly two hosts, each scoped on its own: `$CI_REGISTRY`, so a project registry served without TLS can be pushed to, and the host (with its port, if any) of `DOCKERHUB_MIRROR` when that variable is set and non-empty, so a mirror served over plain HTTP is used and not bypassed by a fallback to Docker Hub. With `DOCKERHUB_MIRROR` unset or empty only `$CI_REGISTRY` is trusted. No other host is made insecure and TLS verification is never skipped globally. The template names no host: every coordinate is a CI variable.
