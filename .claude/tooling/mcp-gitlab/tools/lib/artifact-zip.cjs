// VENDORED from agent-core@v2.22.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/artifact-zip.cjs — the in-house zip reader and the local-file
 * rules behind job_artifact_get (Task #917). Deliberately NOT a tool module:
 * server.cjs auto-discovers only the `*.cjs` files directly inside tools/,
 * so a helper lives one level down, like every other tools/lib module.
 *
 * Owns: reading a zip from disk on Node's built-in `zlib` alone (stored and
 * deflate entries; encrypted, zip64, symlink and any other method are
 * refused), the zip-slip path rules shared by archive and single-file mode,
 * the decompression-bomb cap, and the 7-day retention sweep. Does NOT own:
 * any GitLab call or the tool result shape (tools/job-artifact-get.cjs).
 *
 * WHY A WHOLE-ARCHIVE VALIDATION PASS BEFORE THE FIRST BYTE IS WRITTEN: a
 * single unsafe entry name condemns the archive (it is evidence of a hostile
 * or corrupt producer), and writing "the good half" first would leave an
 * agent a partial tree it may trust. The cap is the one check that can only
 * be decided while inflating, so every entry is first written to a `.part`
 * sibling and renamed into place only after the whole archive inflated
 * within the cap; a refusal removes every part and any directory this call
 * created.
 *
 * COLLISIONS ARE REFUSED UP FRONT: two entries for one file, a path used as both file and directory, and an
 * entry that cannot be laid over what is already on disk (a directory where a file goes) are refused as
 * `conflicting-entry` before the first write; the commit itself is undone entry by entry if it still fails.
 *
 * THE CAP COUNTS BYTES ACTUALLY INFLATED, never the sizes the archive
 * declares: a bomb lies in its headers. `limits.maxInflatedBytes` is the one
 * injectable knob (tests shrink it); production never touches it.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');

const GIB = 1024 * 1024 * 1024;
const limits = { maxInflatedBytes: GIB };
const RETENTION_DAYS = 7;
const MAX_CENTRAL_DIRECTORY_BYTES = 128 * 1024 * 1024;

/** A refusal with a stable cause id; the tool turns it into a refused tool result. */
class ArtifactRefusal extends Error {
  constructor(rule, message) {
    super(message);
    this.name = 'ArtifactRefusal';
    this.rule = rule;
  }
}

/**
 * Validates one archive entry name or one caller-supplied `path` and returns
 * its normalised relative form (forward slashes, no empty or `.` segments).
 * Throws ArtifactRefusal('unsafe-entry-path') for an absolute path, a drive
 * letter, a `..` segment, a NUL byte, or (on Windows) a colon, which would
 * address an alternate data stream or another drive.
 */
function safeRelativePath(name, what) {
  const label = `${what} ${JSON.stringify(name)}`;
  if (typeof name !== 'string' || name === '') {
    throw new ArtifactRefusal('unsafe-entry-path', `${label} is empty`);
  }
  if (name.includes('\0')) {
    throw new ArtifactRefusal('unsafe-entry-path', `${label} contains a NUL byte`);
  }
  // A backslash is a separator in zips produced on Windows, so treat it as
  // one on every platform: `..\x` must not slip through on POSIX.
  const unified = name.replace(/\\/g, '/');
  if (unified.startsWith('/')) {
    throw new ArtifactRefusal('unsafe-entry-path', `${label} is an absolute path`);
  }
  if (/^[A-Za-z]:/.test(unified)) {
    throw new ArtifactRefusal('unsafe-entry-path', `${label} starts with a drive letter`);
  }
  if (process.platform === 'win32' && unified.includes(':')) {
    throw new ArtifactRefusal('unsafe-entry-path', `${label} contains a colon`);
  }
  const segments = unified.split('/');
  if (segments.includes('..')) {
    throw new ArtifactRefusal('unsafe-entry-path', `${label} has a ".." segment`);
  }
  return segments.filter((s) => s !== '' && s !== '.').join('/');
}

