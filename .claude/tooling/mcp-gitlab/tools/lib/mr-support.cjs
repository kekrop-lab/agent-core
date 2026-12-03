// VENDORED from agent-core@v2.44.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/mr-support.cjs — shared, non-tool-module helpers behind the
 * `mr_*` tool family (#255, child of the mcp-gitlab server Issue #248):
 * description assembly from validated parts, source-branch naming
 * validation (delegated to policy.cjs's own patterns, never a second copy),
 * inline-thread `position` object construction, and paginated
 * unresolved-discussion counting (COUNT threads, never trust
 * `blocking_discussions_resolved`).
 *
 * #256 adds `checkClosingKeywordsInCommits`, behind mr_merge's own
 * "no closing keyword in EITHER channel" leg: the title/description channel
 * already reuses closing-keywords.cjs's `checkClosingKeywords` directly
 * (mr_create/mr_update's own precedent), but that function only ever
 * scanned a title+description pair — the second channel GitLab scans
 * independently (workflow.md §6's own closing-keyword rule: "the MR itself
 * ... AND the messages of the commits it merges") is every commit message in
 * the range, which this file's own `fetchAllPages` already knows how to
 * page through. Reuses `closing-keywords.cjs`'s own exported `buildHitRegex`
 * — never a second copy of KEYWORD_RE/REF_RE — applying its documented
 * per-line semantics to each commit's own message text.
 *
 * Lives under tools/lib/, NOT directly inside tools/ — server.cjs's own
 * auto-discovery scans only `*.cjs` files directly inside `tools/`, never
 * recursing into a subdirectory (its own header comment: "auto-discovery is
 * non-recursive, which is why that subdirectory is safe"), so a shared
 * library file placed here is never mistaken for a registered tool module
 * the way one placed straight in `tools/` would be (it would fail
 * `validateToolShape`).
 *
 * No network I/O anywhere in this file — every function here is pure or, for
 * `fetchAllPages`, takes an already-constructed client (gitlab.cjs, #251) and
 * a path; the caller decides what to fetch and when.
 */

'use strict';

const policy = require('../../policy.cjs');
const { restPaginated } = require('../../gitlab.cjs');
const { buildHitRegex } = require('./closing-keywords.cjs');
const { findNonLatinLetter } = require('./non-latin-script.cjs');
const { walkRecursiveTreeFiles, diffTreeFiles, ChangedPathsError, asChangedPathsError } = require('./repo-tree.cjs');

function ok(rule, extra) {
  return Object.assign({ ok: true, rule }, extra || {});
}

function refuse(rule, reason, extra) {
  return Object.assign({ ok: false, rule, reason }, extra || {});
}

// ---------------------------------------------------------------------------
// Description assembly — "description assembled from parts like an item
// description" (#255's own Scope line): validated PARTS joined into the
// final text, never a single opaque pre-rendered string accepted at face
// value. Deliberately NOT policy.cjs's own renderDescription (that helper is
// Issue/Task-only): no language header (an MR is English-only,
// enforced by checkEnglishOnly below) and no depends-on block (that field is
// Issue/Task-only, workflow.md §2/§7 — an MR is not a dependency-graph
// node).
// ---------------------------------------------------------------------------

/**
 * `why` is the required English body. `refs` (optional) is a list of
 * positive-integer bare iids, rendered as a trailing "Refs: #N, #M" line —
 * always a plain "#N", never a closing keyword. The composed text is still
 * passed through checkClosingKeywords by the calling tool as defense in
 * depth, since `why` itself is free-form caller-supplied English text that
 * could still contain one.
 */
function composeMrDescription({ why, refs } = {}) {
  if (typeof why !== 'string' || why.trim() === '') {
    return refuse('mr-description', '"why" is required and must be a non-empty English string', {});
  }
  let refList = [];
  if (refs !== undefined && refs !== null) {
    if (!Array.isArray(refs)) {
      return refuse('mr-description', '"refs" must be an array of positive integer bare iids', { refs });
    }
    for (const iid of refs) {
      if (!Number.isInteger(iid) || iid <= 0) {
        return refuse(
          'mr-description',
          `every "refs" entry must be a positive integer bare iid, got: ${JSON.stringify(iid)}`,
          { refs },
        );
      }
    }
    refList = refs;
  }
  const text = refList.length > 0 ? `${why}\n\nRefs: ${refList.map((n) => `#${n}`).join(', ')}` : why;
  return ok('mr-description', { text });
}

// ---------------------------------------------------------------------------
// English-only refusal (#692) — an MR title and description are English
// (the project language contract). Uses the ONE shared non-Latin-script
// definition the commit-message hook also uses (non-latin-script.cjs, #691),
// so "English-only text" can never mean two different things: a LETTER of a
// non-Latin script is refused; punctuation, symbols, emoji and Latin letters
// with diacritics are not.
// ---------------------------------------------------------------------------

/**
 * `title` and `description` are the FINAL strings about to be written (for an
 * update: the current MR's untouched field carried over, so the check covers
 * the whole resulting MR, exactly like the closing-keyword check). Returns
 * ok() or refuse() naming the field and the first offending code point.
 */
function checkEnglishOnly({ title, description, supplied } = {}) {
  for (const [field, text] of [['title', title], ['description', description]]) {
    const hit = findNonLatinLetter(text);
    if (hit) {
      // `supplied` (mr_update only) names the fields the caller sent in THIS
      // call; an offender in a field outside it is the STORED text, so the
      // message says so and names the fix.
      const stored = supplied && supplied[field] === false;
      const where = stored
        ? `The stored ${field} (which you did not send in this call) carries`
        : `The ${field} carries`;
      const action = stored
        ? ` Rewrite it in English and pass a corrected ${field} in this same call (an untouched stored field is checked too).`
        : ` Rewrite the ${field} in English.`;
      return refuse(
        'english-only',
        `MR title and description are English; no MR is created or changed. ${where} a ` +
          `non-Latin-script letter ${hit.codePoint} on line ${hit.line}.${action}`,
        { field, codePoint: hit.codePoint },
      );
    }
  }
  return ok('english-only');
}

// ---------------------------------------------------------------------------
// Source-branch naming — delegated to policy.cjs's ONE shared validator
// (validateBranchName, #312), never a second copy (#255's own Scope line:
// "source/target validated against the branch naming rules"). Tries the
// task-branch pattern, the release-branch pattern, the shipped re-vendor
// default, then any project-declared `naming["extra-branches"]` pattern —
// see policy.cjs's own header comment for the full list and ordering.
// ---------------------------------------------------------------------------

/**
 * ok() when `branch` matches any pattern policy.cjs's validateBranchName
 * accepts. `naming` (optional) is this project's own config `naming` object
 * (context.cjs's getProjectConfig().naming) — passed straight through to
 * validateBranchName, never re-derived here: this file stays pure/no-I-O
 * (see file header), so the caller (mr-create.cjs) reads the project config
 * and hands the resulting `naming` value in.
 */
function validateSourceBranchName(branch, naming) {
  const result = policy.validateBranchName(branch, naming);
  if (result.ok) return ok('source-branch', { branch, matched: result.matched });
  return refuse('source-branch', result.reason, { branch });
}

// ---------------------------------------------------------------------------
// Inline (positioned) thread position object — built from
// the MR's OWN diff_refs, never guessed or left partially filled. This
// function does no network I/O of its own; the caller fetches diff_refs
// (GET .../merge_requests/:iid) and passes it in.
// ---------------------------------------------------------------------------

function buildPosition(diffRefs, { newPath, newLine, oldPath, oldLine } = {}) {
  if (!diffRefs || typeof diffRefs !== 'object') {
    return refuse('mr-position', 'diffRefs is required (fetch the MR first: GET .../merge_requests/:iid)', {});
  }
  const baseSha = diffRefs.base_sha;
  const headSha = diffRefs.head_sha;
  const startSha = diffRefs.start_sha;
  if (!baseSha || !headSha || !startSha) {
    return refuse('mr-position', 'diffRefs is missing base_sha/head_sha/start_sha', { diffRefs });
  }
  if (typeof newPath !== 'string' || newPath.trim() === '') {
    return refuse('mr-position', 'newPath is required for a positioned (inline) thread', {});
  }
  if (!Number.isInteger(newLine) || newLine <= 0) {
    return refuse('mr-position', 'newLine must be a positive integer for a positioned (inline) thread', { newLine });
  }
  return ok('mr-position', {
    position: {
      position_type: 'text',
      base_sha: baseSha,
      head_sha: headSha,
      start_sha: startSha,
      new_path: newPath,
      new_line: newLine,
      old_path: typeof oldPath === 'string' && oldPath.trim() !== '' ? oldPath : newPath,
      old_line: Number.isInteger(oldLine) ? oldLine : null,
    },
  });
}

// ---------------------------------------------------------------------------
// Paginated fetch — #330: this used to be its own duplicated page-walking
// loop (and so did labels.cjs's fetchExistingLabelNames), and unlike
// gitlab.cjs's restPaginated (#327), neither of those copies refused when
// the page-guard bound was exhausted — each just handed back whatever it had
// collected so far, the exact "partial answer indistinguishable from a
// complete one" defect #327 fixed one level down. `fetchAllPages` is now a
// thin delegate onto restPaginated, the one place that loop is written —
// same signature and behaviour every existing caller here already expects,
// now with the loud refusal instead of the silent cap.
//
// `opts` (#355's sweep): optional fourth argument, passed straight through
// to `restPaginated`'s own `opts` (currently only `maxPages` matters to any
// caller). Every existing call site that omits it keeps its prior behaviour
// exactly — `mr_list` is the only caller that now passes a `maxPages`
// override, closing the dead end its own guard-exhaustion refusal used to
// be (naming "maxPages" while its `inputSchema` exposed no such property).
// ---------------------------------------------------------------------------

function fetchAllPages(client, reqPath, query, opts) {
  return restPaginated(client, reqPath, query, opts);
}

// ---------------------------------------------------------------------------
// Unresolved-thread counting — COUNT threads, never trust
// `blocking_discussions_resolved` (unconditionally true unless the project
// enforces all-discussions-resolved-before-merge, project_params.md §5).
// ---------------------------------------------------------------------------

/**
 * `discussions` is the raw array `GET .../merge_requests/:iid/discussions`
 * returns. A discussion is "resolvable" when at least one of its notes has
 * `resolvable: true`; it counts as still OPEN when at least one resolvable
 * note also has `resolved: false`. This function never reads
 * `blocking_discussions_resolved` — it does not even accept that field as an
 * input, so it cannot be accidentally trusted.
 */
function countUnresolvedDiscussions(discussions) {
  const list = Array.isArray(discussions) ? discussions : [];
  let resolvableCount = 0;
  let unresolvedCount = 0;
  for (const discussion of list) {
    const notes = Array.isArray(discussion && discussion.notes) ? discussion.notes : [];
    const isResolvable = notes.some((n) => n && n.resolvable === true);
    if (!isResolvable) continue;
    resolvableCount += 1;
    const isOpen = notes.some((n) => n && n.resolvable === true && n.resolved === false);
    if (isOpen) unresolvedCount += 1;
  }
  return {
    totalDiscussions: list.length,
    resolvableCount,
    unresolvedCount,
    resolvedCount: resolvableCount - unresolvedCount,
  };
}

// ---------------------------------------------------------------------------
// Closing-keyword scan across a commit range — mr_merge's own "no closing
// keyword in EITHER channel" leg (#256, workflow.md §6's closing-keyword
// rule). `commits` is the raw array
// `GET .../merge_requests/:iid/commits` returns (paginated via
// `fetchAllPages` by the caller). Reuses closing-keywords.cjs's own
// `buildHitRegex()` — never a second copy of KEYWORD_RE/REF_RE — and applies
// its documented per-line semantics to each commit's own full message text
// (GitLab's `message` field already includes the title as its first line;
// scanning it alone covers both).
// ---------------------------------------------------------------------------

/**
 * Returns the refusal shape naming the first offending commit and line, or
 * ok() when every commit message in `commits` is clean. `opts.guardScriptPath`
 * overrides the guard script location — oracle use only, forwarded straight
 * to `buildHitRegex`.
 */
function checkClosingKeywordsInCommits(commits, opts) {
  const regex = buildHitRegex(opts && opts.guardScriptPath);
  const list = Array.isArray(commits) ? commits : [];
  for (const commit of list) {
    const message = (commit && (commit.message || commit.title)) || '';
    const lines = String(message).split(/\r?\n/);
    for (const line of lines) {
      if (regex.test(line)) {
        const ref = (commit && (commit.short_id || commit.id)) || '<unknown commit>';
        return refuse(
          'closing-keyword',
          `commit ${ref} carries a closing-keyword reference — reference the item as plain "#N" instead: ${line.trim()}`,
          { commit: ref, line },
        );
      }
    }
  }
  return ok('closing-keyword', {});
}

/**
 * The MR's complete changed-file list (`diffs[]`, each with `old_path`/`new_path`) for a gate decision (MCP-MR-41,
 * MCP-CONF-12). Two sources, because the MR diff endpoint is not complete for an MR over the instance diff limits:
 * GitLab then stores a truncated diff and every page of `GET /merge_requests/:iid/diffs` serves that same truncated set
 * (measured: 1702 changed files, changes_count "239+", 232 entries returned — Task #1167; `repository/compare` is capped
 * the same way). So:
 *   - fast path: `changes_count` is a plain number equal to the entries the paginated `/diffs` walk returned — that list;
 *   - overflow path (changes_count "N+", or a plain count that disagrees): the changed paths come from comparing the
 *     recursive trees of `diff_refs.base_sha` and `diff_refs.head_sha` (walkRecursiveTreeFiles, not subject to the diff
 *     limits). Still tied to the judged head: `diff_refs.head_sha` must equal the MR `sha`, and completeness is checked —
 *     the tree-derived set must be larger than N for "N+" (at least the plain count otherwise) and must contain every path
 *     the `/diffs` walk did return.
 * In both paths the MR is re-read AFTER the reads and its head sha must still equal the head the caller judges; every
 * walk exhausting its page bound throws naming the bound. Throws a ChangedPathsError (the caller turns it into its own
 * refusal; token, verification and context errors propagate as they are); returns `{diffs, served, fromTrees, treeFiles}` — served is the raw /diffs walk (the only entries that carry diff bodies; a truncated subset on overflow), fromTrees is true when the list came from the tree comparison (the MR
 * overflowed), and treeFiles then holds the two walked trees (Map sha -> files) so a caller in the same call can reuse them.
 */
async function readMrChangedDiffsDetailed({ client, projectId, mr, mrIid }) {
  const refs = (mr && mr.diff_refs) || {};
  if (typeof refs.head_sha !== 'string' || refs.head_sha === '') {
    throw new ChangedPathsError(`MR !${mrIid} has no diff_refs.head_sha — the changed-file list cannot be tied to a head`);
  }
  const raw = mr.changes_count;
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new ChangedPathsError(
      `MR !${mrIid}'s own changes_count is missing or not a string (${JSON.stringify(raw)}) — the file list cannot be confirmed complete`,
    );
  }
  const trimmed = raw.trim();
  const overflow = /^(\d+)\+$/.exec(trimmed);
  const plain = /^\d+$/.test(trimmed);
  if (!overflow && !plain) {
    throw new ChangedPathsError(
      `MR !${mrIid}'s own changes_count ${JSON.stringify(raw)} is neither a number nor "N+" — the file list cannot be confirmed complete`,
    );
  }
  const mrPath = `/projects/${projectId}/merge_requests/${mrIid}`;
  const confirmHeadUnmoved = async () => {
    const reread = await client.rest({ method: 'GET', path: mrPath });
    const nowHead = reread.json && reread.json.diff_refs && reread.json.diff_refs.head_sha;
    if (nowHead !== refs.head_sha) {
      throw new ChangedPathsError(
        `MR !${mrIid}'s head moved from ${refs.head_sha} to ${JSON.stringify(nowHead)} while its changed files were read — ` +
          'the list may belong to a different head, refusing',
      );
    }
  };
  // maxPages 100 x 100 rows: far above any real MR, still bounded; exhaustion throws naming the bound (MCP-PAGE-3).
  const diffs = await restPaginated(client, `${mrPath}/diffs`, {}, { maxPages: 100 });
  if (plain && Number(trimmed) === diffs.length) {
    await confirmHeadUnmoved();
    return { diffs, served: diffs, fromTrees: false, treeFiles: null };
  }

  // Overflow path: the /diffs list is a truncated subset at best; the trees are the source.
  if (typeof refs.base_sha !== 'string' || refs.base_sha === '') {
    throw new ChangedPathsError(
      `MR !${mrIid}'s changes_count is ${JSON.stringify(raw)} but /diffs returned ${diffs.length} entries and the MR has no ` +
        'diff_refs.base_sha to compare trees from — the file list cannot be confirmed complete',
    );
  }
  if (mr.sha !== refs.head_sha) {
    throw new ChangedPathsError(
      `MR !${mrIid}'s diff_refs.head_sha ${refs.head_sha} differs from its sha ${JSON.stringify(mr.sha)} — the tree comparison would ` +
        'not be of the head the gate judges, refusing',
    );
  }
  const readTree = async (label, sha) => {
    try {
      return await walkRecursiveTreeFiles(client, projectId, sha);
    } catch (err) {
      throw asChangedPathsError(err, `MR !${mrIid}: the ${label} tree (${sha}) cannot be read completely`);
    }
  };
  const baseFiles = await readTree('base', refs.base_sha);
  const headFiles = await readTree('head', refs.head_sha);
  const changed = diffTreeFiles(baseFiles, headFiles);
  const need = overflow ? Number(overflow[1]) + 1 : Number(trimmed);
  if (changed.length < need) {
    throw new ChangedPathsError(
      `MR !${mrIid}: the base/head tree comparison found ${changed.length} changed path(s) but changes_count ${JSON.stringify(raw)} ` +
        `needs ${overflow ? 'more than ' + overflow[1] : 'at least ' + trimmed} — the file list cannot be confirmed complete`,
    );
  }
  const changedPaths = new Set(changed.map((d) => d.new_path));
  for (const d of diffs) {
    for (const p of [d && d.old_path, d && d.new_path]) {
      if (typeof p === 'string' && p !== '' && !changedPaths.has(p)) {
        throw new ChangedPathsError(
          `MR !${mrIid}: /diffs lists ${JSON.stringify(p)} as changed but the base/head tree comparison does not — ` +
            'the file list cannot be confirmed complete',
        );
      }
    }
  }
  await confirmHeadUnmoved();
  return { diffs: changed, served: diffs, fromTrees: true, treeFiles: new Map([[refs.base_sha, baseFiles], [refs.head_sha, headFiles]]) };
}

/** readMrChangedDiffsDetailed's list alone, for the callers that do not care which source it came from. */
async function readMrChangedDiffs(args) {
  return (await readMrChangedDiffsDetailed(args)).diffs;
}

module.exports = {
  readMrChangedDiffs,
  readMrChangedDiffsDetailed,
  composeMrDescription,
  checkEnglishOnly,
  validateSourceBranchName,
  buildPosition,
  fetchAllPages,
  checkClosingKeywordsInCommits,
  countUnresolvedDiscussions,
};
