// VENDORED from agent-core@v2.53.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/repo-tree.cjs — the recursive repository-tree walk and the changed-path comparison of two trees
 * (Task #1167), shared by tools/lib/mr-support.cjs's readMrChangedDiffs (an MR over the instance diff limits),
 * tools/lib/doc-first-gate.cjs's per-commit path fallback and requirements-package listing, tools/lib/ui-stale-guard.cjs's
 * default-branch tree read and scripts/contract-check.cjs's live completeness point, so
 * what is proved live is the code the gates run.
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
 * The keyset page loop of `GET /repository/tree?recursive=true` (`pagination=keyset`, next page from the `Link:
 * rel="next"` header's `page_token`; the tree API is not subject to the MR diff limits). Calls `onRow(row, where)` for
 * every entry of every page, after the path/type check, and returns at the last page. `subPath` limits the walk to one
 * directory (null: the whole tree). Hitting TREE_MAX_PAGES or a repeated page token (a pagination that restarted or
 * ignored the token) throws rather than ending in a list that merely looks complete. A request failure propagates
 * unchanged, so a caller can tell a 404 (an absent directory) from any other failure.
 */
async function walkTreePages(client, projectId, ref, subPath, onRow) {
  const treePath = `/projects/${projectId}/repository/tree`;
  const where = `GET ${treePath} ref=${ref}`;
  const seenTokens = new Set();
  let token = null;
  for (let page = 1; page <= TREE_MAX_PAGES; page += 1) {
    const query = { ref, recursive: 'true', per_page: TREE_PER_PAGE, pagination: 'keyset' };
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
 * The complete changed-path set between two refs from the recursive trees of their merge base and of `to`'s commit
 * (the same base the compare endpoint diffs against), as `/diffs`-shaped entries without diff bodies. GET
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
  let baseFiles;
  let headFiles;
  try {
    baseFiles = await walkRecursiveTreeFiles(client, projectId, baseSha);
    headFiles = await walkRecursiveTreeFiles(client, projectId, headSha);
  } catch (err) {
    throw asChangedPathsError(err, `${where} cannot be read completely`);
  }
  return { diffs: diffTreeFiles(baseFiles, headFiles), baseSha, headSha };
}

module.exports = {
  walkRecursiveTreeEntries,
  walkRecursiveTreeFiles,
  diffTreeFiles,
  readCompareChangedPaths,
  ChangedPathsError,
  asChangedPathsError,
  TREE_MAX_PAGES,
  TREE_PER_PAGE,
};
