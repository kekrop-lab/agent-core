#!/usr/bin/env node
// tests/lib/docs-facts-linked-cases.cjs — the network half of tests/docs-facts-linked.test.sh.
//
// Runs `linked-fetch` and `linked-compare` of stack/docs/tooling/docs-facts.cjs against a fake GitLab
// served on 127.0.0.1 (a local http.createServer, no token, no real call), and `check` / `accept` with
// the same server reachable to prove they never use it. One line per case on stdout: `OK <name>` or
// `FAIL <name>: <detail>`; the exit code is non-zero when any case failed.
//
// Docs facts (docs/docs-layer) checked here, named in the case names: DFL-2, DFL-6, DFL-7, DFL-8,
// DFL-9, DFL-10, DFL-18.
//
// Usage: node tests/lib/docs-facts-linked-cases.cjs <path to docs-facts.cjs>
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const childProcess = require('child_process');
const { reached } = require('./case-guard.cjs');

const TOOL = path.resolve(process.argv[2] || '');
if (!fs.existsSync(TOOL)) { console.error('usage: docs-facts-linked-cases.cjs <docs-facts.cjs>'); process.exit(2); }
const tool = require(TOOL);

let failed = 0;
function ok(name, cond, detail) {
  if (cond) console.log(`OK ${name}`);
  else { failed++; console.log(`FAIL ${name}: ${detail === undefined ? '' : detail}`); }
}

const tmpRoots = [];
function mkTmp() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'docs-facts-linked-')); tmpRoots.push(d); return d; }

const lockText = (facts) => JSON.stringify({ facts, tests: {}, version: 1 }, null, 2) + '\n';
const fact = (fp, kind) => ({ depends: {}, fingerprint: fp, kind: kind || 'info' });
const ALPHA = lockText({ 'P-X-1': fact('aaaaaaaaaaaaaaaa'), 'P-X-2': fact('a1a1a1a1a1a1a1a1') });
const BETA = lockText({ 'B-Y-1': fact('bbbbbbbbbbbbbbbb') });

const CFG = {
  testPaths: ['tests'],
  linkedRepositories: [
    { project: 'grp/alpha', branch: 'main', copyPath: 'locks/alpha.lock' },
    { project: 'other/team/beta', branch: 'dev', copyPath: 'locks/beta.lock', lockPath: 'x/y.lock' },
  ],
};

// A consumer whose C-A-1 depends on alpha's P-X-1 and C-A-2 on beta's B-Y-1, copies committed, lock initialised.
function consumer(cfg) {
  const root = mkTmp();
  for (const d of ['docs', 'tests', '.claude', 'locks']) fs.mkdirSync(path.join(root, d));
  fs.writeFileSync(path.join(root, '.claude/docs-facts.json'), JSON.stringify(cfg || CFG));
  fs.writeFileSync(path.join(root, 'docs/c.md'),
    '### C-A-1 — Uses alpha\n- **kind:** req\n- **depends:** P-X-1\n\nBuilds on P-X-1.\n\n'
    + '### C-A-2 — Uses beta\n- **kind:** req\n- **depends:** B-Y-1\n\nBuilds on B-Y-1.\n');
  fs.writeFileSync(path.join(root, 'tests/c.test.txt'), 'covers C-A-1 and C-A-2\n');
  fs.writeFileSync(path.join(root, 'locks/alpha.lock'), ALPHA);
  fs.writeFileSync(path.join(root, 'locks/beta.lock'), BETA);
  // init is synchronous, unlike the two network commands
  const errs = [];
  const code = tool.main(['--root', root, 'init'], { out: () => {}, err: (x) => errs.push(x), env: {} });
  if (code !== 0 && cfg === undefined) throw new Error('fixture init failed: ' + errs.join('\n'));
  return root;
}

function run(root, argv, env) {
  const out = []; const err = [];
  const code = tool.main(['--root', root, ...argv], { out: (s) => out.push(s), err: (s) => err.push(s), env });
  return Promise.resolve(code).then((c) => ({ code: c, out, err, text: out.concat(err).join('\n') }));
}

// run() is synchronous for the offline commands; this wrapper makes every call await-able.
async function runA(root, argv, env) { return await run(root, argv, env); }

function listTree(root) {
  const acc = [];
  (function walk(rel) {
    for (const e of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(r); else acc.push(`${r}:${fs.statSync(path.join(root, r)).size}`);
    }
  })('');
  return acc.sort().join('|');
}

