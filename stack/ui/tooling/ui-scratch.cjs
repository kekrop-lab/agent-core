// ui-scratch.cjs -- where a write would really land, and whether it is a scratch file of the operating system's
// temporary directory (the facts UI-DSG-132, UI-DSG-133, UI-TRN-26). Not a command: the write-boundary hooks of
// the Designer and the Translator require it, so both judge the allowance the same way. Node core only, no git
// subprocess. Every doubt answers "no": the caller refuses.
//
// A target is allowed when it lies below a temporary directory (os.tmpdir(), and `/tmp` on macOS and Linux) and
// neither it nor any directory above it holds a `.git` entry, so a checkout inside the temporary directory gets
// nothing here. Candidates and target are compared where they land: `..` and symlinks are resolved, a dangling
// link included, and on Windows a short 8.3 name and a junction too.

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const WIN = process.platform === 'win32';
const MAX_LINKS = 40;

function stripDevicePrefix(p) {
  if (/^\\\\\?\\UNC\\/i.test(p)) return `\\\\${p.slice(8)}`;
  return p.replace(/^\\\\\?\\/, '');
}

// `p` as an absolute path WITHOUT folding `..`: on macOS and Linux `..` after a link means the parent of the link's
// target, which a lexical fold would lose. Windows itself folds `..` before the file system sees the path.
function physicalInput(base, p) {
  if (WIN) return path.resolve(base, p);
  return path.isAbsolute(p) ? p : `${base}/${p}`;
}

// The path a write to the absolute path `p` lands on: every link followed (also one whose own target does not exist),
// `..` applied to what was resolved before it, a not-yet-existing tail kept, and the existing part spelled as the file
// system spells it (short names, letter case). null when that cannot be determined.
function landing(p) {
  const split = (s) => s.split(WIN ? /[\\/]+/ : /\/+/).filter((part) => part !== '' && part !== '.');
  const start = stripDevicePrefix(p);
  let cur = path.parse(start).root;
  if (cur === '') return null;
  const queue = split(start.slice(cur.length));
  let links = 0;
  while (queue.length) {
    const part = queue.shift();
    if (part === '..') { cur = path.dirname(cur); continue; }
    const next = path.join(cur, part);
    let st;
    try {
      st = fs.lstatSync(next);
    } catch (e) {
      if (e.code !== 'ENOENT') return null;
      cur = next; // not there yet: it and everything below it is a new tail
      continue;
    }
    if (!st.isSymbolicLink()) { cur = next; continue; }
    if (++links > MAX_LINKS) return null;
    let to;
    try { to = stripDevicePrefix(fs.readlinkSync(next)); } catch (_) { return null; }
    if (WIN && /^Volume\{/i.test(to)) return null; // a volume mount point has no path to judge
    const abs = physicalInput(cur, to);
    cur = path.parse(abs).root;
    queue.unshift(...split(abs.slice(cur.length)));
  }
  const tail = [];
  for (let dir = cur; ; ) {
    try {
      return path.join(fs.realpathSync.native(dir), ...tail);
    } catch (e) {
      const up = path.dirname(dir);
      if (e.code !== 'ENOENT' || up === dir) return null;
      tail.unshift(path.basename(dir));
      dir = up;
    }
  }
}

// True when `child` lies strictly below `parent`. path.relative ignores letter case on Windows only, which is what the
// file systems do by default.
function below(child, parent) {
  const rel = path.relative(parent, child);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

// The temporary directories that may hold scratch files: existing directories that are neither a file system root
// nor the home directory or above it (such a setting would open far more than scratch space).
function temporaryDirs() {
  const home = landing(path.resolve(os.homedir()));
  if (home === null) return [];
  const fold = process.platform === 'darwin' ? (s) => s.toLowerCase() : (s) => s;
  const out = [];
  for (const candidate of WIN ? [os.tmpdir()] : [os.tmpdir(), '/tmp']) {
    if (!path.isAbsolute(candidate)) continue;
    const real = landing(candidate);
    if (real === null || real === path.parse(real).root) continue;
    if (path.relative(fold(real), fold(home)) === '' || below(fold(home), fold(real))) continue;
    try { if (!fs.statSync(real).isDirectory()) continue; } catch (_) { continue; }
    out.push(real);
  }
  return out;
}

// True when `p` or a directory above it holds a `.git` entry, or when that cannot be told.
function inGitTree(p) {
  for (let dir = p; ; ) {
    try {
      fs.lstatSync(path.join(dir, '.git'));
      return true;
    } catch (e) {
      if (e.code !== 'ENOENT' && e.code !== 'ENOTDIR') return true;
    }
    const up = path.dirname(dir);
    if (up === dir) return false;
    dir = up;
  }
}

// True when a write of `target` (a relative one starts at `base`) is a scratch write. Judged both as the file system
// would walk the spelled path and as a tool that folds `..` first would write it: both have to qualify.
function allowsScratch(base, target) {
  const dirs = temporaryDirs();
  return [physicalInput(base, target), path.resolve(base, target)].every((spelled) => {
    const real = landing(spelled);
    return real !== null && dirs.some((dir) => below(real, dir)) && !inGitTree(real);
  });
}

module.exports = { allowsScratch, landing };
