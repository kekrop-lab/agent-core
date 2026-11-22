### TOOL-LCI-1 — This repository's own verify jobs run on `agent-core-ci` or on an own-job image, each an image of this project's registry built by this repository's pipeline
- **kind:** info
- **depends:** TOOL-IMG-5, TOOL-IMG-7, TOOL-IMG-11, TOOL-LCI-4

Most `verify` jobs in `.gitlab-ci.yml` (outside the `>>> agent-core managed block <<<` markers, and the merge-gate regression-test job) run on `agent-core-ci` at an exact tag (TOOL-IMG-7), built from `Dockerfile.ci` at the repository root.
The image is built and pushed by this repository's own pipeline and pulled from this project's registry. No machine builds it by hand.
It is the image of this repository's own jobs only; a job that ships to a consumer never names it.
A verify job whose tool set differs from `agent-core-ci` runs on an own-job image (TOOL-IMG-11) instead, so that it keeps testing what it tests: the busybox baseline of `tests-core` stays on `agent-core-ci` without GNU coreutils and curl, and a job that needs them runs on an own-job image that adds them. Such a job installs nothing at run time (TOOL-LCI-4), and no shipped job names an own-job image.

### TOOL-LCI-2 — Bringing this repository's CI up on another instance or machine needs a registry the runner can reach and no step by hand
- **kind:** info
- **depends:** TOOL-IMG-8

On a fork, a mirror, a CI migration or a fresh clone onto a new machine, the project needs its Container Registry enabled and a runner that can push to it and pull from it. The first pipeline builds every image through its build jobs (TOOL-IMG-8), and no `docker build` or runner setting is done by hand.
A job whose image is missing from the registry fails at job start with a Docker "image not found" or "pull access denied" error, before any script line runs.

### TOOL-LCI-3 — A new tool in the CI image is one change: a Dockerfile line, the next version number and a bump of every reference
- **kind:** info
- **depends:** TOOL-IMG-7, TOOL-IMG-8, VEN-CTR-4

The tag is always a version number (`agent-core-ci:2`, never `latest`, never re-using `:1`): a runner may keep an image it already pulled under a tag, so a reused tag would serve stale content, while a version bump makes the rebuild visible in the diff.
The pipeline rebuilds the image on the change (TOOL-IMG-8). The build needs neither a privileged container nor a Docker socket (VEN-CTR-4), so it does not depend on the runner's `privileged` setting, which the runner's owner sets.

### TOOL-LCI-4 — A project-owned job of this repository uses an image whose tool set keeps the test's meaning, and installs no tool
- **kind:** req
- **depends:** PROC-CIA-1, TOOL-IMG-5

A project-owned job of this repository (outside the managed block) installs no tool at run time (PROC-CIA-1). It runs on the image whose tool set is the one its test needs: `agent-core-ci` where that matches, an own-job image (TOOL-IMG-5) where it does not.
A tool set is never widened to spare an image: a job that proves behaviour without a tool (the busybox baseline of `tests-core`, for one) is not moved to an image that holds the tool, and two jobs share an image only where that changes no test's meaning.

### TOOL-LCI-5 — Every job script of every CI YAML this repository owns or ships parses under bash
- **kind:** req
- **depends:** TOOL-IMG-2, TOOL-IMG-5, TOOL-LCI-4

Every job script (`before_script`, `script`, `after_script`) of every CI YAML this repository owns or ships parses under bash (`bash -n`). The GitLab runner runs a job's script with bash whenever the job's image has it, and the images of this project do: `agent-core-ci`, `agent-core-base`, the UI images and the own-job images (TOOL-IMG-5).
A script line valid for busybox `sh` but not for bash fails the job before any command runs, with `unexpected EOF while looking for matching` or a syntax error. One example is an apostrophe in the word of a double-quoted `${VAR:?word}`, which bash reads as an opening single quote.
