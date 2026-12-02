#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-PLAN-1 — release_plan is read-only and reports every step and the next action
#   MCP-PLAN-2 — an unverifiable step is manual
#   MCP-PLAN-4 — expensive-tier step
#   MCP-PLAN-5 — tag-and-release and milestone-reconciled steps
#   MCP-PLAN-6 — adoption-notes is always manual
#   MCP-PLAN-7 — the validated releasePlan config block
#   MCP-PLAN-8 — added release steps and their checks
#   MCP-PLAN-9 — expectedSettings
# Docs facts checked here (docs/mcp), Task #863:
#   MCP-STAT-16 — Task-less release-step mode of the Tech-Writer (step text and role texts state it)
#   MCP-PLAN-14 — local-sweep is the last built-in step, manual, after publish
#   MCP-PLAN-15 — local-sweep first runs task-cleanup.sh on the release branch
#   MCP-PLAN-16 — local-sweep then runs task-cleanup.sh --sweep and tells the caller how to decide the rest
#   MCP-PLAN-17 — local-sweep can be marked not applicable
# Docs facts checked here (docs/mcp), Task #1209:
#   MCP-PLAN-3 — the fixed built-in order, with and without the conditional step
#   MCP-PLAN-21 — ui-board-reviewed exists only with stack/ui selected, between adoption-notes and release-mr-merged
#   MCP-PLAN-22 — the selection is read from the # layers: line; 404 = not selected; any other failure refuses naming the file
#   MCP-PLAN-23 — the instruction text names the release board jobs and the owner's go
#   MCP-PLAN-24 — ui-board-reviewed can be marked not applicable; the id is known in every project
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/tools/release-plan.cjs and its two libs,
# tools/lib/release-plan-steps.cjs (the step list + the "releasePlan" config
# validation) and tools/lib/release-plan-checks.cjs (the host reads) — Task
# #705, child of Issue #701: the release checklist as a read-only tool.
# Deliberately at the repository ROOT, outside every vendored layer; nothing
# here is added to .claude/instructions.yml. Runs against the WORKING TREE
# copies, never a vendored one.
#
# Self-contained: no real network call and no real token. A stub HTTP server
# (loopback, ephemeral port, Node's stdlib `http`) answers in the REAL GitLab
# CE response shapes (the fields the readers use as CE sends them, an `X-Next-Page` header on every list,
# 404 bodies for absent branches/tags/releases, `refs/merge-requests/<iid>/head`
# refs on merge-request pipelines, a raw text body for repository files) and
# records every request: the tool must send GETs only. The plan is built from
# THIS repository's own declared config (.claude/mcp-gitlab-config.json), so
# the file is validated and its steps are exercised by the same run.
#
# Picked up by the shared tests-core CI job via its
# tests/mcp-gitlab-*.test.sh glob.
#
# Cases:
#   1. Nothing exists: the milestone's open items are listed as the first
#      pending step; steps declared not-applicable say so with the reason; the
#      order is the built-in order with this repository's steps in place.
#   2. Manual steps: reported "manual" until confirmed; confirming a
#      non-manual step is reported ignored; NO step becomes done by implication
#      (a cut branch, a merged release MR or a tag leave earlier manual steps manual).
#   3. Release branch: README / adoption-notes / settings / pipeline checks,
#      including a pipeline for an older commit being ignored.
#   4. Release MR open (Draft) -> merged with the branch deleted; a
#      project-declared pipeline-job check reads the MR pipeline's job.
#   5. Tag without Release, lightweight tag, tag + Release; the tag pipeline;
#      the project-declared mr-merged step; the finished plan names no next step.
#   6. Project variations: not-applicable, added steps (after/before/end),
#      move, expectedSettings drift, "explain".
#   7. A GitLab failure degrades one step to manual, never the whole call.
#   8. Config validation refuses each kind of malformed "releasePlan", and
#      accepts this repository's own.
#   9. The tool handler (refusals, Architect-only permission) and read-only.
#
# Usage: sh tests/mcp-gitlab-release-plan.test.sh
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-release-plan-test.$$)"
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
const repoRoot = process.env.REPO_ROOT;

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
const HEAD = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
let failFilesWith500 = false;
const OLD_SHA = '0000111122223333444455556666777788889999';
const MERGE_SHA = 'fedcba9876543210fedcba9876543210fedcba98';

// ---- the fake GitLab CE, in the real response shapes ---------------------------------------------------
const requestLog = []; // { method, path, query }
let failReleaseWith500 = false;
let failProjectWith500 = false;

function emptyWorld() {
  return {
    milestones: [],
    milestoneItems: {},
    branches: {},
    tags: {},
    releases: {},
    files: {}, // "<path>@<ref>" -> text
    pipelines: [],
    mrs: [],
    mrPipelines: {}, // mr iid -> pipelines
    jobs: {}, // pipeline id -> jobs
    project: {
      id: 1,
      name: 'instructions',
      default_branch: 'master',
      merge_method: 'merge',
      squash_option: 'default_off',
      remove_source_branch_after_merge: true,
      only_allow_merge_if_pipeline_succeeds: true,
      only_allow_merge_if_all_discussions_are_resolved: true,
      archived: false,
    },
  };
}
let world = emptyWorld();

