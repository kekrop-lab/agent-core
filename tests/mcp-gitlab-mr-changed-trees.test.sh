#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-MR-41 — the doc-first legs classify each changed path of the MR: the shared reader gives them the complete list, also for an MR over the instance diff limits
#   MCP-CONF-12 — the not-applicable diff leg judges the MR's paths against logicPaths: the same reader gives it both the old and the new path of a rename
# ---------------------------------------------------------------------------
# Unit oracle for the overflow path of readMrChangedDiffs (Task #1167, child of #1165),
# tooling/mcp-gitlab/tools/lib/mr-support.cjs. For an MR over the instance diff limits GitLab serves the SAME truncated
# diff on every page of GET /merge_requests/:iid/diffs (measured on back/core!900: 1702 changed files, changes_count
# "239+", 232 entries returned), so the reader takes the complete changed-path set from the recursive trees of
# diff_refs.base_sha and diff_refs.head_sha (GET /repository/tree, keyset pagination). Exercised directly with a fake
# client (no network, no token): picked up by the shared tests-core CI job via its tests/mcp-gitlab-*.test.sh glob. The
# fake serves a truncated, offset-capped tree to any request that does not ask for keyset pagination, so a reader that
# walks the tree the wrong way fails here instead of passing on a fake that is kinder than the real endpoint.
# The tree listing against the real instance is proved by the contract-check points `rest-repository-tree` (recursive) and
# `rest-repository-tree-directory` (one directory).
#
# Cases:
#   1. the measured overflow (changes_count "239+", 232 /diffs entries, 1702 changed paths across 3000/3702-entry trees)
#      returns exactly the 1702 changed paths, none of the unchanged ones.
#   2. a rename yields both its old and its new path.
#   3. a mode-only change and a blob-id-only change are each reported; an unchanged path is not.
#   4. a tree walk that never ends is refused naming its page bound; a repeated path and a repeated page token are refused.
#   5. the MR sha differing from diff_refs.head_sha, and the head moving during the reads, are refused.
#   6. a missing diff_refs / base_sha is refused; an unreadable base or head tree is refused naming which.
#   7. the tree set not containing a path the /diffs walk returned is refused; the tree set not above N is refused.
#   8. the fast path (plain count equal to the /diffs entries) reads no tree; a disagreeing plain count uses the trees.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export TREE_LISTING="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/tree-listing.cjs"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
TOOLS_DIR="$SCRIPT_DIR/../tooling/mcp-gitlab/tools"

