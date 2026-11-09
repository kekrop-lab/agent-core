#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the Architect's group-level CI/CD variable tools
# (tooling/mcp-gitlab/tools/group-variable-{list,get,set}.cjs), their shared
# guard (tools/lib/group-guard.cjs) and the `groupWrites` config key
# (policy.cjs validateProjectConfig). Lives at the repository ROOT, outside
# every vendored layer, like the rest of the tests/mcp-gitlab-* family; the
# glob line in scripts/ci-test-groups/core.list picks it up.
#
# Self-contained: NO real network call and NO real token. A stub HTTP server
# on loopback plays GitLab CE (group variable endpoints, real response
# shapes: the group-only `hidden` flag, no keys GitLab does not send); the
# tool handlers are require()d and called directly, and one section drives
# the real server.cjs as a subprocess to read its call journal.
#
# Cases (letters are the Task's "Done when" list):
#   config  groupWrites validation (boolean only)
#   guard   default group = parent of projectPath; ancestors accepted;
#           sibling, descendant, the project itself, a name prefix refused
#   (a)     each tool refused with no request while groupWrites is absent/false
#   (b)     a non-ancestor group refused with no request, for each tool
#   (c)     the default group is the parent of projectPath (request path)
#   (d)     group_variable_set result and call journal hold no part of the value
#   (e)     a masked value breaking GitLab's rules refused before any request
#   (f)     changing visibility of an existing hidden variable refused
#   (g)     a bare 403 yields the group-role message
#   (h)     no execution role can call any of the four
#
# Usage: sh tests/mcp-gitlab-group-variables.test.sh
# Exit: 0 and one OK line on a clean run; every failed case listed otherwise.
#
# Docs facts checked here (docs/mcp, docs/tooling):
#   MCP-CONF-15 — groupWrites is an optional boolean, default off, validated at startup
#   MCP-CONF-16 — the default target group is the parent group of projectPath
#   MCP-CONF-17 — an explicit group must be an ancestor of projectPath
#   MCP-ADM-9 — every group-level tool (list, get, set, delete) is refused before any network call while groupWrites is not true
#   MCP-ADM-10 — group_variable_list returns attributes and never a value
#   MCP-ADM-11 — group_variable_get returns one variable with its value; hidden is unavailable
#   MCP-ADM-12 — group_variable_set upserts by key and environment scope and never echoes or journals the value
#   MCP-ADM-13 — group_variable_set validates the key and a masked value before any request
#   MCP-ADM-14 — maskedAndHidden applies only at creation
#   MCP-ADM-15 — a bare 403 is rewritten to name the missing group role
#   MCP-ADM-16 — no execution role can call any group-level variable tool (list, get, set, delete)
#   TOOL-MCPENF-11 — the second cross-project exception, on ancestor groups only
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"

[ -d "$MCP_DIR/tools" ] || { echo "ERROR: tools directory not found at $MCP_DIR/tools" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-group-variables-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const mcpDir = process.env.MCP_DIR;
const workDir = process.env.WORK_DIR;
const toolsDir = path.join(mcpDir, 'tools');

const ctxLib = require(path.join(mcpDir, 'context.cjs'));
const policy = require(path.join(mcpDir, 'policy.cjs'));
const guardLib = require(path.join(toolsDir, 'lib', 'group-guard.cjs'));
const listTool = require(path.join(toolsDir, 'group-variable-list.cjs'));
const getTool = require(path.join(toolsDir, 'group-variable-get.cjs'));
const setTool = require(path.join(toolsDir, 'group-variable-set.cjs'));
const deleteTool = require(path.join(toolsDir, 'group-variable-delete.cjs'));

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
      roles: { architect: { username: 'kekrop-architect', patFile: 'architect.pat' } },
    },
    extra || {},
  );
}

