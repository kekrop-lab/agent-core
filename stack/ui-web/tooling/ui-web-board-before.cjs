#!/usr/bin/env node
// ui-web-board-before.cjs — finds the "before" Storybook of the changes page of the board (the UI-BRD-98 fact) and writes it to a directory.
//
// Owns: walking back over the newest default-branch pipelines of the project, looking in each for the job `ui-web-screenshots` whose artifacts
// hold a Storybook build (`storybook-static/index.json`, which only a default-branch pipeline publishes and only when it built one), and
// downloading that job's artifact archive and unpacking its `storybook-static/` into the given directory.
//
// Deliberately NOT here: any decision about the board (ui-board.cjs gets the result as `--before-storybook` / `--before-missing`), and any
// failure of the job: a build that cannot be found, an expired artifact, a request that is refused or a download that fails is one line
// `missing <reason>` and exit 0, so the merge request job goes on with a changes page that names the reason (UI-BRD-93).
//
// Node core only (the http client of Node and zlib, no `unzip` in the image). Authenticates with CI_JOB_TOKEN, which succeeds only where the
// project's CI/CD job token permits the read; a refusal is a missing before with its HTTP status in the reason.
//   node ui-web-board-before.cjs --out <dir>
// Environment: CI_JOB_TOKEN, CI_PROJECT_ID, CI_DEFAULT_BRANCH, and the API base from AGENT_CORE_CI_SERVER_URL (a bare scheme://host[:port]) or
// CI_API_V4_URL.
// Output: one line on standard output, `commit <sha>` (the commit of the pipeline the build came from) or `missing <reason>`.
// Exit: 0 always for the two lines above; 2 for a usage error (an unknown option, no --out), one message on stderr.

'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const zlib = require('zlib');

// UI-BRD-98: the number of default-branch pipelines searched, a constant of the layer and no config key.
const PIPELINE_LIMIT = 20;
const JOB = 'ui-web-screenshots';
const JOBS_PER_PAGE = 100;
// A bound on the pages of one pipeline's jobs, so a server that never gives a short page cannot hold the job.
const MAX_JOB_PAGES = 20;
const BUILD_DIR = 'storybook-static';
const TIMEOUT_MS = 60000;
const MAX_REDIRECTS = 3;

class Missing extends Error {}

function apiBase(env) {
  const o = env.AGENT_CORE_CI_SERVER_URL;
  if (o !== undefined && o !== '') {
    if (!/^https?:\/\/(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\])(?::[0-9]{1,5})?$/.test(o)) throw new Missing('AGENT_CORE_CI_SERVER_URL is malformed, it must be a bare scheme://host[:port]');
    return `${o}/api/v4`;
  }
  const c = env.CI_API_V4_URL;
  if (c === undefined || c === '') throw new Missing('neither AGENT_CORE_CI_SERVER_URL nor CI_API_V4_URL is set, so there is no API to ask');
  return c.replace(/\/+$/, '');
}

// One GET; a redirect (artifacts may be served from another host) is followed without the token, which belongs to the API host only.
function get(url, token, redirects) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https:') ? https : http;
    const headers = redirects === undefined ? { 'JOB-TOKEN': token } : {};
    const req = lib.get(url, { headers }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        const left = redirects === undefined ? MAX_REDIRECTS : redirects - 1;
        if (left < 0) { reject(new Error('too many redirects')); return; }
        get(new URL(res.headers.location, url).href, token, left).then(resolve, reject);
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
      res.on('error', reject);
    });
    req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error(`no answer within ${TIMEOUT_MS / 1000} s`)));
    req.on('error', reject);
  });
}

async function getJson(url, token, what) {
  let res;
  try { res = await get(url, token); } catch (e) { throw new Missing(`${what} could not be read (${e.message})`); }
  if (res.status !== 200) throw new Missing(`${what} could not be read (HTTP ${res.status})`);
  try { return JSON.parse(res.body.toString('utf8')); } catch (e) { throw new Missing(`${what} could not be read (the answer is no JSON)`); }
}

// A job holds a usable artifact archive when it lists one and it has not expired.
function hasArchive(job, now) {
  const listed = (Array.isArray(job.artifacts) && job.artifacts.some((a) => a && a.file_type === 'archive')) || (job.artifacts_file !== undefined && job.artifacts_file !== null);
  if (!listed) return false;
  return !(typeof job.artifacts_expire_at === 'string' && Date.parse(job.artifacts_expire_at) <= now);
}

// Unpacks the entries below `storybook-static/` of a zip into `outDir`: stored and deflated entries, which is what GitLab writes. An entry
// whose name would leave the directory is refused, so an archive can never write elsewhere.
function unpack(zip, outDir) {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 22 - 65535); i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd === -1) throw new Error('the archive has no end record');
  const count = zip.readUInt16LE(eocd + 10);
  let at = zip.readUInt32LE(eocd + 16);
  let written = 0;
  for (let n = 0; n < count; n++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error('the archive directory is damaged');
    const method = zip.readUInt16LE(at + 10);
    const size = zip.readUInt32LE(at + 20);
    const nameLen = zip.readUInt16LE(at + 28);
    const extraLen = zip.readUInt16LE(at + 30);
    const commentLen = zip.readUInt16LE(at + 32);
    const local = zip.readUInt32LE(at + 42);
    const name = zip.toString('utf8', at + 46, at + 46 + nameLen);
    at += 46 + nameLen + extraLen + commentLen;
    if (!name.startsWith(`${BUILD_DIR}/`) || name.endsWith('/')) continue;
    const rel = name.slice(BUILD_DIR.length + 1);
    const dest = path.resolve(outDir, ...rel.split('/'));
    if (path.relative(outDir, dest).split(path.sep).includes('..') || path.isAbsolute(path.relative(outDir, dest))) throw new Error(`the archive entry ${JSON.stringify(name)} lies outside the directory`);
    if (zip.readUInt32LE(local) !== 0x04034b50) throw new Error('the archive has a damaged entry');
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + size);
    let bytes;
    if (method === 0) bytes = data;
    else if (method === 8) bytes = zlib.inflateRawSync(data);
    else throw new Error(`the archive entry ${JSON.stringify(name)} is compressed in a way this reader does not know (method ${method})`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, bytes);
    written++;
  }
  return written;
}

