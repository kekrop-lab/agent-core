#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the shared secret sink (tooling/mcp-gitlab/tools/lib/secret-sink.cjs)
# and the `secretSinkDirs` config key (policy.cjs validateProjectConfig). Lives
# at the repository ROOT, outside every vendored layer, like the rest of the
# tests/mcp-gitlab-* family; the glob line in scripts/ci-test-groups/core.list
# picks it up.
#
# Self-contained: NO real network call and NO real token. A stub HTTP server on
# loopback plays GitLab CE (project and group variable endpoints with their real
# response shapes, `hidden` flag included). The module is require()d and called
# directly; one section drives the real server.cjs as a subprocess, with a
# fixture tool dir (MCP_GITLAB_TOOLS_DIR) that calls the module, to read the
# call journal.
#
# Symlink cases need an OS that lets the test user create a symlink; where it
# cannot (Windows without the privilege) they are skipped and a "SKIP symlink"
# line says so. Only portable fs calls are used (no GNU-only flags).
#
# Cases:
#   config   secretSinkDirs validation (array of unique absolute paths)
#   file     absent/empty allowlist refuses; a ".." escape, a relative path, the
#            directory itself, a symlinked directory and a symlinked file pointing
#            outside are refused with no network call; create writes value+"\n"
#            (0600 on POSIX, no temp file left); an existing file is refused on
#            create and replaced on rotate; a failing rename leaves the old file
#            intact and gives the issued-then-lost error
#   variable a create is refused when the key+scope already exists at that level
#            (project and group), a rotate replaces it; group sink refused with
#            groupWrites off (no request); project and
#            group sinks create then update a masked-and-hidden variable; a
#            failing write (GitLab echoing the value) gives the lost error
#   redact   result, error text and the real server's call journal hold no
#            part of the value on success, refusal and loss
#
# Usage: sh tests/mcp-gitlab-secret-sink.test.sh
# Exit: 0 and one OK line on a clean run; every failed case listed otherwise.
#
# Docs facts checked here (docs/mcp):
#   MCP-CONF-18 — secretSinkDirs is an optional array of absolute paths, validated at startup
#   MCP-SINK-1 — the module takes an issued secret into exactly one of two sinks and exposes no tool
#   MCP-SINK-2 — a file sink writes only under a listed directory, checked before any network call
#   MCP-SINK-3 — a sink refuses an existing target (file, or variable of the same key and scope) unless the caller is a rotate
#   MCP-SINK-4 — a file sink writes a temporary file, then renames it over the target
#   MCP-SINK-5 — a variable sink creates a masked and hidden variable at project or group level
#   MCP-SINK-6 — a failure after issue says the secret is lost and names the item and the recovery
#   MCP-SINK-7 — the value never appears in a result, an error or the call journal
#   MCP-SINK-8 — Windows has no 0600; the allowlisted directory's ACL protects the file
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"

[ -f "$MCP_DIR/tools/lib/secret-sink.cjs" ] || { echo "ERROR: secret-sink.cjs not found under $MCP_DIR/tools/lib" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-secret-sink-test.$$)"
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

const ctxLib = require(path.join(mcpDir, 'context.cjs'));
const policy = require(path.join(mcpDir, 'policy.cjs'));
const sinkLib = require(path.join(mcpDir, 'tools', 'lib', 'secret-sink.cjs'));

const failures = [];
const skips = [];
function check(label, cond, detail) {
  if (!cond) failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
}

const PROJECT_PATH = 'kekrop-lab/agent-core/instructions';
const PARENT = 'kekrop-lab/agent-core';
const PARENT_ENC = encodeURIComponent(PARENT);
const SECRET = 'glpat-Zq9SecretVALUE77xy';
const ITEM = 'project access token id 42 "deploy-bot"';

fs.mkdirSync(path.join(workDir, 'allowed'), { recursive: true });
const OUTSIDE = (() => {
  fs.mkdirSync(path.join(workDir, 'outside'), { recursive: true });
  return fs.realpathSync(path.join(workDir, 'outside'));
})();
const ALLOWED_DIR = fs.realpathSync(path.join(workDir, 'allowed'));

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
const CFG = baseConfig({ secretSinkDirs: [ALLOWED_DIR], groupWrites: true });
function setConfig(cfg) {
  ctxLib.getProjectConfig = () => cfg;
}

// ---- stub GitLab (CE response shapes: `hidden` present, a hidden value never returned) ----
const requestLog = [];
const store = new Map(); // "project|key|scope" or "group|key|scope" -> record
let echoValueOnWrite = false;
let forbidReads = false; // every GET answers 403, as for a token below the role floor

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
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
    };
    const m = /^\/api\/v4\/(projects\/3|groups\/[^/]+)\/variables(\/.*)?$/.exec(u.pathname);
    if (!m) return send(404, { message: '404 Not Found' });
    const level = m[1] === 'projects/3' ? 'project' : 'group';
    const rest = m[2] || '';
    if (forbidReads && req.method === 'GET') return send(403, { message: '403 Forbidden' });
    const scope = u.searchParams.get('filter[environment_scope]') || '*';
    if (rest === '' && req.method === 'POST') {
      if (echoValueOnWrite) return send(400, { message: { value: ['is invalid: ' + body.value] } });
      // CE refuses a second variable with the same key and scope (400, key taken).
      if (store.has(level + '|' + body.key + '|' + (body.environment_scope || '*'))) {
        return send(400, { message: { key: ['(' + (body.environment_scope || '*') + ') has already been taken'] } });
      }
      const rec = {
        variable_type: body.variable_type,
        key: body.key,
        hidden: body.masked_and_hidden === true,
        protected: body.protected === true,
        masked: body.masked === true,
        raw: body.raw === true,
        environment_scope: body.environment_scope || '*',
        description: null,
      };
      if (!rec.hidden) rec.value = body.value;
      store.set(level + '|' + rec.key + '|' + rec.environment_scope, rec);
      return send(201, rec);
    }
    const key = decodeURIComponent(rest.slice(1));
    const existing = store.get(level + '|' + key + '|' + scope);
    if (!existing) return send(404, { message: '404 Variable Not Found' });
    if (req.method === 'GET') return send(200, existing);
    if (req.method === 'PUT') {
      if (echoValueOnWrite) return send(400, { message: { value: ['is invalid: ' + body.value] } });
      const next = Object.assign({}, existing);
      if (typeof body.protected === 'boolean') next.protected = body.protected;
      store.set(level + '|' + key + '|' + scope, next);
      return send(200, next);
    }
    return send(405, { message: 'method not allowed' });
  });
});

