#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the tool-description rule MCP-VAL-8: no registered MCP tool description and no
# parameter description carries a tracker reference (a `#` followed by two or more digits, or the
# word `Task` followed by a number, with or without `#`). The tool set is read the way the server
# itself discovers it (every `*.cjs` directly inside tooling/mcp-gitlab/tools/), never a hard-coded
# list, so a newly added tool is covered with no edit here.
#
# Lives at the repo root, outside every vendored layer; runs against the WORKING TREE modules,
# needs only node. Picked up by the shared mcp-gitlab-test job's tests/mcp-gitlab-* glob.
#
# Docs facts (docs/mcp/validation.md) this file checks, named by ID:
#   MCP-VAL-8 (no registered tool description and no parameter description carries a tracker reference)
#
# Usage: sh tests/mcp-gitlab-tool-description-rules.test.sh
# Exit: 0 on success, 1 on any failure.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"

REPO_ROOT="$REPO_ROOT" node -e '
const fs = require("fs");
const path = require("path");
const dir = path.join(process.env.REPO_ROOT, "tooling", "mcp-gitlab", "tools");
let fails = 0;
let tools = 0;
let texts = 0;
const rules = [[/#\d{2,}/, "a tracker number"], [/\bTask #?\d/, "a Task reference"]];
function check(where, text) {
  texts++;
  for (const [re, what] of rules) {
    if (re.test(text)) { console.error("FAIL [" + where + "] carries " + what); fails++; }
  }
}
// Every string-valued "description" anywhere in the input schema is a parameter description
// (a property that is itself NAMED description is an object, so it is walked, not checked).
function walk(node, where) {
  if (!node || typeof node !== "object") return;
  for (const [k, v] of Object.entries(node)) {
    if (k === "description" && typeof v === "string") check(where, v);
    else walk(v, where + (Array.isArray(node) ? "" : "." + k));
  }
}
for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".cjs")).sort()) {
  const mod = require(path.join(dir, file));
  tools++;
  check(mod.name + " (tool description)", mod.description);
  walk(mod.inputSchema, mod.name + " (parameter)");
}
if (tools === 0) { console.error("FAIL: no tool module found under " + dir); process.exit(1); }
if (fails) process.exit(1);
console.log("OK: " + tools + " registered tools, " + texts + " descriptions carry no tracker number and no Task reference");
'