// ---- stub GitLab -----------------------------------------------------------
const requestLog = [];
// key|scope -> real CE group variable record (the group API sends `hidden`).
const store = new Map();
let forceStatus = null; // { status, body } for the next request, one-shot
let echoValueOnWrite = false; // 400 with the submitted value echoed back

function put(rec) {
  store.set(rec.key + '|' + rec.environment_scope, rec);
}

const stub = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const text = Buffer.concat(chunks).toString('utf8');
    let body = {};
    try {
      body = text ? JSON.parse(text) : {};
    } catch (e) {
      body = {};
    }
    const u = new URL(req.url, 'http://127.0.0.1');
    requestLog.push({ method: req.method, path: u.pathname, query: u.search, body });
    const send = (status, payload) => {
      // GitLab paginates list endpoints with these headers; the last page carries an empty X-Next-Page.
      const headers = { 'Content-Type': 'application/json; charset=utf-8' };
      if (req.method === 'GET' && Array.isArray(payload)) Object.assign(headers, { 'X-Page': '1', 'X-Next-Page': '', 'X-Per-Page': '100' });
      res.writeHead(status, headers);
      res.end(JSON.stringify(payload));
    };
    if (forceStatus) {
      const f = forceStatus;
      forceStatus = null;
      return send(f.status, f.body);
    }
    const prefix = '/api/v4/groups/' + PARENT_ENC + '/variables';
    if (!u.pathname.startsWith(prefix)) return send(404, { message: '404 Group Not Found' });
    const rest = u.pathname.slice(prefix.length);
    const scope = u.searchParams.get('filter[environment_scope]') || '*';
    if (rest === '' && req.method === 'GET') {
      // The list endpoint sends values for readable variables; the tool must still drop them.
      return send(200, Array.from(store.values()));
    }
    if (rest === '' && req.method === 'POST') {
      if (echoValueOnWrite) return send(400, { message: { value: ['is invalid: ' + body.value] } });
      const rec = {
        key: body.key,
        value: body.value,
        variable_type: body.variable_type,
        protected: body.protected === true,
        masked: body.masked === true,
        hidden: body.masked_and_hidden === true,
        raw: body.raw === true,
        environment_scope: body.environment_scope || '*',
      };
      if (typeof body.description === 'string') rec.description = body.description;
      if (rec.hidden) delete rec.value; // a hidden variable never returns its value
      put(rec);
      return send(201, rec);
    }
    const key = decodeURIComponent(rest.slice(1));
    const existing = store.get(key + '|' + scope);
    if (!existing) return send(404, { message: '404 Variable Not Found' });
    if (req.method === 'GET') return send(200, existing);
    if (req.method === 'PUT') {
      if (echoValueOnWrite) return send(400, { message: { value: ['is invalid: ' + body.value] } });
      const next = Object.assign({}, existing, body);
      delete next.masked_and_hidden;
      if (!existing.hidden) next.value = body.value;
      put(next);
      return send(200, next);
    }
    return send(405, { message: 'method not allowed' });
  });
});

function resetStub() {
  requestLog.length = 0;
  store.clear();
  forceStatus = null;
  echoValueOnWrite = false;
}

function setConfig(cfg) {
  ctxLib.getProjectConfig = () => cfg;
}

function text(result) {
  return result && result.content && result.content[0] ? result.content[0].text : '';
}

async function callServer(env, calls) {
  const child = spawn(process.execPath, [path.join(mcpDir, 'server.cjs')], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => {
    out += d.toString('utf8');
  });
  child.stdin.write(calls.map((c, i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: c })).join('\n') + '\n');
  // The server exits the moment stdin closes, and a tool handler is async: close stdin only after
  // every response frame has arrived, or the answer (and its journal line) would be cut off.
  const deadline = Date.now() + 15000;
  while (out.split('\n').filter((l) => l.trim() !== '').length < calls.length && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  child.stdin.end();
  await new Promise((resolve) => child.on('close', resolve));
  return out;
}

