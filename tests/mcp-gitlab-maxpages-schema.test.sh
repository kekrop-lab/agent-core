#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for #355 rework r1 — closing defect #2 of the Task's own finding:
# "a refusal must not name a parameter absent from the schema." The Task's
# scope item 3 sweep had already answered defect #1 (does this reader need a
# bounded DEFAULT?) correctly for seven readers built on gitlab.cjs's own
# restPaginated — milestone_list, milestone_items, pipeline_jobs,
# variable_list, label_events, comments_list (tools/lib/notes.cjs's
# listNotes), and mr_list — but never checked whether any of them could
# still hit restPaginated's own generic 20-page/100-per-page safety bound
# and get back a refusal instructing "raise maxPages explicitly" while its
# OWN inputSchema carried no such property at all: the identical dead end
# the Architect hit live on pipeline_list (#355's own origin). This file is
# the CLASS-level oracle #355's rework asked for — a per-tool spot check
# already missed this once; a single instance would risk missing it again.
#
# Deliberately at the repository ROOT, outside every vendored layer
# (core/, tooling/, stack/*) — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Runs
# against the WORKING TREE copy of tooling/mcp-gitlab/, not a vendored one.
# Picked up by the shared tests-core CI job with no further wiring
# (the `tests/mcp-gitlab-*.test.sh` glob).
#
# Self-contained: NO real network call and NO real GitLab token — ONE stub
# HTTP GitLab server (Node stdlib `http`, loopback, ephemeral port) serves a
# 2500-row fixture per reader (more than restPaginated's own 2000-row
# default safety bound: 20 pages * 100 rows), genuinely honouring
# page/per_page and emitting the real X-Next-Page pagination header set
# (#343) — never a single unpaginated array, and never a fake kinder than
# the server.
#
# TABLE-DRIVEN, one row per reader, run identically:
#   1. inputSchema.properties.maxPages must exist, with a non-empty
#      description — the lever the refusal names must be REAL.
#   2. The default call (no maxPages given) against the 2500-row fixture
#      must REFUSE (never silently return a capped 2000-row list), and the
#      refusal text must name "maxPages" — case-insensitive, matching
#      restPaginated's own wording — proving the message and the schema
#      property agree, not just that a refusal happened.
#   3. The SAME call with an explicit, sufficient `maxPages` must resolve,
#      genuinely walking every one of the 25 pages a 2500-row/100-per-page
#      fixture requires (the stub's own per-endpoint request-count log
#      proves the walk actually happened, not merely that the final count
#      looks right).
#
# Proven RED against the pre-#355-rework-r1 code for six of these seven
# rows (this Task's own report records the reproduction: each of those six
# tools' inputSchema carried no `maxPages` property at all before this
# rework, so step 1 above would have failed for every one of them, and step
# 2's "names maxPages" assertion would have failed too, since the property
# it names did not exist). pipeline_jobs is the seventh row, also fixed by
# this same rework.
#
# #429 adds an eighth row, release_list — the newest restPaginated-built
# reader, following the same maxPages convention from the start (never
# reproducing the dead end this file exists to catch).
#
# Usage: sh tests/mcp-gitlab-maxpages-schema.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCP-PAGE-4 (a refusal naming maxPages has the property in the reader schema)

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

for f in milestone-list.cjs milestone-items.cjs pipeline-jobs.cjs variable-list.cjs \
  label-events.cjs comments-list.cjs mr-list.cjs release-list.cjs; do
  [ -f "$TOOLS_DIR/$f" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/$f" >&2; exit 1; }
done
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-maxpages-schema-test.$$)"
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

const milestoneList = require(path.join(toolsDir, 'milestone-list.cjs'));
const milestoneItems = require(path.join(toolsDir, 'milestone-items.cjs'));
const pipelineJobs = require(path.join(toolsDir, 'pipeline-jobs.cjs'));
const variableList = require(path.join(toolsDir, 'variable-list.cjs'));
const labelEvents = require(path.join(toolsDir, 'label-events.cjs'));
const commentsList = require(path.join(toolsDir, 'comments-list.cjs'));
const mrList = require(path.join(toolsDir, 'mr-list.cjs'));
const releaseList = require(path.join(toolsDir, 'release-list.cjs'));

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

const PROJECT_ID = 1;
const ROW_COUNT = 2500; // > restPaginated's own 20-page * 100-per-page (2000 row) default safety bound
const MILESTONE_ID = 500;
const PIPELINE_ID = 700;
const LABEL_EVENTS_IID = 800;
const NOTES_TASK_IID = 900;

function range(n, build) {
  const out = [];
  for (let i = 0; i < n; i += 1) out.push(build(i));
  return out;
}

