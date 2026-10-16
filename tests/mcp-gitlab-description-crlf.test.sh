#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #871 (same defect class as #868): a Task description saved with CRLF line endings
# (edited in the GitLab UI on Windows) must be read exactly like its LF version. Covers:
#   tooling/mcp-gitlab/policy.cjs                       (depends-on fence, parseDescription, tolerant parse)
#   tooling/mcp-gitlab/tools/lib/facts-field.cjs        (Facts fence, locateBlock, strip / withFacts)
#
# Deliberately at the repository ROOT, outside every vendored layer. Picked up by the shared tests-core CI job via
# its tests/mcp-gitlab-*.test.sh glob. Self-contained: no token, no network; pure functions driven through node.
#
# Usage: sh tests/mcp-gitlab-description-crlf.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCP-POL-8 (description render and parse: a CRLF description parses like its LF twin)
#   MCP-POL-10 (the kekrop-facts/1 block: read and swapped under CRLF without touching other lines)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

if node "$SCRIPT_DIR/lib/description-crlf-cases.cjs" "$REPO_ROOT"; then
  echo "OK: CRLF Task descriptions parse like LF and the Facts swap keeps other lines intact (policy.cjs, facts-field.cjs)"
else
  echo "ERROR: CRLF description cases failed" >&2
  exit 1
fi