async function main() {
  await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
  const port = stub.address().port;
  const secretsDir = path.join(workDir, 'secrets');
  fs.mkdirSync(secretsDir, { recursive: true });
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = '3';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  const ON = baseConfig({ groupWrites: true });

  // ---- config: groupWrites is an optional boolean (MCP-CONF-15) -------------
  check('config-absent-valid', policy.validateProjectConfig(baseConfig()).ok === true);
  check('config-true-valid', policy.validateProjectConfig(baseConfig({ groupWrites: true })).ok === true);
  check('config-false-valid', policy.validateProjectConfig(baseConfig({ groupWrites: false })).ok === true);
  for (const bad of ['true', 1, null, {}]) {
    const r = policy.validateProjectConfig(baseConfig({ groupWrites: bad }));
    check('config-refuses-' + JSON.stringify(bad), r.ok === false && /groupWrites/.test(r.reason || ''), JSON.stringify(r));
  }

  // ---- guard: default group and ancestor rule (MCP-CONF-16, MCP-CONF-17) ----
  const g = (cfg, group) => guardLib.resolveTargetGroup(cfg, group);
  check('guard-default-is-parent', g(ON).ok && g(ON).group === PARENT, JSON.stringify(g(ON)));
  check('guard-parent-explicit-ok', g(ON, PARENT).ok && g(ON, PARENT).group === PARENT);
  check('guard-higher-ancestor-ok', g(ON, 'kekrop-lab').ok && g(ON, 'kekrop-lab').group === 'kekrop-lab');
  const noParent = baseConfig({ groupWrites: true, projectPath: 'solo-project' });
  check('guard-no-parent-no-default', g(noParent).ok === false && /no parent group/.test(g(noParent).reason));
  const refusedGroups = {
    sibling: 'kekrop-lab/other',
    descendant: PROJECT_PATH + '/sub',
    project: PROJECT_PATH,
    prefix: 'kekrop-lab/agent',
    unrelated: 'elsewhere',
    trailingSlash: 'kekrop-lab/',
    empty: '',
  };
  for (const [name, grp] of Object.entries(refusedGroups)) {
    check('guard-refuses-' + name, g(ON, grp).ok === false, JSON.stringify(g(ON, grp)));
  }
  // Paths are compared exactly: a group differing from an ancestor only in case is refused (the safe direction).
  check('guard-refuses-case-variant-ancestor', g(ON, 'Kekrop-Lab/Agent-Core').ok === false && g(ON, 'KEKROP-LAB').ok === false);
  check('guard-refusal-names-rule', /ancestor/.test(g(ON, 'kekrop-lab/other').reason));

  const tools = [
    ['group_variable_list', listTool, {}],
    ['group_variable_get', getTool, { key: 'DEPLOY_TOKEN' }],
    ['group_variable_set', setTool, { key: 'DEPLOY_TOKEN', value: SECRET }],
    ['group_variable_delete', deleteTool, { key: 'DEPLOY_TOKEN' }],
  ];

  // ---- (a) refused with no request while groupWrites is absent/false --------
  for (const [label, cfg] of [['absent', baseConfig()], ['false', baseConfig({ groupWrites: false })]]) {
    setConfig(cfg);
    for (const [name, tool, args] of tools) {
      resetStub();
      const r = await tool.handler(args);
      check('a-' + name + '-refused-' + label, r.isError === true);
      check('a-' + name + '-names-key-and-file-' + label, /groupWrites/.test(text(r)) && /mcp-gitlab-config\.json/.test(text(r)), text(r));
      check('a-' + name + '-no-request-' + label, requestLog.length === 0, JSON.stringify(requestLog));
    }
  }

  // ---- (b) a non-ancestor group refused with no request ----------------------
  setConfig(ON);
  for (const [name, tool, args] of tools) {
    for (const [gname, grp] of Object.entries({ sibling: refusedGroups.sibling, descendant: refusedGroups.descendant, project: refusedGroups.project, prefix: refusedGroups.prefix })) {
      resetStub();
      const r = await tool.handler(Object.assign({}, args, { group: grp }));
      check('b-' + name + '-refuses-' + gname, r.isError === true && /ancestor/.test(text(r)), text(r));
      check('b-' + name + '-no-request-' + gname, requestLog.length === 0, JSON.stringify(requestLog));
    }
  }
  resetStub();
  setConfig(noParent);
  for (const [name, tool, args] of tools) {
    const r = await tool.handler(args);
    check('c-' + name + '-no-default-group-refused', r.isError === true && /no parent group/.test(text(r)), text(r));
  }
  check('c-no-default-group-no-request', requestLog.length === 0);

  // ---- (c) the default group is the parent of projectPath ---------------------
  setConfig(ON);
  resetStub();
  put({ key: 'ALPHA', value: 'alpha-value-1', variable_type: 'env_var', protected: false, masked: false, hidden: false, raw: false, environment_scope: '*' });
  const listed = await listTool.handler({});
  check('c-list-ok', listed.isError === false, text(listed));
  check('c-list-default-group-path', requestLog.length === 1 && requestLog[0].path === '/api/v4/groups/' + PARENT_ENC + '/variables', JSON.stringify(requestLog));
  const listedJson = JSON.parse(text(listed));
  check('c-list-reports-group', listedJson.group === PARENT);

  // ---- list never carries a value (MCP-ADM-10) --------------------------------
  put({ key: 'BETA', value: 'beta-value-2', variable_type: 'file', protected: true, masked: true, hidden: false, raw: true, environment_scope: 'prod', description: 'beta desc' });
  put({ key: 'GAMMA', variable_type: 'env_var', protected: false, masked: true, hidden: true, raw: false, environment_scope: '*' });
  const listed2 = await listTool.handler({});
  const t2 = text(listed2);
  check('list-no-value-field', !/"value"/.test(t2) && !/alpha-value-1|beta-value-2/.test(t2), t2);
  const vars2 = (() => {
    try {
      return JSON.parse(t2).variables || [];
    } catch (e) {
      return [];
    }
  })();
  check('list-second-call-ok', listed2.isError === false && vars2.length === 3, t2);
  const beta = vars2.find((v) => v.key === 'BETA');
  check('list-attributes', beta && beta.variableType === 'file' && beta.protected === true && beta.masked === true && beta.hidden === false && beta.raw === true && beta.environmentScope === 'prod' && beta.description === 'beta desc', t2);
  check('list-hidden-flag', (vars2.find((v) => v.key === 'GAMMA') || {}).hidden === true);

  // explicit ancestor group reaches that group's path
  resetStub();
  const anc = await listTool.handler({ group: 'kekrop-lab' });
  check('explicit-ancestor-uses-its-path', requestLog[0].path === '/api/v4/groups/kekrop-lab/variables', JSON.stringify(requestLog));

  // ---- get: value, scope, hidden (MCP-ADM-11) ---------------------------------
  resetStub();
  put({ key: 'BETA', value: 'beta-value-2', variable_type: 'env_var', protected: false, masked: false, hidden: false, raw: false, environment_scope: 'prod' });
  put({ key: 'GAMMA', variable_type: 'env_var', protected: false, masked: true, hidden: true, raw: false, environment_scope: '*' });
  const got = await getTool.handler({ key: 'BETA', environmentScope: 'prod' });
  check('get-returns-value', got.isError === false && JSON.parse(text(got)).value === 'beta-value-2', text(got));
  check('get-sends-scope-filter', /filter%5Benvironment_scope%5D=prod/.test(requestLog[0].query) || /filter\[environment_scope\]=prod/.test(requestLog[0].query), requestLog[0].query);
  const hidden = JSON.parse(text(await getTool.handler({ key: 'GAMMA' })));
  check('get-hidden-value-unavailable', hidden.valueAvailable === false && !('value' in hidden) && hidden.hidden === true, JSON.stringify(hidden));
  const badKey = await getTool.handler({ key: 'bad key!' });
  check('get-bad-key-refused', badKey.isError === true);

  // ---- set: create / update (MCP-ADM-12) --------------------------------------
  resetStub();
  const created = await setTool.handler({ key: 'DEPLOY_TOKEN', value: SECRET, masked: true, protected: true, description: 'deploy' });
  check('set-create-ok', created.isError === false, text(created));
  check('set-create-posts', requestLog.some((r) => r.method === 'POST' && r.path === '/api/v4/groups/' + PARENT_ENC + '/variables'));
  check('set-create-result-no-value', !text(created).includes(SECRET), text(created));
  check('set-create-result-says-created', JSON.parse(text(created)).action === 'created' && JSON.parse(text(created)).verified === true);
  const updated = await setTool.handler({ key: 'DEPLOY_TOKEN', value: SECRET + 'X' });
  check('set-update-ok', updated.isError === false, text(updated));
  const putReq = requestLog.find((r) => r.method === 'PUT');
  check('set-update-puts-with-scope-filter', putReq && /filter/.test(putReq.query), JSON.stringify(putReq));
  check('set-update-partial-body', putReq && !('masked' in putReq.body) && !('protected' in putReq.body), JSON.stringify(putReq && putReq.body));
  check('set-update-result-no-value', !text(updated).includes(SECRET), text(updated));
  check('set-update-says-updated', JSON.parse(text(updated)).action === 'updated');

  // ---- (e) masked value rules, key shape: refused before any request ---------
  setConfig(ON);
  for (const [name, value] of Object.entries({ short: 'abc1234', space: 'has space here', dollar: 'abcd$efgh', newline: 'abcdefgh\nijklmnop', quote: 'abcdefg"hijk' })) {
    for (const flag of ['masked', 'maskedAndHidden']) {
      resetStub();
      const r = await setTool.handler({ key: 'MASKY', value, [flag]: true });
      check('e-' + flag + '-' + name + '-refused', r.isError === true && /masked/.test(text(r)), text(r));
      check('e-' + flag + '-' + name + '-no-request', requestLog.length === 0, JSON.stringify(requestLog));
      check('e-' + flag + '-' + name + '-message-no-value', !text(r).includes(value) || value.length < 4, text(r));
    }
  }
  resetStub();
  const unmasked = await setTool.handler({ key: 'PLAIN', value: 'has space and $ signs' });
  check('e-unmasked-value-unrestricted', unmasked.isError === false, text(unmasked));
  resetStub();
  const keyBad = await setTool.handler({ key: 'bad-key', value: SECRET });
  check('e-bad-key-refused-no-request', keyBad.isError === true && requestLog.length === 0);
  const emptyValue = await setTool.handler({ key: 'OK_KEY', value: '' });
  check('e-empty-value-refused', emptyValue.isError === true && requestLog.length === 0);

  // ---- maskedAndHidden at creation: no value read-back --------------------------
  resetStub();
  const mh = await setTool.handler({ key: 'HIDDEN_ONE', value: SECRET, maskedAndHidden: true });
  check('f-create-masked-and-hidden-ok', mh.isError === false, text(mh));
  const mhPost = requestLog.find((r) => r.method === 'POST');
  check('f-create-sends-masked-and-hidden', mhPost && mhPost.body.masked_and_hidden === true && mhPost.body.masked === true, JSON.stringify(mhPost && mhPost.body));
  check('f-create-no-readback', requestLog.filter((r) => r.method === 'GET').length === 1, 'only the existence probe may read: ' + JSON.stringify(requestLog));
  check('f-create-result-hidden-unverified', JSON.parse(text(mh)).hidden === true && JSON.parse(text(mh)).verified === false);
  check('f-create-result-no-value', !text(mh).includes(SECRET));

  // ---- (f) visibility of an existing variable cannot change --------------------
  resetStub();
  put({ key: 'HIDDEN_ONE', variable_type: 'env_var', protected: false, masked: true, hidden: true, raw: false, environment_scope: '*' });
  put({ key: 'VISIBLE_ONE', value: 'visible-value-1', variable_type: 'env_var', protected: false, masked: true, hidden: false, raw: false, environment_scope: '*' });
  const noWrites = () => requestLog.every((r) => r.method === 'GET');
  const rv = await setTool.handler({ key: 'VISIBLE_ONE', value: SECRET, maskedAndHidden: true });
  check('f-existing-visible-masked-and-hidden-refused', rv.isError === true && /only when the variable is created/.test(text(rv)), text(rv));
  check('f-existing-visible-no-write', noWrites());
  const ru = await setTool.handler({ key: 'HIDDEN_ONE', value: SECRET, masked: false });
  check('f-existing-hidden-unmask-refused', ru.isError === true && /hidden/.test(text(ru)), text(ru));
  check('f-existing-hidden-unmask-no-write', noWrites());
  const rk = await setTool.handler({ key: 'HIDDEN_ONE', value: SECRET + 'Y' });
  check('f-existing-hidden-value-update-ok', rk.isError === false, text(rk));
  const hput = requestLog.find((r) => r.method === 'PUT');
  check('f-existing-hidden-update-keeps-masking', hput && !('masked' in hput.body), JSON.stringify(hput && hput.body));
  check('f-existing-hidden-update-unverified', JSON.parse(text(rk)).verified === false);

  // Re-setting an already hidden variable with maskedAndHidden:true changes no visibility: accepted as a
  // no-op, the flag is not sent on PUT (MCP-ADM-14 refuses only a real change).
  requestLog.length = 0;
  const rh = await setTool.handler({ key: 'HIDDEN_ONE', value: SECRET + 'Z', maskedAndHidden: true });
  check('f-existing-hidden-same-flag-accepted', rh.isError === false, text(rh));
  const hput2 = requestLog.find((r) => r.method === 'PUT');
  check('f-existing-hidden-same-flag-not-sent', hput2 && !('masked_and_hidden' in hput2.body) && !('masked' in hput2.body), JSON.stringify(hput2 && hput2.body));

  // ---- (e) update of an existing masked/hidden variable with `masked` omitted: rules still bind -----
  requestLog.length = 0;
  const em1 = await setTool.handler({ key: 'HIDDEN_ONE', value: 'short1' });
  check('e-existing-hidden-omitted-masked-bad-value-refused', em1.isError === true && /masked/.test(text(em1)) && !text(em1).includes('short1'), text(em1));
  check('e-existing-hidden-omitted-masked-no-write', noWrites());
  const em2 = await setTool.handler({ key: 'VISIBLE_ONE', value: 'has space here' });
  check('e-existing-masked-omitted-masked-bad-value-refused', em2.isError === true && /masked/.test(text(em2)), text(em2));
  check('e-existing-masked-omitted-masked-no-write', noWrites());
  put({ key: 'PLAIN_ONE', value: 'plain-value-1', variable_type: 'env_var', protected: false, masked: false, hidden: false, raw: false, environment_scope: '*' });
  const em3 = await setTool.handler({ key: 'PLAIN_ONE', value: 'has space here' });
  check('e-existing-unmasked-bad-value-allowed', em3.isError === false, text(em3));
  const em4 = await setTool.handler({ key: 'VISIBLE_ONE', value: 'has space here', masked: false });
  check('e-existing-masked-explicit-unmask-allowed', em4.isError === false, text(em4));

  // ---- (g) 403 names the group role ---------------------------------------------
  for (const [name, tool, args] of tools) {
    resetStub();
    forceStatus = { status: 403, body: { message: '403 Forbidden' } };
    const r = await tool.handler(args);
    check('g-' + name + '-403-names-group-role', r.isError === true && /Owner/.test(text(r)) && /group/i.test(text(r)), text(r));
  }
  resetStub();
  forceStatus = { status: 500, body: { message: 'boom' } };
  const r500 = await getTool.handler({ key: 'X' });
  check('g-500-not-rewritten', r500.isError === true && !/Owner/.test(text(r500)), text(r500));

  // ---- (h) no execution role can call any of them -------------------------------
  const names = tools.map((t) => t[0]);
  for (const role of ['coder', 'devops', 'reviewer', 'qa', 'runner', 'tech-writer']) {
    for (const n of names) {
      const p = policy.checkToolPermission(role, n, {}, {});
      check('h-' + role + '-denied-' + n, p.ok === false, JSON.stringify(p));
    }
  }
  for (const n of names) {
    check('h-architect-allowed-' + n, policy.checkToolPermission('architect', n, {}, {}).ok === true);
  }

  // ---- (d) the real server: result and call journal hold no part of the value ----
  resetStub();
  const cfgPath = path.join(workDir, 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify(baseConfig({ groupWrites: true })), 'utf8');
  const logDir = path.join(workDir, 'logs');
  const env = Object.assign({}, process.env, {
    MCP_GITLAB_PROJECT_CONFIG: cfgPath,
    MCP_GITLAB_LOG_DIR: logDir,
    MCP_GITLAB_ROLE: 'architect',
  });
  const SECRET2 = 'Jrn1-journal-VALUE-88';
  // 1 create, 2 write error whose raw body echoes the value, 3 refused masked value, 4 disabled-by-config probe is covered above.
  const first = await callServer(env, [{ name: 'group_variable_set', arguments: { key: 'JOURNAL_KEY', value: SECRET2, masked: true } }]);
  echoValueOnWrite = true;
  const second = await callServer(env, [{ name: 'group_variable_set', arguments: { key: 'JOURNAL_KEY_2', value: SECRET2 } }]);
  echoValueOnWrite = false;
  const third = await callServer(env, [{ name: 'group_variable_set', arguments: { key: 'JOURNAL_KEY_3', value: 'bad value $' + SECRET2, masked: true } }]);
  check('d-server-create-ok', /created/.test(first) && !first.includes('"isError":true'), first);
  check('d-server-error-path-refused', /"isError":true/.test(second), second);
  check('d-server-output-no-value', ![first, second, third].some((o) => o.includes(SECRET2)), [first, second, third].join('\n'));
  const journalFile = path.join(logDir, 'architect-journal.log');
  const journal = fs.existsSync(journalFile) ? fs.readFileSync(journalFile, 'utf8') : '';
  check('d-journal-written', /group_variable_set/.test(journal), 'journal: ' + journal);
  check('d-journal-no-value', !journal.includes(SECRET2) && !journal.includes('Jrn1'), journal);
  check('d-journal-records-refusal', /refusal/.test(journal));

  // the registered group tool set is exactly list/get/set/delete
  const registered = fs.readdirSync(toolsDir).filter((f) => f.startsWith('group-variable-')).sort();
  check('group-tools-exactly-list-get-set-delete', registered.join(',') === 'group-variable-delete.cjs,group-variable-get.cjs,group-variable-list.cjs,group-variable-set.cjs', registered.join(','));

  stub.close();
  if (failures.length > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failures.length + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-group-variables.test.sh cases passed (groupWrites boolean validation; default group = parent of projectPath and ancestor-only explicit groups; ' +
      'each tool refused with no request when the flag is off or the group is not an ancestor; list never carries a value; get returns the value and reports a hidden one unavailable; ' +
      'set upserts, never echoes or journals the value, refuses unmaskable values and visibility changes before any write, and names the group role on a 403; no execution role may call any of the three)\n',
  );
}

main().catch((e) => {
  stub.close();
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

MCP_DIR="$MCP_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
