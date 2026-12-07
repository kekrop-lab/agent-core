#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the merge gate's refusal of a head that never ran a pipeline
# (Task #1081, child of Issue #1077): tools/lib/merge-gate.cjs
# (evaluateSkippedCoveredLeg, readHeadPushedAtMs, headGraceState,
# evaluateNoCoveredPipelineLeg) as driven by tools/mr-merge.cjs and
# tools/mr-merge-checks.cjs.
#
# The defect it pins: a head pushed with `ci.skip` (or otherwise never given a
# pipeline) used to end as an endless "pipeline-running / not created yet" wait
# (no pipeline) or a bare rule "pipeline" with no next step (a skipped one).
# Cases 1 and 2 are red on the code before the fix:
#   MCP_TOOLS_DIR=<tooling/mcp-gitlab/tools of the pre-fix tree> sh tests/mcp-gitlab-merge-no-run-pipeline.test.sh
#
# Measured on this GitLab CE (Task #1081): a `git push -o ci.skip` creates a
# push pipeline and a merge-request pipeline of the head sha, both `skipped`,
# within ~4 s; a normal push creates its pipelines within the same time.
#
# Deliberately at the repository ROOT; runs against the WORKING TREE copy of
# tooling/mcp-gitlab/ unless MCP_TOOLS_DIR points elsewhere. Picked up by the
# tests-core CI job through the tests/mcp-gitlab-*.test.sh glob. Self-contained:
# an in-process stub HTTP GitLab on loopback, a throwaway PAT file, no network.
#
# Cases:
#   1. A head whose head pipeline and push pipeline are `skipped`: mr_merge
#      refuses at once under rule "pipeline-not-run", naming the head sha, the
#      pipeline id and URL and the next step (mr_pipeline_create), merging
#      nothing; mr_merge_checks fails the pipeline leg under the same rule.
#      With barrier.jobs declared the rule is still "pipeline-not-run". No refusal
#      ever prints "sha null". Case 1b: once a non-skipped pipeline of the same sha
#      exists (the MR pipeline mr_pipeline_create starts) every skipped one of that
#      sha is ignored: running -> "pipeline-running", success -> passes and merges,
#      failed -> refused as "pipeline"; head green + skipped push pipeline merges.
#   2. No pipeline of the head sha, head pushed far past the grace period:
#      mr_merge refuses at once (no wait) as "pipeline-not-run" with the next
#      step; mr_merge_checks reports the same rule.
#   3. No pipeline, head pushed within the grace period: mr_merge waits the
#      budget and refuses as "pipeline-running"; mr_merge_checks fails the leg
#      under rule "pipeline" (never "pipeline-not-run").
#   4. No pipeline and the push time unreadable (versions list fails): the
#      same as within the grace period, never an early refusal.
#   5. A head pushed just inside the grace period that is still without a
#      pipeline when the wait ends has crossed the bound: "pipeline-not-run".
#   6. A green head merges as before.
#
# Usage: sh tests/mcp-gitlab-merge-no-run-pipeline.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-MR-8 — within the bounded grace period a head with no pipeline is still waited on
#   MCP-MR-40 — a skipped covered pipeline refuses and names its id and URL
#   MCP-MR-42 — with no pipeline for the head sha within the grace period the leg does not pass, naming the sha
#   MCP-MR-47 — a skipped head, or no pipeline past the grace period, is refused under a dedicated rule
#   MCP-MR-48 — the refusal names the sha, the state and the next step: start a merge-request pipeline with the Architect tool
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
TOOLS_DIR="${MCP_TOOLS_DIR:-$MCP_DIR/tools}"

