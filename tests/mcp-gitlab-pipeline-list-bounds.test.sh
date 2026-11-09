#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for #355 and #368. #355: pipeline_list was unusable on a project
# with real history and had a self-defeating refusal message. Measured live
# against project 3: `{ref: "master", perPage: 5}` refused with "raise
# maxPages explicitly if that many rows is genuinely expected here" while
# `pipeline_list`'s own inputSchema carried NO `maxPages` property at all —
# a dead end with no way to act on the message (defect #1). `{ref: "master",
# perPage: 100}` instead returned 375 pipelines, ~101 KB on one line —
# unusable in an agent's context, because this tool always paginated to "the
# complete matching set" by default, and a project's pipeline history has no
# natural upper bound (defect #2).
#
# #355's own rework r2 fixed defect #2 by lowering the bound it passed to
# `restPaginated` for the default call too — which introduced a NEW defect,
# found live 2026-08-29 (#368): `restPaginated`'s own contract is "exhausting
# the bound THROWS, never returns a partial list" — right for a caller who
# explicitly asked to see further, but that guard fired on every default
# call anyway, since any real project's history is longer than a 20-row
# window. The documented "bounded window of the newest ~20" was never
# actually reachable; it was a guaranteed refusal. Case 1 below is this
# file's proof that the default call now genuinely returns rows instead
# (#368's own scope item 4), and Case 2 (renumbered from the old Case 1)
# keeps #355's original defect-#1 coverage: an EXPLICIT maxPages still
# carries restPaginated's real "throw rather than silently truncate"
# contract when even that explicit bound is exhausted.
#
# Also covers the #355 sweep's other finding: work_item_list's own
# `listIssues` (work-items.cjs) shares the same `restPaginated` guard, and
# its own inputSchema carried no `maxPages` either — same dead-end message
# shape, even though (unlike pipeline_list) its DEFAULT stays full
# pagination on purpose (its own completeness is load-bearing for a run's
# frontier computation — see work-items.cjs's own doc comment). Case 4 below
# pins that `maxPages` now passes through as an escape hatch without
# changing that default; #368 does not touch work_item_list at all.
#
# Deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — nothing here is added to .claude/instructions.yml and
# the drift manifest does not grow. Runs against the WORKING TREE copies of
# tooling/mcp-gitlab/tools/pipeline-list.cjs, tools/work-item-list.cjs and
# work-items.cjs, never a vendored one. Picked up by the shared
# tests-core CI job (#250) via its tests/mcp-gitlab-*.test.sh glob —
# this Task adds no CI job of its own and edits neither .gitlab-ci.yml nor
# .claude/project_params.md.
#
# Self-contained: NO real network call and NO real GitLab token — one stub
# HTTP GitLab server is started in-process (Node stdlib `http`, loopback,
# ephemeral port), same recipe as tests/mcp-gitlab-pagination.test.sh's own
# stub, including genuine "page"/"per_page" honouring and the real
# X-Next-Page pagination header set (#343) — a fake that omitted it could
# never exercise the header-reading termination this file must NOT weaken.
#
# Cases:
#   1. pipeline_list, default args (no maxPages given), against a fixture
#      bigger than the tool's own default window (perPage=20/maxPages=1):
#      must SUCCEED and return exactly the newest `perPage` rows — a
#      deliberate window cut, never a throw (#368) — and must never have
#      asked the stub for a second page (proving it is a bounded window, not
#      a walk to the true end in disguise).
#   2. pipeline_list, same fixture, with an EXPLICIT `maxPages` too small to
#      reach the true end: must REFUSE (restPaginated's own contract still
#      applies once the caller opts in by naming `maxPages` explicitly), and
#      the refusal text must name `maxPages` — a parameter this tool's
#      inputSchema genuinely exposes (asserted directly against
#      inputSchema.properties, not just the message text).
#   3. pipeline_list, same fixture, with `maxPages` raised explicitly far
#      enough: must succeed and reach the true end (a later page genuinely
#      requested via the real X-Next-Page header — #343's own termination
#      correctness is exercised, not bypassed, by this larger explicit
#      window).
#   4. work_item_list, default args, against a fixture LARGER than
#      restPaginated's own generic safety bound (more rows than 20 pages *
#      its own default perPage would hold): must refuse naming `maxPages`,
#      AND work_item_list's own inputSchema must expose that property — the
#      identical dead-end shape #355 found and fixed for pipeline_list.
#      Raising maxPages explicitly must then succeed, proving the escape
#      hatch genuinely works, not merely that the property exists.
#
# Usage: sh tests/mcp-gitlab-pipeline-list-bounds.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCPT-28 (pipeline_list default window and explicit maxPages)
#   MCPT-32 (work_item_list passes maxPages through)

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