// Returns the sha of the pipeline whose build was written to `outDir`; throws Missing with the reason otherwise.
async function find(env, outDir, now) {
  const token = env.CI_JOB_TOKEN;
  if (token === undefined || token === '') throw new Missing('CI_JOB_TOKEN is not set, so the default-branch pipelines cannot be read');
  const project = env.CI_PROJECT_ID;
  if (project === undefined || project === '') throw new Missing('CI_PROJECT_ID is not set');
  const branch = env.CI_DEFAULT_BRANCH;
  if (branch === undefined || branch === '') throw new Missing('CI_DEFAULT_BRANCH is not set');
  const base = `${apiBase(env)}/projects/${encodeURIComponent(project)}`;
  const pipelines = await getJson(`${base}/pipelines?ref=${encodeURIComponent(branch)}&order_by=id&sort=desc&per_page=${PIPELINE_LIMIT}`, token, 'the default-branch pipelines');
  if (!Array.isArray(pipelines) || pipelines.length === 0) throw new Missing('the default branch has no pipeline');
  let searched = 0;
  for (const p of pipelines.slice(0, PIPELINE_LIMIT)) {
    searched++;
    // A pipeline may hold more jobs than one page: the pages are read until the job is found or a page is short, so the job is never missed
    // for sitting on a later page. A failed read of any page is a missing before, as for the first.
    let job;
    for (let page = 1; job === undefined && page <= MAX_JOB_PAGES; page++) {
      const jobs = await getJson(`${base}/pipelines/${p.id}/jobs?per_page=${JOBS_PER_PAGE}&page=${page}`, token, `the jobs of the default-branch pipeline ${p.id}`);
      const list = Array.isArray(jobs) ? jobs : [];
      job = list.find((j) => j && j.name === JOB && hasArchive(j, now));
      if (list.length < JOBS_PER_PAGE) break;
    }
    if (job === undefined) continue;
    // The one file is asked for first: a pipeline whose job built no Storybook (the marker of the screenshot job) answers 404 and the walk goes on
    // without downloading its archive.
    let probe;
    try { probe = await get(`${base}/jobs/${job.id}/artifacts/${BUILD_DIR}/index.json`, token); } catch (e) { throw new Missing(`the Storybook of pipeline ${p.id} could not be read (${e.message})`); }
    if (probe.status === 404) continue;
    if (probe.status !== 200) throw new Missing(`the Storybook of pipeline ${p.id} could not be read (HTTP ${probe.status})`);
    let archive;
    try { archive = await get(`${base}/jobs/${job.id}/artifacts`, token); } catch (e) { throw new Missing(`the Storybook of pipeline ${p.id} could not be downloaded (${e.message})`); }
    if (archive.status !== 200) throw new Missing(`the Storybook of pipeline ${p.id} could not be downloaded (HTTP ${archive.status})`);
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.mkdirSync(outDir, { recursive: true });
    try {
      if (unpack(archive.body, outDir) === 0 || !fs.existsSync(path.join(outDir, 'index.json'))) throw new Error(`the archive holds no ${BUILD_DIR}/index.json`);
    } catch (e) {
      fs.rmSync(outDir, { recursive: true, force: true });
      throw new Missing(`the Storybook of pipeline ${p.id} could not be unpacked (${e.message})`);
    }
    if (typeof p.sha !== 'string' || p.sha === '') throw new Missing(`pipeline ${p.id} names no commit`);
    return p.sha;
  }
  throw new Missing(`none of the newest ${searched} default-branch pipelines holds a Storybook build of ${JOB} (a default-branch pipeline builds one only when it compares screenshots, and artifacts expire)`);
}

async function main() {
  const argv = process.argv.slice(2);
  let out = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out' && i + 1 < argv.length) { out = path.resolve(argv[++i]); } else {
      process.stderr.write(`ui-web-board-before: unknown or incomplete option ${argv[i]} (usage: --out <dir>)\n`);
      process.exitCode = 2;
      return;
    }
  }
  if (out === null) {
    process.stderr.write('ui-web-board-before: option --out <dir> is required\n');
    process.exitCode = 2;
    return;
  }
  let line;
  try {
    line = `commit ${await find(process.env, out, Date.now())}`;
  } catch (e) {
    // Any other error is a missing before as well: nothing the search meets may fail the job (UI-BRD-98). The reason is one line.
    const why = e instanceof Missing ? e.message : `the search failed unexpectedly (${e && e.message})`;
    line = `missing ${why.replace(/\s+/g, ' ')}`;
  }
  process.stdout.write(`${line}\n`);
}

if (require.main === module) main();

module.exports = { find, unpack, apiBase, PIPELINE_LIMIT };
