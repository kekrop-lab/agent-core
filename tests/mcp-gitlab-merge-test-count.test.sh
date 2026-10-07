#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the executed-test-count merge-gate leg (#662, child of Issue
# #661): tools/lib/merge-gate.cjs's evaluateTestCountLeg(), as surfaced by
# BOTH tools/mr-merge.cjs (mr_merge — refuses) and tools/mr-merge-checks.cjs
# (mr_merge_checks — reports pass/fail/not-applicable). Deliberately at the
# repository ROOT, outside every vendored layer (core/, tooling/, stack/*) —
# nothing here is added to .claude/instructions.yml. Runs against the
# WORKING TREE copy of tooling/mcp-gitlab/. Picked up by the shared
# mcp-gitlab-test CI job's tests/mcp-gitlab-*.test.sh glob, no wiring needed.
#
# Self-contained: no real network call, no real token — a stub HTTP GitLab is
# started in-process (Node stdlib `http`, loopback). The stub's
# `test_report_summary` answer copies the SHAPE the live GitLab CE instance
# returns ({total:{time,count,success,failed,skipped,error,suite_error},
# test_suites:[...]}, and — the case that matters most — the all-zero
# `count: 0` body, NOT a 404, for a pipeline that uploaded no report). That
# shape is checked against the live instance by scripts/contract-check.cjs's
# `rest-test-report-summary` contract point (the #286 class: a hand-written
# fake answering in a shape GitLab never uses).
#
# Cases (every one is asserted through BOTH mr_merge and mr_merge_checks):
#   1. drop, no declaration            -> refused "test-count", both counts named; dry run: fail
#   2. drop, "Tests-removed: <reason>" -> merges; dry run: pass + declaredReason
#   3. equal count                     -> merges; dry run: pass, both counts stated
#   4. greater count                   -> merges; dry run: pass
#   5. MR side: no report (count 0)    -> "not measurable", merges
#   6. MR side: summary 404            -> "not measurable", merges
#   7. target side: no report (0)      -> "not measurable", merges
#   8. target branch: no successful pipeline -> "not measurable", merges
#   9. target-branch pipeline list 404 -> "not measurable", merges
#  10. declaration spelling: lowercase key + CRLF description passes; empty
#      reason, mid-line mention and a different key are NOT declarations
#  11. dry run only: head pipeline still running -> "not measurable" (its
#      report is not final), never compared
#  12. the target-branch lookup asks for ref=<target_branch>&status=success
#
# Usage: sh tests/mcp-gitlab-merge-test-count.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCP-MR-25 (the executed-test-count leg and the Tests-removed declaration)
#   MCP-MR-26 (a count that cannot be measured never blocks)

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -f "$TOOLS_DIR/lib/merge-gate.cjs" ] || { echo "ERROR: shared lib not found at $TOOLS_DIR/lib/merge-gate.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/mr-merge.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-merge.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/mr-merge-checks.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-merge-checks.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-merge-test-count-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs no expansion on the Node source.
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const mrMerge = require(path.join(toolsDir, 'mr-merge.cjs'));
const mrMergeChecks = require(path.join(toolsDir, 'mr-merge-checks.cjs'));

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), 'test-stub-token-do-not-use-1234567890\n', 'utf8');

let failCount = 0;
const failures = [];
function assertTrue(label, cond, detail) {
  if (!cond) {
    failCount += 1;
    failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
  }
}

const PROJECT_ID = 1;
const FULL_SHA = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';

// ---- stub GitLab state --------------------------------------------------
const mrs = new Map();
let mergeCalls = 0;
// pipeline id -> number (a report with that many tests) | 0 (the live
// "no report uploaded" answer: HTTP 200 with an all-zero total) | 'missing'
// (HTTP 404) | 'malformed' (HTTP 200 with no total.count at all)
const summaryByPipeline = new Map();
// target branch ref -> array of pipeline list entries | '404'
const pipelinesByRef = new Map();
const pipelineListQueries = [];

