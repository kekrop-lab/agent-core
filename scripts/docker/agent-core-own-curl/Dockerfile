# agent-core-own-curl — an own-job image of this repository (docs/tooling/ci-images.md, TOOL-IMG-11): the tool set
# of `agent-core-ci` plus curl.
#
# Internal to this repository: no shipped fragment, managed-block job or consumer default names it.
# Built by this repository's pipeline with the template of stack/container (job `build-image-own-curl`) and pushed to
# this project's Container Registry. The tag is a positive integer, raised together with every reference by any change
# to this file (TOOL-IMG-7).
#
# The jobs that run on it (tests-core-curl, verified-tree-probe) call curl, which `agent-core-ci` deliberately lacks.
# The first three packages repeat Dockerfile.ci; a test keeps them equal.
FROM alpine:3.20

RUN apk add --no-cache bash git nodejs curl
