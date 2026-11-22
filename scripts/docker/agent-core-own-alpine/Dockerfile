# agent-core-own-alpine — an own-job image of this repository (docs/tooling/ci-images.md, TOOL-IMG-11): bare alpine with
# bash, coreutils, git, jq and nodejs.
#
# Internal to this repository: no shipped fragment, managed-block job or consumer default names it.
# Built by this repository's pipeline with the template of stack/container (job `build-image-own-alpine`) and pushed to
# this project's Container Registry. The tag is a positive integer, raised together with every reference by any change
# to this file (TOOL-IMG-7).
#
# The job tests-alpine proves behaviour on an alpine that holds exactly these tools and nothing else, the set it used to
# install on every run.
FROM alpine:3.20

RUN apk add --no-cache bash coreutils git jq nodejs
