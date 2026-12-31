// VENDORED from agent-core@v2.70.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/commit-paths.cjs — where the doc-first gate gets one commit's changed paths without asking GitLab
 * (MCP-MR-50, MCP-MR-51, MCP-MR-53): the local repository the server runs in, and a process-lifetime cache of lists
 * the gate already accepted. Also the fixed request concurrency of the remaining API reads (MCP-MR-54).
 * The decisions about trusting a list stay in doc-first-gate.cjs; this module reads and remembers.
 *
 * LOCAL READ. A security gate judges these paths, so the rule is: a whole list or null, never a part. `git diff-tree`
 * (plumbing: no external diff, textconv or rename detection) compares the two full shas the API returned, NUL
 * separated. Grafts and a shallow boundary only change parent links, which are not used; replacement objects, the
 * commit-graph, every inherited GIT_* variable and every user and system config file are switched off. The
 * repository's own config cannot be switched off, so each setting that could change the list is overridden on the
 * command line. Nothing is fetched (a partial clone would fetch a missing object lazily: switched off twice, for old
 * and new git) and nothing is written.
 */

'use strict';

const { execFile } = require('child_process');

const GIT_TIMEOUT_MS = 15000;
const GIT_MAX_BUFFER = 64 * 1024 * 1024;
// Requests (or git processes) in flight at once.
const CONCURRENCY = 6;
const CACHE_MAX_ENTRIES = 5000;
const CACHE_MAX_PATHS = 200000;

const FULL_SHA_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const RAW_HEADER_RE = /^:[0-7]{6} [0-7]{6} (?:[0-9a-f]{40}|[0-9a-f]{64}) (?:[0-9a-f]{40}|[0-9a-f]{64}) [ADMT]$/;

function gitEnv() {
  const env = {};
  // Case-insensitive: Windows treats "git_dir" as GIT_DIR.
  for (const [k, v] of Object.entries(process.env)) if (!/^GIT_/i.test(k)) env[k] = v;
  return Object.assign(env, {
    // Git older than 2.32 knows no GIT_CONFIG_GLOBAL and reads ~/.gitconfig through these two.
    HOME: '/dev/null',
    XDG_CONFIG_HOME: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_NO_REPLACE_OBJECTS: '1',
    GIT_NO_LAZY_FETCH: '1',
    // No transport is allowed: the lazy fetch of a git that ignores GIT_NO_LAZY_FETCH fails instead.
    GIT_ALLOW_PROTOCOL: 'none',
    GIT_TERMINAL_PROMPT: '0',
    GIT_OPTIONAL_LOCKS: '0',
  });
}

/**
 * Parses `git diff-tree -r --raw --no-abbrev --no-renames -z` output (bytes) into the changed paths, or null when the
 * output is not exactly that: a cut record, an unknown header, or a path that is not valid UTF-8 (the API's form).
 */
function parseRawDiff(buf) {
  const text = buf.toString('utf8');
  if (!Buffer.from(text, 'utf8').equals(buf)) return null;
  if (text === '') return [];
  const parts = text.split('\0');
  if (parts.pop() !== '' || parts.length % 2 !== 0) return null;
  const paths = [];
  for (let i = 0; i < parts.length; i += 2) {
    if (!RAW_HEADER_RE.test(parts[i]) || parts[i + 1] === '') return null;
    paths.push(parts[i + 1]);
  }
  return paths;
}

/**
 * The paths that differ between commit `parentSha` and commit `sha` in the local repository at `cwd`, or null on any
 * doubt (MCP-MR-51): a sha that is not full, no git, not a repository, a missing object, a non-zero exit, a timeout,
 * an overlong or unexpected output.
 */
function readLocalCommitPaths(parentSha, sha, cwd = process.cwd()) {
  if (!FULL_SHA_RE.test(String(parentSha)) || !FULL_SHA_RE.test(String(sha))) return Promise.resolve(null);
  const args = [
    '--no-replace-objects',
    '-c', 'core.commitGraph=false',
    '-c', 'protocol.allow=never',
    'diff-tree', '-r', '--raw', '--no-abbrev', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-relative',
    '--ignore-submodules=none', '-z', parentSha, sha, '--',
  ];
  return new Promise((resolve) => {
    try {
      execFile(
        'git',
        args,
        { cwd, env: gitEnv(), encoding: 'buffer', timeout: GIT_TIMEOUT_MS, maxBuffer: GIT_MAX_BUFFER, windowsHide: true },
        (err, stdout) => resolve(err ? null : parseRawDiff(stdout)),
      );
    } catch (_ignored) {
      resolve(null);
    }
  });
}

/**
 * `fn` over `items` with at most CONCURRENCY in flight; results in the order of the items. After a failure nothing new
 * starts, and the failure of the earliest item is thrown, so the refusal does not depend on timing.
 */
async function mapBounded(items, fn) {
  const out = new Array(items.length);
  const errors = new Map();
  let next = 0;
  const worker = async () => {
    while (next < items.length && errors.size === 0) {
      const i = next;
      next += 1;
      try {
        // eslint-disable-next-line no-await-in-loop -- one item at a time per worker
        out[i] = await fn(items[i], i);
      } catch (err) {
        errors.set(i, err);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker));
  if (errors.size > 0) throw errors.get(Math.min(...errors.keys()));
  return out;
}

// Reads now running, by what they read (MCP-MR-61).
const running = new Map();

/**
 * `load()`, or the result of the same read another caller is running. A failure is not kept, and it is that caller's:
 * this one then reads for itself, so the error it words, and an abort of the other call, do not reach it.
 */
function shareRead(key, load) {
  const shared = running.get(key);
  if (shared !== undefined) return shared.catch(() => shareRead(key, load));
  const own = load();
  running.set(key, own);
  const forget = () => running.delete(key);
  own.then(forget, forget);
  return own;
}

// Insertion order is the age order: a read entry is re-inserted, the oldest is evicted first.
const cache = new Map();
let cachedPaths = 0;

/** `{paths, complete}` kept for a commit, or undefined. `complete` false = an API commit diff, which may be cut. */
function cacheGet(projectId, sha) {
  const key = `${projectId} ${sha}`;
  const hit = cache.get(key);
  if (hit !== undefined) {
    cache.delete(key);
    cache.set(key, hit);
  }
  return hit;
}

/** Keeps the accepted paths of a commit; a short sha is no identity and is not kept, nor is a list above the bound. */
function cachePut(projectId, sha, paths, complete) {
  if (!FULL_SHA_RE.test(String(sha)) || paths.length > CACHE_MAX_PATHS) return;
  const key = `${projectId} ${sha}`;
  const old = cache.get(key);
  if (old !== undefined) {
    cachedPaths -= old.paths.length;
    cache.delete(key);
  }
  cache.set(key, { paths: paths.slice(), complete });
  cachedPaths += paths.length;
  for (const [k, v] of cache) {
    if (cache.size <= CACHE_MAX_ENTRIES && cachedPaths <= CACHE_MAX_PATHS) break;
    cache.delete(k);
    cachedPaths -= v.paths.length;
  }
}

/** For tests: forgets everything. */
function clearCache() {
  cache.clear();
  cachedPaths = 0;
}

module.exports = {
  readLocalCommitPaths,
  parseRawDiff,
  mapBounded,
  shareRead,
  cacheGet,
  cachePut,
  clearCache,
  CONCURRENCY,
  CACHE_MAX_ENTRIES,
  CACHE_MAX_PATHS,
};