function milestone(state) {
  return {
    id: 187, iid: 87, project_id: 1, title: TAG, description: '', state,
    created_at: '2026-09-20T08:00:00.000Z', updated_at: '2026-09-20T08:00:00.000Z',
    due_date: null, start_date: null, expired: false, web_url: 'http://gitlab/kekrop-lab/p/-/milestones/87',
  };
}
function issue(iid, state) {
  return {
    id: 5000 + iid, iid, project_id: 1, title: 'item ' + iid, state, issue_type: 'task', type: 'TASK',
    labels: [], web_url: 'http://gitlab/kekrop-lab/p/-/issues/' + iid,
  };
}
function branch(name, sha) {
  return {
    name, merged: false, protected: false, default: false, developers_can_push: false, developers_can_merge: false,
    can_push: true, web_url: 'http://gitlab/kekrop-lab/p/-/tree/' + name,
    commit: { id: sha, short_id: sha.slice(0, 8), title: 'head', message: 'head\n', author_name: 'a', created_at: '2026-09-28T10:00:00.000Z', parent_ids: [] },
  };
}
function tag(name, message, sha) {
  return {
    // CE: an annotated tag's `target` is the tag OBJECT's sha (not the commit's); a lightweight tag has message null.
    name, message, target: message ? 'ab' + sha.slice(2) : sha, protected: false, release: null,
    commit: { id: sha, short_id: sha.slice(0, 8), title: 'x', created_at: '2026-09-28T10:00:00.000Z', parent_ids: [] },
  };
}
function release(name, description) {
  return { tag_name: name, name, description, created_at: '2026-09-28T10:05:00.000Z', released_at: '2026-09-28T10:05:00.000Z', upcoming_release: false };
}
function pipeline(id, status, ref, sha, source) {
  return {
    id, iid: id - 100, project_id: 1, status, source: source || 'push', ref, sha,
    created_at: '2026-09-28T10:00:00.000Z', updated_at: '2026-09-28T10:10:00.000Z',
    web_url: 'http://gitlab/kekrop-lab/p/-/pipelines/' + id,
  };
}
function job(id, name, status) {
  return { id, name, status, stage: 'verify', allow_failure: false, created_at: '2026-09-28T10:00:00.000Z', web_url: 'http://gitlab/kekrop-lab/p/-/jobs/' + id };
}
function mr(iid, state, source, target, draft) {
  return {
    id: 9000 + iid, iid, project_id: 1, title: 'Release', state, draft: !!draft, source_branch: source, target_branch: target,
    merged_at: state === 'merged' ? '2026-09-28T11:00:00.000Z' : null, web_url: 'http://gitlab/kekrop-lab/p/-/merge_requests/' + iid,
  };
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

    if (req.method === 'GET' && p === base) return failProjectWith500 ? json(500, { message: '500 Internal Server Error' }) : json(200, world.project);
    if (req.method === 'GET' && p === base + '/milestones') return list(world.returnAllMilestones ? world.milestones : world.milestones.filter((x) => !q.title || x.title === q.title));
    if (req.method === 'GET' && (m = p.match(/^\/api\/v4\/projects\/1\/milestones\/(\d+)\/issues$/))) return list(world.milestoneItems[m[1]] || []);
    if (req.method === 'GET' && (m = p.match(/^\/api\/v4\/projects\/1\/repository\/branches\/([^/]+)$/))) {
      const b = world.branches[decodeURIComponent(m[1])];
      return b ? json(200, b) : json(404, { message: '404 Branch Not Found' });
    }
    if (req.method === 'GET' && (m = p.match(/^\/api\/v4\/projects\/1\/repository\/tags\/([^/]+)$/))) {
      const t = world.tags[decodeURIComponent(m[1])];
      return t ? json(200, t) : json(404, { message: '404 Tag Not Found' });
    }
    if (req.method === 'GET' && (m = p.match(/^\/api\/v4\/projects\/1\/releases\/([^/]+)$/))) {
      if (failReleaseWith500) return json(500, { message: '500 Internal Server Error' });
      const r = world.releases[decodeURIComponent(m[1])];
      return r ? json(200, r) : json(404, { message: '404 Not Found' });
    }
    if (req.method === 'GET' && (m = p.match(/^\/api\/v4\/projects\/1\/repository\/files\/([^/]+)\/raw$/))) {
      if (failFilesWith500) return json(500, { message: '500 Internal Server Error' });
      const key = decodeURIComponent(m[1]) + '@' + q.ref;
      if (Object.prototype.hasOwnProperty.call(world.files, key)) {
        res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end(world.files[key]);
      }
      return json(404, { message: '404 File Not Found' });
    }
    if (req.method === 'GET' && p === base + '/pipelines') return list(world.pipelines.filter((x) => !q.ref || x.ref === q.ref).sort((a, b) => b.id - a.id));
    if (req.method === 'GET' && (m = p.match(/^\/api\/v4\/projects\/1\/pipelines\/(\d+)\/jobs$/))) return list(world.jobs[m[1]] || []);
    if (req.method === 'GET' && p === base + '/merge_requests') {
      return list(world.mrs.filter((x) => (!q.source_branch || x.source_branch === q.source_branch) && (!q.state || q.state === 'all' || x.state === q.state)).sort((a, b) => b.iid - a.iid));
    }
    if (req.method === 'GET' && (m = p.match(/^\/api\/v4\/projects\/1\/merge_requests\/(\d+)\/pipelines$/))) return list(world.mrPipelines[m[1]] || []);
    return json(404, { message: 'not found in stub: ' + req.method + ' ' + p });
  });
});

function listen() {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
}

function stateOf(plan, id) {
  const s = plan.steps.find((x) => x.id === id);
  return s ? s.state : '<absent>';
}
function stepOf(plan, id) {
  return plan.steps.find((x) => x.id === id);
}

