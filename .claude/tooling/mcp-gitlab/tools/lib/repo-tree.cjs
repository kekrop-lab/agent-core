// VENDORED from agent-core@v2.70.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/repo-tree.cjs — the repository-tree reads and the changed-path comparison of two trees (Task #1167).
 * Changed paths are compared level by level (diffCommitTrees, MCP-MR-54) for tools/lib/mr-support.cjs's
 * readMrChangedDiffs (an MR over the instance diff limits), tools/lib/doc-first-gate.cjs's per-commit path fallback and
 * readCompareChangedPaths (branch_compare, report mining). The recursive walk serves doc-first-gate.cjs's
 * requirements-package listing and tools/lib/ui-stale-guard.cjs's default-branch tree read. scripts/contract-check.cjs
 * proves both live over these same functions.
 *
 * Its own file, not part of mr-support.cjs: that file's page walks all delegate to gitlab.cjs's restPaginated (the one
 * offset-pagination loop, MCP-PAGE-1), while GET /repository/tree?recursive=true is walked with GitLab's KEYSET
 * pagination (the next page comes from the Link header's page_token, not from X-Next-Page), a different mode that
 * restPaginated does not speak. Lives under tools/lib/ so server.cjs's tool auto-discovery never registers it.
 *
 * Takes an already-built client (gitlab.cjs); no other I/O.
 */

'use strict';

const { GitlabClientError, GitlabRequestError } = require('../../gitlab.cjs');
const { GitlabContextError } = require('./gitlab-context.cjs');

// Recursive-tree walk bound: 2000 pages x 100 rows = 200 000 entries, above the 100 000 the contract asks for;
// exhaustion throws naming this bound (MCP-PAGE-3), never a silently capped tree.
const TREE_MAX_PAGES = 2000;
const TREE_PER_PAGE = 100;

/**
 * Parses a response `Link` header and returns the `page_token` of its `rel="next"` entry, or null when there is no next
 * entry (the last page). A next entry without a usable page_token throws: continuing would restart the walk.
 */
function nextPageTokenFromLink(linkHeader, where) {
  const raw = Array.isArray(linkHeader) ? linkHeader.join(',') : linkHeader;
  if (typeof raw !== 'string' || raw.trim() === '') return null;
  for (const part of raw.split(/,(?=\s*<)/)) {
    const m = /^\s*<([^>]*)>\s*;(.*)$/.exec(part);
    if (!m || !/;?\s*rel\s*=\s*"?next"?/i.test(`;${m[2]}`)) continue;
    let token = null;
    try {
      token = new URL(m[1], 'http://placeholder.invalid').searchParams.get('page_token');
    } catch (_ignored) {
      token = null;
    }
    if (typeof token !== 'string' || token === '') {
      throw new Error(`${where}: the Link header announces a next page without a page_token (${JSON.stringify(m[1])})`);
    }
    return token;
  }
  return null;
}

/**
 * The keyset page loop of `GET /repository/tree`, recursive unless `recursive` is false (`pagination=keyset`, next page from the `Link:
 * rel="next"` header's `page_token`; the tree API is not subject to the MR diff limits). Calls `onRow(row, where)` for
 * every entry of every page, after the path/type check, and returns at the last page. `subPath` limits the walk to one
 * directory (null: the whole tree). Hitting TREE_MAX_PAGES or a repeated page token (a pagination that restarted or
 * ignored the token) throws rather than ending in a list that merely looks complete. A request failure propagates
 * unchanged, so a caller can tell a 404 (an absent directory) from any other failure.
 */
async function walkTreePages(client, projectId, ref, subPath, onRow, recursive = true) {
  const treePath = `/projects/${projectId}/repository/tree`;
  const where = `GET ${treePath} ref=${ref}`;
  const seenTokens = new Set();
  let token = null;
  for (let page = 1; page <= TREE_MAX_PAGES; page += 1) {
    const query = { ref, per_page: TREE_PER_PAGE, pagination: 'keyset' };
    if (recursive) query.recursive = 'true';
    if (subPath !== null) query.path = subPath;
    if (token !== null) query.page_token = token;
    // eslint-disable-next-line no-await-in-loop -- a keyset walk is inherently sequential
    const res = await client.rest({ method: 'GET', path: treePath, query });
    if (!Array.isArray(res.json)) throw new Error(`${where} page ${page}: the response body is not an array`);
    for (const row of res.json) {
      if (!row || typeof row.path !== 'string' || row.path === '' || typeof row.type !== 'string') {
        throw new Error(`${where} page ${page}: an entry has no path/type: ${JSON.stringify(row)}`);
      }
      onRow(row, `${where} page ${page}`);
    }
    const next = nextPageTokenFromLink(res.headers && res.headers.link, `${where} page ${page}`);
    if (next === null) return;
    if (seenTokens.has(next)) throw new Error(`${where} page ${page}: page_token ${JSON.stringify(next)} repeated — the walk is looping`);
    seenTokens.add(next);
    token = next;
  }
  throw new Error(
    `${where} exhausted its ${TREE_MAX_PAGES}-page safety bound (${TREE_MAX_PAGES * TREE_PER_PAGE} entries) without reaching the end of the tree — ` +
      'refusing to return a partial list',
  );
}

/**
 * Every entry (directories included) of the recursive tree at `ref`, optionally under `subPath`, as the rows GitLab
 * returns, in listing order. A repeated path throws like in walkRecursiveTreeFiles. Where the offset reader of gitlab.cjs
 * stops at 2000 rows, this reads a repository up to the keyset bound.
 */
async function walkRecursiveTreeEntries(client, projectId, ref, subPath = null) {
  if (typeof ref !== 'string' || ref === '') throw new Error('walkRecursiveTreeEntries: a non-empty ref is required');
  const rows = [];
  const seen = new Set();
  await walkTreePages(client, projectId, ref, subPath, (row, where) => {
    if (seen.has(row.path)) throw new Error(`${where}: path ${JSON.stringify(row.path)} listed twice — the pagination restarted or ignored its token`);
    seen.add(row.path);
    rows.push(row);
  });
  return rows;
}

/**
 * Every file entry (blob, or submodule `commit`) of the recursive tree at `sha`, as a Map path -> {id, mode}. Tree
 * (directory) entries are dropped: their ids change whenever anything below them does, so they would only add noise to a
 * changed-path comparison. The walk runs to the end (see walkTreePages for its failure modes).
 */
async function walkRecursiveTreeFiles(client, projectId, sha) {
  if (typeof sha !== 'string' || sha === '') throw new Error('walkRecursiveTreeFiles: a non-empty commit sha is required');
  const files = new Map();
  await walkTreePages(client, projectId, sha, null, (row, where) => {
    if (row.type === 'tree') return;
    if (typeof row.id !== 'string' || row.id === '' || typeof row.mode !== 'string' || row.mode === '') {
      throw new Error(`${where}: entry ${JSON.stringify(row.path)} has no id/mode`);
    }
    if (files.has(row.path)) {
      throw new Error(`${where}: path ${JSON.stringify(row.path)} listed twice — the pagination restarted or ignored its token`);
    }
    files.set(row.path, { id: row.id, mode: row.mode });
  });
  return files;
}

/**
 * Changed paths between two file maps (walkRecursiveTreeFiles results) as `/diffs`-shaped entries: a path is changed when
 * it is in only one map, or in both with a different blob id or mode. A rename is therefore a deleted old path plus an
 * added new path (both reach the gates, MCP-CONF-12). Sorted by path so the result is deterministic.
 */
function diffTreeFiles(baseFiles, headFiles) {
  const out = [];
  const entry = (p, newFile, deletedFile) => ({ old_path: p, new_path: p, new_file: newFile, deleted_file: deletedFile, renamed_file: false });
  for (const [p, b] of baseFiles) {
    const h = headFiles.get(p);
    if (h === undefined) out.push(entry(p, false, true));
    else if (h.id !== b.id || h.mode !== b.mode) out.push(entry(p, false, false));
  }
  for (const p of headFiles.keys()) {
    if (!baseFiles.has(p)) out.push(entry(p, true, false));
  }
  return out.sort((a, b) => (a.new_path < b.new_path ? -1 : a.new_path > b.new_path ? 1 : 0));
}

// Git's empty tree (SHA-1 and SHA-256): the only directory id whose listing may have no entry.
const EMPTY_TREE_IDS = new Set(['4b825dc642cb6eb9a060e54bf8d69288fbee4904', '6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321']);

// Listings by tree id (a root by its commit sha) of one client, so of one tool call (MCP-MR-54); what outlives the call
// is kept further below.
const listings = new WeakMap();

function listingsOf(client) {
  let kept = listings.get(client);
  if (kept === undefined) {
    kept = new Map();
    listings.set(client, kept);
  }
  return kept;
}

// A tree id (a full sha) names one listing for ever, so complete listings are kept for the life of the process, within
// these bounds, oldest used first out (MCP-MR-53). `running` holds the reads now in flight (MCP-MR-61).
const LASTING_MAX_LISTINGS = 5000;
const LASTING_MAX_ENTRIES = 200000;
const FULL_ID_RE = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const lasting = new Map();
let lastingEntries = 0;
const running = new Map();

function lastingGet(key) {
  const entries = lasting.get(key);
  if (entries !== undefined) {
    lasting.delete(key);
    lasting.set(key, entries);
  }
  return entries;
}

function lastingPut(key, entries) {
  if (entries.size > LASTING_MAX_ENTRIES || lasting.has(key)) return;
  lasting.set(key, entries);
  lastingEntries += entries.size;
  for (const [k, v] of lasting) {
    if (lasting.size <= LASTING_MAX_LISTINGS && lastingEntries <= LASTING_MAX_ENTRIES) break;
    lasting.delete(k);
    lastingEntries -= v.size;
  }
}

/** For tests: forgets every listing kept for the life of the process. */
function clearListings() {
  lasting.clear();
  lastingEntries = 0;
}

/**
 * The listing under `key`: kept by this client (so by this call), kept by the process, being read by another call, or
 * read with `load`. `keepId` is the sha or tree id the key stands on; anything else is kept for this call only.
 */
function keptListing(client, key, keepId, load) {
  const kept = listingsOf(client);
  const lasts = FULL_ID_RE.test(keepId);
  let shared = kept.get(key);
  if (shared === undefined && lasts) {
    const known = lastingGet(key);
    if (known !== undefined) {
      shared = Promise.resolve(known);
      kept.set(key, shared);
      return shared;
    }
    shared = running.get(key);
  }
  // A failure of another caller's read names that caller's commit (or is its abort), so this caller then reads for
  // itself: the error it throws, and so the refusal, does not depend on who asked first.
  if (shared !== undefined) {
    return shared.catch(() => {
      if (kept.get(key) === shared) kept.delete(key);
      return keptListing(client, key, keepId, load);
    });
  }
  const own = load();
  kept.set(key, own);
  if (lasts) running.set(key, own);
  own.then(
    (entries) => {
      if (!lasts) return;
      running.delete(key);
      // The listing of a root has no tree id to prove that an empty answer is whole.
      if (entries.size > 0 || EMPTY_TREE_IDS.has(keepId)) lastingPut(key, entries);
    },
    () => {
      kept.delete(key);
      if (lasts) running.delete(key);
    },
  );
  return own;
}

/**
 * The entries of directory `dir` ('' = the root) of commit `ref` whose tree id is `treeId` (null for the root), as a
 * Map relative path -> {id, mode, type}: the direct children, or everything below it when `recursive`. A failed or
 * implausible read throws with `treeSha` naming the commit; an empty listing of a directory that is not the empty tree
 * is such a read, never an empty directory.
 */
function listDirectory(client, projectId, ref, dir, treeId, recursive) {
  const id = treeId === null ? `commit ${ref}` : treeId;
  const key = `${projectId} ${recursive ? 'all' : 'one'} ${id}`;
  // A tree already listed with everything below it holds its direct children too: it is not listed a second time.
  const whole = recursive ? undefined
    : listingsOf(client).get(`${projectId} all ${id}`) || running.get(`${projectId} all ${id}`)
      || (lasting.has(`${projectId} all ${id}`) ? Promise.resolve(lasting.get(`${projectId} all ${id}`)) : undefined);
  if (whole !== undefined) {
    return whole.then(
      (entries) => new Map([...entries].filter(([name]) => !name.includes('/'))),
      () => listDirectory(client, projectId, ref, dir, treeId, recursive),
    );
  }
  return keptListing(client, key, treeId === null ? ref : treeId, async () => {
    const prefix = dir === '' ? '' : `${dir}/`;
    const entries = new Map();
    try {
      await walkTreePages(
        client,
        projectId,
        ref,
        dir === '' ? null : dir,
        (row, where) => {
          const name = row.path.slice(prefix.length);
          if (!row.path.startsWith(prefix) || name === '' || (!recursive && name.includes('/'))) {
            throw new Error(`${where}: entry ${JSON.stringify(row.path)} is not below the listed directory ${JSON.stringify(dir)}`);
          }
          if (typeof row.id !== 'string' || row.id === '' || typeof row.mode !== 'string' || row.mode === '') {
            throw new Error(`${where}: entry ${JSON.stringify(row.path)} has no id/mode`);
          }
          if (entries.has(name)) {
            throw new Error(`${where}: path ${JSON.stringify(row.path)} listed twice — the pagination restarted or ignored its token`);
          }
          entries.set(name, { id: row.id, mode: row.mode, type: row.type });
        },
        recursive,
      );
      if (entries.size === 0 && treeId !== null && !EMPTY_TREE_IDS.has(treeId)) {
        throw new Error(`the listing of directory ${JSON.stringify(dir)} at ${ref} is empty although its tree is not`);
      }
    } catch (err) {
      if (err && typeof err === 'object') err.treeSha = ref;
      throw err;
    }
    return entries;
  });
}

/**
 * The same changed paths as diffTreeFiles over two full walks of commits `baseSha` and `headSha`, reading a directory
 * only where the entry ids of the two sides differ; a directory only one side has is listed whole. A failed read throws
 * the error with `treeSha` naming the commit it was read at.
 */
async function diffCommitTrees(client, projectId, baseSha, headSha) {
  if (typeof baseSha !== 'string' || baseSha === '' || typeof headSha !== 'string' || headSha === '') {
    throw new Error('diffCommitTrees: two non-empty commit shas are required');
  }
  const refs = [baseSha, headSha];
  const files = [new Map(), new Map()];
  const visit = async (dir, treeIds) => {
    const sides = [];
    for (let s = 0; s < 2; s += 1) {
      // eslint-disable-next-line no-await-in-loop -- base first, so an unreadable tree is reported for the base first
      sides.push(await listDirectory(client, projectId, refs[s], dir, treeIds[s], false));
    }
    for (const name of new Set([...sides[0].keys(), ...sides[1].keys()])) {
      const entry = [sides[0].get(name), sides[1].get(name)];
      const [b, h] = entry;
      if (b && h && b.type === h.type && b.id === h.id && b.mode === h.mode) continue;
      const full = dir === '' ? name : `${dir}/${name}`;
      if (b && h && b.type === 'tree' && h.type === 'tree') {
        // eslint-disable-next-line no-await-in-loop -- one request chain per comparison
        if (b.id !== h.id) await visit(full, [b.id, h.id]);
        continue;
      }
      for (let s = 0; s < 2; s += 1) {
        const e = entry[s];
        if (!e) continue;
        if (e.type !== 'tree') {
          files[s].set(full, { id: e.id, mode: e.mode });
          continue;
        }
        // eslint-disable-next-line no-await-in-loop -- see above
        const below = await listDirectory(client, projectId, refs[s], full, e.id, true);
        for (const [rel, f] of below) if (f.type !== 'tree') files[s].set(`${full}/${rel}`, { id: f.id, mode: f.mode });
      }
    }
  };
  await visit('', [null, null]);
  return diffTreeFiles(files[0], files[1]);
}

/**
 * Thrown when a changed-path list cannot be confirmed complete (an unreadable tree, a head that moved, a count that
 * disagrees). A dedicated class so a caller turns exactly these into its own named refusal while token, verification
 * and context errors (see isEnvironmentError) propagate unchanged.
 */
class ChangedPathsError extends Error {}

/** A failure of the caller's own setup (token, verification, project context), never a statement about the paths. */
function isEnvironmentError(err) {
  return (err instanceof GitlabClientError && !(err instanceof GitlabRequestError)) || err instanceof GitlabContextError;
}

/** Wraps a read failure as a ChangedPathsError with context; an environment error is returned as it is. */
function asChangedPathsError(err, context) {
  if (isEnvironmentError(err)) return err;
  return new ChangedPathsError(`${context}: ${err && err.message}`);
}

/**
 * The complete changed-path set between two refs from the trees of their merge base and of `to`'s commit, compared level
 * by level (diffCommitTrees; the same base the compare endpoint diffs against), as `/diffs`-shaped entries without diff bodies. GET
 * /repository/compare is never trusted for this: GitLab documents no truncation signal for it and cuts it on files,
 * lines and bytes alike, so its list is only the part that carries bodies. Returns `{diffs, baseSha, headSha}`; a ref
 * that cannot be resolved or a tree that cannot be read completely throws a ChangedPathsError, never a partial list.
 */
async function readCompareChangedPaths(client, projectId, from, to) {
  const enc = encodeURIComponent;
  const where = `the changed paths between ${JSON.stringify(from)} and ${JSON.stringify(to)}`;
  // The two-ref list has to ride in the path: client.rest sets each query key once.
  const mb = await client.rest({
    method: 'GET',
    path: `/projects/${projectId}/repository/merge_base?refs[]=${enc(from)}&refs[]=${enc(to)}`,
  });
  const baseSha = mb.json && mb.json.id;
  if (typeof baseSha !== 'string' || baseSha === '') throw new ChangedPathsError(`${where} cannot be derived: no merge base was returned`);
  const head = await client.rest({ method: 'GET', path: `/projects/${projectId}/repository/commits/${enc(to)}` });
  const headSha = head.json && head.json.id;
  if (typeof headSha !== 'string' || headSha === '') {
    throw new ChangedPathsError(`${where} cannot be derived: the commit of ${JSON.stringify(to)} was not returned`);
  }
  let diffs;
  try {
    diffs = await diffCommitTrees(client, projectId, baseSha, headSha);
  } catch (err) {
    throw asChangedPathsError(err, `${where} cannot be read completely`);
  }
  return { diffs, baseSha, headSha };
}

module.exports = {
  walkRecursiveTreeEntries,
  walkRecursiveTreeFiles,
  diffTreeFiles,
  diffCommitTrees,
  listDirectory,
  clearListings,
  readCompareChangedPaths,
  ChangedPathsError,
  asChangedPathsError,
  TREE_MAX_PAGES,
  TREE_PER_PAGE,
};
