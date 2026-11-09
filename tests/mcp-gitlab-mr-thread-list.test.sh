#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/tools/mr-thread-list.cjs ("mr_thread_list",
# #287, child of the mcp-gitlab server Issue #248): the read-only tool that
# returns every discussion thread on one MR — id, and per note the author,
# createdAt, body, resolvable/resolved flags, and diff position for a
# DiffNote. Same shape and spirit as tests/mcp-gitlab-mr.test.sh: deliberately
# at the repository ROOT, outside every vendored layer (core/, tooling/,
# stack/*) — nothing here is added to .claude/instructions.yml and the drift
# manifest does not grow. Runs against the WORKING TREE copy of
# tooling/mcp-gitlab/, not a vendored one. Picked up by the shared
# tests-core CI job (#250) with no further wiring — this Task adds no CI
# job and edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP GitLab server is started in-process (Node stdlib `http`, loopback,
# ephemeral port) and a throwaway PAT file is written into a scratch
# directory, exactly like tests/mcp-gitlab-mr.test.sh's own stub. Unlike that
# stub, THIS one genuinely honours "page"/"per_page" query params on the
# discussions GET — real pagination, not a single unpaginated array — since
# proving pagination actually happens is this Task's own gating requirement
# (#287's own scope line: "a single-page read would silently truncate a long
# review, this repository's own recurring failure shape").
#
# Cases:
#   1. Pagination: MR #500 is seeded with 150 discussions (more than one
#      GitLab page of 100) directly on the stub, never through mr_thread_create
#      (speed — this case is about fetchAllPages looping, not about creating
#      threads). mr_thread_list must return all 150, including the very last
#      one (id "d-149") — proof the SECOND page was actually fetched, not
#      just the first with a length that happens to look plausible.
#   2. Field round-trip: MR #501's one discussion carries two notes — one
#      resolvable/unresolved plain note, one resolved DiffNote reply with a
#      diff position. mr_thread_list must carry every one of author/
#      createdAt/body/resolvable/resolved through unchanged, and position
#      only for the DiffNote (null for the plain note).
#   3. mrIid validation: refuses a non-positive-integer mrIid without ever
#      reaching the stub.
#
# Usage: sh tests/mcp-gitlab-mr-thread-list.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-MR-2 — mr_thread_list returns every thread with notes and position
#   MCP-MR-3 — DiffNote position
# ---------------------------------------------------------------------------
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

