#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for #330: the six list-shaped readers that took the first page for
# the whole answer, plus the pagination-helper consolidation (#330's own
# scope item 2) that ended the three-times-duplicated page-walking loop
# (gitlab.cjs's restPaginated, added by #327; tools/lib/mr-support.cjs's
# fetchAllPages; labels.cjs's fetchExistingLabelNames). Deliberately at the
# repository ROOT, outside every vendored layer (core/, tooling/, stack/*)
# — nothing here is added to .claude/instructions.yml and the drift manifest
# does not grow. Runs against the WORKING TREE copy of tooling/mcp-gitlab/,
# not a vendored one. Picked up by the shared tests-core CI job (#250)
# with no further wiring — this Task adds no CI job and edits neither
# .gitlab-ci.yml nor .claude/project_params.md.
#
# tests/mcp-gitlab-label-events.test.sh already covers the ORIGINAL #327 fix
# (label_events); this file covers everything #330 repaired on top of it:
# milestone_items, milestone_list, pipeline_jobs, pipeline_list, variable_list,
# work_item_list (listIssues in work-items.cjs), comments_list (listNotes in
# tools/lib/notes.cjs) and mr_list/labels_ensure (fetchAllPages/
# fetchExistingLabelNames, now both thin delegates onto restPaginated).
#
# Self-contained: NO real network call and NO real GitLab token — ONE stub
# HTTP GitLab server is started in-process (Node stdlib `http`, loopback,
# ephemeral port) multiplexing every endpoint this file's cases need, and a
# throwaway PAT file is written into a scratch directory, same shape as
# tests/mcp-gitlab-label-events.test.sh's own stub. Every paginated endpoint
# genuinely honours "page"/"per_page" query params (real pagination, never a
# single unpaginated array) AND records every page number it was asked for
# per endpoint, so each multi-page case can assert the SECOND page was
# actually requested — never just that the final count looks right, which
# would pass against a fake that hands back everything in one response and
# would prove nothing about pagination actually happening.
#
# TASK #343 — restPaginated (gitlab.cjs) no longer decides "last page" from
# a page being shorter than the requested per_page (a quantity the server
# never promised to honour — see gitlab.cjs's own doc comment); it now reads
# GitLab's own `X-Next-Page` response header instead. The HTTP stub's own
# `servePaginated()` below was updated to emit the same pagination header
# set (X-Per-Page/X-Page/X-Total/X-Total-Pages/X-Next-Page/X-Prev-Page) a
# real GitLab list response carries, computed genuinely from the fixture's
# own length and the page/per_page actually requested — a fake that omitted
# them, as this one used to, is exactly the "fake kinder than the server"
# defect #343's own Task text names, since it could never have exercised the
# new header-reading code path at all. Case 13 (new) is the Task's own
# scope item 3: a fake that honours the header contract faithfully but caps
# the actual page SIZE below what was requested — proven red against the
# pre-#343 code (see this Task's own report for the reproduction), green
# after, because the walk now trusts the header, never the batch length.
#
# Cases (one multi-page case per reader, unless noted):
#   1. milestone_list    — 150 milestones across two pages.
#   2. milestone_items   — 150 items on one milestone across two pages.
#   3. pipeline_jobs      — 150 jobs on one pipeline across two pages.
#   4. pipeline_jobs guard-exhaustion — 2500 jobs on a second pipeline
#      (more than the 20-page/100-per-page safety bound restPaginated
#      enforces): the tool call must come back as a REFUSAL naming the
#      exhausted bound, never a short jobs list silently capped at 2000.
#   5. pipeline_list      — 150 pipelines. UPDATED for #368 (previously
#      updated for #355, which reversed #330's own "always full pagination"
#      call once it was measured live as unusable output, ~101 KB for 375
#      real pipelines): the DEFAULT call now SUCCEEDS against a 150-row
#      fixture and returns exactly its bounded default window (perPage=20/
#      maxPages=1), never a throw — #355's own r2 reused restPaginated's own
#      bound for this path, which meant the bound was exhausted, and
#      therefore thrown, on every real-history default call; #368 fixed
#      that via restPaginated's own explicit `onExhaustion:'return'` opt-in
#      (gitlab.cjs), never a second hand-rolled loop. An explicit `maxPages`
#      still opts back into a real, bound-checked walk and reaches the true
#      end (page 2+ genuinely requested); an explicit `perPage` together
#      with a sufficient `maxPages` still bounds the per-request page SIZE
#      only, never a separate cap on the total. See
#      tests/mcp-gitlab-pipeline-list-bounds.test.sh for the dedicated #355/
#      #368 oracle (bounded-default design + work_item_list's own maxPages
#      pass-through).
#   6. variable_list      — 150 CI/CD variables across two pages.
#   7. work_item_list     — 150 issues across two pages (listIssues in
#      work-items.cjs: how a run computes its own frontier — a short read
#      here silently drops work items from a run's scope).
#   8. comments_list       — 150 notes on one Task across two pages
#      (listNotes in tools/lib/notes.cjs: how every report/park tool
#      locates its own note on a Task — a Task with a long conversation can
#      push the report note past a truncated boundary).
#   9. mr_list             — 150 merge requests across two pages, through
#      mr-support.cjs's fetchAllPages, now delegating onto restPaginated —
#      proves the consolidation did not just move the bug, it fixed it for
#      every caller of that shared function too.
#  10. labels_ensure       — 119 project labels (100 filler + the 19
#      mandatory names, spilled onto a second page) through labels.cjs's
#      fetchExistingLabelNames, now delegating onto restPaginated: every
#      mandatory label must be recognized as already-existing even though
#      most of them only appear on page 2, and none of the 19 is
#      (re-)created.
#  11. pipeline_list perPage/maxPages schema description (#330 rework r1;
#      UPDATED for #355) — `inputSchema.properties.perPage.description` must
#      no longer claim unconditional full pagination (that claim stopped
#      being true once #355 bounded the default), and
#      `inputSchema.properties.maxPages` must now exist at all — its absence
#      was #355's own defect #1: a guard-exhaustion refusal naming a
#      parameter no schema property exposed.
#  12. restPaginated guard-exhaustion, called DIRECTLY from gitlab.cjs
#      against a fake in-memory client (#330 rework r1) — decoupled from
#      case 4's pipeline_jobs tool-wrapper path, so this pins the shared
#      helper's own throw contract on its own.
#  13. restPaginated capped-page-size (#343), called DIRECTLY against a fake
#      in-memory client that reports the TRUTH via X-Next-Page on every page
#      but caps each page's own SIZE below the requested per_page — the
#      exact shape a length-comparison terminator cannot tell apart from a
#      genuinely last, merely-short, page. The walk must still reach every
#      row across every page.
#  14. restPaginated opts.onExhaustion:'return' (#368), called DIRECTLY
#      against the same capped-page-size fixture shape as case 13 — proves
#      the new non-throwing bounded-window mode shares that exact same
#      X-Next-Page termination rather than a second, hand-rolled
#      length-based loop (the defect class pipeline-list.cjs's own retired
#      `fetchWindow()` reintroduced), and that it resolves with a genuinely
#      partial accumulation — never throws — when its own maxPages bound is
#      exhausted before the true end.
#  15. release_list (#429)     — 150 Releases across two pages, the newest
#      list-shaped reader added to this server: proves it follows the SAME
#      convention every other reader above does (full pagination by
#      default, via restPaginated), rather than the single-unpaginated-page
#      shape #330 exists to catch.
#
# Usage: sh tests/mcp-gitlab-pagination.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCP-PAGE-1 (list readers return the whole collection)
#   MCP-PAGE-2 (the last page comes from X-Next-Page)
#   MCP-PAGE-3 (exhausting the bound is a refusal naming it)
#   MCPT-28 (the pipeline_list part: the default window and the explicit walk)

# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
TOOLS_DIR="$MCP_DIR/tools"

for f in milestone-list.cjs milestone-items.cjs pipeline-jobs.cjs pipeline-list.cjs \
  variable-list.cjs work-item-list.cjs comments-list.cjs mr-list.cjs labels-ensure.cjs release-list.cjs; do
  [ -f "$TOOLS_DIR/$f" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/$f" >&2; exit 1; }
done
[ -f "$MCP_DIR/gitlab.cjs" ] || { echo "ERROR: gitlab.cjs not found at $MCP_DIR/gitlab.cjs" >&2; exit 1; }
[ -f "$MCP_DIR/labels.cjs" ] || { echo "ERROR: labels.cjs not found at $MCP_DIR/labels.cjs" >&2; exit 1; }
[ -f "$MCP_DIR/work-items.cjs" ] || { echo "ERROR: work-items.cjs not found at $MCP_DIR/work-items.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-pagination-test.$$)"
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
const mcpDir = process.env.MCP_DIR;
const workDir = process.env.WORK_DIR;

const milestoneList = require(path.join(toolsDir, 'milestone-list.cjs'));
const milestoneItems = require(path.join(toolsDir, 'milestone-items.cjs'));
const pipelineJobs = require(path.join(toolsDir, 'pipeline-jobs.cjs'));
const pipelineList = require(path.join(toolsDir, 'pipeline-list.cjs'));
const variableList = require(path.join(toolsDir, 'variable-list.cjs'));
const workItemList = require(path.join(toolsDir, 'work-item-list.cjs'));
const commentsList = require(path.join(toolsDir, 'comments-list.cjs'));
const mrList = require(path.join(toolsDir, 'mr-list.cjs'));
const labelsEnsure = require(path.join(toolsDir, 'labels-ensure.cjs'));
const releaseList = require(path.join(toolsDir, 'release-list.cjs'));
const { MANDATORY_LABEL_NAMES } = require(path.join(mcpDir, 'labels.cjs'));
const { restPaginated, GitlabRequestError } = require(path.join(mcpDir, 'gitlab.cjs'));

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const TOKEN = 'test-stub-token-do-not-use-1234567890';
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), TOKEN + '\n', 'utf8');

let failCount = 0;
const failures = [];

function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}

function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

function payloadOf(res) {
  return JSON.parse(res.content[0].text);
}

// Everything below is served by ONE stub server. Each fixture builder makes
// a plain array; `servePaginated` genuinely slices it per page/per_page and
// the per-endpoint `requestedPages` log records every page number asked
// for, so a case can assert the SECOND page was actually requested — not
// merely that the final count happens to be right.

