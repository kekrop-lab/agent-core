#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the access-token tools (tooling/mcp-gitlab/tools/token-{list,
# create,rotate,revoke}.cjs and their helpers tools/lib/token-support.cjs,
# tools/lib/token-types.cjs) and their rows in policy.cjs. Lives at the
# repository ROOT, outside every vendored layer, like the rest of the
# tests/mcp-gitlab-* family; the glob line in scripts/ci-test-groups/core.list
# picks it up.
#
# Self-contained: NO real network call and NO real token. A stub HTTP server on
# loopback plays GitLab CE (project and group access-token endpoints in the real
# response shapes: `token` only in the response that issues or rotates, a 204
# on revoke; plus the project variable endpoints a variable sink uses). The tool
# handlers are require()d and called directly; one section drives the real
# server.cjs as a subprocess to read its call journal.
#
# Cases:
#   role     DevOps may call all four for project_access and for nothing else (a
#            group type, an unknown type and a missing type are refused); the
#            Architect may call all four; no other execution role may call any
#   group    group_access refused with NO request while groupWrites is absent or
#            false and when the group is not an ancestor; the default group is
#            the parent of projectPath
#   expiry   create: absent, malformed, impossible, past and beyond-the-limit
#            expiry refused with NO request; the limit day itself is accepted;
#            rotate holds a given expiry to the same rule
#   sink     create and rotate with a missing, malformed, out-of-allowlist or
#            (create) existing sink are refused with NO issuing request
#   flow     create writes value+"\n" to the file and returns metadata only;
#            rotate overwrites it; revoke reads then deletes and list shows the
#            token revoked; list entries carry no value
#   lost     a sink failure after the rotate / create gives the issued-then-lost
#            error naming the token by id and name
#   403      a 403 names the project Maintainer / group Owner role
#   redact   result, error text and the real server's call journal hold no part
#            of any value, on success, refusal and loss
#
# Usage: sh tests/mcp-gitlab-tokens.test.sh
# Exit: 0 and one OK line on a clean run; every failed case listed otherwise.
#
# Docs facts checked here (docs/mcp):
#   MCP-TOK-1 — four tools manage the access tokens of the project and of an ancestor group (and, MCP-TOK-12, deploy tokens)
#   MCP-TOK-2 — project-level calls are served to the Architect and DevOps, group-level to the Architect only
#   MCP-TOK-3 — a group-level call is refused before any network call without groupWrites or for a non-ancestor group
#   MCP-TOK-4 — token_list returns attributes and never a value; a revoked deploy token has no entry
#   MCP-TOK-5 — token_create requires an expiry and validates it before any request
#   MCP-TOK-6 — create and rotate require a sink checked before any request, and return metadata only
#   MCP-TOK-7 — token_rotate uses the rotate endpoint and overwrites the sink
#   MCP-TOK-8 — a sink failure after issue yields the issued-then-lost error
#   MCP-TOK-9 — token_revoke revokes one token by id; an access token stays listed as revoked, a deploy token leaves the list
#   MCP-TOK-10 — a 403 names the role GitLab requires
#   MCP-TOK-11 — the value never appears in a result, an error, a thrown exception's text or the call journal
#   MCP-TOK-12 — deploy tokens: types project_deploy / group_deploy under the same role split and group guard
#   MCP-TOK-13 — token_create of a deploy token: name, scopes, optional username, required expiry, a sink
#   MCP-TOK-14 — token_rotate of a deploy token: create new, write the sink with overwrite, then revoke the old
#   MCP-TOK-15 — a sink failure in a deploy-token rotate revokes the new token, the old one keeps working
#   MCP-TOK-16 — a failed revoke of the old token reports both ids and the follow-up
#   MCP-TOK-17 — a deploy-token rotate refuses an already revoked (unlisted, so not found) old token and rotates an expired one normally
#
# Deploy-token cases (prefix "deploy-"): role/group split, create/list/revoke shapes, the rotate request
# order with the file content read at the moment of the old revoke, both failure paths (including both
# failing), 403 role text, and redaction across result, error and the real server's call journal.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"

[ -d "$MCP_DIR/tools" ] || { echo "ERROR: tools directory not found at $MCP_DIR/tools" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-tokens-test.$$)"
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
const support = require(path.join(toolsDir, 'lib', 'token-support.cjs'));
const listTool = require(path.join(toolsDir, 'token-list.cjs'));
const createTool = require(path.join(toolsDir, 'token-create.cjs'));
const rotateTool = require(path.join(toolsDir, 'token-rotate.cjs'));
const revokeTool = require(path.join(toolsDir, 'token-revoke.cjs'));

const failures = [];
function check(label, cond, detail) {
  if (!cond) failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
}

const PROJECT_PATH = 'kekrop-lab/agent-core/instructions';
const PARENT = 'kekrop-lab/agent-core';
const PARENT_ENC = encodeURIComponent(PARENT);
// Values GitLab "issues": every result, error and journal line is searched for these and their stems.
const V1 = 'glpat-Zq9TokenVALUE77aa';
const V2 = 'glpat-Rot2NewVALUE88bb';
const V3 = 'glpat-Third3VALUE99cc';
const STEMS = ['Zq9TokenVALUE', 'Rot2NewVALUE', 'Third3VALUE'];

fs.mkdirSync(path.join(workDir, 'allowed'), { recursive: true });
fs.mkdirSync(path.join(workDir, 'outside'), { recursive: true });
const ALLOWED_DIR = fs.realpathSync(path.join(workDir, 'allowed'));
const OUTSIDE_DIR = fs.realpathSync(path.join(workDir, 'outside'));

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
const ON = baseConfig({ groupWrites: true, secretSinkDirs: [ALLOWED_DIR] });
const OFF = baseConfig({ secretSinkDirs: [ALLOWED_DIR] });
function setConfig(cfg) {
  ctxLib.getProjectConfig = () => cfg;
}

// ---- dates -----------------------------------------------------------------
const DAY = 24 * 60 * 60 * 1000;
function iso(offsetDays) {
  return new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);
}
const TOMORROW = iso(1);

// ---- stub GitLab -----------------------------------------------------------
const requestLog = [];
let nextId = 100;
const tokens = new Map(); // "project|id" / "group|id" -> real CE token record (no `token`)
const variables = new Map(); // project variables used as sinks
let forceStatus = null; // one-shot { status, body }
let echoValueOnVariableWrite = false;
let issueCounter = 0;
const issuedValues = [V1, V2, V3];

let failDelete = () => false; // (kind, id) -> true makes that DELETE answer 500
let listRevokedDeploy = false; // a non-CE (or future) list shape that still returns revoked deploy tokens
let onDelete = null; // (kind, id) -> called when a DELETE is accepted, before the token is marked revoked

// A real CE deploy token: id, name, username, expires_at, revoked, expired, scopes (`token` only on create).
function recordDeploy(level, body) {
  const id = nextId++;
  const rec = {
    id,
    name: body.name,
    username: body.username || 'gitlab+deploy-token-' + id,
    expires_at: body.expires_at,
    revoked: false,
    expired: false,
    scopes: body.scopes,
  };
  tokens.set('d-' + level + '|' + id, rec);
  return rec;
}

