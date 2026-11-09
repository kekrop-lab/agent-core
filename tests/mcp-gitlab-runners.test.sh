#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the runner tools (tooling/mcp-gitlab/tools/runner-{list,create,update,delete,
# enable-for-project,disable-for-project}.cjs), their shared support module
# (tools/lib/runner-support.cjs), the project check added to tools/lib/group-guard.cjs
# (guardProject) and the DevOps narrowing rule in policy.cjs. Lives at the repository ROOT,
# outside every vendored layer, like the rest of the tests/mcp-gitlab-* family; the glob line
# in scripts/ci-test-groups/core.list picks it up.
#
# Self-contained: NO real network call and NO real token. A stub HTTP server on loopback plays
# GitLab CE (runner endpoints with their real response shapes: a list entry is the short form,
# a runner's details carry tags and projects, a creation returns the authentication token once,
# DELETE answers 204). The tool handlers are require()d and called directly; one section drives
# the real server.cjs as a subprocess (architect and devops) to read the call journal.
#
# Cases:
#   policy   DevOps may call the six tools on the pinned project only (no group level, no group,
#            no other project); Architect any; Coder/Reviewer/QA/Runner/Tech-Writer none
#   guard    group and other-project calls refused with NO request while groupWrites is off,
#            for a group that is not an ancestor, and for a project outside the ancestor groups;
#            an ancestor group and a project inside it are served
#   list     attributes, projects, group level, type filter; a token the stub puts in a
#            runner's details never reaches the result
#   create   request body per level; the token lands in the file sink only; a variable sink, a
#            missing sink, an unlisted directory and an existing file are refused with no request;
#            a write failing after the runner was created gives the issued-and-lost result
#   change   update/delete/enable/disable: scope check (other project's runner, instance runner,
#            missing runner), a shared runner is not deleted, only named fields are sent
#   role     a bare 403 names the Maintainer (project) or Owner (group) role and no token
#   redact   result, error text and the real server's call journal hold no part of any token
#
# Usage: sh tests/mcp-gitlab-runners.test.sh
# Exit: 0 and one OK line on a clean run; every failed case listed otherwise.
#
# Docs facts checked here (docs/mcp):
#   MCP-RUN-1 — six tools manage CI runners and never return a token
#   MCP-RUN-2 — the project-level runner tools are served to the Architect and DevOps only
#   MCP-RUN-3 — a group runner or another project's runner call is Architect-only, needs groupWrites, refused before any request
#   MCP-RUN-4 — runner_list returns each runner's attributes and projects, never a token
#   MCP-RUN-5 — runner_create creates a project or group runner with the requested attributes
#   MCP-RUN-6 — runner_create hands the token only to a file sink and refuses a variable sink before any request
#   MCP-RUN-7 — the runner_create result is metadata only and the token appears nowhere
#   MCP-RUN-8 — runner_update changes only the named fields of one runner
#   MCP-RUN-9 — runner_delete removes one runner by id and reports a missing one
#   MCP-RUN-10 — runner_enable_for_project and runner_disable_for_project toggle one runner on one project
#   MCP-RUN-11 — a 403 from a runner call names the role GitLab requires
#   MCP-RUN-12 — DevOps registers a runner from the sink file inside the command, then verifies it with runner_list
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"

[ -f "$MCP_DIR/tools/runner-list.cjs" ] || { echo "ERROR: runner-list.cjs not found under $MCP_DIR/tools" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-runners-test.$$)"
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
const T = {
  list: require(path.join(toolsDir, 'runner-list.cjs')),
  create: require(path.join(toolsDir, 'runner-create.cjs')),
  update: require(path.join(toolsDir, 'runner-update.cjs')),
  del: require(path.join(toolsDir, 'runner-delete.cjs')),
  enable: require(path.join(toolsDir, 'runner-enable-for-project.cjs')),
  disable: require(path.join(toolsDir, 'runner-disable-for-project.cjs')),
};
const TOOL_NAMES = ['runner_list', 'runner_create', 'runner_update', 'runner_delete', 'runner_enable_for_project', 'runner_disable_for_project'];

const failures = [];
function check(label, cond, detail) {
  if (!cond) failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
}

const PROJECT_PATH = 'kekrop-lab/agent-core/instructions';
const PARENT = 'kekrop-lab/agent-core';
const PARENT_ENC = encodeURIComponent(PARENT);
const OTHER_PROJECT = 'kekrop-lab/other/proj';
const OTHER_PROJECT_ENC = encodeURIComponent(OTHER_PROJECT);
const GROUP_IDS = { [PARENT]: 10, 'kekrop-lab': 9 };

fs.mkdirSync(path.join(workDir, 'sink'), { recursive: true });
fs.mkdirSync(path.join(workDir, 'outside'), { recursive: true });
const SINK_DIR = fs.realpathSync(path.join(workDir, 'sink'));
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
      roles: { architect: { username: 'kekrop-architect', patFile: 'architect.pat' }, devops: { username: 'kekrop-devops', patFile: 'devops.pat' } },
      secretSinkDirs: [SINK_DIR],
    },
    extra || {},
  );
}
const ON = baseConfig({ groupWrites: true });
const OFF = baseConfig();

// ---- stub GitLab -------------------------------------------------------------
const requestLog = [];
const issuedTokens = []; // every token the stub ever issued or leaked: nothing may carry any of them
let runners = new Map();
let nextId = 100;
let forceStatus = null; // one-shot { status, body }
let forceNextGetFail = false; // the next GET /runners/:id answers 500
let ghostIds = []; // ids the project list names but whose details answer 404
let onCreate = null; // hook run after a runner is created, before the answer

