#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the mr_close tool (#415, the single Task of #406):
# tooling/mcp-gitlab/tools/mr-close.cjs. Same shape and spirit as
# tests/mcp-gitlab-merge.test.sh: deliberately at the repository ROOT,
# outside every vendored layer (core/, tooling/, stack/*) — nothing here is
# added to .claude/instructions.yml and the drift manifest does not grow.
# Runs against the WORKING TREE copy of tooling/mcp-gitlab/, not a vendored
# one. Picked up by the shared tests-core CI job (#250) via its own
# `tests/mcp-gitlab-*.test.sh` glob — this Task adds no CI job and edits
# neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP GitLab server is started in-process (Node stdlib `http`, loopback,
# ephemeral port) and a throwaway PAT file is written into a scratch
# directory, exactly like tests/mcp-gitlab-merge.test.sh's own stub.
#
# Cases (this Task's own spec: "all three paths" plus args validation and
# non-mutation of the two refusals):
#   1. args validation: mrIid omitted -> refused, rule "args"; nothing
#      fetched from the stub.
#   2. mr-state leg: MR already merged -> refused, rule "mr-state", message
#      names "already merged" specifically (not a generic "not open").
#   3. mr-state leg: MR already closed -> refused, rule "mr-state", message
#      names "already closed" specifically — a DIFFERENT message from case
#      2, not the same generic text.
#   4. Both refusals above are proven NON-MUTATING: the stub's content-update
#      PUT (the only mutating endpoint this tool ever calls) was never hit
#      for either mrIid, and the stub's own state is unchanged.
#   5. Successful close: MR currently open -> succeeds, exactly one PUT
#      with state_event:"close" lands on the stub, the stub's state flips
#      to "closed", and the tool's own result names the source branch it
#      did NOT delete.
#
# Usage: sh tests/mcp-gitlab-mr-close.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-MR-18 — mr_close closes an MR in one request and never reopens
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

