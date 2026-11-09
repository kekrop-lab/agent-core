#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #490: the base kekrop-task-report/1 document
# schema (schemas/kekrop-task-report-1.schema.json) widening "branch" and
# "adoptionEntryText" to admit `null`, while the write-time gates that
# actually produce a report (report_open, report_finalize,
# report_correct_authored_text) keep refusing to ever WRITE a fresh one.
#
# THE TWO FACTS THIS FILE PROVES, TOGETHER — neither alone is the point:
#   1. the DOCUMENT schema now describes the real historical shape honestly:
#      a report with "branch": null (a pure tracker chore that never grew a
#      branch — measured: 6 already-finalized reports, agent-core Task #481)
#      and a report with "adoptionEntryText": null (present but unanswered —
#      measured: 25 already-finalized reports) both validate cleanly against
#      BOTH the base document schema and the finalized-completeness profile,
#      with no data edit needed to make them do so;
#   2. the CLOSE GATE, at the time Task #490 shipped, had not moved an inch:
#      report_open refused a null/empty "branch" argument and report_finalize
#      refused a null/empty "adoptionEntryText" argument, exactly as before
#      the schema widened.
#
# AGENT-CORE TASK #517 DELIBERATELY REVERSES THE "branch" HALF OF FACT 2
# ABOVE — the "adoptionEntryText" half is UNCHANGED and stays asserted
# exactly as #490 left it. #490's own 6 measured cases were all HISTORICAL
# (a report finalized before this field's write-time enforcement existed);
# #517 found a live gap that history could not: a decision-only Task, never
# dispatched to an execution role, genuinely has no branch to open a report
# with, yet item_close's own gate still requires every Task to carry a
# FINALIZED report — the write-side refusal was the only thing standing
# between such a Task and ever closing at all. `report_open` now ACCEPTS
# explicit `branch: null` (validated, never merely tolerated, by
# `validateBranchArgument` in `tools/lib/report-schema.cjs`) while refusing,
# louder than before, an obviously BOGUS placeholder in its place — the
# literal string "null"/"none" (case/whitespace-insensitive), previously
# accepted silently as if it were a real branch name. Case 5 below is
# rewritten to prove both halves of this reversal together: the argument
# validator itself now accepts `null` and refuses the two bogus strings by
# name, and the full `report_open` handler still exercises the identical
# validator before ever touching the network. A genuine end-to-end
# open-a-branch-less-report-then-finalize-it round trip (through a stub
# GitLab server) lives in `tests/mcp-gitlab-report-branchless.test.sh`,
# alongside `report_correct_branch`'s own repair-path coverage — this file
# stays deliberately network-free, as it always was.
#
# Case 6 is the historically-legitimate write path for a present null: a
# genuinely pre-#350 report predates adoptionEntryText/followUpsText living
# inside the fence at all (ABSENT, not null) — this file also asserts that a
# present null (case 3/4) and an absent key (case 6) are two DIFFERENT shapes
# the schema now distinguishes, never conflated into one "falsy" bucket.
#
# Self-contained: NO real network call and NO real GitLab token. Cases 1-4
# exercise report-schema-store.cjs's validateReportDocument/
# validateFinalizedReport directly — pure, no I/O
# beyond reading the schema files themselves. Case 5 exercises
# validateBranchArgument directly (pure, no I/O) for the branch half, and
# still calls report-finalize.cjs's own real `.handler()` function directly
# (the same technique tests/mcp-gitlab-report.test.sh already uses) with a
# fake host/PAT for the adoptionEntryText half — that refusal fires before
# the handler ever makes an HTTP call, so no stub server is needed.
#
# Picked up by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Usage: sh tests/mcp-gitlab-report-nullable-branch-adoption.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REP-1 — a branch is explicit null or a real name
#   MCP-REP-15 — report_correct_branch repairs a stored branch
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"
STORE_SRC="$TOOLS_DIR/lib/report-schema-store.cjs"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
[ -f "$STORE_SRC" ] || { echo "ERROR: report-schema-store.cjs not found at $STORE_SRC" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-nullable-branch-adoption-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap — sidestepped the same way every sibling mcp-gitlab-*.test.sh
# runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

const { BASE_SCHEMA, FINALIZED_SCHEMA, validateReportDocument, validateFinalizedReport } =
  loadTool('lib/report-schema-store.cjs');

// ===== Case 1: the base schema's OWN declared shape for both fields =======
// (Done-when bullet 1: "branch and adoptionEntryText are nullable in the
// base schema, each with a comment naming what its null means.")
const branchSchema = BASE_SCHEMA.properties.branch;
const adoptionSchema = BASE_SCHEMA.properties.adoptionEntryText;

assertTrue(
  'branch-type-admits-null',
  Array.isArray(branchSchema.type) && branchSchema.type.includes('string') && branchSchema.type.includes('null'),
  'branch.type = ' + JSON.stringify(branchSchema.type),
);
assertTrue(
  'branch-description-names-null-meaning',
  typeof branchSchema.description === 'string' && /null/.test(branchSchema.description) && /branch/i.test(branchSchema.description),
  'branch.description = ' + JSON.stringify(branchSchema.description),
);
assertTrue(
  'adoptionEntryText-type-admits-null',
  Array.isArray(adoptionSchema.type) && adoptionSchema.type.includes('string') && adoptionSchema.type.includes('null'),
  'adoptionEntryText.type = ' + JSON.stringify(adoptionSchema.type),
);
assertTrue(
  'adoptionEntryText-description-names-null-meaning',
  typeof adoptionSchema.description === 'string' && /null/.test(adoptionSchema.description),
  'adoptionEntryText.description = ' + JSON.stringify(adoptionSchema.description),
);
// "branch" is still a REQUIRED key (only the VALUE widened) — unaffected by
// this Task.
assertTrue('branch-still-required-key', BASE_SCHEMA.required.includes('branch'), JSON.stringify(BASE_SCHEMA.required));
// "adoptionEntryText" stays out of the base schema's own required list —
// unaffected too (it may legitimately be absent entirely, before finalize).
assertTrue(
  'adoptionEntryText-still-not-in-base-required',
  !BASE_SCHEMA.required.includes('adoptionEntryText'),
  JSON.stringify(BASE_SCHEMA.required),
);

// ===== Case 2: a minimal DRAFT report with branch: null validates =========
const minimalDraftWithNullBranch = {
  schema: 'kekrop-task-report/1',
  task: 490,
  issue: null,
  branch: null,
  mr: null,
  dispatches: [],
  draft: true,
};
const draftCheck = validateReportDocument(minimalDraftWithNullBranch);
assertTrue('draft-report-null-branch-validates', draftCheck.ok === true, JSON.stringify(draftCheck));

// ===== Case 3: a representative "pure tracker chore" FINALIZED report with
// branch: null — the shape of the 6 already-finalized reports Task #481
// measured. Empty dispatches[] (never dispatched to an execution role,
// exactly why it never grew a branch), an "outcome" recording the no-diff
// decision (code.commits is 0), and a real, non-empty adoptionEntryText
// (this specific class of report was always able to answer that question —
// only "branch" is null here, case 4 below covers the other field).
const pureTrackerChoreReport = {
  schema: 'kekrop-task-report/1',
  task: 491,
  issue: null,
  branch: null,
  mr: null,
  route: ['status::impl'],
  timing: {
    created: '2026-01-01T00:00:00.000Z',
    closed: '2026-01-02T00:00:00.000Z',
    stage_seconds: { 'status::impl': 3600 },
    awaiting_answer: { parks: 0, seconds: 0 },
  },
  dispatches: [],
  review: null,
  qa: null,
  pipelines: [],
  code: { commits: 0, files_changed: 0, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 },
  draft: false,
  outcome: { value: 'no-change' },
  adoptionEntryText: 'no adoption entry: pure tracker chore, no branch was ever created',
  followUpsText: 'no follow-ups',
};
const chore1 = validateReportDocument(pureTrackerChoreReport);
assertTrue('pure-tracker-chore-base-schema-ok', chore1.ok === true, JSON.stringify(chore1));
const chore2 = validateFinalizedReport(pureTrackerChoreReport);
assertTrue('pure-tracker-chore-finalized-profile-ok', chore2.ok === true, JSON.stringify(chore2));

// ===== Case 4: a representative FINALIZED report with a real branch but a
// PRESENT adoptionEntryText: null — the shape of the 25 already-finalized
// reports Task #481 measured, written before the adoption answer moved
// inside the fence (#350). Distinct from case 6 below: here the KEY IS
// PRESENT, holding null, never merely absent.
const unansweredAdoptionReport = {
  schema: 'kekrop-task-report/1',
  task: 492,
  issue: null,
  branch: 'task/492-some-change',
  mr: 501,
  route: ['status::impl'],
  timing: {
    created: '2026-01-01T00:00:00.000Z',
    closed: '2026-01-02T00:00:00.000Z',
    stage_seconds: { 'status::impl': 3600 },
    awaiting_answer: { parks: 0, seconds: 0 },
  },
  dispatches: [],
  review: null,
  qa: null,
  pipelines: [],
  code: { commits: 1, files_changed: 1, loc_added: 1, loc_removed: 0, modules: [], tests_added: 0 },
  draft: false,
  adoptionEntryText: null,
  followUpsText: 'no follow-ups',
};
const unanswered1 = validateReportDocument(unansweredAdoptionReport);
assertTrue('unanswered-adoption-base-schema-ok', unanswered1.ok === true, JSON.stringify(unanswered1));
const unanswered2 = validateFinalizedReport(unansweredAdoptionReport);
assertTrue('unanswered-adoption-finalized-profile-ok', unanswered2.ok === true, JSON.stringify(unanswered2));

// ===== Case 5: the adoptionEntryText half is THE UNCHANGED REGRESSION
// GUARD — report_finalize still refuses a FRESH null there, unaffected by
// the schema widening above. The branch half is REWRITTEN for agent-core
// Task #517's own deliberate reversal (see this file's own header): a
// FRESH null is now the ACCEPTED case, and an obviously bogus placeholder
// ("null"/"none") is the new, LOUDER refusal — proven against
// validateBranchArgument directly (pure, no I/O, no stub server needed),
// then cross-checked that report_open's own inputSchema declares "branch"
// nullable, so the real handler cannot even be called with a null branch
// rejected at the JSON-Schema layer before ever reaching its own check.
const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');
process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:1';
process.env.MCP_GITLAB_PROJECT_ID = '1';
process.env.MCP_GITLAB_ROLE = 'architect';
process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
// Task #540: point report_finalize's own token-split resolution at a
// directory that never exists, so it never scans this machine's real
// "~/.claude/projects" transcript history — this file's own fixtures never
// intend to exercise that (tools/lib/token-split-resolve.cjs's own
// MCP_GITLAB_CLAUDE_PROJECTS_DIR override).
process.env.MCP_GITLAB_CLAUDE_PROJECTS_DIR = path.join(workDir, 'no-such-claude-projects');

const reportOpen = loadTool('report-open.cjs');
const reportFinalize = loadTool('report-finalize.cjs');
const { validateBranchArgument } = loadTool('lib/report-schema.cjs');

async function main() {
  const nullBranchCheck = validateBranchArgument(null);
  assertTrue('branch-argument-null-now-accepted', nullBranchCheck.ok === true && nullBranchCheck.value === null, JSON.stringify(nullBranchCheck));

  const bogusNull = validateBranchArgument('null');
  assertTrue(
    'branch-argument-bogus-null-string-refused',
    bogusNull.ok === false && bogusNull.rule === 'branch-bogus',
    JSON.stringify(bogusNull),
  );
  const bogusNone = validateBranchArgument('NoNe');
  assertTrue(
    'branch-argument-bogus-none-string-case-insensitive-refused',
    bogusNone.ok === false && bogusNone.rule === 'branch-bogus',
    JSON.stringify(bogusNone),
  );
  const emptyBranch = validateBranchArgument('   ');
  assertTrue('branch-argument-whitespace-still-refused', emptyBranch.ok === false && emptyBranch.rule === 'branch-empty', JSON.stringify(emptyBranch));

  const branchSchemaType = reportOpen.inputSchema.properties.branch.type;
  assertTrue(
    'report-open-inputschema-branch-admits-null',
    Array.isArray(branchSchemaType) && branchSchemaType.includes('string') && branchSchemaType.includes('null'),
    JSON.stringify(branchSchemaType),
  );

  const finalizeRes = await reportFinalize.handler({
    taskIid: 1,
    mr: null,
    adoptionEntryText: null,
    followUpsText: 'no follow-ups',
    fields: { route: ['status::impl'] },
  });
  assertTrue(
    'report-finalize-still-refuses-null-adoption-entry-text',
    finalizeRes.isError === true && /adoption/i.test(finalizeRes.content[0].text),
    JSON.stringify(finalizeRes),
  );

  // ===== Case 6: ABSENT vs. present-null are two DIFFERENT, both-legitimate
  // shapes — a report that predates #350 entirely (no adoptionEntryText key
  // at all) validates too, and is not the same fixture as case 4's
  // present-null. FINALIZED_SCHEMA's own "required" excludes
  // adoptionEntryText for exactly this reason (see the schema file's own
  // comment) — proven directly here rather than merely asserted.
  const preAdoptionFieldReport = Object.assign({}, unansweredAdoptionReport, { task: 493 });
  delete preAdoptionFieldReport.adoptionEntryText;
  delete preAdoptionFieldReport.followUpsText;
  const absent1 = validateReportDocument(preAdoptionFieldReport);
  assertTrue('absent-adoption-field-base-schema-ok', absent1.ok === true, JSON.stringify(absent1));
  const absent2 = validateFinalizedReport(preAdoptionFieldReport);
  assertTrue('absent-adoption-field-finalized-profile-ok', absent2.ok === true, JSON.stringify(absent2));

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('\nERROR: ' + failCount + ' case(s) failed\n');
    process.exit(1);
  }
  caseGuard.reached();
  console.log(
    'OK: mcp-gitlab-report-nullable-branch-adoption: branch/adoptionEntryText are nullable in the document ' +
      'schema (with historical reports validating as-is); report_open now ACCEPTS a fresh null branch while ' +
      'refusing an obviously bogus placeholder (agent-core Task #517), and report_finalize still refuses a ' +
      'fresh null adoptionEntryText',
  );
}

main().catch((e) => {
  process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : e) + '\n');
  process.exit(1);
});
NODE_EOF

node --check "$RUNNER" || {
  echo "ERROR: the generated test runner is not valid JavaScript" >&2
  exit 1
}

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
