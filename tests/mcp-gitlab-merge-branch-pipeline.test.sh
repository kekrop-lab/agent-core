#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the merge gate's covered-pipelines leg (Task #949, part of Issue
# #946): tools/lib/merge-gate.cjs (resolveCoveredPipelines,
# evaluateCoveredPipelinesLeg, evaluateCoveredPipelinesLegWait and the
# barrier lookup across pipelines) as driven by tools/mr-merge.cjs and
# tools/mr-merge-checks.cjs.
#
# The defect it pins: a consumer whose layer job runs only in merge-request
# pipelines makes a one-job MR pipeline the MR head pipeline, while the jobs
# without `rules:` run only in the branch (`push`) pipeline of the same commit;
# the gate read the head pipeline alone and merged over a red or running
# branch pipeline. The reproduction (case 1) merges on the code before the fix:
#   MCP_TOOLS_DIR=<tooling/mcp-gitlab/tools of the pre-fix tree> sh tests/mcp-gitlab-merge-branch-pipeline.test.sh
#
# Deliberately at the repository ROOT, outside every vendored layer; runs
# against the WORKING TREE copy of tooling/mcp-gitlab/ unless MCP_TOOLS_DIR
# points elsewhere. Picked up by the tests-core CI job through the
# tests/mcp-gitlab-*.test.sh glob line of scripts/ci-test-groups/core.list.
# Self-contained: an in-process stub HTTP GitLab on loopback, a throwaway PAT
# file in a scratch directory, no network, no real token. Needs node.
#
# Cases:
#   1. Reproduction: head pipeline success, newest push pipeline of the same
#      sha failed -> mr_merge refuses (rule "pipeline") naming the branch
#      pipeline's id and URL; nothing merged. mr_merge_checks reports the same.
#   2. A running branch pipeline is waited on (polled more than once) and the
#      call then merges; one that never finishes ends as "pipeline-running"
#      naming the branch pipeline; mr_merge_checks never waits.
#   3. A push pipeline of another sha (even a failed one) and a failed
#      pipeline of another source (schedule) are ignored; the newest push
#      pipeline of the sha decides over an older failed one.
#   4. The head pipeline that is itself the push pipeline is counted once.
#   5. No push pipeline for the sha: the head pipeline alone, as before.
#   6. canceled / failed branch pipeline refuse as "pipeline", skipped as "pipeline-not-run" (MCP-MR-47);
#      manual / blocked refuse as "pipeline-awaiting-action" naming the jobs;
#      both through mr_merge and mr_merge_checks.
#   7. An API failure (or a non-list body) reading the branch pipelines
#      refuses rather than passes, through both tools.
#   8. barrier.jobs across the two pipelines: found in only one -> that one
#      decides; in none -> "barrier-broken" naming both; failed in the branch
#      pipeline -> "barrier-failed" with a thread naming that pipeline; an
#      unplayed one is played by mr_merge and only reported by mr_merge_checks;
#      a running one is waited on.
#   9. mr_merge_checks keeps ONE pipeline row (21 legs) that lists the covered
#      pipelines when it passes.
#  10. Task #980 reproduction (Issue #976): the MR head sha is X, head_pipeline
#      is a green pipeline of ANOTHER sha Y, and no pipeline of X exists yet ->
#      mr_merge_checks reports the pipeline leg failed naming X, mr_merge waits
#      the budget, then refuses (retryable rule "pipeline-running", naming X)
#      and records no merge call. A red head pipeline of another sha does not
#      block either, and a branch pipeline of another sha is not covered.
#      On the code before the fix this passes the leg and merges:
#        MCP_TOOLS_DIR=<tooling/mcp-gitlab/tools of the pre-fix tree> sh tests/mcp-gitlab-merge-branch-pipeline.test.sh
#  11. A pipeline of X that appears mid-wait (as a push pipeline, or as the
#      refreshed head pipeline) and then succeeds lets ONE mr_merge call
#      proceed and merge; one that appears and fails refuses as "pipeline".
#      A head pipeline without any sha is not covered either.
#  12. CI-FP-6: a green head pipeline that lacks a heavy job its input filter left out passes the pipeline
#      leg (the leg reads the pipeline status, never an expected job list) and mr_merge merges.
#
# Usage: sh tests/mcp-gitlab-merge-branch-pipeline.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-MR-8 — a running or delayed covered pipeline, or none for a just-pushed head, is waited on
#   MCP-MR-9 — a manual or blocked covered pipeline is refused at once
#   MCP-MR-12 — mr_merge_checks is a read-only dry run
#   MCP-MR-13 — mr_merge_checks never waits
#   MCP-MR-38 — the pipeline leg covers only pipelines of the MR head sha: its head pipeline and the latest branch pipeline
#   MCP-MR-39 — a named barrier job is looked up in every covered pipeline
#   MCP-MR-40 — a refusal names the pipeline's id and URL; with no branch pipeline for the sha the head pipeline of that sha alone is covered
#   MCP-CONF-8 — barrier.jobs checks each named job in the covered pipelines
#   MCP-MR-42 — with no pipeline for the head sha the leg does not pass: mr_merge waits then refuses, mr_merge_checks reports it, both naming the sha
#   MCP-MR-47 — a skipped covered pipeline is refused under the dedicated rule pipeline-not-run (case 6; the grace-period cases live in mcp-gitlab-merge-no-run-pipeline.test.sh)
#   CI-FP-6 — a job left out of a merge request pipeline by its input filter is not a failure of the merge gate (the pipeline leg half)
#   TOOL-MCPENF-5 —mr_merge's pipeline leg waits for a pipeline of the head sha to appear, then refuses before any mutation
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="${MCP_TOOLS_DIR:-$REPO_ROOT/tooling/mcp-gitlab/tools}"

