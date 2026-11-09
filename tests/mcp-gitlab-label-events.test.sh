#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/tools/label-events.cjs ("label_events") and
# its own pagination fix, tooling/mcp-gitlab/gitlab.cjs's `restPaginated`
# (#327). Deliberately at the repository ROOT, outside every vendored layer
# (core/, tooling/, stack/*) — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Runs
# against the WORKING TREE copy of tooling/mcp-gitlab/, not a vendored one.
# Picked up by the shared tests-core CI job (#250) with no further
# wiring — this Task adds no CI job and edits neither .gitlab-ci.yml nor
# .claude/project_params.md.
#
# Why this test exists (#327's own Task text): GitLab's REST list endpoints
# default to 20 rows per page and signal nothing when a response is only
# the first page of a longer list — the response is shaped exactly like a
# complete history, so a caller cannot tell it received part of one. This
# is not hypothetical: it degraded three execution reports in one milestone
# (#312, #321, #325), #321 and #325 both truncating at exactly 20 events
# after a single rework round. `label_events` must now return the COMPLETE
# feed, every time, regardless of how many pages GitLab holds it across.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP GitLab server is started in-process (Node stdlib `http`, loopback,
# ephemeral port) and a throwaway PAT file is written into a scratch
# directory, same shape as tests/mcp-gitlab-mr-thread-list.test.sh's own
# stub. The stub genuinely honours "page"/"per_page" query params (real
# pagination, not a single unpaginated array) AND records every page number
# it was asked for, so the pagination case can assert the SECOND page was
# actually requested — never just that the final count looks right, which
# would pass against a fake that hands back everything in one response and
# would prove nothing about pagination actually happening.
#
# Cases:
#   1. Pagination: Task #900 is seeded with 150 label events (more than one
#      GitLab page of restPaginated's own default perPage, 100) directly on
#      the stub. label_events must return all 150, including the very last
#      one (id 149, only reachable via the SECOND page) — AND the stub's
#      own recorded page log must show page 2 was actually requested, the
#      part a count-only assertion could never catch.
#   2. Field round-trip: Task #901 carries one event exercising every
#      mapped field (id, action, label, createdAt, userId) — including a
#      null-label event (GitLab's own shape for a deleted/anonymized label,
#      field-notes.md §1) to prove that mapping does not throw.
#   3. itemType dispatch: itemType "merge_request" reads
#      /merge_requests/:iid/resource_label_events, never the issues path —
#      proven by pointing the two itemTypes at the SAME iid with disjoint
#      fixtures and checking each returns only its own endpoint's data.
#   4. Validation: a non-positive-integer iid, and an unrecognized
#      itemType, are both refused without ever reaching the stub.
#
# Usage: sh tests/mcp-gitlab-label-events.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Docs facts this file checks, named by ID:
#   MCPT-14 (label_events returns the complete history across pages)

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