function leakToken(id) {
  const t = 'glrt-LEAKED-DETAIL-TOKEN-' + id;
  if (!issuedTokens.includes(t)) issuedTokens.push(t);
  return t;
}
function mkRunner(id, over) {
  return Object.assign(
    {
      id,
      description: 'runner ' + id,
      ip_address: '10.0.0.' + id,
      active: true,
      paused: false,
      is_shared: false,
      runner_type: 'project_type',
      name: 'gitlab-runner',
      online: true,
      status: 'online',
      contacted_at: '2026-10-24T10:00:00.000Z',
      maintenance_note: null,
      tag_list: [],
      run_untagged: true,
      locked: false,
      maximum_timeout: null,
      access_level: 'not_protected',
      version: '17.5.0',
      revision: 'abc',
      platform: 'linux',
      architecture: 'amd64',
      projects: [],
      groups: [],
    },
    over || {},
  );
}
const P3 = { id: 3, name: 'instructions', name_with_namespace: 'kekrop-lab / agent-core / instructions', path: 'instructions', path_with_namespace: PROJECT_PATH };
const P4 = { id: 4, name: 'proj', name_with_namespace: 'kekrop-lab / other / proj', path: 'proj', path_with_namespace: OTHER_PROJECT };
function resetStub() {
  requestLog.length = 0;
  forceStatus = null;
  onCreate = null;
  ghostIds = [];
  nextId = 100;
  runners = new Map();
  const add = (r) => runners.set(r.id, r);
  add(mkRunner(11, { tag_list: ['linux', 'docker'], run_untagged: false, access_level: 'ref_protected', projects: [P3], token: leakToken(11) }));
  add(mkRunner(12, { projects: [P3, P4], token: leakToken(12) }));
  add(mkRunner(13, { projects: [P4] }));
  add(mkRunner(14, { runner_type: 'group_type', groups: [{ id: 10, name: 'agent-core', web_url: 'http://x/groups/' + PARENT }], tag_list: ['grp'], token: leakToken(14) }));
  add(mkRunner(15, { runner_type: 'instance_type', is_shared: true }));
  add(mkRunner(16, { runner_type: 'group_type', groups: [{ id: 9, name: 'kekrop-lab', web_url: 'http://x/groups/kekrop-lab' }] }));
}

function short(r) {
  return {
    id: r.id, description: r.description, ip_address: r.ip_address, active: r.active, paused: r.paused, is_shared: r.is_shared,
    runner_type: r.runner_type, name: r.name, online: r.online, status: r.status,
  };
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
      res.end(status === 204 ? undefined : JSON.stringify(payload));
    };
    if (forceStatus) {
      const f = forceStatus;
      forceStatus = null;
      return send(f.status, f.body);
    }
    const p = u.pathname.replace(/^\/api\/v4/, '');
    let m;
    const typeFilter = u.searchParams.get('type');
    const filtered = (list) => list.filter((r) => !typeFilter || r.runner_type === typeFilter).map(short);
    if (req.method === 'GET' && (m = /^\/projects\/([^/]+)\/runners$/.exec(p))) {
      const id = m[1] === '3' || decodeURIComponent(m[1]) === PROJECT_PATH ? 3 : m[1] === '4' || decodeURIComponent(m[1]) === OTHER_PROJECT ? 4 : null;
      if (id === null) return send(404, { message: '404 Project Not Found' });
      const visible = Array.from(runners.values()).filter((r) => r.projects.some((x) => x.id === id) || r.runner_type === 'instance_type' || (id === 3 && r.groups.some((g) => g.id === 10)));
      return send(200, filtered(visible.concat(ghostIds.map((g) => mkRunner(g)))));
    }
    if (req.method === 'GET' && (m = /^\/groups\/([^/]+)\/runners$/.exec(p))) {
      const gid = GROUP_IDS[decodeURIComponent(m[1])];
      if (!gid) return send(404, { message: '404 Group Not Found' });
      return send(200, filtered(Array.from(runners.values()).filter((r) => r.groups.some((g) => g.id === gid))));
    }
    if (req.method === 'GET' && (m = /^\/groups\/([^/]+)$/.exec(p))) {
      const gid = GROUP_IDS[decodeURIComponent(m[1])];
      return gid ? send(200, { id: gid, full_path: decodeURIComponent(m[1]) }) : send(404, { message: '404 Group Not Found' });
    }
    if (req.method === 'GET' && (m = /^\/runners\/(\d+)$/.exec(p))) {
      if (forceNextGetFail) {
        forceNextGetFail = false;
        return send(500, { message: 'boom' });
      }
      const r = runners.get(Number(m[1]));
      return r ? send(200, r) : send(404, { message: '404 Runner Not Found' });
    }
    if (req.method === 'POST' && p === '/user/runners') {
      if (!body.runner_type || (!body.project_id && !body.group_id)) return send(400, { message: 'runner_type and project_id/group_id required' });
      const id = nextId++;
      const token = 'glrt-ISSUED-RUNNER-TOKEN-' + id + '-Zq9';
      issuedTokens.push(token);
      const r = mkRunner(id, {
        description: body.description || '',
        runner_type: body.runner_type,
        tag_list: body.tag_list || [],
        run_untagged: body.run_untagged !== false,
        access_level: body.access_level || 'not_protected',
        paused: body.paused === true,
        active: body.paused !== true,
        projects: body.project_id === 3 ? [P3] : [],
        groups: body.group_id ? [{ id: body.group_id, name: 'g', web_url: 'u' }] : [],
      });
      runners.set(id, r);
      if (onCreate) onCreate(id);
      return send(201, { id, token, token_expires_at: null });
    }
    if (req.method === 'PUT' && (m = /^\/runners\/(\d+)$/.exec(p))) {
      const r = runners.get(Number(m[1]));
      if (!r) return send(404, { message: '404 Runner Not Found' });
      if (body.description !== undefined) r.description = body.description;
      if (body.tag_list !== undefined) r.tag_list = body.tag_list;
      if (body.paused !== undefined) { r.paused = body.paused; r.active = !body.paused; }
      if (body.access_level !== undefined) r.access_level = body.access_level;
      return send(200, r);
    }
    if (req.method === 'DELETE' && (m = /^\/runners\/(\d+)$/.exec(p))) {
      return runners.delete(Number(m[1])) ? send(204) : send(404, { message: '404 Runner Not Found' });
    }
    if (req.method === 'POST' && (m = /^\/projects\/([^/]+)\/runners$/.exec(p))) {
      const pid = m[1] === '3' ? P3 : decodeURIComponent(m[1]) === OTHER_PROJECT ? P4 : null;
      const r = runners.get(body.runner_id);
      if (!pid || !r) return send(404, { message: '404 Not Found' });
      if (!r.projects.some((x) => x.id === pid.id)) r.projects.push(pid);
      return send(201, short(r));
    }
    if (req.method === 'DELETE' && (m = /^\/projects\/([^/]+)\/runners\/(\d+)$/.exec(p))) {
      const pid = m[1] === '3' ? 3 : decodeURIComponent(m[1]) === OTHER_PROJECT ? 4 : null;
      const r = runners.get(Number(m[2]));
      if (!pid || !r) return send(404, { message: '404 Not Found' });
      r.projects = r.projects.filter((x) => x.id !== pid);
      return send(204);
    }
    return send(404, { message: '404 Not Found' });
  });
});