/** Resolves `rel` under `destDir` and refuses anything that lands outside it (the final zip-slip guard). */
function resolveInside(destDir, rel, what) {
  const root = path.resolve(destDir);
  const target = path.resolve(root, rel);
  if (target === root || !target.startsWith(root + path.sep)) {
    throw new ArtifactRefusal('unsafe-entry-path', `${what} ${JSON.stringify(rel)} resolves outside ${root}`);
  }
  return target;
}

// ---------------------------------------------------------------------
// Zip structure
// ---------------------------------------------------------------------

const SIG_EOCD = 0x06054b50;
const SIG_ZIP64_LOCATOR = 0x07064b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

function readAt(fd, position, length) {
  const buf = Buffer.alloc(length);
  let done = 0;
  while (done < length) {
    const n = fs.readSync(fd, buf, done, length - done, position + done);
    if (n === 0) break;
    done += n;
  }
  if (done < length) {
    throw new ArtifactRefusal('archive-unreadable', `the archive ends early (wanted ${length} bytes at offset ${position})`);
  }
  return buf;
}

/** Reads and validates the central directory; returns [{name, rel, isDir, method, compressedSize, size, offset}]. */
function readEntries(fd, fileSize) {
  if (fileSize < 22) {
    throw new ArtifactRefusal('archive-unreadable', 'the file is too small to be a zip archive');
  }
  const tailLen = Math.min(fileSize, 22 + 0xffff);
  const tailStart = fileSize - tailLen;
  const tail = readAt(fd, tailStart, tailLen);
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i -= 1) {
    if (tail.readUInt32LE(i) === SIG_EOCD) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) {
    throw new ArtifactRefusal('archive-unreadable', 'no end-of-central-directory record: not a zip archive');
  }
  if (eocd >= 20 && tail.readUInt32LE(eocd - 20) === SIG_ZIP64_LOCATOR) {
    throw new ArtifactRefusal('unsupported-entry', 'archive: zip64 is not supported');
  }
  const diskNo = tail.readUInt16LE(eocd + 4);
  const cdDisk = tail.readUInt16LE(eocd + 6);
  const total = tail.readUInt16LE(eocd + 10);
  const cdSize = tail.readUInt32LE(eocd + 12);
  const cdOffset = tail.readUInt32LE(eocd + 16);
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ArtifactRefusal('unsupported-entry', 'archive: zip64 is not supported');
  }
  if (diskNo !== 0 || cdDisk !== 0) {
    throw new ArtifactRefusal('unsupported-entry', 'archive: a multi-disk archive is not supported');
  }
  if (cdSize > MAX_CENTRAL_DIRECTORY_BYTES || cdOffset + cdSize > fileSize) {
    throw new ArtifactRefusal('archive-unreadable', 'the central directory lies outside the file');
  }
  const cd = readAt(fd, cdOffset, cdSize);
  const entries = [];
  let pos = 0;
  for (let i = 0; i < total; i += 1) {
    if (pos + 46 > cd.length || cd.readUInt32LE(pos) !== SIG_CENTRAL) {
      throw new ArtifactRefusal('archive-unreadable', `central directory record ${i} is malformed`);
    }
    const madeBy = cd.readUInt16LE(pos + 4);
    const flags = cd.readUInt16LE(pos + 8);
    const method = cd.readUInt16LE(pos + 10);
    const compressedSize = cd.readUInt32LE(pos + 20);
    const size = cd.readUInt32LE(pos + 24);
    const nameLen = cd.readUInt16LE(pos + 28);
    const extraLen = cd.readUInt16LE(pos + 30);
    const commentLen = cd.readUInt16LE(pos + 32);
    const externalAttrs = cd.readUInt32LE(pos + 38);
    const offset = cd.readUInt32LE(pos + 42);
    if (pos + 46 + nameLen + extraLen + commentLen > cd.length) {
      throw new ArtifactRefusal('archive-unreadable', `central directory record ${i} runs past the directory`);
    }
    const name = cd.toString('utf8', pos + 46, pos + 46 + nameLen);
    pos += 46 + nameLen + extraLen + commentLen;
    entries.push({ name, flags, method, compressedSize, size, offset, madeBy, externalAttrs });
  }
  return entries;
}

