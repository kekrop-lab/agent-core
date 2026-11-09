#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/tools/release-get.cjs and release-list.cjs
# (#429, child of the #426 audit): Release objects could be created/edited/
# deleted but never READ — this closes that gap. Same shape and spirit as
# tests/mcp-gitlab-project-settings.test.sh: deliberately at the repository
# ROOT, outside every vendored layer (core/, tooling/, stack/*) — nothing
# here is added to .claude/instructions.yml and the drift manifest does not
# grow. Runs against the WORKING TREE copies of both tool modules, never a
# vendored one.
#
# Self-contained: NO real network call and NO real GitLab token — the whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), using Node's stdlib `http` module, and a
# throwaway PAT file written into a scratch directory (the exact recipe
# tests/mcp-gitlab-client.test.sh already established). Each tool module is
# `require()`d and its `handler(args)` invoked directly — never through the
# JSON-RPC transport (server.cjs's own oracle already covers that layer).
#
# Picked up by the shared tests-core CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this Task adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Cases (#429's own "Done when" line: "the no-Release-for-this-tag refusal
# has oracle coverage, distinct from an empty-description result"):
#   1. release_get happy path: an existing Release with a non-empty
#      description comes back with the documented field set/values.
#   2. release_get on a tag with an Release whose "description" is the EMPTY
#      STRING: returns normally (isError:false), description === "" — proven
#      DISTINCT from case 3 below, never collapsed into the same refusal.
#   3. release_get on a tag with NO Release at all: refused, naming the tag,
#      with no payload shaped like a Release at all — the deliberate mirror
#      of case 2, proving an absent Release and an empty description are two
#      different facts.
#   4. release_get requires a non-empty "tagName" — refused before any
#      network call.
#   5. release_list happy path: every Release this stub holds comes back,
#      shaped the same way release_get shapes a single one.
#   6. Exactly one GET request per call above — no mutation of any kind.
#
# Usage: sh tests/mcp-gitlab-release-get.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REL-7 — release_get keeps an absent Release distinct from an empty description
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-release-get-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Written via a single-quoted heredoc so the shell performs NO expansion at
# all on the Node source below (the python-c-backtick hint's "a python -c inside
# double quotes lets the shell eat backtick syntax" trap, sidestepped the
# same way tests/mcp-gitlab-client.test.sh's own runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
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

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

// ---- stub server state ----------------------------------------------------
const requestLog = []; // { method, path }

