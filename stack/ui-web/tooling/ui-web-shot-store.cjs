// ui-web-shot-store.cjs — the kept renders of the screenshot job (facts UI-WEB-642, UI-WEB-645 to UI-WEB-651, UI-WEB-681 to 683): the search for the store of
// an earlier run among the job artifacts, the checks of what it holds, and the store this run publishes. Not a command: it is required.
// Node core only (the http client of Node and zlib, no `unzip` in the image).
//
// The accessibility job keeps the results of its scans in a store of the same rules (UI-WA-103): `bind` gives the same functions for another
// job, variable, marker and kind of result. What this module says of a picture then holds of that result.
//
// Owns: the variables UI_WEB_SCREENSHOTS_STORE and UI_WEB_ARTIFACT_LIMIT_MB, what the limit leaves out of a store, the walk over the pipelines, the reading of an artifact archive, the format of a store,
// its bounds, and writing it into the output directory of the job.
//
// Deliberately NOT here: the keys (ui-web-shot-key.cjs), which render a run keeps or takes, every finding and every file of a run (the
// engine), and any failure of the job: whatever goes wrong here is one reason, and the run renders (UI-WEB-650).
//
// A store is `<out>/store/store.json` with the pictures it names, each by a path relative to `<out>`: a proposed baseline or a story image
// the artifact holds anyway, or a file of `<out>/store/` (UI-WEB-648). A read store is untrusted input (UI-WEB-649): it is read from the
// archive in place, so nothing of it is ever written out, and no name of it is used as a path of this machine.
//
// API
//   modeOf(env)                 -> 'read' | 'off'; throws StoreUsageError for another value of the variable (UI-WEB-651)
//   limitOf(env)                -> the limit of the artifact in bytes; throws StoreUsageError for a bad UI_WEB_ARTIFACT_LIMIT_MB (UI-WEB-682)
//   limitLine(done)             -> the log line of what `finish` left out for the limit, or null (UI-WEB-684)
//   findStore({env, scratch})   -> {from: {pipeline, where}, archive} or {reason}; `scratch` is a directory the download is written into;
//                                  the whole of it ends after `deadlineMs`, 10 minutes
//   openStore(archive)          -> {get(id, key), data(id), stories, size} or {reason}
//     data(id)                  -> what an entry says before its key is known (a key may depend on it); undefined with no sound entry
//     get(id, key)              -> {data, png: Buffer | null}, or null when the entry is absent, of another key or does not check
//   bind({format, variable, job, extension, kinds, validEntry, readable}) -> {FORMAT, modeOf, findStore, openStore, createWriter}
//   createWriter(out, {limit, within, also}) -> {add(entry), read(id), remove(id), setStories(stories), finish()}
//     limit  the bytes all files of `within` (default `out`) and of the directories `also` may have together (UI-WEB-681); none when absent
//     add({id, key, kind, data, png}) `png` the picture or null
//     read(id)                  -> {data, png: Buffer | null} of an entry added, the picture read from disk; null when there is none
//     finish()                  -> {entries, bytes, leftOut, over, limit}: what is published, how many entries the limit left out and
//                                  whether the files besides the store alone exceed it; may be called again after more entries. A picture
//                                  that a file of <out> holds too is named there and not kept a second time (UI-WEB-648)

'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const zlib = require('zlib');
const crypto = require('crypto');
const png = require('../../ui/tooling/ui-png.cjs');
const { apiBase } = require('./ui-web-board-before.cjs');