/**
 * Checks every entry (name safety, method, encryption, zip64 markers,
 * symlinks) and returns the plan. Throws on the first problem, before any
 * file is touched.
 */
function planEntries(entries, destDir, fileSize) {
  const plan = entries.map((e) => {
    const rel = safeRelativePath(e.name, 'entry');
    // rel === '' is a bare "./" directory entry: nothing to resolve or write.
    if (rel !== '') resolveInside(destDir, rel, 'entry');
    if ((e.flags & 0x1) !== 0 || (e.flags & 0x40) !== 0) {
      throw new ArtifactRefusal('unsupported-entry', `entry ${JSON.stringify(e.name)}: encrypted`);
    }
    const isDir = /[\\/]$/.test(e.name);
    if (e.method !== 0 && e.method !== 8) {
      throw new ArtifactRefusal('unsupported-entry', `entry ${JSON.stringify(e.name)}: compression method ${e.method} is not supported (stored and deflate only)`);
    }
    if (e.compressedSize === 0xffffffff || e.size === 0xffffffff || e.offset === 0xffffffff) {
      throw new ArtifactRefusal('unsupported-entry', `entry ${JSON.stringify(e.name)}: zip64 sizes are not supported`);
    }
    // Unix host (3 in the high byte of "version made by"): the mode sits in the high 16 bits of the external attributes.
    if (e.madeBy >> 8 === 3 && ((e.externalAttrs >>> 16) & 0xf000) === 0xa000) {
      throw new ArtifactRefusal('unsupported-entry', `entry ${JSON.stringify(e.name)}: a symbolic link is not supported`);
    }
    if (e.method === 0 && e.compressedSize !== e.size) {
      throw new ArtifactRefusal('archive-unreadable', `entry ${JSON.stringify(e.name)}: stored entry declares two different sizes`);
    }
    if (e.offset + 30 > fileSize) {
      throw new ArtifactRefusal('archive-unreadable', `entry ${JSON.stringify(e.name)}: local header lies outside the file`);
    }
    return { ...e, rel, isDir };
  });
  checkCollisions(plan);
  return plan;
}

// Case-insensitive file systems (Windows, macOS) fold names, so two entries that differ only in case collide there.
const foldKey = (rel) => (process.platform === 'win32' || process.platform === 'darwin' ? rel.toLowerCase() : rel);

/**
 * Refuses entries that collide with each other, before anything is written: the same file twice, a file whose path
 * is also a directory (explicit `a/` entry, or the parent of another entry `a/b`). Left to the file system these
 * surface as a raw EPERM in the middle of the commit.
 */
function checkCollisions(plan) {
  const files = new Set();
  const dirs = new Set();
  for (const e of plan) {
    if (e.rel === '') continue;
    const key = foldKey(e.rel);
    const parts = key.split('/');
    for (let i = 1; i < parts.length; i += 1) dirs.add(parts.slice(0, i).join('/'));
    if (e.isDir) {
      dirs.add(key);
    } else if (files.has(key)) {
      throw new ArtifactRefusal('conflicting-entry', `entry ${JSON.stringify(e.name)}: the archive holds this file twice`);
    } else {
      files.add(key);
    }
  }
  for (const key of files) {
    if (dirs.has(key)) {
      throw new ArtifactRefusal('conflicting-entry', `entry ${JSON.stringify(key)}: the archive uses this path as both a file and a directory`);
    }
  }
}

/**
 * Refuses, before anything is written, an archive that cannot be laid over what is already on disk: an existing
 * directory where a file goes, or an existing file where a directory (or a parent directory) goes.
 */
