#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the job_artifact_get tool (#917): one artifact file or a whole unpacked archive of a CI
# job lands under temp_md/artifacts/<jobId>/ of the server's launch directory, the result carries
# paths and sizes and never content, the in-house zip reader accepts stored and deflate entries only,
# a zip-slip entry or an over-cap archive is refused and leaves nothing behind, directories older
# than 7 days are swept at the start of every call, and every refusal cause is its own refusal.
#
# The tool module is require()d and its handler called directly against a stub GitLab on loopback.
# The stub answers in GitLab's real shapes: the job JSON carries `artifacts_file` {filename, size}
# when an archive exists and `artifacts_expire_at` (ISO string or null); a missing job, a missing
# artifact path and an unavailable archive all answer 404 with `{"message":"404 Not Found"}`. The
# fixture zips (stored, deflate, `../` entry, absolute entry, unsupported method, over-cap) are built
# in this file. Old mtimes are set through node (fs.utimesSync), never `touch -d` (BusyBox in CI).
#
# Lives at the repo root, outside every vendored layer; picked up by the shared tests-core job's
# tests/mcp-gitlab-* glob. Needs node and git; no network, no token (a throwaway PAT file).
#
# Docs facts (docs/mcp) checked here:
#   MCPT-36 - job_artifact_get downloads a CI job's artifacts to local disk for every role and returns only paths and sizes
#   MCPT-37 - job_artifact_get with path streams one artifact file and without path unpacks the whole archive
#   MCPT-38 - job_artifact_get writes under temp_md/artifacts/<jobId>/ of the server's launch directory and a repeat call overwrites
#   MCPT-39 - job_artifact_get unpacks zips with an in-house reader that accepts stored and deflate entries only
#   MCPT-40 - job_artifact_get refuses an archive entry whose path leaves the destination and writes nothing from that archive
#   MCPT-41 - job_artifact_get refuses an archive whose inflated bytes exceed 1 GB
#   MCPT-42 - job_artifact_get removes temp_md/artifacts/<jobId>/ directories older than 7 days at the start of every call
#   MCPT-43 - job_artifact_get names the cause of every refusal
#
# Usage: sh tests/mcp-gitlab-job-artifact-get.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."