function setConfig(cfg) {
  ctxLib.getProjectConfig = () => cfg;
}
function text(result) {
  return result && result.content && result.content[0] ? result.content[0].text : '';
}
function writes() {
  return requestLog.filter((r) => r.method !== 'GET');
}
function tokensIn(s) {
  return issuedTokens.filter((t) => s.includes(t));
}

async function callServer(env, calls) {
  const child = spawn(process.execPath, [path.join(mcpDir, 'server.cjs')], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => {
    out += d.toString('utf8');
  });
  child.stdin.write(calls.map((c, i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: c })).join('\n') + '\n');
  // Close stdin only after every response frame arrived, or the answer (and its journal line) is cut off.
  const deadline = Date.now() + 15000;
  while (out.split('\n').filter((l) => l.trim() !== '').length < calls.length && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  child.stdin.end();
  await new Promise((resolve) => child.on('close', resolve));
  return out;
}

let fileCounter = 0;
function sinkFile() {
  fileCounter += 1;
  return path.join(SINK_DIR, 'runner-' + fileCounter + '.token');
}

async function main() {
  await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
  const port = stub.address().port;
  const secretsDir = path.join(workDir, 'secrets');
  fs.mkdirSync(secretsDir, { recursive: true });
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');
  fs.writeFileSync(path.join(secretsDir, 'devops.pat'), 'test-stub-token-0987654321\n', 'utf8');
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = '3';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  resetStub();

  // ---- policy: who may call what (MCP-RUN-2, MCP-RUN-3) ------------------------
  const pinnedArgs = { runnerId: 11 };
  for (const n of TOOL_NAMES) {
    check('policy-architect-' + n, policy.checkToolPermission('architect', n, { level: 'group' }, {}).ok === true);
    check('policy-devops-pinned-' + n, policy.checkToolPermission('devops', n, pinnedArgs, {}).ok === true, JSON.stringify(policy.checkToolPermission('devops', n, pinnedArgs, {})));
    check('policy-devops-explicit-project-level-' + n, policy.checkToolPermission('devops', n, { level: 'project' }, {}).ok === true);
    for (const [label, args] of Object.entries({ 'group-level': { level: 'group' }, 'named-group': { group: PARENT }, 'other-project': { project: OTHER_PROJECT } })) {
      const r = policy.checkToolPermission('devops', n, args, {});
      check('policy-devops-refused-' + label + '-' + n, r.ok === false && r.rule === 'permission-narrow', JSON.stringify(r));
    }
    for (const role of ['coder', 'reviewer', 'qa', 'runner', 'tech-writer']) {
      check('policy-' + role + '-denied-' + n, policy.checkToolPermission(role, n, pinnedArgs, {}).ok === false);
    }
  }

  // ---- guard unit: project rule (MCP-RUN-3) -------------------------------------
  const gp = (cfg, project) => guardLib.resolveTargetProject(cfg, project);
  check('guard-project-omitted-is-pinned', gp(OFF).ok && gp(OFF).project === null);
  check('guard-project-pinned-path-needs-no-flag', gp(OFF, PROJECT_PATH).ok && gp(OFF, PROJECT_PATH).project === null);
  check('guard-project-other-needs-flag', gp(OFF, OTHER_PROJECT).ok === false && /groupWrites/.test(gp(OFF, OTHER_PROJECT).reason));
  check('guard-project-in-parent-group-ok', gp(ON, 'kekrop-lab/agent-core/sibling').ok && gp(ON, 'kekrop-lab/agent-core/sibling').project === 'kekrop-lab/agent-core/sibling');
  check('guard-project-in-higher-group-ok', gp(ON, OTHER_PROJECT).ok && gp(ON, OTHER_PROJECT).project === OTHER_PROJECT);
  for (const [name, p] of Object.entries({ outside: 'elsewhere/proj', prefix: 'kekrop-lab-two/proj', topLevelNoGroup: 'solo', dotdot: 'kekrop-lab/../x/y', dot: 'kekrop-lab/./y', empty: 'kekrop-lab//y', trailing: 'kekrop-lab/y/', blank: ' ' })) {
    check('guard-project-refuses-' + name, gp(ON, p).ok === false, JSON.stringify(gp(ON, p)));
  }
  check('guard-project-refuses-case-variant', gp(ON, 'Kekrop-Lab/other/proj').ok === false);

  // ---- guard through the tools: no request (MCP-RUN-3) -----------------------------
  const groupCalls = [
    ['list', {}], ['create', { sink: { file: sinkFile() } }], ['update', { runnerId: 14, paused: true }], ['del', { runnerId: 14 }],
  ];
  for (const [label, cfg] of [['absent', OFF], ['false', baseConfig({ groupWrites: false })]]) {
    setConfig(cfg);
    for (const [name, args] of groupCalls) {
      resetStub();
      const r = await T[name].handler(Object.assign({ level: 'group' }, args));
      check('guard-group-' + name + '-refused-' + label, r.isError === true && /groupWrites/.test(text(r)) && /mcp-gitlab-config\.json/.test(text(r)), text(r));
      check('guard-group-' + name + '-no-request-' + label, requestLog.length === 0, JSON.stringify(requestLog));
    }
    for (const name of ['enable', 'disable']) {
      resetStub();
      const r = await T[name].handler({ runnerId: 13, project: OTHER_PROJECT });
      check('guard-other-project-' + name + '-refused-' + label, r.isError === true && /groupWrites/.test(text(r)), text(r));
      check('guard-other-project-' + name + '-no-request-' + label, requestLog.length === 0, JSON.stringify(requestLog));
    }
  }
  setConfig(ON);
  for (const [name, args] of groupCalls) {
    for (const grp of ['kekrop-lab/other', PROJECT_PATH, 'kekrop-lab/agent']) {
      resetStub();
      const r = await T[name].handler(Object.assign({ level: 'group', group: grp }, args));
      check('guard-group-' + name + '-non-ancestor-refused-' + grp, r.isError === true && /ancestor/.test(text(r)), text(r));
      check('guard-group-' + name + '-non-ancestor-no-request-' + grp, requestLog.length === 0, JSON.stringify(requestLog));
    }
  }
  for (const name of ['enable', 'disable']) {
    for (const p of ['elsewhere/proj', 'kekrop-lab-two/proj', 'kekrop-lab/../x/y']) {
      resetStub();
      const r = await T[name].handler({ runnerId: 13, project: p });
      check('guard-project-' + name + '-outside-refused-' + p, r.isError === true && /ancestor group|well-formed/.test(text(r)), text(r));
      check('guard-project-' + name + '-outside-no-request-' + p, requestLog.length === 0, JSON.stringify(requestLog));
    }
  }
  // the project level never takes a group; a bad level is refused
  resetStub();
  check('scope-group-without-level-refused', (await T.list.handler({ group: PARENT })).isError === true && requestLog.length === 0);
  check('scope-bad-level-refused', (await T.list.handler({ level: 'instance' })).isError === true && requestLog.length === 0);

  // ---- list (MCP-RUN-4) -------------------------------------------------------------
  resetStub();
  const listed = await T.list.handler({});
  check('list-ok', listed.isError === false, text(listed));
  const lj = JSON.parse(text(listed));
  check('list-uses-project-path', requestLog[0].method === 'GET' && requestLog[0].path === '/api/v4/projects/3/runners', JSON.stringify(requestLog[0]));
  check('list-count', lj.runners.length === 4 && lj.level === 'project', text(listed));
  const r11 = lj.runners.find((r) => r.id === 11);
  check('list-attributes', r11 && r11.description === 'runner 11' && r11.type === 'project_type' && JSON.stringify(r11.tags) === '["linux","docker"]' && r11.runUntagged === false && r11.accessLevel === 'ref_protected' && r11.paused === false && r11.online === true && r11.status === 'online', JSON.stringify(r11));
  check('list-projects', r11 && JSON.stringify(r11.projects) === JSON.stringify([PROJECT_PATH]), JSON.stringify(r11));
  check('list-shared-runner-projects', JSON.stringify(lj.runners.find((r) => r.id === 12).projects) === JSON.stringify([PROJECT_PATH, OTHER_PROJECT]));
  check('list-instance-type', lj.runners.find((r) => r.id === 15).type === 'instance_type');
  check('list-paused-from-active-fallback', (() => {
    const r = require(path.join(toolsDir, 'lib', 'runner-support.cjs')).shapeRunner({ id: 1, active: false });
    return r.paused === true;
  })());
  check('list-never-a-token', tokensIn(text(listed)).length === 0 && !/token/i.test(text(listed)), text(listed));
  const filtered = await T.list.handler({ type: 'project_type' });
  check('list-type-filter-sent', requestLog.some((r) => /type=project_type/.test(r.query)) && JSON.parse(text(filtered)).runners.every((r) => r.type === 'project_type'), text(filtered));
  check('list-bad-type-refused', (await T.list.handler({ type: 'nope' })).isError === true);
  // a runner whose details GitLab refuses is kept, in its short form, flagged
  resetStub();
  ghostIds = [17];
  const gh = await T.list.handler({});
  const ghr = JSON.parse(text(gh)).runners.find((r) => r.id === 17);
  check('list-details-unavailable-kept-and-flagged', gh.isError === false && ghr && ghr.detailsUnavailable === true && ghr.type === 'project_type', text(gh));
  resetStub();
  // group level
  const gl = await T.list.handler({ level: 'group' });
  check('list-group-ok', gl.isError === false && JSON.parse(text(gl)).group === PARENT && JSON.parse(text(gl)).runners.some((r) => r.id === 14), text(gl));
  check('list-group-path', requestLog.some((r) => r.path === '/api/v4/groups/' + PARENT_ENC + '/runners'), JSON.stringify(requestLog));
  check('list-group-never-a-token', tokensIn(text(gl)).length === 0, text(gl));

  // ---- create (MCP-RUN-5, MCP-RUN-6, MCP-RUN-7) ---------------------------------------
  resetStub();
  const f1 = sinkFile();
  const c1 = await T.create.handler({ description: 'rt-a', tagList: ['linux', 'docker'], runUntagged: false, accessLevel: 'ref_protected', paused: true, sink: { file: f1 } });
  check('create-project-ok', c1.isError === false, text(c1));
  const post = requestLog.find((r) => r.method === 'POST');
  check('create-project-request', post && post.path === '/api/v4/user/runners' && post.body.runner_type === 'project_type' && post.body.project_id === 3 && post.body.description === 'rt-a' && JSON.stringify(post.body.tag_list) === '["linux","docker"]' && post.body.run_untagged === false && post.body.access_level === 'ref_protected' && post.body.paused === true && !('group_id' in post.body), JSON.stringify(post));
  const cj = JSON.parse(text(c1));
  check('create-result-metadata', cj.runner.id === 100 && cj.runner.description === 'rt-a' && cj.runner.type === 'project_type' && JSON.stringify(cj.runner.tags) === '["linux","docker"]' && cj.runner.accessLevel === 'ref_protected' && cj.runner.paused === true && cj.sink.sink === 'file' && cj.sink.path === fs.realpathSync(f1), text(c1));
  check('create-token-in-file-only', fs.readFileSync(f1, 'utf8') === issuedTokens[issuedTokens.length - 1] + '\n');
  check('create-result-has-no-token', tokensIn(text(c1)).length === 0 && !/glrt-/.test(text(c1)), text(c1));
  check('create-single-post-then-readback', writes().length === 1 && requestLog.length === 2 && requestLog[1].method === 'GET' && requestLog[1].path === '/api/v4/runners/100', JSON.stringify(requestLog));

  resetStub();
  const f2 = sinkFile();
  const c2 = await T.create.handler({ level: 'group', sink: { file: f2 } });
  check('create-group-ok', c2.isError === false, text(c2));
  const gpost = requestLog.find((r) => r.method === 'POST');
  check('create-group-request', gpost && gpost.body.runner_type === 'group_type' && gpost.body.group_id === 10 && !('project_id' in gpost.body), JSON.stringify(gpost));
  check('create-group-defaults-not-sent', gpost && !('tag_list' in gpost.body) && !('paused' in gpost.body) && !('access_level' in gpost.body) && !('run_untagged' in gpost.body), JSON.stringify(gpost && gpost.body));
  check('create-group-result-no-token', tokensIn(text(c2)).length === 0);
  // arguments omitted: the result reports what GitLab applied, not an empty field
  const c2j = JSON.parse(text(c2));
  check('create-omitted-args-report-gitlab-defaults', c2j.runner.accessLevel === 'not_protected' && c2j.runner.runUntagged === true && c2j.runner.paused === false && c2j.runner.type === 'group_type', text(c2));
  // the read-back failing after the token is stored keeps the success, with the asked-for values
  resetStub();
  const f2c = sinkFile();
  onCreate = () => { forceNextGetFail = true; };
  const c2c = await T.create.handler({ description: 'rb', sink: { file: f2c } });
  check('create-readback-failure-keeps-success', c2c.isError === false && JSON.parse(text(c2c)).runner.detailsUnavailable === true && fs.existsSync(f2c) && tokensIn(text(c2c)).length === 0, text(c2c));
  onCreate = null;
  forceNextGetFail = false;
  resetStub();
  const c2b = await T.create.handler({ level: 'group', group: 'kekrop-lab', sink: { file: sinkFile() } });
  check('create-group-explicit-ancestor', c2b.isError === false && requestLog.find((r) => r.method === 'POST').body.group_id === 9, text(c2b));

  // refusals before any request
  const refusals = {
    'variable-sink': { sink: { variable: { level: 'project', key: 'RUNNER_TOKEN' } } },
    'variable-sink-group': { sink: { variable: { level: 'group', key: 'RUNNER_TOKEN' } } },
    'no-sink': {},
    'empty-sink': { sink: {} },
    'both-sinks': { sink: { file: sinkFile(), variable: { level: 'project', key: 'K' } } },
    'outside-dir': { sink: { file: path.join(OUTSIDE_DIR, 'x.token') } },
    'relative-path': { sink: { file: 'x.token' } },
    'bad-access-level': { sink: { file: sinkFile() }, accessLevel: 'maybe' },
    'bad-tags': { sink: { file: sinkFile() }, tagList: 'linux' },
    'bad-paused': { sink: { file: sinkFile() }, paused: 'yes' },
  };
  for (const [name, args] of Object.entries(refusals)) {
    resetStub();
    const r = await T.create.handler(args);
    check('create-refused-' + name, r.isError === true, text(r));
    check('create-refused-no-request-' + name, requestLog.length === 0, JSON.stringify(requestLog));
    check('create-refused-not-lost-' + name, !/ISSUED AND LOST/.test(text(r)) && !JSON.parse(text(r)).secretIssuedAndLost, text(r));
  }
  resetStub();
  check('create-variable-sink-names-rule', /file sink/.test(text(await T.create.handler(refusals['variable-sink']))));
  const existing = sinkFile();
  fs.writeFileSync(existing, 'old-content\n');
  resetStub();
  const ce = await T.create.handler({ sink: { file: existing } });
  check('create-existing-file-refused-no-request', ce.isError === true && requestLog.length === 0 && fs.readFileSync(existing, 'utf8') === 'old-content\n', text(ce));

  // the write fails after the runner was created: issued-and-lost, token not in the text
  resetStub();
  const f3 = sinkFile();
  onCreate = () => fs.writeFileSync(f3, 'appeared meanwhile\n'); // the link into place then fails with EEXIST
  const cl = await T.create.handler({ description: 'lost', sink: { file: f3 } });
  check('create-lost-is-error', cl.isError === true && JSON.parse(text(cl)).secretIssuedAndLost === true, text(cl));
  check('create-lost-names-runner-and-recovery', /runner 100/.test(text(cl)) && /runner_delete/.test(text(cl)), text(cl));
  check('create-lost-no-token', tokensIn(text(cl)).length === 0 && !/glrt-/.test(text(cl)), text(cl));
  check('create-lost-leaves-other-file', fs.readFileSync(f3, 'utf8') === 'appeared meanwhile\n');

  // ---- update (MCP-RUN-8) ---------------------------------------------------------------
  resetStub();
  const u1 = await T.update.handler({ runnerId: 11, tagList: ['arm'], paused: true });
  check('update-ok', u1.isError === false, text(u1));
  const put = requestLog.find((r) => r.method === 'PUT');
  check('update-sends-only-named-fields', put && put.path === '/api/v4/runners/11' && JSON.stringify(Object.keys(put.body).sort()) === '["paused","tag_list"]' && put.body.paused === true, JSON.stringify(put));
  const uj = JSON.parse(text(u1));
  check('update-result-metadata', uj.runner.id === 11 && uj.runner.paused === true && JSON.stringify(uj.runner.tags) === '["arm"]' && uj.runner.accessLevel === 'ref_protected', text(u1));
  check('update-never-a-token', tokensIn(text(u1)).length === 0, text(u1));
  resetStub();
  const u2 = await T.update.handler({ runnerId: 11, accessLevel: 'not_protected', description: 'new' });
  check('update-access-and-description', u2.isError === false && requestLog.find((r) => r.method === 'PUT').body.access_level === 'not_protected' && runners.get(11).description === 'new');
  for (const [name, args] of Object.entries({ 'nothing-named': { runnerId: 11 }, 'bad-id': { runnerId: 0 }, 'string-id': { runnerId: '11', paused: true }, 'bad-access': { runnerId: 11, accessLevel: 'x' }, 'bad-paused': { runnerId: 11, paused: 'no' }, 'empty-tag': { runnerId: 11, tagList: [''] } })) {
    resetStub();
    const r = await T.update.handler(args);
    check('update-refused-' + name, r.isError === true && requestLog.length === 0, text(r));
  }
  // scope: other project's runner, instance runner, group runner at project level, missing runner
  for (const [name, id] of Object.entries({ 'other-project-runner': 13, 'instance-runner': 15, 'group-runner-at-project-level': 14 })) {
    resetStub();
    const r = await T.update.handler({ runnerId: id, paused: true });
    check('update-scope-refused-' + name, r.isError === true && /not a project runner of the pinned project/.test(text(r)), text(r));
    check('update-scope-no-write-' + name, writes().length === 0, JSON.stringify(requestLog));
  }
  resetStub();
  const um = await T.update.handler({ runnerId: 999, paused: true });
  check('update-missing-runner-reported', um.isError === true && /does not exist/.test(text(um)) && writes().length === 0, text(um));
  resetStub();
  setConfig(ON);
  const ug = await T.update.handler({ runnerId: 14, level: 'group', paused: true });
  check('update-group-runner-ok', ug.isError === false && requestLog.some((r) => r.method === 'PUT' && r.path === '/api/v4/runners/14'), text(ug));
  resetStub();
  const ugw = await T.update.handler({ runnerId: 11, level: 'group', paused: true });
  check('update-group-scope-refuses-project-runner', ugw.isError === true && /not a group runner of group/.test(text(ugw)) && writes().length === 0, text(ugw));
  resetStub();
  const ugo = await T.update.handler({ runnerId: 16, level: 'group', paused: true });
  check('update-group-scope-refuses-other-group-runner', ugo.isError === true && writes().length === 0, text(ugo));

  // a project runner shared with another project is refused for update too (same rule as delete)
  resetStub();
  const ush = await T.update.handler({ runnerId: 12, paused: true });
  check('update-shared-runner-refused', ush.isError === true && /also enabled on/.test(text(ush)) && text(ush).includes(OTHER_PROJECT) && /runner_disable_for_project/.test(text(ush)) && writes().length === 0 && runners.get(12).paused === false, text(ush));

  // ---- delete (MCP-RUN-9) ------------------------------------------------------------------
  resetStub();
  const d1 = await T.del.handler({ runnerId: 11 });
  check('delete-ok', d1.isError === false && JSON.parse(text(d1)).deleted === 11 && !runners.has(11), text(d1));
  check('delete-sends-delete', requestLog.some((r) => r.method === 'DELETE' && r.path === '/api/v4/runners/11'));
  resetStub();
  const d2 = await T.del.handler({ runnerId: 12 });
  check('delete-shared-runner-refused', d2.isError === true && /also enabled on/.test(text(d2)) && text(d2).includes(OTHER_PROJECT) && /runner_disable_for_project/.test(text(d2)) && runners.has(12) && writes().length === 0, text(d2));
  for (const [name, id] of Object.entries({ 'other-project-runner': 13, 'instance-runner': 15 })) {
    resetStub();
    const r = await T.del.handler({ runnerId: id });
    check('delete-scope-refused-' + name, r.isError === true && runners.has(id) && writes().length === 0, text(r));
  }
  resetStub();
  const dm = await T.del.handler({ runnerId: 999 });
  check('delete-missing-reported-not-success', dm.isError === true && /does not exist/.test(text(dm)) && !/"deleted"/.test(text(dm)), text(dm));
  resetStub();
  const dg = await T.del.handler({ runnerId: 14, level: 'group' });
  check('delete-group-runner-ok', dg.isError === false && !runners.has(14), text(dg));
  check('delete-bad-id-refused', (await T.del.handler({ runnerId: -1 })).isError === true);

  // ---- enable / disable (MCP-RUN-10) ----------------------------------------------------------
  resetStub();
  runners.get(13).projects = [P4];
  const e1 = await T.enable.handler({ runnerId: 13 });
  check('enable-pinned-ok', e1.isError === false, text(e1));
  const ep = requestLog.find((r) => r.method === 'POST');
  check('enable-pinned-request', ep && ep.path === '/api/v4/projects/3/runners' && ep.body.runner_id === 13, JSON.stringify(ep));
  check('enable-pinned-effect', runners.get(13).projects.some((x) => x.id === 3));
  check('enable-never-a-token', tokensIn(text(e1)).length === 0);
  resetStub();
  const x1 = await T.disable.handler({ runnerId: 12 });
  check('disable-pinned-ok', x1.isError === false && JSON.parse(text(x1)).disabled === 12, text(x1));
  check('disable-pinned-request', requestLog.some((r) => r.method === 'DELETE' && r.path === '/api/v4/projects/3/runners/12'));
  check('disable-keeps-the-runner', runners.has(12) && !runners.get(12).projects.some((x) => x.id === 3));
  resetStub();
  setConfig(ON);
  const e2 = await T.enable.handler({ runnerId: 11, project: OTHER_PROJECT });
  check('enable-other-project-ok', e2.isError === false && requestLog.some((r) => r.method === 'POST' && r.path === '/api/v4/projects/' + OTHER_PROJECT_ENC + '/runners'), text(e2));
  resetStub();
  const x2 = await T.disable.handler({ runnerId: 13, project: OTHER_PROJECT });
  check('disable-other-project-ok', x2.isError === false && requestLog.some((r) => r.method === 'DELETE' && r.path === '/api/v4/projects/' + OTHER_PROJECT_ENC + '/runners/13'), text(x2));
  resetStub();
  const e3 = await T.enable.handler({ runnerId: 999 });
  check('enable-missing-runner-is-error', e3.isError === true, text(e3));
  setConfig(OFF);
  resetStub();
  const e4 = await T.enable.handler({ runnerId: 13, project: PROJECT_PATH });
  check('enable-pinned-path-needs-no-flag', e4.isError === false, text(e4));
  check('enable-bad-id-refused', (await T.enable.handler({ runnerId: 'x' })).isError === true && (await T.disable.handler({})).isError === true);
  setConfig(ON);

  // ---- a bare 403 names the role (MCP-RUN-11) -------------------------------------------------------
  const roleCases = [
    ['list-project', () => T.list.handler({}), /Maintainer/, /project/i],
    ['create-project', () => T.create.handler({ sink: { file: sinkFile() } }), /Maintainer/, /create_runner/],
    ['update-project', () => T.update.handler({ runnerId: 11, paused: true }), /Maintainer/, /project/i],
    ['delete-project', () => T.del.handler({ runnerId: 11 }), /Maintainer/, /project/i],
    ['enable-project', () => T.enable.handler({ runnerId: 11 }), /Maintainer/, /project/i],
    ['disable-project', () => T.disable.handler({ runnerId: 12 }), /Maintainer/, /project/i],
    ['list-group', () => T.list.handler({ level: 'group' }), /Owner/, /group/i],
    ['create-group', () => T.create.handler({ level: 'group', sink: { file: sinkFile() } }), /Owner/, /group/i],
    ['update-group', () => T.update.handler({ runnerId: 14, level: 'group', paused: true }), /Owner/, /group/i],
    ['delete-group', () => T.del.handler({ runnerId: 14, level: 'group' }), /Owner/, /group/i],
  ];
  for (const [label, call, re1, re2] of roleCases) {
    resetStub();
    forceStatus = { status: 403, body: { message: '403 Forbidden' } };
    const r = await call();
    check('role-403-' + label, r.isError === true && re1.test(text(r)) && re2.test(text(r)), text(r));
    check('role-403-no-token-' + label, tokensIn(text(r)).length === 0);
  }
  resetStub();
  forceStatus = { status: 500, body: { message: 'boom' } };
  const r500 = await T.list.handler({});
  check('role-500-not-rewritten', r500.isError === true && !/Maintainer|Owner/.test(text(r500)), text(r500));

  // ---- the real server: result and call journal hold no token (the token rule of MCP-RUN-7) ---------------
  resetStub();
  const cfgPath = path.join(workDir, 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify(ON), 'utf8');
  const logDir = path.join(workDir, 'logs');
  const envFor = (role) => Object.assign({}, process.env, { MCP_GITLAB_PROJECT_CONFIG: cfgPath, MCP_GITLAB_LOG_DIR: logDir, MCP_GITLAB_ROLE: role });
  const fa = sinkFile();
  const out1 = await callServer(envFor('architect'), [
    { name: 'runner_create', arguments: { description: 'via-server', tagList: ['x'], sink: { file: fa } } },
    { name: 'runner_list', arguments: {} },
  ]);
  const fb = sinkFile();
  onCreate = () => fs.writeFileSync(fb, 'appeared meanwhile\n');
  const out2 = await callServer(envFor('architect'), [{ name: 'runner_create', arguments: { sink: { file: fb } } }]);
  onCreate = null;
  const out3 = await callServer(envFor('architect'), [{ name: 'runner_create', arguments: { sink: { variable: { level: 'project', key: 'RUNNER_TOKEN' } } } }]);
  forceStatus = { status: 403, body: { message: '403 Forbidden' } };
  const out4 = await callServer(envFor('architect'), [{ name: 'runner_create', arguments: { sink: { file: sinkFile() } } }]);
  check('server-create-ok', /"id":100/.test(out1.replace(/\\"/g, '"')) && !out1.includes('"isError":true'), out1);
  check('server-lost-flagged', /secretIssuedAndLost/.test(out2), out2);
  check('server-variable-sink-refused', /"isError":true/.test(out3), out3);
  check('server-403-names-role', /Maintainer/.test(out4), out4);
  const allOut = [out1, out2, out3, out4].join('\n');
  check('server-output-no-token', tokensIn(allOut).length === 0 && !/glrt-/.test(allOut), allOut);
  const journalFile = path.join(logDir, 'architect-journal.log');
  const journal = fs.existsSync(journalFile) ? fs.readFileSync(journalFile, 'utf8') : '';
  check('server-journal-written', /runner_create/.test(journal), journal);
  check('server-journal-no-token', tokensIn(journal).length === 0 && !/glrt-/.test(journal), journal);
  const logsText = fs.existsSync(logDir) ? fs.readdirSync(logDir).map((f) => fs.readFileSync(path.join(logDir, f), 'utf8')).join('\n') : '';
  check('server-no-log-file-has-token', tokensIn(logsText).length === 0 && !/glrt-/.test(logsText));
  check('server-file-sink-holds-token', /^glrt-ISSUED-RUNNER-TOKEN-\d+-Zq9\n$/.test(fs.readFileSync(fa, 'utf8')));

  // the DevOps server: pinned project served, group level refused by the permission gate
  resetStub();
  const dout = await callServer(envFor('devops'), [
    { name: 'runner_list', arguments: {} },
    { name: 'runner_list', arguments: { level: 'group' } },
    { name: 'runner_enable_for_project', arguments: { runnerId: 13, project: OTHER_PROJECT } },
    { name: 'runner_create', arguments: { level: 'group', sink: { file: sinkFile() } } },
  ]);
  const frames = dout.split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l));
  const byId = (id) => JSON.stringify(frames.find((f) => f.id === id) || {});
  check('devops-server-list-pinned-served', !/"isError":true/.test(byId(1)) && /runners/.test(byId(1)), byId(1));
  for (const id of [2, 3, 4]) {
    check('devops-server-group-or-project-refused-' + id, /"isError":true/.test(byId(id)) && /pinned project/.test(byId(id)), byId(id));
  }
  check('devops-server-refused-calls-made-no-group-request', !requestLog.some((r) => /groups|other/.test(r.path) || r.method !== 'GET'), JSON.stringify(requestLog));

  // the DevOps core carries the registration rule (MCP-RUN-12): token read inside the command, never printed, verified with runner_list
  const skill = fs.readFileSync(path.join(mcpDir, "..", "..", "core", "skills", "devops", "SKILL.md"), "utf8");
  check("devops-skill-registration-reads-token-inside-command", skill.includes("gitlab-runner register --token \"$(cat <file>)\""), "SKILL.md lacks the register command");
  check("devops-skill-registration-never-prints", /never print, echo or log the value/.test(skill));
  check("devops-skill-registration-verifies-with-runner-list", /runner_list/.test(skill) && /listed and online/.test(skill));

  // the registered tool set
  const registered = fs.readdirSync(toolsDir).filter((f) => f.startsWith('runner-')).sort();
  check('runner-tools-exactly-six', registered.length === 6, registered.join(','));

  stub.close();
  if (failures.length > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failures.length + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-runners.test.sh cases passed (DevOps limited to the pinned project and every other execution role denied; group and other-project calls refused with no request ' +
      'while groupWrites is off, for a non-ancestor group and for a project outside the ancestors; list shapes attributes and projects and never a token; create sends the per-level body, ' +
      'writes the token to the file sink only, refuses a variable sink and every bad sink with no request, and reports a failed write as issued-and-lost; update/delete/enable/disable ' +
      'check the runner against the call scope; a bare 403 names Maintainer or Owner; result, error and the real server\'s call journal hold no token)\n',
  );
}

main().catch((e) => {
  stub.close();
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

MCP_DIR="$MCP_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
