#!/bin/sh
# ---------------------------------------------------------------------------
# Our readers of scripts and styles beside the real parsers, on the test corpora of those parsers (agent-core Task #1479):
# specifiersOf (stack/ui/tooling/ui-linkage.cjs) with the imports the TypeScript parser reads, tokenize and blankSureComments
# with its comments, and the files in the picture key (stack/ui-web/tooling/ui-web-shot-key.cjs) with the files Sass loads for
# the cases of sass-spec; and the test cases weakened-tests-read (tooling) finds in the tests of Jest with those on the tree of the
# TypeScript parser; and the files of the picture key with those esbuild loads for its package.json tests. A difference that is not in tests/reader-parity-known.json fails, and so does an entry of it with no
# difference left. The cases live in tests/lib/reader-parity-cases.cjs.
#
# The parsers and corpora are only in the image agent-core-own-parsers, so this runs in the CI job tests-readers
# (scripts/ci-test-groups/readers.list), which sets READERS_PARITY_REQUIRE=1 so that a missing READERS_PARITY_DIR is a
# failure. Anywhere else one SKIP line is printed. Locally: run it in a container of that image.
#
# Usage: sh tests/reader-parity.test.sh   (bash works too)
# Exit: 0 and a single OK (or SKIP) line; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/reader-parity-cases.cjs"