function record(level, body) {
  const id = nextId++;
  const rec = {
    id,
    name: body.name,
    revoked: false,
    created_at: '2026-10-24T09:00:00.000Z',
    description: null,
    scopes: body.scopes,
    user_id: 900 + id,
    last_used_at: null,
    active: true,
    expires_at: body.expires_at,
    access_level: body.access_level,
  };
  tokens.set(level + '|' + id, rec);
  return rec;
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
      const headers = { 'Content-Type': 'application/json; charset=utf-8' };
      if (req.method === 'GET' && Array.isArray(payload)) Object.assign(headers, { 'X-Page': '1', 'X-Next-Page': '', 'X-Per-Page': '100' });
      res.writeHead(status, headers);
      res.end(payload === undefined ? '' : JSON.stringify(payload));
    };
    if (forceStatus) {
      const f = forceStatus;
      forceStatus = null;
      return send(f.status, f.body);
    }
    // project variables (a variable sink)
    let m = /^\/api\/v4\/projects\/3\/variables(\/.*)?$/.exec(u.pathname);
    if (m) {
      const rest = m[1] || '';
      if (rest === '' && req.method === 'POST') {
        if (echoValueOnVariableWrite) return send(400, { message: { value: ['is invalid: ' + body.value] } });
        variables.set(body.key, body);
        return send(201, { key: body.key, hidden: true, masked: true, environment_scope: body.environment_scope || '*' });
      }
      const key = decodeURIComponent(rest.slice(1));
      if (!variables.has(key)) return send(404, { message: '404 Variable Not Found' });
      if (req.method === 'GET') return send(200, { key, hidden: true, environment_scope: '*' });
      if (req.method === 'PUT') {
        if (echoValueOnVariableWrite) return send(400, { message: { value: ['is invalid: ' + body.value] } });
        variables.set(key, body);
        return send(200, { key, hidden: true, environment_scope: '*' });
      }
    }
    // access tokens
    m = /^\/api\/v4\/(projects\/3|groups\/[^/]+)\/(access|deploy)_tokens(\/(\d+)(\/rotate)?)?$/.exec(u.pathname);
    if (!m) return send(404, { message: '404 Not Found' });
    const isDeploy = m[2] === 'deploy';
    const kind = isDeploy ? 'deploy' : 'access';
    const level = m[1] === 'projects/3' ? 'project' : 'group';
    const prefix = (isDeploy ? 'd-' : '') + level;
    if (level === 'group' && m[1] !== 'groups/' + PARENT_ENC && m[1] !== 'groups/kekrop-lab') return send(404, { message: '404 Group Not Found' });
    const id = m[4];
    const rotate = m[5] === '/rotate';
    if (!id && req.method === 'GET') {
      // GitLab CE does not return a revoked deploy token from the list (MCP-TOK-9); a revoked access token stays listed.
      return send(200, Array.from(tokens.entries()).filter(([k, v]) => k.startsWith(prefix + '|') && !(isDeploy && v.revoked === true && !listRevokedDeploy)).map(([, v]) => v));
    }
    if (!id && req.method === 'POST') {
      const rec = isDeploy ? recordDeploy(level, body) : record(level, body);
      return send(201, Object.assign({}, rec, { token: issuedValues[issueCounter++ % issuedValues.length] }));
    }
    // GitLab has no rotate endpoint for a deploy token and the tools do not rely on a single-token read for one.
    if (isDeploy && (rotate || req.method !== 'DELETE')) return send(404, { message: '404 Not Found' });
    const existing = tokens.get(prefix + '|' + id);
    if (!existing) return send(404, { message: '404 Not found' });
    if (req.method === 'DELETE' && failDelete(kind, Number(id))) return send(500, { message: 'boom' });
    if (req.method === 'DELETE' && onDelete) onDelete(kind, Number(id));
    if (isDeploy && req.method === 'DELETE') {
      existing.revoked = true;
      return send(204);
    }
    if (rotate && req.method === 'POST') {
      if (body.expires_at) existing.expires_at = body.expires_at;
      else existing.expires_at = iso(7);
      return send(200, Object.assign({}, existing, { token: issuedValues[issueCounter++ % issuedValues.length] }));
    }
    if (req.method === 'GET') return send(200, existing);
    if (req.method === 'DELETE') {
      existing.revoked = true;
      existing.active = false;
      return send(204);
    }
    return send(405, { message: 'method not allowed' });
  });
});

function resetStub() {
  requestLog.length = 0;
  tokens.clear();
  variables.clear();
  forceStatus = null;
  echoValueOnVariableWrite = false;
  issueCounter = 0;
  failDelete = () => false;
  onDelete = null;
  listRevokedDeploy = false;
}

function text(result) {
  return result && result.content && result.content[0] ? result.content[0].text : '';
}
// A mutated tool may return an error text instead of JSON: parse to empty defaults so the case is a FAIL line, not a crash.
function J(t) {
  let v = {};
  try {
    v = JSON.parse(t);
  } catch (e) {
    v = {};
  }
  return Object.assign({ created: {}, rotated: {}, revoked: {}, tokens: [], sink: {} }, v);
}
function leaks(x) {
  const s = String(x);
  return [V1, V2, V3].some((v) => s.includes(v)) || STEMS.some((st) => s.includes(st));
}
function rd(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch (e) {
    return null;
  }
}
function issuing() {
  // any request that would issue or change a token or a sink variable
  return requestLog.filter((r) => r.method !== 'GET');
}

async function callServer(env, calls) {
  const child = spawn(process.execPath, [path.join(mcpDir, 'server.cjs')], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => {
    out += d.toString('utf8');
  });
  child.stdin.write(calls.map((c, i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: c })).join('\n') + '\n');
  // A handler is async: close stdin only after every response frame has arrived.
  const deadline = Date.now() + 15000;
  while (out.split('\n').filter((l) => l.trim() !== '').length < calls.length && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  child.stdin.end();
  await new Promise((resolve) => child.on('close', resolve));
  return out;
}

const BASE = { name: 'deploy-bot', scopes: ['read_api'], accessLevel: 30 };

