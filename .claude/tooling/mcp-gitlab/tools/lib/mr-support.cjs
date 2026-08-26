// VENDORED from agent-core@v2.0.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/mr-support.cjs — shared, non-tool-module helpers behind the
 * `mr_*` tool family (#255, child of the mcp-gitlab server Issue #248):
 * description assembly from validated parts, source-branch naming
 * validation (delegated to policy.cjs's own patterns, never a second copy),
 * inline-thread `position` object construction (field-notes.md §4), and
 * paginated unresolved-discussion counting (field-notes.md §5: count
 * threads, never trust `blocking_discussions_resolved`).
 *
 * #256 adds `checkClosingKeywordsInCommits`, behind mr_merge's own
 * "no closing keyword in EITHER channel" leg: the title/description channel
 * already reuses closing-keywords.cjs's `checkClosingKeywords` directly
 * (mr_create/mr_update's own precedent), but that function only ever
 * scanned a title+description pair — the second channel GitLab scans
 * independently (field-notes.md §5's own closing sub-bullet: "the MR itself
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
const { buildHitRegex } = require('./closing-keywords.cjs');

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
// Issue/Task-only): no language header (workflow.md §6, "MR titles and
// descriptions stay English-only") and no depends-on block (that field is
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
// Source-branch naming — delegated to policy.cjs's own patterns, never a
// second copy (#255's own Scope line: "source/target validated against the
// branch naming rules").
// ---------------------------------------------------------------------------

/** ok() when `branch` matches EITHER the task- or release-branch pattern. */
function validateSourceBranchName(branch) {
  const taskResult = policy.validateTaskBranch(branch);
  if (taskResult.ok) return ok('source-branch', { branch, matched: 'task-branch' });
  const releaseResult = policy.validateReleaseBranch(branch);
  if (releaseResult.ok) return ok('source-branch', { branch, matched: 'release-branch' });
  return refuse(
    'source-branch',
    `"${branch}" matches neither the task-branch pattern (${policy.DEFAULT_TASK_BRANCH_PATTERN.source}) nor the ` +
      `release-branch pattern (${policy.DEFAULT_RELEASE_BRANCH_PATTERN.source})`,
    { branch },
  );
}

// ---------------------------------------------------------------------------
// Inline (positioned) thread position object — field-notes.md §4: built from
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
// Paginated fetch — same bounded-pagination precedent as labels.cjs's own
// fetchExistingLabelNames (20 pages of 100; a project with more items than
// that on one MR is out of scope for this safety bound).
// ---------------------------------------------------------------------------

async function fetchAllPages(client, reqPath, query) {
  const items = [];
  const perPage = 100;
  for (let page = 1; page <= 20; page += 1) {
    // eslint-disable-next-line no-await-in-loop -- pagination is inherently sequential
    const res = await client.rest({
      method: 'GET',
      path: reqPath,
      query: Object.assign({}, query, { per_page: perPage, page }),
    });
    const batch = Array.isArray(res.json) ? res.json : [];
    items.push(...batch);
    if (batch.length < perPage) break;
  }
  return items;
}

// ---------------------------------------------------------------------------
// Unresolved-thread counting — field-notes.md §5: COUNT threads, never trust
// `blocking_discussions_resolved` (unconditionally true unless the project
// enforces all-discussions-resolved-before-merge, project_params.md §5).
// ---------------------------------------------------------------------------

/**
 * `discussions` is the raw array `GET .../merge_requests/:iid/discussions`
 * returns. A discussion is "resolvable" when at least one of its notes has
 * `resolvable: true`; it counts as still OPEN when at least one resolvable
 * note also has `resolved: false`. This function never reads
 * `blocking_discussions_resolved` — it does not even accept that field as an
 * input, so it cannot be accidentally trusted (field-notes.md §5).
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
// keyword in EITHER channel" leg (#256, field-notes.md §5's closing
// sub-bullet). `commits` is the raw array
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

module.exports = {
  composeMrDescription,
  validateSourceBranchName,
  buildPosition,
  fetchAllPages,
  checkClosingKeywordsInCommits,
  countUnresolvedDiscussions,
};
