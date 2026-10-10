### TOOL-LCI-1 — This repository's own verify jobs run on a locally built image that is published nowhere
- **kind:** info

Most `verify` jobs in `.gitlab-ci.yml` (outside the `>>> agent-core managed block <<<` markers, and the merge-gate regression-test job) use `image: agent-core-ci:1`, built from `Dockerfile.ci` at the repository root, instead of `alpine:3.20` with a per-job `apk add`.
There is no container registry on purpose. The runner shares this machine's Docker daemon, so a locally built image is visible once the runner's `pull_policy` is `if-not-present` (GitLab's default `always` would look for it in a registry that does not exist).
None of this reaches a consumer: the managed block keeps installing its tools at run time, so that no consumer needs a registry.

### TOOL-LCI-2 — Bringing this repository's CI up on a new machine needs the image built once and the runner's pull policy set
- **kind:** info

1. `docker build -f Dockerfile.ci -t agent-core-ci:1 .`
2. Set the runner's `pull_policy` to `["if-not-present"]` in its `config.toml` (`[[runners]]`, `[runners.docker]`) and restart the runner.
Skipping either fails every `verify` job that references the image at job start with a Docker "image not found" or "pull access denied" error, before any script line runs; the pipeline cannot explain more, since it never reaches this repository's code.
This applies to a fork, a mirror, a CI migration or a fresh clone onto a new machine.

### TOOL-LCI-3 — A new tool in the CI image means a hand rebuild under the next version number and a same-commit bump of every reference
- **kind:** info

The tag is always a version number (`agent-core-ci:2`, never `latest`, never re-using `:1`): with `if-not-present`, `latest` would pin whatever was built first and never refresh, while a version bump makes the required rebuild visible in the diff and turns a forgotten rebuild into an immediate "image not found".
The image lives only on the machine that built it, and the runner is unprivileged by design (no docker-in-docker, no privileged mode), so CI cannot rebuild it for itself.
