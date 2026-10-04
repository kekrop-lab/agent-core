#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TRDIR-2 - live mode refuses a foreign transcripts directory before listing any Task
# ---------------------------------------------------------------------------
# LIVE-mode oracle for tooling/backfill-dispatch-tokens.cjs's own
# PROJECT-DIRECTORY MEMBERSHIP CHECK (agent-core Task #605, Issue #595) --
# split from tests/backfill-dispatch-tokens.test.sh ON PURPOSE: that file's
# own header states, and its own suite proves, that EVERY case there runs
# the tool's OFFLINE mode only (--reports-file/--write-out), never LIVE
# (--host/--project/GITLAB_TOKEN) -- a genuine, deliberate invariant this
# file must not disturb by adding a LIVE case into it. This file is the
# LIVE-mode counterpart: a fake GitLab HTTP server (no real network, no real
# token) proving the new check actually gates backfill-dispatch-tokens.cjs's
# own real CLI entry point, not only tools/lib/transcripts-dir-project-
# check.cjs's own exported functions (already pinned directly in
# tests/mcp-gitlab-token-split-tools-cross-project.test.sh) or the identical
# wiring already proven end-to-end for its two sibling tools in
# tests/mcp-gitlab-restore-missing-dispatches.test.sh.
#
# Proves: a SINGLE --transcripts-dir whose own session carries genuine
# GitLab MCP tool_result evidence of a DIFFERENT project than --project is
# refused -- naming the offending directory -- BEFORE the tool ever lists a
# single Task from the fake server. The fake server's own route table below
# answers ONLY GET /projects/:id; if the check did not run first, the very
# next call the tool makes (listing Tasks) would hit a bare 404 instead of
# the check's own refusal, and this test's own request-log assertion would
# catch that as a distinct failure, not a coincidental pass.
#
# Deliberately at the repository ROOT, outside every vendored layer -- same
# placement rule as every sibling *.test.sh in this family (nothing here is
# added to .claude/instructions.yml, the drift manifest does not grow).
# Does NOT match the tests/mcp-gitlab-*.test.sh glob, so it needs its OWN
# named CI job (added in the same commit --
# .gitlab-ci.yml's "backfill-dispatch-tokens-live-project-check-test").
#
# Usage: sh tests/backfill-dispatch-tokens-live-project-check.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
SCRIPT="$REPO_ROOT/tooling/backfill-dispatch-tokens.cjs"

[ -f "$SCRIPT" ] || { echo "ERROR: script not found at $SCRIPT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/backfill-dispatch-tokens-live-project-check-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# A wholly-foreign local project directory: a genuine GitLab MCP tool_result
# (the standard MCP content-block shape, verified against real local
# transcripts by tools/lib/transcripts-dir-project-check.cjs's own header)
# naming a DIFFERENT project than the one --project will name below.
FOREIGN_DIR="$WORK_DIR/transcripts-foreign"
mkdir -p "$FOREIGN_DIR"
cat > "$FOREIGN_DIR/session-foreign.jsonl" <<'EOS'
{"parentUuid":"p0","isSidechain":false,"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_x","name":"mcp__mcp-gitlab-coder__mr_get","input":{}}]},"uuid":"u0","timestamp":"2026-09-11T08:59:59.000Z","sessionId":"session-foreign"}
{"parentUuid":"u0","isSidechain":false,"type":"user","message":{"role":"user","content":[{"tool_use_id":"toolu_x","type":"tool_result","content":[{"type":"text","text":"{\"id\":1,\"iid\":1,\"web_url\":\"http://127.0.0.1:1/kekrop-lab/other-project/-/merge_requests/1\"}"}]}]},"uuid":"u1","timestamp":"2026-09-11T09:00:00.000Z","sessionId":"session-foreign"}
EOS

cat > "$WORK_DIR/run.cjs" <<'EOF'
'use strict';
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const script = process.argv[2];
const foreignDir = process.argv[3];

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertEq(label, actual, expected) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) fail(label, 'expected ' + e + ', got ' + a);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

const PROJECT = 'kekrop-lab%2Ffake-project';
const TOKEN = 'fake-live-token-value';

function startFakeGitlab(state) {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, 'http://localhost');
      const send = (status, bodyObj) => {
        const text = JSON.stringify(bodyObj);
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(text);
      };
      state.requests.push(req.method + ' ' + url.pathname);
      if (req.headers['private-token'] !== TOKEN) {
        send(401, { message: 'fake 401: unexpected PRIVATE-TOKEN' });
        return;
      }
      const prefix = `/api/v4/projects/${PROJECT}`;
      if (url.pathname === prefix && req.method === 'GET') {
        send(200, { id: 3, path_with_namespace: 'kekrop-lab/fake-project', web_url: `http://${req.headers.host}/kekrop-lab/fake-project` });
        return;
      }
      // Deliberately NO other route: if the CLI ever reaches this fake
      // server for anything but GET /projects/:id, the new check did not
      // run first, and this run must surface that as a distinct failure
      // (the request-log assertion below), never a coincidental pass.
      send(404, { message: `no fake route for ${req.method} ${url.pathname}` });
    });
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ baseUrl: `http://127.0.0.1:${port}`, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

function runCli(args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], {
      cwd: path.resolve(path.dirname(script), '..'),
      env: Object.assign({}, process.env, { GITLAB_TOKEN: TOKEN }),
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

async function e2e() {
  const state = { requests: [] };
  const fake = await startFakeGitlab(state);

  const r = await runCli(['--host', fake.baseUrl, '--project', 'kekrop-lab/fake-project', '--transcripts-dir', foreignDir]);
  assertEq('live/foreign-dir-refused: CLI exits non-zero', r.status !== 0, true);
  assertTrue('live/foreign-dir-refused: stderr names the foreign directory', r.stderr.includes(foreignDir));
  assertTrue('live/foreign-dir-refused: stderr names the DIFFERENT project it found', r.stderr.includes('other-project'));
  assertTrue("live/foreign-dir-refused: stderr names --project's own identity", r.stderr.includes('fake-project'));
  assertEq(
    'live/foreign-dir-refused: the fake server never saw anything beyond GET /projects/:id',
    state.requests,
    [`GET /api/v4/projects/${PROJECT}`],
  );

  await fake.close();
}

e2e()
  .then(() => {
    if (failCount > 0) {
      process.stderr.write(failures.join('\n') + '\n');
      process.exit(1);
    }
    process.stdout.write('OK: backfill-dispatch-tokens.cjs LIVE mode refuses a wholly-foreign --transcripts-dir before ever listing a single Task from GitLab (agent-core Task #605)\n');
  })
  .catch((e) => {
    process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    process.exit(1);
  });
EOF

node "$WORK_DIR/run.cjs" "$SCRIPT" "$FOREIGN_DIR"
