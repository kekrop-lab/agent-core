#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-PLAN-3 — the built-in release steps run in a fixed order (executed-tests directly after expensive-tier; the conditional ui-board-reviewed step is absent here, no instructions.yml)
#   MCP-PLAN-11 — the executed-tests step compares the release branch pipeline with the previous release's
#   MCP-PLAN-12 — the executed-tests step state follows the two counts
#   MCP-PLAN-13 — an executed-tests drop stays manual until the user explicitly accepts the reason
#   MCP-PLAN-18 — each side follows the verified-tree evidence pipeline, never summing
#   MCP-PLAN-19 — the evidence line states the counted pipeline, followed-from/to ids and the counting basis
#   MCP-PLAN-20 — failure paths of the verified-tree follow (manual / not-applicable)
# ---------------------------------------------------------------------------
# Oracle for the `executed-tests` step of release_plan (Task #822, child of
# Issue #821): tools/lib/release-plan-checks.cjs's BUILTIN_CHECKS
# ['executed-tests'] and tools/lib/release-plan-steps.cjs's step entry. It
# replaces the former per-MR merge-gate test count leg: the executed test
# count is compared once per release, at the release checkpoint.
# Deliberately at the repository ROOT, outside every vendored layer; nothing
# here is added to .claude/instructions.yml. Runs against the WORKING TREE
# copies, never a vendored one.
#
# Self-contained: no real network call and no real token. A stub HTTP server
# (loopback, ephemeral port, Node's stdlib `http`) answers in the REAL GitLab
# CE response shapes: `GET .../pipelines?ref=&status=` (listed by ref whether
# or not the branch still exists, the behaviour verified live on the
# instance), `GET .../pipelines/:id/test_report_summary` (HTTP 200 with an
# all-zero `total` for a pipeline that uploaded no report, 404 only when the
# summary is gone), `GET .../repository/tags`, branches, merge requests. It
# records every request: the step must send GETs only. The plan is built with
# the built-in step list (no project variations) unless a case says so.
#
# Picked up by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob.
#
# Cases:
#   1. pending: no release branch, no pipeline for it, a pipeline that is
#      not green (running, failed) - the evidence says it waits for expensive-tier.
#   2. not-applicable, each cause with its side named: current report 404,
#      current count 0, current count missing; no previous tag; previous
#      branch without a successful pipeline; baseline report 404, baseline 0.
#   3. a failed read (500) on either report or on the tag list: manual with
#      the error as evidence, the rest of the plan still built.
#   4. equal and greater: done, both counts and both pipeline ids stated.
#   5. drop: manual with both counts and both ids; stays manual without
#      `confirmed`; `confirmed` turns it done;
#      a declaration line in the MR description changes nothing; the instruction tells the
#      Architect to put the counts and the suspects to the user.
#   6. semver ordering: v2.10.0 is the previous release of v2.11.0, not
#      v2.9.0 (string order); tags above the version and non-release tags are ignored.
#   7. post-merge: release branch deleted after its release MR merged (and,
#      separately, with only the tag left): the step reads the same pipelines
#      by ref and does not fall back to pending.
#   8. the step sits directly after expensive-tier; a project may record it
#      as not applicable (no report is read); every request is a GET.
#   9. verified-tree evidence (MCP-PLAN-11, MCP-PLAN-12): a side whose probe verdict is verified with a matching nonce counts
#      the evidence pipeline (never summed); no probe, a not-verified verdict or a nonce mismatch counts the selected one;
#      an unreadable verdict or a non-numeric evidence id is manual; an evidence report absent or 0 is not-applicable naming
#      both ids; the evidence line states the counting basis and the followed-from/to ids.
#
# Usage: sh tests/mcp-gitlab-release-plan-executed-tests.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"

[ -d "$MCP_DIR/tools" ] || { echo "ERROR: tools directory not found at $MCP_DIR/tools" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-release-plan-executed-tests-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const mcpDir = process.env.MCP_DIR;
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
function assertEq(label, actual, expected) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}

const VERSION = '2.11.0';
const TAG = 'v2.11.0';
const BRANCH = 'chore/release-v2.11.0';
const PREV_BRANCH = 'chore/release-v2.10.0';
const OLD_BRANCH = 'chore/release-v2.9.0';
const HEAD = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
const SHA2 = '0000111122223333444455556666777788889999';

// ---- the fake GitLab CE, in the real response shapes ---------------------------------------------------
const requestLog = []; // { method, path, query }

function emptyWorld() {
  return {
    branches: {},
    tags: [], // tag names
    pipelines: [],
    reports: {}, // pipeline id -> { status, body }
    mrs: [],
    failTags: false,
    jobs: {}, // pipeline id -> [{ id, name, status }]
    artifacts: {}, // job id -> { status, text }
  };
}
let world = emptyWorld();