// The store below the output directory of the job, which is a directory of the artifact named as the job is.
const MANIFEST = 'store/store.json';
// UI-WEB-646: constants of the layer and no config key.
const RAN_PIPELINES = 20;
const LISTED_PIPELINES = 100;
const JOB_PAGES = 20;
// UI-WEB-648: the bounds of a store and of one picture.
const MAX_STORE = 1024 * 1024 * 1024;
const MAX_PICTURE = 32 * 1024 * 1024;
const MAX_MANIFEST = 256 * 1024 * 1024;
// Pixels of one picture, so a small file cannot unpack into the memory of the machine.
const MAX_PIXELS = 100 * 1000 * 1000;
// The whole archive holds the output of the job besides the store.
const MAX_ARCHIVE = 4 * 1024 * 1024 * 1024;
// UI-WEB-682: the limit of the whole artifact, in MB of 1048576 bytes; the default stays below GitLab's own 100 MB.
const LIMIT_VARIABLE = 'UI_WEB_ARTIFACT_LIMIT_MB';
const MB = 1024 * 1024;
const DEFAULT_LIMIT_MB = 90;
const MAX_LIMIT_MB = 1024;
const TIMEOUT_MS = 60000;
// The longest the whole search and download may take, so a server that answers slowly without end costs renders and never the job.
const DEADLINE_MS = 10 * 60 * 1000;
const MAX_REDIRECTS = 3;
const RAN = new Set(['success', 'failed', 'canceled']);
const HEX = /^[0-9a-f]{64}$/;

class StoreUsageError extends Error {}
class Unusable extends Error {}

const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');

function modeOfVariable(env, VARIABLE) {
  const value = env[VARIABLE];
  if (value === undefined || value === '') return 'read';
  if (value === 'off') return 'off';
  throw new StoreUsageError(`${VARIABLE} is ${JSON.stringify(value)}; it takes "off", or is unset or empty`);
}

function limitOf(env) {
  const value = env[LIMIT_VARIABLE];
  if (value === undefined || value === '') return DEFAULT_LIMIT_MB * MB;
  const mb = /^[0-9]+$/.test(value) ? Number(value) : 0;
  if (mb >= 1 && mb <= MAX_LIMIT_MB) return mb * MB;
  throw new StoreUsageError(`${LIMIT_VARIABLE} is ${JSON.stringify(value)}; it takes a whole number from 1 to ${MAX_LIMIT_MB} (MB), or is unset or empty`);
}

function limitLine({ leftOut, over, limit }) {
  const named = `the limit of ${limit / MB} MB (${LIMIT_VARIABLE})`;
  if (over) return `the files besides the store alone exceed ${named}: ${leftOut} entries left out`;
  return leftOut > 0 ? `${leftOut} entries left out to keep the artifact within ${named}` : null;
}

// ---------------------------------------------------------------------------
// The API
// ---------------------------------------------------------------------------

// One GET. `into` is a file the body is streamed to; else it is kept, up to `limit` bytes, or with `keep` false only counted. A redirect (artifacts may be served from
// another host) is followed without the token, which belongs to the API host only.
function get(url, token, { into = null, keep = true, limit = 64 * 1024 * 1024, redirects = MAX_REDIRECTS, until = Date.now() + DEADLINE_MS } = {}) {
  return new Promise((done, failed) => {
    let timer = null;
    let late = null;
    const resolve = (value) => { clearTimeout(timer); done(value); };
    const reject = (e) => { clearTimeout(timer); failed(late || e); };
    if (Date.now() >= until) { failed(new Error('the search and download of a store took too long')); return; }
    const lib = url.startsWith('https:') ? https : http;
    const req = lib.get(url, { headers: token === null ? {} : { 'JOB-TOKEN': token } }, (res) => {
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        if (redirects <= 0) { reject(new Error('too many redirects')); return; }
        clearTimeout(timer);
        get(new URL(res.headers.location, url).href, null, { into, keep, limit, redirects: redirects - 1, until }).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        resolve({ status: res.statusCode, body: Buffer.alloc(0) });
        return;
      }
      const chunks = [];
      let size = 0;
      let fd = null;
      const fail = (e) => {
        if (fd !== null) fs.closeSync(fd);
        fd = null;
        res.destroy();
        reject(e);
      };
      if (into !== null) fd = fs.openSync(into, 'w');
      res.on('data', (c) => {
        size += c.length;
        if (size > limit) { fail(new Error(`the answer is larger than ${limit} bytes`)); return; }
        try {
          if (into !== null) fs.writeSync(fd, c); else if (keep) chunks.push(c);
        } catch (e) { fail(e); }
      });
      res.on('end', () => {
        if (fd !== null) fs.closeSync(fd);
        fd = null;
        resolve({ status: 200, body: Buffer.concat(chunks) });
      });
      res.on('aborted', () => fail(new Error('the answer was cut off')));
      res.on('error', fail);
    });
    // The socket timeout below ends a silent server; this ends one that goes on sending.
    timer = setTimeout(() => {
      late = new Error('the search and download of a store took too long');
      req.destroy(late);
      reject(late);
    }, until - Date.now());
    req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error(`no answer within ${TIMEOUT_MS / 1000} s`)));
    req.on('error', reject);
  });
}

