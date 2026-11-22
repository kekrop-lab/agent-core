# agent-core-own-coreutils — an own-job image of this repository (docs/tooling/ci-images.md, TOOL-IMG-11): the tool set
# of `agent-core-ci` plus GNU coreutils.
#
# Internal to this repository: no shipped fragment, managed-block job or consumer default names it.
# Built by this repository's pipeline with the template of stack/container (job `build-image-own-coreutils`) and pushed to
# this project's Container Registry. The tag is a positive integer, raised together with every reference by any change
# to this file (TOOL-IMG-7).
#
# The jobs that run on it (tests-core-coreutils, revendor-rehearsal) need the GNU `sha256sum --strict` that the busybox
# of `agent-core-ci` lacks, while `tests-core` keeps proving the busybox baseline on `agent-core-ci` itself. The first
# three packages repeat Dockerfile.ci; a test keeps them equal.
FROM alpine:3.20

RUN apk add --no-cache bash git nodejs coreutils
