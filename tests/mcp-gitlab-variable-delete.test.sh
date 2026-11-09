#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the CI/CD variable delete tools: `variable_delete` (project;
# Architect and DevOps) and `group_variable_delete` (group; Architect only),
# tooling/mcp-gitlab/tools/{variable-delete,group-variable-delete}.cjs and
# their shared flow tools/lib/variable-delete.cjs. Lives at the repository
# ROOT, outside every vendored layer, like the rest of the tests/mcp-gitlab-*
# family; the glob line in scripts/ci-test-groups/core.list picks it up.
#
# Self-contained: NO real network call and NO real token. A stub HTTP server
# on loopback plays GitLab CE (project and group variable endpoints, real
# shapes: the list array, a 404 body for a missing key, an empty 204 on
# delete); the tool handlers are require()d and called directly.
#
# Cases:
#   sel     selection: one scope without a scope argument is deleted; several
#           scopes without one are refused naming every scope; a missing key
#           or a missing (key, scope) pair is refused naming key and scope;
#           with a scope given only that variable goes; a refusal sends no DELETE
#   rb      a read-back that still shows the variable is a refusal naming what
#           is still there, and no value
#   nov     no result or refusal holds a variable value
#   role    DevOps may call variable_delete and not group_variable_delete; no
#           other execution role may call either; a DevOps 403 names Maintainer
#   grp     group_variable_delete: no request while groupWrites is off or the
#           group is not an ancestor; the default group is the project's parent
#
# Usage: sh tests/mcp-gitlab-variable-delete.test.sh
# Exit: 0 and one OK line on a clean run; every failed case listed otherwise.
#
# Docs facts checked here (docs/mcp):
#   MCP-ADM-1 — the CI/CD variable tools never echo a written value and have a delete counterpart verified by read-back
#   MCP-ADM-9 — every group-level tool is refused before any network call while groupWrites is not true
#   MCP-ADM-16 — no execution role can call any group-level variable tool
#   MCP-ADM-21 — the DevOps server serves variable_delete for the project and never a group tool
#   MCP-ADM-23 — on the DevOps server a 403 from a variable tool names the Maintainer requirement
#   MCP-ADM-25 — variable_delete removes one project variable by key and scope for the Architect and DevOps
#   MCP-ADM-26 — group_variable_delete removes one group variable by key and scope for the Architect only
#   MCP-ADM-27 — a variable delete addresses exactly one variable and refuses an ambiguous or missing target
#   MCP-ADM-28 — a variable delete is reported successful only when a read-back shows the variable gone
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"