async function getList(url, token, what, until) {
  let res;
  try { res = await get(url, token, { until }); } catch (e) { throw new Unusable(`${what} could not be read (${e.message})`); }
  if (res.status !== 200) throw new Unusable(`${what} could not be read (HTTP ${res.status})`);
  let value;
  try { value = JSON.parse(res.body.toString('utf8')); } catch (_) { value = null; }
  if (!Array.isArray(value)) throw new Unusable(`${what} could not be read (the answer is no list)`);
  return value;
}

const hasArchive = (job, now) => ((Array.isArray(job.artifacts) && job.artifacts.some((a) => a && a.file_type === 'archive')) || Boolean(job.artifacts_file))
  && !(typeof job.artifacts_expire_at === 'string' && Date.parse(job.artifacts_expire_at) <= now);

// The newest run of the job that published a store, among the pipelines of one ref: {pipeline, job} or null (UI-WEB-645, UI-WEB-646).
// A run is found by its job, green or red.
async function search({ JOB, OUT_IN_ARCHIVE }, base, token, query, ownJob, now, until) {
  const pipelines = await getList(`${base}/pipelines?${query}&order_by=id&sort=desc&per_page=${LISTED_PIPELINES}`, token, 'the pipelines', until);
  let ran = 0;
  for (const p of pipelines.slice(0, LISTED_PIPELINES)) {
    if (ran >= RAN_PIPELINES) break;
    if (!p || !Number.isSafeInteger(p.id)) continue;
    const jobs = [];
    for (let page = 1; page <= JOB_PAGES; page++) {
      const list = await getList(`${base}/pipelines/${p.id}/jobs?include_retried=true&per_page=100&page=${page}`, token, `the jobs of the pipeline ${p.id}`, until);
      jobs.push(...list.filter((j) => j && j.name === JOB && RAN.has(j.status) && Number.isSafeInteger(j.id) && String(j.id) !== ownJob));
      if (list.length < 100) break;
    }
    if (jobs.length === 0) continue;
    ran++;
    for (const job of jobs.sort((a, b) => b.id - a.id)) {
      if (!hasArchive(job, now)) continue;
      // Only the status is asked: the list of a large run is not held.
      const probe = await get(`${base}/jobs/${job.id}/artifacts/${OUT_IN_ARCHIVE}${MANIFEST}`, token, { keep: false, limit: MAX_MANIFEST, until });
      if (probe.status === 404) continue;
      if (probe.status !== 200) throw new Unusable(`the store of the pipeline ${p.id} could not be read (HTTP ${probe.status})`);
      return { pipeline: p.id, job: job.id };
    }
  }
  return null;
}

async function findStoreOf(spec, { env, scratch, now = Date.now(), deadlineMs = DEADLINE_MS }) {
  const until = Date.now() + deadlineMs;
  try {
    const token = env.CI_JOB_TOKEN;
    const project = env.CI_PROJECT_ID;
    if (!token || !project) throw new Unusable('CI_JOB_TOKEN or CI_PROJECT_ID is not set');
    const base = `${apiBase(env)}/projects/${encodeURIComponent(project)}`;
    const own = String(env.CI_JOB_ID || '');
    const places = [];
    if (env.CI_MERGE_REQUEST_REF_PATH) places.push(['the merge request', `ref=${encodeURIComponent(env.CI_MERGE_REQUEST_REF_PATH)}`]);
    if (env.CI_DEFAULT_BRANCH) places.push(['the default branch', `ref=${encodeURIComponent(env.CI_DEFAULT_BRANCH)}&source=push`]);
    for (const [where, query] of places) {
      const found = await search(spec, base, token, query, own, now, until);
      if (found === null) continue;
      const archive = path.join(scratch, 'store-archive.zip');
      const res = await get(`${base}/jobs/${found.job}/artifacts`, token, { into: archive, limit: MAX_ARCHIVE, until });
      if (res.status !== 200) throw new Unusable(`the store of the pipeline ${found.pipeline} could not be downloaded (HTTP ${res.status})`);
      return { from: { pipeline: found.pipeline, where }, archive };
    }
    return { reason: 'no earlier run of the merge request and none of the default branch published a store that is still there' };
  } catch (e) {
    return { reason: String((e && e.message) || e).replace(/\s+/g, ' ') };
  }
}