[ -f "$TOOLS_DIR/mr-merge.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-merge.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/mr-merge-checks.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-merge-checks.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-merge-branch-pipeline.$$)"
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
const OLD_SHA = '9999999999999999999999999999999999999999';
const TIP = '1111111111111111111111111111111111111111';
const HEAD_ID = 100;
const BRANCH_ID = 101;

// ---- mutable fake state, reset by reset() before every case ----------------
let headStatus;
let headPipelineFn; // (mrReadCount) -> the MR's head_pipeline object or null; default: a pipeline of HEAD_SHA
let mrReads;
let branchPipelines; // what GET /pipelines answers
let listScript; // optional (listReadCount) -> list; overrides branchPipelines
let listReads;
let listMode; // 'ok' | 'fail' | 'shape'
let listQueries;
let pollScripts; // pipeline id -> [status per poll read]; the last entry sticks
let pollReads; // pipeline id -> number of GET /pipelines/:id reads
let jobsByPipeline; // pipeline id -> [{name, status}]
let jobsScripts; // pipeline id -> fn(readCount) -> jobs
let jobsReads;
let mergeCalls;
let playCalls;
let discussionBodies;

function pipelineUrl(id) {
  return 'http://127.0.0.1/pipeline/' + id;
}
function pipe(id, status, extra) {
  return Object.assign({ id, status, sha: HEAD_SHA, source: 'push', ref: 'task/949-probe', web_url: pipelineUrl(id) }, extra || {});
}
function reset() {
  headStatus = 'success';
  headPipelineFn = null;
  mrReads = 0;
  listScript = null;
  listReads = 0;
  branchPipelines = [];
  listMode = 'ok';
  listQueries = [];
  pollScripts = {};
  pollReads = {};
  jobsByPipeline = {};
  jobsScripts = {};
  jobsReads = {};
  mergeCalls = 0;
  playCalls = 0;
  discussionBodies = [];
  ctxLib.getProjectConfig().barrier = undefined;
  pipelinePoll.MR_MERGE_WAIT_BUDGET.timeoutSeconds = 3;
  pipelinePoll.MR_MERGE_WAIT_BUDGET.pollIntervalSeconds = 1;
}
function job(id, name, status) {
  return { id, name, status, web_url: 'http://127.0.0.1/job/' + id, allow_failure: false };
}

let mrState;
function resetMr() {
  mrState = {
    id: MR_IID, iid: MR_IID, title: 'Add the thing', description: 'Nothing to see here.', state: 'opened', draft: false,
    source_branch: 'task/949-probe', target_branch: 'main', labels: ['review::approved'], sha: HEAD_SHA,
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
    const root = '/api/v4/projects/' + PROJECT_ID;
    const mrBase = root + '/merge_requests/' + MR_IID;
    function json(status, obj, headers) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers));
      res.end(JSON.stringify(obj));
    }

    if (p === root + '/repository/branches/main' && method === 'GET') return json(200, { name: 'main', commit: { id: TIP } });
    if (p === root + '/repository/compare' && method === 'GET') return json(200, { commits: [], diffs: [] });

    if (p === mrBase && method === 'GET') {
      mrReads += 1;
      return json(200, Object.assign({}, mrState, {
        head_pipeline: headPipelineFn
          ? headPipelineFn(mrReads)
          : { id: HEAD_ID, status: headStatus, sha: HEAD_SHA, source: 'merge_request_event', web_url: pipelineUrl(HEAD_ID) },
      }));
    }
    if (p === mrBase + '/discussions' && method === 'GET') return json(200, [], { 'X-Next-Page': '' });
    if (p === mrBase + '/discussions' && method === 'POST') {
      discussionBodies.push(parsed.body);
      return json(201, { id: 'd' + discussionBodies.length, notes: [{ id: 1, body: parsed.body, type: null }] });
    }
    if (p === mrBase + '/commits' && method === 'GET') {
      return json(200, [{ id: 'c1', short_id: 'c1', title: 'A clean commit', message: 'A clean commit' }], { 'X-Next-Page': '' });
    }
    if (p === mrBase + '/merge' && method === 'PUT') {
      mergeCalls += 1;
      mrState.state = 'merged';
      return json(200, Object.assign({}, mrState, { merge_commit_sha: 'merged-' + parsed.sha, force_remove_source_branch: true }));
    }

    if (p === root + '/pipelines' && method === 'GET') {
      listQueries.push(Object.fromEntries(urlObj.searchParams.entries()));
      if (listMode === 'fail') return json(500, { message: 'stub: pipelines list failure' });
      if (listMode === 'shape') return json(200, { not: 'a list' });
      listReads += 1;
      return json(200, listScript ? listScript(listReads) : branchPipelines, { 'X-Next-Page': '' });
    }
    const idMatch = p.match(new RegExp('^' + root + '/pipelines/(\\d+)$'));
    if (idMatch && method === 'GET') {
      const id = Number(idMatch[1]);
      pollReads[id] = (pollReads[id] || 0) + 1;
      const script = pollScripts[id] || ['success'];
      const status = script[Math.min(pollReads[id] - 1, script.length - 1)];
      return json(200, { id, status, web_url: pipelineUrl(id) });
    }
    const jobsMatch = p.match(new RegExp('^' + root + '/pipelines/(\\d+)/jobs$'));
    if (jobsMatch && method === 'GET') {
      const id = Number(jobsMatch[1]);
      jobsReads[id] = (jobsReads[id] || 0) + 1;
      const jobs = jobsScripts[id] ? jobsScripts[id](jobsReads[id]) : jobsByPipeline[id] || [];
      return json(200, jobs, { 'X-Next-Page': '' });
    }
    if (p.match(new RegExp('^' + root + '/jobs/(\\d+)/play$')) && method === 'POST') {
      playCalls += 1;
      return json(201, { id: 1, status: 'running' });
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
function setBarrier(names) {
  ctxLib.getProjectConfig().barrier = { jobs: names };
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

  // ===== Case 1: the reproduction ===========================================
  reset(); resetMr();
  branchPipelines = [pipe(BRANCH_ID, 'failed')];
  const r1 = await merge();
  assertTrue('repro-refused', r1.isError === true, 'mr_merge merged over a red branch pipeline: ' + JSON.stringify(r1));
  assertTrue('repro-no-merge', mergeCalls === 0, 'merge calls: ' + mergeCalls);
  if (r1.isError) {
    assertTrue('repro-rule', /\(pipeline\)/.test(text(r1)), text(r1));
    assertTrue('repro-names-id', text(r1).includes('#' + BRANCH_ID), text(r1));
    assertTrue('repro-names-url', text(r1).includes(pipelineUrl(BRANCH_ID)), text(r1));
    assertTrue('repro-says-branch', /branch pipeline/.test(text(r1)), text(r1));
  }
  const q = listQueries[0] || {};
  assertTrue('list-query-narrowed', q.ref === 'task/949-probe' && q.sha === HEAD_SHA && q.source === 'push', JSON.stringify(q));
  const rep1 = await checks();
  const leg1 = legOf(rep1, 'pipeline');
  assertTrue('repro-checks-fail', leg1.status === 'fail' && leg1.rule === 'pipeline', JSON.stringify(leg1));
  assertTrue('repro-checks-names-id-url', String(leg1.reason).includes('#' + BRANCH_ID) && String(leg1.reason).includes(pipelineUrl(BRANCH_ID)), JSON.stringify(leg1));
  assertTrue('repro-checks-says-branch', /branch pipeline/.test(leg1.reason) && (leg1.extra || {}).pipelineKind === 'branch', JSON.stringify(leg1));

  // ===== Case 2: a running branch pipeline is waited on =====================
  reset();
  branchPipelines = [pipe(BRANCH_ID, 'running')];
  pollScripts[BRANCH_ID] = ['running', 'running', 'success'];
  const r2 = await merge();
  assertTrue('wait-then-merge', r2.isError === false && mergeCalls === 1, JSON.stringify(r2));
  assertTrue('wait-polled-more-than-once', (pollReads[BRANCH_ID] || 0) >= 3, 'polls: ' + pollReads[BRANCH_ID]);
  assertTrue('wait-never-polled-head', (pollReads[HEAD_ID] || 0) === 0, 'head polls: ' + pollReads[HEAD_ID]);

  reset();
  branchPipelines = [pipe(BRANCH_ID, 'running')];
  pollScripts[BRANCH_ID] = ['running'];
  pipelinePoll.MR_MERGE_WAIT_BUDGET.timeoutSeconds = 1;
  const r2b = await merge();
  assertTrue('wait-ceiling-refused', r2b.isError === true && /\(pipeline-running\)/.test(text(r2b)), JSON.stringify(r2b));
  assertTrue('wait-ceiling-names-branch', /branch pipeline #101/.test(text(r2b)) && text(r2b).includes('call mr_merge again'), text(r2b));
  assertTrue('wait-ceiling-no-merge', mergeCalls === 0, 'merge calls: ' + mergeCalls);

  reset(); resetMr();
  branchPipelines = [pipe(BRANCH_ID, 'running')];
  const started = Date.now();
  const rep2 = await checks();
  const leg2 = legOf(rep2, 'pipeline');
  assertTrue('dry-run-running-fails', leg2.status === 'fail' && leg2.rule === 'pipeline', JSON.stringify(leg2));
  assertTrue('dry-run-never-waits', Date.now() - started < 2000 && (pollReads[BRANCH_ID] || 0) === 0, 'polls: ' + pollReads[BRANCH_ID]);

  // ===== Case 3: other shas / sources are ignored; the newest push pipeline decides
  reset();
  branchPipelines = [pipe(120, 'failed', { sha: OLD_SHA }), pipe(121, 'failed', { source: 'schedule' })];
  const r3 = await merge();
  assertTrue('stale-sha-and-other-source-ignored', r3.isError === false && mergeCalls === 1, JSON.stringify(r3));
  const rep3 = await checks();
  assertTrue('stale-sha-checks-single-covered', legOf(rep3, 'pipeline').status === 'pass' && ((legOf(rep3, "pipeline").extra || {}).coveredPipelines || []).length === 1, JSON.stringify(legOf(rep3, 'pipeline')));

  reset();
  branchPipelines = [pipe(99, 'failed'), pipe(BRANCH_ID, 'success'), pipe(98, 'failed')];
  const r3b = await merge();
  assertTrue('newest-push-pipeline-decides', r3b.isError === false && mergeCalls === 1, JSON.stringify(r3b));
  const rep3b = await checks();
  const covered3b = (legOf(rep3b, "pipeline").extra || {}).coveredPipelines || [];
  assertTrue('newest-covered-listed', covered3b.length === 2 && covered3b[1].id === BRANCH_ID && covered3b[1].kind === 'branch', JSON.stringify(covered3b));

  // ===== Case 4: the head pipeline that is itself the push pipeline counts once
  reset();
  branchPipelines = [pipe(HEAD_ID, 'success')];
  const r4 = await merge();
  assertTrue('same-pipeline-merges', r4.isError === false && mergeCalls === 1, JSON.stringify(r4));
  const rep4 = await checks();
  assertTrue('same-pipeline-counted-once', ((legOf(rep4, "pipeline").extra || {}).coveredPipelines || []).length === 1, JSON.stringify(legOf(rep4, 'pipeline')));
  reset();
  headStatus = 'failed';
  branchPipelines = [pipe(HEAD_ID, 'failed')];
  const r4b = await merge();
  assertTrue('same-pipeline-failed-refuses-as-head', r4b.isError === true && /head pipeline #100/.test(text(r4b)) && !/branch pipeline/.test(text(r4b)), text(r4b));

  // ===== Case 5: no branch pipeline -> the head pipeline alone ==============
  reset();
  const r5 = await merge();
  assertTrue('no-branch-pipeline-merges', r5.isError === false && mergeCalls === 1, JSON.stringify(r5));
  const rep5 = await checks();
  assertTrue('no-branch-pipeline-checks-pass', legOf(rep5, 'pipeline').status === 'pass' && ((legOf(rep5, "pipeline").extra || {}).coveredPipelines || []).length === 1, JSON.stringify(legOf(rep5, 'pipeline')));
  reset();
  headStatus = 'failed';
  const r5b = await merge();
  assertTrue('no-branch-pipeline-red-head-refuses', r5b.isError === true && /head pipeline #100/.test(text(r5b)) && text(r5b).includes(pipelineUrl(HEAD_ID)), text(r5b));

  // ===== Case 6: terminal / resting statuses refuse ==========================
  for (const status of ['failed', 'canceled', 'skipped']) {
    reset();
    branchPipelines = [pipe(BRANCH_ID, status)];
    // A skipped push pipeline alone is ignored next to a run head pipeline (MCP-MR-47); the whole sha must be skipped.
    const headStaysGreen = status !== 'skipped';
    if (!headStaysGreen) headStatus = 'skipped';
    const r = await merge();
    // A skipped covered pipeline carries the dedicated rule of MCP-MR-47; the other terminal statuses keep "pipeline".
    const expectedRule = status === 'skipped' ? 'pipeline-not-run' : 'pipeline';
    assertTrue('status-' + status + '-refused', r.isError === true && text(r).includes('(' + expectedRule + ')') && text(r).includes('#' + (status === 'skipped' ? HEAD_ID : BRANCH_ID)) && mergeCalls === 0, JSON.stringify(r));
    const leg = legOf(await checks(), 'pipeline');
    assertTrue('status-' + status + '-checks-fail', leg.status === 'fail' && leg.rule === expectedRule && (leg.extra || {}).status === status, JSON.stringify(leg));
  }
  for (const status of ['manual', 'blocked']) {
    reset();
    branchPipelines = [pipe(BRANCH_ID, status)];
    jobsByPipeline[BRANCH_ID] = [job(5, 'deploy-gate', 'manual'), job(6, 'lint', 'success')];
    const r = await merge();
    assertTrue('status-' + status + '-awaiting-action', r.isError === true && /\(pipeline-awaiting-action\)/.test(text(r)) && mergeCalls === 0, JSON.stringify(r));
    assertTrue('status-' + status + '-names-id-url-jobs', text(r).includes('#' + BRANCH_ID) && text(r).includes(pipelineUrl(BRANCH_ID)) && text(r).includes('deploy-gate') && /branch pipeline/.test(text(r)), text(r));
    assertTrue('status-' + status + '-never-waited', (pollReads[BRANCH_ID] || 0) === 0, 'polls: ' + pollReads[BRANCH_ID]);
    const leg = legOf(await checks(), 'pipeline');
    assertTrue('status-' + status + '-checks-same-rule', leg.status === 'fail' && leg.rule === 'pipeline-awaiting-action' && String(leg.reason).includes('deploy-gate'), JSON.stringify(leg));
  }

  // ===== Case 7: an unreadable branch-pipeline list refuses =================
  for (const mode of ['fail', 'shape']) {
    reset();
    listMode = mode;
    const r = await merge();
    assertTrue('list-' + mode + '-refused', r.isError === true && /\(pipeline\)/.test(text(r)) && /branch pipelines/.test(text(r)) && mergeCalls === 0, JSON.stringify(r));
    const leg = legOf(await checks(), 'pipeline');
    assertTrue('list-' + mode + '-checks-fail', leg.status === 'fail' && leg.rule === 'pipeline' && /branch pipelines/.test(leg.reason), JSON.stringify(leg));
  }

  // ===== Case 8: barrier.jobs across the two pipelines ========================
  // 8a. the named job lives only in the branch pipeline; the head pipeline holds other jobs.
  reset();
  setBarrier(['barrier-a']);
  branchPipelines = [pipe(BRANCH_ID, 'success')];
  jobsByPipeline[HEAD_ID] = [job(1, 'screenshots', 'success')];
  jobsByPipeline[BRANCH_ID] = [job(2, 'barrier-a', 'success')];
  const r8a = await merge();
  assertTrue('barrier-only-in-branch-merges', r8a.isError === false && mergeCalls === 1, JSON.stringify(r8a));
  const leg8a = legOf(await checks(), 'barrier');
  assertTrue('barrier-only-in-branch-checks-pass', leg8a.status === 'pass', JSON.stringify(leg8a));

  // 8b. in neither pipeline -> barrier-broken naming both.
  reset();
  setBarrier(['barrier-a']);
  branchPipelines = [pipe(BRANCH_ID, 'success')];
  jobsByPipeline[HEAD_ID] = [job(1, 'screenshots', 'success')];
  jobsByPipeline[BRANCH_ID] = [job(2, 'lint', 'success')];
  const r8b = await merge();
  assertTrue('barrier-in-none-broken', r8b.isError === true && /\(barrier-broken\)/.test(text(r8b)) && text(r8b).includes('#100') && text(r8b).includes('#101'), JSON.stringify(r8b));
  const leg8b = legOf(await checks(), 'barrier');
  assertTrue('barrier-in-none-checks-fail', leg8b.status === 'fail' && leg8b.rule === 'barrier-broken', JSON.stringify(leg8b));

  // 8c. failed in the branch pipeline (head pipeline holds it green too) -> thread names the branch pipeline.
  reset();
  setBarrier(['barrier-a']);
  branchPipelines = [pipe(BRANCH_ID, 'failed')];
  jobsByPipeline[HEAD_ID] = [job(1, 'barrier-a', 'success')];
  jobsByPipeline[BRANCH_ID] = [job(2, 'barrier-a', 'failed')];
  const r8c = await merge();
  assertTrue('barrier-failed-in-branch', r8c.isError === true && /\(barrier-failed\)/.test(text(r8c)) && text(r8c).includes('#101') && mergeCalls === 0, JSON.stringify(r8c));
  assertTrue('barrier-failed-thread-names-branch-pipeline', discussionBodies.length === 1 && /pipeline #101/.test(discussionBodies[0]), JSON.stringify(discussionBodies));
  discussionBodies = [];
  const leg8c = legOf(await checks(), 'barrier');
  assertTrue('barrier-failed-checks-no-thread', leg8c.status === 'fail' && leg8c.rule === 'barrier-failed' && discussionBodies.length === 0, JSON.stringify(leg8c));

  // 8d. unplayed in the branch pipeline: played by mr_merge, only reported by mr_merge_checks.
  reset();
  setBarrier(['barrier-a']);
  branchPipelines = [pipe(BRANCH_ID, 'manual')];
  jobsByPipeline[HEAD_ID] = [job(1, 'screenshots', 'success')];
  jobsByPipeline[BRANCH_ID] = [job(2, 'barrier-a', 'manual')];
  const leg8d = legOf(await checks(), 'barrier');
  assertTrue('barrier-unplayed-checks-not-played', leg8d.status === 'fail' && leg8d.rule === 'barrier-not-started' && playCalls === 0, JSON.stringify(leg8d));
  const r8d = await merge();
  assertTrue('barrier-unplayed-played-by-merge', r8d.isError === true && /\(barrier-started\)/.test(text(r8d)) && playCalls === 1 && mergeCalls === 0, JSON.stringify(r8d));

  // 8e. running in the branch pipeline: waited on, then merges.
  reset();
  setBarrier(['barrier-a']);
  branchPipelines = [pipe(BRANCH_ID, 'success')];
  jobsByPipeline[HEAD_ID] = [job(1, 'screenshots', 'success')];
  jobsScripts[BRANCH_ID] = (n) => [job(2, 'barrier-a', n < 3 ? 'running' : 'success')];
  const r8e = await merge();
  assertTrue('barrier-running-waited-then-merges', r8e.isError === false && mergeCalls === 1 && jobsReads[BRANCH_ID] >= 3, JSON.stringify(r8e) + ' reads: ' + jobsReads[BRANCH_ID]);

  // 8f. unplayed in the MR pipeline while the branch pipeline is already red: nothing is played.
  reset();
  setBarrier(['barrier-a']);
  headStatus = 'manual';
  branchPipelines = [pipe(BRANCH_ID, 'failed')];
  jobsByPipeline[HEAD_ID] = [job(1, 'barrier-a', 'manual')];
  jobsByPipeline[BRANCH_ID] = [job(2, 'lint', 'failed')];
  const r8f = await merge();
  assertTrue('barrier-red-branch-refuses-before-play', r8f.isError === true && /\(pipeline\)/.test(text(r8f)) && text(r8f).includes('#101') && /branch pipeline/.test(text(r8f)), JSON.stringify(r8f));
  assertTrue('barrier-red-branch-never-played', playCalls === 0 && mergeCalls === 0, 'play=' + playCalls + ' merge=' + mergeCalls);
  const leg8f = legOf(await checks(), 'barrier');
  assertTrue('barrier-red-branch-checks-fail-not-started-not-reported', leg8f.status === 'fail' && leg8f.rule === 'pipeline' && playCalls === 0, JSON.stringify(leg8f));

  // 8g. same, but the red thing is a failed declared job in the branch pipeline: refused as barrier-failed, nothing played.
  reset();
  setBarrier(['barrier-a']);
  headStatus = 'manual';
  branchPipelines = [pipe(BRANCH_ID, 'failed')];
  jobsByPipeline[HEAD_ID] = [job(1, 'barrier-a', 'manual')];
  jobsByPipeline[BRANCH_ID] = [job(2, 'barrier-a', 'failed')];
  const r8g = await merge();
  assertTrue('barrier-failed-elsewhere-refuses-before-play', r8g.isError === true && /\(barrier-failed\)/.test(text(r8g)) && text(r8g).includes('#101'), JSON.stringify(r8g));
  assertTrue('barrier-failed-elsewhere-never-played', playCalls === 0 && mergeCalls === 0, 'play=' + playCalls + ' merge=' + mergeCalls);

  // ===== Case 9: still one pipeline row =====================================
  reset();
  branchPipelines = [pipe(BRANCH_ID, 'success')];
  const rep9 = await checks();
  assertTrue('one-pipeline-row', rep9.legs.filter((l) => l.rule === 'pipeline').length === 1 && rep9.legs.length === 23, 'legs: ' + rep9.legs.length);
  const leg9 = legOf(rep9, 'pipeline');
  assertTrue('covered-listed-on-pass', leg9.status === 'pass' && ((leg9.extra || {}).coveredPipelines || []).map((c) => c.id).join(',') === '100,101', JSON.stringify(leg9));

  // ===== Case 10: Task #980 — a green head pipeline of ANOTHER sha is not covered
  // The MR head sha is X (HEAD_SHA); head_pipeline is a success of sha Y
  // (OLD_SHA); GitLab has not created any pipeline of X yet.
  const stalePipeline = (status) => () => ({ id: 90, status, sha: OLD_SHA, source: 'merge_request_event', web_url: pipelineUrl(90) });
  reset();
  headPipelineFn = stalePipeline('success');
  const rep10 = await checks();
  const leg10 = legOf(rep10, 'pipeline');
  assertTrue('stale-head-checks-fail', leg10.status === 'fail' && leg10.rule === 'pipeline', JSON.stringify(leg10));
  assertTrue('stale-head-checks-names-head-sha', String(leg10.reason).includes(HEAD_SHA) && !String(leg10.reason).includes(OLD_SHA), JSON.stringify(leg10));
  assertTrue('stale-head-checks-never-waits', listReads === 1 && (pollReads[90] || 0) === 0, 'list reads: ' + listReads);
  reset();
  headPipelineFn = stalePipeline('success');
  pipelinePoll.MR_MERGE_WAIT_BUDGET.timeoutSeconds = 2;
  const r10 = await merge();
  assertTrue('stale-head-merge-refused', r10.isError === true && mergeCalls === 0, 'merged over a pipeline of another sha: ' + JSON.stringify(r10));
  if (r10.isError) {
    assertTrue('stale-head-merge-retryable-rule', /\(pipeline-running\)/.test(text(r10)) && text(r10).includes('call mr_merge again'), text(r10));
    assertTrue('stale-head-merge-says-what-to-check', text(r10).includes('If this repeats across calls, check that CI creates a pipeline for this sha'), text(r10));
    assertTrue('stale-head-merge-names-head-sha', text(r10).includes(HEAD_SHA) && !text(r10).includes(OLD_SHA), text(r10));
  }
  assertTrue('stale-head-merge-waited', listReads >= 2, 'list reads: ' + listReads);
  assertTrue('stale-head-merge-no-merge-call', mergeCalls === 0, 'merge calls: ' + mergeCalls);
  // A superseded RED head pipeline must not block the MR either (it is not covered).
  reset();
  headPipelineFn = stalePipeline('failed');
  branchPipelines = [pipe(BRANCH_ID, 'success')];
  const r10b = await merge();
  assertTrue('stale-red-head-does-not-block', r10b.isError === false && mergeCalls === 1, JSON.stringify(r10b));
  const covered10b = ((legOf(await checks(), 'pipeline').extra || {}).coveredPipelines || []).map((c) => c.id).join(',');
  assertTrue('stale-red-head-only-branch-covered', covered10b === String(BRANCH_ID), 'covered: ' + covered10b);
  // A branch pipeline of another sha is not covered either, so nothing is covered.
  reset();
  headPipelineFn = () => null;
  branchPipelines = [pipe(120, 'success', { sha: OLD_SHA })];
  pipelinePoll.MR_MERGE_WAIT_BUDGET.timeoutSeconds = 1;
  const r10c = await merge();
  assertTrue('no-head-pipeline-other-sha-branch-refused', r10c.isError === true && /\(pipeline-running\)/.test(text(r10c)) && text(r10c).includes(HEAD_SHA) && mergeCalls === 0, JSON.stringify(r10c));
  // A head pipeline carrying no sha at all cannot be matched to the head sha.
  reset();
  headPipelineFn = () => ({ id: 91, status: 'success' });
  const leg10d = legOf(await checks(), 'pipeline');
  assertTrue('head-pipeline-without-sha-not-covered', leg10d.status === 'fail' && String(leg10d.reason).includes(HEAD_SHA), JSON.stringify(leg10d));

  // ===== Case 11: a pipeline of X that appears mid-wait ======================
  // 11a. as a push pipeline: the list is empty for the first two reads, then lists a running one that succeeds.
  reset();
  headPipelineFn = stalePipeline('success');
  listScript = (n) => (n < 3 ? [] : [pipe(BRANCH_ID, 'running')]);
  pollScripts[BRANCH_ID] = ['running', 'success'];
  const r11a = await merge();
  assertTrue('appears-mid-wait-merges-in-one-call', r11a.isError === false && mergeCalls === 1, JSON.stringify(r11a));
  assertTrue('appears-mid-wait-polled-list-repeatedly', listReads >= 3, 'list reads: ' + listReads);
  assertTrue('appears-mid-wait-waited-for-it', (pollReads[BRANCH_ID] || 0) >= 2 && (pollReads[90] || 0) === 0, 'polls: ' + pollReads[BRANCH_ID] + '/' + pollReads[90]);
  // 11b. as the refreshed MR head pipeline (the MR resource is re-read while waiting).
  reset();
  headPipelineFn = (n) => (n < 3
    ? { id: 90, status: 'success', sha: OLD_SHA, source: 'merge_request_event', web_url: pipelineUrl(90) }
    : { id: HEAD_ID, status: 'success', sha: HEAD_SHA, source: 'merge_request_event', web_url: pipelineUrl(HEAD_ID) });
  const r11b = await merge();
  assertTrue('appears-as-head-pipeline-merges', r11b.isError === false && mergeCalls === 1 && mrReads >= 3, JSON.stringify(r11b) + ' mr reads: ' + mrReads);
  // 11c. appears and fails: refused as a failed pipeline of the head sha.
  reset();
  headPipelineFn = stalePipeline('success');
  listScript = (n) => (n < 2 ? [] : [pipe(BRANCH_ID, 'failed')]);
  const r11c = await merge();
  assertTrue('appears-failed-refused', r11c.isError === true && /\(pipeline\)/.test(text(r11c)) && text(r11c).includes('#' + BRANCH_ID) && mergeCalls === 0, JSON.stringify(r11c));
  // 11d. an unreadable list while waiting refuses rather than waits on.
  reset();
  headPipelineFn = stalePipeline('success');
  listScript = (n) => (n < 2 ? [] : { not: 'a list' });
  const r11d = await merge();
  assertTrue('wait-unreadable-list-refused', r11d.isError === true && /\(pipeline\)/.test(text(r11d)) && /branch pipelines/.test(text(r11d)) && mergeCalls === 0, JSON.stringify(r11d));

  // ===== Case 12: CI-FP-6 — a job left out of the MR pipeline by its input filter is not a failure ======
  // The head pipeline is green and lists only the light guard jobs: a filtered heavy job (ui-web-a11y and the
  // like) was never created. The gate reads the pipeline status, never a list of expected jobs.
  reset();
  jobsByPipeline[HEAD_ID] = [job(1, 'docs-facts-check', 'success'), job(2, 'ui-linkage-check', 'success'), job(3, 'ui-locale-check', 'success')];
  const rep12 = await checks();
  const leg12 = legOf(rep12, 'pipeline');
  assertTrue('filtered-job-absent-pipeline-leg-passes', leg12.status === 'pass' && (jobsReads[HEAD_ID] || 0) === 0, JSON.stringify(leg12) + ' jobs reads: ' + jobsReads[HEAD_ID]);
  assertTrue('filtered-job-absent-no-leg-fails', rep12.legs.filter((l) => l.status === 'fail').length === 0 || rep12.legs.filter((l) => l.status === 'fail').every((l) => l.rule !== 'pipeline' && l.rule !== 'barrier' && l.rule !== 'barrier-broken'), JSON.stringify(rep12.legs.filter((l) => l.status === 'fail')));
  const leg12b = legOf(rep12, 'barrier');
  assertTrue('filtered-job-absent-no-barrier-declared-barrier-leg-not-applicable', leg12b.status !== 'fail', JSON.stringify(leg12b));
  const r12 = await merge();
  assertTrue('filtered-job-absent-merges', r12.isError === false && mergeCalls === 1, JSON.stringify(r12));
  // 12b. CI-FP-6 / MCP-MR-39: the same absence, but the project declared the job as a barrier job. A job its rules
  // filtered out is indistinguishable from a misspelled name, so the gate still refuses "barrier-broken": a barrier job
  // must be unconditionally created, and a filtered job is never declared as one.
  reset();
  setBarrier(['ui-web-a11y']);
  jobsByPipeline[HEAD_ID] = [job(1, 'docs-facts-check', 'success'), job(2, 'ui-linkage-check', 'success')];
  const leg12c = legOf(await checks(), 'barrier');
  assertTrue('filtered-barrier-job-absent-checks-refused', leg12c.status === 'fail' && leg12c.rule === 'barrier-broken', JSON.stringify(leg12c));
  const r12c = await merge();
  assertTrue('filtered-barrier-job-absent-merge-refused', r12c.isError === true && /\(barrier-broken\)/.test(text(r12c)) && text(r12c).includes('ui-web-a11y') && mergeCalls === 0, JSON.stringify(r12c));

  server.close();
  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-merge-branch-pipeline.test.sh cases passed (a red branch pipeline of the head sha refuses ' +
      'mr_merge and fails the mr_merge_checks row naming id and URL; a running one is waited on and then merges, ' +
      'its ceiling is "pipeline-running", the dry run never waits; another sha or source is ignored and the newest ' +
      'push pipeline decides; the head pipeline that is the push pipeline counts once; no branch pipeline behaves as ' +
      'before; canceled refuses as "pipeline", skipped as "pipeline-not-run", manual/blocked refuse as "pipeline-awaiting-action" naming the jobs; an ' +
      'unreadable branch-pipeline list refuses; barrier.jobs is looked up across both pipelines; one pipeline row ' +
      'keeps the 21-leg report; a head pipeline of another sha is never covered: mr_merge_checks fails the leg naming ' +
      'the head sha, mr_merge waits then refuses as "pipeline-running" with no merge call, and a pipeline of the head ' +
      'sha appearing mid-wait lets one call merge; a green pipeline without a filtered heavy job passes the pipeline leg and merges)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  server.close();
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