[ -f "$TOOLS_DIR/lib/mr-support.cjs" ] || { echo "ERROR: module not found at $TOOLS_DIR/lib/mr-support.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-mr-changed-trees.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);
const { treeListing } = require(process.env.TREE_LISTING);
const path = require('path');
const { readMrChangedDiffs } = require(path.join(process.env.TOOLS_DIR, 'lib', 'mr-support.cjs'));

let failCount = 0;
const failures = [];
function check(label, cond, detail) {
  if (!cond) {
    failCount += 1;
    failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
  }
}

const BASE = 'b'.repeat(40);
const HEAD = 'a'.repeat(40);
const blob = (id, mode) => ({ id, mode: mode || '100644' });
const diffEntry = (p) => ({ old_path: p, new_path: p, new_file: false, deleted_file: false, renamed_file: false });

// Turns {path: {id, mode}} into the rows GET /repository/tree?recursive=true serves: every file plus its directories.
function treeRows(files) {
  const rows = [];
  const dirs = new Set();
  for (const [p, f] of Object.entries(files)) {
    const parts = p.split('/');
    for (let i = 1; i < parts.length; i += 1) dirs.add(parts.slice(0, i).join('/'));
    rows.push({ id: f.id, name: parts[parts.length - 1], type: f.mode === '160000' ? 'commit' : 'blob', path: p, mode: f.mode });
  }
  for (const d of dirs) rows.push({ id: 'tree-' + d, name: d.split('/').pop(), type: 'tree', path: d, mode: '040000' });
  return rows.sort((a, b) => (a.path < b.path ? -1 : 1));
}

// A fake client. /diffs serves `diffs` in pages (X-Next-Page); /repository/tree serves `trees[ref]` rows. The tree
// endpoint honours pagination=keyset (Link rel="next" with page_token); any other request gets an offset-capped first
// page of 20 rows and no Link, the truncation a wrongly-walked tree would silently accept.
function fakeClient(o) {
  // Each case is another repository under the same shas, so no listing the server keeps may cross into it.
  require(path.join(process.env.TOOLS_DIR, 'lib', 'repo-tree.cjs')).clearListings();
  const calls = [];
  const treeRequests = [];
  return {
    calls,
    treeRequests,
    async rest(req) {
      calls.push(req.path);
      if (/\/diffs$/.test(req.path)) {
        const perPage = req.query.per_page;
        const page = req.query.page;
        const list = o.diffs || [];
        const rows = list.slice((page - 1) * perPage, page * perPage);
        const last = page * perPage >= list.length;
        return { json: rows, headers: { 'x-next-page': last ? '' : String(page + 1) } };
      }
      if (/\/repository\/tree$/.test(req.path)) {
        treeRequests.push(req.query);
        const ref = req.query.ref;
        if (o.failTree === ref) throw new Error('HTTP 404 for ref ' + ref);
        if (o.endlessTree) {
          const n = req.query.page_token ? Number(req.query.page_token) : 0;
          const rows = Array.from({ length: 100 }, (_, i) => ({ id: 'e' + (n * 100 + i), name: 'x', type: 'blob', path: 'e' + (n * 100 + i), mode: '100644' }));
          return { json: rows, headers: { link: '<http://gl/api/v4/p?page_token=' + (n + 1) + '&pagination=keyset>; rel="next"' } };
        }
        if (!o.trees[ref]) throw new Error('unknown tree ref ' + ref);
        const all = treeListing(o.trees[ref], req.query.path || '', req.query.recursive === 'true');
        if (req.query.pagination !== 'keyset') return { json: all.slice(0, 20), headers: {} };
        const offset = req.query.page_token ? Number(req.query.page_token) : 0;
        const rows = all.slice(offset, offset + req.query.per_page);
        const hasNext = offset + req.query.per_page < all.length;
        const link = hasNext
          ? '<http://gl/api/v4/projects/1/repository/tree?id=1&page_token=' + (offset + req.query.per_page) + '&pagination=keyset&per_page=100&recursive=true&ref=' + ref + '>; rel="next"'
          : undefined;
        return { json: rows, headers: link ? { link } : {} };
      }
      const moved = o.rereadHead === undefined ? HEAD : o.rereadHead;
      return { json: { diff_refs: { head_sha: moved } }, headers: {} };
    },
  };
}
const mrOf = (changes, over) =>
  Object.assign({ sha: HEAD, changes_count: changes, diff_refs: { base_sha: BASE, head_sha: HEAD, start_sha: BASE } }, over || {});
async function read(client, mr) {
  try {
    return { diffs: await readMrChangedDiffs({ client, projectId: 1, mr, mrIid: 7 }) };
  } catch (e) {
    return { error: e.message };
  }
}
const pathsOf = (diffs) => diffs.map((d) => d.new_path).sort();

async function main() {
  // 1. the measured overflow of back/core!900, scaled exactly: 1702 changed paths, /diffs truncated to 232, "239+"
  {
    const baseFiles = {};
    for (let i = 0; i < 3000; i += 1) baseFiles['src/f' + i + '.md'] = blob('b' + i);
    const headFiles = Object.assign({}, baseFiles);
    for (let i = 0; i < 1000; i += 1) headFiles['src/f' + i + '.md'] = blob('h' + i); // 1000 modified
    for (let i = 0; i < 702; i += 1) headFiles['new/n' + i + '.md'] = blob('n' + i); // 702 added
    const expected = [];
    for (let i = 0; i < 1000; i += 1) expected.push('src/f' + i + '.md');
    for (let i = 0; i < 702; i += 1) expected.push('new/n' + i + '.md');
    const truncated = [];
    for (let i = 0; i < 232; i += 1) truncated.push(diffEntry('src/f' + i + '.md'));
    const c = fakeClient({ diffs: truncated, trees: { [BASE]: treeRows(baseFiles), [HEAD]: treeRows(headFiles) } });
    const r = await read(c, mrOf('239+'));
    check('1-overflow-returns-all-1702-paths', r.diffs && r.diffs.length === 1702, JSON.stringify(r.error || (r.diffs && r.diffs.length)));
    check('1-overflow-exact-path-set', r.diffs && JSON.stringify(pathsOf(r.diffs)) === JSON.stringify(expected.sort()), 'path set differs');
    check(
      '1-diffs-entries-are-diff-shaped',
      r.diffs && r.diffs.every((d) => d.old_path && d.new_path && typeof d.new_file === 'boolean' && typeof d.deleted_file === 'boolean' && typeof d.renamed_file === 'boolean'),
      'entry shape',
    );
    check(
      '1-added-flagged-new',
      r.diffs && r.diffs.filter((d) => d.new_file).length === 702 && r.diffs.filter((d) => d.deleted_file).length === 0,
      'new_file/deleted_file flags',
    );
    check(
      '1-trees-walked-with-keyset',
      c.treeRequests.length > 0 && c.treeRequests.every((q) => q.pagination === 'keyset' && q.per_page === 100),
      JSON.stringify(c.treeRequests[0]),
    );
    check('1-both-trees-read', c.treeRequests.some((q) => q.ref === BASE) && c.treeRequests.some((q) => q.ref === HEAD), 'base and head ref both requested');
  }

  // 2. a rename yields both the old and the new path; a deletion is a path only in the base tree
  {
    const base = { 'a.md': blob('1'), 'old/x.md': blob('2'), 'gone.md': blob('3'), 'keep.md': blob('4') };
    const head = { 'a.md': blob('9'), 'new/x.md': blob('2'), 'keep.md': blob('4') };
    const r = await read(fakeClient({ diffs: [diffEntry('a.md')], trees: { [BASE]: treeRows(base), [HEAD]: treeRows(head) } }), mrOf('2+'));
    check('2-rename-both-paths', r.diffs && JSON.stringify(pathsOf(r.diffs)) === JSON.stringify(['a.md', 'gone.md', 'new/x.md', 'old/x.md']), JSON.stringify(r));
    check('2-deleted-flagged', r.diffs && r.diffs.find((d) => d.new_path === 'gone.md').deleted_file === true, 'deleted_file');
  }

  // 3. mode-only and blob-id-only changes are reported, an identical path is not
  {
    const base = { 'mode.sh': blob('1', '100644'), 'id.md': blob('2'), 'same.md': blob('3') };
    const head = { 'mode.sh': blob('1', '100755'), 'id.md': blob('22'), 'same.md': blob('3') };
    const r = await read(fakeClient({ diffs: [], trees: { [BASE]: treeRows(base), [HEAD]: treeRows(head) } }), mrOf('1+'));
    check('3-mode-and-id-reported-only', r.diffs && JSON.stringify(pathsOf(r.diffs)) === JSON.stringify(['id.md', 'mode.sh']), JSON.stringify(r));
    const onlyMode = await read(
      fakeClient({ diffs: [], trees: { [BASE]: treeRows({ 'm.sh': blob('1', '100644'), 'x.md': blob('5') }), [HEAD]: treeRows({ 'm.sh': blob('1', '100755'), 'x.md': blob('5') }) } }),
      mrOf('0+'),
    );
    check('3-mode-only-change-found', onlyMode.diffs && JSON.stringify(pathsOf(onlyMode.diffs)) === JSON.stringify(['m.sh']), JSON.stringify(onlyMode));
    const onlyId = await read(
      fakeClient({ diffs: [], trees: { [BASE]: treeRows({ 'm.sh': blob('1') }), [HEAD]: treeRows({ 'm.sh': blob('2') }) } }),
      mrOf('0+'),
    );
    check('3-blob-id-only-change-found', onlyId.diffs && JSON.stringify(pathsOf(onlyId.diffs)) === JSON.stringify(['m.sh']), JSON.stringify(onlyId));
  }

  // 4. walk bound, repeated path, repeated token
  {
    const r = await read(fakeClient({ diffs: [], endlessTree: true }), mrOf('1+'));
    check('4-tree-page-bound-refused-naming-bound', r.error && /2000-page safety bound/.test(r.error) && /base tree/.test(r.error), JSON.stringify(r));
    const dupTree = treeRows({ 'a.md': blob('1') }).concat([{ id: '1', name: 'a.md', type: 'blob', path: 'a.md', mode: '100644' }]);
    const d = await read(fakeClient({ diffs: [], trees: { [BASE]: dupTree, [HEAD]: treeRows({}) } }), mrOf('1+'));
    check('4-repeated-path-refused', d.error && /listed twice/.test(d.error), JSON.stringify(d));
    const loopClient = fakeClient({ diffs: [], trees: { [BASE]: [], [HEAD]: [] } });
    const origRest = loopClient.rest;
    loopClient.rest = async (req) => {
      if (/\/repository\/tree$/.test(req.path)) {
        return { json: [], headers: { link: '<http://gl/x?page_token=same&pagination=keyset>; rel="next"' } };
      }
      return origRest(req);
    };
    const l = await read(loopClient, mrOf('1+'));
    check('4-repeated-token-refused', l.error && /repeated/.test(l.error), JSON.stringify(l));
  }

  // 5. head binding
  {
    const trees = { [BASE]: treeRows({ 'a.md': blob('1') }), [HEAD]: treeRows({ 'a.md': blob('2') }) };
    let r = await read(fakeClient({ diffs: [], trees }), mrOf('1+', { sha: 'c'.repeat(40) }));
    check('5-sha-differs-from-head-sha-refused', r.error && /differs from its sha/.test(r.error), JSON.stringify(r));
    r = await read(fakeClient({ diffs: [], trees }), mrOf('1+', { sha: undefined }));
    check('5-missing-sha-refused', r.error && /differs from its sha/.test(r.error), JSON.stringify(r));
    r = await read(fakeClient({ diffs: [], trees, rereadHead: 'd'.repeat(40) }), mrOf('0+'));
    check('5-head-moved-during-overflow-read-refused', r.error && /head moved/.test(r.error), JSON.stringify(r));
  }

  // 6. missing inputs, unreadable trees
  {
    const trees = { [BASE]: treeRows({ 'a.md': blob('1') }), [HEAD]: treeRows({ 'a.md': blob('2') }) };
    let r = await read(fakeClient({ diffs: [], trees }), mrOf('0+', { diff_refs: { head_sha: HEAD } }));
    check('6-missing-base-sha-refused', r.error && /base_sha/.test(r.error), JSON.stringify(r));
    r = await read(fakeClient({ diffs: [], trees }), mrOf('0+', { diff_refs: undefined }));
    check('6-missing-diff-refs-refused', r.error && /diff_refs\.head_sha/.test(r.error), JSON.stringify(r));
    r = await read(fakeClient({ diffs: [], trees, failTree: BASE }), mrOf('0+'));
    check('6-unreadable-base-tree-named', r.error && /base tree/.test(r.error) && !/head tree/.test(r.error), JSON.stringify(r));
    r = await read(fakeClient({ diffs: [], trees, failTree: HEAD }), mrOf('0+'));
    check('6-unreadable-head-tree-named', r.error && /head tree/.test(r.error), JSON.stringify(r));
  }

  // 7. completeness checks on the tree-derived set
  {
    const trees = { [BASE]: treeRows({ 'a.md': blob('1'), 'b.md': blob('1') }), [HEAD]: treeRows({ 'a.md': blob('2'), 'b.md': blob('2') }) };
    let r = await read(fakeClient({ diffs: [diffEntry('a.md'), diffEntry('zzz.md')], trees }), mrOf('1+'));
    check('7-not-a-superset-refused', r.error && /zzz\.md/.test(r.error) && /cannot be confirmed complete/.test(r.error), JSON.stringify(r));
    r = await read(fakeClient({ diffs: [diffEntry('a.md')], trees }), mrOf('2+'));
    check('7-exactly-N-refused', r.error && /more than 2/.test(r.error), JSON.stringify(r));
    r = await read(fakeClient({ diffs: [diffEntry('a.md')], trees }), mrOf('1+'));
    check('7-N-plus-1-accepted', r.diffs && JSON.stringify(pathsOf(r.diffs)) === JSON.stringify(['a.md', 'b.md']), JSON.stringify(r));
    r = await read(fakeClient({ diffs: [{ old_path: 'zzz.md', new_path: 'a.md', renamed_file: true }], trees }), mrOf('1+'));
    check('7-superset-covers-old-path-of-a-diffs-rename', r.error && /zzz\.md/.test(r.error), JSON.stringify(r));
  }

  // 8. fast path untouched; a disagreeing plain count falls back to the trees
  {
    const c = fakeClient({ diffs: [diffEntry('a.md'), diffEntry('b.md')], trees: {} });
    let r = await read(c, mrOf('2'));
    check('8-fast-path-returns-diffs-list', r.diffs && r.diffs.length === 2 && r.diffs[0].new_path === 'a.md', JSON.stringify(r));
    check('8-fast-path-reads-no-tree', c.treeRequests.length === 0, 'tree requested on the fast path');
    const trees = { [BASE]: treeRows({ 'a.md': blob('1'), 'b.md': blob('1'), 'c.md': blob('1') }), [HEAD]: treeRows({ 'a.md': blob('2'), 'b.md': blob('2'), 'c.md': blob('2') }) };
    r = await read(fakeClient({ diffs: [diffEntry('a.md')], trees }), mrOf('3'));
    check('8-plain-count-mismatch-uses-trees', r.diffs && r.diffs.length === 3, JSON.stringify(r));
    r = await read(fakeClient({ diffs: [diffEntry('a.md')], trees }), mrOf('5'));
    check('8-plain-count-above-trees-refused', r.error && /at least 5/.test(r.error), JSON.stringify(r));
    r = await read(fakeClient({ diffs: [], trees }), mrOf('lots'));
    check('8-garbage-count-refused', r.error && /cannot be confirmed complete/.test(r.error), JSON.stringify(r));
  }

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-mr-changed-trees.test.sh cases passed (measured overflow 239+/232/1702 read from the trees, rename old+new path, ' +
      'mode-only and blob-id-only change, tree page bound/repeated path/repeated token refused, head binding, missing diff_refs and unreadable trees, ' +
      'superset and above-N checks, fast path reads no tree)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" node "$RUNNER"