// ---------------------------------------------------------------------------
// The archive
// ---------------------------------------------------------------------------

function readAt(fd, position, length) {
  const buf = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const n = fs.readSync(fd, buf, done, length - done, position + done);
    if (n === 0) throw new Unusable('the archive is cut off');
    done += n;
  }
  return buf;
}

// The entries of a zip by name: {size, read(limit)}. A symbolic link is no entry, and a name that occurs twice makes the archive unusable.
function zipEntries(fd) {
  const total = fs.fstatSync(fd).size;
  const tail = readAt(fd, Math.max(0, total - 65557), Math.min(total, 65557));
  let end = -1;
  for (let i = tail.length - 22; i >= 0; i--) if (tail.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end === -1) throw new Unusable('the archive has no end record');
  const count = tail.readUInt16LE(end + 10);
  const dirSize = tail.readUInt32LE(end + 12);
  const dirAt = tail.readUInt32LE(end + 16);
  if (count === 0xffff || dirAt === 0xffffffff || dirSize > MAX_MANIFEST || dirAt + dirSize > total) throw new Unusable('the archive directory is of a form that is not read');
  const dir = readAt(fd, dirAt, dirSize);
  const out = new Map();
  let at = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > dir.length || dir.readUInt32LE(at) !== 0x02014b50) throw new Unusable('the archive directory is damaged');
    const method = dir.readUInt16LE(at + 10);
    const packed = dir.readUInt32LE(at + 20);
    const size = dir.readUInt32LE(at + 24);
    const nameLength = dir.readUInt16LE(at + 28);
    const mode = dir.readUInt32LE(at + 38) >>> 16;
    const local = dir.readUInt32LE(at + 42);
    const name = dir.toString('utf8', at + 46, at + 46 + nameLength);
    at += 46 + nameLength + dir.readUInt16LE(at + 30) + dir.readUInt16LE(at + 32);
    if (out.has(name)) throw new Unusable('the archive holds one name twice');
    if ((mode & 0o170000) === 0o120000) continue;
    out.set(name, {
      size,
      read(limit) {
        if (size > limit || packed > limit + 1024 || (method !== 0 && method !== 8)) return null;
        const head = readAt(fd, local, 30);
        if (head.readUInt32LE(0) !== 0x04034b50) return null;
        const data = readAt(fd, local + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), packed);
        const bytes = method === 0 ? data : zlib.inflateRawSync(data, { maxOutputLength: limit });
        return bytes.length === size ? bytes : null;
      },
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// The format
// ---------------------------------------------------------------------------

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const textOrNull = (v) => v === null || typeof v === 'string';
const params = (d) => isObject(d) && textOrNull(d.ds) && textOrNull(d.screen) && textOrNull(d.state);
// A path below the output directory: relative, no `..`, no empty part, no backslash and no drive.
const safePath = (p) => typeof p === 'string' && p !== '' && !p.includes('\\') && !p.includes('\0') && !/^[A-Za-z]:/.test(p) && p.split('/').every((s) => s !== '' && s !== '.' && s !== '..');

// Whether an entry is complete and of the shape every entry has; `KINDS` the kinds of the job.
function wellFormed(e, KINDS) {
  if (!isObject(e) || typeof e.id !== 'string' || typeof e.key !== 'string' || !HEX.test(e.key) || !KINDS.has(e.kind)) return false;
  const p = e.picture;
  return p === null || (isObject(p) && safePath(p.path) && typeof p.sha256 === 'string' && HEX.test(p.sha256) && Number.isSafeInteger(p.bytes) && p.bytes >= 0 && p.bytes <= MAX_PICTURE);
}

// The shape of an entry of the screenshot job by its kind.
function validShot(e) {
  const p = e.picture;
  if (e.kind === 'sample') return p !== null && e.data === null;
  if (e.kind === 'snapshot') return p === null && isObject(e.data) && Boolean(e.data.drift);
  if (!params(e.data) || !(e.data.geometry === null || isObject(e.data.geometry))) return false;
  // A story of a state of an element has its picture; a root that was not found is never kept (UI-WEB-644).
  if (e.kind === 'story') return (p !== null) === (e.data.ds !== null && e.data.state !== null);
  return true;
}

const validStories = (s) => isObject(s) && Array.isArray(s.files) && s.files.every((f) => Array.isArray(f) && f.length === 2 && typeof f[0] === 'string' && typeof f[1] === 'string' && HEX.test(f[1]))
  && Array.isArray(s.list) && s.list.every((l) => isObject(l) && typeof l.id === 'string' && typeof l.importPath === 'string' && (l.params === null || params(l.params)));

// A readable PNG of no more pixels than the bound.
// The one header comes first and says the size the decoder will use, so the size checked is the size unpacked.
function readablePng(bytes) {
  if (bytes.length < 33 || bytes.readUInt32BE(8) !== 13 || bytes.toString('latin1', 12, 16) !== 'IHDR' || bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > MAX_PIXELS) return false;
  for (let at = 33; at + 12 <= bytes.length; at += 12 + bytes.readUInt32BE(at)) {
    if (bytes.toString('latin1', at + 4, at + 8) === 'IHDR') return false;
  }
  try { png.decode(bytes); return true; } catch (_) { return false; }
}

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

function openStoreOf({ FORMAT, OUT_IN_ARCHIVE, validEntry, readable }, archive) {
  let fd = null;
  try {
    fd = fs.openSync(archive, 'r');
    const zip = zipEntries(fd);
    const file = zip.get(OUT_IN_ARCHIVE + MANIFEST);
    if (file === undefined) throw new Unusable('the artifact holds no store');
    const text = file.read(MAX_MANIFEST);
    if (text === null) throw new Unusable('the list of the store is damaged or too large');
    let doc;
    try { doc = JSON.parse(text.toString('utf8')); } catch (_) { throw new Unusable('the list of the store is no JSON'); }
    if (!isObject(doc) || doc.format !== FORMAT) throw new Unusable('the store is of another format');
    if (!Array.isArray(doc.entries)) throw new Unusable('the store has no list of entries');
    const entries = new Map();
    const pictures = new Set();
    let size = text.length;
    for (const e of doc.entries) {
      if (!isObject(e) || typeof e.id !== 'string') throw new Unusable('the store has an entry with no name');
      if (entries.has(e.id)) throw new Unusable('the store names one render twice');
      entries.set(e.id, e);
      const p = validEntry(e) ? e.picture : null;
      if (p !== null && !pictures.has(p.path)) {
        pictures.add(p.path);
        const held = zip.get(OUT_IN_ARCHIVE + p.path);
        size += held === undefined ? 0 : held.size;
      }
    }
    if (size > MAX_STORE) throw new Unusable(`the store is larger than ${MAX_STORE} bytes`);
    return {
      size,
      stories: validStories(doc.stories) ? doc.stories : null,
      data(id) {
        const e = entries.get(id);
        return e === undefined || !validEntry(e) ? undefined : e.data;
      },
      get(id, key) {
        const e = entries.get(id);
        if (e === undefined || !validEntry(e) || e.key !== key) return null;
        if (e.picture === null) return { data: e.data, png: null };
        try {
          const held = zip.get(OUT_IN_ARCHIVE + e.picture.path);
          const bytes = held === undefined ? null : held.read(MAX_PICTURE);
          if (bytes === null || bytes.length !== e.picture.bytes || sha(bytes) !== e.picture.sha256 || !readable(bytes)) return null;
          return { data: e.data, png: bytes };
        } catch (_) {
          return null;
        }
      },
    };
  } catch (e) {
    if (fd !== null) fs.closeSync(fd);
    return { reason: e instanceof Unusable ? e.message : `the store cannot be read (${String((e && e.message) || e).split('\n')[0]})` };
  }
}

// ---------------------------------------------------------------------------
// Writing
// ---------------------------------------------------------------------------

// The bytes of the files below a directory, without the directory `skip`; a directory that is not there has none.
function treeBytes(dir, skip) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { if (e.code === 'ENOENT') return 0; throw e; }
  let sum = 0;
  for (const e of entries) {
    const file = path.join(dir, e.name);
    if (e.isDirectory()) { if (path.resolve(file) !== skip) sum += treeBytes(file, skip); } else if (e.isFile()) sum += fs.statSync(file).size;
  }
  return sum;
}