[ -f "$TOOLS_DIR/pipeline-list.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/pipeline-list.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/work-item-list.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/work-item-list.cjs" >&2; exit 1; }
[ -f "$MCP_DIR/gitlab.cjs" ] || { echo "ERROR: gitlab.cjs not found at $MCP_DIR/gitlab.cjs" >&2; exit 1; }
[ -f "$MCP_DIR/work-items.cjs" ] || { echo "ERROR: work-items.cjs not found at $MCP_DIR/work-items.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-pipeline-list-bounds-test.$$)"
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

const pipelineList = require(path.join(toolsDir, 'pipeline-list.cjs'));
const workItemList = require(path.join(toolsDir, 'work-item-list.cjs'));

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

// Resilient on purpose: a case that expected success but got a refusal
// instead (the exact shape this file proves red against pre-#355 code) must
// surface as a recorded assertion FAILURE, never an uncaught exception that
// aborts the whole runner before every case gets to report.
function payloadOf(res) {
  try {
    return JSON.parse(res.content[0].text);
  } catch (err) {
    return {};
  }
}

const PROJECT_ID = 1;

function range(n, build) {
  const out = [];
  for (let i = 0; i < n; i += 1) out.push(build(i));
  return out;
}

// Bigger than pipeline_list's own bounded default window (perPage=20 *
// maxPages=1 = 20 rows), but well under restPaginated's generic 2000-row
// safety bound — proves the default REFUSAL is this tool's own deliberate
// design decision, not merely a re-run of the generic guard.
const PIPELINES_TOTAL = 60;
const pipelinesFixture = range(PIPELINES_TOTAL, (i) => ({
  id: 4000 + i,
  source: 'push',
  status: 'success',
  ref: 'master',
  sha: 'deadbeef' + i,
  created_at: '2026-08-01T00:00:00.000Z',
  updated_at: '2026-08-01T00:00:00.000Z',
  web_url: 'https://example.invalid/pipelines/' + i,
}));

// Bigger than restPaginated's own generic 20-page safety bound at its
// default 100-per-page (2000 rows) — the "more than the safety bound's
// worth of pages" fixture the Task's own scope item 4 asks for, applied to
// work_item_list (listIssues), the sweep's other finding.
const WORK_ITEMS_TOTAL = 2500;
const workItemsFixture = range(WORK_ITEMS_TOTAL, (i) => ({
  iid: i + 1,
  title: 'work-item-' + i,
  state: 'opened',
  issue_type: 'issue',
  labels: [],
  milestone: null,
}));

const requestedPages = { pipelineList: [], workItemList: [] };

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, 'http://127.0.0.1');
  const pathname = urlObj.pathname;
  const method = req.method;

  function json(status, obj) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  }

  // Same recipe as tests/mcp-gitlab-pagination.test.sh's own servePaginated:
  // genuinely slices per page/per_page and emits GitLab's real pagination
  // header set, computed from the fixture's own length — X-Next-Page is
  // what restPaginated (#343) actually reads to decide "more pages remain",
  // never a length comparison, so a fake that faked this would prove
  // nothing about the termination this file must not weaken.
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
  if (pathname === prefix + '/pipelines') return servePaginated(pipelinesFixture, 'pipelineList');
  if (pathname === prefix + '/issues') return servePaginated(workItemsFixture, 'workItemList');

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

  // =====================================================================
  // Case 1 (#368): pipeline_list, default args (NO maxPages given), against
  // a fixture (60 rows) bigger than the tool's own default window
  // (perPage=20/maxPages=1 = 20 rows). This is the RED case pre-#368: the
  // r2 code reused restPaginated's own bound for this path, so exhausting
  // it on ANY real history threw a guaranteed refusal — there was no
  // window, only a permanently unreachable one. The fix must return the
  // newest `perPage` rows instead, and must never have asked the stub for
  // a second page — a bounded window is a deliberate cut, not a walk that
  // merely stops early.
  // =====================================================================
  {
    const res = await pipelineList.handler({});
    assertTrue(
      'pipeline-list-default-window-succeeds',
      res.isError === false,
      'pipeline_list must return its default window, never throw, against a history longer than that window: ' +
        JSON.stringify(res),
    );
    const payload = payloadOf(res);
    const pipelines = Array.isArray(payload.pipelines) ? payload.pipelines : [];
    assertTrue(
      'pipeline-list-default-window-count',
      pipelines.length === 20,
      'expected exactly the default window (20 rows), got ' + pipelines.length,
    );
    assertTrue(
      'pipeline-list-default-window-no-second-page',
      !requestedPages.pipelineList.includes(2),
      'default call must not walk past its own window: stub received page=2: ' +
        JSON.stringify(requestedPages.pipelineList),
    );
  }

  // =====================================================================
  // Case 2 (#355's original coverage, renumbered): pipeline_list with an
  // EXPLICIT maxPages too small to reach the true end. Naming maxPages
  // explicitly opts back into restPaginated's own "throw rather than
  // silently truncate" contract (#368's own boundary: that contract is
  // untouched for a caller who actually asked for it) — the refusal must
  // still name a lever the schema genuinely exposes (defect #1 from #355).
  // =====================================================================
  {
    const res = await pipelineList.handler({ maxPages: 2 });
    assertTrue(
      'pipeline-list-explicit-maxpages-too-small-refuses',
      res.isError === true,
      'an explicit maxPages that still falls short of the true end must refuse, never silently truncate: ' +
        JSON.stringify(res),
    );
    const text = res.content[0].text;
    assertTrue('pipeline-list-refusal-names-maxpages', /maxpages/i.test(text), 'refusal does not name maxPages: ' + text);
    const maxPagesProp = pipelineList.inputSchema.properties.maxPages;
    assertTrue(
      'pipeline-list-maxpages-genuinely-in-schema',
      maxPagesProp !== undefined && typeof maxPagesProp.description === 'string' && maxPagesProp.description.length > 0,
      'refusal names maxPages but inputSchema.properties.maxPages is missing — the exact dead end #355 fixes',
    );
  }

  // =====================================================================
  // Case 3: pipeline_list, same fixture, maxPages raised explicitly far
  // enough — the escape hatch must genuinely work (not merely exist in the
  // schema text), and must reach the TRUE end via the real X-Next-Page
  // header (#343), never a page-length guess — proving the default window
  // does not weaken pagination correctness for a caller who opts out of it.
  // =====================================================================
  {
    const res = await pipelineList.handler({ maxPages: 4 });
    assertTrue('pipeline-list-explicit-maxpages-ok', res.isError === false, JSON.stringify(res));
    const payload = payloadOf(res);
    const pipelines = Array.isArray(payload.pipelines) ? payload.pipelines : [];
    assertTrue(
      'pipeline-list-explicit-maxpages-count',
      pipelines.length === PIPELINES_TOTAL,
      'got ' + pipelines.length + ' of ' + PIPELINES_TOTAL,
    );
    assertTrue(
      'pipeline-list-explicit-maxpages-page2-requested',
      requestedPages.pipelineList.includes(2),
      'stub never received page=2 — the walk must genuinely page past the default window, not just report a ' +
        'bigger single page: ' + JSON.stringify(requestedPages.pipelineList),
    );
  }

  // =====================================================================
  // Case 4: work_item_list (listIssues), default args, against a 2500-row
  // fixture — more than restPaginated's own generic 20-page/100-per-page
  // (2000-row) safety bound, the Task's own scope item 4 ("a fake serving
  // more than the safety bound's worth of pages"). Unlike pipeline_list,
  // work_item_list's DEFAULT stays full pagination on purpose (its own
  // completeness is load-bearing for a run's frontier computation) — this
  // case is not about changing that default, only about the same dead-end
  // refusal message #355's sweep found here too: before this fix,
  // work_item_list's own inputSchema carried no `maxPages` at all, so the
  // guard-exhaustion refusal named a parameter this tool gave no way to
  // supply. Raising maxPages explicitly must then genuinely succeed.
  // =====================================================================
  {
    const res = await workItemList.handler({});
    assertTrue(
      'work-item-list-guard-exhaustion-refuses',
      res.isError === true,
      'work_item_list must refuse when the generic safety bound is exhausted, never silently truncate: ' +
        JSON.stringify(res),
    );
    const text = res.content[0].text;
    assertTrue('work-item-list-refusal-names-maxpages', /maxpages/i.test(text), 'refusal does not name maxPages: ' + text);
    const maxPagesProp = workItemList.inputSchema.properties.maxPages;
    assertTrue(
      'work-item-list-maxpages-genuinely-in-schema',
      maxPagesProp !== undefined && typeof maxPagesProp.description === 'string' && maxPagesProp.description.length > 0,
      'refusal names maxPages but work_item_list\'s own inputSchema.properties.maxPages is missing — the same ' +
        'dead end #355 found and fixed for pipeline_list',
    );
  }
  {
    const res = await workItemList.handler({ maxPages: 26 });
    assertTrue('work-item-list-explicit-maxpages-ok', res.isError === false, JSON.stringify(res));
    const payload = payloadOf(res);
    const items = Array.isArray(payload.items) ? payload.items : [];
    assertTrue(
      'work-item-list-explicit-maxpages-count',
      items.length === WORK_ITEMS_TOTAL,
      'got ' + items.length + ' of ' + WORK_ITEMS_TOTAL,
    );
    assertTrue(
      'work-item-list-explicit-maxpages-page2-requested',
      requestedPages.workItemList.includes(2),
      'stub never received page=2: ' + JSON.stringify(requestedPages.workItemList),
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
    'OK: all mcp-gitlab-pipeline-list-bounds.test.sh cases passed (pipeline_list\'s default call now returns ' +
      'its bounded window of rows instead of throwing on a history longer than it (#368), an explicit maxPages ' +
      'still carries restPaginated\'s own throw-on-exhaustion contract and reaches the true end via the real ' +
      'X-Next-Page header when raised far enough, and work_item_list\'s own generic-safety-bound refusal still ' +
      'names and honours the same maxPages escape hatch without changing its own full-pagination default)',
  );
}

main().catch((err) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + (err && err.stack ? err.stack : err) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" MCP_DIR="$MCP_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