[ -f "$TOOLS_DIR/mr-merge.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-merge.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/mr-merge-checks.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-merge-checks.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-merge-no-run-pipeline.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const mrMerge = require(path.join(toolsDir, 'mr-merge.cjs'));
const mrMergeChecks = require(path.join(toolsDir, 'mr-merge-checks.cjs'));
const pipelinePoll = require(path.join(toolsDir, 'lib', 'pipeline-poll.cjs'));
const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-do-not-use-1234567890\n', 'utf8');

let failCount = 0;
const failures = [];
function assertTrue(label, cond, detail) {
  if (!cond) {
    failCount += 1;
    failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
  }
}

const PROJECT_ID = 1;
const MR_IID = 1;
const HEAD_SHA = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';
const TIP = '1111111111111111111111111111111111111111';
const HEAD_ID = 100;
const BRANCH_ID = 101;

// ---- mutable fake state, reset by reset() before every case ----------------
let headPipeline; // the MR's head_pipeline object or null
let branchPipelines; // what GET /pipelines answers
let versionsMode; // 'ok' | 'fail'
let pushedAgoMs; // how long before "now" the head sha was pushed (the MR's version created_at)
let mergeCalls;
let requestCounts; // 'METHOD path-key' -> requests the stub saw since the last reset

function pipelineUrl(id) {
  return 'http://127.0.0.1/pipeline/' + id;
}
function pipe(id, status, source) {
  return { id, status, sha: HEAD_SHA, source: source || 'push', ref: 'task/1081-probe', web_url: pipelineUrl(id) };
}
function reset() {
  headPipeline = null;
  branchPipelines = [];
  versionsMode = 'ok';
  pushedAgoMs = 3600 * 1000;
  mergeCalls = 0;
  requestCounts = {};
  ctxLib.getProjectConfig().barrier = undefined;
  pipelinePoll.MR_MERGE_WAIT_BUDGET.timeoutSeconds = 1;
  pipelinePoll.MR_MERGE_WAIT_BUDGET.pollIntervalSeconds = 1;
}

let mrState;
function resetMr() {
  mrState = {
    id: MR_IID, iid: MR_IID, title: 'Add the thing', description: 'Nothing to see here.', state: 'opened', draft: false,
    source_branch: 'task/1081-probe', target_branch: 'main', labels: ['review::approved'], sha: HEAD_SHA,
    blocking_discussions_resolved: true, web_url: 'http://127.0.0.1/mr/' + MR_IID,
    diff_refs: { base_sha: 'base', head_sha: 'head', start_sha: 'start' },
  };
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const text = Buffer.concat(chunks).toString('utf8');
    let parsed = {};
    try { parsed = text ? JSON.parse(text) : {}; } catch (e) { parsed = {}; }
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const p = urlObj.pathname;
    const method = req.method;
    const countKey = method + ' ' + p.replace(/^\/api\/v4\/projects\/\d+/, '').replace(/\/\d+$/, '/:id');
    requestCounts[countKey] = (requestCounts[countKey] || 0) + 1;
    const root = '/api/v4/projects/' + PROJECT_ID;
    const mrBase = root + '/merge_requests/' + MR_IID;
    function json(status, obj, headers) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers));
      res.end(JSON.stringify(obj));
    }

    if (p === root + '/repository/branches/main' && method === 'GET') return json(200, { name: 'main', commit: { id: TIP } });
    if (p === root + '/repository/compare' && method === 'GET') return json(200, { commits: [], diffs: [] });
    if (p === mrBase && method === 'GET') return json(200, Object.assign({}, mrState, { head_pipeline: headPipeline }));
    if (p === mrBase + '/versions' && method === 'GET') {
      if (versionsMode === 'fail') return json(500, { message: 'stub: versions failure' });
      // Newest first, like GitLab: the head sha's push, then an older one.
      return json(200, [
        { id: 2, head_commit_sha: HEAD_SHA, created_at: new Date(Date.now() - pushedAgoMs).toISOString() },
        { id: 1, head_commit_sha: '9999999999999999999999999999999999999999', created_at: new Date(Date.now() - pushedAgoMs - 86400000).toISOString() },
      ], { 'X-Next-Page': '' });
    }
    if (p === mrBase + '/discussions' && method === 'GET') return json(200, [], { 'X-Next-Page': '' });
    if (p === mrBase + '/commits' && method === 'GET') {
      return json(200, [{ id: 'c1', short_id: 'c1', title: 'A clean commit', message: 'A clean commit' }], { 'X-Next-Page': '' });
    }
    if (p === mrBase + '/merge' && method === 'PUT') {
      mergeCalls += 1;
      mrState.state = 'merged';
      return json(200, Object.assign({}, mrState, { merge_commit_sha: 'merged-' + parsed.sha, force_remove_source_branch: true }));
    }
    if (p === root + '/pipelines' && method === 'GET') return json(200, branchPipelines, { 'X-Next-Page': '' });
    const idMatch = p.match(new RegExp('^' + root + '/pipelines/(\\d+)$'));
    if (idMatch && method === 'GET') {
      const id = Number(idMatch[1]);
      const all = [headPipeline].concat(branchPipelines).filter(Boolean);
      const found = all.find((x) => x.id === id);
      return json(200, { id, status: found ? found.status : 'success', web_url: pipelineUrl(id) });
    }
    if (p === '/api/graphql') return json(200, { data: { project: { mergeRequest: { mergeabilityChecks: [] } } } });

    json(404, { message: 'not found in stub: ' + method + ' ' + p });
  });
});