// `reuse` keeps the files an earlier writer of the same run left in the store, for the rebuild of a run that was ended.
function createWriterOf({ FORMAT, extension, validEntry }, out, { maxStore = MAX_STORE, maxPicture = MAX_PICTURE, limit = Infinity, within = out, also = [], reuse = false, gone = [] } = {}) {
  // `gone`: folders the job removes before it ends. Nothing in them is named by the store or counted.
  const removed = gone.map((d) => path.resolve(d));
  const isGone = (file) => removed.some((d) => file === d || file.startsWith(`${d}${path.sep}`));
  const dir = path.join(out, 'store');
  if (!reuse) fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const entries = new Map();
  const counted = new Set();
  // The files of the store this writer has written whole.
  const written = new Set();
  const put = (where, picture) => {
    if (written.has(where)) return;
    fs.writeFileSync(path.join(out, ...where.split('/')), picture);
    written.add(where);
  };
  let bytes = 0;
  let stories = null;
  // The pictures of the output directory besides the store, by their checksum.
  const elsewhere = () => {
    const found = new Map();
    const walk = (rel) => {
      for (const e of fs.readdirSync(path.join(out, rel), { withFileTypes: true })) {
        const child = rel === '' ? e.name : `${rel}/${e.name}`;
        if (e.isDirectory()) { if (child !== 'store' && !isGone(path.resolve(out, child))) walk(child); } else if (e.isFile() && e.name.endsWith(extension)) {
          const digest = sha(fs.readFileSync(path.join(out, child)));
          if (!found.has(digest)) found.set(digest, child);
        }
      }
    };
    walk('');
    return found;
  };
  return {
    add({ id, key, kind, data = null, png: picture = null }) {
      let held = null;
      if (picture !== null) {
        if (picture.length > maxPicture) return false;
        const digest = sha(picture);
        const where = `store/${digest}${extension}`;
        const size = counted.has(where) ? 0 : picture.length;
        if (bytes + size > maxStore) return false;
        put(where, picture);
        counted.add(where);
        bytes += size;
        held = { path: where, sha256: digest, bytes: picture.length };
      }
      const entry = { id, key, kind, data, picture: held };
      // What would not be read back is not kept.
      if (!validEntry(entry)) return false;
      entries.set(id, entry);
      return true;
    },
    // Writes the file of an entry that is not yet part of the store, and returns the entry as a run record holds it, its picture by
    // checksum and size; null for one that would not be read back.
    stage({ id, key, kind, data = null, png: picture = null }) {
      let held = null;
      if (picture !== null) {
        if (picture.length > maxPicture) return null;
        const digest = sha(picture);
        held = { path: `store/${digest}${extension}`, sha256: digest, bytes: picture.length };
      }
      if (!validEntry({ id, key, kind, data, picture: held })) return null;
      if (held !== null) put(held.path, picture);
      return { id, key, kind, data, picture: held === null ? null : { sha256: held.sha256, bytes: held.bytes } };
    },
    // Takes an entry back; `finish` removes a picture that no entry names.
    remove(id) {
      entries.delete(id);
    },
    // The writer holds no picture: each is on disk from the moment it is added.
    read(id) {
      const e = entries.get(id);
      if (e === undefined) return null;
      return { data: e.data, png: e.picture === null ? null : fs.readFileSync(path.join(out, ...e.picture.path.split('/'))) };
    },
    setStories(value) {
      stories = validStories(value) ? value : null;
    },
    finish() {
      let list = [...entries.values()].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
      const held = elsewhere();
      for (const e of list) {
        const at = e.picture === null ? undefined : held.get(e.picture.sha256);
        if (at === undefined || !e.picture.path.startsWith('store/')) continue;
        fs.rmSync(path.join(out, ...e.picture.path.split('/')), { force: true });
        e.picture = { ...e.picture, path: at };
      }
      // Whatever named it, an entry whose picture will not be there for the next run is not published.
      const there = (e) => e.picture === null || (!isGone(path.resolve(out, e.picture.path)) && fs.existsSync(path.join(out, ...e.picture.path.split('/'))));
      for (const e of list) if (!there(e)) entries.delete(e.id);
      list = list.filter((e) => entries.has(e.id));
      // A picture no entry names, of a refused or replaced entry, is no part of the store and would count against the limit.
      const named = new Set(list.map((e) => (e.picture === null ? null : e.picture.path)));
      for (const name of fs.readdirSync(dir)) if (!named.has(`store/${name}`)) fs.rmSync(path.join(dir, name), { force: true });

      // UI-WEB-683: a file of the store goes with every entry that names it; any other entry is a group of its own and frees its line.
      const sizeOf = (e) => Buffer.byteLength(JSON.stringify(e)) + 1;
      const emptyText = (value) => Buffer.byteLength(JSON.stringify({ format: FORMAT, stories: value, entries: [] })) + 1;
      const groups = new Map();
      const used = new Map();
      // `listed` is the size of the list, `read` of the distinct pictures it names, `inStore` of those that are files of the store.
      let listed = emptyText(stories);
      let read = 0;
      let inStore = 0;
      for (const e of list) {
        const bytes = sizeOf(e);
        const id = Buffer.from(e.id);
        const stored = e.picture !== null && e.picture.path.startsWith('store/');
        listed += bytes;
        if (e.picture !== null) {
          if (!used.has(e.picture.path)) {
            read += e.picture.bytes;
            if (stored) inStore += e.picture.bytes;
          }
          used.set(e.picture.path, (used.get(e.picture.path) || 0) + 1);
        }
        const name = stored ? e.picture.path : `entry ${e.id}`;
        let group = groups.get(name);
        if (group === undefined) groups.set(name, group = { entries: [], frees: stored ? e.picture.bytes : 0, least: id });
        group.entries.push(e);
        group.frees += bytes;
        if (Buffer.compare(id, group.least) < 0) group.least = id;
      }
      const order = [...groups.values()].sort((a, b) => b.frees / b.entries.length - a.frees / a.entries.length || Buffer.compare(a.least, b.least));
      // UI-WEB-681: what the artifact holds besides this store.
      const bytesOf = (folders) => folders.reduce((sum, d) => sum + treeBytes(d, path.resolve(dir)), 0);
      const other = limit === Infinity ? 0 : bytesOf([within, ...also]) - bytesOf(removed);
      const over = other > limit;
      // UI-WEB-648: the bound is of the store as it is read, its list included.
      const readable = () => read + listed <= maxStore && listed <= MAX_MANIFEST;
      const fits = () => other + inStore + listed - (entries.size > 0 ? 1 : 0) <= limit; // `listed` counts one comma too many
      let leftOut = 0;
      for (const group of order) {
        const inBound = readable();
        if (inBound && !over && fits()) break;
        if (inBound) leftOut += group.entries.length;
        for (const e of group.entries) {
          entries.delete(e.id);
          listed -= sizeOf(e);
          if (e.picture === null) continue;
          used.set(e.picture.path, used.get(e.picture.path) - 1);
          if (used.get(e.picture.path) > 0) continue;
          read -= e.picture.bytes;
          if (!e.picture.path.startsWith('store/')) continue;
          inStore -= e.picture.bytes;
          fs.rmSync(path.join(out, ...e.picture.path.split('/')), { force: true });
        }
      }
      // With every entry gone, the list of the stories is what is left to give up.
      let kept = stories;
      if (over || !fits()) {
        listed -= emptyText(kept) - emptyText(null);
        kept = null;
      }
      // Not even an empty list fits: nothing of the store is published. A run whose other files alone exceed the limit publishes it empty.
      if (!over && !fits()) {
        fs.rmSync(dir, { recursive: true, force: true });
        return { entries: 0, bytes: 0, leftOut, over, limit };
      }
      const published = list.filter((e) => entries.has(e.id));
      const text = `${JSON.stringify({ format: FORMAT, stories: kept, entries: published })}\n`;
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, 'store.json');
      fs.writeFileSync(`${file}.part`, text);
      fs.renameSync(`${file}.part`, file);
      return { entries: published.length, bytes: read + Buffer.byteLength(text), leftOut, over, limit };
    },
  };
}