[ -f "$TOOLS_DIR/label-events.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/label-events.cjs" >&2; exit 1; }
[ -f "$MCP_DIR/gitlab.cjs" ] || { echo "ERROR: gitlab.cjs not found at $MCP_DIR/gitlab.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-label-events-test.$$)"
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

const labelEvents = require(path.join(toolsDir, 'label-events.cjs'));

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

// ---- stub GitLab server, with REAL pagination on the label-events GET ----
const PROJECT_ID = 1;
const PAGINATION_IID = 900;
const FIELDS_IID = 901;
const DISPATCH_IID = 902;

const issueEventsByIid = new Map();
const mrEventsByIid = new Map();

// Case 1 fixture: 150 label events, one action each, ids 0..149 in order —
// more than one GitLab page of restPaginated's own default perPage (100).
const paginationEvents = [];
for (let i = 0; i < 150; i += 1) {
  paginationEvents.push({
    id: i,
    action: i % 2 === 0 ? 'add' : 'remove',
    label: { name: 'status::impl' },
    created_at: '2026-08-01T10:00:00.000Z',
    user: { id: 42 },
  });
}
issueEventsByIid.set(PAGINATION_IID, paginationEvents);

// Case 2 fixture: one event exercising every mapped field, plus a second
// event with a null label (GitLab's own shape for a deleted/anonymized
// label — field-notes.md §1) to prove the mapping does not throw on it.
issueEventsByIid.set(FIELDS_IID, [
  {
    id: 501,
    action: 'add',
    label: { name: 'handoff::done' },
    created_at: '2026-08-02T09:30:00.000Z',
    user: { id: 7 },
  },
  {
    id: 502,
    action: 'remove',
    label: null,
    created_at: '2026-08-02T09:31:00.000Z',
    user: { id: 7 },
  },
]);

// Case 3 fixture: the SAME iid, disjoint data per surface — proves
// itemType actually selects the endpoint rather than always reading one.
issueEventsByIid.set(DISPATCH_IID, [{ id: 601, action: 'add', label: { name: 'issue-side' }, created_at: '2026-08-03T00:00:00.000Z', user: { id: 1 } }]);
mrEventsByIid.set(DISPATCH_IID, [{ id: 602, action: 'add', label: { name: 'mr-side' }, created_at: '2026-08-03T00:01:00.000Z', user: { id: 1 } }]);

// Records every page number requested against the pagination fixture's own
// endpoint — the part a count-only assertion could never catch.
const requestedPages = [];

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const pathname = urlObj.pathname;
    const method = req.method;

    function json(status, obj) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    }

    // TASK #343: gitlab.cjs's restPaginated now reads GitLab's own
    // X-Next-Page response header to decide "last page" (never the batch's
    // own length, which the server was never obligated to honour) — this
    // stub must emit that header honestly, computed from its own fixture
    // length and the page/per_page actually requested, or restPaginated
    // fail-stops on the very first request instead of walking to the end.
    function servePaginated(list) {
      const perPage = Number(urlObj.searchParams.get('per_page')) || 100;
      const page = Number(urlObj.searchParams.get('page')) || 1;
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

    const issueMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/issues/(\\d+)/resource_label_events$'));
    if (issueMatch && method === 'GET') {
      const iid = Number(issueMatch[1]);
      if (iid === PAGINATION_IID) requestedPages.push(Number(urlObj.searchParams.get('page')) || 1);
      return servePaginated(issueEventsByIid.get(iid) || []);
    }

    const mrMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/merge_requests/(\\d+)/resource_label_events$'));
    if (mrMatch && method === 'GET') {
      const iid = Number(mrMatch[1]);
      return servePaginated(mrEventsByIid.get(iid) || []);
    }

    json(404, { message: 'not found in stub: ' + method + ' ' + pathname });
  });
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
  // Case 1: pagination — 150 events across two GitLab pages, all returned,
  // AND the stub's own request log proves the second page was actually
  // requested (never just that the final count happens to be 150).
  // =====================================================================
  const paginationRes = await labelEvents.handler({ iid: PAGINATION_IID });
  assertTrue('pagination-ok', paginationRes.isError === false, JSON.stringify(paginationRes));
  const paginationPayload = JSON.parse(paginationRes.content[0].text);
  assertTrue(
    'pagination-count',
    paginationPayload.events.length === 150,
    'expected 150 events, got ' + paginationPayload.events.length,
  );
  const paginationIds = paginationPayload.events.map((e) => e.id);
  assertTrue('pagination-has-first', paginationIds.includes(0), JSON.stringify(paginationIds.slice(0, 3)));
  assertTrue(
    'pagination-has-last-from-second-page',
    paginationIds.includes(149),
    'the last event (id 149, only reachable via the SECOND page) is missing — pagination did not run to completion: ' +
      JSON.stringify(paginationIds.slice(-3)),
  );
  assertTrue(
    'pagination-second-page-actually-requested',
    requestedPages.includes(2),
    'the stub never received a page=2 request (' + JSON.stringify(requestedPages) + ') — a fake that hands back ' +
      'everything on page 1 would pass the count assertions above while proving nothing about pagination',
  );

  // =====================================================================
  // Case 2: field round-trip — id, action, label, createdAt, userId, and a
  // null label (deleted/anonymized) mapped without throwing.
  // =====================================================================
  const fieldsRes = await labelEvents.handler({ iid: FIELDS_IID });
  assertTrue('fields-ok', fieldsRes.isError === false, JSON.stringify(fieldsRes));
  const fieldsPayload = JSON.parse(fieldsRes.content[0].text);
  assertTrue('fields-count', fieldsPayload.events.length === 2, JSON.stringify(fieldsPayload));
  assertTrue('fields-itemType', fieldsPayload.itemType === 'issue', JSON.stringify(fieldsPayload));
  assertTrue('fields-iid', fieldsPayload.iid === FIELDS_IID, JSON.stringify(fieldsPayload));

  const first = fieldsPayload.events[0];
  assertTrue('fields-first-id', first.id === 501, JSON.stringify(first));
  assertTrue('fields-first-action', first.action === 'add', JSON.stringify(first));
  assertTrue('fields-first-label', first.label === 'handoff::done', JSON.stringify(first));
  assertTrue('fields-first-createdAt', first.createdAt === '2026-08-02T09:30:00.000Z', JSON.stringify(first));
  assertTrue('fields-first-userId', first.userId === 7, JSON.stringify(first));

  const second = fieldsPayload.events[1];
  assertTrue(
    'fields-second-null-label',
    second.label === undefined || second.label === null,
    'a deleted/anonymized label (field: null) must map to no label name, not throw: ' + JSON.stringify(second),
  );

  // =====================================================================
  // Case 3: itemType dispatch — "merge_request" reads the merge_requests
  // path, never the issues path, for the SAME iid.
  // =====================================================================
  const issueSideRes = await labelEvents.handler({ iid: DISPATCH_IID, itemType: 'issue' });
  const mrSideRes = await labelEvents.handler({ iid: DISPATCH_IID, itemType: 'merge_request' });
  assertTrue('dispatch-issue-ok', issueSideRes.isError === false, JSON.stringify(issueSideRes));
  assertTrue('dispatch-mr-ok', mrSideRes.isError === false, JSON.stringify(mrSideRes));
  const issueSidePayload = JSON.parse(issueSideRes.content[0].text);
  const mrSidePayload = JSON.parse(mrSideRes.content[0].text);
  assertTrue('dispatch-issue-label', issueSidePayload.events[0].label === 'issue-side', JSON.stringify(issueSidePayload));
  assertTrue('dispatch-mr-label', mrSidePayload.events[0].label === 'mr-side', JSON.stringify(mrSidePayload));

  // =====================================================================
  // Case 4: validation — refused before ever reaching the stub.
  // =====================================================================
  const badIidRes = await labelEvents.handler({ iid: 0 });
  assertTrue('bad-iid-refused', badIidRes.isError === true, JSON.stringify(badIidRes));
  const missingIidRes = await labelEvents.handler({});
  assertTrue('missing-iid-refused', missingIidRes.isError === true, JSON.stringify(missingIidRes));
  const badItemTypeRes = await labelEvents.handler({ iid: DISPATCH_IID, itemType: 'not-a-real-type' });
  assertTrue('bad-itemtype-refused', badItemTypeRes.isError === true, JSON.stringify(badItemTypeRes));

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('\nERROR: ' + failCount + ' case(s) failed\n');
    process.exit(1);
  }
  caseGuard.reached();
  console.log('OK: all mcp-gitlab-label-events.test.sh cases passed (pagination + field round-trip + itemType dispatch + validation)');
}

main().catch((err) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + (err && err.stack ? err.stack : err) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