command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
command -v git >/dev/null 2>&1 || { echo "ERROR: git not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-job-artifact-get-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'cd /; rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const repoRoot = process.env.REPO_ROOT;
const workDir = process.env.WORK_DIR;
const toolFile = path.join(repoRoot, 'tooling', 'mcp-gitlab', 'tools', 'job-artifact-get.cjs');
const libFile = path.join(repoRoot, 'tooling', 'mcp-gitlab', 'tools', 'lib', 'artifact-zip.cjs');

let failCount = 0;
const failures = [];
function check(label, cond, detail) {
  if (!cond) {
    failCount += 1;
    failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
  }
}
const textOf = (r) => (r && r.content && r.content[0] && r.content[0].text) || '';
const jsonOf = (r) => JSON.parse(textOf(r));

// ---- fixture zips ----------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// entry: { name, data, method (0 stored | 8 deflate | other number: stored bytes, header lies), flags, declaredSize, madeBy, attrs }
function makeZip(entries, opts) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = Buffer.from(e.data || '');
    const method = e.method === undefined ? 8 : e.method;
    const body = method === 8 ? zlib.deflateRawSync(data) : data;
    const size = e.declaredSize === undefined ? data.length : e.declaredSize;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(e.flags || 0, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(size, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(e.madeBy === undefined ? 20 : e.madeBy, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(e.flags || 0, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc32(data), 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(e.attrs || 0, 38);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  const parts = [...locals, cd, eocd];
  if (opts && opts.zip64) {
    // A zip64 end-of-central-directory locator sits right before the EOCD record.
    const loc = Buffer.alloc(20);
    loc.writeUInt32LE(0x07064b50, 0);
    parts.splice(parts.length - 1, 0, loc);
  }
  return Buffer.concat(parts);
}

const BINARY = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
const TEXT = Buffer.from('line one\nline two with unicode \u00e9\u4e2d\n'.repeat(50));
const BIG_ZEROS = Buffer.alloc(5000);

// ---- stub GitLab -----------------------------------------------------------
const NOT_FOUND = { message: '404 Not Found' };
const requests = [];
// job id -> { job: JSON of GET /jobs/:id, zip: Buffer, files: { path: Buffer } }
const FUTURE = new Date(Date.now() + 5 * 24 * 3600 * 1000).toISOString();
const PAST = new Date(Date.now() - 5 * 24 * 3600 * 1000).toISOString();
const withArchive = (id, zipBuf, files) => ({
  job: { id, status: 'success', artifacts: [{ file_type: 'archive', size: 1, filename: 'artifacts.zip', file_format: 'zip' }, { file_type: 'trace', size: 1, filename: 'job.log', file_format: null }], artifacts_file: { filename: 'artifacts.zip', size: zipBuf.length }, artifacts_expire_at: FUTURE },
  zip: zipBuf,
  files: files || {},
});
const jobs = new Map();
jobs.set(10, withArchive(10, makeZip([{ name: 'a.txt', data: 'x' }]), { 'report.bin': BINARY, 'dir/deep/r.txt': TEXT }));
jobs.set(11, { job: { id: 11, status: 'success', artifacts: [{ file_type: 'trace', size: 1, filename: 'job.log', file_format: null }], artifacts_expire_at: null }, zip: null, files: {} });
jobs.set(12, { job: { id: 12, status: 'success', artifacts: [], artifacts_expire_at: PAST }, zip: null, files: {} });
jobs.set(13, withArchive(13, makeZip([
  { name: 'stored.bin', data: BINARY, method: 0 },
  { name: 'deflated.txt', data: TEXT, method: 8 },
  { name: 'nested/', data: '', method: 0 },
  { name: 'nested/inner/x.txt', data: 'inner', method: 8 },
  { name: 'empty.txt', data: '', method: 0 },
])));
jobs.set(14, withArchive(14, makeZip([{ name: 'good.txt', data: 'good' }, { name: '../evil.txt', data: 'evil' }])));
jobs.set(15, withArchive(15, makeZip([{ name: 'good.txt', data: 'good' }, { name: '/abs-evil.txt', data: 'evil' }])));
jobs.set(16, withArchive(16, makeZip([{ name: 'small.txt', data: 'ok' }, { name: 'big.bin', data: BIG_ZEROS, method: 8 }])));
// 17: the archive declares 10 bytes for an entry that inflates to 5000 — the cap must follow the real bytes.
jobs.set(17, withArchive(17, makeZip([{ name: 'liar.bin', data: BIG_ZEROS, method: 8, declaredSize: 10 }])));
jobs.set(18, withArchive(18, makeZip([{ name: 'ok.txt', data: 'ok' }, { name: 'bz.bin', data: 'zz', method: 12 }])));
jobs.set(19, withArchive(19, makeZip([{ name: 'enc.bin', data: 'zz', method: 0, flags: 1 }])));
jobs.set(20, withArchive(20, makeZip([{ name: 'ok.txt', data: 'ok' }], { zip64: true })));
jobs.set(21, withArchive(21, makeZip([{ name: 'a\\..\\..\\evil.txt', data: 'evil' }])));
jobs.set(22, withArchive(22, makeZip([{ name: 'C:evil.txt', data: 'evil' }])));
// 23: a symbolic link entry (unix host, mode 0120777)
jobs.set(23, withArchive(23, makeZip([{ name: 'link', data: 'target', method: 0, madeBy: (3 << 8) | 20, attrs: (0o120777 << 16) >>> 0 }])));
// 40-45: archives whose entries collide with each other
jobs.set(40, withArchive(40, makeZip([{ name: 'a/', data: '', method: 0 }, { name: 'a', data: 'file', method: 0 }])));
jobs.set(41, withArchive(41, makeZip([{ name: 'a', data: 'file', method: 0 }, { name: 'a/b', data: 'child', method: 0 }])));
jobs.set(42, withArchive(42, makeZip([{ name: 'a/b', data: 'child', method: 0 }, { name: 'a', data: 'file', method: 0 }])));
jobs.set(43, withArchive(43, makeZip([{ name: 'd.txt', data: 'one', method: 0 }, { name: 'd.txt', data: 'two', method: 8 }])));
// 44: a safe file, then a file named like a directory that already exists on disk (set up by the case)
jobs.set(44, withArchive(44, makeZip([{ name: 'ok.txt', data: 'NEW', method: 0 }, { name: 'sub', data: 'file', method: 0 }])));
// 45: two files, to prove a commit failing half way restores the first
jobs.set(45, withArchive(45, makeZip([{ name: 'a.txt', data: 'new-a', method: 0 }, { name: 'b.txt', data: 'new-b', method: 0 }])));
// 24: one job whose content changes between calls (overwrite case)
let overwriteGeneration = 1;
jobs.set(24, withArchive(24, makeZip([{ name: 'r.txt', data: 'v1' }]), {}));

function send(res, status, body, headers) {
  res.writeHead(status, Object.assign({ 'Content-Type': typeof body === 'string' || Buffer.isBuffer(body) ? 'application/octet-stream' : 'application/json' }, headers || {}));
  res.end(Buffer.isBuffer(body) || typeof body === 'string' ? body : JSON.stringify(body));
}
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname.replace(/^\/api\/v4/, '');
  requests.push({ method: req.method, p, token: req.headers['private-token'] });
  let m;
  if (req.method !== 'GET') return send(res, 405, { message: '405 Method Not Allowed' });
  if ((m = p.match(/^\/projects\/1\/jobs\/(\d+)$/))) {
    const j = jobs.get(Number(m[1]));
    return j ? send(res, 200, j.job) : send(res, 404, NOT_FOUND);
  }
  if ((m = p.match(/^\/projects\/1\/jobs\/(\d+)\/artifacts$/))) {
    const j = jobs.get(Number(m[1]));
    if (!j || !j.zip) return send(res, 404, NOT_FOUND);
    if (Number(m[1]) === 24) return send(res, 200, makeZip([{ name: 'r.txt', data: 'v' + overwriteGeneration }]));
    return send(res, 200, j.zip);
  }
  if ((m = p.match(/^\/projects\/1\/jobs\/(\d+)\/artifacts\/(.+)$/))) {
    const j = jobs.get(Number(m[1]));
    const rel = decodeURIComponent(m[2]);
    if (Number(m[1]) === 24 && rel === 'r.txt') return send(res, 200, Buffer.from('f' + overwriteGeneration));
    if (!j || !Object.prototype.hasOwnProperty.call(j.files, rel)) return send(res, 404, NOT_FOUND);
    return send(res, 200, j.files[rel]);
  }
  return send(res, 404, { message: '404 stub: ' + p });
});

const walk = (dir) => {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const f = path.join(dir, d.name);
    if (d.isDirectory()) out.push(...walk(f));
    else out.push(f);
  }
  return out;
};

server.listen(0, '127.0.0.1', async () => {
  try {
    const port = server.address().port;
    const secretsDir = path.join(workDir, 'secrets');
    fs.mkdirSync(secretsDir, { recursive: true });
    fs.writeFileSync(path.join(secretsDir, 'coder.pat'), 'test-stub-token-1234567890\n', 'utf8');
    process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
    process.env.MCP_GITLAB_ROLE = 'coder';
    process.env.MCP_GITLAB_PROJECT_ID = '1';
    process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

    // The launch directory: a scratch dir standing in for the worktree root.
    const launch = path.join(workDir, 'launch');
    fs.mkdirSync(launch, { recursive: true });
    process.chdir(launch);
    const artifactsRoot = path.join(launch, 'temp_md', 'artifacts');
    const dest = (id) => path.join(artifactsRoot, String(id));

    const tool = require(toolFile);
    const zipLib = require(libFile);
    const call = (args) => tool.handler(args);
    const refusedWith = async (label, args, rule) => {
      const r = await call(args);
      let body = null;
      try { body = jsonOf(r); } catch (e) { /* not JSON */ }
      check(label + ' is a refusal tool result', r.isError === true && body !== null, textOf(r));
      check(label + ' names rule ' + rule, body && body.rule === rule && body.error.startsWith(rule + ':'), textOf(r));
      return body;
    };

    // ---- MCPT-36 input rules, no content, every role's server -------------
    {
      const before = requests.length;
      for (const bad of [0, -1, '5', 1.5, undefined, 1e21, Number.MAX_SAFE_INTEGER + 2]) {
        const r = await call({ jobId: bad });
        check('MCPT-36 jobId ' + JSON.stringify(bad) + ' refused', r.isError === true && textOf(r).includes('positive integer'), textOf(r));
      }
      check('MCPT-36 a refused input makes no request', requests.length === before, JSON.stringify(requests.slice(before)));
      const policy = require(path.join(repoRoot, 'tooling', 'mcp-gitlab', 'policy.cjs'));
      for (const role of policy.ROLES) {
        const permitted = policy.permittedToolsFor(role);
        check('MCPT-36 tool allowed for role ' + role, permitted.includes('*') || permitted.includes('job_artifact_get'), role);
      }
    }

    // ---- MCPT-37 path mode ----------------------------------------------------
    {
      const r = await call({ jobId: 10, path: 'report.bin' });
      check('MCPT-37 path mode succeeds', r.isError === false, textOf(r));
      const body = jsonOf(r);
      const target = path.join(dest(10), 'report.bin');
      check('MCPT-37 the exact bytes are on disk', fs.existsSync(target) && fs.readFileSync(target).equals(BINARY));
      check('MCPT-37 result carries the path and size', body.files.length === 1 && body.files[0].path === target && body.files[0].bytes === 256 && body.totalBytes === 256, textOf(r));
      check('MCPT-36 no content in the result', !textOf(r).includes('\u0001\u0002') && Object.keys(body.files[0]).sort().join() === 'bytes,path', textOf(r));
      const n = await call({ jobId: 10, path: 'dir/deep/r.txt' });
      check('MCPT-37 a nested path keeps its directories', fs.readFileSync(path.join(dest(10), 'dir', 'deep', 'r.txt')).equals(TEXT), textOf(n));
      check('MCPT-37 no .part file is left behind', walk(artifactsRoot).every((f) => !f.includes('.part-')), walk(artifactsRoot).join());

      for (const bad of ['../x', '/etc/passwd', 'C:\\x', 'a/../../b', 'a\\..\\b', '..']) {
        const before = requests.length;
        await refusedWith('MCPT-37 unsafe path ' + JSON.stringify(bad), { jobId: 10, path: bad }, 'unsafe-entry-path');
        check('MCPT-37 unsafe path ' + JSON.stringify(bad) + ' makes no request', requests.length === before);
      }
      check('MCPT-37 the token reached the stub', requests.some((q) => q.token === 'test-stub-token-1234567890'));
    }

    // ---- MCPT-37 / MCPT-39 archive mode: stored + deflate, byte-identical -----
    {
      const r = await call({ jobId: 13 });
      check('MCPT-37 archive mode succeeds', r.isError === false, textOf(r));
      const body = jsonOf(r);
      check('MCPT-39 stored entry is byte-identical', fs.readFileSync(path.join(dest(13), 'stored.bin')).equals(BINARY));
      check('MCPT-39 deflate entry is byte-identical', fs.readFileSync(path.join(dest(13), 'deflated.txt')).equals(TEXT));
      check('MCPT-37 a nested deflate entry is written', fs.readFileSync(path.join(dest(13), 'nested', 'inner', 'x.txt'), 'utf8') === 'inner');
      check('MCPT-37 an empty file is written empty', fs.statSync(path.join(dest(13), 'empty.txt')).size === 0);
      const byName = Object.fromEntries(body.files.map((f) => [path.basename(f.path), f.bytes]));
      check('MCPT-37 the result lists every written file with its size', body.files.length === 4 && byName['stored.bin'] === 256 && byName['deflated.txt'] === TEXT.length && byName['x.txt'] === 5 && byName['empty.txt'] === 0, textOf(r));
      check('MCPT-37 no .part file is left behind', walk(dest(13)).every((f) => !f.includes('.part-')), walk(dest(13)).join());
    }

    // ---- MCPT-39 unsupported entries and the dependency-free rule ---------------
    {
      let b = await refusedWith('MCPT-39 unsupported method', { jobId: 18 }, 'unsupported-entry');
      check('MCPT-39 the refusal names the entry and the reason', b.error.includes('bz.bin') && b.error.includes('method 12'), b.error);
      check('MCPT-39 nothing is written for it', !fs.existsSync(dest(18)));
      b = await refusedWith('MCPT-39 encrypted entry', { jobId: 19 }, 'unsupported-entry');
      check('MCPT-39 the encrypted refusal names the entry', b.error.includes('enc.bin') && b.error.includes('encrypted'), b.error);
      b = await refusedWith('MCPT-39 zip64', { jobId: 20 }, 'unsupported-entry');
      check('MCPT-39 the zip64 refusal says zip64', b.error.includes('zip64'), b.error);
      b = await refusedWith('MCPT-39 symlink entry', { jobId: 23 }, 'unsupported-entry');
      check('MCPT-39 the symlink refusal names the entry', b.error.includes('link') && b.error.includes('symbolic'), b.error);
      check('MCPT-39 none of these wrote anything', [18, 19, 20, 23].every((id) => !fs.existsSync(dest(id))));
      const src = fs.readFileSync(libFile, 'utf8') + fs.readFileSync(toolFile, 'utf8');
      const builtin = new Set(require('module').builtinModules);
      const requires = [...src.matchAll(/require\('([^']+)'\)/g)].map((x) => x[1]);
      const external = requires.filter((n) => !builtin.has(n) && !n.startsWith('.') && !n.startsWith('../'));
      check('MCPT-39 only built-in modules are required (no npm dependency)', external.length === 0, external.join());
      check('MCPT-39 the reader uses zlib and never shells out to unzip or tar', requires.includes('zlib') && !requires.includes('child_process') && !/\bunzip\b|\btar\b/.test(src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), requires.join());
    }

    // ---- MCPT-40 zip-slip --------------------------------------------------------
    {
      for (const [id, label] of [[14, '../ entry'], [15, 'absolute entry'], [21, 'backslash ..\\ entry'], [22, 'drive-letter entry']]) {
        const b = await refusedWith('MCPT-40 ' + label, { jobId: id }, 'unsafe-entry-path');
        check('MCPT-40 ' + label + ' refusal names the entry', /entry/.test(b.error), b.error);
        check('MCPT-40 ' + label + ': nothing at all is written, not even the safe entry', !fs.existsSync(dest(id)), walk(artifactsRoot).join());
      }
      check('MCPT-40 nothing escaped to the launch directory or above', !fs.existsSync(path.join(launch, 'evil.txt')) && !fs.existsSync(path.join(launch, 'temp_md', 'evil.txt')) && !fs.existsSync(path.join(launch, 'temp_md', 'artifacts', 'evil.txt')) && !fs.existsSync(path.join(workDir, 'evil.txt')));
    }

    // ---- MCPT-41 inflated-byte cap --------------------------------------------
    {
      check('MCPT-41 the production cap is 1 GB', zipLib.limits.maxInflatedBytes === 1024 * 1024 * 1024, String(zipLib.limits.maxInflatedBytes));
      zipLib.limits.maxInflatedBytes = 1000;
      try {
        let b = await refusedWith('MCPT-41 over-cap archive', { jobId: 16 }, 'size-cap-exceeded');
        check('MCPT-41 the refusal names the cap', b.error.includes('1000') && b.error.includes('cap'), b.error);
        check('MCPT-41 an over-cap archive leaves nothing behind', !fs.existsSync(dest(16)), walk(artifactsRoot).join());
        b = await refusedWith('MCPT-41 declared sizes lie', { jobId: 17 }, 'size-cap-exceeded');
        check('MCPT-41 the cap counts inflated bytes, not declared sizes', !fs.existsSync(dest(17)));
        zipLib.limits.maxInflatedBytes = 5002; // exactly what job 16 inflates to: at the cap is accepted
        const ok = await call({ jobId: 16 });
        check('MCPT-41 an archive exactly at the cap is accepted', ok.isError === false, textOf(ok));
      } finally {
        zipLib.limits.maxInflatedBytes = 1024 * 1024 * 1024;
      }
    }

    // ---- MCPT-38 overwrite, destination, worktree removal ----------------------
    {
      await call({ jobId: 24 });
      check('MCPT-38 first archive call writes v1', fs.readFileSync(path.join(dest(24), 'r.txt'), 'utf8') === 'v1');
      overwriteGeneration = 2;
      const r = await call({ jobId: 24 });
      check('MCPT-38 a repeat archive call overwrites', r.isError === false && fs.readFileSync(path.join(dest(24), 'r.txt'), 'utf8') === 'v2', textOf(r));
      overwriteGeneration = 3;
      await call({ jobId: 24, path: 'r.txt' });
      check('MCPT-38 a repeat path call overwrites', fs.readFileSync(path.join(dest(24), 'r.txt'), 'utf8') === 'f3');
      check('MCPT-38 the destination is under the launch directory', jsonOf(r).destination === dest(24) && dest(24).startsWith(launch + path.sep), textOf(r));

      // A worktree that holds files under temp_md/artifacts/ must remove without --force.
      const repo = path.join(workDir, 'wt-repo');
      const wt = path.join(workDir, 'wt-linked');
      const gitEnv = Object.assign({}, process.env, { GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' });
      const git = (cwd, ...a) => execFileSync('git', a, { cwd, env: gitEnv, stdio: ['ignore', 'pipe', 'pipe'] }).toString();
      fs.mkdirSync(repo, { recursive: true });
      git(repo, 'init', '-q');
      fs.copyFileSync(path.join(repoRoot, '.gitignore'), path.join(repo, '.gitignore'));
      fs.writeFileSync(path.join(repo, 'README'), 'x\n');
      git(repo, 'add', '.gitignore', 'README');
      git(repo, '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'init');
      git(repo, 'worktree', 'add', '-q', '-b', 'wt', wt);
      process.chdir(wt);
      const wr = await call({ jobId: 13 });
      process.chdir(launch);
      check('MCPT-38 the tool wrote into the worktree', wr.isError === false && fs.existsSync(path.join(wt, 'temp_md', 'artifacts', '13', 'stored.bin')), textOf(wr));
      check('MCPT-38 the written files are git-ignored', git(wt, 'status', '--porcelain', '--untracked-files=all').trim() === '', git(wt, 'status', '--porcelain'));
      let removeErr = '';
      try { git(repo, 'worktree', 'remove', wt); } catch (e) { removeErr = String(e.stderr || e.message); }
      check('MCPT-38 git worktree remove (no --force) succeeds with files under temp_md/artifacts', removeErr === '' && !fs.existsSync(wt), removeErr);
    }

    // ---- MCPT-42 retention -------------------------------------------------------
    {
      const old = new Date(Date.now() - 8 * 24 * 3600 * 1000);
      const fresh = new Date(Date.now() - 6 * 24 * 3600 * 1000);
      const mk = (dir, when, file) => {
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(path.join(dir, file || 'f.txt'), 'x');
        fs.utimesSync(dir, when, when);
      };
      mk(dest(7001), old); // stale job dir: removed
      mk(dest(7002), fresh); // younger than 7 days: kept
      mk(path.join(artifactsRoot, 'not-a-job'), old); // not a job directory: untouched
      mk(path.join(launch, 'temp_md', 'other'), old); // outside temp_md/artifacts: untouched
      const outsideFile = path.join(launch, 'temp_md', 'artifacts-old.txt');
      fs.writeFileSync(outsideFile, 'x');
      fs.utimesSync(outsideFile, old, old);
      mk(dest(13), old); // an old directory of the very job being fetched is swept first, then rewritten
      const r = await call({ jobId: 13 });
      check('MCPT-42 a stale job directory is removed', !fs.existsSync(dest(7001)), walk(artifactsRoot).join());
      check('MCPT-42 a younger job directory is kept', fs.existsSync(path.join(dest(7002), 'f.txt')));
      check('MCPT-42 a non-job directory under artifacts is kept', fs.existsSync(path.join(artifactsRoot, 'not-a-job', 'f.txt')));
      check('MCPT-42 nothing outside temp_md/artifacts is touched', fs.existsSync(path.join(launch, 'temp_md', 'other', 'f.txt')) && fs.existsSync(outsideFile));
      check('MCPT-42 the sweep is reported', jsonOf(r).retention.removed.includes('7001') && !jsonOf(r).retention.removed.includes('7002'), textOf(r));
      check('MCPT-42 a swept job being fetched again is rewritten', fs.readFileSync(path.join(dest(13), 'stored.bin')).equals(BINARY) && !fs.existsSync(path.join(dest(13), 'f.txt')), walk(dest(13)).join());
      // The sweep runs first, before argument checks: a refused call still tidies.
      mk(dest(7003), old);
      await call({ jobId: 0 });
      check('MCPT-42 a call refused on its input still sweeps first', !fs.existsSync(dest(7003)));
      // A job directory written now is not "old" even if its direct children are.
      const w = await call({ jobId: 10, path: 'dir/deep/r.txt' });
      check('MCPT-42 a directory written now is stamped fresh', Date.now() - fs.statSync(dest(10)).mtimeMs < 60000 && w.isError === false);
    }


    // ---- MCPT-40 collisions are refused before anything is written ----------------
    {
      for (const [id, label] of [[40, 'directory then file of the same name'], [41, 'file then a/b below it'], [42, 'a/b then file a'], [43, 'duplicate file name']]) {
        const b = await refusedWith('MCPT-40 ' + label, { jobId: id }, 'conflicting-entry');
        check('MCPT-40 ' + label + ': the refusal names the entry', /entry/.test(b.error), b.error);
        check('MCPT-40 ' + label + ': nothing is written and no raw error escapes', !fs.existsSync(dest(id)), walk(artifactsRoot).join());
      }
      // The normal repeat-call shape: the destination exists, one entry (a file named "sub") hits an existing directory.
      fs.mkdirSync(path.join(dest(44), 'sub'), { recursive: true });
      fs.writeFileSync(path.join(dest(44), 'ok.txt'), 'OLD');
      const b = await refusedWith('MCPT-40 a file over an existing directory', { jobId: 44 }, 'conflicting-entry');
      check('MCPT-40 the earlier safe entry is NOT written when a later one is refused', fs.readFileSync(path.join(dest(44), 'ok.txt'), 'utf8') === 'OLD', walk(dest(44)).join());
      check('MCPT-40 no part or backup file is left behind', walk(dest(44)).every((x) => !/\.part-|\.bak/.test(x)), walk(dest(44)).join());
      // Path mode: the target is an existing directory (left by an earlier archive call).
      const before = requests.length;
      const pb = await refusedWith('MCPT-40 path mode over an existing directory', { jobId: 13, path: 'nested' }, 'conflicting-entry');
      check('MCPT-40 path mode over a directory is refused before any request', requests.length === before && walk(dest(13)).every((x) => !x.includes('.part-')), pb.error);
      // A commit that fails half way restores what it had replaced (the rename of the second file fails).
      fs.mkdirSync(dest(45), { recursive: true });
      fs.writeFileSync(path.join(dest(45), 'a.txt'), 'old-a');
      const realRename = fs.renameSync;
      fs.renameSync = (from, to) => {
        if (String(from).includes('b.txt.part-')) { const e = new Error('EPERM: operation not permitted, rename'); e.code = 'EPERM'; e.syscall = 'rename'; throw e; }
        return realRename(from, to);
      };
      let rb;
      try { rb = await call({ jobId: 45 }); } finally { fs.renameSync = realRename; }
      check('MCPT-40 a failed commit is a refusal naming write-failed, not a raw error', rb.isError === true && jsonOf(rb).rule === 'write-failed', textOf(rb));
      check('MCPT-40 the first file is restored to its old content', fs.readFileSync(path.join(dest(45), 'a.txt'), 'utf8') === 'old-a' && !fs.existsSync(path.join(dest(45), 'b.txt')), walk(dest(45)).join());
      check('MCPT-40 nothing but the original is left in the directory', walk(dest(45)).length === 1, walk(dest(45)).join());
      // Path mode: the final rename fails; the partial file must not be left behind.
      fs.renameSync = (from, to) => {
        if (String(from).includes('.part-')) { const e = new Error('EPERM: operation not permitted, rename'); e.code = 'EPERM'; e.syscall = 'rename'; throw e; }
        return realRename(from, to);
      };
      let pr;
      try { pr = await call({ jobId: 10, path: 'report.bin' }); } finally { fs.renameSync = realRename; }
      check('MCPT-40 a failed path-mode rename is a write-failed refusal', pr.isError === true && jsonOf(pr).rule === 'write-failed', textOf(pr));
      check('MCPT-40 a failed path-mode rename leaves no partial file', walk(dest(10)).every((x) => !x.includes('.part-')), walk(dest(10)).join());
      const again = await call({ jobId: 45 });
      check('MCPT-40 a repeat call (nothing failing) still overwrites', again.isError === false && fs.readFileSync(path.join(dest(45), 'a.txt'), 'utf8') === 'new-a', textOf(again));
    }

    // ---- MCPT-37 client.download(): redirects, malformed Location, stalls, streaming ----
    {
      const gitlab = require(path.join(repoRoot, 'tooling', 'mcp-gitlab', 'gitlab.cjs'));
      const seenB = [];
      const seenA = [];
      const sockets = new Set();
      const track = (srv) => srv.on('connection', (sk) => { sockets.add(sk); sk.on('close', () => sockets.delete(sk)); });
      const srvB = http.createServer((req, res) => {
        seenB.push({ url: req.url, token: req.headers['private-token'] });
        res.writeHead(200); res.end('from-other-origin');
      });
      track(srvB);
      await new Promise((r) => srvB.listen(0, '127.0.0.1', r));
      const portB = srvB.address().port;
      let streamGrew = false;
      const srvA = http.createServer((req, res) => {
        const p = req.url.replace(/^\/api\/v4/, '');
        seenA.push({ p, token: req.headers['private-token'] });
        if (p === '/x-origin') { res.writeHead(302, { Location: 'http://127.0.0.1:' + portB + '/f' }); return res.end(); }
        if (p === '/same-origin') { res.writeHead(302, { Location: '/api/v4/final' }); return res.end(); }
        if (p === '/final') { res.writeHead(200); return res.end('same-origin-body'); }
        if (p === '/loop') { res.writeHead(302, { Location: '/api/v4/loop' }); return res.end(); }
        if (p === '/bad-location') { res.writeHead(302, { Location: 'http://127.0.0.1:99999.evil.test/f' }); return res.end(); }
        if (p === '/ftp-location') { res.writeHead(302, { Location: 'ftp://127.0.0.1/f' }); return res.end(); }
        if (p === '/stall') { res.writeHead(200, { 'Content-Length': '100000' }); res.write(Buffer.alloc(5000, 1)); return; }
        if (p === '/drop') { res.writeHead(200, { 'Content-Length': '100000' }); res.write(Buffer.alloc(5000, 1)); setTimeout(() => req.socket.destroy(), 100); return; }
        if (p === '/stream') {
          res.writeHead(200, { 'Content-Length': String(2 * 1024 * 1024) });
          res.write(Buffer.alloc(1024 * 1024, 7));
          const t0 = Date.now();
          const tick = setInterval(() => {
            let size = 0;
            try { size = fs.statSync(process.env.STREAM_DEST).size; } catch (e) { /* not yet */ }
            if (size >= 512 * 1024 || Date.now() - t0 > 4000) {
              clearInterval(tick);
              streamGrew = size >= 512 * 1024;
              res.end(Buffer.alloc(1024 * 1024, 8));
            }
          }, 20);
          return;
        }
        res.writeHead(404); res.end('{"message":"404 Not Found"}');
      });
      track(srvA);
      await new Promise((r) => srvA.listen(0, '127.0.0.1', r));
      const hostA = 'http://127.0.0.1:' + srvA.address().port;
      const client = gitlab.createClient({ host: hostA, role: 'coder', secretsDir, timeoutMs: 1000 });
      const tmp = path.join(workDir, 'dl');
      fs.mkdirSync(tmp, { recursive: true });
      const TOKEN = 'test-stub-token-1234567890';
      try {
        let r = await client.download({ path: '/x-origin', destFile: path.join(tmp, 'xo') });
        check('MCPT-37 a cross-origin redirect is followed', r.statusCode === 200 && fs.readFileSync(path.join(tmp, 'xo'), 'utf8') === 'from-other-origin', JSON.stringify(r));
        check('MCPT-37 the token is NOT sent to another origin', seenB.length === 1 && seenB[0].token === undefined, JSON.stringify(seenB));
        check('MCPT-37 the token was sent to the original origin', seenA.some((q) => q.p === '/x-origin' && q.token === TOKEN));
        r = await client.download({ path: '/same-origin', destFile: path.join(tmp, 'so') });
        check('MCPT-37 a same-origin redirect keeps the token', r.statusCode === 200 && seenA.filter((q) => q.p === '/final').every((q) => q.token === TOKEN) && seenA.some((q) => q.p === '/final'), JSON.stringify(seenA));

        const beforeLoop = seenA.length;
        let err = null;
        try { await client.download({ path: '/loop', destFile: path.join(tmp, 'loop') }); } catch (e) { err = e; }
        check('MCPT-37 a redirect loop rejects after the bound', err && /redirects/.test(err.message), err && err.message);
        check('MCPT-37 the loop stops at the cap (1 request + 5 redirects)', seenA.length - beforeLoop === 6, String(seenA.length - beforeLoop));
        check('MCPT-37 a rejected loop leaves no file', !fs.existsSync(path.join(tmp, 'loop')));

        for (const [p, re] of [['/bad-location', /invalid redirect Location/], ['/ftp-location', /non-http/]]) {
          err = null;
          try { await client.download({ path: p, destFile: path.join(tmp, 'bad') }); } catch (e) { err = e; }
          check('MCPT-37 ' + p + ' rejects (the process survives)', err && re.test(err.message), err && err.message);
        }

        err = null;
        try { await client.download({ path: '/stall', destFile: path.join(tmp, 'stall') }); } catch (e) { err = e; }
        check('MCPT-37 a stalled body times out', err && /timed out/.test(err.message), err && err.message);
        check('MCPT-37 a stalled download leaves no partial file', !fs.existsSync(path.join(tmp, 'stall')));
        err = null;
        try { await client.download({ path: '/drop', destFile: path.join(tmp, 'drop') }); } catch (e) { err = e; }
        check('MCPT-37 a connection dropped mid-body rejects', err !== null, 'no error');
        check('MCPT-37 a dropped download leaves no partial file', !fs.existsSync(path.join(tmp, 'drop')));

        process.env.STREAM_DEST = path.join(tmp, 'stream');
        const sr = await client.download({ path: '/stream', destFile: process.env.STREAM_DEST });
        check('MCPT-37 the body is written to disk while the response is still open (streamed, not buffered)', streamGrew && sr.bytes === 2 * 1024 * 1024, JSON.stringify({ streamGrew, sr }));
      } finally {
        for (const sk of sockets) sk.destroy();
        srvA.close();
        srvB.close();
      }
    }

    // ---- MCPT-43 each refusal cause is its own ------------------------------
    {
      const seen = new Set();
      const note = (b) => seen.add(b.rule);
      let b = await refusedWith('MCPT-43 unknown job', { jobId: 999 }, 'job-not-found');
      check('MCPT-43 unknown job names the pinned project', b.error.includes('pinned project'), b.error);
      note(b);
      note(await refusedWith('MCPT-43 job without artifacts (archive mode)', { jobId: 11 }, 'no-artifacts'));
      note(await refusedWith('MCPT-43 job without artifacts (path mode)', { jobId: 11, path: 'a.txt' }, 'no-artifacts'));
      note(await refusedWith('MCPT-43 expired artifacts', { jobId: 12 }, 'artifacts-expired'));
      note(await refusedWith('MCPT-43 path not in the archive', { jobId: 10, path: 'nope/missing.txt' }, 'path-not-in-archive'));
      check('MCPT-43 a missing path leaves no directory behind', !fs.existsSync(path.join(dest(10), 'nope')), walk(dest(10)).join());
      note(await refusedWith('MCPT-43 unsafe entry', { jobId: 14 }, 'unsafe-entry-path'));
      note(await refusedWith('MCPT-43 unsupported entry', { jobId: 18 }, 'unsupported-entry'));
      zipLib.limits.maxInflatedBytes = 1000;
      try { note(await refusedWith('MCPT-43 size cap', { jobId: 16 }, 'size-cap-exceeded')); } finally { zipLib.limits.maxInflatedBytes = 1024 * 1024 * 1024; }
      check('MCPT-43 the seven causes are seven distinct rules', seen.size === 7, [...seen].join());
      // A job of a tolerant shape: neither artifacts_file nor artifacts_expire_at keys at all.
      jobs.set(30, { job: { id: 30, status: 'success' }, zip: null, files: {} });
      await refusedWith('MCPT-43 a job JSON with neither artifact key', { jobId: 30 }, 'no-artifacts');
    }

    // ---- the job is looked up on the pinned project only (MCPT-36) --------------
    {
      const paths = requests.map((q) => q.p);
      check('MCPT-36 every request targets the pinned project', paths.every((p) => p.startsWith('/projects/1/')), paths.filter((p) => !p.startsWith('/projects/1/')).join());
    }
  } catch (e) {
    failCount += 1;
    failures.push('FAIL [harness]: ' + (e && e.stack ? e.stack : e));
  } finally {
    server.close();
    if (failCount > 0) {
      process.stderr.write(failures.join('\n') + '\n' + failCount + ' case(s) failed\n');
      process.exit(1);
    }
    caseGuard.reached();
    process.stdout.write('OK: mcp-gitlab-job-artifact-get oracle passed (path and archive modes byte-identical, stored and deflate, unsupported entries, zip-slip, inflated-byte cap, overwrite, 7-day sweep, worktree removal, seven distinct refusal causes)\n');
    process.exit(0);
  }
});
NODE_EOF

REPO_ROOT="$REPO_ROOT" WORK_DIR="$WORK_DIR" node "$RUNNER"