function branch(name, sha) {
  return {
    name, merged: false, protected: false, default: false, developers_can_push: false, developers_can_merge: false,
    can_push: true, web_url: 'http://gitlab/kekrop-lab/p/-/tree/' + name,
    commit: { id: sha, short_id: sha.slice(0, 8), title: 'head', message: 'head\n', author_name: 'a', created_at: '2026-09-28T10:00:00.000Z', parent_ids: [] },
  };
}
function tagObj(name) {
  return {
    name, message: 'release ' + name, target: 'ab' + SHA2.slice(2), protected: false, release: null,
    commit: { id: SHA2, short_id: SHA2.slice(0, 8), title: 'x', created_at: '2026-09-28T10:00:00.000Z', parent_ids: [] },
  };
}
function pipeline(id, status, ref, sha, source) {
  return {
    id, iid: id - 100, project_id: 1, status, source: source || 'push', ref, sha,
    created_at: '2026-09-28T10:00:00.000Z', updated_at: '2026-09-28T10:10:00.000Z',
    web_url: 'http://gitlab/kekrop-lab/p/-/pipelines/' + id,
  };
}
function mr(iid, state, source, target, description) {
  return {
    id: 9000 + iid, iid, project_id: 1, title: 'Release', state, draft: false, source_branch: source, target_branch: target,
    description: description || '',
    merged_at: state === 'merged' ? '2026-09-28T11:00:00.000Z' : null, web_url: 'http://gitlab/kekrop-lab/p/-/merge_requests/' + iid,
  };
}
// The body GitLab answers for a pipeline with a JUnit report of `count` tests (count 0 = no report uploaded).
function summary(count) {
  return {
    total: { time: 1.5, count, success: count, failed: 0, skipped: 0, error: 0, suite_error: null },
    test_suites: count === 0 ? [] : [{ name: 'suite', total_time: 1.5, total_count: count, success_count: count, failed_count: 0, skipped_count: 0, error_count: 0, build_ids: [1], suite_error: null }],
  };
}
function report(id, count) {
  world.reports[id] = { status: 200, body: summary(count) };
}

const server = http.createServer((req, res) => {
  req.on('data', () => {});
  req.on('end', () => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;
    const q = {};
    u.searchParams.forEach((v, k) => { q[k] = v; });
    requestLog.push({ method: req.method, path: p, query: q });

    const json = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
    };
    const list = (rows) => {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'X-Next-Page': '', 'X-Page': '1', 'X-Per-Page': '20', 'X-Total': String(rows.length) });
      res.end(JSON.stringify(rows));
    };
    const base = '/api/v4/projects/1';
    let m;

    if (req.method === 'GET' && (m = p.match(/^\/api\/v4\/projects\/1\/repository\/branches\/([^/]+)$/))) {
      const b = world.branches[decodeURIComponent(m[1])];
      return b ? json(200, b) : json(404, { message: '404 Branch Not Found' });
    }
    if (req.method === 'GET' && p === base + '/repository/tags') {
      if (world.failTags) return json(500, { message: '500 Internal Server Error' });
      const re = q.search ? new RegExp(q.search) : null;
      return list(world.tags.filter((n) => !re || re.test(n)).map(tagObj));
    }
    if (req.method === 'GET' && (m = p.match(/^\/api\/v4\/projects\/1\/repository\/tags\/([^/]+)$/))) {
      const name = decodeURIComponent(m[1]);
      return world.tags.includes(name) ? json(200, tagObj(name)) : json(404, { message: '404 Tag Not Found' });
    }
    if (req.method === 'GET' && p === base + '/pipelines') {
      // Listed by ref whether or not the branch still exists; status filter honoured.
      return list(world.pipelines.filter((x) => (!q.ref || x.ref === q.ref) && (!q.status || x.status === q.status)).sort((a, b) => b.id - a.id));
    }
    if (req.method === 'GET' && (m = p.match(/^\/api\/v4\/projects\/1\/pipelines\/(\d+)\/test_report_summary$/))) {
      const r = world.reports[m[1]];
      if (!r) return json(404, { message: '404 Not found' });
      return json(r.status, r.body);
    }
    if (req.method === 'GET' && (m = p.match(/^\/api\/v4\/projects\/1\/pipelines\/(\d+)\/jobs$/))) return list(world.jobs[m[1]] || []);
    if (req.method === 'GET' && (m = p.match(/^\/api\/v4\/projects\/1\/jobs\/(\d+)\/artifacts\/verified-tree\.env$/))) {
      const a = world.artifacts[m[1]];
      if (!a) return json(404, { message: '404 Not Found' });
      if (a.status !== 200) return json(a.status, { message: String(a.status) });
      res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
      return res.end(a.text);
    }
    if (req.method === 'GET' && p === base + '/merge_requests') {
      return list(world.mrs.filter((x) => (!q.source_branch || x.source_branch === q.source_branch) && (!q.state || q.state === 'all' || x.state === q.state)).sort((a, b) => b.iid - a.iid));
    }
    if (req.method === 'GET' && p.match(/^\/api\/v4\/projects\/1\/merge_requests\/\d+\/pipelines$/)) return list(world.mrPipelines || []);
    return json(404, { message: 'not found in stub: ' + req.method + ' ' + p });
  });
});