function checkAgainstDisk(plan, destDir) {
  const kindOf = (p) => {
    try {
      const st = fs.lstatSync(p);
      return st.isDirectory() ? 'dir' : 'file';
    } catch (err) {
      if (err && (err.code === 'ENOENT' || err.code === 'ENOTDIR')) return null;
      throw err;
    }
  };
  for (const e of plan) {
    if (e.rel === '') continue;
    const target = resolveInside(destDir, e.rel, 'entry');
    const kind = kindOf(target);
    if (kind === 'dir' && !e.isDir) {
      throw new ArtifactRefusal('conflicting-entry', `entry ${JSON.stringify(e.name)}: a directory already exists at this path`);
    }
    if (kind === 'file' && e.isDir) {
      throw new ArtifactRefusal('conflicting-entry', `entry ${JSON.stringify(e.name)}: a file already exists at this path`);
    }
    // Every parent segment must be a directory (or absent).
    const parts = e.rel.split('/');
    for (let i = 1; i < parts.length; i += 1) {
      if (kindOf(resolveInside(destDir, parts.slice(0, i).join('/'), 'entry')) === 'file') {
        throw new ArtifactRefusal('conflicting-entry', `entry ${JSON.stringify(e.name)}: a file already exists where its directory ${JSON.stringify(parts.slice(0, i).join('/'))} would go`);
      }
    }
  }
}

/** Locates an entry's data: validates the local header and returns the byte range [start, end). */
function dataRange(fd, e, fileSize) {
  const hdr = readAt(fd, e.offset, 30);
  if (hdr.readUInt32LE(0) !== SIG_LOCAL) {
    throw new ArtifactRefusal('archive-unreadable', `entry ${JSON.stringify(e.name)}: bad local header`);
  }
  const start = e.offset + 30 + hdr.readUInt16LE(26) + hdr.readUInt16LE(28);
  const end = start + e.compressedSize;
  if (end > fileSize) {
    throw new ArtifactRefusal('archive-unreadable', `entry ${JSON.stringify(e.name)}: data runs past the end of the file`);
  }
  return { start, end };
}

// ---------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------

function partName(target) {
  return `${target}.part-${crypto.randomBytes(4).toString('hex')}`;
}

/** Path-mode counterpart of the on-disk check: refuses a target that is an existing directory. */
function checkTargetFree(target, what) {
  let st = null;
  try {
    st = fs.lstatSync(target);
  } catch (err) {
    if (!err || (err.code !== 'ENOENT' && err.code !== 'ENOTDIR')) throw err;
  }
  if (st && st.isDirectory()) {
    throw new ArtifactRefusal('conflicting-entry', `${what} ${JSON.stringify(target)}: a directory already exists at this path`);
  }
}

/** mkdir -p that reports the topmost directory it created (or null), so a failed call can remove exactly that. */
function mkdirTracked(dir) {
  return fs.mkdirSync(dir, { recursive: true }) || null;
}

/**
 * Unpacks `zipFile` into `destDir`. Returns [{path, bytes}] for every file
 * written. Throws ArtifactRefusal on any refusal; a refusal leaves nothing
 * behind that this call created.
 */
