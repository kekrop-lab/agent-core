# VENDORED from agent-core@v2.50.0 — do not edit here; open a task in agent-core
# agent-core-base — the image of the jobs `bootstrap.sh` generates and of every layer job that needs no tool
# beyond Node, bash, git, coreutils and curl (docs/tooling/ci-images.md, TOOL-IMG-2).
#
# Built by the pipeline of the project that runs it, with the template `.container-image-build` of core (this
# repository: job `build-image-base`), and
# pushed to that project's Container Registry. The tag is a positive integer, raised together with every
# reference by any change to this file (TOOL-IMG-7).
#
# `coreutils` is for the GNU `sha256sum -c --strict` of instructions-drift (busybox lacks it); the packages
# the two generated scripts declare in their `# apk-deps:` lines must all be here (VEN-WIRE-13).
FROM node:26.13.0-alpine

RUN apk add --no-cache bash git coreutils curl
