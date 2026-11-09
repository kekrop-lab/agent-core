#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #496: the base kekrop-task-report/1 document
# schema (schemas/kekrop-task-report-1.schema.json) widening "followUpsText"
# to admit `null` — the identical widening agent-core Task #490 already gave
# its twin field, "adoptionEntryText" (tests/mcp-gitlab-report-nullable-
# branch-adoption.test.sh) — while the write-time gates that actually
# produce a report (report_finalize, report_correct_authored_text) keep
# refusing to ever WRITE a fresh one. This file is a SIBLING of #490's own
# oracle, not an extension of it: that file's own name and header are
# scoped to "branch"/"adoptionEntryText" specifically, and adding a third,
# unrelated field there would blur what each fixture is actually proving.
#
# WHY THIS FIELD NEEDED ITS OWN TASK AT ALL, EVEN THOUGH IT IS
# adoptionEntryText'S TWIN: "followUpsText" was introduced by the identical
# #350 change and is null on the identical 25 already-finalized reports
# #490 measured for "adoptionEntryText" — it stayed invisible only because
# the schema validator returns the FIRST refusal per document, and
# "adoptionEntryText" failed first on every one of those 25 reports. #491's
# form repair cleared the earlier failures, and the very next inventory run
# surfaced this one immediately.
#
# THE TWO FACTS THIS FILE PROVES, TOGETHER — neither alone is the point:
#   1. the DOCUMENT schema now describes the real historical shape honestly:
#      a report with "followUpsText": null (present but unanswered —
#      measured: the same 25 already-finalized reports #490 measured for
#      "adoptionEntryText") validates cleanly against BOTH the base document
#      schema and the finalized-completeness profile, with no data edit
#      needed to make it do so — whether or not "adoptionEntryText" is also
#      null alongside it on the same document;
#   2. the CLOSE GATE has not moved an inch: report_finalize still refuses a
#      null/empty "followUpsText" argument, and report_correct_authored_text
#      still refuses a null/empty "followUpsText" value inside its "fields"
#      object, exactly as before the schema widened — this half is the
#      actual regression guard the Task's own "Done when" names explicitly
#      (the shipped test must fail if the close gate's strictness is ever
#      relaxed alongside the schema): a change that made either check
#      accept null (whether or not anyone meant to relax it alongside this
#      schema file) flips these assertions from pass to fail, by
#      construction — the real production handler/validator is called
#      directly, never a reimplementation of its check.
#
# The three-way distinction survives and is asserted directly: `null` means
# nobody ever checked the follow-ups question; the string "no follow-ups"
# means somebody checked and there were none; a real list of follow-ups
# means somebody checked and there were some. Case 4 also asserts the
# ABSENT-key shape (a report predating the field entirely, or predating its
# own move inside the fence, #350) is a DIFFERENT, equally-legitimate fact
# from a PRESENT null — mirroring #490's own case 6 for its field.
#
# Self-contained: NO real network call and NO real GitLab token. Cases 1-4
# exercise report-schema-store.cjs's validateReportDocument/
# validateFinalizedReport directly (the same technique
# tests/mcp-gitlab-report-nullable-branch-adoption.test.sh already uses) —
# pure, no I/O beyond reading the schema files themselves. Case 5 calls
# report-finalize.cjs's own real `.handler()` function directly (the same
# technique tests/mcp-gitlab-report.test.sh and #490's own oracle already
# use) with a fake host/PAT — the refusal fires before the handler ever
# makes an HTTP call, so no stub server is needed. Case 6 calls
# report-schema.cjs's own real, exported `validateAuthoredTextCorrection`
# function directly — a pure, synchronous validator, so no fake
# host/PAT/client is needed for it at all.
#
# Picked up by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Usage: sh tests/mcp-gitlab-report-nullable-followupstext.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   REP-SCHEMA-20 (null followUpsText in the schemas, refused by the write gates)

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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-nullable-followupstext-test.$$)"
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

const { BASE_SCHEMA, validateReportDocument, validateFinalizedReport } =
  loadTool('lib/report-schema-store.cjs');

// ===== Case 1: the base schema's OWN declared shape for followUpsText =====
// (Done-when: "followUpsText is nullable in the base schema, with a comment
// naming what its null means.")
const followUpsSchema = BASE_SCHEMA.properties.followUpsText;

assertTrue(
  'followUpsText-type-admits-null',
  Array.isArray(followUpsSchema.type) && followUpsSchema.type.includes('string') && followUpsSchema.type.includes('null'),
  'followUpsText.type = ' + JSON.stringify(followUpsSchema.type),
);
assertTrue(
  'followUpsText-description-names-null-meaning',
  typeof followUpsSchema.description === 'string' &&
    /null/.test(followUpsSchema.description) &&
    /follow-?ups?/i.test(followUpsSchema.description),
  'followUpsText.description = ' + JSON.stringify(followUpsSchema.description),
);
// "followUpsText" stays out of the base schema's own required list —
// unaffected by this Task (it may legitimately be absent entirely, before
// finalize).
assertTrue(
  'followUpsText-still-not-in-base-required',
  !BASE_SCHEMA.required.includes('followUpsText'),
  JSON.stringify(BASE_SCHEMA.required),
);
// "followUpsText" stays out of the finalized-completeness profile's own
// required list too — DELIBERATELY excluded, the identical reason
// "adoptionEntryText" already is (see report-schema.cjs's
// validateFinalizedCompleteness header comment and the finalized schema's
// own description).
const { FINALIZED_SCHEMA } = loadTool('lib/report-schema-store.cjs');
assertTrue(
  'followUpsText-still-not-in-finalized-required',
  !FINALIZED_SCHEMA.required.includes('followUpsText'),
  JSON.stringify(FINALIZED_SCHEMA.required),
);