// The fake GitLab: only the repository-files endpoint exists, project metadata answers 404 like a real one does for a job token.
const state = { live: {}, status: {}, requests: [] };
const server = http.createServer((req, res) => {
  state.requests.push({ url: req.url, token: req.headers['job-token'] });
  const m = /^\/api\/v4\/projects\/([^/]+)\/repository\/files\/([^/]+)\/raw\?ref=([^&]+)$/.exec(req.url);
  if (!m) { res.statusCode = 404; res.end('{"message":"404 Not Found"}'); return; }
  const project = decodeURIComponent(m[1]);
  if (state.status[project]) { res.statusCode = state.status[project]; res.end('{"message":"refused"}'); return; }
  const body = state.live[`${project}|${decodeURIComponent(m[2])}|${decodeURIComponent(m[3])}`];
  if (body === undefined) { res.statusCode = 404; res.end('{"message":"404 File Not Found"}'); return; }
  res.statusCode = 200; res.end(body);
});
function resetServer() {
  state.live = {
    'grp/alpha|docs/facts.lock|main': ALPHA,
    'other/team/beta|x/y.lock|dev': BETA,
  };
  state.status = {};
  state.requests = [];
}

function spawnCli(root, argv, env) {
  return new Promise((resolve) => {
    const child = childProcess.spawn(process.execPath, [TOOL, '--root', root, ...argv], { env: { PATH: process.env.PATH, ...env } });
    let out = ''; let err = '';
    child.stdout.on('data', (c) => { out += c; });
    child.stderr.on('data', (c) => { err += c; });
    child.on('close', (code) => resolve({ code, out, err }));
  });
}