async function main() {
  const port = await listen();
  const secretsDir = path.join(workDir, 'secrets');
  fs.mkdirSync(secretsDir, { recursive: true });
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = '1';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // This repository's own declared config, with the host/id swapped for the stub's (the validator accepts any).
  const repoConfig = JSON.parse(fs.readFileSync(path.join(repoRoot, '.claude', 'mcp-gitlab-config.json'), 'utf8'));
  const configFile = path.join(workDir, 'mcp-gitlab-config.json');
  fs.writeFileSync(configFile, JSON.stringify(Object.assign({}, repoConfig, { host: process.env.MCP_GITLAB_HOST, projectId: 1 })), 'utf8');
  process.env.MCP_GITLAB_PROJECT_CONFIG = configFile;

  const ctxLib = require(path.join(mcpDir, 'context.cjs'));
  const policy = require(path.join(mcpDir, 'policy.cjs'));
  const { buildPlan } = require(path.join(mcpDir, 'tools', 'lib', 'release-plan-checks.cjs'));
  const steps = require(path.join(mcpDir, 'tools', 'lib', 'release-plan-steps.cjs'));
  const tool = require(path.join(mcpDir, 'tools', 'release-plan.cjs'));
  ctxLib.loadAndCacheProjectConfig();
  const { client, projectId } = ctxLib.getClient();

  const RP = repoConfig.releasePlan;
  const plan = (over) => buildPlan(Object.assign({ client, projectId, version: VERSION, defaultBranch: 'master', releasePlan: RP }, over || {}));

  assertEq('tool-name', tool.name, 'release_plan');

  // =====================================================================
  // Case 1: nothing exists but a milestone with open items.
  // =====================================================================
  world = emptyWorld();
  world.milestones = [milestone('active')];
  world.milestoneItems['187'] = [issue(701, 'opened'), issue(702, 'closed')];
  let p1 = await plan();
  assertEq('c1-order', p1.steps.map((s) => s.id), [
    'milestone-work-complete', 'findings-read', 'rule-hit-report', 'cut-branch', 'docs-actualized', 'merge-gate-settings',
    'version-file', 'release-verification', 'assemble-cores', 'expensive-tier', 'executed-tests', 'adoption-notes',
    'release-mr-merged', 'revendor-rehearsal', 'local-contract-check', 'milestone-reconciled', 'release-notes',
    'tag-and-release', 'publish', 'revendor', 'local-sweep',
  ]);
  assertEq('c1-milestone', stateOf(p1, 'milestone-work-complete'), 'pending');
  assertTrue('c1-milestone-evidence', /#701/.test(stepOf(p1, 'milestone-work-complete').evidence) && !/#702/.test(stepOf(p1, 'milestone-work-complete').evidence), stepOf(p1, 'milestone-work-complete').evidence);
  assertEq('c1-version-file-na', stateOf(p1, 'version-file'), 'not-applicable');
  assertTrue('c1-na-reason', /annotated git tag/.test(stepOf(p1, 'version-file').evidence), stepOf(p1, 'version-file').evidence);
  assertEq('c1-settings-match', stateOf(p1, 'merge-gate-settings'), 'done');
  assertEq('c1-cut-branch', stateOf(p1, 'cut-branch'), 'pending');
  assertEq('c1-tag', stateOf(p1, 'tag-and-release'), 'pending');
  assertEq('c1-next-id', p1.next.id, 'milestone-work-complete');
  assertTrue('c1-next-action', p1.nextAction.indexOf('Step 1 "milestone-work-complete":') === 0 && /v2\.11\.0/.test(p1.nextAction), p1.nextAction);
  assertTrue('c1-instruction-only-on-next', p1.steps.every((s) => s.instruction === undefined), 'a step carried its instruction without "explain"');
  assertEq('c1-summary', p1.summary, { done: 1, pending: 10, manual: 8, 'not-applicable': 2 });
  assertTrue('c1-get-only', requestLog.every((r) => r.method === 'GET'), 'a non-GET request was sent: ' + JSON.stringify(requestLog.filter((r) => r.method !== 'GET')));

  // Case 1b (#1045): a later open version milestone with open items never leaks into the plan for TAG —
  // every check is keyed by the named tag, not by "the" open milestone.
  world = emptyWorld();
  world.milestones = [Object.assign(milestone('active'), { id: 188, iid: 88, title: 'v2.12.0' }), milestone('active')];
  world.returnAllMilestones = true;
  world.milestoneItems['187'] = [issue(701, 'closed')];
  world.milestoneItems['188'] = [issue(801, 'opened')];
  let p1b = await plan();
  assertEq('c1b-later-milestone-ignored', stateOf(p1b, 'milestone-work-complete'), 'done');
  assertTrue('c1b-no-later-evidence', !/#801|v2\.12\.0/.test(stepOf(p1b, 'milestone-work-complete').evidence), stepOf(p1b, 'milestone-work-complete').evidence);
  // Restore case 1's world for the cases below.
  world = emptyWorld();
  world.milestones = [milestone('active')];
  world.milestoneItems['187'] = [issue(701, 'opened'), issue(702, 'closed')];

  // =====================================================================
  // Case 2: milestone clean — manual steps and `confirmed`.
  // =====================================================================
  // Every manual step of this repository's plan, for "confirm everything except the step under test".
  const MAN = ['findings-read', 'rule-hit-report', 'docs-actualized', 'assemble-cores', 'adoption-notes', 'local-contract-check', 'release-notes', 'local-sweep'];
  const but = (...ids) => MAN.filter((x) => !ids.includes(x));
  world.milestoneItems['187'] = [issue(701, 'closed'), issue(702, 'closed')];
  let p2 = await plan();
  assertEq('c2-milestone-done', stateOf(p2, 'milestone-work-complete'), 'done');
  assertEq('c2-next-manual', [p2.next.id, p2.next.state], ['findings-read', 'manual']);
  assertTrue('c2-manual-suffix', /confirmed/.test(p2.nextAction), p2.nextAction);
  let p2b = await plan({ confirmed: ['findings-read'] });
  assertEq('c2-confirmed-done', stateOf(p2b, 'findings-read'), 'done');
  assertEq('c2-next-after-confirm', p2b.next.id, 'rule-hit-report');
  let p2c = await plan({ confirmed: ['findings-read', 'rule-hit-report', 'milestone-work-complete'] });
  assertEq('c2-next-cut-branch', p2c.next.id, 'cut-branch');
  assertEq('c2-ignored-non-manual', (p2c.ignoredConfirmations || []).map((x) => x.id), ['milestone-work-complete']);

  // =====================================================================
  // Case 3: release branch exists.
  // =====================================================================
  world.branches[BRANCH] = branch(BRANCH, HEAD);
  world.files['README.md@' + BRANCH] = '# Instructions\nVendor with TAG=v2.10.0\n';
  world.pipelines = [pipeline(301, 'success', BRANCH, OLD_SHA, 'push'), pipeline(302, 'running', BRANCH, HEAD, 'push')];
  let p3 = await plan();
  assertEq('c3-cut-branch-done', stateOf(p3, 'cut-branch'), 'done');
  // No implication between steps: the branch being cut says nothing about the read that precedes the cut.
  assertEq('c3-findings-read-stays-manual-after-cut', stateOf(p3, 'findings-read'), 'manual');
  assertEq('c3-docs-manual-no-version', stateOf(p3, 'docs-actualized'), 'manual');
  assertTrue('c3-docs-evidence', /does not mention 2\.11\.0/.test(stepOf(p3, 'docs-actualized').evidence), stepOf(p3, 'docs-actualized').evidence);
  assertEq('c3-expensive-running-for-head', stateOf(p3, 'expensive-tier'), 'pending');
  assertTrue('c3-expensive-evidence', /#302/.test(stepOf(p3, 'expensive-tier').evidence) && /running/.test(stepOf(p3, 'expensive-tier').evidence), stepOf(p3, 'expensive-tier').evidence);
  // The head-commit filter: a pipeline of an OLDER commit with a HIGHER id must not be read as the head's.
  world.pipelines = [pipeline(399, 'success', BRANCH, OLD_SHA, 'push'), pipeline(302, 'running', BRANCH, HEAD, 'push')];
  p3 = await plan();
  assertTrue('c3-old-commit-higher-id-ignored', stateOf(p3, 'expensive-tier') === 'pending' && /#302/.test(stepOf(p3, 'expensive-tier').evidence), stepOf(p3, 'expensive-tier').evidence);
  // ... and with NO pipeline for the head commit at all, an old commit's green pipeline is not the answer.
  world.pipelines = [pipeline(399, 'success', BRANCH, OLD_SHA, 'push')];
  p3 = await plan();
  assertTrue('c3-no-pipeline-for-head', stateOf(p3, 'expensive-tier') === 'pending' && /no pipeline exists for head commit/.test(stepOf(p3, 'expensive-tier').evidence), stepOf(p3, 'expensive-tier').evidence);
  // The same filter on the release MR's own pipelines.
  world.pipelines = [];
  world.mrs = [mr(9, 'opened', BRANCH, 'master', false)];
  world.mrPipelines['9'] = [pipeline(500, 'success', 'refs/merge-requests/9/head', OLD_SHA, 'merge_request_event'), pipeline(400, 'failed', 'refs/merge-requests/9/head', HEAD, 'merge_request_event')];
  p3 = await plan();
  assertTrue('c3-mr-pipeline-old-commit-ignored', stateOf(p3, 'expensive-tier') === 'pending' && /#400/.test(stepOf(p3, 'expensive-tier').evidence) && /failed/.test(stepOf(p3, 'expensive-tier').evidence), stepOf(p3, 'expensive-tier').evidence);
  world.mrs = [];
  world.mrPipelines = {};
  world.files['README.md@' + BRANCH] = '# Instructions\nVendor with TAG=v2.11.0\n';
  world.pipelines = [pipeline(301, 'success', BRANCH, OLD_SHA, 'push'), pipeline(302, 'success', BRANCH, HEAD, 'push')];
  p3 = await plan({ confirmed: but('adoption-notes') });
  assertEq('c3-docs-done', stateOf(p3, 'docs-actualized'), 'done');
  assertEq('c3-expensive-done', stateOf(p3, 'expensive-tier'), 'done');
  assertEq('c3-adoption-manual', stateOf(p3, 'adoption-notes'), 'manual');
  assertEq('c3-next-adoption', p3.next.id, 'adoption-notes');
  // The adoption file's existence is evidence only: still manual, and the instruction names the undercount check.
  world.files['adoption/v2.11.0.md@' + BRANCH] = '## One section out of eighteen recorded entries\n';
  p3 = await plan({ confirmed: but('adoption-notes') });
  assertEq('c3-adoption-file-not-done', stateOf(p3, 'adoption-notes'), 'manual');
  assertTrue('c3-adoption-evidence', /adoption\/v2\.11\.0\.md exists/.test(stepOf(p3, 'adoption-notes').evidence), stepOf(p3, 'adoption-notes').evidence);
  assertTrue('c3-adoption-instruction', /milestone-reconcile-adoption\.sh/.test(p3.next.instruction) && /undercount/.test(p3.next.instruction), p3.next.instruction);
  p3 = await plan({ confirmed: MAN });
  assertEq('c3-adoption-confirmed', stateOf(p3, 'adoption-notes'), 'done');
  assertEq('c3-next-release-mr', p3.next.id, 'release-mr-merged');
  // A pipeline failing for the head commit is pending with no wait instruction.
  world.pipelines = [pipeline(303, 'failed', BRANCH, HEAD, 'push')];
  p3 = await plan();
  assertEq('c3-failed-pending', stateOf(p3, 'expensive-tier'), 'pending');
  world.pipelines = [pipeline(304, 'manual', BRANCH, HEAD, 'push')];
  const pManual = await plan({ explain: ['expensive-tier'] });
  assertTrue('c3-manual-pipeline', /job_play/.test(stepOf(pManual, 'expensive-tier').instruction), 'a pipeline resting in manual must point at job_play');
  world.pipelines = [pipeline(305, 'success', BRANCH, HEAD, 'push')];

  // =====================================================================
  // Case 4: release MR open (Draft), then merged with the branch deleted.
  // =====================================================================
  world.mrs = [mr(9, 'opened', BRANCH, 'master', true)];
  world.mrPipelines['9'] = [pipeline(310, 'success', 'refs/merge-requests/9/head', HEAD, 'merge_request_event')];
  world.jobs['310'] = [job(1, 'assemble-cores', 'success'), job(2, 'revendor-rehearsal', 'success')];
  let p4 = await plan();
  assertEq('c4-mr-open-pending', stateOf(p4, 'release-mr-merged'), 'pending');
  assertTrue('c4-mr-draft', /!9 is open \(Draft\)/.test(stepOf(p4, 'release-mr-merged').evidence), stepOf(p4, 'release-mr-merged').evidence);
  world.mrs = [mr(9, 'merged', BRANCH, 'master', false)];
  delete world.branches[BRANCH];
  world.pipelines = [];
  let p4b = await plan();
  assertEq('c4-merged-done', stateOf(p4b, 'release-mr-merged'), 'done');
  assertEq('c4-cut-branch-after-merge', stateOf(p4b, 'cut-branch'), 'done');
  assertEq('c4-expensive-after-merge', stateOf(p4b, 'expensive-tier'), 'done');
  // A merged release MR proves nothing about the manual steps before it.
  for (const id of ['findings-read', 'assemble-cores', 'local-contract-check', 'release-notes']) {
    assertEq('c4-manual-stays-manual-' + id, stateOf(p4b, id), 'manual');
  }
  assertEq('c4-rehearsal-job-from-mr-pipeline', stateOf(p4b, 'revendor-rehearsal'), 'done');
  // MCP-STAT-16: the release-notes step says the dispatch is Task-less and the chat reply is the result;
  // the Tech-Writer core and skill state the same mode, so a consumer need not instruct the role against its definition.
  const notesStep = steps.BUILTIN_STEPS.find((x) => x.id === 'release-notes');
  assertTrue('c4-notes-step-taskless', /Task-less/.test(notesStep.instruction) && /chat reply is the result/.test(notesStep.instruction), notesStep.instruction);
  for (const rel of ['core/skills/tech-writer/SKILL.md', 'core/agents/tech-writer.md']) {
    const txt = fs.readFileSync(path.join(repoRoot, rel), 'utf8');
    assertTrue('c4-taskless-mode-in-' + rel, /Task-less mode/.test(txt) && /release-notes/.test(txt) && /final chat message/.test(txt), rel);
  }
  assertTrue('c4-rehearsal-evidence', /#310/.test(stepOf(p4b, 'revendor-rehearsal').evidence), stepOf(p4b, 'revendor-rehearsal').evidence);
  p4b = await plan({ confirmed: but('local-contract-check') });
  assertEq('c4-next-local-contract', [p4b.next.id, p4b.next.state], ['local-contract-check', 'manual']);
  world.jobs['310'] = [job(1, 'assemble-cores', 'success'), job(2, 'revendor-rehearsal', 'failed')];
  p4b = await plan();
  assertEq('c4-rehearsal-red', stateOf(p4b, 'revendor-rehearsal'), 'pending');
  world.jobs['310'] = [job(1, 'assemble-cores', 'success')];
  p4b = await plan();
  assertTrue('c4-rehearsal-absent', stateOf(p4b, 'revendor-rehearsal') === 'pending' && /absent/.test(stepOf(p4b, 'revendor-rehearsal').evidence), stepOf(p4b, 'revendor-rehearsal').evidence);
  world.jobs['310'] = [job(1, 'assemble-cores', 'success'), job(2, 'revendor-rehearsal', 'success')];

  // =====================================================================
  // Case 5: milestone close, tag/Release, tag pipeline, re-vendor.
  // =====================================================================
  let p5 = await plan({ confirmed: MAN });
  assertEq('c5-next-milestone', p5.next.id, 'milestone-reconciled');
  world.milestones = [milestone('closed')];
  p5 = await plan({ confirmed: but('release-notes') });
  assertEq('c5-next-notes', [p5.next.id, p5.next.state], ['release-notes', 'manual']);
  p5 = await plan({ confirmed: MAN });
  assertEq('c5-next-tag', p5.next.id, 'tag-and-release');
  assertTrue('c5-tag-instruction', /release_create/.test(p5.next.instruction) && /ref master/.test(p5.next.instruction) && /v2\.11\.0/.test(p5.next.instruction), p5.next.instruction);
  world.tags[TAG] = tag(TAG, '', MERGE_SHA);
  world.tags[TAG].message = null; // lightweight: GitLab answers null
  world.releases[TAG] = release(TAG, 'notes');
  p5 = await plan({ confirmed: MAN });
  assertTrue('c5-lightweight', stateOf(p5, 'tag-and-release') === 'pending' && /lightweight/.test(stepOf(p5, 'tag-and-release').evidence), JSON.stringify(stepOf(p5, 'tag-and-release')));
  world.tags[TAG] = tag(TAG, 'v2.11.0 release', MERGE_SHA);
  delete world.releases[TAG];
  p5 = await plan({ confirmed: MAN });
  assertTrue('c5-tag-without-release', stateOf(p5, 'tag-and-release') === 'pending' && /attachToExistingTag/.test(p5.next.instruction), p5.nextAction);
  world.releases[TAG] = release(TAG, 'Release notes body');
  // Tag and Release exist, the README on the tag does NOT carry the version: nothing turns that into done.
  world.files['README.md@' + TAG] = '# Instructions\nVendor with TAG=v2.10.0\n';
  p5 = await plan();
  assertEq('c5-tag-release-done', stateOf(p5, 'tag-and-release'), 'done');
  assertEq('c5-readme-without-version-stays-manual-after-tag', stateOf(p5, 'docs-actualized'), 'manual');
  assertEq('c5-notes-stay-manual-after-tag', stateOf(p5, 'release-notes'), 'manual');
  world.files['README.md@' + TAG] = '# Instructions\nVendor with TAG=v2.11.0\n';
  p5 = await plan({ confirmed: MAN });
  assertEq('c5-next-publish', [p5.next.id, p5.next.state], ['publish', 'pending']);
  world.pipelines = [pipeline(320, 'running', TAG, MERGE_SHA, 'push')];
  p5 = await plan({ confirmed: MAN });
  assertTrue('c5-publish-running', /pipeline_wait/.test(p5.next.instruction) && /320/.test(p5.next.instruction), p5.next.instruction);
  world.pipelines = [pipeline(320, 'success', TAG, MERGE_SHA, 'push')];
  p5 = await plan({ confirmed: MAN });
  assertEq('c5-next-revendor', p5.next.id, 'revendor');
  assertTrue('c5-revendor-none', /no merge request from chore\/agent-core-v2\.11\.0/.test(stepOf(p5, 'revendor').evidence), stepOf(p5, 'revendor').evidence);
  world.mrs.push(mr(12, 'opened', 'chore/agent-core-v2.11.0', 'master', false));
  p5 = await plan({ confirmed: MAN });
  assertTrue('c5-revendor-open', /open, not merged/.test(stepOf(p5, 'revendor').evidence), stepOf(p5, 'revendor').evidence);
  world.mrs = world.mrs.map((x) => (x.iid === 12 ? mr(12, 'merged', 'chore/agent-core-v2.11.0', 'master', false) : x));
  // MCP-PLAN-14/15: local-sweep is manual with no host check (never done by itself), is this repository's last
  // step (its own config moves it after revendor so the revendor worktree is listed too), and its instruction
  // names the release branch's cleanup call plus the read-only listing.
  p5 = await plan({ confirmed: but('local-sweep') });
  assertEq('c5-next-local-sweep', [p5.next.id, p5.next.state], ['local-sweep', 'manual']);
  assertEq('c5-local-sweep-last', p5.steps[p5.steps.length - 1].id, 'local-sweep');
  assertEq('c5-local-sweep-after-revendor', p5.steps.slice(-3).map((s) => s.id), ['publish', 'revendor', 'local-sweep']);
  assertTrue('c5-local-sweep-cleanup-cmd', p5.next.instruction.includes('sh .claude/tooling/task-cleanup.sh chore/release-v2.11.0'), p5.next.instruction);
  assertTrue('c5-local-sweep-removing-mode', /task-cleanup\.sh --sweep/.test(p5.next.instruction) && !/task-cleanup\.sh --list/.test(p5.next.instruction) && !/removes nothing/.test(p5.next.instruction), p5.next.instruction);
  assertTrue('c5-local-sweep-no-live-session', /only when no execution sub-session of this project is live/.test(p5.next.instruction) && /counts as merged/.test(p5.next.instruction), p5.next.instruction);
  assertTrue('c5-local-sweep-decide-and-ask', /remove it only when its work is known to be finished or worthless/.test(p5.next.instruction) && /ask the owner about any item you cannot decide/.test(p5.next.instruction), p5.next.instruction);
  p5 = await plan({ confirmed: MAN });
  assertEq('c5-complete-next', p5.next, null);
  assertTrue('c5-complete-text', /complete/.test(p5.nextAction), p5.nextAction);
  assertEq('c5-complete-no-pending', [p5.summary.pending, p5.summary.manual], [0, 0]);
  // Without the caller's confirmations the same finished world is NOT complete.
  p5 = await plan();
  assertTrue('c5-not-complete-unconfirmed', p5.next !== null && !/complete/.test(p5.nextAction) && p5.summary.manual > 0, JSON.stringify(p5.summary));

  // =====================================================================
  // Case 6: project variations (a plain config, not this repository's).
  // =====================================================================
  world = emptyWorld();
  world.milestones = [milestone('active')];
  world.milestoneItems['187'] = [];
  const variant = {
    notApplicable: { publish: 'nothing is published', 'adoption-notes': 'no adoption channel' },
    steps: [
      { id: 'smoke', title: 'Smoke test', instruction: 'Run the smoke test on {branch}.', after: 'cut-branch' },
      { id: 'sign-off', title: 'Legal sign-off', instruction: 'Get sign-off for {tag}.', before: 'tag-and-release' },
      { id: 'announce', title: 'Announce', instruction: 'Announce {version}.' },
    ],
    move: [{ id: 'release-notes', before: 'milestone-reconciled' }],
    expectedSettings: { mergeMethod: 'ff', onlyAllowMergeIfPipelineSucceeds: true },
  };
  let p6 = await plan({ releasePlan: variant });
  assertEq('c6-order', p6.steps.map((s) => s.id), [
    'milestone-work-complete', 'findings-read', 'cut-branch', 'smoke', 'docs-actualized', 'merge-gate-settings', 'version-file',
    'release-verification', 'expensive-tier', 'executed-tests', 'adoption-notes', 'release-mr-merged', 'release-notes', 'milestone-reconciled',
    'sign-off', 'tag-and-release', 'publish', 'local-sweep', 'announce',
  ]);
  assertEq('c6-publish-na', stateOf(p6, 'publish'), 'not-applicable');
  // MCP-PLAN-17: local-sweep is marked not applicable like any other step.
  assertEq('c6-local-sweep-manual-by-default', stateOf(p6, 'local-sweep'), 'manual');
  const p6na = await plan({ releasePlan: { notApplicable: { 'local-sweep': 'no local worktrees kept' } } });
  assertEq('c6-local-sweep-na', stateOf(p6na, 'local-sweep'), 'not-applicable');
  assertTrue('c6-local-sweep-na-reason', /no local worktrees kept/.test(stepOf(p6na, 'local-sweep').evidence), stepOf(p6na, 'local-sweep').evidence);
  assertEq('c6-adoption-na', stateOf(p6, 'adoption-notes'), 'not-applicable');
  assertEq('c6-added-manual', stateOf(p6, 'smoke'), 'manual');
  assertTrue('c6-settings-drift', stateOf(p6, 'merge-gate-settings') === 'pending' && /mergeMethod expected "ff", host answers "merge"/.test(stepOf(p6, 'merge-gate-settings').evidence), stepOf(p6, 'merge-gate-settings').evidence);
  assertTrue('c6-added-instruction-expanded', (await plan({ releasePlan: variant, explain: ['smoke', 'announce'] })).steps.filter((s) => s.instruction).map((s) => s.instruction).join('|') === 'Run the smoke test on chore/release-v2.11.0.|Announce 2.11.0.', 'placeholders not expanded');
  let p6b = await plan({ releasePlan: {} });
  assertTrue('c6-no-expected-manual-with-live', stateOf(p6b, 'merge-gate-settings') === 'manual' && /"mergeMethod":"merge"/.test(stepOf(p6b, 'merge-gate-settings').evidence), stepOf(p6b, 'merge-gate-settings').evidence);
  // MCP-PLAN-3: no instructions.yml on this host, so the conditional step is the one built-in id left out of the list.
  assertEq('c6-all-builtin-without-config', p6b.steps.map((s) => s.id), steps.BUILTIN_STEP_IDS.filter((id) => id !== 'ui-board-reviewed'));
  // MCP-PLAN-14: the built-in order ends publish, local-sweep; only a project's own move reorders it.
  assertEq('c6-builtin-ends-publish-local-sweep', steps.BUILTIN_STEP_IDS.slice(-2), ['publish', 'local-sweep']);
  // MCP-PLAN-14: local-sweep stays last whether or not the conditional step is present (case 10 covers the present side).
  let threw = null;
  try { await plan({ confirmed: ['no-such-step'] }); } catch (e) { threw = e.message; }
  assertTrue('c6-unknown-confirmed', threw && /^release_plan names unknown step id\(s\) "no-such-step"/.test(threw), String(threw));
  threw = null;
  try { await plan({ version: '2.11' }); } catch (e) { threw = e.message; }
  assertTrue('c6-bad-version', threw && /^release_plan requires "version"/.test(threw), String(threw));
  assertEq('c6-version-with-v', (await plan({ version: 'v2.11.0' })).tag, 'v2.11.0');

  // =====================================================================
  // Case 7: one failing read degrades one step to manual.
  // =====================================================================
  failReleaseWith500 = true;
  world.tags[TAG] = tag(TAG, 'v2.11.0 release', MERGE_SHA);
  let p7 = await plan();
  failReleaseWith500 = false;
  assertTrue('c7-degraded', stateOf(p7, 'tag-and-release') === 'manual' && /could not be checked/.test(stepOf(p7, 'tag-and-release').evidence), JSON.stringify(stepOf(p7, 'tag-and-release')));
  assertEq('c7-others-checked', stateOf(p7, 'milestone-work-complete'), 'done');
  // A failed read of the project settings leaves merge-gate-settings manual even when everything after it is
  // done: a read failure is never turned into done, by implication or otherwise.
  world.releases[TAG] = release(TAG, 'Release notes body');
  world.mrs = [mr(9, 'merged', BRANCH, 'master', false)];
  world.milestones = [milestone('closed')];
  failProjectWith500 = true;
  let p7b = await plan({ releasePlan: { expectedSettings: { mergeMethod: 'merge' } } });
  failProjectWith500 = false;
  assertEq('c7-tag-release-done', stateOf(p7b, 'tag-and-release'), 'done');
  assertTrue('c7-settings-read-failure-stays-manual', stateOf(p7b, 'merge-gate-settings') === 'manual' && /could not be checked/.test(stepOf(p7b, 'merge-gate-settings').evidence), JSON.stringify(stepOf(p7b, 'merge-gate-settings')));

  // =====================================================================
  // Case 8: config validation.
  // =====================================================================
  const withRp = (rp) => Object.assign({}, repoConfig, { releasePlan: rp });
  assertTrue('c8-repo-config-valid', policy.validateProjectConfig(repoConfig).ok === true, JSON.stringify(policy.validateProjectConfig(repoConfig)));
  const bad = [
    ['unknown-key', { nope: 1 }, /not a recognized key/],
    ['not-object', [], /must be an object/],
    ['na-unknown-id', { notApplicable: { 'no-such': 'x' } }, /unknown step id "no-such"/],
    ['na-empty-reason', { notApplicable: { publish: '' } }, /non-empty reason/],
    ['step-duplicate-id', { steps: [{ id: 'publish', title: 't', instruction: 'i' }] }, /duplicates an existing step id/],
    ['step-bad-id', { steps: [{ id: 'Bad Id', title: 't', instruction: 'i' }] }, /kebab-case/],
    ['step-both-positions', { steps: [{ id: 'x', title: 't', instruction: 'i', after: 'publish', before: 'publish' }] }, /both "after" and "before"/],
    ['step-unknown-anchor', { steps: [{ id: 'x', title: 't', instruction: 'i', after: 'ghost' }] }, /unknown step "ghost"/],
    ['step-missing-instruction', { steps: [{ id: 'x', title: 't' }] }, /instruction must be a non-empty/],
    ['step-bad-check-kind', { steps: [{ id: 'x', title: 't', instruction: 'i', check: { kind: 'magic' } }] }, /check\.kind must be one of/],
    ['step-check-missing-job', { steps: [{ id: 'x', title: 't', instruction: 'i', check: { kind: 'pipeline-job' } }] }, /check\.job/],
    ['step-check-stray-key', { steps: [{ id: 'x', title: 't', instruction: 'i', check: { kind: 'mr-merged', sourceBranch: 'b', job: 'j' } }] }, /not a recognized key for kind mr-merged/],
    ['placeholder-typo', { steps: [{ id: 'x', title: 't', instruction: 'Do it for {tg}.' }] }, /unknown placeholder \{tg\}/],
    ['move-unknown', { move: [{ id: 'ghost', after: 'publish' }] }, /unknown step id/],
    ['move-no-position', { move: [{ id: 'publish' }] }, /exactly one of/],
    ['settings-bad-key', { expectedSettings: { mergeMode: 'merge' } }, /not a recognized setting/],
    ['settings-bad-method', { expectedSettings: { mergeMethod: 'squash' } }, /mergeMethod/],
    ['settings-bad-bool', { expectedSettings: { onlyAllowMergeIfPipelineSucceeds: 'yes' } }, /must be a boolean/],
    ['adoption-path-empty', { adoptionNotesPath: ' ' }, /non-empty path template/],
  ];
  for (const [name, rp, re] of bad) {
    const r = policy.validateProjectConfig(withRp(rp));
    assertTrue('c8-' + name, r.ok === false && re.test(r.reason || ''), JSON.stringify(r));
  }
  const good = [
    ['absent', undefined],
    ['null', null],
    ['empty', {}],
    ['template-shape', { _comment: 'x', notApplicable: {}, steps: [] }],
    ['literal-braces', { steps: [{ id: 'x', title: 't', instruction: 'Run ${VERSION_FILE} and post {"a": 1} for {tag}.' }] }],
  ];
  for (const [name, rp] of good) {
    const cfg = Object.assign({}, repoConfig);
    if (rp === undefined) delete cfg.releasePlan; else cfg.releasePlan = rp;
    assertTrue('c8-ok-' + name, policy.validateProjectConfig(cfg).ok === true, JSON.stringify(policy.validateProjectConfig(cfg)));
  }
  const template = JSON.parse(fs.readFileSync(path.join(repoRoot, 'core', 'templates', 'mcp-gitlab-config.json'), 'utf8'));
  assertEq('c8-template-block-valid', steps.validateReleasePlanConfig(template.releasePlan), null);

  // =====================================================================
  // Case 9: the handler, and Architect-only permission.
  // =====================================================================
  world = emptyWorld();
  world.milestones = [milestone('active')];
  const before = requestLog.length;
  let h = await tool.handler({ version: '' });
  assertTrue('c9-empty-version-refused', h.isError === true && requestLog.length === before, JSON.stringify(h));
  h = await tool.handler({ version: 'banana' });
  assertTrue('c9-bad-version-refused', h.isError === true && /X\.Y\.Z/.test(h.content[0].text), JSON.stringify(h));
  h = await tool.handler({ version: VERSION, confirmed: ['ghost'] });
  assertTrue('c9-unknown-confirmed-refused', h.isError === true && /ghost/.test(h.content[0].text), JSON.stringify(h));
  h = await tool.handler({ version: VERSION });
  assertTrue('c9-handler-ok', h.isError === false, JSON.stringify(h));
  const hp = JSON.parse(h.content[0].text);
  assertEq('c9-handler-uses-config', hp.steps.map((s) => s.id).includes('revendor'), true);
  assertEq('c9-handler-default-branch', hp.defaultBranch, 'master');
  assertEq('c9-architect-allowed', policy.checkToolPermission('architect', 'release_plan', {}).ok, true);
  for (const role of ['coder', 'reviewer', 'qa', 'devops', 'tech-writer', 'runner']) {
    assertEq('c9-' + role + '-refused', policy.checkToolPermission(role, 'release_plan', {}).ok, false);
  }
  assertTrue('c9-all-requests-get', requestLog.every((r) => r.method === 'GET'), 'a non-GET request was sent');

  // =====================================================================
  // Case 10: the conditional ui-board-reviewed step (MCP-PLAN-21..24).
  // =====================================================================
  const LAYERS_REF = 'master';
  const putYml = (text) => { world.files['.claude/instructions.yml@' + LAYERS_REF] = text; };
  world = emptyWorld();
  world.milestones = [milestone('active')];
  world.milestoneItems['187'] = [];
  const idsOf = (pl) => pl.steps.map((x) => x.id);
  // Selected: present, manual, directly after adoption-notes and before release-mr-merged (21), local-sweep still last (14).
  putYml('# layers: core,tooling,stack/ui,stack/docs\nfiles:\n  - a\n');
  let p10 = await plan({ releasePlan: {} });
  let ids10 = idsOf(p10);
  assertEq('c10-selected-order', ids10.slice(ids10.indexOf('adoption-notes'), ids10.indexOf('adoption-notes') + 3), ['adoption-notes', 'ui-board-reviewed', 'release-mr-merged']);
  assertEq('c10-selected-count', ids10.length, 17);
  assertEq('c10-selected-manual', stateOf(p10, 'ui-board-reviewed'), 'manual');
  assertEq('c10-selected-last', ids10[ids10.length - 1], 'local-sweep');
  // Confirming it moves it to done like any manual step.
  assertEq('c10-confirmed-done', stateOf(await plan({ releasePlan: {}, confirmed: ['ui-board-reviewed'] }), 'ui-board-reviewed'), 'done');
  // The instruction (23): release branch of the version, both job names, delta index first, owner's go, never on own judgment.
  const ins = stepOf(await plan({ releasePlan: {}, explain: ['ui-board-reviewed'] }), 'ui-board-reviewed').instruction;
  assertTrue('c10-instruction-branch', ins.includes('chore/release-v2.11.0') && !/\{branch\}/.test(ins), ins);
  assertTrue('c10-instruction-jobs', ins.includes('ui-web-board-release') && ins.includes('ui-react-native-board-release'), ins);
  assertTrue('c10-instruction-delta-index-first', /delta index of the board first/.test(ins), ins);
  assertTrue('c10-instruction-owner-go', /owner/.test(ins) && /only after the owner has given the go/.test(ins) && /never on your own judgment/.test(ins), ins);
  // Not selected (22): another layer list, a prefix-only name, and a missing file (404) all leave the step out.
  putYml('# layers: core,tooling\n');
  assertEq('c10-not-selected-absent', idsOf(await plan({ releasePlan: {} })).includes('ui-board-reviewed'), false);
  putYml('# layers: stack/ui-extra,stack/docs\n');
  assertEq('c10-prefix-layer-not-selected', idsOf(await plan({ releasePlan: {} })).includes('ui-board-reviewed'), false);
  delete world.files['.claude/instructions.yml@' + LAYERS_REF];
  p10 = await plan({ releasePlan: {} });
  assertEq('c10-404-not-selected', [idsOf(p10).includes('ui-board-reviewed'), idsOf(p10).length], [false, 16]);
  // An unreadable source or a missing/unparsable layers line refuses naming the file (22); never a silently absent step.
  const refusal = async (over) => { try { await plan(over); } catch (e) { return e.message; } return null; };
  putYml('files:\n  - a\n');
  let msg = await refusal({ releasePlan: {} });
  assertTrue('c10-no-layers-line-refuses', msg !== null && /^release_plan /.test(msg) && msg.includes('.claude/instructions.yml') && /layers/.test(msg), String(msg));
  failFilesWith500 = true;
  msg = await refusal({ releasePlan: {} });
  failFilesWith500 = false;
  assertTrue('c10-read-failure-refuses', msg !== null && /^release_plan /.test(msg) && msg.includes('.claude/instructions.yml'), String(msg));
  putYml('files:\n');
  const hRefused = await tool.handler({ version: VERSION });
  assertTrue('c10-handler-refusal', hRefused.isError === true && hRefused.content[0].text.includes('.claude/instructions.yml'), JSON.stringify(hRefused));
  // notApplicable (24): the reason is the evidence and the release completes without the step.
  putYml('# layers: stack/ui\n');
  const p10na = await plan({ releasePlan: { notApplicable: { 'ui-board-reviewed': 'the board is reviewed outside the release' } } });
  assertEq('c10-na-state', stateOf(p10na, 'ui-board-reviewed'), 'not-applicable');
  assertTrue('c10-na-reason', /the board is reviewed outside the release/.test(stepOf(p10na, 'ui-board-reviewed').evidence), stepOf(p10na, 'ui-board-reviewed').evidence);
  // The id is known to the config validation in every project (24): notApplicable, move, after, before; no startup failure and no effect without the layer.
  for (const [name, rp] of [
    ['na', { notApplicable: { 'ui-board-reviewed': 'x' } }],
    ['move', { move: [{ id: 'ui-board-reviewed', after: 'publish' }] }],
    ['move-anchor', { move: [{ id: 'release-notes', before: 'ui-board-reviewed' }] }],
    ['after', { steps: [{ id: 'extra', title: 't', instruction: 'i', after: 'ui-board-reviewed' }] }],
    ['before', { steps: [{ id: 'extra', title: 't', instruction: 'i', before: 'ui-board-reviewed' }] }],
  ]) {
    assertTrue('c10-valid-' + name, policy.validateProjectConfig(withRp(rp)).ok === true, JSON.stringify(policy.validateProjectConfig(withRp(rp))));
    putYml('# layers: core\n');
    const pn = await plan({ releasePlan: rp });
    assertEq('c10-no-effect-' + name, idsOf(pn).includes('ui-board-reviewed'), false);
  }
  putYml('# layers: stack/ui\n');
  const pm = await plan({ releasePlan: { move: [{ id: 'ui-board-reviewed', after: 'publish' }] } });
  assertEq('c10-move-applies-when-selected', idsOf(pm).slice(-3), ['publish', 'ui-board-reviewed', 'local-sweep']);
  assertTrue('c10-all-requests-get', requestLog.every((r) => r.method === 'GET'), 'a non-GET request was sent');

  server.close();
  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-release-plan.test.sh cases passed (every step state and the next action through ten host worlds in ' +
      'the real GitLab shapes, manual/confirmed rules with no implication between steps, the head-commit filter, project-declared added/removed/reordered steps and checks, ' +
      'a failing read degrading one step, the conditional ui-board-reviewed step (present only with stack/ui, refusal on an unreadable layers source, not-applicable), releasePlan config validation, handler refusals, Architect-only, GET-only)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exit(1); // the stub server would otherwise keep the process alive
});
NODE_EOF

MCP_DIR="$MCP_DIR" WORK_DIR="$WORK_DIR" REPO_ROOT="$REPO_ROOT" node "$RUNNER"