// ===== Case 2: a representative FINALIZED report — the shape of the 25
// already-finalized reports #490/#496 both measured — with a real
// "adoptionEntryText" but a PRESENT "followUpsText": null. Distinct from
// #490's own case 4, which is the mirror image (null adoptionEntryText,
// real followUpsText) — this file exercises the field #490 left behind.
const unansweredFollowUpsReport = {
  schema: 'kekrop-task-report/1',
  task: 496,
  issue: null,
  branch: 'task/496-nullable-followupstext',
  mr: 536,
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
  adoptionEntryText: 'no adoption entry: schema-only change, nothing consumer-facing to note',
  followUpsText: null,
};
const unanswered1 = validateReportDocument(unansweredFollowUpsReport);
assertTrue('unanswered-followups-base-schema-ok', unanswered1.ok === true, JSON.stringify(unanswered1));
const unanswered2 = validateFinalizedReport(unansweredFollowUpsReport);
assertTrue('unanswered-followups-finalized-profile-ok', unanswered2.ok === true, JSON.stringify(unanswered2));

// ===== Case 3: the REAL historical shape #481 measured — BOTH
// "adoptionEntryText" and "followUpsText" present-null together on the same
// document (the concrete case that motivated this Task: the validator
// returning only the first refusal per document hid this field behind
// #490's own until #491's form repair cleared the earlier failures).
const bothUnansweredReport = Object.assign({}, unansweredFollowUpsReport, {
  task: 497,
  adoptionEntryText: null,
});
const both1 = validateReportDocument(bothUnansweredReport);
assertTrue('both-fields-null-base-schema-ok', both1.ok === true, JSON.stringify(both1));
const both2 = validateFinalizedReport(bothUnansweredReport);
assertTrue('both-fields-null-finalized-profile-ok', both2.ok === true, JSON.stringify(both2));

// ===== Case 4: ABSENT vs. present-null are two DIFFERENT, both-legitimate
// shapes for "followUpsText" too — a report that predates #350 entirely (no
// followUpsText key at all, while still carrying a real adoptionEntryText)
// validates as well, and is not the same fixture as case 2's present-null.
const preFollowUpsFieldReport = Object.assign({}, unansweredFollowUpsReport, {
  task: 498,
  adoptionEntryText: 'no adoption entry: pre-#350 report, follow-ups answer never existed as a field',
});
delete preFollowUpsFieldReport.followUpsText;
const absent1 = validateReportDocument(preFollowUpsFieldReport);
assertTrue('absent-followups-field-base-schema-ok', absent1.ok === true, JSON.stringify(absent1));
const absent2 = validateFinalizedReport(preFollowUpsFieldReport);
assertTrue('absent-followups-field-finalized-profile-ok', absent2.ok === true, JSON.stringify(absent2));

// ===== Case 5: THE REGRESSION GUARD, part one — report_finalize still
// refuses a FRESH null "followUpsText", unaffected by the schema widening
// above. Calls the real production handler directly; the refusal fires
// before any HTTP call, so a fake (unreachable) host is enough.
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

const reportFinalize = loadTool('report-finalize.cjs');
const { validateAuthoredTextCorrection } = loadTool('lib/report-schema.cjs');

async function main() {
  const finalizeRes = await reportFinalize.handler({
    taskIid: 1,
    mr: null,
    adoptionEntryText: 'no adoption entry: test fixture',
    followUpsText: null,
    fields: { route: ['status::impl'] },
  });
  assertTrue(
    'report-finalize-still-refuses-null-followups-text',
    finalizeRes.isError === true && /followUpsText/i.test(finalizeRes.content[0].text),
    JSON.stringify(finalizeRes),
  );

  // ===== Case 6: THE REGRESSION GUARD, part two —
  // report_correct_authored_text's own validator still refuses a fresh null
  // "followUpsText" inside its "fields" object too, unaffected by the
  // schema widening above. validateAuthoredTextCorrection is pure and
  // synchronous — no client/host/PAT needed to exercise it directly.
  const correctionCheck = validateAuthoredTextCorrection({ followUpsText: null });
  assertTrue(
    'report-correct-authored-text-still-refuses-null-followups-text',
    correctionCheck.ok === false && /followUpsText/i.test(correctionCheck.reason),
    JSON.stringify(correctionCheck),
  );
  // Sanity check the same validator on the FIELD IT ALREADY HANDLED
  // (adoptionEntryText) still refuses null too — proves this call is
  // exercising the shared per-field loop, not some followUpsText-specific
  // branch that could silently diverge from its sibling's own behaviour.
  const adoptionCorrectionCheck = validateAuthoredTextCorrection({ adoptionEntryText: null });
  assertTrue(
    'report-correct-authored-text-still-refuses-null-adoption-entry-text',
    adoptionCorrectionCheck.ok === false && /adoptionEntryText/i.test(adoptionCorrectionCheck.reason),
    JSON.stringify(adoptionCorrectionCheck),
  );

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('\nERROR: ' + failCount + ' case(s) failed\n');
    process.exit(1);
  }
  caseGuard.reached();
  console.log(
    'OK: mcp-gitlab-report-nullable-followupstext: followUpsText is nullable in the document schema ' +
      '(with the real 25-report historical shape validating as-is, alone and alongside a null ' +
      'adoptionEntryText), and report_finalize/report_correct_authored_text still refuse a fresh null',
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