async function main() {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ENV = { AGENT_CORE_CI_SERVER_URL: base, CI_API_V4_URL: 'http://127.0.0.1:1/api/v4', CI_JOB_TOKEN: 'tok-123' };

  // ---- fetch: success
  resetServer();
  let root = consumer();
  let r = await runA(root, ['linked-fetch', '--out', 'out-dir'], ENV);
  ok('DFL-6 fetch succeeds', r.code === 0, r.text);
  ok('DFL-6 each lock lands at its copyPath inside the artifact directory, byte for byte',
    fs.readFileSync(path.join(root, 'out-dir/locks/alpha.lock'), 'utf8') === ALPHA
    && fs.readFileSync(path.join(root, 'out-dir/locks/beta.lock'), 'utf8') === BETA);
  ok('DFL-6 the committed copies are untouched (the job writes nothing to the repository proper)',
    fs.readFileSync(path.join(root, 'locks/alpha.lock'), 'utf8') === ALPHA);
  ok('DFL-6 the output names both projects and compares with the committed copy',
    /grp\/alpha@main -> out-dir\/locks\/alpha\.lock .*identical to the committed copy/.test(r.text) && r.text.includes('other/team/beta@dev'), r.text);
  ok('DFL-7 one request per linked repository', state.requests.length === 2, JSON.stringify(state.requests));
  ok('DFL-7 the request shape: URL-encoded project and lock path, ref, job token header',
    state.requests[0].url === '/api/v4/projects/grp%2Falpha/repository/files/docs%2Ffacts.lock/raw?ref=main' && state.requests[0].token === 'tok-123',
    JSON.stringify(state.requests[0]));
  ok('DFL-9 the configured branch and the entry lockPath are used as written',
    state.requests[1].url === '/api/v4/projects/other%2Fteam%2Fbeta/repository/files/x%2Fy.lock/raw?ref=dev', state.requests[1].url);
  ok('DFL-9 no request looks up project metadata or a default branch', state.requests.every((q) => q.url.includes('/repository/files/')));

  // ---- fetch: the default output directory and a changed live lock
  resetServer();
  state.live['grp/alpha|docs/facts.lock|main'] = lockText({ 'P-X-1': fact('cccccccccccccccc') });
  root = consumer();
  r = await runA(root, ['linked-fetch'], ENV);
  ok('DFL-6 the default output directory is linked-locks', r.code === 0 && fs.existsSync(path.join(root, 'linked-locks/locks/alpha.lock')), r.text);
  ok('DFL-6 a lock that differs from the committed copy is reported as such', /alpha\.lock .*differs from the committed copy/.test(r.text), r.text);

  // ---- fetch: a refused request fails the job and publishes nothing
  resetServer();
  state.status['other/team/beta'] = 403;
  root = consumer();
  r = await runA(root, ['linked-fetch', '--out', 'out-dir'], ENV);
  ok('DFL-6 a refused request fails the job', r.code === 1, r.text);
  ok('DFL-6 the failure names the project and the HTTP status', r.text.includes('other/team/beta') && r.text.includes('HTTP 403'), r.text);
  ok('DFL-7 the failure points at the job token allowlist', r.text.includes('allowlist'), r.text);
  ok('DFL-6 no partial artifact: alpha was fetched, yet nothing was written', state.requests.length === 2 && !fs.existsSync(path.join(root, 'out-dir')), listTree(root));

  // ---- fetch: a failed connection, an unusable body
  resetServer();
  root = consumer();
  r = await runA(root, ['linked-fetch', '--out', 'out-dir'], { ...ENV, AGENT_CORE_CI_SERVER_URL: 'http://127.0.0.1:1' });
  ok('DFL-6 an unreachable host fails the job naming the project', r.code === 1 && r.text.includes('grp/alpha') && r.text.includes('the request failed') && !fs.existsSync(path.join(root, 'out-dir')), r.text);
  resetServer();
  state.live['grp/alpha|docs/facts.lock|main'] = JSON.stringify({ facts: {}, tests: {}, version: 2 });
  r = await runA(root, ['linked-fetch', '--out', 'out-dir'], ENV);
  ok('DFL-6 a fetched lock of an unknown version fails the job and publishes nothing',
    r.code === 1 && r.text.includes('grp/alpha') && r.text.includes('unknown format version') && !fs.existsSync(path.join(root, 'out-dir')), r.text);

  // ---- API base
  resetServer();
  root = consumer();
  r = await runA(root, ['linked-fetch', '--out', 'o'], ENV);
  ok('DFL-8 the override wins over a CI_API_V4_URL that names a dead host', r.code === 0 && state.requests.length === 2, r.text);
  resetServer();
  const noOverride = { CI_API_V4_URL: `${base}/api/v4/`, CI_JOB_TOKEN: 'tok-123' };
  r = await runA(root, ['linked-fetch', '--out', 'o2'], noOverride);
  ok('DFL-8 without the override CI_API_V4_URL is the API base', r.code === 0 && state.requests.length === 2 && state.requests[0].url.startsWith('/api/v4/projects/'), r.text);
  resetServer();
  r = await runA(root, ['linked-fetch', '--out', 'o3'], { ...ENV, AGENT_CORE_CI_SERVER_URL: `${base}/api/v4` });
  ok('DFL-8 a malformed override (it carries a path) fails naming the variable, before any request',
    r.code === 1 && r.text.includes('AGENT_CORE_CI_SERVER_URL') && state.requests.length === 0, r.text);
  for (const bad of [`http://user:pw@127.0.0.1:${server.address().port}`, 'http://127.0.0.1:abc', 'http://127.0.0.1:123456', 'http://host/', 'http://']) {
    r = await runA(root, ['linked-fetch', '--out', 'o3'], { ...ENV, AGENT_CORE_CI_SERVER_URL: bad });
    ok(`DFL-8 an override that is not a bare scheme://host[:port] (${bad.replace(/pw/, '***')}) fails naming the variable and sends no request`,
      r.code === 1 && r.text.includes('AGENT_CORE_CI_SERVER_URL') && state.requests.length === 0, r.text);
  }
  r = await runA(root, ['linked-fetch', '--out', 'o3'], { ...ENV, AGENT_CORE_CI_SERVER_URL: '127.0.0.1:80' });
  ok('DFL-8 an override without a scheme is malformed', r.code === 1 && r.text.includes('AGENT_CORE_CI_SERVER_URL'), r.text);
  r = await runA(root, ['linked-fetch', '--out', 'o3'], { CI_JOB_TOKEN: 'tok-123' });
  ok('DFL-8 neither variable set fails naming both', r.code === 1 && r.text.includes('AGENT_CORE_CI_SERVER_URL') && r.text.includes('CI_API_V4_URL'), r.text);
  r = await runA(root, ['linked-fetch', '--out', 'o3'], { AGENT_CORE_CI_SERVER_URL: base });
  ok('DFL-7 a missing job token fails naming CI_JOB_TOKEN, before any request', r.code === 1 && r.text.includes('CI_JOB_TOKEN') && state.requests.length === 0, r.text);

  // ---- a branch with URL-special characters stays one query value
  resetServer();
  const oddCfg = { testPaths: ['tests'], linkedRepositories: [{ project: 'grp/alpha', branch: 'rel/1.0#x&y', copyPath: 'locks/alpha.lock' }] };
  state.live['grp/alpha|docs/facts.lock|rel/1.0#x&y'] = ALPHA;
  root = consumer(oddCfg);
  r = await runA(root, ['linked-fetch', '--out', 'o'], ENV);
  ok('DFL-9 the branch is URL-encoded into ref (rel%2F1.0%23x%26y)',
    r.code === 0 && state.requests.length === 1 && state.requests[0].url.endsWith('?ref=rel%2F1.0%23x%26y'), r.text + JSON.stringify(state.requests));

  // ---- live comparison
  resetServer();
  root = consumer();
  const before = listTree(root);
  r = await runA(root, ['linked-compare'], ENV);
  ok('DFL-18 pins equal to the live locks pass', r.code === 0 && /OK: 2 pinned external fact\(s\) match the live locks of 2 linked repositories/.test(r.text), r.text);
  ok('DFL-18 the comparison writes nothing to the repository', listTree(root) === before);
  ok('DFL-18 it fetches the way the fetch job does (job token, configured branch)',
    state.requests.length === 2 && state.requests[0].token === 'tok-123' && state.requests[1].url.endsWith('?ref=dev'), JSON.stringify(state.requests));

  resetServer();
  state.live['grp/alpha|docs/facts.lock|main'] = lockText({ 'P-X-1': fact('dddddddddddddddd'), 'P-X-2': fact('a1a1a1a1a1a1a1a1') });
  r = await runA(root, ['linked-compare'], ENV);
  ok('DFL-18 a live stamp that differs is reported with the own fact, the external ID and the project path',
    r.code === 1 && r.text.includes('C-A-1') && r.text.includes('P-X-1') && r.text.includes('grp/alpha') && !r.text.includes('other/team/beta'), r.text);

  resetServer();
  state.live['other/team/beta|x/y.lock|dev'] = lockText({ 'B-Y-9': fact('bbbbbbbbbbbbbbbb') });
  r = await runA(root, ['linked-compare'], ENV);
  ok('DFL-18 a pinned fact the live lock no longer holds is reported with the own fact and the external ID',
    r.code === 1 && r.text.includes('C-A-2') && r.text.includes('B-Y-1') && r.text.includes('absent from the live locks'), r.text);

  resetServer();
  state.status['grp/alpha'] = 403;
  r = await runA(root, ['linked-compare'], ENV);
  ok('DFL-18 a refused live request fails the comparison naming the project', r.code === 1 && r.text.includes('grp/alpha') && r.text.includes('HTTP 403'), r.text);

  // ---- check and accept never touch the network
  resetServer();
  root = consumer();
  const rc = await spawnCli(root, ['check'], ENV);
  const ra = await spawnCli(root, ['accept', 'C-A-1'], ENV);
  ok('DFL-10 check and accept succeed from the committed copies', rc.code === 0 && ra.code === 0, rc.out + rc.err + ra.out + ra.err);
  ok('DFL-10 check and accept make no network request', state.requests.length === 0, JSON.stringify(state.requests));

  // ---- the CLI entry point carries the asynchronous exit code
  resetServer();
  const rf = await spawnCli(root, ['linked-fetch', '--out', 'cli-out'], ENV);
  ok('DFL-6 the command line entry: linked-fetch exits 0 and writes the artifact', rf.code === 0 && fs.existsSync(path.join(root, 'cli-out/locks/alpha.lock')), rf.out + rf.err);
  state.status['grp/alpha'] = 403;
  const rg = await spawnCli(root, ['linked-fetch', '--out', 'cli-out2'], ENV);
  ok('DFL-6 the command line entry: a refused request exits 1', rg.code === 1 && rg.err.includes('HTTP 403') && !fs.existsSync(path.join(root, 'cli-out2')), rg.out + rg.err);
  const rk = await spawnCli(root, ['linked-compare'], ENV);
  ok('DFL-18 the command line entry: linked-compare exits 1 on a refused request', rk.code === 1, rk.out + rk.err);

  // ---- nothing configured: no request at all
  resetServer();
  const plain = mkTmp();
  for (const d of ['docs', 'tests', '.claude']) fs.mkdirSync(path.join(plain, d));
  fs.writeFileSync(path.join(plain, '.claude/docs-facts.json'), '{ "testPaths": ["tests"] }\n');
  const p1 = await spawnCli(plain, ['linked-fetch'], ENV);
  const p2 = await spawnCli(plain, ['linked-compare'], ENV);
  ok('DFL-2 without linked repositories both network commands succeed and make no request',
    p1.code === 0 && p2.code === 0 && state.requests.length === 0 && !fs.existsSync(path.join(plain, 'linked-locks')), p1.out + p1.err + p2.out + p2.err);

  await new Promise((r2) => server.close(r2));
}

main().then(() => {
  for (const d of tmpRoots) fs.rmSync(d, { recursive: true, force: true });
  reached();
  if (failed) process.exitCode = 1;
}, (e) => {
  console.log(`FAIL harness: ${e && e.stack ? e.stack : e}`);
  for (const d of tmpRoots) fs.rmSync(d, { recursive: true, force: true });
  server.close();
  process.exitCode = 1;
});