const requestedPages = {};

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, 'http://127.0.0.1');
  const pathname = urlObj.pathname;

  function json(status, obj) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
  }

  // Genuine pagination, real X-Next-Page header (#343) — never a fake
  // kinder than the server: the walk must trust the header, never a page's
  // own (possibly capped) length.
  function servePaginated(list, logKey) {
    const perPage = Number(urlObj.searchParams.get('per_page')) || 100;
    const page = Number(urlObj.searchParams.get('page')) || 1;
    requestedPages[logKey] = requestedPages[logKey] || [];
    requestedPages[logKey].push(page);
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

  if (req.method !== 'GET') return json(404, { message: 'stub only serves GET' });

  const prefix = '/api/v4/projects/' + PROJECT_ID;

  if (pathname === prefix + '/milestones') {
    return servePaginated(
      range(ROW_COUNT, (i) => ({
        id: 2000 + i, iid: i + 1, title: 'milestone-' + i, description: '', state: 'active',
        due_date: null, start_date: null, web_url: 'https://example.invalid/milestones/' + i,
      })),
      'milestoneList',
    );
  }
  if (pathname === prefix + '/milestones/' + MILESTONE_ID + '/issues') {
    return servePaginated(
      range(ROW_COUNT, (i) => ({
        iid: i + 1, title: 'item-' + i, state: 'opened', issue_type: 'issue',
        web_url: 'https://example.invalid/issues/' + i,
      })),
      'milestoneItems',
    );
  }
  if (pathname === prefix + '/pipelines/' + PIPELINE_ID + '/jobs') {
    return servePaginated(
      range(ROW_COUNT, (i) => ({
        id: 3000 + i, name: 'job-' + i, stage: 'test', status: 'success', duration: 1,
        web_url: 'https://example.invalid/jobs/' + i,
      })),
      'pipelineJobs',
    );
  }
  if (pathname === prefix + '/variables') {
    return servePaginated(
      range(ROW_COUNT, (i) => ({
        key: 'VAR_' + i, variable_type: 'env_var', protected: false, masked: false, raw: false,
        environment_scope: '*', description: null,
      })),
      'variableList',
    );
  }
  if (pathname === prefix + '/issues/' + LABEL_EVENTS_IID + '/resource_label_events') {
    return servePaginated(
      range(ROW_COUNT, (i) => ({ id: 6000 + i, action: 'add', label: { name: 'x' }, created_at: '2026-08-01T00:00:00.000Z', user: { id: 1 } })),
      'labelEvents',
    );
  }
  if (pathname === prefix + '/issues/' + NOTES_TASK_IID + '/notes') {
    return servePaginated(
      range(ROW_COUNT, (i) => ({ id: 5000 + i, body: 'note-' + i, created_at: '2026-08-01T00:00:00.000Z', author: { username: 'someone' } })),
      'comments',
    );
  }
  if (pathname === prefix + '/merge_requests') {
    return servePaginated(
      range(ROW_COUNT, (i) => ({
        iid: i + 1, title: 'mr-' + i, state: 'opened', draft: false,
        source_branch: 'task/' + (i + 1) + '-x', target_branch: 'master',
        web_url: 'https://example.invalid/mr/' + i,
      })),
      'mrList',
    );
  }
  if (pathname === prefix + '/releases') {
    return servePaginated(
      range(ROW_COUNT, (i) => ({
        tag_name: 'v0.0.' + (i + 1), name: 'v0.0.' + (i + 1), description: 'notes ' + i,
        released_at: '2026-08-01T00:00:00.000Z', created_at: '2026-08-01T00:00:00.000Z',
      })),
      'releaseList',
    );
  }

  return json(404, { message: 'not found in stub: ' + pathname });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

// Expected request count to walk ROW_COUNT rows at the default perPage=100.
const EXPECTED_FULL_WALK_PAGES = Math.ceil(ROW_COUNT / 100); // 25

// One table row per reader: name, tool module, required call args (no
// maxPages), the SAME args plus a sufficient explicit maxPages, the log key
// the stub records requests under, and a function pulling the row COUNT out
// of a successful result (each tool shapes its own payload differently).
function rows() {
  return [
    {
      label: 'milestone-list',
      tool: milestoneList,
      baseArgs: {},
      logKey: 'milestoneList',
      countOf: (res) => JSON.parse(res.content[0].text).milestones.length,
    },
    {
      label: 'milestone-items',
      tool: milestoneItems,
      baseArgs: { milestoneId: MILESTONE_ID },
      logKey: 'milestoneItems',
      countOf: (res) => JSON.parse(res.content[0].text).items.length,
    },
    {
      label: 'pipeline-jobs',
      tool: pipelineJobs,
      baseArgs: { pipelineId: PIPELINE_ID },
      logKey: 'pipelineJobs',
      countOf: (res) => JSON.parse(res.content[0].text).jobs.length,
    },
    {
      label: 'variable-list',
      tool: variableList,
      baseArgs: {},
      logKey: 'variableList',
      countOf: (res) => JSON.parse(res.content[0].text).variables.length,
    },
    {
      label: 'label-events',
      tool: labelEvents,
      baseArgs: { iid: LABEL_EVENTS_IID },
      logKey: 'labelEvents',
      countOf: (res) => JSON.parse(res.content[0].text).events.length,
    },
    {
      label: 'comments-list',
      tool: commentsList,
      baseArgs: { taskIid: NOTES_TASK_IID },
      logKey: 'comments',
      countOf: (res) => JSON.parse(res.content[0].text).comments.length,
    },
    {
      label: 'mr-list',
      tool: mrList,
      baseArgs: {},
      logKey: 'mrList',
      countOf: (res) => {
        const m = res.content[0].text.match(/found (\d+) merge request/);
        return m ? Number(m[1]) : -1;
      },
    },
    {
      label: 'release-list',
      tool: releaseList,
      baseArgs: {},
      logKey: 'releaseList',
      countOf: (res) => JSON.parse(res.content[0].text).releases.length,
    },
  ];
}

async function main() {
  const port = await listen();
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  for (const row of rows()) {
    // -------------------------------------------------------------------
    // Step 1: the lever the refusal is about to name must be REAL.
    // -------------------------------------------------------------------
    const maxPagesProp = row.tool.inputSchema.properties.maxPages;
    assertTrue(
      row.label + '-maxpages-schema-property-exists',
      maxPagesProp !== undefined && typeof maxPagesProp.description === 'string' && maxPagesProp.description.length > 0,
      row.label + '\'s own inputSchema has no maxPages property (or an empty description) — the exact dead ' +
        'end #355 rework r1 fixes',
    );

    // -------------------------------------------------------------------
    // Step 2: the default call against a 2500-row fixture must REFUSE
    // (never silently cap at 2000), and the refusal must name "maxPages".
    // -------------------------------------------------------------------
    const refused = await row.tool.handler(row.baseArgs);
    assertTrue(
      row.label + '-default-refuses',
      refused.isError === true,
      'default call against a ' + ROW_COUNT + '-row fixture must refuse (restPaginated\'s own generic ' +
        '2000-row safety bound), got: ' + JSON.stringify(refused),
    );
    const refusalText = refused.content[0].text;
    assertTrue(
      row.label + '-refusal-names-maxpages',
      /maxpages/i.test(refusalText),
      row.label + '\'s guard-exhaustion refusal does not name "maxPages": ' + refusalText,
    );

    // -------------------------------------------------------------------
    // Step 3: an explicit, sufficient maxPages must resolve it — reaching
    // every one of the EXPECTED_FULL_WALK_PAGES pages a 2500-row fixture
    // needs, proven by the stub's own per-endpoint request log, not merely
    // by the final count looking right.
    // -------------------------------------------------------------------
    requestedPages[row.logKey] = [];
    const resolved = await row.tool.handler(Object.assign({}, row.baseArgs, { maxPages: EXPECTED_FULL_WALK_PAGES + 5 }));
    assertTrue(
      row.label + '-explicit-maxpages-ok',
      resolved.isError === false,
      'explicit maxPages must resolve the guard-exhaustion refusal, got: ' + JSON.stringify(resolved),
    );
    const count = row.countOf(resolved);
    assertTrue(
      row.label + '-explicit-maxpages-full-count',
      count === ROW_COUNT,
      'expected all ' + ROW_COUNT + ' rows, got ' + count,
    );
    assertTrue(
      row.label + '-explicit-maxpages-full-walk',
      requestedPages[row.logKey].includes(EXPECTED_FULL_WALK_PAGES),
      'stub never received the final page (' + EXPECTED_FULL_WALK_PAGES + ') — got ' +
        JSON.stringify(requestedPages[row.logKey]),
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
    'OK: all mcp-gitlab-maxpages-schema.test.sh cases passed (milestone_list/milestone_items/pipeline_jobs/' +
      'variable_list/label_events/comments_list/mr_list/release_list each proven to expose a genuine ' +
      'maxPages inputSchema lever, refuse naming it against a 2500-row fixture that exhausts restPaginated\'s ' +
      'own default safety bound, and reach the true end of the list once that lever is raised explicitly)',
  );
}

main().catch((err) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + (err && err.stack ? err.stack : err) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