[ -f "$TOOLS_DIR/mr-thread-list.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-thread-list.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/lib/mr-support.cjs" ] || { echo "ERROR: shared lib not found at $TOOLS_DIR/lib/mr-support.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-mr-thread-list-test.$$)"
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

const mrThreadList = require(path.join(toolsDir, 'mr-thread-list.cjs'));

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

// ---- stub GitLab server, with REAL pagination on the discussions GET ----
const PROJECT_ID = 1;
const PAGINATION_MR_IID = 500;
const FIELDS_MR_IID = 501;

const discussionsByMr = new Map(); // iid -> array of discussion objects (raw GitLab shape)

// Case 1 fixture: 150 discussions, one note each, ids "d-0".."d-149" in order.
const paginationDiscussions = [];
for (let i = 0; i < 150; i += 1) {
  paginationDiscussions.push({
    id: 'd-' + i,
    notes: [
      {
        id: i,
        body: 'Body of thread ' + i,
        type: null,
        resolvable: true,
        resolved: false,
        author: { username: 'kekrop-reviewer' },
        created_at: '2026-08-01T10:00:00.000Z',
      },
    ],
  });
}
discussionsByMr.set(PAGINATION_MR_IID, paginationDiscussions);

// Case 2 fixture: one discussion, two notes — a plain resolvable/unresolved
// first note, and a resolved DiffNote reply carrying a diff position.
discussionsByMr.set(FIELDS_MR_IID, [
  {
    id: 'disc-fields',
    notes: [
      {
        id: 1,
        body: 'First note: **[Severity: Major]** something is wrong here.',
        type: null,
        resolvable: true,
        resolved: false,
        author: { username: 'kekrop-reviewer' },
        created_at: '2026-08-01T11:00:00.000Z',
      },
      {
        id: 2,
        body: 'Second note: fixed, see commit abc123.',
        type: 'DiffNote',
        resolvable: true,
        resolved: true,
        author: { username: 'kekrop-coder' },
        created_at: '2026-08-01T12:00:00.000Z',
        position: { new_path: 'src/foo.js', new_line: 42, old_path: 'src/foo.js', old_line: null },
      },
    ],
  },
]);

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const pathname = urlObj.pathname;
    const method = req.method;
    const base = `/api/v4/projects/${PROJECT_ID}/merge_requests`;

    function json(status, obj) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    }

    const discussionsListMatch = pathname.match(new RegExp('^' + base + '/(\\d+)/discussions$'));
    if (discussionsListMatch && method === 'GET') {
      const iid = Number(discussionsListMatch[1]);
      const list = discussionsByMr.get(iid) || [];
      // REAL pagination: honour page/per_page exactly like fetchAllPages
      // sends them (per_page=100, page starting at 1) — a page beyond the
      // data returns an empty array, never an out-of-bounds error, matching
      // GitLab's own REST behaviour. TASK #343: fetchAllPages delegates onto
      // restPaginated, which now reads X-Next-Page rather than page length
      // to decide "last page" — this stub must emit that header honestly or
      // restPaginated fail-stops on the very first request.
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
      return res.end(JSON.stringify(slice));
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
  // Case 1: pagination — 150 discussions across two GitLab pages, all
  // returned, including the very last one.
  // =====================================================================
  const paginationRes = await mrThreadList.handler({ mrIid: PAGINATION_MR_IID });
  assertTrue('pagination-ok', paginationRes.isError === false, JSON.stringify(paginationRes));
  const paginationPayload = JSON.parse(paginationRes.content[0].text.split('\n')[1]);
  assertTrue(
    'pagination-count',
    paginationPayload.threads.length === 150,
    'expected 150 threads, got ' + paginationPayload.threads.length,
  );
  const paginationIds = paginationPayload.threads.map((t) => t.id);
  assertTrue('pagination-has-first', paginationIds.includes('d-0'), JSON.stringify(paginationIds.slice(0, 3)));
  assertTrue(
    'pagination-has-last-from-second-page',
    paginationIds.includes('d-149'),
    'the last discussion ("d-149", only reachable via the SECOND page) is missing — pagination did not run to completion: ' +
      JSON.stringify(paginationIds.slice(-3)),
  );

  // =====================================================================
  // Case 2: field round-trip — author, createdAt, body, resolvable,
  // resolved, and diff position, per note.
  // =====================================================================
  const fieldsRes = await mrThreadList.handler({ mrIid: FIELDS_MR_IID });
  assertTrue('fields-ok', fieldsRes.isError === false, JSON.stringify(fieldsRes));
  const fieldsPayload = JSON.parse(fieldsRes.content[0].text.split('\n')[1]);
  assertTrue('fields-thread-count', fieldsPayload.threads.length === 1, JSON.stringify(fieldsPayload));
  const thread = fieldsPayload.threads[0];
  assertTrue('fields-thread-id', thread.id === 'disc-fields', JSON.stringify(thread));
  assertTrue('fields-note-count', thread.notes.length === 2, JSON.stringify(thread));

  const firstNote = thread.notes[0];
  assertTrue('fields-first-author', firstNote.author === 'kekrop-reviewer', JSON.stringify(firstNote));
  assertTrue('fields-first-created-at', firstNote.createdAt === '2026-08-01T11:00:00.000Z', JSON.stringify(firstNote));
  assertTrue(
    'fields-first-body',
    firstNote.body === 'First note: **[Severity: Major]** something is wrong here.',
    JSON.stringify(firstNote),
  );
  assertTrue('fields-first-resolvable', firstNote.resolvable === true, JSON.stringify(firstNote));
  assertTrue('fields-first-resolved-false', firstNote.resolved === false, JSON.stringify(firstNote));
  assertTrue('fields-first-position-null', firstNote.position === null, JSON.stringify(firstNote));

  const secondNote = thread.notes[1];
  assertTrue('fields-second-author', secondNote.author === 'kekrop-coder', JSON.stringify(secondNote));
  assertTrue(
    'fields-second-body',
    secondNote.body === 'Second note: fixed, see commit abc123.',
    JSON.stringify(secondNote),
  );
  assertTrue('fields-second-resolvable', secondNote.resolvable === true, JSON.stringify(secondNote));
  assertTrue(
    'fields-second-resolved-true',
    secondNote.resolved === true,
    'the resolved:true flag on this note was dropped: ' + JSON.stringify(secondNote),
  );
  assertTrue(
    'fields-second-position',
    secondNote.position && secondNote.position.newPath === 'src/foo.js' && secondNote.position.newLine === 42,
    JSON.stringify(secondNote),
  );

  // =====================================================================
  // Case 3: mrIid validation — refused before ever reaching the stub.
  // =====================================================================
  const badIidRes = await mrThreadList.handler({ mrIid: 0 });
  assertTrue('bad-mriid-refused', badIidRes.isError === true, JSON.stringify(badIidRes));
  const missingIidRes = await mrThreadList.handler({});
  assertTrue('missing-mriid-refused', missingIidRes.isError === true, JSON.stringify(missingIidRes));

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('\nERROR: ' + failCount + ' case(s) failed\n');
    process.exit(1);
  }
  caseGuard.reached();
  console.log('OK: all mcp-gitlab-mr-thread-list.test.sh cases passed (pagination + field round-trip + mrIid validation)');
}

main().catch((err) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + (err && err.stack ? err.stack : err) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
