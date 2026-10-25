#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for two deliberate ABSENCES in the MCP tool set: operations whose
# facts say "no such tool exists, by decision". An absence can only be kept by
# checking the registered set itself, since no handler can refuse a call to a
# tool that was never written.
#
# Facts checked here (docs/mcp/):
#   MCP-ADM-1 — the CI/CD variable tools never echo a written value and have a delete
#               counterpart verified by read-back; the family is exactly variable_list,
#               variable_get, variable_set and variable_delete
#               (the DevOps server serves variable_list/variable_set/variable_delete,
#               covered by tests/mcp-gitlab-permissions.test.sh).
#   MCP-WI-16 — label_create is the only tool that makes a project label and
#               there is no tool that deletes or renames one: the label-level
#               tools are exactly label_add, label_remove, label_create,
#               label_events and labels_ensure.
#
# Pure local check: each tool module under tooling/mcp-gitlab/tools/ is
# require()d and its own module.exports.name read, the discovery shape
# server.cjs's loadTools() uses. No network, no token.
#
# A genuinely new tool in one of these families fails this test on purpose:
# the author must read the fact first and change both together.
#
# Usage: sh tests/mcp-gitlab-tool-set-absences.test.sh
# Exit: 0 and a single OK line on a clean run; non-zero with the failed
# families on any mismatch.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

node - "$TOOLS_DIR" <<'EOF'
'use strict';
const fs = require('fs');
const path = require('path');

const toolsDir = process.argv[2];
const names = [];
for (const file of fs.readdirSync(toolsDir).filter((f) => f.endsWith('.cjs')).sort()) {
  const mod = require(path.join(toolsDir, file));
  if (!mod || typeof mod.name !== 'string' || mod.name === '') {
    console.error('ERROR: invalid tool module ' + file + ': no string export "name"');
    process.exit(1);
  }
  names.push(mod.name);
}

const failures = [];

// family(prefixRe) -> sorted tool names matching it
function family(re) {
  return names.filter((n) => re.test(n)).sort();
}

function expectExactly(label, re, want) {
  const got = family(re);
  if (JSON.stringify(got) !== JSON.stringify(want.slice().sort())) {
    failures.push(label + ': expected [' + want.slice().sort().join(', ') + '], got [' + got.join(', ') + ']');
  }
}

expectExactly('MCP-ADM-1 variable tools', /^variables?_/, ['variable_delete', 'variable_get', 'variable_list', 'variable_set']);
expectExactly('MCP-WI-16 label tools', /^labels?_/, ['label_add', 'label_create', 'label_events', 'label_remove', 'labels_ensure']);

if (failures.length > 0) {
  console.error('FAILURES:\n  - ' + failures.join('\n  - '));
  console.error('ERROR: ' + failures.length + ' tool-family absence check(s) failed');
  process.exit(1);
}
console.log('OK: variable tools are exactly list/get/set/delete + label tools are exactly add/remove/create/events/ensure (no project-label delete or rename) over ' + names.length + ' registered tools');
EOF