[ -d "$MCP_DIR/tools" ] || { echo "ERROR: tools directory not found at $MCP_DIR/tools" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-variable-delete-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const mcpDir = process.env.MCP_DIR;
const workDir = process.env.WORK_DIR;
const toolsDir = path.join(mcpDir, 'tools');

const ctxLib = require(path.join(mcpDir, 'context.cjs'));
const policy = require(path.join(mcpDir, 'policy.cjs'));
const projectTool = require(path.join(toolsDir, 'variable-delete.cjs'));
const groupTool = require(path.join(toolsDir, 'group-variable-delete.cjs'));

const failures = [];
function check(label, cond, detail) {
  if (!cond) failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
}

const PROJECT_PATH = 'kekrop-lab/agent-core/instructions';
const PARENT = 'kekrop-lab/agent-core';
const PARENT_ENC = encodeURIComponent(PARENT);
const SECRET = 'Zq9-secret-VALUE-77';

function baseConfig(extra) {
  return Object.assign(
    {
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'https://gitlab.example.com',
      projectPath: PROJECT_PATH,
      projectId: 3,
      defaultBranch: 'master',
      labels: { repo: 'repo::agent-core' },
      roles: { architect: { username: 'kekrop-architect', patFile: 'architect.pat' }, devops: { username: 'kekrop-devops', patFile: 'devops.pat' } },
    },
    extra || {},
  );
}

// ---- stub GitLab -----------------------------------------------------------
const requestLog = [];
// 'project'|'group' + key + scope -> real CE variable record (values included, as GitLab sends them).
const store = new Map();
let ignoreDelete = false; // DELETE answers 204 but removes nothing (the read-back must catch it)
let forceStatus = null; // { status, body } for the next DELETE, one-shot

function put(kind, key, scope, extra) {
  store.set(kind + '|' + key + '|' + scope, Object.assign(
    { key, value: SECRET, variable_type: 'env_var', protected: false, masked: false, raw: false, environment_scope: scope },
    kind === 'group' ? { hidden: false } : {},
    extra || {},
  ));
}

function rows(kind) {
  return Array.from(store.entries()).filter(([k]) => k.startsWith(kind + '|')).map(([, v]) => v);
}

const stub = http.createServer((req, res) => {
  req.on('data', () => {});
  req.on('end', () => {
    const u = new URL(req.url, 'http://127.0.0.1');
    requestLog.push({ method: req.method, path: u.pathname, query: u.search });
    const send = (status, payload) => {
      const headers = { 'Content-Type': 'application/json; charset=utf-8' };
      if (req.method === 'GET' && Array.isArray(payload)) Object.assign(headers, { 'X-Page': '1', 'X-Next-Page': '', 'X-Per-Page': '100' });
      res.writeHead(status, headers);
      res.end(payload === undefined ? '' : JSON.stringify(payload));
    };
    let kind = null;
    let rest = '';
    if (u.pathname.startsWith('/api/v4/projects/3/variables')) {
      kind = 'project';
      rest = u.pathname.slice('/api/v4/projects/3/variables'.length);
    } else if (u.pathname.startsWith('/api/v4/groups/' + PARENT_ENC + '/variables')) {
      kind = 'group';
      rest = u.pathname.slice(('/api/v4/groups/' + PARENT_ENC + '/variables').length);
    }
    if (kind === null) return send(404, { message: '404 Not Found' });
    if (rest === '' && req.method === 'GET') return send(200, rows(kind));
    if (req.method === 'DELETE') {
      if (forceStatus) {
        const f = forceStatus;
        forceStatus = null;
        return send(f.status, f.body);
      }
      const key = decodeURIComponent(rest.slice(1));
      const scope = u.searchParams.get('filter[environment_scope]') || '*';
      const id = kind + '|' + key + '|' + scope;
      if (!store.has(id)) return send(404, { message: '404 Variable Not Found' });
      if (!ignoreDelete) store.delete(id);
      return send(204);
    }
    return send(405, { message: 'method not allowed' });
  });
});

function resetStub() {
  requestLog.length = 0;
  store.clear();
  ignoreDelete = false;
  forceStatus = null;
}
const deletes = () => requestLog.filter((r) => r.method === 'DELETE');

function setConfig(cfg) {
  ctxLib.getProjectConfig = () => cfg;
}
function text(result) {
  return result && result.content && result.content[0] ? result.content[0].text : '';
}

async function main() {
  await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
  const port = stub.address().port;
  const secretsDir = path.join(workDir, 'secrets');
  fs.mkdirSync(secretsDir, { recursive: true });
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');
  fs.writeFileSync(path.join(secretsDir, 'devops.pat'), 'test-stub-token-0987654321\n', 'utf8');
  process.env.MCP_GITLAB_HOST ='http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = '3';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  const ON = baseConfig({ groupWrites: true });
  setConfig(ON);

  // Both tools run the same selection and read-back; every flow case runs against each.
  const flavours = [
    ['project', projectTool, {}],
    ['group', groupTool, { group: PARENT }],
  ];

  for (const [kind, tool, extra] of flavours) {
    const call = (args) => tool.handler(Object.assign({}, extra, args));

    // sel: one scope, no scope argument -> deleted, addressed with that scope (MCP-ADM-27, -25, -26)
    resetStub();
    put(kind, 'ONLY_KEY', 'production');
    let r = await call({ key: 'ONLY_KEY' });
    check(kind + '-single-scope-deleted', r.isError === false && JSON.parse(text(r)).deleted === true, text(r));
    check(kind + '-single-scope-delete-request', deletes().length === 1 && /filter%5Benvironment_scope%5D=production|filter\[environment_scope\]=production/.test(deletes()[0].query), JSON.stringify(requestLog));
    check(kind + '-single-scope-gone', rows(kind).length === 0);
    check(kind + '-result-has-no-value', !text(r).includes(SECRET), text(r));

    // sel: several scopes, no scope argument -> refused naming every scope, nothing deleted
    resetStub();
    put(kind, 'MULTI_KEY', '*');
    put(kind, 'MULTI_KEY', 'production');
    put(kind, 'MULTI_KEY', 'staging/*');
    r = await call({ key: 'MULTI_KEY' });
    check(kind + '-ambiguous-refused', r.isError === true, text(r));
    for (const s of ['*', 'production', 'staging/*']) {
      check(kind + '-ambiguous-names-scope-' + s, text(r).includes(JSON.stringify(s).replace(/"/g, '\\"')) || text(r).includes(s), text(r));
    }
    check(kind + '-ambiguous-no-delete', deletes().length === 0 && rows(kind).length === 3, JSON.stringify(requestLog));
    check(kind + '-ambiguous-no-value', !text(r).includes(SECRET), text(r));

    // sel: with a scope, only that variable goes
    r = await call({ key: 'MULTI_KEY', environmentScope: 'production' });
    check(kind + '-scoped-deleted', r.isError === false, text(r));
    const left = rows(kind).map((v) => v.environment_scope).sort();
    check(kind + '-scoped-others-remain', JSON.stringify(left) === JSON.stringify(['*', 'staging/*']), JSON.stringify(left));

    // sel: a missing key (no scope) is refused naming the key, never success
    resetStub();
    put(kind, 'OTHER_KEY', '*');
    r = await call({ key: 'ABSENT_KEY' });
    check(kind + '-missing-key-refused', r.isError === true && text(r).includes('ABSENT_KEY'), text(r));
    check(kind + '-missing-key-no-delete', deletes().length === 0 && rows(kind).length === 1, JSON.stringify(requestLog));

    // sel: the key exists but not under the given scope -> refused naming key and scope
    r = await call({ key: 'OTHER_KEY', environmentScope: 'staging' });
    check(kind + '-missing-scope-refused', r.isError === true && text(r).includes('OTHER_KEY') && text(r).includes('staging'), text(r));
    check(kind + '-missing-scope-no-delete', deletes().length === 0 && rows(kind).length === 1);

    // rb: DELETE accepted but the variable is still listed -> refusal naming what is still there (MCP-ADM-28)
    resetStub();
    put(kind, 'STUCK_KEY', 'production');
    ignoreDelete = true;
    r = await call({ key: 'STUCK_KEY' });
    check(kind + '-still-there-refused', r.isError === true, 'a read-back that still shows the variable must be a refusal: ' + text(r));
    check(kind + '-still-there-names-key-and-scope', text(r).includes('STUCK_KEY') && text(r).includes('production') && /NOT deleted/.test(text(r)), text(r));
    check(kind + '-still-there-no-value', !text(r).includes(SECRET), text(r));
    check(kind + '-still-there-read-back-requested', requestLog.filter((x) => x.method === 'GET').length === 2, JSON.stringify(requestLog));

    // a malformed key is refused with no request at all
    resetStub();
    r = await call({ key: 'bad key!' });
    check(kind + '-bad-key-refused', r.isError === true && requestLog.length === 0, text(r));
  }

  // role: a DevOps 403 names the Maintainer requirement on variable_delete (MCP-ADM-23)
  resetStub();
  put('project', 'PERM_KEY', '*');
  process.env.MCP_GITLAB_ROLE = 'devops';
  forceStatus = { status: 403, body: { message: '403 Forbidden' } };
  let r = await projectTool.handler({ key: 'PERM_KEY' });
  check('devops-403-refused', r.isError === true, text(r));
  check('devops-403-maintainer-message', text(r).includes('DevOps identity must be a project Maintainer'), text(r));
  check('devops-403-no-generic-escalation', !text(r).includes('whoever holds Maintainer+'), text(r));
  process.env.MCP_GITLAB_ROLE = 'architect';

  // grp: group_variable_delete group 403 names the group role
  resetStub();
  put('group', 'PERM_KEY', '*');
  forceStatus = { status: 403, body: { message: '403 Forbidden' } };
  r = await groupTool.handler({ key: 'PERM_KEY' });
  check('group-403-owner-message', r.isError === true && /Owner/.test(text(r)), text(r));

  // grp: refused with no request while groupWrites is absent/false (MCP-ADM-9)
  for (const [label, cfg] of [['absent', baseConfig()], ['false', baseConfig({ groupWrites: false })]]) {
    setConfig(cfg);
    resetStub();
    put('group', 'KEY_A', '*');
    r = await groupTool.handler({ key: 'KEY_A' });
    check('grp-off-' + label + '-refused', r.isError === true && /groupWrites/.test(text(r)) && /mcp-gitlab-config\.json/.test(text(r)), text(r));
    check('grp-off-' + label + '-no-request', requestLog.length === 0, JSON.stringify(requestLog));
  }

  // grp: a non-ancestor group is refused with no request (MCP-ADM-26)
  setConfig(ON);
  for (const grp of ['kekrop-lab/other', PROJECT_PATH + '/sub', PROJECT_PATH, 'kekrop-lab/agent']) {
    resetStub();
    r = await groupTool.handler({ key: 'KEY_A', group: grp });
    check('grp-non-ancestor-refused-' + grp, r.isError === true && /ancestor/.test(text(r)), text(r));
    check('grp-non-ancestor-no-request-' + grp, requestLog.length === 0, JSON.stringify(requestLog));
  }

  // grp: with no group argument the project's parent group is used
  resetStub();
  put('group', 'DEFAULT_KEY', '*');
  r = await groupTool.handler({ key: 'DEFAULT_KEY' });
  check('grp-default-group-deleted', r.isError === false && JSON.parse(text(r)).group === PARENT, text(r));
  check('grp-default-group-path', requestLog.every((x) => x.path.startsWith('/api/v4/groups/' + PARENT_ENC + '/variables')), JSON.stringify(requestLog));

  // role: the matrix (MCP-ADM-21, MCP-ADM-16, MCP-ADM-25, MCP-ADM-26)
  for (const role of ['architect', 'devops']) {
    check('role-' + role + '-allowed-variable_delete', policy.checkToolPermission(role, 'variable_delete', {}, {}).ok === true);
  }
  check('role-architect-allowed-group_variable_delete', policy.checkToolPermission('architect', 'group_variable_delete', {}, {}).ok === true);
  check('role-devops-denied-group_variable_delete', policy.checkToolPermission('devops', 'group_variable_delete', {}, {}).ok === false);
  for (const role of ['coder', 'reviewer', 'qa', 'runner', 'tech-writer']) {
    for (const n of ['variable_delete', 'group_variable_delete']) {
      const p = policy.checkToolPermission(role, n, {}, {});
      check('role-' + role + '-denied-' + n, p.ok === false, JSON.stringify(p));
    }
  }

  stub.close();
  if (failures.length > 0) {
    console.error(failures.join('\n'));
    console.error('ERROR: ' + failures.length + ' variable-delete check(s) failed');
    process.exit(1);
  }
  caseGuard.reached();
  console.log('OK: variable_delete and group_variable_delete select by key/scope (single scope, ambiguous and missing refused), succeed only on a read-back, hold no value, and respect the role matrix, groupWrites and the ancestor rule');
}

main().catch((e) => {
  console.error(e && e.stack ? e.stack : String(e));
  process.exit(1);
});
NODE_EOF

MCP_DIR="$MCP_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