function text(res) {
  return res.content[0].text;
}
function legOf(report, name) {
  return report.legs.find((l) => l.leg === name);
}
async function checks() {
  const res = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  if (res.isError) throw new Error('mr_merge_checks errored: ' + text(res));
  return JSON.parse(text(res));
}
async function merge() {
  resetMr();
  return mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
}
// Runs one merge() and returns its result with the request counts the stub saw
// for that call alone. A skipped wait is a behaviour, not a duration: the wait
// loop (tools/lib/pipeline-poll.cjs) re-reads GitLab on every poll, so a call
// that never waited reads each resource once, whatever the machine load.
async function mergeCounted() {
  requestCounts = {};
  const res = await merge();
  const counts = requestCounts;
  requestCounts = {};
  return { res, counts };
}

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  const configPath = path.join(workDir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify({
    schema: 'kekrop-mcp-gitlab-config/1', host: 'http://example.invalid', projectPath: 'group/project', projectId: PROJECT_ID,
    defaultBranch: 'main', labels: { repo: 'repo::example' }, roles: {},
  }), 'utf8');
  process.env.MCP_GITLAB_PROJECT_CONFIG = configPath;
  ctxLib.loadAndCacheProjectConfig();

  // ===== Case 1: a skipped head (a ci.skip push) ============================
  reset();
  headPipeline = pipe(HEAD_ID, 'skipped', 'merge_request_event');
  branchPipelines = [pipe(BRANCH_ID, 'skipped')];
  const c1 = await mergeCounted();
  const r1 = c1.res;
  assertTrue('skipped-refused', r1.isError === true && mergeCalls === 0, JSON.stringify(r1));
  assertTrue('skipped-rule', /\(pipeline-not-run\)/.test(text(r1)), text(r1));
  assertTrue('skipped-names-sha-state', text(r1).includes(HEAD_SHA) && text(r1).includes('"skipped"'), text(r1));
  assertTrue('skipped-names-id-url', text(r1).includes('#' + HEAD_ID) && text(r1).includes(pipelineUrl(HEAD_ID)), text(r1));
  assertTrue('skipped-names-next-step', text(r1).includes('mr_pipeline_create'), text(r1));
  // No wait: a skipped pipeline is terminal, so no pipeline status is polled and
  // the head and branch pipeline reads happen exactly once each.
  assertTrue('skipped-no-wait', c1.counts['GET /merge_requests/:id'] === 1 && c1.counts['GET /pipelines'] === 1 && !c1.counts['GET /pipelines/:id'], JSON.stringify(c1.counts));
  const leg1 = legOf(await checks(), 'pipeline');
  assertTrue('skipped-checks-rule', leg1.status === 'fail' && leg1.rule === 'pipeline-not-run', JSON.stringify(leg1));
  assertTrue('skipped-checks-next-step', String(leg1.reason).includes('mr_pipeline_create') && String(leg1.reason).includes(pipelineUrl(HEAD_ID)), JSON.stringify(leg1));
  // A declared barrier must not turn the skipped head into "barrier-broken".
  ctxLib.getProjectConfig().barrier = { jobs: ['screenshots'] };
  const r1b = await merge();
  assertTrue('skipped-with-barrier-rule', r1b.isError === true && /\(pipeline-not-run\)/.test(text(r1b)) && mergeCalls === 0, text(r1b));
  // The dry run names the head sha too, never "sha null" (MCP-MR-48).
  assertTrue('skipped-checks-names-sha', String(leg1.reason).includes(HEAD_SHA) && !/sha null/.test(leg1.reason) && (leg1.extra || {}).headSha === HEAD_SHA, JSON.stringify(leg1));
  assertTrue('skipped-merge-no-null-sha', !/null/.test(text(r1)), text(r1));

  // ===== Case 1b: the realistic ci.skip sequence ==============================
  // ci.skip push -> skipped push + skipped MR pipeline (refused above) ->
  // mr_pipeline_create starts a new MR pipeline of the same sha. A skipped
  // pipeline means "not run" only while no non-skipped one exists for the sha.
  reset();
  headPipeline = pipe(102, 'running', 'merge_request_event');
  branchPipelines = [pipe(BRANCH_ID, 'skipped')];
  const r1d = await merge();
  assertTrue('started-running-waits', r1d.isError === true && /\(pipeline-running\)/.test(text(r1d)) && text(r1d).includes('#102') && mergeCalls === 0, text(r1d));
  const leg1d = legOf(await checks(), 'pipeline');
  assertTrue('started-running-checks', leg1d.status === 'fail' && leg1d.rule === 'pipeline' && (leg1d.extra || {}).pipelineId === 102, JSON.stringify(leg1d));
  headPipeline = pipe(102, 'success', 'merge_request_event');
  const leg1e = legOf(await checks(), 'pipeline');
  assertTrue('started-success-checks-pass', leg1e.status === 'pass', JSON.stringify(leg1e));
  const r1e = await merge();
  assertTrue('started-success-merges', r1e.isError === false && mergeCalls === 1, text(r1e));
  // Head pipeline green + only the push pipeline skipped: the skipped one is ignored.
  reset();
  headPipeline = pipe(HEAD_ID, 'success', 'merge_request_event');
  branchPipelines = [pipe(BRANCH_ID, 'skipped')];
  const r1c = await merge();
  assertTrue('skipped-branch-ignored-merges', r1c.isError === false && mergeCalls === 1, text(r1c));
  // A failed started pipeline still fails, on the head, despite the skipped push pipeline.
  reset();
  headPipeline = pipe(102, 'failed', 'merge_request_event');
  branchPipelines = [pipe(BRANCH_ID, 'skipped')];
  const r1f = await merge();
  assertTrue('started-failed-refused', r1f.isError === true && /\(pipeline\)/.test(text(r1f)) && text(r1f).includes('#102') && mergeCalls === 0, text(r1f));
  // Skipped head pipeline, the push pipeline of the sha ran green: the skipped one is ignored.
  reset();
  headPipeline = pipe(HEAD_ID, 'skipped', 'merge_request_event');
  branchPipelines = [pipe(BRANCH_ID, 'success')];
  const r1g = await merge();
  assertTrue('skipped-head-ignored-merges', r1g.isError === false && mergeCalls === 1, text(r1g));

  // ===== Case 2: no pipeline, past the grace period =========================
  reset();
  pushedAgoMs = 10 * 60 * 1000;
  const c2 = await mergeCounted();
  const r2 = c2.res;
  assertTrue('none-past-grace-refused', r2.isError === true && mergeCalls === 0, JSON.stringify(r2));
  assertTrue('none-past-grace-rule', /\(pipeline-not-run\)/.test(text(r2)), text(r2));
  assertTrue('none-past-grace-names-sha-next-step', text(r2).includes(HEAD_SHA) && text(r2).includes('mr_pipeline_create'), text(r2));
  // No wait: the covered pipelines are looked up once, not re-polled until the budget ends.
  assertTrue('none-past-grace-no-wait', c2.counts['GET /merge_requests/:id'] === 1 && c2.counts['GET /pipelines'] === 1 && !c2.counts['GET /pipelines/:id'], JSON.stringify(c2.counts));
  const leg2 = legOf(await checks(), 'pipeline');
  assertTrue('none-past-grace-checks-rule', leg2.status === 'fail' && leg2.rule === 'pipeline-not-run' && String(leg2.reason).includes(HEAD_SHA), JSON.stringify(leg2));

  // ===== Case 3: no pipeline, within the grace period ========================
  reset();
  pushedAgoMs = 5 * 1000;
  const t3 = Date.now();
  const r3 = await merge();
  assertTrue('none-within-grace-running', r3.isError === true && /\(pipeline-running\)/.test(text(r3)) && text(r3).includes(HEAD_SHA) && mergeCalls === 0, text(r3));
  assertTrue('none-within-grace-waited', Date.now() - t3 >= 900, 'took ' + (Date.now() - t3) + ' ms');
  const leg3 = legOf(await checks(), 'pipeline');
  assertTrue('none-within-grace-checks-rule', leg3.status === 'fail' && leg3.rule === 'pipeline' && String(leg3.reason).includes(HEAD_SHA), JSON.stringify(leg3));

  // ===== Case 4: push time unreadable -> never refused early =================
  reset();
  versionsMode = 'fail';
  const r4 = await merge();
  assertTrue('unreadable-push-time-running', r4.isError === true && /\(pipeline-running\)/.test(text(r4)) && mergeCalls === 0, text(r4));
  const leg4 = legOf(await checks(), 'pipeline');
  assertTrue('unreadable-push-time-checks-rule', leg4.status === 'fail' && leg4.rule === 'pipeline', JSON.stringify(leg4));

  // ===== Case 5: the wait itself carries the head past the grace period ======
  reset();
  pipelinePoll.MR_MERGE_WAIT_BUDGET.timeoutSeconds = 2;
  pushedAgoMs = 119 * 1000 + 200;
  const r5 = await merge();
  assertTrue('crossed-grace-during-wait', r5.isError === true && /\(pipeline-not-run\)/.test(text(r5)) && mergeCalls === 0, text(r5));

  // ===== Case 6: a green head merges as before ===============================
  reset();
  headPipeline = pipe(HEAD_ID, 'success', 'merge_request_event');
  const r6 = await merge();
  assertTrue('green-merges', r6.isError === false && mergeCalls === 1, JSON.stringify(r6));

  server.close();
  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-merge-no-run-pipeline.test.sh cases passed (a skipped head refuses at once as "pipeline-not-run" ' +
      'naming sha, pipeline and the mr_pipeline_create next step, barrier or not; no pipeline past the grace period ' +
      'refuses the same way without waiting; within it the gate waits and ends as "pipeline-running" while the dry run ' +
      'fails the leg as "pipeline"; an unreadable push time never refuses early; a wait that crosses the bound ends as ' +
      '"pipeline-not-run"; a green head merges)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  server.close();
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