// The store of a run that was ended (UI-WA-117, UI-WEB-701), from the entries of its run record as `stage` gave them. The bytes of a
// picture are taken by checksum from the store folder of `source` or from any picture of it (a run that died in `finish` may have dropped
// one in favour of an identical file). An entry whose bytes are not found whole is dropped. With nothing to keep nothing is published, so
// an earlier store is still found (UI-WEB-645): the result is then null, else that of `finish`.
function rebuildOf(spec, out, records, { source = out, ...options } = {}) {
  const found = new Map();
  const walk = (dir) => {
    let listed;
    try { listed = fs.readdirSync(dir, { withFileTypes: true }); } catch (_) { return; }
    for (const e of listed) {
      const file = path.join(dir, e.name);
      if (e.isDirectory()) walk(file);
      else if (e.isFile() && e.name.endsWith(spec.extension)) found.set(sha(fs.readFileSync(file)), file);
    }
  };
  walk(source);
  const entries = new Map();
  for (const r of records) {
    if (!isObject(r) || typeof r.id !== 'string') continue;
    if (r.picture === null) entries.set(r.id, { ...r, png: null });
    else if (isObject(r.picture) && found.has(r.picture.sha256)) entries.set(r.id, { ...r, png: found.get(r.picture.sha256) });
  }
  if (entries.size === 0) return null;
  // The files are read one at a time, when they are added.
  // A source other than `out` is a scratch folder of the job (the try with the store alone), removed after this.
  const gone = path.resolve(source) === path.resolve(out) ? [] : [source];
  const writer = createWriterOf(spec, out, { ...options, gone, reuse: true });
  let added = 0;
  for (const e of entries.values()) {
    const picture = e.png === null ? null : fs.readFileSync(e.png);
    if (picture !== null && (picture.length !== e.picture.bytes || !spec.readable(picture))) continue;
    if (writer.add({ id: e.id, key: e.key, kind: e.kind, data: e.data, png: picture })) added++;
  }
  if (added === 0) {
    fs.rmSync(path.join(out, 'store'), { recursive: true, force: true });
    return null;
  }
  return writer.finish();
}

function bind({ format, variable, job, extension, kinds, validEntry, readable }) {
  const spec = { FORMAT: format, JOB: job, OUT_IN_ARCHIVE: `${job}/`, extension, readable, validEntry: (e) => wellFormed(e, kinds) && validEntry(e) };
  return {
    FORMAT: format,
    modeOf: (env) => modeOfVariable(env, variable),
    findStore: (options) => findStoreOf(spec, options),
    openStore: (archive) => openStoreOf(spec, archive),
    createWriter: (out, options) => createWriterOf(spec, out, options),
    rebuild: (out, records, options) => rebuildOf(spec, out, records, options),
  };
}

const shots = bind({
  format: 'ui-web-shot-store/1',
  variable: 'UI_WEB_SCREENSHOTS_STORE',
  job: 'ui-web-screenshots',
  extension: '.png',
  kinds: new Set(['sample', 'story', 'screen', 'snapshot', 'params']),
  validEntry: validShot,
  readable: readablePng,
});

module.exports = { ...shots, DEADLINE_MS, StoreUsageError, bind, isObject, textOrNull, limitOf, limitLine };
