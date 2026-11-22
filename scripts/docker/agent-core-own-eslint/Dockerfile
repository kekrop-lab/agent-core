# agent-core-own-eslint — an own-job image of this repository (docs/tooling/ci-images.md, TOOL-IMG-11): Node, bash,
# coreutils and the pinned eslint packages.
#
# Internal to this repository: no shipped fragment, managed-block job or consumer default names it.
# Built by this repository's pipeline with the template of stack/container (job `build-image-own-eslint`) and pushed to
# this project's Container Registry. The tag is a positive integer, raised together with every reference by any change
# to this file (TOOL-IMG-7).
#
# The job tests-eslint runs the REAL eslint over fixture projects (tests/ui-angular-boundaries.test.sh). Every version
# below repeats the table of stack/angular/README.md; a test keeps them equal. The packages sit in /node_modules, so the
# bare imports of the test resolve from any checkout directory (ESM imports ignore NODE_PATH).
FROM node:26.13.0-alpine

RUN apk add --no-cache bash coreutils

# npm cannot install with the filesystem root as its project directory ("Tracker idealTree already exists"), so the
# install runs in its own directory and the result is moved to /node_modules, where the imports resolve.
WORKDIR /opt/eslint
RUN npm install --no-save --no-audit --no-fund eslint@10.14.0 eslint-plugin-boundaries@7.4.2 @eslint-community/eslint-plugin-eslint-comments@4.8.1 typescript-eslint@8.72.1 typescript@6.0.3 \
 && npm cache clean --force \
 && mv node_modules /node_modules
WORKDIR /
