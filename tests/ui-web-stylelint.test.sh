#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the stylelint config and runner of stack/ui-web (agent-core Task #931; facts UI-WEB-8..14): the
# config rejects a raw value and accepts a token. The cases live in tests/lib/ui-web-stylelint-cases.cjs: a
# corpus of declarations (colour functions, sized lengths, times and angles, bare numbers in four
# properties, an undefined var(), a raw var() fallback, a raw value hidden in a custom property, font-family)
# judged by the rules the config sets, the tokens / keywords / zero / percentages / strings / url() / calc()
# over tokens that must pass, the *.fonts.css exemption, the ignored tokens.css, the defined-name scan, and
# the runner that picks the style and component files.
#
# The names a pattern of the config reads as text, written with a CSS escape (the registration of a custom property, var, a unit, url, a property
# name, a keyword), and the white space of CSS, are in tests/lib/ui-web-stylelint-escape-cases.cjs.
#
# The cost of building the config for a very long list of defined names is in tests/lib/ui-web-stylelint-config-cost-cases.cjs.
#
# The cost of the raw-length pattern on a long value, and its findings against the pattern it replaced, are in tests/lib/ui-web-stylelint-linear-cases.cjs.
#
# A size made by multiplying a spacing token (facts UI-WEB-549 to UI-WEB-551): every size property and form, the negative forms, the rules that keep applying beside it, the
# spellings, CSS white space, strings and url(), the one reading from the left against the judgment at each position, and the cost, are in tests/lib/ui-web-stylelint-spacing-cases.cjs.
#
# The cost of a long string with many numbers in a value, and the findings of the one reading from the left against the judgment at each position, are in
# tests/lib/ui-web-stylelint-strings-cases.cjs.
#
# CI test images have no npm packages, so the rules are evaluated as data by a copy of stylelint's matching
# semantics; when the stylelint package is installed on the machine (NODE_PATH or a node_modules above the
# repository) the same corpus also runs through the real stylelint.
#
# Lives at the repository ROOT, outside every vendored layer; picked up by the grouped CI test jobs
# (scripts/ci-test-groups/core.list). Needs sh and node on PATH; no network.
#
# Usage: sh tests/ui-web-stylelint.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
[ -f "$SCRIPT_DIR/../stack/ui-web/tooling/stylelint.config.cjs" ] || { echo "ERROR: stylelint.config.cjs not found" >&2; exit 1; }

node "$SCRIPT_DIR/lib/ui-web-stylelint-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-stylelint-escape-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-stylelint-config-cost-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-stylelint-linear-cases.cjs"
node "$SCRIPT_DIR/lib/ui-web-stylelint-spacing-cases.cjs"
exec node "$SCRIPT_DIR/lib/ui-web-stylelint-strings-cases.cjs"