// Two fixture Releases: one with a real description, one whose description
// is deliberately the empty string — case 2/3's own distinction needs a
// REAL Release object to compare the "no Release at all" refusal against,
// not merely an absent map entry with no positive control.
const RELEASES = new Map([
  ['v1.2.3', {
    tag_name: 'v1.2.3',
    name: 'v1.2.3',
    description: 'Release notes body for v1.2.3.',
    released_at: '2026-08-01T00:00:00.000Z',
    created_at: '2026-08-01T00:00:00.000Z',
  }],
  ['v9.9.9-empty-notes', {
    tag_name: 'v9.9.9-empty-notes',
    name: 'v9.9.9-empty-notes',
    description: '',
    released_at: '2026-08-02T00:00:00.000Z',
    created_at: '2026-08-02T00:00:00.000Z',
  }],
]);

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;
    requestLog.push({ method: req.method, path: p });

    const send = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'GET' && p === '/api/v4/projects/1/releases') {
      // restPaginated (gitlab.cjs, #343) decides "last page" from GitLab's
      // own X-Next-Page response header, never from batch length — an empty
      // string means "no further page", the same shape a real GitLab
      // response carries on its final page. This fixture is small enough to
      // always be the final (and only) page.
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'X-Next-Page': '' });
      return res.end(JSON.stringify(Array.from(RELEASES.values())));
    }
    const single = p.match(/^\/api\/v4\/projects\/1\/releases\/([^/]+)$/);
    if (req.method === 'GET' && single) {
      const rec = RELEASES.get(decodeURIComponent(single[1]));
      if (!rec) return send(404, { message: '404 Release Not Found' });
      return send(200, rec);
    }

    return send(404, { message: 'not found in stub: ' + req.method + ' ' + p });
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function main() {
  const port = await listen();

  const secretsDir = path.join(workDir, 'secrets');
  fs.mkdirSync(secretsDir, { recursive: true });
  // release_get/release_list are READ (#429), reachable by every role — the
  // fixture uses "coder" throughout, proving no Architect-only floor applies.
  fs.writeFileSync(path.join(secretsDir, 'coder.pat'), 'test-stub-token-1234567890\n', 'utf8');

  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'coder';
  process.env.MCP_GITLAB_PROJECT_ID = '1';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  const releaseGet = loadTool('release-get.cjs');
  const releaseList = loadTool('release-list.cjs');

  // ---- schema sanity ------------------------------------------------------
  assertTrue('release-get-tool-name', releaseGet.name === 'release_get', 'unexpected tool name: ' + releaseGet.name);
  assertTrue('release-list-tool-name', releaseList.name === 'release_list', 'unexpected tool name: ' + releaseList.name);

  // =====================================================================
  // Case 1: release_get happy path — non-empty description.
  // =====================================================================
  {
    const before = requestLog.length;
    const res = await releaseGet.handler({ tagName: 'v1.2.3' });
    assertTrue('get-happy-not-error', res.isError === false, 'expected isError:false, got: ' + JSON.stringify(res));
    const parsed = JSON.parse(res.content[0].text);
    assertTrue('get-happy-tagname', parsed.tagName === 'v1.2.3', 'tagName mismatch: ' + JSON.stringify(parsed));
    assertTrue('get-happy-description', parsed.description === 'Release notes body for v1.2.3.', 'description mismatch: ' + JSON.stringify(parsed));
    assertTrue('get-happy-released-at', parsed.releasedAt === '2026-08-01T00:00:00.000Z', 'releasedAt mismatch: ' + JSON.stringify(parsed));
    assertTrue('get-happy-one-get', requestLog.length === before + 1 && requestLog[before].method === 'GET', 'expected exactly one GET, got: ' + JSON.stringify(requestLog.slice(before)));
  }

  // =====================================================================
  // Case 2: release_get on a Release whose description IS the empty string
  // — must succeed, description === "", never confused with "no Release".
  // =====================================================================
  {
    const res = await releaseGet.handler({ tagName: 'v9.9.9-empty-notes' });
    assertTrue('get-empty-description-not-error', res.isError === false, 'an EXISTING Release with an empty description must not be refused: ' + JSON.stringify(res));
    const parsed = JSON.parse(res.content[0].text);
    assertTrue('get-empty-description-value', parsed.description === '', 'expected description === "" (present, empty), got: ' + JSON.stringify(parsed));
    assertTrue('get-empty-description-tagname', parsed.tagName === 'v9.9.9-empty-notes', 'tagName mismatch: ' + JSON.stringify(parsed));
  }

  // =====================================================================
  // Case 3: release_get on a tag with NO Release at all — refused, naming
  // the tag. Distinct outcome from case 2: isError:true here, isError:false
  // there, even though both concern a Release with "nothing" in its notes.
  // =====================================================================
  {
    const res = await releaseGet.handler({ tagName: 'v0.0.1-no-release' });
    assertTrue('get-absent-release-is-error', res.isError === true, 'expected a refusal for a tag with no Release, got: ' + JSON.stringify(res));
    assertTrue('get-absent-release-names-tag', res.content[0].text.indexOf('v0.0.1-no-release') !== -1, 'refusal did not name the tag: ' + res.content[0].text);
    assertTrue(
      'get-absent-release-distinct-from-empty-description',
      res.content[0].text.indexOf('"description"') === -1,
      'a no-Release refusal must never carry a "description" field, or it would be indistinguishable from case 2\'s payload: ' + res.content[0].text,
    );
  }

  // =====================================================================
  // Case 4: release_get requires a non-empty tagName, refused before any
  // network call.
  // =====================================================================
  {
    const before = requestLog.length;
    const res = await releaseGet.handler({ tagName: '' });
    assertTrue('get-empty-tagname-refused', res.isError === true, 'expected a refusal for an empty tagName, got: ' + JSON.stringify(res));
    assertTrue('get-empty-tagname-no-network', requestLog.length === before, 'an empty tagName should refuse before any network call, but a request was made');
  }

  // =====================================================================
  // Case 5: release_list happy path — every Release the stub holds comes
  // back, same shape as release_get's own single-Release payload.
  // =====================================================================
  {
    const res = await releaseList.handler({});
    assertTrue('list-happy-not-error', res.isError === false, 'expected isError:false, got: ' + JSON.stringify(res));
    const parsed = JSON.parse(res.content[0].text);
    assertTrue('list-happy-count', Array.isArray(parsed.releases) && parsed.releases.length === 2, 'expected 2 releases, got: ' + JSON.stringify(parsed));
    const byTag = {};
    parsed.releases.forEach((r) => { byTag[r.tagName] = r; });
    assertTrue('list-happy-has-v123', byTag['v1.2.3'] && byTag['v1.2.3'].description === 'Release notes body for v1.2.3.', 'v1.2.3 missing or wrong shape: ' + JSON.stringify(parsed));
    assertTrue('list-happy-has-empty-notes', byTag['v9.9.9-empty-notes'] && byTag['v9.9.9-empty-notes'].description === '', 'v9.9.9-empty-notes missing or wrong shape: ' + JSON.stringify(parsed));
  }

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-release-get.test.sh cases passed (release_get happy path, release_get on an existing ' +
      'Release with an empty description proven DISTINCT from a Release that does not exist at all, empty-' +
      'tagName refused with no network call, release_list happy path)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