[ -f "$TOOLS_DIR/mr-close.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-close.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-mr-close-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Written via a single-quoted heredoc so the shell performs NO expansion at
# all on the Node source below (the python-c-backtick hint's "a python -c inside
# double quotes lets the shell eat backtick syntax" trap, sidestepped the
# same way every other tests/mcp-gitlab-*.test.sh runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const mrClose = require(path.join(toolsDir, 'mr-close.cjs'));

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const TOKEN = 'test-stub-token-do-not-use-1234567890';
// A real policy.cjs ROLES value — mr_close is Architect-only (this module's
// own header) and, like every tool since #258, resolves role/host/
// projectId/secretsDir from the session's own environment (../context.cjs),
// never a "tools/call" argument.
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

// ---- stub GitLab server -------------------------------------------------
const PROJECT_ID = 1;

const mrs = new Map(); // iid -> mr object
const putCalledByMr = new Map(); // iid -> count of PUT calls

function baseMr(iid, overrides) {
  const mr = Object.assign(
    {
      id: iid,
      iid,
      title: 'Add mr_close tool',
      description: 'Part of the mcp-gitlab MR-lifecycle family.',
      state: 'opened',
      source_branch: 'task/415-mr-close-tool-' + iid,
      labels: [],
    },
    overrides || {},
  );
  mrs.set(iid, mr);
  putCalledByMr.set(iid, 0);
  return mr;
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    let parsed = {};
    try {
      parsed = bodyText ? JSON.parse(bodyText) : {};
    } catch (e) {
      parsed = {};
    }
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const pathname = urlObj.pathname;
    const method = req.method;
    const base = `/api/v4/projects/${PROJECT_ID}/merge_requests`;

    function json(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(obj));
    }

    const mrMatch = pathname.match(new RegExp('^' + base + '/(\\d+)$'));
    if (mrMatch) {
      const iid = Number(mrMatch[1]);
      const mr = mrs.get(iid);
      if (!mr) return json(404, { message: 'not found in stub' });
      if (method === 'GET') return json(200, mr);
      if (method === 'PUT') {
        putCalledByMr.set(iid, (putCalledByMr.get(iid) || 0) + 1);
        if (parsed.state_event === 'close') {
          mr.state = 'closed';
        }
        return json(200, mr);
      }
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
  // Connection facts go through the environment (../context.cjs), never a
  // "tools/call" argument (#258).
  process.env.MCP_GITLAB_HOST = host;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // =====================================================================
  // Case 1: args validation — mrIid omitted entirely.
  // =====================================================================
  const argsRes = await mrClose.handler({});
  assertTrue('args-refused', argsRes.isError === true, JSON.stringify(argsRes));
  assertTrue('args-names-rule', /\(args\)/.test(argsRes.content[0].text), argsRes.content[0].text);

  // =====================================================================
  // Case 2: mr-state leg — MR already merged. Message must name "already
  // merged" specifically, not a generic "not open".
  // =====================================================================
  baseMr(2, { state: 'merged' });
  const mergedRes = await mrClose.handler({ mrIid: 2 });
  assertTrue('merged-refused', mergedRes.isError === true, JSON.stringify(mergedRes));
  assertTrue('merged-names-rule', /\(mr-state\)/.test(mergedRes.content[0].text), mergedRes.content[0].text);
  assertTrue('merged-names-merged', /already merged/.test(mergedRes.content[0].text), mergedRes.content[0].text);

  // =====================================================================
  // Case 3: mr-state leg — MR already closed. Message must name "already
  // closed" specifically — a DIFFERENT message from case 2.
  // =====================================================================
  baseMr(3, { state: 'closed' });
  const closedRes = await mrClose.handler({ mrIid: 3 });
  assertTrue('closed-refused', closedRes.isError === true, JSON.stringify(closedRes));
  assertTrue('closed-names-rule', /\(mr-state\)/.test(closedRes.content[0].text), closedRes.content[0].text);
  assertTrue('closed-names-closed', /already closed/.test(closedRes.content[0].text), closedRes.content[0].text);
  assertTrue(
    'closed-message-distinct-from-merged',
    closedRes.content[0].text !== mergedRes.content[0].text,
    'the two refusal messages must be distinct: ' + closedRes.content[0].text + ' vs ' + mergedRes.content[0].text,
  );

  // =====================================================================
  // Case 4: both refusals above are non-mutating.
  // =====================================================================
  for (const iid of [2, 3]) {
    assertTrue('non-mutating-put-' + iid, (putCalledByMr.get(iid) || 0) === 0, 'content-update PUT was called for a refused mrIid=' + iid);
  }
  assertTrue('merged-state-unchanged', mrs.get(2).state === 'merged', 'stub state for mrIid=2 changed: ' + mrs.get(2).state);
  assertTrue('closed-state-unchanged', mrs.get(3).state === 'closed', 'stub state for mrIid=3 changed: ' + mrs.get(3).state);

  // =====================================================================
  // Case 5: successful close — MR currently open.
  // =====================================================================
  baseMr(5, { source_branch: 'task/415-mr-close-tool' });
  const openRes = await mrClose.handler({ mrIid: 5 });
  assertTrue('open-ok', openRes.isError === false, JSON.stringify(openRes));
  assertTrue('open-put-called-once', putCalledByMr.get(5) === 1, 'PUT call count: ' + putCalledByMr.get(5));
  assertTrue('open-stub-state-closed', mrs.get(5).state === 'closed', 'stub state after close: ' + mrs.get(5).state);
  assertTrue('open-names-branch', /task\/415-mr-close-tool/.test(openRes.content[0].text), openRes.content[0].text);
  assertTrue('open-names-not-deleted', /NOT deleted/.test(openRes.content[0].text), openRes.content[0].text);

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-mr-close.test.sh cases passed (args validation, mr-state leg refuses on an already-merged ' +
      'MR and an already-closed MR with two DISTINCT messages, both refusals proven non-mutating, and the ' +
      'successful close path closes in one PUT and names the source branch it did NOT delete)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