const PROJECT_ID = 1;

function range(n, build) {
  const out = [];
  for (let i = 0; i < n; i += 1) out.push(build(i));
  return out;
}

const milestones = range(150, (i) => ({
  id: 2000 + i,
  iid: i + 1,
  title: 'milestone-' + i,
  description: '',
  state: 'active',
  due_date: null,
  start_date: null,
  web_url: 'https://example.invalid/milestones/' + i,
}));

const MILESTONE_ITEMS_ID = 500;
const milestoneItemsFixture = range(150, (i) => ({
  iid: i + 1,
  title: 'item-' + i,
  state: 'opened',
  issue_type: 'issue',
  web_url: 'https://example.invalid/issues/' + i,
}));

const PIPELINE_JOBS_ID = 700;
const pipelineJobsFixture = range(150, (i) => ({
  id: 3000 + i,
  name: 'job-' + i,
  stage: 'test',
  status: 'success',
  duration: 10,
  web_url: 'https://example.invalid/jobs/' + i,
}));

// Guard-exhaustion fixture: 2500 jobs — more than restPaginated's own
// 20-page * 100-per-page (2000 row) safety bound, so every one of its 20
// pages comes back FULL (never < perPage) and the loop never finds its own
// early-return condition. The tool call must refuse, never hand back a
// silently capped 2000-row list.
const PIPELINE_JOBS_GUARD_ID = 701;
const pipelineJobsGuardFixture = range(2500, (i) => ({
  id: 9000 + i,
  name: 'guard-job-' + i,
  stage: 'test',
  status: 'success',
  duration: 1,
  web_url: 'https://example.invalid/guard-jobs/' + i,
}));

const pipelinesFixture = range(150, (i) => ({
  id: 4000 + i,
  source: 'push',
  status: 'success',
  ref: 'master',
  sha: 'deadbeef' + i,
  created_at: '2026-08-01T00:00:00.000Z',
  updated_at: '2026-08-01T00:00:00.000Z',
  web_url: 'https://example.invalid/pipelines/' + i,
}));

const variablesFixture = range(150, (i) => ({
  key: 'VAR_' + i,
  variable_type: 'env_var',
  protected: false,
  masked: false,
  raw: false,
  environment_scope: '*',
  description: null,
}));

const workItemsFixture = range(150, (i) => ({
  iid: i + 1,
  title: 'work-item-' + i,
  state: 'opened',
  issue_type: 'issue',
  labels: [],
  milestone: null,
}));

const NOTES_TASK_IID = 900;
const notesFixture = range(150, (i) => ({
  id: 5000 + i,
  body: 'note-' + i,
  created_at: '2026-08-01T00:00:00.000Z',
  author: { username: 'someone' },
}));

const mergeRequestsFixture = range(150, (i) => ({
  iid: i + 1,
  title: 'mr-' + i,
  state: 'opened',
  draft: false,
  source_branch: 'task/' + (i + 1) + '-x',
  target_branch: 'master',
  web_url: 'https://example.invalid/mr/' + i,
}));

// 100 filler labels (page 1) + the 19 mandatory names (spilled onto page 2)
// — proves fetchExistingLabelNames recognizes a mandatory name it only sees
// on a later page, not just the ones that happen to fit on the first one.
const fillerLabels = range(100, (i) => ({ name: 'filler-label-' + i, color: '#000000', description: '' }));
const mandatoryLabelObjs = MANDATORY_LABEL_NAMES.map((name) => ({ name, color: '#000000', description: '' }));
const labelsFixture = fillerLabels.concat(mandatoryLabelObjs);

// #429 — release_list, the newest list-shaped reader (GET .../releases).
const releasesFixture = range(150, (i) => ({
  tag_name: 'v0.0.' + (i + 1),
  name: 'v0.0.' + (i + 1),
  description: 'release notes ' + i,
  released_at: '2026-08-01T00:00:00.000Z',
  created_at: '2026-08-01T00:00:00.000Z',
}));