function listen() {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

const stepOf = (plan, id) => plan.steps.find((x) => x.id === id);
const stateOf = (plan, id) => { const s = stepOf(plan, id); return s ? s.state : '<absent>'; };

async function main() {
  const port = await listen();
  const secretsDir = path.join(workDir, 'secrets');
  fs.mkdirSync(secretsDir, { recursive: true });
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = '1';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  const configFile = path.join(workDir, 'mcp-gitlab-config.json');
  // The repository's own declared config with the host/id swapped for the stub's; its releasePlan block is not used
  // (every case passes its own), only the schema the loader insists on.
  const repoConfig = JSON.parse(fs.readFileSync(path.join(process.env.REPO_ROOT, '.claude', 'mcp-gitlab-config.json'), 'utf8'));
  fs.writeFileSync(configFile, JSON.stringify(Object.assign({}, repoConfig, { host: process.env.MCP_GITLAB_HOST, projectId: 1 })), 'utf8');
  process.env.MCP_GITLAB_PROJECT_CONFIG = configFile;

  const ctxLib = require(path.join(mcpDir, 'context.cjs'));
  const { buildPlan } = require(path.join(mcpDir, 'tools', 'lib', 'release-plan-checks.cjs'));
  ctxLib.loadAndCacheProjectConfig();
  const { client, projectId } = ctxLib.getClient();
  const plan = (over) => buildPlan(Object.assign({ client, projectId, version: VERSION, defaultBranch: 'master', releasePlan: undefined }, over || {}));
  const exec = async (over) => stepOf(await plan(over), 'executed-tests');

  // A release world: branch at HEAD, a green current pipeline #300 with `cur` tests, a previous release v2.10.0 whose
  // branch pipeline #200 is green with `prev` tests. Returns nothing; cases mutate the world afterwards.
  function releaseWorld(cur, prev) {
    world = emptyWorld();
    world.branches[BRANCH] = branch(BRANCH, HEAD);
    world.tags = ['v2.10.0', 'v2.9.0'];
    world.pipelines = [pipeline(300, 'success', BRANCH, HEAD), pipeline(200, 'success', PREV_BRANCH, SHA2)];
    if (cur !== null) report(300, cur);
    if (prev !== null) report(200, prev);
  }

  // =====================================================================
  // Case 1: pending - waits for expensive-tier.
  // =====================================================================
  world = emptyWorld();
  let s = await exec();
  assertEq('c1-no-branch-pending', s.state, 'pending');
  assertTrue('c1-no-branch-waits', /expensive-tier/.test(s.evidence), s.evidence);

  releaseWorld(150, 100);
  world.pipelines = world.pipelines.filter((x) => x.id !== 300);
  s = await exec();
  assertEq('c1-no-pipeline-pending', s.state, 'pending');
  assertTrue('c1-no-pipeline-waits', /expensive-tier/.test(s.evidence), s.evidence);

  releaseWorld(150, 100);
  world.pipelines[0] = pipeline(300, 'running', BRANCH, HEAD);
  s = await exec();
  assertEq('c1-running-pending', s.state, 'pending');
  assertTrue('c1-running-waits', /#300/.test(s.evidence) && /running/.test(s.evidence) && /expensive-tier/.test(s.evidence), s.evidence);

  releaseWorld(150, 100);
  world.pipelines[0] = pipeline(300, 'failed', BRANCH, HEAD);
  s = await exec();
  assertEq('c1-failed-pending', s.state, 'pending');

  // A pipeline for an older commit is not the head's: no green pipeline for HEAD means pending, however many tests it ran.
  releaseWorld(150, 100);
  world.pipelines[0] = pipeline(300, 'success', BRANCH, SHA2);
  s = await exec();
  assertEq('c1-stale-commit-pending', s.state, 'pending');

  // =====================================================================
  // Case 2: not-applicable, each cause names its side and why.
  // =====================================================================
  releaseWorld(null, 100); // current pipeline has no report at all: the host answers 404
  s = await exec();
  assertEq('c2-current-404', s.state, 'not-applicable');
  assertTrue('c2-current-404-evidence', /^test count not measurable: release branch side/.test(s.evidence) && /#300/.test(s.evidence), s.evidence);

  releaseWorld(0, 100); // HTTP 200 with an all-zero total: no report uploaded
  s = await exec();
  assertEq('c2-current-zero', s.state, 'not-applicable');
  assertTrue('c2-current-zero-evidence', /release branch side/.test(s.evidence) && /0 tests/.test(s.evidence), s.evidence);

  releaseWorld(150, 100);
  world.reports[300] = { status: 200, body: { total: {}, test_suites: [] } };
  s = await exec();
  assertEq('c2-current-no-count', s.state, 'not-applicable');
  assertTrue('c2-current-no-count-evidence', /release branch side/.test(s.evidence) && /total\.count/.test(s.evidence), s.evidence);

  releaseWorld(150, 100);
  world.tags = [];
  s = await exec();
  assertEq('c2-no-previous-tag', s.state, 'not-applicable');
  assertTrue('c2-no-previous-tag-evidence', /^test count not measurable: baseline side/.test(s.evidence) && /no previous release/.test(s.evidence), s.evidence);

  releaseWorld(150, 100);
  world.tags = ['v2.11.0', 'v2.12.0', 'v2.11.0-rc1', 'latest']; // none strictly below v2.11.0 in vA.B.C form
  s = await exec();
  assertEq('c2-only-other-tags', s.state, 'not-applicable');

  releaseWorld(150, 100);
  world.pipelines = world.pipelines.filter((x) => x.id !== 200);
  world.pipelines.push(pipeline(201, 'failed', PREV_BRANCH, SHA2)); // only a red pipeline on the previous release branch
  s = await exec();
  assertEq('c2-no-successful-baseline', s.state, 'not-applicable');
  assertTrue('c2-no-successful-baseline-evidence', /baseline side/.test(s.evidence) && new RegExp(PREV_BRANCH).test(s.evidence), s.evidence);

  releaseWorld(150, null);
  s = await exec();
  assertEq('c2-baseline-404', s.state, 'not-applicable');
  assertTrue('c2-baseline-404-evidence', /baseline side/.test(s.evidence) && /#200/.test(s.evidence), s.evidence);

  releaseWorld(150, 0);
  s = await exec();
  assertEq('c2-baseline-zero', s.state, 'not-applicable');
  assertTrue('c2-baseline-zero-evidence', /baseline side/.test(s.evidence) && /0 tests/.test(s.evidence), s.evidence);

  // =====================================================================
  // Case 3: any other read failure is manual, with the error as evidence; the rest of the plan is still built.
  // =====================================================================
  releaseWorld(150, 100);
  world.reports[300] = { status: 500, body: { message: '500 Internal Server Error' } };
  let p3 = await plan();
  assertEq('c3-current-500-manual', stateOf(p3, 'executed-tests'), 'manual');
  assertTrue('c3-current-500-evidence', /could not be checked/.test(stepOf(p3, 'executed-tests').evidence) && /500/.test(stepOf(p3, 'executed-tests').evidence), stepOf(p3, 'executed-tests').evidence);
  assertEq('c3-rest-of-plan-built', stateOf(p3, 'expensive-tier'), 'done');

  releaseWorld(150, 100);
  world.reports[200] = { status: 500, body: { message: '500 Internal Server Error' } };
  s = await exec();
  assertEq('c3-baseline-500-manual', s.state, 'manual');
  assertTrue('c3-baseline-500-evidence', /500/.test(s.evidence), s.evidence);

  releaseWorld(150, 100);
  world.failTags = true;
  s = await exec();
  assertEq('c3-tags-500-manual', s.state, 'manual');
  assertTrue('c3-tags-500-evidence', /500/.test(s.evidence), s.evidence);

  // =====================================================================
  // Case 4: equal and greater are done, both counts and both pipeline ids in the evidence.
  // =====================================================================
  releaseWorld(100, 100);
  s = await exec();
  assertEq('c4-equal-done', s.state, 'done');
  assertTrue('c4-equal-evidence', /100 test/.test(s.evidence) && /#300/.test(s.evidence) && /#200/.test(s.evidence) && /v2\.10\.0/.test(s.evidence), s.evidence);

  releaseWorld(150, 100);
  s = await exec();
  assertEq('c4-greater-done', s.state, 'done');
  assertTrue('c4-greater-evidence', /150 test/.test(s.evidence) && /against 100/.test(s.evidence) && /#300/.test(s.evidence) && /#200/.test(s.evidence), s.evidence);

  // The newest successful baseline pipeline wins, not an older or a red one.
  releaseWorld(150, 100);
  world.pipelines.push(pipeline(210, 'failed', PREV_BRANCH, SHA2), pipeline(150, 'success', PREV_BRANCH, SHA2));
  report(150, 999);
  s = await exec();
  assertEq('c4-newest-success-baseline', s.state, 'done');
  assertTrue('c4-newest-success-evidence', /#200/.test(s.evidence) && !/#150/.test(s.evidence) && !/#210/.test(s.evidence), s.evidence);

  // =====================================================================
  // Case 5: a drop is manual, closed only by `confirmed`; no textual declaration changes it.
  // =====================================================================
  releaseWorld(90, 100);
  world.mrs = [mr(77, 'merged', 'task/1-x', 'master', 'Declared reason: dropped the obsolete suite')];
  let p5 = await plan({ explain: ['executed-tests'] });
  s = stepOf(p5, 'executed-tests');
  assertEq('c5-drop-manual', s.state, 'manual');
  assertTrue('c5-drop-evidence', /90 test/.test(s.evidence) && /against 100/.test(s.evidence) && /#300/.test(s.evidence) && /#200/.test(s.evidence), s.evidence);
  assertTrue('c5-drop-instruction', /removed test files/.test(s.instruction) && /build or CI/.test(s.instruction) && /user/.test(s.instruction) && /explicitly accepted/.test(s.instruction) && /Never confirm/.test(s.instruction), s.instruction);
  assertEq('c5-no-confirmation-ignored-nothing', p5.ignoredConfirmations, undefined);

  p5 = await plan({ confirmed: ['executed-tests'] });
  assertEq('c5-confirmed-done', stateOf(p5, 'executed-tests'), 'done');
  assertTrue('c5-confirmed-evidence-keeps-counts', /confirmed by the caller/.test(stepOf(p5, 'executed-tests').evidence) && /90 test/.test(stepOf(p5, 'executed-tests').evidence), stepOf(p5, 'executed-tests').evidence);
  assertEq('c5-confirmed-not-ignored', p5.ignoredConfirmations, undefined);

  // Confirming a step in a state that is not a drop is ignored: it is reported from the host, not from the caller.
  releaseWorld(150, 100);
  const p5b = await plan({ confirmed: ['executed-tests'] });
  assertEq('c5-confirm-on-done-ignored', (p5b.ignoredConfirmations || []).map((x) => x.id), ['executed-tests']);

  // =====================================================================
  // Case 6: semver ordering of the previous tag.
  // =====================================================================
  // v2.10.0 is the previous release of v2.11.0. Its branch has 100 tests; v2.9.0's (the string-order pick) has 500.
  releaseWorld(150, 100);
  world.tags = ['v2.9.0', 'v2.10.0', 'v2.12.0', 'v2.11.0-rc1', 'v2.11.0', 'nightly'];
  world.pipelines.push(pipeline(100, 'success', OLD_BRANCH, SHA2), pipeline(400, 'success', 'chore/release-v2.12.0', SHA2));
  report(100, 500);
  report(400, 9999);
  s = await exec();
  assertEq('c6-semver-previous', s.state, 'done');
  assertTrue('c6-semver-evidence', /v2\.10\.0/.test(s.evidence) && /#200/.test(s.evidence) && !/#100\b/.test(s.evidence) && !/#400/.test(s.evidence), s.evidence);

  // And when the current count falls between the two, only the right pick gives the right state.
  releaseWorld(300, 100);
  world.tags = ['v2.9.0', 'v2.10.0'];
  world.pipelines.push(pipeline(100, 'success', OLD_BRANCH, SHA2));
  report(100, 500);
  s = await exec();
  assertEq('c6-semver-between', s.state, 'done');

  // Major/minor/patch each compare as numbers.
  releaseWorld(150, 100);
  world.tags = ['v1.99.99', 'v2.10.9', 'v2.10.10', 'v2.9.99'];
  world.pipelines.push(pipeline(110, 'success', 'chore/release-v2.10.10', SHA2));
  report(110, 80);
  s = await exec();
  assertTrue('c6-patch-numeric', /v2\.10\.10/.test(s.evidence) && /#110/.test(s.evidence), s.evidence);

  // =====================================================================
  // Case 7: post-merge - the release branch is gone, the same pipelines are still read by ref.
  // =====================================================================
  releaseWorld(150, 100);
  delete world.branches[BRANCH];
  world.mrs = [mr(80, 'merged', BRANCH, 'master')];
  s = await exec();
  assertEq('c7-merged-mr-no-branch-done', s.state, 'done');
  assertTrue('c7-merged-evidence', /150 test/.test(s.evidence) && /#300/.test(s.evidence) && /#200/.test(s.evidence), s.evidence);

  releaseWorld(90, 100);
  delete world.branches[BRANCH];
  world.mrs = [mr(80, 'merged', BRANCH, 'master')];
  s = await exec();
  assertEq('c7-merged-drop-still-manual', s.state, 'manual');

  releaseWorld(150, 100);
  delete world.branches[BRANCH];
  world.tags.push(TAG); // only the tag proves it shipped
  s = await exec();
  assertEq('c7-tag-only-done', s.state, 'done');

  releaseWorld(150, 100);
  delete world.branches[BRANCH]; // neither a merged MR nor a tag: the branch was never cut
  s = await exec();
  assertEq('c7-never-cut-pending', s.state, 'pending');

  // =====================================================================
  // Case 9: verified-tree evidence (Task #1096). A pipeline whose heavy jobs were short-circuited by a verified
  // verdict uploaded no JUnit reports; the side counts the evidence pipeline the probe's artifact names.
  // =====================================================================
  // The probe job of pipeline `selected` and its verdict artifact (the plain file verified-tree.env).
  function probe(selected, text, status) {
    world.jobs[selected] = [{ id: selected * 10, name: 'java-verified-tree-probe', status: 'success' }];
    world.artifacts[selected * 10] = status && status !== 200 ? { status, text: '' } : { status: 200, text };
  }
  const verified = (nonce, evidence) => 'VERIFIED_TREE_VERDICT=verified\nVERIFIED_TREE_EVIDENCE_PIPELINE=' + evidence + '\nVERIFIED_TREE_NONCE=' + nonce + '\nVERIFIED_TREE_JOBS_VERIFIED=a,b\n';

  // (a) the #1094 shape: the release MR pipeline #300 ran almost nothing (40) because the heavy jobs were skipped,
  // the push pipeline #290 for the same commit ran everything (150), the baseline has 100: done, not a drop.
  releaseWorld(40, 100);
  world.pipelines.push(pipeline(290, 'success', BRANCH, HEAD));
  report(290, 150);
  probe(300, verified(300, 290));
  s = await exec();
  assertEq('c9a-verified-evidence-done', s.state, 'done');
  assertTrue('c9a-verified-uses-evidence-count', /150 test\(s\) in pipeline #290/.test(s.evidence) && /against 100 in pipeline #200/.test(s.evidence), s.evidence);

  // The baseline side follows the same rule: its selected pipeline #200 was short-circuited too.
  releaseWorld(150, 20);
  world.pipelines.push(pipeline(190, 'success', PREV_BRANCH, SHA2));
  report(190, 140);
  probe(200, verified(200, 190));
  s = await exec();
  assertEq('c9a-baseline-follows-evidence', s.state, 'done');
  assertTrue('c9a-baseline-evidence-count', /against 140 in pipeline #190/.test(s.evidence), s.evidence);

  // The evidence pipeline replaces the selected one, never adds to it: 40 + 150 would be 190 (done); 150 vs 160 is a drop.
  releaseWorld(40, 160);
  world.pipelines.push(pipeline(290, 'success', BRANCH, HEAD));
  report(290, 150);
  probe(300, verified(300, 290));
  s = await exec();
  assertEq('c9a-no-summing', s.state, 'manual');

  // (b) no probe job: the selected pipeline is counted, as before.
  releaseWorld(40, 100);
  world.jobs[300] = [{ id: 3001, name: 'unit-tests', status: 'success' }];
  s = await exec();
  assertEq('c9b-no-probe-unchanged', s.state, 'manual');
  assertTrue('c9b-no-probe-counts-selected', /40 test\(s\) in pipeline #300/.test(s.evidence) && !/followed/.test(s.evidence), s.evidence);

  // (c) verdict not verified: the heavy jobs ran in full, the selected pipeline is counted.
  releaseWorld(150, 100);
  world.pipelines.push(pipeline(290, 'success', BRANCH, HEAD));
  report(290, 5);
  probe(300, 'VERIFIED_TREE_VERDICT=not-verified\nVERIFIED_TREE_REASON=push pipeline still running\n');
  s = await exec();
  assertEq('c9c-not-verified-done', s.state, 'done');
  assertTrue('c9c-not-verified-counts-selected', /150 test\(s\) in pipeline #300/.test(s.evidence) && !/followed/.test(s.evidence), s.evidence);

  // The same with a matching nonce and a numeric evidence id: only the verdict itself keeps the selected pipeline counted.
  releaseWorld(150, 100);
  world.pipelines.push(pipeline(290, 'success', BRANCH, HEAD));
  report(290, 5);
  probe(300, 'VERIFIED_TREE_VERDICT=not-verified\nVERIFIED_TREE_EVIDENCE_PIPELINE=290\nVERIFIED_TREE_NONCE=300\n');
  s = await exec();
  assertEq('c9c-not-verified-full-fixture-done', s.state, 'done');
  assertTrue('c9c-not-verified-full-fixture-counts-selected', /150 test\(s\) in pipeline #300/.test(s.evidence) && !/followed/.test(s.evidence), s.evidence);

  // (d) nonce of another pipeline: not this pipeline's verdict, the selected pipeline is counted.
  releaseWorld(150, 100);
  world.pipelines.push(pipeline(290, 'success', BRANCH, HEAD));
  report(290, 5);
  probe(300, verified(299, 290));
  s = await exec();
  assertEq('c9d-nonce-mismatch-done', s.state, 'done');
  assertTrue('c9d-nonce-mismatch-counts-selected', /150 test\(s\) in pipeline #300/.test(s.evidence) && !/followed/.test(s.evidence), s.evidence);

  // (e) unreadable or unparsable verdict, or a non-numeric evidence id: manual with the error, never a silent fall-back.
  releaseWorld(40, 100);
  probe(300, '', 404);
  s = await exec();
  assertEq('c9e-artifact-404-manual', s.state, 'manual');
  assertTrue('c9e-artifact-404-evidence', /verified-tree\.env/.test(s.evidence) && /#300/.test(s.evidence), s.evidence);

  releaseWorld(40, 100);
  probe(300, '', 500);
  s = await exec();
  assertEq('c9e-artifact-500-manual', s.state, 'manual');

  releaseWorld(40, 100);
  probe(300, 'this is not a verdict file\n');
  s = await exec();
  assertEq('c9e-unparsable-manual', s.state, 'manual');
  assertTrue('c9e-unparsable-evidence', /VERIFIED_TREE_VERDICT/.test(s.evidence), s.evidence);

  releaseWorld(40, 100);
  probe(300, verified(300, 'abc'));
  s = await exec();
  assertEq('c9e-evidence-not-numeric-manual', s.state, 'manual');
  assertTrue('c9e-evidence-not-numeric-evidence', /not a numeric pipeline id/.test(s.evidence), s.evidence);

  // A verified verdict with no evidence id at all is the same failure; a partly numeric id is not numeric either.
  releaseWorld(40, 100);
  probe(300, 'VERIFIED_TREE_VERDICT=verified\nVERIFIED_TREE_NONCE=300\n');
  s = await exec();
  assertEq('c9e-evidence-missing-manual', s.state, 'manual');
  releaseWorld(40, 100);
  world.pipelines.push(pipeline(290, 'success', BRANCH, HEAD));
  report(290, 150);
  probe(300, verified(300, '290x'));
  s = await exec();
  assertEq('c9e-evidence-partly-numeric-manual', s.state, 'manual');
  assertTrue('c9e-evidence-partly-numeric-evidence', /not a numeric pipeline id/.test(s.evidence), s.evidence);

  // The baseline's unreadable verdict is equally a read failure.
  releaseWorld(150, 20);
  probe(200, '', 404);
  s = await exec();
  assertEq('c9e-baseline-artifact-manual', s.state, 'manual');
  assertTrue('c9e-baseline-artifact-side', /baseline side/.test(s.evidence), s.evidence);

  // (f) the evidence pipeline has no report (404) or counts 0: not-applicable naming the side and both ids.
  releaseWorld(40, 100);
  probe(300, verified(300, 290)); // no report for #290: the host answers 404
  s = await exec();
  assertEq('c9f-evidence-404-not-applicable', s.state, 'not-applicable');
  assertTrue('c9f-evidence-404-names', /release branch side/.test(s.evidence) && /#300/.test(s.evidence) && /#290/.test(s.evidence), s.evidence);

  releaseWorld(40, 100);
  report(290, 0);
  probe(300, verified(300, 290));
  s = await exec();
  assertEq('c9f-evidence-zero-not-applicable', s.state, 'not-applicable');
  assertTrue('c9f-evidence-zero-names', /#300/.test(s.evidence) && /#290/.test(s.evidence) && /0 tests/.test(s.evidence), s.evidence);

  releaseWorld(150, 20);
  probe(200, verified(200, 190));
  s = await exec();
  assertEq('c9f-baseline-evidence-404', s.state, 'not-applicable');
  assertTrue('c9f-baseline-evidence-names', /baseline side/.test(s.evidence) && /#200/.test(s.evidence) && /#190/.test(s.evidence), s.evidence);

  // (g) the evidence line states the counting basis, and the followed-from/to ids when a side was redirected.
  releaseWorld(40, 100);
  world.pipelines.push(pipeline(290, 'success', BRANCH, HEAD));
  report(290, 150);
  probe(300, verified(300, 290));
  s = await exec();
  assertTrue('c9g-followed-ids', /followed verified-tree evidence from #300 to #290/.test(s.evidence), s.evidence);
  assertTrue('c9g-basis', /test_report_summary/.test(s.evidence) && /total\.count/.test(s.evidence) && /JUnit test case/.test(s.evidence) && /passed, failed, skipped and errored/.test(s.evidence) && /Tests run/.test(s.evidence), s.evidence);
  releaseWorld(150, 100); // no redirect: the basis is still stated, no followed note
  s = await exec();
  assertTrue('c9g-basis-without-follow', /total\.count/.test(s.evidence) && !/followed/.test(s.evidence), s.evidence);
  // A drop states the basis too.
  releaseWorld(90, 100);
  s = await exec();
  assertTrue('c9g-drop-basis', s.state === 'manual' && /total\.count/.test(s.evidence) && /Tests run/.test(s.evidence), s.evidence);

  // (h) the release MR pipeline whose java-verify finished early and uploaded no report: the probe's evidence
  // (the push pipeline of the same commit) is counted.
  releaseWorld(null, 100);
  world.pipelines = [pipeline(300, 'success', 'refs/merge-requests/81/head', HEAD, 'merge_request_event'),
    pipeline(290, 'success', BRANCH, HEAD), pipeline(200, 'success', PREV_BRANCH, SHA2)];
  world.mrs = [mr(81, 'opened', BRANCH, 'master')];
  world.mrPipelines = [world.pipelines[0]];
  world.reports[300] = { status: 200, body: summary(0) };
  report(290, 150);
  probe(300, verified(300, 290));
  world.jobs[300].push({ id: 3002, name: 'java-verify', status: 'success' });
  s = await exec();
  assertEq('c9h-release-mr-early-java-verify-done', s.state, 'done');
  assertTrue('c9h-release-mr-early-java-verify-counts', /150 test\(s\) in pipeline #290/.test(s.evidence) && /followed verified-tree evidence from #300 to #290/.test(s.evidence), s.evidence);

  // =====================================================================
  // Case 8: placement, a project's own not-applicable record, GET-only.
  // =====================================================================
  releaseWorld(150, 100);
  const p8 = await plan();
  const ids = p8.steps.map((x) => x.id);
  assertEq('c8-after-expensive-tier', ids[ids.indexOf('expensive-tier') + 1], 'executed-tests');
  assertEq('c8-order-pinned', ids.slice(ids.indexOf('expensive-tier'), ids.indexOf('expensive-tier') + 3), ['expensive-tier', 'executed-tests', 'adoption-notes']);

  // MCP-PLAN-3: this host has no .claude/instructions.yml (404 = stack/ui not selected), so the conditional step is absent and the
  // built-in neighbours of the executed-tests block stay adjacent.
  assertEq('c8-no-ui-step-without-layer', ids.includes('ui-board-reviewed'), false);
  assertEq('c8-adoption-notes-then-release-mr', ids[ids.indexOf('adoption-notes') + 1], 'release-mr-merged');

  releaseWorld(90, 100);
  const before = requestLog.length;
  const p8b = await plan({ releasePlan: { notApplicable: { 'executed-tests': 'no JUnit report in this project' } } });
  assertEq('c8-recorded-not-applicable', stateOf(p8b, 'executed-tests'), 'not-applicable');
  assertTrue('c8-recorded-reason', /no JUnit report in this project/.test(stepOf(p8b, 'executed-tests').evidence), stepOf(p8b, 'executed-tests').evidence);
  assertTrue('c8-recorded-reads-no-report', requestLog.slice(before).every((r) => !/test_report_summary/.test(r.path)), 'a recorded not-applicable step still read a report');

  assertTrue('c8-all-requests-get', requestLog.every((r) => r.method === 'GET'), 'a non-GET request was sent');

  server.close();
  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-release-plan-executed-tests.test.sh cases passed (executed-tests: pending while expensive-tier is not green, ' +
      'each not-measurable cause with its side, a failed read as manual, equal/greater done with both counts and ids, the verified-tree evidence pipeline followed on either side (never summed),  a drop manual until confirmed ' +
      'with no textual declaration, semver order of the previous tag, post-merge with the branch deleted, placement after expensive-tier, GET-only)\n',
  );
}


main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exit(1); // the stub server would otherwise keep the process alive
});
NODE_EOF

MCP_DIR="$MCP_DIR" WORK_DIR="$WORK_DIR" REPO_ROOT="$REPO_ROOT" node "$RUNNER"
