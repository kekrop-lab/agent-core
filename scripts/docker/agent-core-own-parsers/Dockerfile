# agent-core-own-parsers — an own-job image of this repository (docs/tooling/ci-images.md, TOOL-IMG-11): Node, bash,
# coreutils, git, the parsers of TypeScript and Sass, the test corpora of both, the tests of Jest, and esbuild with its bundler tests, at pinned versions.
#
# Internal to this repository: no shipped fragment, managed-block job or consumer default names it.
# Built by this repository's pipeline with the template of stack/container (job `build-image-own-parsers`) and pushed to
# this project's Container Registry. The tag is a positive integer, raised together with every reference by any change
# to this file (TOOL-IMG-7).
#
# The job tests-readers compares our own readers of scripts and styles with these parsers (tests/reader-parity.test.sh).
# Nothing of a parser or a corpus enters the repository, and no job fetches them.
#
# Licences, read at the pinned versions. All allow this use; the image stays in the registry of this project. What each asks
# applies when a copy is passed on, and the licence files are kept beside what they cover all the same:
#   TypeScript 5.9.3, the parser    Apache-2.0 (LICENSE.txt, ThirdPartyNoticeText.txt): pass the licence and the notices on
#                                   with a copy, say what was changed (nothing is changed here)
#   TypeScript 5.9.3, the tests     Apache-2.0, the same files at the root of the repository cover tests/ and src/
#   sass 2.3.0 (Dart Sass)          MIT (LICENSE, with the licences of the code compiled into it): keep the copyright and
#                                   permission notice in copies
#   sass-spec                       MIT (LICENSE): keep the copyright and permission notice in copies
#   Jest 30.0.0, packages and e2e   MIT (LICENSE): the same
#   esbuild 0.28.2, with its tests  MIT (LICENSE.md): the same
#   immutable 5.2.1, which sass     MIT (LICENSE): the same
#   loads at run time
#
# A parser is the npm tarball of its version, held to its sha256. A corpus is fetched by commit, only the folders the
# comparison reads, and the files that came are held to a sha256 over their names and contents.
FROM node:26.13.0-alpine AS fetch

RUN apk add --no-cache git

COPY fetch.sh /tmp/fetch.sh
RUN sh /tmp/fetch.sh

FROM node:26.13.0-alpine

RUN apk add --no-cache bash coreutils git

COPY --from=fetch /opt/parity /opt/parity
ENV READERS_PARITY_DIR=/opt/parity