const requestedPages = {
  milestoneList: [],
  milestoneItems: [],
  pipelineJobs: [],
  pipelineList: [],
  variableList: [],
  workItemList: [],
  comments: [],
  mrList: [],
  labels: [],
  releaseList: [],
};

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, 'http://127.0.0.1');
  const pathname = urlObj.pathname;
  const method = req.method;

  function json(status, obj) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  }

  // TASK #343: emits the same pagination header set a real GitLab list
  // response carries (verified live: X-Per-Page/X-Total-Pages/X-Next-Page,
  // #339's own diagnosis) — computed genuinely from this fixture's own
  // length and the page/per_page actually requested, never hardcoded. This
  // is what restPaginated (gitlab.cjs) now reads to decide "last page";
  // omitting these, as this stub used to, would make it impossible for this
  // file to ever exercise the header-reading code path at all.
  function servePaginated(list, logKey) {
    const perPage = Number(urlObj.searchParams.get('per_page')) || 100;
    const page = Number(urlObj.searchParams.get('page')) || 1;
    if (logKey) requestedPages[logKey].push(page);
    const start = (page - 1) * perPage;
    const slice = list.slice(start, start + perPage);
    const totalPages = Math.max(1, Math.ceil(list.length / perPage));
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'X-Per-Page': String(perPage),
      'X-Page': String(page),
      'X-Total': String(list.length),
      'X-Total-Pages': String(totalPages),
      'X-Next-Page': page < totalPages ? String(page + 1) : '',
      'X-Prev-Page': page > 1 ? String(page - 1) : '',
    });
    res.end(JSON.stringify(slice));
  }

  if (method !== 'GET') return json(404, { message: 'stub only serves GET: ' + method + ' ' + pathname });

  const prefix = '/api/v4/projects/' + PROJECT_ID;

  if (pathname === prefix + '/milestones') return servePaginated(milestones, 'milestoneList');
  if (pathname === prefix + '/milestones/' + MILESTONE_ITEMS_ID + '/issues') {
    return servePaginated(milestoneItemsFixture, 'milestoneItems');
  }
  if (pathname === prefix + '/pipelines/' + PIPELINE_JOBS_ID + '/jobs') {
    return servePaginated(pipelineJobsFixture, 'pipelineJobs');
  }
  if (pathname === prefix + '/pipelines/' + PIPELINE_JOBS_GUARD_ID + '/jobs') {
    // No log needed: this endpoint exists only to prove the guard fires.
    return servePaginated(pipelineJobsGuardFixture, null);
  }
  if (pathname === prefix + '/pipelines') return servePaginated(pipelinesFixture, 'pipelineList');
  if (pathname === prefix + '/variables') return servePaginated(variablesFixture, 'variableList');
  if (pathname === prefix + '/issues/' + NOTES_TASK_IID + '/notes') return servePaginated(notesFixture, 'comments');
  if (pathname === prefix + '/issues') return servePaginated(workItemsFixture, 'workItemList');
  if (pathname === prefix + '/merge_requests') return servePaginated(mergeRequestsFixture, 'mrList');
  if (pathname === prefix + '/labels') return servePaginated(labelsFixture, 'labels');
  if (pathname === prefix + '/releases') return servePaginated(releasesFixture, 'releaseList');

  return json(404, { message: 'not found in stub: ' + method + ' ' + pathname });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function main() {
  const port = await listen();
  const host = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_HOST = host;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // MCP-PAGE-1: mr_list's page walk (mr-support.cjs) and the existing-label read (labels.cjs) delegate
  // to the one shared walker instead of carrying a page loop of their own.
  for (const rel of ['tools/lib/mr-support.cjs', 'labels.cjs']) {
    const src = fs.readFileSync(path.join(mcpDir, rel), 'utf8');
    assertTrue('delegates-to-restPaginated-' + rel, /restPaginated\(client,/.test(src),
      rel + ' does not call restPaginated(client, ...)');
    assertTrue('no-own-page-loop-' + rel, !/x-next-page/i.test(src) && !/\bpage\s*\+=\s*1\b|\bpage\+\+/.test(src),
      rel + ' carries its own page loop');
  }

  // =====================================================================
  // Case 1: milestone_list
  // =====================================================================
  {
    const res = await milestoneList.handler({});
    assertTrue('milestone-list-ok', res.isError === false, JSON.stringify(res));
    const payload = payloadOf(res);
    assertTrue('milestone-list-count', payload.milestones.length === 150, 'got ' + payload.milestones.length);
    assertTrue(
      'milestone-list-has-last',
      payload.milestones.some((m) => m.iid === 150),
      'milestone iid 150 (only reachable via page 2) is missing',
    );
    assertTrue(
      'milestone-list-page2-requested',
      requestedPages.milestoneList.includes(2),
      'stub never received page=2 (' + JSON.stringify(requestedPages.milestoneList) + ')',
    );
  }

  // =====================================================================
  // Case 2: milestone_items
  // =====================================================================
  {
    const res = await milestoneItems.handler({ milestoneId: MILESTONE_ITEMS_ID });
    assertTrue('milestone-items-ok', res.isError === false, JSON.stringify(res));
    const payload = payloadOf(res);
    assertTrue('milestone-items-count', payload.items.length === 150, 'got ' + payload.items.length);
    assertTrue(
      'milestone-items-has-last',
      payload.items.some((it) => it.iid === 150),
      'item iid 150 (only reachable via page 2) is missing',
    );
    assertTrue(
      'milestone-items-page2-requested',
      requestedPages.milestoneItems.includes(2),
      'stub never received page=2 (' + JSON.stringify(requestedPages.milestoneItems) + ')',
    );
  }

  // =====================================================================
  // Case 3: pipeline_jobs
  // =====================================================================
  {
    const res = await pipelineJobs.handler({ pipelineId: PIPELINE_JOBS_ID });
    assertTrue('pipeline-jobs-ok', res.isError === false, JSON.stringify(res));
    const payload = payloadOf(res);
    assertTrue('pipeline-jobs-count', payload.jobs.length === 150, 'got ' + payload.jobs.length);
    assertTrue(
      'pipeline-jobs-has-last',
      payload.jobs.some((j) => j.name === 'job-149'),
      'job-149 (only reachable via page 2) is missing',
    );
    assertTrue(
      'pipeline-jobs-page2-requested',
      requestedPages.pipelineJobs.includes(2),
      'stub never received page=2 (' + JSON.stringify(requestedPages.pipelineJobs) + ')',
    );
  }

  // =====================================================================
  // Case 4: pipeline_jobs guard-exhaustion — must REFUSE, never hand back a
  // silently capped list.
  // =====================================================================
  {
    const res = await pipelineJobs.handler({ pipelineId: PIPELINE_JOBS_GUARD_ID });
    assertTrue('pipeline-jobs-guard-refused', res.isError === true, JSON.stringify(res));
    const text = res.content[0].text;
    assertTrue(
      'pipeline-jobs-guard-message',
      /exhausted/i.test(text) && /20-page/i.test(text),
      'refusal message does not name the exhausted page-guard bound: ' + text,
    );
  }

  // =====================================================================
  // Case 5 (UPDATED for #368; previously updated for #355): pipeline_list's
  // default is a BOUNDED WINDOW (perPage=20/maxPages=1), never full
  // pagination and — since #368 — never a throw either: a 150-row fixture
  // exceeds that window, so the default call must SUCCEED and return
  // exactly the newest 20 rows, never a second page requested. #355's own
  // r2 code reused restPaginated's own bound for this path, so exhausting
  // it threw a guaranteed refusal on any real history; #368 replaced that
  // with a genuinely non-throwing window fetch (see
  // tests/mcp-gitlab-pipeline-list-bounds.test.sh for the dedicated oracle
  // proving this in detail). Raising `maxPages` explicitly opts back into a
  // real, bound-checked walk and reaches the true end. A separate explicit
  // `perPage` + sufficient `maxPages` still bounds the per-request page
  // SIZE only, never a second, independent cap on the total (#330's own
  // decision, preserved).
  // =====================================================================
  {
    const res = await pipelineList.handler({});
    assertTrue(
      'pipeline-list-default-window-succeeds',
      res.isError === false,
      'default call must return its bounded window, never throw, against a 150-row fixture: ' + JSON.stringify(res),
    );
    const payload = payloadOf(res);
    assertTrue(
      'pipeline-list-default-window-count',
      Array.isArray(payload.pipelines) && payload.pipelines.length === 20,
      'expected exactly the default window (20 rows), got ' + JSON.stringify(payload.pipelines && payload.pipelines.length),
    );
    assertTrue(
      'pipeline-list-default-window-no-second-page',
      !requestedPages.pipelineList.includes(2),
      'default call must not walk past its own window: stub received page=2 (' +
        JSON.stringify(requestedPages.pipelineList) + ')',
    );
  }
  {
    const res = await pipelineList.handler({ maxPages: 8 });
    assertTrue('pipeline-list-explicit-maxpages-ok', res.isError === false, JSON.stringify(res));
    const payload = payloadOf(res);
    assertTrue('pipeline-list-explicit-maxpages-count', payload.pipelines.length === 150, 'got ' + payload.pipelines.length);
    assertTrue(
      'pipeline-list-explicit-maxpages-page2-requested',
      requestedPages.pipelineList.includes(2),
      'stub never received page=2 (' + JSON.stringify(requestedPages.pipelineList) + ')',
    );
  }
  {
    const res = await pipelineList.handler({ perPage: 40, maxPages: 4 });
    assertTrue('pipeline-list-smallpage-ok', res.isError === false, JSON.stringify(res));
    const payload = payloadOf(res);
    assertTrue(
      'pipeline-list-smallpage-count',
      payload.pipelines.length === 150,
      'perPage must bound page SIZE, not total — got ' + payload.pipelines.length,
    );
    assertTrue(
      'pipeline-list-smallpage-page4-requested',
      requestedPages.pipelineList.includes(4),
      '150 rows at perPage=40 needs a 4th request — never saw one (' + JSON.stringify(requestedPages.pipelineList) + ')',
    );
  }

  // =====================================================================
  // Case 6: variable_list
  // =====================================================================
  {
    const res = await variableList.handler({});
    assertTrue('variable-list-ok', res.isError === false, JSON.stringify(res));
    const payload = payloadOf(res);
    assertTrue('variable-list-count', payload.variables.length === 150, 'got ' + payload.variables.length);
    assertTrue(
      'variable-list-has-last',
      payload.variables.some((v) => v.key === 'VAR_149'),
      'VAR_149 (only reachable via page 2) is missing',
    );
    assertTrue(
      'variable-list-page2-requested',
      requestedPages.variableList.includes(2),
      'stub never received page=2 (' + JSON.stringify(requestedPages.variableList) + ')',
    );
  }

  // =====================================================================
  // Case 7: work_item_list (listIssues) — load-bearing: a run's own
  // frontier computation.
  // =====================================================================
  {
    const res = await workItemList.handler({});
    assertTrue('work-item-list-ok', res.isError === false, JSON.stringify(res));
    const payload = payloadOf(res);
    assertTrue('work-item-list-count', payload.items.length === 150, 'got ' + payload.items.length);
    assertTrue(
      'work-item-list-has-last',
      payload.items.some((it) => it.iid === 150),
      'work item iid 150 (only reachable via page 2) is missing',
    );
    assertTrue(
      'work-item-list-page2-requested',
      requestedPages.workItemList.includes(2),
      'stub never received page=2 (' + JSON.stringify(requestedPages.workItemList) + ')',
    );
  }

  // =====================================================================
  // Case 8: comments_list (listNotes) — load-bearing: every report/park
  // tool's own note-lookup.
  // =====================================================================
  {
    const res = await commentsList.handler({ taskIid: NOTES_TASK_IID });
    assertTrue('comments-list-ok', res.isError === false, JSON.stringify(res));
    const payload = payloadOf(res);
    assertTrue('comments-list-count', payload.comments.length === 150, 'got ' + payload.comments.length);
    assertTrue(
      'comments-list-has-last',
      payload.comments.some((c) => c.body === 'note-149'),
      'note-149 (only reachable via page 2) is missing',
    );
    assertTrue(
      'comments-list-page2-requested',
      requestedPages.comments.includes(2),
      'stub never received page=2 (' + JSON.stringify(requestedPages.comments) + ')',
    );
  }

  // =====================================================================
  // Case 9: mr_list (fetchAllPages, now delegating to restPaginated)
  // =====================================================================
  {
    const res = await mrList.handler({});
    assertTrue('mr-list-ok', res.isError === false, JSON.stringify(res));
    const text = res.content[0].text;
    assertTrue('mr-list-count', /found 150 merge request\(s\)/.test(text), text);
    assertTrue(
      'mr-list-has-last',
      text.indexOf('"iid":150') !== -1,
      'mr iid 150 (only reachable via page 2) is missing from: ' + text,
    );
    assertTrue(
      'mr-list-page2-requested',
      requestedPages.mrList.includes(2),
      'stub never received page=2 (' + JSON.stringify(requestedPages.mrList) + ')',
    );
  }

  // =====================================================================
  // Case 10: labels_ensure (fetchExistingLabelNames, now delegating to
  // restPaginated) — every one of the 19 mandatory names must be found
  // already-existing even though most of them only appear on page 2.
  // =====================================================================
  {
    const res = await labelsEnsure.handler({});
    assertTrue('labels-ensure-ok', res.isError === false, JSON.stringify(res));
    const text = res.content[0].text;
    const jsonStart = text.indexOf('{');
    const report = JSON.parse(text.slice(jsonStart));
    assertTrue('labels-ensure-created-none', report.created.length === 0, 'unexpectedly (re-)created: ' + JSON.stringify(report.created));
    assertTrue(
      'labels-ensure-already-existed-count',
      report.alreadyExisted.length === MANDATORY_LABEL_NAMES.length,
      'expected all ' + MANDATORY_LABEL_NAMES.length + ' mandatory names already-existing, got ' +
        report.alreadyExisted.length + ': ' + JSON.stringify(report.alreadyExisted),
    );
    assertTrue(
      'labels-ensure-page2-requested',
      requestedPages.labels.includes(2),
      'stub never received page=2 (' + JSON.stringify(requestedPages.labels) + ')',
    );
  }

  // =====================================================================
  // Case 11 (UPDATED for #355): pipeline_list's `perPage`/`maxPages` schema
  // descriptions must disclose the ACTUAL current behavior (a bounded
  // default window), never the stale #330 "always paginates to the
  // complete set" wording, and `maxPages` must actually exist as a schema
  // property — its absence was #355's own defect #1.
  // =====================================================================
  {
    const desc = pipelineList.inputSchema.properties.perPage.description;
    assertTrue(
      'pipeline-list-perpage-desc-no-stale-cap-wording',
      typeof desc === 'string' && desc.indexOf('Page size (GitLab default/cap apply)') === -1,
      'perPage description still carries the pre-#330 wording that implies it caps the total: ' + JSON.stringify(desc),
    );
    assertTrue(
      'pipeline-list-perpage-desc-no-stale-always-complete-wording',
      typeof desc === 'string' && !/always paginates to the complete/i.test(desc),
      'perPage description still claims unconditional full pagination — no longer true after #355: ' + JSON.stringify(desc),
    );
    assertTrue(
      'pipeline-list-perpage-desc-discloses-bounded-default',
      typeof desc === 'string' && /page size/i.test(desc) && /defaults to 20/i.test(desc),
      'perPage description does not disclose its own bounded default: ' + JSON.stringify(desc),
    );
    const maxPagesProp = pipelineList.inputSchema.properties.maxPages;
    assertTrue(
      'pipeline-list-maxpages-schema-property-exists',
      maxPagesProp !== undefined && typeof maxPagesProp.description === 'string' && maxPagesProp.description.length > 0,
      'pipeline_list inputSchema has no maxPages property — restPaginated\'s own guard-exhaustion refusal ' +
        'names this parameter, so its absence is a dead end (#355 defect #1)',
    );
  }

  // =====================================================================
  // Case 12: restPaginated's own guard-exhaustion contract, called
  // DIRECTLY from gitlab.cjs against a fake client — decoupled from any
  // one tool's error-wrapping (#330 rework r1, per the Reviewer's Minor
  // finding: case 4 above pins pipeline_jobs's own asToolResult wrapping
  // too, not restPaginated's contract alone).
  // =====================================================================
  {
    let requestCount = 0;
    const fakeClient = {
      rest: async ({ query }) => {
        requestCount += 1;
        // Every page comes back FULL (length === per_page) so the loop
        // never finds its own early-return condition and must exhaust
        // maxPages — mirrors the HTTP-backed guard fixture above, but
        // with no server, no tool wrapper, nothing but restPaginated
        // itself and gitlab.cjs's own GitlabRequestError class. TASK #343:
        // restPaginated now decides "more pages" from X-Next-Page, never
        // from batch length, so this fake must say so explicitly on every
        // page (there is always a "next" one, by construction) or the walk
        // would fail-stop on a missing header instead of exercising the
        // guard this case actually targets.
        const perPage = query.per_page;
        const batch = [];
        for (let i = 0; i < perPage; i += 1) batch.push({ id: query.page * 100000 + i });
        return { json: batch, headers: { 'x-next-page': String(query.page + 1) } };
      },
    };

    let caught = null;
    try {
      await restPaginated(fakeClient, '/projects/1/fake-endpoint', {}, { perPage: 10, maxPages: 3 });
    } catch (err) {
      caught = err;
    }

    assertTrue('restpaginated-direct-throws', caught !== null, 'restPaginated resolved instead of throwing on guard exhaustion');
    assertTrue(
      'restpaginated-direct-error-type',
      caught instanceof GitlabRequestError,
      'restPaginated threw something other than GitlabRequestError: ' + (caught && caught.constructor && caught.constructor.name),
    );
    assertTrue(
      'restpaginated-direct-error-message',
      caught && /exhausted/i.test(caught.message) && /3-page/.test(caught.message),
      'restPaginated error message does not name the exhausted bound it was configured with: ' + (caught && caught.message),
    );
    assertTrue(
      'restpaginated-direct-request-count',
      requestCount === 3,
      'restPaginated should have made exactly maxPages (3) requests before refusing, made ' + requestCount,
    );
  }

  // =====================================================================
  // Case 13 (TASK #343): restPaginated must reach the true end of a list
  // even when the SERVER caps each page's own size below the requested
  // per_page — the exact shape the OLD length-comparison terminator
  // (`batch.length < perPage`) cannot tell apart from a genuinely last,
  // merely-short, page: it would stop after page 1 here, silently dropping
  // the rest. GitLab's own X-Next-Page header tells the truth on every page
  // regardless of how short the batch is, which is exactly what the new
  // implementation now trusts instead. Proven RED against the pre-#343
  // code (see this Task's own report for the reproduction run) and GREEN
  // here.
  // =====================================================================
  {
    const CAPPED_TOTAL = 12;
    const CAPPED_SERVER_CAP = 5; // the fake server's own real per-page ceiling — below the 10 this case requests
    let cappedRequestCount = 0;
    const cappedFakeClient = {
      rest: async ({ query }) => {
        cappedRequestCount += 1;
        const page = query.page;
        const start = (page - 1) * CAPPED_SERVER_CAP;
        const remaining = Math.max(CAPPED_TOTAL - start, 0);
        const batch = [];
        for (let i = 0; i < Math.min(CAPPED_SERVER_CAP, remaining); i += 1) batch.push({ id: start + i });
        const hasMore = start + batch.length < CAPPED_TOTAL;
        // Genuinely capped BELOW the requested per_page (10), but still
        // honest about whether more pages remain — the disagreement class
        // #343 exists to survive, never a malformed/silent response.
        return { json: batch, headers: { 'x-next-page': hasMore ? String(page + 1) : '' } };
      },
    };

    const cappedResult = await restPaginated(cappedFakeClient, '/projects/1/capped-endpoint', {}, { perPage: 10, maxPages: 20 });
    const expectedRequests = Math.ceil(CAPPED_TOTAL / CAPPED_SERVER_CAP);
    assertTrue(
      'restpaginated-capped-page-size-reaches-end',
      cappedResult.length === CAPPED_TOTAL,
      'requested per_page=10 but the server capped each page at ' + CAPPED_SERVER_CAP + ' rows — restPaginated ' +
        'must still walk to the real end (X-Next-Page), never stop on the first short page: got ' +
        cappedResult.length + ' of ' + CAPPED_TOTAL,
    );
    assertTrue(
      'restpaginated-capped-page-size-request-count',
      cappedRequestCount === expectedRequests,
      'expected ' + expectedRequests + ' requests to walk a ' + CAPPED_TOTAL + '-row list capped at ' +
        CAPPED_SERVER_CAP + ' rows/page, made ' + cappedRequestCount,
    );
    assertTrue(
      'restpaginated-capped-page-size-all-ids-present-in-order',
      cappedResult.every((item, idx) => item.id === idx),
      'result is missing or misordered ids: ' + JSON.stringify(cappedResult.map((i) => i.id)),
    );
  }

  // =====================================================================
  // Case 14 (#368): restPaginated's opts.onExhaustion:'return' mode — the
  // explicit, opt-in, non-throwing bounded-window mode pipeline_list's
  // default path now uses instead of a hand-duplicated second loop
  // (tools/pipeline-list.cjs's own `fetchWindow()` used to reimplement this
  // walk with `batch.length < perPage` as its stop condition — a
  // length-comparison inference #343 already retired everywhere else in
  // this codebase, and reintroduced here by that duplication). This case
  // reuses Case 13's own capped-page-size fixture (short pages that are
  // NOT actually last, verified only via X-Next-Page) to prove
  // `onExhaustion:'return'` shares the EXACT SAME header-based termination
  // as the default throwing mode — never a second, independently-wrong
  // termination signal. A regression back to length inference would stop
  // this walk after the very first short page and fail the count/order
  // assertions below.
  // =====================================================================
  {
    const RETURN_MODE_TOTAL = 12;
    const RETURN_MODE_SERVER_CAP = 5; // shorter than the 10 requested — mirrors Case 13's own fixture shape
    let returnModeRequestCount = 0;
    const returnModeFakeClient = {
      rest: async ({ query }) => {
        returnModeRequestCount += 1;
        const page = query.page;
        const start = (page - 1) * RETURN_MODE_SERVER_CAP;
        const remaining = Math.max(RETURN_MODE_TOTAL - start, 0);
        const batch = [];
        for (let i = 0; i < Math.min(RETURN_MODE_SERVER_CAP, remaining); i += 1) batch.push({ id: start + i });
        const hasMore = start + batch.length < RETURN_MODE_TOTAL;
        return { json: batch, headers: { 'x-next-page': hasMore ? String(page + 1) : '' } };
      },
    };

    // maxPages (20) is generous enough to reach the real end — this half
    // proves onExhaustion:'return' does NOT stop early on a short-but-not-
    // last page, the exact defect class a length-inference terminator
    // cannot avoid.
    const returnModeResult = await restPaginated(
      returnModeFakeClient,
      '/projects/1/return-mode-endpoint',
      {},
      { perPage: 10, maxPages: 20, onExhaustion: 'return' },
    );
    assertTrue(
      'restpaginated-return-mode-reaches-end-via-header-not-length',
      returnModeResult.length === RETURN_MODE_TOTAL,
      'onExhaustion:\'return\' must still walk to the real end via X-Next-Page, never stop on the first short ' +
        'page: got ' + returnModeResult.length + ' of ' + RETURN_MODE_TOTAL,
    );
    assertTrue(
      'restpaginated-return-mode-all-ids-present-in-order',
      returnModeResult.every((item, idx) => item.id === idx),
      'result is missing or misordered ids: ' + JSON.stringify(returnModeResult.map((i) => i.id)),
    );

    // maxPages (2) is too small to reach the real end — this half proves
    // onExhaustion:'return' resolves with the partial accumulation instead
    // of throwing, the one behavioural difference from the default mode.
    returnModeRequestCount = 0;
    const returnModePartial = await restPaginated(
      returnModeFakeClient,
      '/projects/1/return-mode-endpoint',
      {},
      { perPage: 10, maxPages: 2, onExhaustion: 'return' },
    );
    assertTrue(
      'restpaginated-return-mode-exhaustion-resolves-not-throws',
      Array.isArray(returnModePartial) && returnModePartial.length === RETURN_MODE_SERVER_CAP * 2,
      'onExhaustion:\'return\' must resolve with the accumulated rows on bound exhaustion, never throw: got ' +
        JSON.stringify(returnModePartial),
    );
    assertTrue(
      'restpaginated-return-mode-exhaustion-request-count',
      returnModeRequestCount === 2,
      'expected exactly maxPages (2) requests before returning the partial accumulation, made ' + returnModeRequestCount,
    );
  }

  // =====================================================================
  // Case 15 (#429): release_list
  // =====================================================================
  {
    const res = await releaseList.handler({});
    assertTrue('release-list-ok', res.isError === false, JSON.stringify(res));
    const payload = payloadOf(res);
    assertTrue('release-list-count', payload.releases.length === 150, 'got ' + payload.releases.length);
    assertTrue(
      'release-list-has-last',
      payload.releases.some((r) => r.tagName === 'v0.0.150'),
      'v0.0.150 (only reachable via page 2) is missing',
    );
    assertTrue(
      'release-list-page2-requested',
      requestedPages.releaseList.includes(2),
      'stub never received page=2 (' + JSON.stringify(requestedPages.releaseList) + ')',
    );
  }

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('\nERROR: ' + failCount + ' case(s) failed\n');
    process.exit(1);
  }
  caseGuard.reached();
  console.log(
    'OK: all mcp-gitlab-pagination.test.sh cases passed (milestone_list/milestone_items/pipeline_jobs/' +
      'pipeline_list/variable_list/work_item_list/comments_list/mr_list/labels_ensure/release_list each proven ' +
      'to walk to a real second page, a guard-exhaustion refusal for pipeline_jobs, pipeline_list\'s ' +
      'bounded-by-default window (#355/#368) returning rows instead of throwing while an explicit maxPages ' +
      'still reaches the true end, restPaginated\'s own guard-exhaustion contract pinned directly, ' +
      'restPaginated (#343) proven to walk to the real end of a list even when the server caps each page ' +
      'below the requested per_page, via GitLab\'s own X-Next-Page header rather than a page-length inference, ' +
      'and restPaginated\'s own opts.onExhaustion:\'return\' mode (#368) proven to share that identical ' +
      'header-based termination -- never a second, length-inferring loop -- while resolving instead of throwing ' +
      'on its own bound exhaustion)',
  );
}

main().catch((err) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + (err && err.stack ? err.stack : err) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" MCP_DIR="$MCP_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