// The body shape the live GitLab CE answers with (confirmed by
// scripts/contract-check.cjs's rest-test-report-summary contract point).
function summaryBody(count) {
  if (count === 0) {
    return { total: { time: 0, count: 0, success: 0, failed: 0, skipped: 0, error: 0, suite_error: null }, test_suites: [] };
  }
  return {
    total: { time: 1.5, count, success: count, failed: 0, skipped: 0, error: 0, suite_error: null },
    test_suites: [
      { name: 'rspec', total_time: 1.5, total_count: count, success_count: count, failed_count: 0, skipped_count: 0, error_count: 0, build_ids: [1], suite_error: null },
    ],
  };
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const pathname = urlObj.pathname;
    const method = req.method;
    const proj = `/api/v4/projects/${PROJECT_ID}`;
    function json(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(obj));
    }

    // #693: the branch-currency leg runs first on every mr_merge; this oracle
    // is about the test-count leg, so every target branch is simply "up to
    // date" — branches/<name> answers a tip, compare against that tip an
    // empty commits list (shapes measured live).
    const CURRENCY_TIP = '1111111111111111111111111111111111111111';
    if (/\/repository\/branches\/[^/]+$/.test(pathname) && method === 'GET') {
      return json(200, { name: 'x', commit: { id: CURRENCY_TIP } });
    }
    if (pathname === proj + '/repository/compare' && method === 'GET' && urlObj.searchParams.get('to') === CURRENCY_TIP) {
      return json(200, { commits: [], diffs: [] });
    }

    const summaryMatch = pathname.match(new RegExp('^' + proj + '/pipelines/(\\d+)/test_report_summary$'));
    if (summaryMatch && method === 'GET') {
      const v = summaryByPipeline.get(Number(summaryMatch[1]));
      if (v === undefined || v === 'missing') return json(404, { message: '404 Not found' });
      if (v === 'malformed') return json(200, { test_suites: [] });
      return json(200, summaryBody(v));
    }

    if (pathname === proj + '/pipelines' && method === 'GET') {
      pipelineListQueries.push({ ref: urlObj.searchParams.get('ref'), status: urlObj.searchParams.get('status') });
      const entry = pipelinesByRef.get(urlObj.searchParams.get('ref'));
      if (entry === '404') return json(404, { message: '404 Not found' });
      // Honour the status filter the way GitLab does: only entries whose own
      // status matches come back.
      const wanted = urlObj.searchParams.get('status');
      const list = (entry || []).filter((p) => !wanted || p.status === wanted);
      return json(200, list, { 'X-Next-Page': '' });
    }

    const mergeMatch = pathname.match(new RegExp('^' + proj + '/merge_requests/(\\d+)/merge$'));
    if (mergeMatch && method === 'PUT') {
      const mr = mrs.get(Number(mergeMatch[1]));
      mergeCalls += 1;
      mr.state = 'merged';
      mr.merge_commit_sha = 'merged-sha';
      return json(200, mr);
    }
    const mrMatch = pathname.match(new RegExp('^' + proj + '/merge_requests/(\\d+)$'));
    if (mrMatch && method === 'GET') {
      const mr = mrs.get(Number(mrMatch[1]));
      return mr ? json(200, mr) : json(404, { message: 'not found in stub' });
    }
    if (mrMatch && method === 'PUT') {
      const mr = mrs.get(Number(mrMatch[1]));
      const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      if (body.title !== undefined) {
        mr.title = body.title;
        mr.draft = /^draft:|^wip:/i.test(String(body.title).trim());
      }
      return json(200, mr);
    }
    if (/\/merge_requests\/\d+\/(discussions|commits)$/.test(pathname) && method === 'GET') {
      return json(200, [], { 'X-Next-Page': '' });
    }
    return json(404, { message: 'not found in stub: ' + method + ' ' + pathname });
  });
});

