#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the defect class of Issue #1086 / Task #1087 (facts VEN-VTP-3, VEN-VTP-6): every entry of every
# `script`, `before_script` and `after_script` of every vendored CI fragment is a YAML string. An unquoted
# `- apk add ... || echo "x: y"` is a one-key mapping to YAML, GitLab rejects it at pipeline creation, and the
# consumer (whose managed block carries the fragment verbatim) cannot fix it locally.
#
# The fragments are every `<layer>/ci/*.yml` that bootstrap.sh splices into a consumer's `.gitlab-ci.yml`
# (core, tooling and every stack/<name>), found by glob, never by a name list. The reader is
# tests/lib/mini-yaml.cjs, which follows YAML on a plain `- a: b` list item (its own cases are in the case file).
#
# Lives at the repository ROOT; picked up by the grouped CI test jobs (scripts/ci-test-groups/core.list).
# Needs sh and node on PATH; no network, no git.
#
# Usage: sh tests/ci-fragments-script-strings.test.sh   (bash works too)
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case, exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

exec node "$SCRIPT_DIR/lib/ci-fragments-script-strings-cases.cjs"