function resetStub() {
  requestLog.length = 0;
  store.clear();
  echoValueOnWrite = false;
  forbidReads = false;
}

// A mutated module may delete a file: read it as null so the case turns into a FAIL line, not a crash.
function rd(p) {
  try {
    return fs.readFileSync(p, 'utf8');
  } catch (e) {
    return null;
  }
}

function listDir(dir) {
  return fs.readdirSync(dir).sort();
}

function freshAllowed() {
  fs.rmSync(ALLOWED_DIR, { recursive: true, force: true });
  fs.mkdirSync(ALLOWED_DIR, { recursive: true });
}

/** Runs writeSecretToSink; returns {meta} or {err}. */
async function attempt(sink, opts) {
  try {
    return { meta: await sinkLib.writeSecretToSink(sink, SECRET, Object.assign({ itemLabel: ITEM }, opts || {})) };
  } catch (e) {
    return { err: e };
  }
}

function leaks(x) {
  return String(x).includes(SECRET) || String(x).includes('Zq9SecretVALUE77');
}

async function callServer(env, calls) {
  const child = spawn(process.execPath, [path.join(mcpDir, 'server.cjs')], { env, stdio: ['pipe', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => {
    out += d.toString('utf8');
  });
  child.stdin.write(calls.map((c, i) => JSON.stringify({ jsonrpc: '2.0', id: i + 1, method: 'tools/call', params: c })).join('\n') + '\n');
  // The handler is async: close stdin only after every response frame has arrived.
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

  const abs = path.join(workDir, 'cfg-abs');
  const isAbs = (p) => path.isAbsolute(p);

  // ---- config: secretSinkDirs (MCP-CONF-18) --------------------------------------
  const v = (extra) => policy.validateProjectConfig(baseConfig(extra));
  check('config-absent-valid', v().ok === true);
  check('config-empty-valid', v({ secretSinkDirs: [] }).ok === true);
  check('config-absolute-valid', v({ secretSinkDirs: [abs, path.join(abs, 'other')] }).ok === true);
  for (const [name, bad] of Object.entries({
    string: abs,
    object: {},
    nul: null,
    number: [5],
    emptyEntry: [''],
    blankEntry: ['  '],
    relative: ['relative/dir'],
    dotRelative: ['./dir'],
    duplicate: [abs, abs],
    duplicateTrailingSep: [abs, abs + path.sep],
  })) {
    const r = v({ secretSinkDirs: bad });
    check('config-refuses-' + name, r.ok === false && /secretSinkDirs/.test(r.reason || ''), JSON.stringify(r));
  }
  check('config-abs-helper-sane', isAbs(abs));

  // ---- file: absent / empty allowlist refuses every file sink (MCP-SINK-2) ---------
  freshAllowed();
  const target = path.join(ALLOWED_DIR, 'tok.secret');
  for (const [label, cfg] of [['absent', baseConfig({ groupWrites: true })], ['empty', baseConfig({ secretSinkDirs: [] })]]) {
    setConfig(cfg);
    resetStub();
    const c = (await sinkLib.checkSecretSink({ file: target }, { isRotate: false }));
    check('file-' + label + '-allowlist-refused', c.ok === false && /secretSinkDirs/.test(c.reason), JSON.stringify(c));
    check('file-' + label + '-refusal-not-lost-wording', c.ok === false && !/ISSUED AND LOST/.test(c.reason));
    const w = await attempt({ file: target });
    check('file-' + label + '-write-throws', w.err instanceof sinkLib.SecretIssuedLostError && !leaks(w.err.message), String(w.err));
    check('file-' + label + '-nothing-written', listDir(ALLOWED_DIR).length === 0, listDir(ALLOWED_DIR).join(','));
    check('file-' + label + '-no-request', requestLog.length === 0);
  }

  // ---- file: path escapes refused (MCP-SINK-2) --------------------------------------
  setConfig(CFG);
  resetStub();
  const refusedPaths = {
    dotdot: ALLOWED_DIR + path.sep + '..' + path.sep + 'outside' + path.sep + 'x.secret',
    dotdotDeep: path.join(ALLOWED_DIR, 'sub', '..', '..', 'outside', 'x.secret'),
    relative: 'tok.secret',
    relativeDot: '.' + path.sep + 'tok.secret',
    dirItself: ALLOWED_DIR,
    dirItselfSlash: ALLOWED_DIR + path.sep,
    parentOfAllowed: path.dirname(ALLOWED_DIR),
    siblingPrefix: ALLOWED_DIR + '-evil' + path.sep + 'x.secret',
    missingParent: path.join(ALLOWED_DIR, 'no-such-dir', 'x.secret'),
    nul: path.join(ALLOWED_DIR, 'a\0b'),
    empty: '',
  };
  // The sibling must EXIST, or the path would be refused for its missing parent and never reach the containment
  // test: a prefix-match bug in isInside ("/a/sinks" vs "/a/sinks-evil") must be what turns this case red.
  const SIBLING = ALLOWED_DIR + '-evil';
  fs.mkdirSync(SIBLING, { recursive: true });
  for (const [name, p] of Object.entries(refusedPaths)) {
    const c = (await sinkLib.checkSecretSink({ file: p }, { isRotate: true }));
    check('escape-' + name + '-refused', c.ok === false, JSON.stringify(c));
    check('escape-' + name + '-no-lost-wording', c.ok === false && !/ISSUED AND LOST/.test(c.reason), JSON.stringify(c));
    if (['dotdot', 'dotdotDeep', 'dirItself', 'dirItselfSlash', 'parentOfAllowed', 'siblingPrefix'].includes(name)) {
      check('escape-' + name + '-refused-by-containment-check', c.ok === false && /not inside/.test(c.reason), JSON.stringify(c));
    }
  }
  check('escape-sibling-nothing-written', listDir(SIBLING).length === 0);
  fs.rmdirSync(SIBLING);
  check('escape-none-wrote-outside', listDir(OUTSIDE).length === 0 && listDir(ALLOWED_DIR).length === 0);
  check('escape-no-request', requestLog.length === 0);
  // a refusal through the write call is still a clean throw, never a write
  const wr = await attempt({ file: refusedPaths.dotdot });
  check('escape-write-throws-writes-nothing', wr.err instanceof sinkLib.SecretIssuedLostError && listDir(OUTSIDE).length === 0);

  // ---- file: symlinks pointing outside refused (MCP-SINK-2) -------------------------
  let canLink = true;
  try {
    try {
      fs.symlinkSync(OUTSIDE, path.join(ALLOWED_DIR, 'linkdir'), 'dir');
    } catch (e) {
      // Windows without the symlink privilege can still create a directory junction, which realpath resolves alike.
      if (process.platform !== 'win32') throw e;
      fs.symlinkSync(OUTSIDE, path.join(ALLOWED_DIR, 'linkdir'), 'junction');
    }
  } catch (e) {
    canLink = false;
    skips.push('SKIP symlink cases: this OS/user cannot create a symlink (' + (e && e.code) + ')');
  }
  if (canLink) {
    const viaDir = path.join(ALLOWED_DIR, 'linkdir', 'x.secret');
    for (const rot of [false, true]) {
      const c = (await sinkLib.checkSecretSink({ file: viaDir }, { isRotate: rot }));
      check('symlink-dir-outside-refused-rotate-' + rot, c.ok === false && /secretSinkDirs/.test(c.reason), JSON.stringify(c));
    }
    check('symlink-dir-nothing-written-outside', listDir(OUTSIDE).length === 0);
    // a link inside the allowlist that points to a file outside it
    fs.writeFileSync(path.join(OUTSIDE, 'victim.txt'), 'victim\n');
    let fileLink = true;
    try {
      fs.symlinkSync(path.join(OUTSIDE, 'victim.txt'), path.join(ALLOWED_DIR, 'filelink'), 'file');
    } catch (e) {
      fileLink = false;
      skips.push('SKIP symlink-to-file cases: this OS/user can only create directory junctions (' + (e && e.code) + ')');
    }
    if (fileLink) {
      for (const rot of [false, true]) {
        const c = (await sinkLib.checkSecretSink({ file: path.join(ALLOWED_DIR, 'filelink') }, { isRotate: rot }));
        check('symlink-file-outside-refused-rotate-' + rot, c.ok === false, JSON.stringify(c));
        const w = await attempt({ file: path.join(ALLOWED_DIR, 'filelink') }, { isRotate: rot });
        check('symlink-file-outside-write-throws-' + rot, w.err instanceof sinkLib.SecretIssuedLostError);
      }
      check('symlink-file-victim-untouched', rd(path.join(OUTSIDE, 'victim.txt')) === 'victim\n');
      fs.unlinkSync(path.join(ALLOWED_DIR, 'filelink'));
      fs.unlinkSync(path.join(OUTSIDE, 'victim.txt'));
    }
    fs.rmSync(path.join(OUTSIDE, 'victim.txt'), { force: true });
    // a dangling link cannot be judged and is refused
    try {
      fs.symlinkSync(path.join(OUTSIDE, 'gone'), path.join(ALLOWED_DIR, 'dangling'), 'file');
      const c = (await sinkLib.checkSecretSink({ file: path.join(ALLOWED_DIR, 'dangling') }, { isRotate: true }));
      check('symlink-dangling-refused', c.ok === false, JSON.stringify(c));
      fs.unlinkSync(path.join(ALLOWED_DIR, 'dangling'));
    } catch (e) {
      // creating the extra link failed: the cases above already covered the OS capability
    }
    // a link that stays INSIDE the allowlist is fine
    fs.mkdirSync(path.join(ALLOWED_DIR, 'real'));
    try {
      fs.symlinkSync(path.join(ALLOWED_DIR, 'real'), path.join(ALLOWED_DIR, 'innerlink'), 'dir');
    } catch (e) {
      fs.symlinkSync(path.join(ALLOWED_DIR, 'real'), path.join(ALLOWED_DIR, 'innerlink'), 'junction');
    }
    const inner = (await sinkLib.checkSecretSink({ file: path.join(ALLOWED_DIR, 'innerlink', 'ok.secret') }, { isRotate: false }));
    check('symlink-inside-allowlist-accepted', inner.ok === true && inner.plan.target === path.join(ALLOWED_DIR, 'real', 'ok.secret'), JSON.stringify(inner));
    fs.rmSync(path.join(ALLOWED_DIR, 'innerlink'), { recursive: true, force: true });
    fs.rmdirSync(path.join(ALLOWED_DIR, 'real'));
    // recursive+force removes the link itself on POSIX and a junction on Windows, never the target's contents
    fs.rmSync(path.join(ALLOWED_DIR, 'linkdir'), { recursive: true, force: true });
    check('symlink-cleanup-outside-intact', listDir(OUTSIDE).length === 0);
  }

  // ---- file: create (MCP-SINK-4, MCP-SINK-7) ----------------------------------------
  freshAllowed();
  resetStub();
  const created = await attempt({ file: target });
  check('create-ok', created.meta && created.meta.sink === 'file' && created.meta.path === target && created.meta.action === 'created', JSON.stringify(created.meta) + String(created.err));
  check('create-content-is-value-plus-one-newline', rd(target) === SECRET + '\n');
  check('create-no-temp-left', listDir(ALLOWED_DIR).join(',') === 'tok.secret', listDir(ALLOWED_DIR).join(','));
  check('create-result-has-no-value', created.meta && !leaks(JSON.stringify(created.meta)));
  if (process.platform !== 'win32') {
    check('create-mode-0600', (fs.statSync(target).mode & 0o777) === 0o600, (fs.statSync(target).mode & 0o777).toString(8));
  }
  check('create-no-request', requestLog.length === 0);

  // ---- file: existing refused on create, replaced on rotate (MCP-SINK-3) ---------------
  const pre = (await sinkLib.checkSecretSink({ file: target }, { isRotate: false }));
  check('exists-create-refused', pre.ok === false && /already exists/.test(pre.reason) && !/ISSUED AND LOST/.test(pre.reason), JSON.stringify(pre));
  fs.writeFileSync(target, 'previous\n');
  const again = await attempt({ file: target }, { isRotate: false });
  check('exists-create-write-throws-untouched', again.err instanceof sinkLib.SecretIssuedLostError && rd(target) === 'previous\n');
  const rotated = await attempt({ file: target }, { isRotate: true });
  check('rotate-overwrites', rotated.meta && rotated.meta.action === 'replaced' && rd(target) === SECRET + '\n', JSON.stringify(rotated.meta) + String(rotated.err));
  check('rotate-no-temp-left', listDir(ALLOWED_DIR).join(',') === 'tok.secret');
  const dirTarget = path.join(ALLOWED_DIR, 'adir');
  fs.mkdirSync(dirTarget);
  const onDir = (await sinkLib.checkSecretSink({ file: dirTarget }, { isRotate: true }));
  check('rotate-refuses-a-directory', onDir.ok === false && /not a regular file/.test(onDir.reason), JSON.stringify(onDir));
  fs.rmdirSync(dirTarget);

  // ---- file: simulated rename failure (MCP-SINK-4, MCP-SINK-6) -----------------------
  fs.writeFileSync(target, 'previous\n');
  const realRename = fs.renameSync;
  fs.renameSync = () => {
    const e = new Error('EPERM: operation not permitted, rename');
    e.code = 'EPERM';
    throw e;
  };
  let lostErr;
  try {
    lostErr = (await attempt({ file: target }, { isRotate: true })).err;
  } finally {
    fs.renameSync = realRename;
  }
  check('rename-fail-lost-error-class', lostErr instanceof sinkLib.SecretIssuedLostError, String(lostErr));
  const lm = lostErr ? lostErr.message : '';
  check('rename-fail-says-issued-and-lost', /issued/i.test(lm) && /lost/i.test(lm), lm);
  check('rename-fail-names-item', lm.includes(ITEM), lm);
  check('rename-fail-names-recovery-rotate-again', /rotate/i.test(lm) && /again/i.test(lm), lm);
  check('rename-fail-names-path', lm.includes(target), lm);
  check('rename-fail-error-has-no-value', !leaks(lm) && !leaks(lostErr && lostErr.stack), lm);
  check('rename-fail-old-file-intact', rd(target) === 'previous\n');
  check('rename-fail-temp-removed', listDir(ALLOWED_DIR).join(',') === 'tok.secret', listDir(ALLOWED_DIR).join(','));
  check('rename-fail-tool-result', sinkLib.lostToolResult(lostErr).isError === true && !leaks(sinkLib.lostToolResult(lostErr).content[0].text));
  // a failure while writing the temp file also leaves the old one and no temp
  const realWrite = fs.writeSync;
  fs.writeSync = () => {
    const e = new Error('ENOSPC: no space left on device, write');
    e.code = 'ENOSPC';
    throw e;
  };
  let writeErr;
  try {
    writeErr = (await attempt({ file: target }, { isRotate: true })).err;
  } finally {
    fs.writeSync = realWrite;
  }
  check('write-fail-lost-error', writeErr instanceof sinkLib.SecretIssuedLostError && /ENOSPC/.test(writeErr.message) && !leaks(writeErr.message), String(writeErr));
  check('write-fail-old-intact-no-temp', rd(target) === 'previous\n' && listDir(ALLOWED_DIR).join(',') === 'tok.secret');

  // ---- variable: shape and group refusals (MCP-SINK-5) --------------------------------
  const vshape = {
    twoSinks: { file: target, variable: { level: 'project', key: 'K' } },
    noSink: {},
    badLevel: { variable: { level: 'instance', key: 'KEY' } },
    badKey: { variable: { level: 'project', key: 'bad-key' } },
    badScope: { variable: { level: 'project', key: 'KEY', environmentScope: '' } },
    badProtected: { variable: { level: 'project', key: 'KEY', protected: 'yes' } },
    unknownField: { variable: { level: 'project', key: 'KEY', masked: false } },
  };
  resetStub();
  for (const [name, sink] of Object.entries(vshape)) {
    check('vshape-' + name + '-refused', (await sinkLib.checkSecretSink(sink, {})).ok === false);
  }
  check('vshape-no-request', requestLog.length === 0);

  for (const [label, cfg] of [['absent', baseConfig({ secretSinkDirs: [ALLOWED_DIR] })], ['false', baseConfig({ groupWrites: false })]]) {
    setConfig(cfg);
    resetStub();
    const sink = { variable: { level: 'group', key: 'DEPLOY_TOKEN', environmentScope: '*', protected: true } };
    const c = (await sinkLib.checkSecretSink(sink, {}));
    check('group-' + label + '-refused', c.ok === false && /groupWrites/.test(c.reason) && !/ISSUED AND LOST/.test(c.reason), JSON.stringify(c));
    const w = await attempt(sink);
    check('group-' + label + '-write-throws-no-leak', w.err instanceof sinkLib.SecretIssuedLostError && !leaks(w.err.message));
    check('group-' + label + '-no-request', requestLog.length === 0, JSON.stringify(requestLog));
  }
  // a project path with no parent group has no default group
  setConfig(baseConfig({ groupWrites: true, projectPath: 'solo-project' }));
  check('group-no-parent-refused', (await sinkLib.checkSecretSink({ variable: { level: 'group', key: 'K' } }, {})).ok === false);
  // the project level needs neither flag
  setConfig(baseConfig());
  check('project-sink-needs-no-flag', (await sinkLib.checkSecretSink({ variable: { level: 'project', key: 'K' } }, {})).ok === true);

  // ---- variable: project create then update (MCP-SINK-5) ------------------------------
  setConfig(CFG);
  resetStub();
  const pSink = { variable: { level: 'project', key: 'RUNNER_TOKEN', environmentScope: 'prod', protected: true } };
  const pc = await attempt(pSink, { isRotate: false });
  check('project-create-ok', pc.meta && pc.meta.action === 'created' && pc.meta.level === 'project' && pc.meta.key === 'RUNNER_TOKEN' && pc.meta.environmentScope === 'prod', JSON.stringify(pc.meta) + String(pc.err));
  const pPost = requestLog.find((r) => r.method === 'POST');
  check('project-create-posts-masked-and-hidden', pPost && pPost.path === '/api/v4/projects/3/variables' && pPost.body.masked === true && pPost.body.masked_and_hidden === true && pPost.body.protected === true && pPost.body.environment_scope === 'prod' && pPost.body.key === 'RUNNER_TOKEN', JSON.stringify(pPost));
  check('project-create-no-readback', requestLog.filter((r) => r.method === 'GET').length === 0, JSON.stringify(requestLog.map((r) => r.method)));
  const pr = await attempt(pSink, { isRotate: true });
  check('project-rotate-updates', pr.meta && pr.meta.action === 'updated', JSON.stringify(pr.meta) + String(pr.err));
  const pPut = requestLog.find((r) => r.method === 'PUT');
  check('project-rotate-puts-with-scope-filter', pPut && /filter/.test(pPut.query) && pPut.body.value === SECRET && !('masked_and_hidden' in pPut.body), JSON.stringify(pPut));
  check('project-results-have-no-value', !leaks(JSON.stringify([pc.meta, pr.meta])));
  // an existing VISIBLE variable cannot be made hidden: refused as a lost write, nothing sent
  resetStub();
  store.set('project|VISIBLE_ONE|*', { variable_type: 'env_var', key: 'VISIBLE_ONE', value: 'old-visible-1', hidden: false, protected: false, masked: false, raw: false, environment_scope: '*', description: null });
  const pv = await attempt({ variable: { level: 'project', key: 'VISIBLE_ONE' } }, { isRotate: true });
  check('project-visible-existing-lost-error', pv.err instanceof sinkLib.SecretIssuedLostError && /not hidden/.test(pv.err.message) && !leaks(pv.err.message), String(pv.err));
  check('project-visible-existing-no-write', requestLog.every((r) => r.method === 'GET'));

  // ---- variable: group create then update through the group-variable code (MCP-SINK-5) ---
  resetStub();
  const gSink = { variable: { level: 'group', key: 'DEPLOY_TOKEN', environmentScope: '*', protected: false } };
  const gc = await attempt(gSink, { isRotate: false });
  check('group-create-ok', gc.meta && gc.meta.action === 'created' && gc.meta.level === 'group' && gc.meta.group === PARENT && gc.meta.key === 'DEPLOY_TOKEN', JSON.stringify(gc.meta) + String(gc.err));
  const gPost = requestLog.find((r) => r.method === 'POST');
  check('group-create-posts-masked-and-hidden', gPost && gPost.path === '/api/v4/groups/' + PARENT_ENC + '/variables' && gPost.body.masked === true && gPost.body.masked_and_hidden === true, JSON.stringify(gPost));
  const gr = await attempt(gSink, { isRotate: true });
  check('group-rotate-updates', gr.meta && gr.meta.action === 'updated', JSON.stringify(gr.meta) + String(gr.err));
  check('group-results-have-no-value', !leaks(JSON.stringify([gc.meta, gr.meta])));

  // ---- variable: a create refuses an existing key+scope, a rotate replaces it (MCP-SINK-3) ---
  const hiddenRec = (key, scope) => ({ variable_type: 'env_var', key, hidden: true, protected: false, masked: true, raw: false, environment_scope: scope, description: null });
  for (const level of ['project', 'group']) {
    resetStub();
    store.set(level + '|EXIST_ONE|prod', hiddenRec('EXIST_ONE', 'prod'));
    const sinkProd = { variable: { level, key: 'EXIST_ONE', environmentScope: 'prod' } };
    const refusedCreate = await sinkLib.checkSecretSink(sinkProd, { isRotate: false });
    check('exists-' + level + '-create-refused', refusedCreate.ok === false && /EXIST_ONE/.test(refusedCreate.reason) && /prod/.test(refusedCreate.reason) && /already exists/.test(refusedCreate.reason), JSON.stringify(refusedCreate));
    check('exists-' + level + '-create-refusal-not-lost-wording', refusedCreate.ok === false && !/ISSUED AND LOST/.test(refusedCreate.reason));
    check('exists-' + level + '-create-refused-before-any-write', requestLog.length > 0 && requestLog.every((r) => r.method === 'GET'), JSON.stringify(requestLog.map((r) => r.method)));
    // same key in ANOTHER scope is a different variable: allowed
    const otherScope = await sinkLib.checkSecretSink({ variable: { level, key: 'EXIST_ONE', environmentScope: 'staging' } }, { isRotate: false });
    check('exists-' + level + '-other-scope-create-allowed', otherScope.ok === true, JSON.stringify(otherScope));
    // a rotate may replace it, and issues no existence probe
    requestLog.length = 0;
    const rotateOk = await sinkLib.checkSecretSink(sinkProd, { isRotate: true });
    check('exists-' + level + '-rotate-allowed-no-request', rotateOk.ok === true && requestLog.length === 0, JSON.stringify(rotateOk));
    const rot = await attempt(sinkProd, { isRotate: true });
    check('exists-' + level + '-rotate-replaces', rot.meta && rot.meta.action === 'updated', JSON.stringify(rot.meta) + String(rot.err));
    // an absent variable: a create passes the check
    const fresh = await sinkLib.checkSecretSink({ variable: { level, key: 'FRESH_ONE' } }, { isRotate: false });
    check('exists-' + level + '-absent-create-allowed', fresh.ok === true, JSON.stringify(fresh));
    // a probe that cannot answer refuses (nothing issued) and does not carry the lost wording
    resetStub();
    forbidReads = true;
    const blind = await sinkLib.checkSecretSink({ variable: { level, key: 'FRESH_ONE' } }, { isRotate: false });
    check('exists-' + level + '-probe-403-refused', blind.ok === false && /HTTP 403/.test(blind.reason) && !/ISSUED AND LOST/.test(blind.reason), JSON.stringify(blind));
    forbidReads = false;
  }

  // ---- variable: a create is safe at WRITE time, not only in the check (MCP-SINK-3, MCP-SINK-6) ------
  // The check passes, the variable appears before the write (a race, or a caller that skipped the check): the
  // create is a POST, GitLab refuses it, and the issued secret is reported lost; nothing is overwritten.
  for (const level of ['project', 'group']) {
    resetStub();
    const raceSink = { variable: { level, key: 'RACE_ONE', environmentScope: 'prod' } };
    const passed = await sinkLib.checkSecretSink(raceSink, { isRotate: false });
    check('race-' + level + '-check-passed', passed.ok === true, JSON.stringify(passed));
    const winner = hiddenRec('RACE_ONE', 'prod');
    store.set(level + '|RACE_ONE|prod', winner);
    requestLog.length = 0;
    const lostRace = await attempt(raceSink, { isRotate: false });
    check('race-' + level + '-write-is-lost-error', lostRace.err instanceof sinkLib.SecretIssuedLostError, String(lostRace.err) + JSON.stringify(lostRace.meta));
    check('race-' + level + '-error-names-key-and-scope', lostRace.err && /RACE_ONE/.test(lostRace.err.message) && /prod/.test(lostRace.err.message) && /HTTP 400/.test(lostRace.err.message), lostRace.err && lostRace.err.message);
    check('race-' + level + '-error-has-no-value', lostRace.err && !leaks(lostRace.err.message));
    check('race-' + level + '-posted-never-put', requestLog.some((r) => r.method === 'POST') && !requestLog.some((r) => r.method === 'PUT'), JSON.stringify(requestLog.map((r) => r.method)));
    check('race-' + level + '-existing-variable-untouched', JSON.stringify(store.get(level + '|RACE_ONE|prod')) === JSON.stringify(winner));
    // the same call as a rotate is the legitimate overwrite
    const rotated = await attempt(raceSink, { isRotate: true });
    check('race-' + level + '-rotate-updates', rotated.meta && rotated.meta.action === 'updated', JSON.stringify(rotated.meta) + String(rotated.err));
  }

  // ---- item label: explicit fallback, whole message scrubbed (MCP-SINK-6, MCP-SINK-7) -------------
  resetStub();
  echoValueOnWrite = true;
  const unnamed = await sinkLib.writeSecretToSink({ variable: { level: 'project', key: 'LBL_ONE' } }, SECRET, {}).catch((e) => e);
  check('label-missing-explicit-fallback', unnamed instanceof sinkLib.SecretIssuedLostError && /unnamed item/.test(unnamed.message) && /rotate/i.test(unnamed.message), String(unnamed));
  const blank = await sinkLib.writeSecretToSink({ variable: { level: 'project', key: 'LBL_ONE' } }, SECRET, { itemLabel: '   ' }).catch((e) => e);
  check('label-blank-explicit-fallback', blank instanceof sinkLib.SecretIssuedLostError && /unnamed item/.test(blank.message), String(blank));
  const leaky = await sinkLib.writeSecretToSink({ variable: { level: 'project', key: 'LBL_ONE' } }, SECRET, { itemLabel: 'token named ' + SECRET }).catch((e) => e);
  check('label-containing-value-scrubbed', leaky instanceof sinkLib.SecretIssuedLostError && !leaks(leaky.message) && /REDACTED/.test(leaky.message), String(leaky));
  echoValueOnWrite = false;
  freshAllowed();
  const leakyPath = path.join(ALLOWED_DIR, SECRET + '.txt');
  fs.writeFileSync(leakyPath, 'previous\n');
  const realRename2 = fs.renameSync;
  fs.renameSync = () => {
    throw new Error('EPERM: simulated');
  };
  let leakyFile;
  try {
    leakyFile = await sinkLib.writeSecretToSink({ file: leakyPath }, SECRET, { isRotate: true, itemLabel: ITEM }).catch((e) => e);
  } finally {
    fs.renameSync = realRename2;
  }
  check('path-containing-value-scrubbed', leakyFile instanceof sinkLib.SecretIssuedLostError && !leaks(leakyFile.message), String(leakyFile));

  // ---- file: a create never clobbers a file that appears after the check (MCP-SINK-3) --------------
  freshAllowed();
  const racedTarget = path.join(ALLOWED_DIR, 'raced.secret');
  const racedPlan = await sinkLib.checkSecretSink({ file: racedTarget }, { isRotate: false });
  check('file-race-check-passed', racedPlan.ok === true);
  fs.writeFileSync(racedTarget, 'winner\n');
  const racedWrite = await attempt({ file: racedTarget }, { isRotate: false });
  // writeSecretToSink re-plans and sees the file, so force the narrow window: the plan said "absent".
  check('file-race-create-refused', racedWrite.err instanceof sinkLib.SecretIssuedLostError && rd(racedTarget) === 'winner\n', String(racedWrite.err));
  check('file-race-no-temp-left', listDir(ALLOWED_DIR).join(',') === 'raced.secret', listDir(ALLOWED_DIR).join(','));
  // the window between the plan and the link: the plan is made, then the file appears
  const realLink = fs.linkSync;
  fs.rmSync(racedTarget);
  fs.linkSync = (a, b) => {
    fs.writeFileSync(b, 'winner\n'); // someone creates the target just before our link
    return realLink(a, b);
  };
  let narrow;
  try {
    narrow = await attempt({ file: racedTarget }, { isRotate: false });
  } finally {
    fs.linkSync = realLink;
  }
  check('file-narrow-race-lost-error-and-winner-kept', narrow.err instanceof sinkLib.SecretIssuedLostError && /EEXIST/.test(narrow.err.message) && rd(racedTarget) === 'winner\n', String(narrow.err));
  check('file-narrow-race-no-temp-left', listDir(ALLOWED_DIR).join(',') === 'raced.secret', listDir(ALLOWED_DIR).join(','));
  // the cleanup of the temp file after a successful link is best-effort (MCP-SINK-4): the target holds the
  // secret, so a failing unlink is still a success and must not read as "lost"
  freshAllowed();
  const unlinkTarget = path.join(ALLOWED_DIR, 'cleanup.secret');
  const realUnlink = fs.unlinkSync;
  fs.unlinkSync = () => {
    const e = new Error('EPERM: simulated unlink failure');
    e.code = 'EPERM';
    throw e;
  };
  let cleanupRes;
  try {
    cleanupRes = await attempt({ file: unlinkTarget }, { isRotate: false });
  } finally {
    fs.unlinkSync = realUnlink;
  }
  check('unlink-fail-still-success', cleanupRes.meta && !cleanupRes.err && cleanupRes.meta.action === 'created', String(cleanupRes.err));
  check('unlink-fail-target-holds-value', rd(unlinkTarget) === SECRET + '\n');
  check('unlink-fail-names-leftover-not-value', cleanupRes.meta && /\.tmp$/.test(cleanupRes.meta.leftoverTempFile || '') && !leaks(JSON.stringify(cleanupRes.meta)), JSON.stringify(cleanupRes.meta));
  fs.readdirSync(ALLOWED_DIR).filter((n) => n.endsWith('.tmp')).forEach((n) => fs.rmSync(path.join(ALLOWED_DIR, n)));
  // a short write is completed, never stored truncated
  freshAllowed();
  const realWriteSync = fs.writeSync;
  fs.writeSync = (fd, buf, off, len) => realWriteSync(fd, buf, off, Math.min(len, 5));
  let shortRes;
  try {
    shortRes = await attempt({ file: path.join(ALLOWED_DIR, 'short.secret') }, { isRotate: false });
  } finally {
    fs.writeSync = realWriteSync;
  }
  check('short-writes-completed', shortRes.meta && rd(path.join(ALLOWED_DIR, 'short.secret')) === SECRET + '\n', String(shortRes.err));

  // ---- variable: write failure after issue, GitLab echoing the value (MCP-SINK-6/7) ---------
  for (const [label, sink] of [['project', { variable: { level: 'project', key: 'ECHO_ONE' } }], ['group', { variable: { level: 'group', key: 'ECHO_ONE' } }]]) {
    resetStub();
    echoValueOnWrite = true;
    const f = await attempt(sink, { isRotate: false });
    check('echo-' + label + '-lost-error', f.err instanceof sinkLib.SecretIssuedLostError && /HTTP 400/.test(f.err.message), String(f.err));
    check('echo-' + label + '-error-has-no-value', f.err && !leaks(f.err.message) && !leaks(f.err.stack), f.err && f.err.message);
    check('echo-' + label + '-names-item-and-recovery', f.err && f.err.message.includes(ITEM) && /rotate/i.test(f.err.message));
    check('echo-' + label + '-error-names-variable', f.err && f.err.message.includes('ECHO_ONE'));
  }
  // an unmaskable value fails after issue, with the rule named and the value not quoted
  resetStub();
  const bad = await sinkLib.writeSecretToSink({ variable: { level: 'group', key: 'MASKY' } }, 'has space $ in it', { itemLabel: ITEM }).catch((e) => e);
  check('unmaskable-lost-error-no-value', bad instanceof sinkLib.SecretIssuedLostError && /masked/.test(bad.message) && !bad.message.includes('has space $ in it'), String(bad));
  check('unmaskable-no-request', requestLog.length === 0);
  const noValue = await sinkLib.writeSecretToSink({ variable: { level: 'project', key: 'K' } }, '', { itemLabel: ITEM }).catch((e) => e);
  check('empty-value-lost-error', noValue instanceof sinkLib.SecretIssuedLostError);

  // ---- redaction through the real server: result and call journal (MCP-SINK-7) ---------------
  freshAllowed();
  resetStub();
  const fixtureDir = path.join(workDir, 'fixture-tools');
  fs.mkdirSync(fixtureDir, { recursive: true });
  const sinkLibPath = path.join(mcpDir, 'tools', 'lib', 'secret-sink.cjs');
  const ctxPath = path.join(mcpDir, 'context.cjs');
  // The fixture reuses an Architect-allowed tool NAME so the permission matrix lets the call through; it
  // plays a token tool that has just been issued SINK_SECRET and hands it to the sink.
  fs.writeFileSync(
    path.join(fixtureDir, 'group_variable_set.cjs'),
    [
      "'use strict';",
      "const fs = require('fs');",
      'const sink = require(' + JSON.stringify(sinkLibPath) + ');',
      'const ctx = require(' + JSON.stringify(ctxPath) + ');',
      'module.exports = {',
      "  name: 'group_variable_set',",
      "  description: 'fixture: plays a token tool handing an issued secret to the secret sink',",
      "  inputSchema: { type: 'object', properties: { sink: { type: 'object' }, rotate: { type: 'boolean' }, failRename: { type: 'boolean' } }, required: ['sink'], additionalProperties: false },",
      '  async handler(args) {',
      '    const secret = process.env.SINK_SECRET;',
      "    const opts = { isRotate: args.rotate === true, itemLabel: 'access token id 7 \"fixture\"' };",
      '    const checked = await sink.checkSecretSink(args.sink, opts);',
      '    if (!checked.ok) return ctx.refusedResult(checked.reason);',
      "    if (args.failRename) fs.renameSync = () => { throw new Error('EPERM: simulated rename failure'); };",
      '    try {',
      '      return ctx.textResult(await sink.writeSecretToSink(args.sink, secret, opts));',
      '    } catch (e) {',
      '      if (e instanceof sink.SecretIssuedLostError) return sink.lostToolResult(e);',
      '      throw e;',
      '    }',
      '  },',
      '};',
      '',
    ].join('\n'),
  );
  const cfgPath = path.join(workDir, 'config.json');
  fs.writeFileSync(cfgPath, JSON.stringify(baseConfig({ groupWrites: true, secretSinkDirs: [ALLOWED_DIR] })), 'utf8');
  const logDir = path.join(workDir, 'logs');
  const env = Object.assign({}, process.env, {
    MCP_GITLAB_PROJECT_CONFIG: cfgPath,
    MCP_GITLAB_LOG_DIR: logDir,
    MCP_GITLAB_ROLE: 'architect',
    MCP_GITLAB_TOOLS_DIR: fixtureDir,
    SINK_SECRET: SECRET,
  });
  const call = (args) => ({ name: 'group_variable_set', arguments: args });
  const outs = [];
  outs.push(await callServer(env, [call({ sink: { file: path.join(ALLOWED_DIR, 'srv.secret') } })])); // success
  outs.push(await callServer(env, [call({ sink: { file: path.join(ALLOWED_DIR, 'srv.secret') } })])); // refusal: exists
  outs.push(await callServer(env, [call({ sink: { file: path.join(ALLOWED_DIR, '..', 'escape.secret') } })])); // refusal: escape
  outs.push(await callServer(env, [call({ sink: { file: path.join(ALLOWED_DIR, 'srv.secret') }, rotate: true, failRename: true })])); // lost
  echoValueOnWrite = true;
  outs.push(await callServer(env, [call({ sink: { variable: { level: 'group', key: 'SRV_KEY' } } })])); // lost (GitLab echo)
  echoValueOnWrite = false;
  outs.push(await callServer(env, [call({ sink: { variable: { level: 'group', key: 'SRV_KEY' } } })])); // success
  check('server-success-wrote-file', rd(path.join(ALLOWED_DIR, 'srv.secret')) === SECRET + '\n');
  check('server-success-result', /created/.test(outs[0]) && !outs[0].includes('"isError":true'), outs[0]);
  check('server-exists-refusal', /already exists/.test(outs[1]) && /"isError":true/.test(outs[1]), outs[1]);
  check('server-escape-refusal', /secretSinkDirs/.test(outs[2]) && /"isError":true/.test(outs[2]), outs[2]);
  check('server-lost-says-lost', /ISSUED AND LOST/.test(outs[3]) && /rotate/i.test(outs[3]), outs[3]);
  check('server-lost-old-file-intact', rd(path.join(ALLOWED_DIR, 'srv.secret')) === SECRET + '\n' && listDir(ALLOWED_DIR).join(',') === 'srv.secret', listDir(ALLOWED_DIR).join(','));
  check('server-group-echo-lost', /ISSUED AND LOST/.test(outs[4]), outs[4]);
  check('server-group-success', /created/.test(outs[5]), outs[5]);
  check('server-output-has-no-value', !outs.some(leaks), outs.join('\n'));
  const journalFile = path.join(logDir, 'architect-journal.log');
  const journal = fs.existsSync(journalFile) ? fs.readFileSync(journalFile, 'utf8') : '';
  check('journal-written', /group_variable_set/.test(journal) && /refusal/.test(journal) && /"ok"|\bok\b/.test(journal), journal);
  check('journal-has-no-value', !leaks(journal) && !journal.includes('Zq9Secret'), journal);

  stub.close();
  for (const s of skips) process.stdout.write(s + '\n');
  if (failures.length > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failures.length + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-secret-sink.test.sh cases passed (secretSinkDirs validation; file sink refused for absent allowlist, ".." escape, relative path, the directory itself' +
      (skips.length === 0 ? ', symlinked directory and file pointing outside' : ' (some symlink cases skipped, see SKIP lines)') +
      ', all before any request; create writes value+newline with no temp left; existing file refused on create and replaced on rotate; ' +
      'failing rename and failing write leave the old file and give the issued-and-lost error; group sink refused with groupWrites off; ' +
      'project and group sinks create then update a masked-and-hidden variable; GitLab echoing the value stays out of the error; ' +
      'result, error text and the real server\'s call journal never hold the value)\n',
  );
}

main().catch((e) => {
  stub.close();
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

MCP_DIR="$MCP_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
