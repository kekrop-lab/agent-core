#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-CONF-11 — a module::* label is refused when the project declares no modules
#   MCP-WI-16 — label_create refuses a module::* name under noModules
# ---------------------------------------------------------------------------
# Oracle for label_create's two #684 additions (tools/label-create.cjs), plus
# the matching policy.cjs validateProjectConfig() shape check:
#   1. its description carries the user-agreement rule (a label is created
#      only after the user agreed to that specific label; verify it does not
#      already exist first) and the no-modules refusal;
#   2. a "module::*" name is refused when the project config declares
#      "noModules": true — case-insensitively, before any network call —
#      and allowed when the key is absent, null or false; a name under any
#      other prefix is unaffected either way.
# Lives at the repository ROOT, outside every vendored layer, and is picked
# up automatically by the shared tests-core job's tests/mcp-gitlab-*
# loop. Runs against the WORKING TREE copy of tooling/mcp-gitlab/. Needs node
# only; no token, no real GitLab call (a local http stub stands in).
#
# Usage: sh tests/mcp-gitlab-label-create-modules.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
MCP_DIR="$SCRIPT_DIR/../tooling/mcp-gitlab"
[ -f "$MCP_DIR/tools/label-create.cjs" ] || { echo "ERROR: label-create.cjs not found under $MCP_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-label-create-modules.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const mcpDir = path.resolve(process.env.MCP_DIR);
const workDir = process.env.WORK_DIR;
const policy = require(path.join(mcpDir, 'policy.cjs'));

const failures = [];
function check(label, cond, detail) {
  if (!cond) failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
}

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
fs.writeFileSync(path.join(secretsDir, 'coder.pat'), 'test-stub-token-do-not-use\n', 'utf8');

let requestCount = 0;
const labels = [];
const server = http.createServer((req, res) => {
  requestCount += 1;
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'X-Next-Page': '' });
      res.end(JSON.stringify(labels));
      return;
    }
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    labels.push(parsed);
    res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(parsed));
  });
});

function baseConfig(host, extra) {
  return Object.assign(
    {
      schema: 'kekrop-mcp-gitlab-config/1',
      host,
      projectPath: 'g/p',
      projectId: 1,
      defaultBranch: 'main',
      labels: {},
      roles: {},
    },
    extra,
  );
}

// context.cjs caches the project config for the process lifetime, so each
// scenario clears the module cache and loads a fresh config file — what a
// fresh server process would do at startup.
function freshTool(host, extra, tag) {
  const file = path.join(workDir, 'config-' + tag + '.json');
  fs.writeFileSync(file, JSON.stringify(baseConfig(host, extra)), 'utf8');
  process.env.MCP_GITLAB_PROJECT_CONFIG = file;
  for (const key of Object.keys(require.cache)) {
    if (key.startsWith(mcpDir)) delete require.cache[key];
  }
  require(path.join(mcpDir, 'context.cjs')).loadAndCacheProjectConfig();
  return require(path.join(mcpDir, 'tools', 'label-create.cjs'));
}

function create(tool, name) {
  return tool.handler({ name, color: '#00FF00' });
}

async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const host = 'http://127.0.0.1:' + server.address().port;
  process.env.MCP_GITLAB_HOST = host;
  process.env.MCP_GITLAB_PROJECT_ID = '1';
  process.env.MCP_GITLAB_ROLE = 'coder';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  // ---- description pinned ------------------------------------------------
  const desc = freshTool(host, {}, 'desc').description;
  check('desc-user-agreement', /only after the user has agreed to that specific label/.test(desc), desc);
  check('desc-verify-not-existing', /verify it does not already exist first/.test(desc), desc);
  check('desc-no-modules', /"module::\*" name when this project's config declares it has no modules/.test(desc), desc);

  // ---- declared none: module::* refused, no network ------------------------
  const declared = freshTool(host, { noModules: true }, 'declared');
  for (const name of ['module::server', '  MODULE::Server  ']) {
    requestCount = 0;
    const r = await create(declared, name);
    check('declared-refused-' + name.trim(), r.isError === true, JSON.stringify(r));
    check('declared-names-no-modules-' + name.trim(), /declares it has no modules/.test(r.content[0].text), r.content[0].text);
    check('declared-no-network-' + name.trim(), requestCount === 0, requestCount + ' request(s) reached the stub');
  }
  // ---- declared none: another prefix is unaffected ---------------------------
  const other = await create(declared, 'area::server');
  check('declared-other-prefix-created', other.isError === false, JSON.stringify(other));
  check('declared-other-prefix-on-stub', labels.some((l) => l.name === 'area::server'), JSON.stringify(labels));

  // ---- undeclared / null / false: module::* allowed ------------------------
  let n = 0;
  for (const [tag, extra] of [['undeclared', {}], ['null', { noModules: null }], ['false', { noModules: false }]]) {
    const tool = freshTool(host, extra, tag);
    n += 1;
    const r = await create(tool, 'module::m' + n);
    check('allowed-' + tag, r.isError === false, JSON.stringify(r));
    check('allowed-' + tag + '-on-stub', labels.some((l) => l.name === 'module::m' + n), JSON.stringify(labels));
  }

  // ---- config shape --------------------------------------------------------
  check('shape-true-ok', policy.validateProjectConfig(baseConfig(host, { noModules: true })).ok === true, 'true refused');
  check('shape-absent-ok', policy.validateProjectConfig(baseConfig(host, {})).ok === true, 'absent refused');
  for (const bad of ['yes', 1, {}, []]) {
    const v = policy.validateProjectConfig(baseConfig(host, { noModules: bad }));
    check('shape-refuses-' + JSON.stringify(bad), v.ok === false && /noModules/.test(v.reason), JSON.stringify(v));
  }

  server.close();
  if (failures.length > 0) {
    process.stderr.write(failures.join('\n') + '\nERROR: ' + failures.length + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-label-create-modules.test.sh cases passed (description pinned, module::* refused when ' +
      'noModules is declared incl. case-varied and with no network call, other prefix unaffected, allowed when ' +
      'undeclared/null/false, config shape check)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

MCP_DIR="$MCP_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