async function extractZip(zipFile, destDir) {
  const fd = fs.openSync(zipFile, 'r');
  const parts = [];
  const committed = []; // {target, backup|null} already moved into place: undone on a failed commit
  const createdDirs = []; // topmost directories this call created, removed again on a refusal
  try {
    const fileSize = fs.fstatSync(fd).size;
    const plan = planEntries(readEntries(fd, fileSize), destDir, fileSize);
    checkAgainstDisk(plan, destDir);

    const note = (top) => {
      if (top) createdDirs.push(top);
    };
    note(mkdirTracked(destDir));
    let total = 0;
    const written = [];
    for (const e of plan) {
      if (e.isDir || e.rel === '') continue;
      const target = resolveInside(destDir, e.rel, 'entry');
      note(mkdirTracked(path.dirname(target)));
      const part = partName(target);
      parts.push({ part, target });
      const out = fs.createWriteStream(part);
      let inflated = 0;
      const counter = new Transform({
        transform(chunk, _enc, cb) {
          inflated += chunk.length;
          total += chunk.length;
          if (total > limits.maxInflatedBytes) {
            cb(new ArtifactRefusal('size-cap-exceeded', `unpacking passed the ${limits.maxInflatedBytes}-byte cap on inflated bytes at entry ${JSON.stringify(e.name)}`));
            return;
          }
          cb(null, chunk);
        },
      });
      try {
        if (e.compressedSize === 0) {
          out.end();
          await new Promise((resolve, reject) => {
            out.on('finish', resolve);
            out.on('error', reject);
          });
        } else {
          const { start, end } = dataRange(fd, e, fileSize);
          const input = fs.createReadStream(zipFile, { start, end: end - 1 });
          const stages = e.method === 8 ? [input, zlib.createInflateRaw(), counter, out] : [input, counter, out];
          await pipeline(stages);
        }
      } catch (err) {
        if (err instanceof ArtifactRefusal) throw err;
        if (err && /^Z_|incorrect|invalid|unexpected end/i.test(`${err.code || ''} ${err.message}`)) {
          throw new ArtifactRefusal('archive-unreadable', `entry ${JSON.stringify(e.name)}: ${err.message}`);
        }
        throw err;
      }
      if (inflated !== e.size) {
        throw new ArtifactRefusal('archive-unreadable', `entry ${JSON.stringify(e.name)}: inflated ${inflated} bytes but the archive declares ${e.size}`);
      }
      written.push({ target, bytes: inflated });
    }

    // Commit: the whole archive inflated within the cap, so move the parts into place.
    for (const e of plan) {
      if (e.isDir && e.rel !== '') note(mkdirTracked(resolveInside(destDir, e.rel, 'entry')));
    }
    // A target already on disk is moved aside first and restored if any later rename fails, so a refused or failed
    // call never leaves a half-replaced tree; backups are dropped only after every rename succeeded.
    for (const { part, target } of parts) {
      let backup = null;
      if (fs.existsSync(target)) {
        backup = partName(target) + '.bak';
        fs.renameSync(target, backup);
      }
      committed.push({ target, backup });
      fs.renameSync(part, target);
    }
    parts.length = 0;
    for (const { backup } of committed) {
      if (backup) fs.rmSync(backup, { force: true });
    }
    committed.length = 0;
    return written.map((w) => ({ path: w.target, bytes: w.bytes }));
  } catch (err) {
    for (const { target, backup } of committed.reverse()) {
      fs.rmSync(target, { force: true });
      if (backup) fs.renameSync(backup, target);
    }
    for (const { part } of parts) fs.rmSync(part, { force: true });
    for (const dir of createdDirs) fs.rmSync(dir, { recursive: true, force: true });
    throw err;
  } finally {
    fs.closeSync(fd);
  }
}

// ---------------------------------------------------------------------
// Retention
// ---------------------------------------------------------------------

/**
 * Removes the job directories directly under `artifactsRoot` whose mtime is
 * older than the retention window. Touches nothing else: only real
 * directories (never a symlink) whose name is all digits, i.e. a job id.
 * Returns {removed:[names], failed:[{name, error}]}; one stuck directory
 * never blocks the download the sweep ran for.
 */
function pruneOldJobDirs(artifactsRoot, nowMs, retentionDays) {
  const result = { removed: [], failed: [] };
  let dirents;
  try {
    dirents = fs.readdirSync(artifactsRoot, { withFileTypes: true });
  } catch (err) {
    if (err && err.code === 'ENOENT') return result;
    throw err;
  }
  const cutoff = nowMs - (retentionDays === undefined ? RETENTION_DAYS : retentionDays) * 24 * 60 * 60 * 1000;
  for (const d of dirents) {
    if (!d.isDirectory() || !/^\d+$/.test(d.name)) continue;
    const dir = path.join(artifactsRoot, d.name);
    try {
      if (fs.statSync(dir).mtimeMs < cutoff) {
        fs.rmSync(dir, { recursive: true, force: true });
        result.removed.push(d.name);
      }
    } catch (err) {
      result.failed.push({ name: d.name, error: err.message });
    }
  }
  return result;
}

module.exports = {
  limits,
  RETENTION_DAYS,
  ArtifactRefusal,
  safeRelativePath,
  resolveInside,
  extractZip,
  checkTargetFree,
  pruneOldJobDirs,
  mkdirTracked,
  partName,
};