let nextIid = 100;

/**
 * One case = one fresh MR (head pipeline id = 1000 + iid, target pipeline id
 * = 2000 + iid) plus the stubbed summaries both sides answer with.
 */
function setup({ mrCount, targetCount, description, targetBranch, targetList, headStatus }) {
  const iid = nextIid++;
  const branch = targetBranch || 'main';
  const headId = 1000 + iid;
  const targetId = 2000 + iid;
  mrs.set(iid, {
    id: iid, iid, title: 'Add a thing', description: description === undefined ? 'Plain description.' : description,
    state: 'opened', draft: false, source_branch: 'task/999-x', target_branch: branch,
    labels: ['review::approved'], head_pipeline: { id: headId, status: headStatus || 'success' },
    sha: FULL_SHA, web_url: 'http://127.0.0.1/mr/' + iid,
    diff_refs: { base_sha: 'b' + iid, head_sha: 'h' + iid, start_sha: 's' + iid },
  });
  if (mrCount !== undefined) summaryByPipeline.set(headId, mrCount);
  if (targetCount !== undefined) summaryByPipeline.set(targetId, targetCount);
  if (targetList === undefined) {
    pipelinesByRef.set(branch, [{ id: targetId, status: 'success', ref: branch }]);
  } else {
    pipelinesByRef.set(branch, targetList === '404' ? '404' : targetList);
  }
  return { iid, headId, targetId, branch };
}

function legOf(report, name) {
  return report.legs.find((l) => l.leg === name);
}

/**
 * Runs the dry run, then the real gate, against one setup and returns both.
 * Order matters: the dry run is read-only; the gate may merge.
 */