async function main() {
  await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
  const port = stub.address().port;
  const secretsDir = path.join(workDir, 'secrets');
  fs.mkdirSync(secretsDir, { recursive: true });
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');
  fs.writeFileSync(path.join(secretsDir, 'devops.pat'), 'test-stub-token-1234567891\n', 'utf8');
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = '3';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  const names = ['token_list', 'token_create', 'token_rotate', 'token_revoke'];

  // ---- role: MCP-TOK-2 ----------------------------------------------------------
  for (const n of names) {
    check('role-devops-allowed-project-' + n, policy.checkToolPermission('devops', n, { type: 'project_access' }, {}).ok === true);
    for (const bad of [{ type: 'group_access' }, { type: 'nope' }, {}, { type: 'toString' }]) {
      const p = policy.checkToolPermission('devops', n, bad, {});
      check('role-devops-refused-' + n + '-' + JSON.stringify(bad), p.ok === false, JSON.stringify(p));
    }
    check('role-architect-allowed-' + n, policy.checkToolPermission('architect', n, { type: 'group_access' }, {}).ok === true);
    for (const role of ['coder', 'reviewer', 'qa', 'runner', 'tech-writer']) {
      check('role-' + role + '-denied-' + n, policy.checkToolPermission(role, n, { type: 'project_access' }, {}).ok === false);
    }
  }

  // ---- group: MCP-TOK-3 -----------------------------------------------------------
  const callsFor = (extra) => [
    ['token_list', listTool, Object.assign({ type: 'group_access' }, extra)],
    ['token_create', createTool, Object.assign({ type: 'group_access' }, BASE, { expiresAt: TOMORROW, sink: { file: path.join(ALLOWED_DIR, 'g.secret') } }, extra)],
    ['token_rotate', rotateTool, Object.assign({ type: 'group_access', id: 1, sink: { file: path.join(ALLOWED_DIR, 'g.secret') } }, extra)],
    ['token_revoke', revokeTool, Object.assign({ type: 'group_access', id: 1 }, extra)],
  ];
  for (const [label, cfg] of [['absent', OFF], ['false', baseConfig({ groupWrites: false, secretSinkDirs: [ALLOWED_DIR] })]]) {
    setConfig(cfg);
    for (const [n, tool, args] of callsFor({})) {
      resetStub();
      const r = await tool.handler(args);
      check('group-' + n + '-refused-' + label, r.isError === true && /groupWrites/.test(text(r)) && /mcp-gitlab-config\.json/.test(text(r)), text(r));
      check('group-' + n + '-no-request-' + label, requestLog.length === 0, JSON.stringify(requestLog));
    }
  }
  setConfig(ON);
  for (const grp of ['kekrop-lab/other', PROJECT_PATH, PROJECT_PATH + '/sub', 'kekrop-lab/agent']) {
    for (const [n, tool, args] of callsFor({ group: grp })) {
      resetStub();
      const r = await tool.handler(args);
      check('group-' + n + '-refuses-' + grp, r.isError === true && /ancestor/.test(text(r)), text(r));
      check('group-' + n + '-no-request-' + grp, requestLog.length === 0, JSON.stringify(requestLog));
    }
  }
  resetStub();
  const gl = await listTool.handler({ type: 'group_access' });
  check('group-default-is-parent', gl.isError === false && requestLog.length === 1 && requestLog[0].path === '/api/v4/groups/' + PARENT_ENC + '/access_tokens', JSON.stringify(requestLog) + text(gl));
  check('group-list-names-group', J(text(gl)).group === PARENT);
  // type rules
  resetStub();
  const unknownType = await listTool.handler({ type: 'personal' });
  check('type-unknown-refused-no-request', unknownType.isError === true && requestLog.length === 0, text(unknownType));
  const projectWithGroup = await listTool.handler({ type: 'project_access', group: PARENT });
  check('type-project-with-group-refused-no-request', projectWithGroup.isError === true && requestLog.length === 0, text(projectWithGroup));

  // ---- expiry: MCP-TOK-5 -------------------------------------------------------------
  const createArgs = (extra) => Object.assign({ type: 'project_access' }, BASE, { expiresAt: TOMORROW, sink: { file: path.join(ALLOWED_DIR, 'e.secret') } }, extra);
  const badExpiries = {
    absent: undefined,
    empty: '',
    notString: 20261231,
    wrongFormat: '24-10-2026',
    withTime: iso(2) + 'T00:00:00Z',
    impossible: '2026-02-31',
    past: iso(-1),
    farPast: '2020-01-01',
    tooLong: iso(401),
    muchTooLong: iso(4000),
  };
  for (const [name, val] of Object.entries(badExpiries)) {
    resetStub();
    const args = createArgs({ expiresAt: val });
    if (val === undefined) delete args.expiresAt;
    const r = await createTool.handler(args);
    check('expiry-' + name + '-refused', r.isError === true && /expir|expiresAt/i.test(text(r)), text(r));
    check('expiry-' + name + '-no-request', requestLog.length === 0, JSON.stringify(requestLog));
    check('expiry-' + name + '-no-file', rd(path.join(ALLOWED_DIR, 'e.secret')) === null);
  }
  check('expiry-beyond-limit-names-limit', /longest lifetime/.test(text(await createTool.handler(createArgs({ expiresAt: iso(401) })))));
  check('expiry-past-names-rule', /in the past/.test(text(await createTool.handler(createArgs({ expiresAt: iso(-1) })))));
  // the limit day itself, and today, are accepted by the pure rule
  check('expiry-limit-day-accepted', support.validateExpiry(iso(support.MAX_LIFETIME_DAYS)).ok === true);
  check('expiry-today-accepted', support.validateExpiry(iso(0)).ok === true);
  check('expiry-day-after-limit-refused', support.validateExpiry(iso(support.MAX_LIFETIME_DAYS + 1)).ok === false);
  for (const [name, val] of Object.entries({ past: iso(-3), tooLong: iso(500), malformed: 'soon' })) {
    resetStub();
    const r = await rotateTool.handler({ type: 'project_access', id: 5, expiresAt: val, sink: { file: path.join(ALLOWED_DIR, 'e.secret') } });
    check('expiry-rotate-' + name + '-refused-no-request', r.isError === true && requestLog.length === 0, text(r));
  }

  // other create arguments refused with no request
  setConfig(ON);
  for (const [name, extra] of Object.entries({
    noName: { name: '' },
    noScopes: { scopes: [] },
    badScope: { scopes: ['read api'] },
    badLevel: { accessLevel: 35 },
    missingLevel: { accessLevel: undefined },
  })) {
    resetStub();
    const r = await createTool.handler(createArgs(extra));
    check('args-' + name + '-refused-no-request', r.isError === true && requestLog.length === 0, text(r));
  }
  resetStub();
  const badId = await revokeTool.handler({ type: 'project_access', id: 'abc' });
  check('args-revoke-bad-id-no-request', badId.isError === true && requestLog.length === 0, text(badId));

  // ---- sink: MCP-TOK-6 -----------------------------------------------------------------
  const existingFile = path.join(ALLOWED_DIR, 'exists.secret');
  fs.writeFileSync(existingFile, 'keep-me\n');
  const badSinks = {
    missing: undefined,
    notObject: 'file',
    empty: {},
    twoKinds: { file: path.join(ALLOWED_DIR, 'x.secret'), variable: { level: 'project', key: 'K' } },
    outside: { file: path.join(OUTSIDE_DIR, 'o.secret') },
    escape: { file: path.join(ALLOWED_DIR, '..', 'outside', 'o.secret') },
    relative: { file: 'rel.secret' },
    existing: { file: existingFile },
    badVariableLevel: { variable: { level: 'galaxy', key: 'K' } },
  };
  for (const [name, sink] of Object.entries(badSinks)) {
    resetStub();
    const args = createArgs({ sink });
    if (sink === undefined) delete args.sink;
    const r = await createTool.handler(args);
    check('sink-create-' + name + '-refused', r.isError === true, text(r));
    check('sink-create-' + name + '-nothing-issued', issuing().length === 0, JSON.stringify(requestLog));
    check('sink-create-' + name + '-not-lost-wording', !/ISSUED AND LOST/.test(text(r)), text(r));
    if (name !== 'existing') continue;
    check('sink-create-existing-file-untouched', rd(existingFile) === 'keep-me\n');
  }
  for (const [name, sink] of Object.entries({ missing: undefined, outside: badSinks.outside, malformed: badSinks.empty })) {
    resetStub();
    const args = { type: 'project_access', id: 5, sink };
    if (sink === undefined) delete args.sink;
    const r = await rotateTool.handler(args);
    check('sink-rotate-' + name + '-refused-nothing-issued', r.isError === true && issuing().length === 0, text(r) + JSON.stringify(requestLog));
  }
  // an existing project variable refuses a create sink (one GET, no POST), a group sink needs groupWrites
  resetStub();
  variables.set('TAKEN', {});
  const taken = await createTool.handler(createArgs({ sink: { variable: { level: 'project', key: 'TAKEN' } } }));
  check('sink-create-variable-exists-refused-nothing-issued', taken.isError === true && issuing().length === 0, text(taken) + JSON.stringify(requestLog));
  setConfig(OFF);
  resetStub();
  const groupSinkOff = await createTool.handler(createArgs({ sink: { variable: { level: 'group', key: 'K' } } }));
  check('sink-group-variable-needs-groupWrites-no-request', groupSinkOff.isError === true && requestLog.length === 0, text(groupSinkOff));
  setConfig(ON);

  // ---- flow: create, list, rotate, revoke (MCP-TOK-4, 6, 7, 9) --------------------------------
  resetStub();
  const target = path.join(ALLOWED_DIR, 'flow.secret');
  const created = await createTool.handler(createArgs({ sink: { file: target } }));
  check('flow-create-ok', created.isError === false, text(created));
  const post = requestLog.find((r) => r.method === 'POST');
  check(
    'flow-create-request-shape',
    post && post.path === '/api/v4/projects/3/access_tokens' && post.body.name === 'deploy-bot' && JSON.stringify(post.body.scopes) === '["read_api"]' && post.body.access_level === 30 && post.body.expires_at === TOMORROW,
    JSON.stringify(post),
  );
  check('flow-create-file-content', rd(target) === V1 + '\n', JSON.stringify(rd(target)));
  check('flow-create-result-no-value', !leaks(text(created)), text(created));
  const cj = J(text(created));
  check('flow-create-result-metadata', cj.created.id === 100 && cj.created.name === 'deploy-bot' && cj.created.expiresAt === TOMORROW && cj.created.accessLevel === 30 && cj.sink && cj.sink.sink === 'file' && cj.sink.path === target, text(created));
  check('flow-create-result-no-token-field', !/"token"/.test(text(created)));

  const listed = await listTool.handler({ type: 'project_access' });
  const lj = J(text(listed));
  check('flow-list-no-value', !leaks(text(listed)) && !/"token"/.test(text(listed)), text(listed));
  check(
    'flow-list-attributes',
    lj.tokens.length === 1 && lj.tokens[0].id === 100 && lj.tokens[0].name === 'deploy-bot' && lj.tokens[0].scopes[0] === 'read_api' && lj.tokens[0].accessLevel === 30 && lj.tokens[0].expiresAt === TOMORROW && lj.tokens[0].active === true && lj.tokens[0].revoked === false && 'lastUsedAt' in lj.tokens[0],
    text(listed),
  );

  const rotated = await rotateTool.handler({ type: 'project_access', id: 100, expiresAt: iso(10), sink: { file: target } });
  check('flow-rotate-ok', rotated.isError === false, text(rotated));
  check('flow-rotate-endpoint', requestLog.some((r) => r.method === 'POST' && r.path === '/api/v4/projects/3/access_tokens/100/rotate' && r.body.expires_at === iso(10)));
  check('flow-rotate-overwrites-file', rd(target) === V2 + '\n', JSON.stringify(rd(target)));
  check('flow-rotate-result-no-value', !leaks(text(rotated)), text(rotated));
  check('flow-rotate-result-metadata', J(text(rotated)).rotated.expiresAt === iso(10) && J(text(rotated)).sink.action === 'replaced', text(rotated));

  const revoked = await revokeTool.handler({ type: 'project_access', id: 100 });
  check('flow-revoke-ok', revoked.isError === false && J(text(revoked)).revoked.name === 'deploy-bot' && J(text(revoked)).revoked.id === 100, text(revoked));
  const delIdx = requestLog.findIndex((r) => r.method === 'DELETE' && r.path === '/api/v4/projects/3/access_tokens/100');
  check('flow-revoke-deletes-after-read', delIdx > 0 && requestLog[delIdx - 1].method === 'GET', JSON.stringify(requestLog.slice(-3)));
  const after = J(text(await listTool.handler({ type: 'project_access' })));
  check('flow-list-shows-revoked', after.tokens.length === 1 && after.tokens[0].revoked === true && after.tokens[0].active === false, JSON.stringify(after));
  const unknown = await revokeTool.handler({ type: 'project_access', id: 9999 });
  check('flow-revoke-unknown-id-refused-nothing-deleted', unknown.isError === true && !requestLog.some((r) => r.method === 'DELETE' && r.path.endsWith('/9999')), text(unknown));

  // a group token through the same tools, into a project variable sink
  resetStub();
  const gc = await createTool.handler({ type: 'group_access', group: 'kekrop-lab', name: 'grp-bot', scopes: ['read_api'], accessLevel: 20, expiresAt: TOMORROW, sink: { variable: { level: 'project', key: 'GRP_TOKEN' } } });
  check('flow-group-create-ok', gc.isError === false && !leaks(text(gc)), text(gc));
  check('flow-group-create-path', requestLog.some((r) => r.method === 'POST' && r.path === '/api/v4/groups/kekrop-lab/access_tokens'), JSON.stringify(requestLog));
  check('flow-group-create-variable-written', variables.has('GRP_TOKEN') && variables.get('GRP_TOKEN').value === V1);
  check('flow-group-create-result-group', J(text(gc)).group === 'kekrop-lab');
  const gid = J(text(gc)).created.id;
  const gr = await rotateTool.handler({ type: 'group_access', group: 'kekrop-lab', id: gid, sink: { variable: { level: 'project', key: 'GRP_TOKEN' } } });
  check('flow-group-rotate-ok-variable-replaced', gr.isError === false && variables.get('GRP_TOKEN').value === V2 && !leaks(text(gr)), text(gr));
  const gv = await revokeTool.handler({ type: 'group_access', group: 'kekrop-lab', id: gid });
  check('flow-group-revoke-ok', gv.isError === false, text(gv));

  // ---- lost: MCP-TOK-8 --------------------------------------------------------------------
  resetStub();
  variables.set('LOST_KEY', {});
  const seed = record('project', { name: 'lost-bot', scopes: ['read_api'], expires_at: TOMORROW, access_level: 30 });
  echoValueOnVariableWrite = true;
  const lostRotate = await rotateTool.handler({ type: 'project_access', id: seed.id, sink: { variable: { level: 'project', key: 'LOST_KEY' } } });
  check('lost-rotate-error', lostRotate.isError === true && /SECRET ISSUED AND LOST/.test(text(lostRotate)), text(lostRotate));
  check('lost-rotate-was-issued', requestLog.some((r) => r.method === 'POST' && r.path.endsWith('/rotate')));
  check('lost-rotate-names-id-and-name', text(lostRotate).includes('project access token ' + seed.id) && text(lostRotate).includes('lost-bot'), text(lostRotate));
  check('lost-rotate-recovery', /rotate/i.test(text(lostRotate)) && /secretIssuedAndLost/.test(text(lostRotate)), text(lostRotate));
  check('lost-rotate-no-value', !leaks(text(lostRotate)), text(lostRotate));
  resetStub();
  echoValueOnVariableWrite = true;
  const lostCreate = await createTool.handler(createArgs({ sink: { variable: { level: 'project', key: 'LOST_NEW' } } }));
  check('lost-create-error-names-token', lostCreate.isError === true && /SECRET ISSUED AND LOST/.test(text(lostCreate)) && /deploy-bot/.test(text(lostCreate)) && !leaks(text(lostCreate)), text(lostCreate));

  // ---- 403: MCP-TOK-10 ----------------------------------------------------------------------
  for (const [label, base, role] of [
    ['project', { type: 'project_access' }, /project Maintainer/],
    ['group', { type: 'group_access' }, /group Owner/],
  ]) {
    const attempts = [
      ['token_list', listTool, base],
      ['token_create', createTool, Object.assign({}, base, BASE, { expiresAt: TOMORROW, sink: { file: path.join(ALLOWED_DIR, '403-' + label + '.secret') } })],
      ['token_rotate', rotateTool, Object.assign({ id: 5, sink: { file: path.join(ALLOWED_DIR, '403-' + label + '.secret') } }, base)],
      ['token_revoke', revokeTool, Object.assign({ id: 5 }, base)],
    ];
    for (const [n, tool, args] of attempts) {
      resetStub();
      forceStatus = { status: 403, body: { message: '403 Forbidden' } };
      const r = await tool.handler(args);
      check('403-' + label + '-' + n, r.isError === true && role.test(text(r)) && /403/.test(text(r)), text(r));
    }
  }
  process.env.MCP_GITLAB_ROLE = 'devops';
  resetStub();
  forceStatus = { status: 403, body: { message: '403 Forbidden' } };
  const devops403 = await listTool.handler({ type: 'project_access' });
  check('403-devops-names-role-and-whom-to-ask', /project Maintainer/.test(text(devops403)) && /Architect/.test(text(devops403)), text(devops403));
  process.env.MCP_GITLAB_ROLE = 'architect';

  // ---- redact: the real server, result and call journal (MCP-TOK-11) --------------------------
  resetStub();
  const cfgPath = path.join(workDir, 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify(baseConfig({ groupWrites: true, secretSinkDirs: [ALLOWED_DIR] })), 'utf8');
  const logDir = path.join(workDir, 'logs');
  const env = Object.assign({}, process.env, { MCP_GITLAB_PROJECT_CONFIG: cfgPath, MCP_GITLAB_LOG_DIR: logDir, MCP_GITLAB_ROLE: 'architect' });
  const srvFile = path.join(ALLOWED_DIR, 'srv.secret');
  const outs = [];
  outs.push(await callServer(env, [{ name: 'token_create', arguments: Object.assign({ type: 'project_access' }, BASE, { expiresAt: TOMORROW, sink: { file: srvFile } }) }])); // success
  outs.push(await callServer(env, [{ name: 'token_create', arguments: Object.assign({ type: 'project_access' }, BASE, { expiresAt: TOMORROW, sink: { file: srvFile } }) }])); // refusal: exists
  const srvId = Array.from(tokens.values())[0].id;
  outs.push(await callServer(env, [{ name: 'token_rotate', arguments: { type: 'project_access', id: srvId, sink: { file: srvFile } } }])); // success
  variables.set('SRV_LOST', {});
  echoValueOnVariableWrite = true;
  outs.push(await callServer(env, [{ name: 'token_rotate', arguments: { type: 'project_access', id: srvId, sink: { variable: { level: 'project', key: 'SRV_LOST' } } } }])); // lost
  echoValueOnVariableWrite = false;
  outs.push(await callServer(env, [{ name: 'token_list', arguments: { type: 'project_access' } }]));
  outs.push(await callServer(env, [{ name: 'token_revoke', arguments: { type: 'project_access', id: srvId } }]));
  check('redact-server-success-and-refusals-seen', !!srvId && /already exists|exists/.test(outs[1]) && /SECRET ISSUED AND LOST/.test(outs[3]), outs.join('\n'));
  check('redact-server-output-no-value', !leaks(outs.join('\n')), outs.join('\n'));
  check('redact-server-file-holds-value', rd(srvFile) === V2 + '\n', JSON.stringify(rd(srvFile)));
  const journalFile = path.join(logDir, 'architect-journal.log');
  const journal = fs.existsSync(journalFile) ? fs.readFileSync(journalFile, 'utf8') : '';
  check('redact-journal-written', /token_create/.test(journal) && /token_rotate/.test(journal) && /refusal/.test(journal), journal);
  check('redact-journal-no-value', !leaks(journal), journal);

  // ---- deploy tokens: role split and group guard (MCP-TOK-12, MCP-TOK-2, MCP-TOK-3) ---------------
  for (const n of names) {
    check('deploy-role-devops-allowed-project-' + n, policy.checkToolPermission('devops', n, { type: 'project_deploy' }, {}).ok === true);
    check('deploy-role-devops-refused-group-' + n, policy.checkToolPermission('devops', n, { type: 'group_deploy' }, {}).ok === false);
    check('deploy-role-architect-allowed-' + n, policy.checkToolPermission('architect', n, { type: 'group_deploy' }, {}).ok === true && policy.checkToolPermission('architect', n, { type: 'project_deploy' }, {}).ok === true);
    for (const role of ['coder', 'reviewer', 'qa', 'runner', 'tech-writer']) {
      check('deploy-role-' + role + '-denied-' + n, policy.checkToolPermission(role, n, { type: 'project_deploy' }, {}).ok === false);
    }
  }
  const dSink = (name) => ({ file: path.join(ALLOWED_DIR, name) });
  const dCreate = (extra) => Object.assign({ type: 'project_deploy', name: 'ci-pull', scopes: ['read_package_registry'], expiresAt: TOMORROW, sink: dSink('d.secret') }, extra);
  const dCalls = (extra) => [
    ['token_list', listTool, Object.assign({ type: 'group_deploy' }, extra)],
    ['token_create', createTool, dCreate(Object.assign({ type: 'group_deploy' }, extra))],
    ['token_rotate', rotateTool, Object.assign({ type: 'group_deploy', id: 1, expiresAt: TOMORROW, sink: dSink('dg.secret') }, extra)],
    ['token_revoke', revokeTool, Object.assign({ type: 'group_deploy', id: 1 }, extra)],
  ];
  for (const [label, cfg] of [['absent', OFF], ['false', baseConfig({ groupWrites: false, secretSinkDirs: [ALLOWED_DIR] })]]) {
    setConfig(cfg);
    for (const [n, tool, args] of dCalls({})) {
      resetStub();
      const r = await tool.handler(args);
      check('deploy-group-' + n + '-refused-' + label, r.isError === true && /groupWrites/.test(text(r)), text(r));
      check('deploy-group-' + n + '-no-request-' + label, requestLog.length === 0, JSON.stringify(requestLog));
    }
  }
  setConfig(ON);
  for (const [n, tool, args] of dCalls({ group: 'kekrop-lab/other' })) {
    resetStub();
    const r = await tool.handler(args);
    check('deploy-group-' + n + '-refuses-non-ancestor', r.isError === true && /ancestor/.test(text(r)) && requestLog.length === 0, text(r));
  }
  resetStub();
  const dgl = await listTool.handler({ type: 'group_deploy' });
  check('deploy-group-default-is-parent', dgl.isError === false && requestLog.length === 1 && requestLog[0].path === '/api/v4/groups/' + PARENT_ENC + '/deploy_tokens', JSON.stringify(requestLog) + text(dgl));
  resetStub();
  const dpg = await listTool.handler({ type: 'project_deploy', group: PARENT });
  check('deploy-project-with-group-refused-no-request', dpg.isError === true && requestLog.length === 0, text(dpg));

  // ---- deploy create / list / revoke (MCP-TOK-13, MCP-TOK-4, MCP-TOK-9, MCP-TOK-12) ------------------
  resetStub();
  const dFile = path.join(ALLOWED_DIR, 'dflow.secret');
  const dc = await createTool.handler(dCreate({ username: 'ci-user', sink: { file: dFile } }));
  check('deploy-create-ok', dc.isError === false, text(dc));
  const dPost = requestLog.find((r) => r.method === 'POST');
  check(
    'deploy-create-request-shape',
    dPost && dPost.path === '/api/v4/projects/3/deploy_tokens' && dPost.body.name === 'ci-pull' && JSON.stringify(dPost.body.scopes) === '["read_package_registry"]' && dPost.body.username === 'ci-user' && dPost.body.expires_at === TOMORROW && !('access_level' in dPost.body),
    JSON.stringify(dPost),
  );
  check('deploy-create-file-content', rd(dFile) === V1 + '\n', JSON.stringify(rd(dFile)));
  check('deploy-create-result-no-value', !leaks(text(dc)) && !/"token"/.test(text(dc)), text(dc));
  const dcj = J(text(dc));
  check('deploy-create-result-metadata', dcj.created.name === 'ci-pull' && dcj.created.username === 'ci-user' && dcj.created.expiresAt === TOMORROW && dcj.created.active === true && dcj.created.revoked === false && !('accessLevel' in dcj.created) && dcj.sink.path === dFile, text(dc));
  resetStub();
  const dcNoUser = await createTool.handler(dCreate({ sink: dSink('dnouser.secret') }));
  check('deploy-create-username-optional', dcNoUser.isError === false && !('username' in requestLog.find((r) => r.method === 'POST').body), text(dcNoUser));
  for (const [name, extra] of Object.entries({
    accessLevel: { accessLevel: 30 },
    noExpiry: { expiresAt: undefined },
    pastExpiry: { expiresAt: iso(-1) },
    badUsername: { username: '' },
    noScopes: { scopes: [] },
    outsideSink: { sink: { file: path.join(OUTSIDE_DIR, 'o.secret') } },
    existingSink: { sink: { file: existingFile } },
  })) {
    resetStub();
    const args = dCreate(extra);
    if (name === 'noExpiry') delete args.expiresAt;
    const r = await createTool.handler(args);
    check('deploy-create-' + name + '-refused-nothing-issued', r.isError === true && issuing().length === 0, text(r) + JSON.stringify(requestLog));
  }
  resetStub();
  const accessWithUser = await createTool.handler(createArgs({ username: 'x' }));
  check('deploy-username-refused-on-access-type', accessWithUser.isError === true && requestLog.length === 0, text(accessWithUser));

  resetStub();
  const seededList = recordDeploy('project', { name: 'listed', scopes: ['read_registry'], expires_at: TOMORROW, username: 'lu' });
  const dl = await listTool.handler({ type: 'project_deploy' });
  const dlj = J(text(dl));
  check('deploy-list-no-value', dl.isError === false && !leaks(text(dl)) && !/"token"/.test(text(dl)), text(dl));
  check('deploy-list-attributes', dlj.tokens.length === 1 && dlj.tokens[0].id === seededList.id && dlj.tokens[0].username === 'lu' && dlj.tokens[0].scopes[0] === 'read_registry' && dlj.tokens[0].active === true && dlj.tokens[0].revoked === false && dlj.tokens[0].expired === false, text(dl));
  const dRev = await revokeTool.handler({ type: 'project_deploy', id: seededList.id });
  check('deploy-revoke-ok', dRev.isError === false && J(text(dRev)).revoked.id === seededList.id && J(text(dRev)).revoked.name === 'listed', text(dRev));
  check('deploy-revoke-deletes-deploy-path', requestLog.some((r) => r.method === 'DELETE' && r.path === '/api/v4/projects/3/deploy_tokens/' + seededList.id), JSON.stringify(requestLog));
  const dAfter = J(text(await listTool.handler({ type: 'project_deploy' })));
  check('deploy-list-omits-revoked', dAfter.tokens.length === 0 && !JSON.stringify(dAfter).includes('"id":' + seededList.id), JSON.stringify(dAfter));
  const dUnknown = await revokeTool.handler({ type: 'project_deploy', id: 9999 });
  check('deploy-revoke-unknown-id-refused-nothing-deleted', dUnknown.isError === true && !requestLog.some((r) => r.method === 'DELETE' && r.path.endsWith('/9999')), text(dUnknown));
  resetStub();
  const dgc = await createTool.handler(dCreate({ type: 'group_deploy', group: 'kekrop-lab', sink: { variable: { level: 'project', key: 'GRP_DEPLOY' } } }));
  check('deploy-group-create-ok', dgc.isError === false && !leaks(text(dgc)) && requestLog.some((r) => r.method === 'POST' && r.path === '/api/v4/groups/kekrop-lab/deploy_tokens'), text(dgc) + JSON.stringify(requestLog));

  // ---- deploy rotate: create, write the sink, revoke the old one (MCP-TOK-14) --------------------------
  resetStub();
  const rFile = path.join(ALLOWED_DIR, 'drot.secret');
  const rc = await createTool.handler(dCreate({ name: 'rot-bot', username: 'rot-user', scopes: ['read_registry', 'read_package_registry'], sink: { file: rFile } }));
  const oldId = J(text(rc)).created.id;
  check('deploy-rotate-setup', rc.isError === false && rd(rFile) === V1 + '\n', text(rc));
  requestLog.length = 0;
  let fileAtRevoke = 'not-revoked';
  onDelete = () => {
    fileAtRevoke = rd(rFile);
  };
  const newExpiry = iso(30);
  const rr = await rotateTool.handler({ type: 'project_deploy', id: oldId, expiresAt: newExpiry, sink: { file: rFile } });
  check('deploy-rotate-ok', rr.isError === false, text(rr));
  const rSeq = requestLog.map((r) => r.method + ' ' + r.path.replace('/api/v4/projects/3/', ''));
  check('deploy-rotate-request-order', JSON.stringify(rSeq) === JSON.stringify(['GET deploy_tokens', 'POST deploy_tokens', 'DELETE deploy_tokens/' + oldId]), JSON.stringify(rSeq));
  const rPost = requestLog.find((r) => r.method === 'POST');
  check(
    'deploy-rotate-new-token-same-parameters',
    rPost && rPost.body.name === 'rot-bot' && rPost.body.username === 'rot-user' && JSON.stringify(rPost.body.scopes) === '["read_registry","read_package_registry"]' && rPost.body.expires_at === newExpiry,
    JSON.stringify(rPost),
  );
  check('deploy-rotate-sink-written-before-old-revoked', fileAtRevoke === V2 + '\n', JSON.stringify(fileAtRevoke));
  check('deploy-rotate-file-overwritten', rd(rFile) === V2 + '\n', JSON.stringify(rd(rFile)));
  const rj = J(text(rr));
  check('deploy-rotate-result', rj.rotated.id !== oldId && rj.rotated.expiresAt === newExpiry && rj.revoked.id === oldId && rj.sink.action === 'replaced', text(rr));
  check('deploy-rotate-result-no-value', !leaks(text(rr)) && !/"token"/.test(text(rr)), text(rr));
  const rList = J(text(await listTool.handler({ type: 'project_deploy' }))).tokens;
  check('deploy-rotate-list-old-gone-new-active', rList.length === 1 && rList[0].id === rj.rotated.id && rList[0].active === true, JSON.stringify(rList));
  onDelete = null;
  // refusals before the create request
  for (const [name, args] of Object.entries({
    noExpiry: { type: 'project_deploy', id: oldId, sink: { file: rFile } },
    pastExpiry: { type: 'project_deploy', id: oldId, expiresAt: iso(-1), sink: { file: rFile } },
    noSink: { type: 'project_deploy', id: oldId, expiresAt: newExpiry },
    outsideSink: { type: 'project_deploy', id: oldId, expiresAt: newExpiry, sink: { file: path.join(OUTSIDE_DIR, 'o.secret') } },
    badId: { type: 'project_deploy', id: 'x', expiresAt: newExpiry, sink: { file: rFile } },
  })) {
    requestLog.length = 0;
    const r = await rotateTool.handler(args);
    check('deploy-rotate-' + name + '-refused-nothing-issued', r.isError === true && issuing().length === 0, text(r) + JSON.stringify(requestLog));
  }
  requestLog.length = 0;
  const unknownRot = await rotateTool.handler({ type: 'project_deploy', id: 4242, expiresAt: newExpiry, sink: { file: rFile } });
  check('deploy-rotate-unknown-id-refused-nothing-issued', unknownRot.isError === true && issuing().length === 0 && rd(rFile) === V2 + '\n', text(unknownRot));
  check('deploy-rotate-no-rotate-endpoint-used', !requestLog.some((r) => /rotate/.test(r.path)));

  // MCP-TOK-17: a revoked old token is no longer listed, so it is refused as not found before anything is issued; an
  // expired one is the normal renewal (cases deploy-rotate-revoked-old-not-found-no-post,
  // deploy-rotate-expired-old-rotated-normally, deploy-rotate-expired-old-revoked-last)
  resetStub();
  const revFile = path.join(ALLOWED_DIR, 'drevoked.secret');
  const revSeed = recordDeploy('project', { name: 'was-revoked', scopes: ['read_registry'], expires_at: TOMORROW, username: 'ru' });
  revSeed.revoked = true;
  const revRot = await rotateTool.handler({ type: 'project_deploy', id: revSeed.id, expiresAt: newExpiry, sink: { file: revFile } });
  check('deploy-rotate-revoked-old-not-found-no-post', revRot.isError === true && issuing().length === 0 && rd(revFile) === null && requestLog.every((r) => r.method === 'GET'), text(revRot) + JSON.stringify(requestLog));
  check('deploy-rotate-revoked-old-not-found-names-id', /not found/.test(text(revRot)) && text(revRot).includes(String(revSeed.id)), text(revRot));
  // defensive branch: a list shape that does return a revoked deploy token is refused as revoked, naming the token
  resetStub();
  listRevokedDeploy = true;
  const rv2File = path.join(ALLOWED_DIR, 'drevoked2.secret');
  const rv2Seed = recordDeploy('project', { name: 'listed-revoked', scopes: ['read_registry'], expires_at: TOMORROW, username: 'lr' });
  rv2Seed.revoked = true;
  const rv2Rot = await rotateTool.handler({ type: 'project_deploy', id: rv2Seed.id, expiresAt: newExpiry, sink: { file: rv2File } });
  check('deploy-rotate-listed-revoked-old-refused-no-post', rv2Rot.isError === true && issuing().length === 0 && rd(rv2File) === null && requestLog.every((r) => r.method === 'GET'), text(rv2Rot) + JSON.stringify(requestLog));
  check('deploy-rotate-listed-revoked-old-names-token-and-state', text(rv2Rot).includes(String(rv2Seed.id)) && text(rv2Rot).includes('listed-revoked') && /revoked/.test(text(rv2Rot)), text(rv2Rot));
  resetStub();
  const expFile = path.join(ALLOWED_DIR, 'dexpired.secret');
  const expSeed = recordDeploy('project', { name: 'was-expired', scopes: ['read_registry'], expires_at: '2020-01-01', username: 'eu' });
  expSeed.expired = true;
  const expRot = await rotateTool.handler({ type: 'project_deploy', id: expSeed.id, expiresAt: newExpiry, sink: { file: expFile } });
  const expSeq = requestLog.map((r) => r.method);
  check('deploy-rotate-expired-old-rotated-normally', expRot.isError === false && rd(expFile) === V1 + '\n' && expSeed.revoked === true, text(expRot));
  check('deploy-rotate-expired-old-revoked-last', JSON.stringify(expSeq) === '["GET","POST","DELETE"]' && requestLog[2].path.endsWith('/deploy_tokens/' + expSeed.id), JSON.stringify(requestLog));

  // ---- deploy rotate: sink write fails (MCP-TOK-15) ------------------------------------------------------
  resetStub();
  variables.set('DLOST', {});
  const seedOld = recordDeploy('project', { name: 'keep-bot', scopes: ['read_registry'], expires_at: TOMORROW, username: 'keep-user' });
  echoValueOnVariableWrite = true;
  const sf = await rotateTool.handler({ type: 'project_deploy', id: seedOld.id, expiresAt: iso(20), sink: { variable: { level: 'project', key: 'DLOST' } } });
  const sfNew = Array.from(tokens.values()).find((t) => t.id !== seedOld.id);
  check('deploy-sinkfail-error-nothing-changed', sf.isError === true && /nothing changed/.test(text(sf)) && !/ISSUED AND LOST/.test(text(sf)), text(sf));
  check('deploy-sinkfail-new-token-created-then-revoked', !!sfNew && sfNew.revoked === true && requestLog.some((r) => r.method === 'DELETE' && r.path.endsWith('/deploy_tokens/' + (sfNew && sfNew.id))), JSON.stringify(requestLog));
  check('deploy-sinkfail-old-token-untouched', seedOld.revoked === false && !requestLog.some((r) => r.method === 'DELETE' && r.path.endsWith('/deploy_tokens/' + seedOld.id)), JSON.stringify(requestLog));
  check('deploy-sinkfail-names-old-id-still-active', text(sf).includes(String(seedOld.id)) && /not revoked/.test(text(sf)), text(sf));
  check('deploy-sinkfail-no-value', !leaks(text(sf)), text(sf));
  // both fail: the new token cannot be revoked either
  resetStub();
  variables.set('DLOST', {});
  const seedOld2 = recordDeploy('project', { name: 'keep2', scopes: ['read_registry'], expires_at: TOMORROW });
  echoValueOnVariableWrite = true;
  failDelete = () => true;
  const sf2 = await rotateTool.handler({ type: 'project_deploy', id: seedOld2.id, expiresAt: iso(20), sink: { variable: { level: 'project', key: 'DLOST' } } });
  const sf2New = Array.from(tokens.values()).find((t) => t.id !== seedOld2.id);
  check('deploy-sinkfail-both-fail-says-both', sf2.isError === true && /failed twice/.test(text(sf2)) && text(sf2).includes(String(sf2New.id)) && text(sf2).includes(String(seedOld2.id)) && /token_revoke/.test(text(sf2)), text(sf2));
  check('deploy-sinkfail-both-fail-old-active-new-active', seedOld2.revoked === false && sf2New.revoked === false, JSON.stringify([seedOld2, sf2New]));
  check('deploy-sinkfail-both-fail-no-value', !leaks(text(sf2)), text(sf2));

  // ---- deploy rotate: revoking the old token fails (MCP-TOK-16) ---------------------------------------------
  resetStub();
  const oFile = path.join(ALLOWED_DIR, 'dold.secret');
  const oc = await createTool.handler(dCreate({ name: 'old-fail', sink: { file: oFile } }));
  const oOld = J(text(oc)).created.id;
  failDelete = (kind, id) => id === oOld;
  requestLog.length = 0;
  const of = await rotateTool.handler({ type: 'project_deploy', id: oOld, expiresAt: iso(15), sink: { file: oFile } });
  const oNew = Array.from(tokens.values()).find((t) => t.id !== oOld);
  const ofT = text(of);
  check('deploy-oldrevokefail-reports-both-ids', of.isError === true && ofT.includes('"newTokenId":' + oNew.id) && ofT.includes('"oldTokenId":' + oOld), ofT);
  check('deploy-oldrevokefail-states-sink-and-active', /already in the sink/.test(ofT) && /old token is not revoked/.test(ofT), ofT);
  check('deploy-oldrevokefail-names-followup', ofT.includes('token_revoke') && ofT.includes('id ' + oOld), ofT);
  check('deploy-oldrevokefail-sink-holds-new-value', rd(oFile) === V2 + '\n', JSON.stringify(rd(oFile)));
  check('deploy-oldrevokefail-both-active', tokens.get('d-project|' + oOld).revoked === false && oNew.revoked === false);
  check('deploy-oldrevokefail-no-value', !leaks(ofT), ofT);

  // ---- 403 on deploy types (MCP-TOK-10) ----------------------------------------------------------------------
  for (const [label, base, role] of [
    ['project', { type: 'project_deploy' }, /project Maintainer/],
    ['group', { type: 'group_deploy' }, /group Owner/],
  ]) {
    const attempts = [
      ['token_list', listTool, base],
      ['token_create', createTool, dCreate(Object.assign({ sink: dSink('d403-' + label + '.secret') }, base))],
      ['token_rotate', rotateTool, Object.assign({ id: 5, expiresAt: TOMORROW, sink: dSink('d403-' + label + '.secret') }, base)],
      ['token_revoke', revokeTool, Object.assign({ id: 5 }, base)],
    ];
    for (const [n, tool, args] of attempts) {
      resetStub();
      forceStatus = { status: 403, body: { message: '403 Forbidden' } };
      const r = await tool.handler(args);
      check('deploy-403-' + label + '-' + n, r.isError === true && role.test(text(r)) && /403/.test(text(r)), text(r));
    }
  }

  // ---- deploy redaction through the real server: result and call journal (MCP-TOK-11) ---------------------
  resetStub();
  const dsrv = path.join(ALLOWED_DIR, 'dsrv.secret');
  const dOuts = [];
  dOuts.push(await callServer(env, [{ name: 'token_create', arguments: dCreate({ sink: { file: dsrv } }) }]));
  const dsrvId = Array.from(tokens.values())[0].id;
  dOuts.push(await callServer(env, [{ name: 'token_rotate', arguments: { type: 'project_deploy', id: dsrvId, expiresAt: iso(9), sink: { file: dsrv } } }])); // success
  const dsrvNew = Array.from(tokens.values()).find((t) => t.id !== dsrvId);
  failDelete = (kind, id) => id === dsrvNew.id;
  dOuts.push(await callServer(env, [{ name: 'token_rotate', arguments: { type: 'project_deploy', id: dsrvNew.id, expiresAt: iso(9), sink: { file: dsrv } } }])); // old revoke fails
  failDelete = () => false;
  variables.set('DSRV_LOST', {});
  echoValueOnVariableWrite = true;
  const dsrvNewest = Array.from(tokens.values()).find((t) => t.id !== dsrvId && t.id !== dsrvNew.id);
  dOuts.push(await callServer(env, [{ name: 'token_rotate', arguments: { type: 'project_deploy', id: dsrvNewest.id, expiresAt: iso(9), sink: { variable: { level: 'project', key: 'DSRV_LOST' } } } }])); // sink fails
  echoValueOnVariableWrite = false;
  dOuts.push(await callServer(env, [{ name: 'token_list', arguments: { type: 'project_deploy' } }]));
  check('deploy-redact-server-paths-seen', /rotated/.test(dOuts[1]) && /token_revoke/.test(dOuts[2]) && /nothing changed/.test(dOuts[3]), dOuts.join('\n'));
  check('deploy-redact-server-output-no-value', !leaks(dOuts.join('\n')), dOuts.join('\n'));
  const dJournal = fs.readFileSync(journalFile, 'utf8');
  check('deploy-redact-journal-no-value', /token_rotate/.test(dJournal) && !leaks(dJournal), dJournal);

  // the registered token tool set is exactly the four
  const registered = fs.readdirSync(toolsDir).filter((f) => f.startsWith('token-')).sort();
  check('token-tools-exactly-four', registered.join(',') === 'token-create.cjs,token-list.cjs,token-revoke.cjs,token-rotate.cjs', registered.join(','));

  stub.close();
  if (failures.length > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failures.length + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-tokens.test.sh cases passed (DevOps project_access only, Architect both levels, no other role; group calls refused with no request without groupWrites or for a non-ancestor group; ' +
      'expiry required, real, not past, within the limit; a missing or unusable sink refused before anything is issued; create/rotate write the sink (rotate overwrites), revoke shows in list; ' +
      'a sink failure after issue gives the issued-then-lost error; 403 names the role; no value in any result, error or the call journal; ' +
      'deploy tokens: same role split and group guard, create/list/revoke, rotate as create-write-revoke in that order, a sink failure revokes the new token, ' +
      'a failed old revoke reports both ids, no value anywhere)\n',
  );
}

main().catch((e) => {
  stub.close();
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

MCP_DIR="$MCP_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
