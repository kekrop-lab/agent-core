#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the action-bound rules carried by tool descriptions (#697):
# handoff_signal (proof of work, no background process, escalation),
# park_answer (record before acting), health (ToolSearch before declaring an
# outage) and pipeline_wait (stalled vs slow job). Lives at the repo root,
# outside every vendored layer; runs against the WORKING TREE modules, needs
# only node. Picked up by the shared mcp-gitlab-test job's tests/mcp-gitlab-*
# glob. Usage: sh tests/mcp-gitlab-tool-description-rules.test.sh
# Exit: 0 on success, 1 on any failure.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(dirname "$SCRIPT_DIR")"

REPO_ROOT="$REPO_ROOT" node -e '
const path = require("path");
const dir = path.join(process.env.REPO_ROOT, "tooling", "mcp-gitlab", "tools");
const want = {
  "handoff-signal": ["proof of work", "background process", "mutate nothing"],
  "park-answer": ["BEFORE acting"],
  "health": ["ToolSearch", "only a failed"],
  "pipeline-wait": ["says nothing by itself", "known-good pipeline", "superseded pipelines", "touches what the job exercises", "say plainly it is infrastructure", "pipeline_cancel/job_cancel"],
};
let fails = 0;
for (const [mod, needles] of Object.entries(want)) {
  const d = require(path.join(dir, mod + ".cjs")).description;
  for (const n of needles) {
    if (!d.includes(n)) { console.error("FAIL [" + mod + "] description lacks: " + n); fails++; }
  }
}
// The rework cap is per loop AND implementer role: the three tools that state it keep saying so.
for (const mod of ["status-transition", "handoff-accept", "report-append-dispatch"]) {
  const d = require(path.join(dir, mod + ".cjs")).description;
  if (!d.includes("per loop and implementer role")) { console.error("FAIL [" + mod + "] description lacks: per loop and implementer role"); fails++; }
}
// The twelve tools that used to exceed the 2048-character cut-off Claude Code applies (it silently drops the tail): each
// description stays within it, and carries no tracker-task history or reference to code the caller cannot see.
const twelve = ["report-finalize", "handoff-signal", "mr-merge", "report-append-dispatch", "pipeline-wait", "status-transition",
  "handoff-accept", "item-close", "work-item-update", "work-item-create", "mr-merge-checks", "report-patch-dispatch"];
for (const mod of twelve) {
  const d = require(path.join(dir, mod + ".cjs")).description;
  if (d.length > 2048) { console.error("FAIL [" + mod + "] description is " + d.length + " characters, over 2048"); fails++; }
  for (const [re, what] of [[/#\d{2,}/, "a tracker number"], [/\bTask #?\d/, "a Task reference"], [/tools\/lib\//, "a tools/lib path"],
    [/policy\.cjs|own header|this module/, "a reference to code the caller cannot see"]]) {
    if (re.test(d)) { console.error("FAIL [" + mod + "] description carries " + what); fails++; }
  }
}
if (fails) process.exit(1);
console.log("OK: handoff_signal/park_answer/health/pipeline_wait descriptions carry their action rules; the twelve formerly long descriptions are within 2048 characters and free of task history");
'
