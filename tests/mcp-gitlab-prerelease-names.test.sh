#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-REL-1 — tag_create accepts a final or a release-candidate tag
# ---------------------------------------------------------------------------
# Oracle for agent-core Task #721: tag_create accepts release-candidate tags
# (vX.Y.Z-rc.N) alongside final vX.Y.Z, with a project override under
# naming["pre-release-tag"]; release_create stays final-only and points an rc
# name at tag_create; project-config validation refuses a malformed override.
#
# At the repository ROOT, outside every vendored layer, same recipe as
# tests/mcp-gitlab-branch-naming-config.test.sh: runs against the WORKING TREE
# policy.cjs / tools/tag-create.cjs / tools/release-create.cjs, a loopback
# stub GitLab server (Node stdlib http) and a throwaway PAT file — no real
# network, no real token. Picked up automatically by the mcp-gitlab-test CI
# job's tests/mcp-gitlab-*.test.sh glob.
#
# Scenarios, each its OWN node subprocess (the project config cache is
# process-lifetime):
#   A. naming: {} — default rc pattern. Accepted: v1.2.3, v1.2.3-rc.1,
#      v1.2.3-rc.12. Refused with no network call: v1.2.3-rc.0, v1.2.3-rc,
#      v1.2.3-foo, 1.2.3-rc.1, v1.2.3-RC.1. A successful rc create reports
#      kind "pre-release" and a final one "release". release_create refuses
#      v1.2.3-rc.1 (naming tag_create) with no network call.
#   B. naming["pre-release-tag"] override (^v\d+\.\d+\.\d+-beta\.\d+$): the
#      override name is accepted as pre-release, the default rc name is now
#      refused, the final tag still works.
#   C. A malformed override ("(" invalid regex; and a non-string) is refused
#      by the project-config loader.
#
# Usage: sh tests/mcp-gitlab-tag-kind.test.sh
# Exit: 0 and a single OK line on a clean run; non-zero listing failures.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
TOOLS_DIR="$MCP_DIR/tools"

for f in tag-create.cjs release-create.cjs; do
  [ -f "$TOOLS_DIR/$f" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/$f" >&2; exit 1; }
done
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-tag-kind-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

write_config() {
  # write_config <path> <namingJson>
  cat > "$1" <<EOF
{
  "schema": "kekrop-mcp-gitlab-config/1",
  "host": "http://example.invalid",
  "projectPath": "group/project",
  "projectId": 1,
  "defaultBranch": "main",
  "labels": { "repo": "repo::example" },
  "roles": { "architect": { "username": "probe-architect", "patFile": ".claude/secrets/gitlab/architect.pat" } },
  "naming": $2
}
EOF
}

write_config "$WORK_DIR/default.json" '{}'
write_config "$WORK_DIR/override.json" '{ "pre-release-tag": "^v\\d+\\.\\d+\\.\\d+-beta\\.\\d+$" }'
write_config "$WORK_DIR/bad-regex.json" '{ "pre-release-tag": "(" }'
write_config "$WORK_DIR/bad-type.json" '{ "pre-release-tag": 7 }'

RUNNER="$WORK_DIR/run.cjs"
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const mcpDir = process.env.MCP_DIR;
const workDir = process.env.WORK_DIR;
const scenario = process.env.SCENARIO;
const configPath = process.env.PROJECT_CONFIG_PATH;

const ctx = require(path.join(mcpDir, 'context.cjs'));
const policy = require(path.join(mcpDir, 'policy.cjs'));
const tagCreate = require(path.join(toolsDir, 'tag-create.cjs'));
const releaseCreate = require(path.join(toolsDir, 'release-create.cjs'));

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

const secretsDir = path.join(workDir, 'secrets-' + scenario);
fs.mkdirSync(secretsDir, { recursive: true });
fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');

const requestLog = [];
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    requestLog.push({ method: req.method, path: urlObj.pathname });
    function json(status, obj) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    }
    if (req.method === 'GET' && /\/repository\/tags\/[^/]+$/.test(urlObj.pathname)) {
      return json(404, { message: '404 Tag Not Found' });
    }
    if (req.method === 'POST' && urlObj.pathname === '/api/v4/projects/1/repository/tags') {
      const name = urlObj.searchParams.get('tag_name');
      return json(201, { name, commit: { id: 'stub-sha' } });
    }
    json(404, { message: 'not found in stub: ' + req.method + ' ' + urlObj.pathname });
  });
});

