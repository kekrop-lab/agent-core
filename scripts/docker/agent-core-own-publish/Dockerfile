# agent-core-own-publish — an own-job image of this repository (docs/tooling/ci-images.md, TOOL-IMG-11): alpine with
# git, curl, jq and bash.
#
# Internal to this repository: no shipped fragment, managed-block job or consumer default names it.
# Built by this repository's pipeline with the template of stack/container (job `build-image-own-publish`) and pushed to
# this project's Container Registry. The tag is a positive integer, raised together with every reference by any change
# to this file (TOOL-IMG-7).
#
# The job publish-release (scripts/publish-release.sh) runs only on a release tag, so its image is proven by a static
# test of this file and by the build job on the merge request pipeline.
FROM alpine:3.20

RUN apk add --no-cache git curl jq bash