async function runBoth(c) {
  const dry = await mrMergeChecks.handler({ mrIid: c.iid, requireQaPassed: false });
  const report = JSON.parse(dry.content[0].text);
  const before = mergeCalls;
  const gate = await mrMerge.handler({ mrIid: c.iid, requireQaPassed: false });
  return { report, leg: legOf(report, 'test-count'), gate, merged: mergeCalls === before + 1, gateText: gate.content[0].text };
}

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  const cfgPath = path.join(workDir, 'project-config.json');
  fs.writeFileSync(cfgPath, JSON.stringify({
    schema: 'kekrop-mcp-gitlab-config/1', host: 'http://example.invalid', projectPath: 'group/project',
    projectId: PROJECT_ID, defaultBranch: 'main', labels: { repo: 'repo::example' }, roles: {},
  }), 'utf8');
  process.env.MCP_GITLAB_PROJECT_CONFIG = cfgPath;
  require(path.join(toolsDir, '..', 'context.cjs')).loadAndCacheProjectConfig();

  // ---- 1. drop, no declaration -> refused ---------------------------------
  let c = setup({ mrCount: 90, targetCount: 100 });
  let r = await runBoth(c);
  assertTrue('drop-gate-refused', r.gate.isError === true && /\(test-count\)/.test(r.gateText), r.gateText);
  assertTrue('drop-gate-names-both-counts', /executed 90 test\(s\), fewer than the 100/.test(r.gateText), r.gateText);
  assertTrue('drop-gate-did-not-merge', r.merged === false, 'merge endpoint was called');
  assertTrue('drop-gate-names-declaration', /Tests-removed: <reason>/.test(r.gateText), r.gateText);
  assertTrue('drop-dry-fail', r.leg && r.leg.status === 'fail' && r.leg.rule === 'test-count', JSON.stringify(r.leg));
  assertTrue('drop-dry-counts', r.leg && r.leg.extra.mrTestCount === 90 && r.leg.extra.targetTestCount === 100, JSON.stringify(r.leg));
  assertTrue('drop-dry-summary-fail', r.report.summary.fail === 1, JSON.stringify(r.report.summary));

  // ---- 2. drop, declared -> passes ----------------------------------------
  c = setup({ mrCount: 90, targetCount: 100, description: 'Removes the legacy suite.\n\nTests-removed: legacy parser suite deleted with the parser\n' });
  r = await runBoth(c);
  assertTrue('declared-gate-merges', r.gate.isError === false && r.merged === true, r.gateText);
  assertTrue('declared-dry-pass', r.leg && r.leg.status === 'pass', JSON.stringify(r.leg));
  assertTrue('declared-dry-reason-reported', r.leg && r.leg.extra.declaredReason === 'legacy parser suite deleted with the parser', JSON.stringify(r.leg));
  assertTrue('declared-dry-counts', r.leg && r.leg.extra.mrTestCount === 90 && r.leg.extra.targetTestCount === 100, JSON.stringify(r.leg));

  // ---- 3. equal -> passes -------------------------------------------------
  c = setup({ mrCount: 100, targetCount: 100 });
  r = await runBoth(c);
  assertTrue('equal-gate-merges', r.gate.isError === false && r.merged === true, r.gateText);
  assertTrue('equal-dry-pass-counts', r.leg && r.leg.status === 'pass' && r.leg.extra.mrTestCount === 100 && r.leg.extra.targetTestCount === 100, JSON.stringify(r.leg));

  // ---- 4. greater -> passes -----------------------------------------------
  c = setup({ mrCount: 120, targetCount: 100 });
  r = await runBoth(c);
  assertTrue('greater-gate-merges', r.gate.isError === false && r.merged === true, r.gateText);
  assertTrue('greater-dry-pass-counts', r.leg && r.leg.status === 'pass' && r.leg.extra.mrTestCount === 120 && r.leg.extra.targetTestCount === 100, JSON.stringify(r.leg));

  // ---- not measurable: never blocks, never silent --------------------------
  function assertNotMeasurable(label, res, reasonRe) {
    assertTrue(label + '-gate-merges', res.gate.isError === false && res.merged === true, res.gateText);
    assertTrue(label + '-dry-not-applicable', res.leg && res.leg.status === 'not-applicable', JSON.stringify(res.leg));
    assertTrue(label + '-dry-says-not-measurable', res.leg && /^test count not measurable: /.test(res.leg.reason || ''), JSON.stringify(res.leg));
    assertTrue(label + '-dry-names-reason', res.leg && reasonRe.test(res.leg.reason || ''), JSON.stringify(res.leg));
    assertTrue(label + '-dry-no-fail', res.report.summary.fail === 0, JSON.stringify(res.report.summary));
  }

  // 5. MR side: GitLab's own "no report" answer (HTTP 200, count 0)
  c = setup({ mrCount: 0, targetCount: 100 });
  assertNotMeasurable('mr-no-report', await runBoth(c), /MR head pipeline #\d+ reports 0 tests/);

  // 6. MR side: summary endpoint 404s
  c = setup({ mrCount: 'missing', targetCount: 100 });
  assertNotMeasurable('mr-summary-404', await runBoth(c), /MR head pipeline #\d+'s test_report_summary could not be read/);

  // 6b. MR side: 200 without any total.count
  c = setup({ mrCount: 'malformed', targetCount: 100 });
  assertNotMeasurable('mr-summary-malformed', await runBoth(c), /carries no integer total\.count/);

  // 7. target side: no report
  c = setup({ mrCount: 90, targetCount: 0 });
  assertNotMeasurable('target-no-report', await runBoth(c), /target branch "main" pipeline #\d+ reports 0 tests/);

  // 8. target branch: no successful pipeline at all (a failed one is not a baseline)
  c = setup({ mrCount: 90, targetCount: 100, targetList: [{ id: 99999, status: 'failed', ref: 'main' }] });
  assertNotMeasurable('target-no-pipeline', await runBoth(c), /has no successful pipeline to compare against/);
  c = setup({ mrCount: 90, targetCount: 100, targetList: [] });
  assertNotMeasurable('target-empty-list', await runBoth(c), /has no successful pipeline to compare against/);

  // 9. target-branch pipeline list itself fails
  c = setup({ mrCount: 90, targetCount: 100, targetList: '404' });
  assertNotMeasurable('target-list-404', await runBoth(c), /could not be listed/);

  // ---- 10. declaration spelling -------------------------------------------
  c = setup({ mrCount: 90, targetCount: 100, description: 'Intro.\r\n\r\n  tests-removed:   dropped the flaky suite  \r\n' });
  r = await runBoth(c);
  assertTrue('decl-lowercase-crlf-merges', r.gate.isError === false && r.merged === true, r.gateText);
  assertTrue('decl-lowercase-crlf-reason-trimmed', r.leg && r.leg.extra.declaredReason === 'dropped the flaky suite', JSON.stringify(r.leg));
  for (const [label, description] of [
    ['empty-reason', 'Tests-removed:\n'],
    ['blank-reason', 'Tests-removed:    \n'],
    ['mid-line', 'We discussed that Tests-removed: would be needed, but it is not.'],
    ['other-key', 'Tests-dropped: some reason\n'],
    ['no-description', ''],
  ]) {
    c = setup({ mrCount: 90, targetCount: 100, description });
    r = await runBoth(c);
    assertTrue('decl-not-a-declaration-' + label, r.gate.isError === true && /\(test-count\)/.test(r.gateText) && r.merged === false, r.gateText);
    assertTrue('decl-not-a-declaration-dry-' + label, r.leg && r.leg.status === 'fail', JSON.stringify(r.leg));
  }

  // ---- 11. dry run, head pipeline still running -> not measurable ----------
  c = setup({ mrCount: 10, targetCount: 100, headStatus: 'running' });
  const runningDry = JSON.parse((await mrMergeChecks.handler({ mrIid: c.iid, requireQaPassed: false })).content[0].text);
  const runningLeg = legOf(runningDry, 'test-count');
  assertTrue('running-dry-not-applicable', runningLeg && runningLeg.status === 'not-applicable', JSON.stringify(runningLeg));
  assertTrue('running-dry-names-reason', runningLeg && /not "success" — its test report is not final/.test(runningLeg.reason), JSON.stringify(runningLeg));

  // ---- 12. the target-branch lookup is ref=<target_branch>&status=success --
  pipelineListQueries.length = 0;
  c = setup({ mrCount: 100, targetCount: 100, targetBranch: 'release-1' });
  await runBoth(c);
  assertTrue(
    'lookup-asks-ref-and-success',
    pipelineListQueries.length > 0 && pipelineListQueries.every((q) => q.ref === 'release-1' && q.status === 'success'),
    JSON.stringify(pipelineListQueries),
  );

  server.close();
  if (failCount > 0) {
    console.error(failures.join('\n'));
    console.error('ERROR: ' + failCount + ' failing case(s)');
    process.exit(1);
  }
  console.log(
    'OK: all mcp-gitlab-merge-test-count.test.sh cases passed (test-count leg through BOTH mr_merge and mr_merge_checks: ' +
      'a drop without a declaration refuses naming both counts and never merges / a one-line "Tests-removed: <reason>" ' +
      'declaration lets it pass and is reported (lowercase key + CRLF accepted; empty reason, mid-line mention and another ' +
      'key are not declarations) / equal and greater counts pass / no report on the MR side, no report on the target side, ' +
      'a malformed or 404 summary, no successful target-branch pipeline and a failing pipeline list are each "not ' +
      'measurable" with the reason named and never block / a still-running head pipeline is not compared / the baseline ' +
      'lookup asks for ref=<target_branch>&status=success)',
  );
}

main().catch((err) => {
  console.error('ERROR: runner crashed: ' + (err && err.stack ? err.stack : err));
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