async function createExpecting(label, name, expectOk, expectKind) {
  const before = requestLog.length;
  const res = await tagCreate.handler({ name, ref: 'master' });
  if (expectOk) {
    assertTrue(label, res.isError === false, name + ' should be accepted: ' + JSON.stringify(res));
    if (res.isError === false) {
      const body = JSON.parse(res.content[0].text);
      assertTrue(label + '-kind', body.kind === expectKind, name + ' kind expected ' + expectKind + ', got ' + JSON.stringify(body));
    }
  } else {
    assertTrue(label, res.isError === true, name + ' should be refused: ' + JSON.stringify(res));
    assertTrue(label + '-no-network', requestLog.length === before, name + ' refusal must precede any network call');
  }
}

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = '1';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  process.env.MCP_GITLAB_PROJECT_CONFIG = configPath;

  let loadErr = null;
  try {
    ctx.loadAndCacheProjectConfig();
  } catch (e) {
    loadErr = e;
  }

  if (scenario === 'C') {
    assertTrue('C-malformed-override-refused', loadErr instanceof Error, 'a malformed naming["pre-release-tag"] must fail the config load');
    if (loadErr) {
      assertTrue('C-names-the-key', /pre-release-tag/.test(loadErr.message), loadErr.message);
    }
  } else {
    if (loadErr) throw loadErr;
  }

  if (scenario === 'A') {
    await createExpecting('A-final', 'v1.2.3', true, 'release');
    await createExpecting('A-rc1', 'v1.2.3-rc.1', true, 'pre-release');
    await createExpecting('A-rc12', 'v1.2.3-rc.12', true, 'pre-release');
    for (const bad of ['v1.2.3-rc.0', 'v1.2.3-rc', 'v1.2.3-foo', '1.2.3-rc.1', 'v1.2.3-RC.1', 'v1.2.3-rc.01', 'v1.2.3-rc.1x']) {
      await createExpecting('A-refuse-' + bad, bad, false);
    }
    const before = requestLog.length;
    const rel = await releaseCreate.handler({ tagName: 'v1.2.3-rc.1', ref: 'master', description: 'notes' });
    assertTrue('A-release-create-refuses-rc', rel.isError === true, JSON.stringify(rel));
    assertTrue('A-release-create-rc-points-at-tag_create', rel.content[0].text.indexOf('tag_create') !== -1, rel.content[0].text);
    assertTrue('A-release-create-rc-no-network', requestLog.length === before, 'release_create rc refusal must precede any network call');
  }

  if (scenario === 'B') {
    await createExpecting('B-override-accepted', 'v1.2.3-beta.4', true, 'pre-release');
    await createExpecting('B-default-rc-now-refused', 'v1.2.3-rc.1', false);
    await createExpecting('B-final-still-ok', 'v1.2.3', true, 'release');
    const k = policy.validateTagKind('v1.2.3', { 'pre-release-tag': '^v.*$' });
    assertTrue('B-final-never-reclassified', k.ok && k.kind === 'release', JSON.stringify(k));
  }

  server.close();
  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s) in scenario ' + scenario + '\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write('SCENARIO-' + scenario + '-OK\n');
}

main().catch((e) => {
  process.stderr.write('UNEXPECTED: ' + (e && e.stack) + '\n');
  process.exit(1);
});
NODE_EOF

FAIL=0
run_scenario() {
  S="$1"
  CFG="$2"
  if ! OUT="$(SCENARIO="$S" PROJECT_CONFIG_PATH="$CFG" TOOLS_DIR="$TOOLS_DIR" MCP_DIR="$MCP_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER" 2>&1)"; then
    echo "FAIL [scenario $S]:" >&2
    echo "$OUT" >&2
    FAIL=$((FAIL + 1))
    return
  fi
  case "$OUT" in
    *"SCENARIO-$S-OK"*) ;;
    *) echo "FAIL [scenario $S]: missing OK marker: $OUT" >&2; FAIL=$((FAIL + 1)) ;;
  esac
}

run_scenario A "$WORK_DIR/default.json"
run_scenario B "$WORK_DIR/override.json"
run_scenario C "$WORK_DIR/bad-regex.json"
run_scenario C "$WORK_DIR/bad-type.json"

if [ "$FAIL" -ne 0 ]; then
  echo "ERROR: $FAIL scenario(s) failed" >&2
  exit 1
fi
echo "OK: tag_create accepts final + rc tags (default and project override), refuses malformed rc names with no network call; release_create stays final-only; malformed naming[\"pre-release-tag\"] refused at config load"
