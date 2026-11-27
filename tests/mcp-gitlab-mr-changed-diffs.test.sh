#!/bin/sh
# Docs facts checked here (docs/mcp):
#   MCP-MR-41 — the doc-first legs classify each changed path of the MR: the shared reader gives them the complete list
#   MCP-CONF-12 — the not-applicable diff leg judges the MR's paths against logicPaths: the same reader gives it the complete list
# ---------------------------------------------------------------------------
# Unit oracle for readMrChangedDiffs (Task #1162), tooling/mcp-gitlab/tools/lib/mr-support.cjs: the one reader of an
# MR's complete changed-file list behind the doc-first gate and the not-applicable-diff leg. Exercised directly with a
# fake client (no network, no token): picked up by the shared tests-core CI job via its tests/mcp-gitlab-*.test.sh glob.
#
# Cases:
#   1. a multi-page walk runs to the end (X-Next-Page) and returns every entry, in order.
#   2. a walk that never ends is refused naming its page bound (never a truncated list).
#   3. the MR's head sha moving during the walk is refused.
#   4. a plain count that differs from the list length is refused; an equal one is accepted.
#   5. "N+" means more than N: exactly N entries refused; N+1 /diffs entries alone are not trusted (the trees decide, Task #1167).
#   6. a missing/non-string changes_count and a missing head sha are refused.
#   7. a renamed entry keeps both old_path and new_path.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
TOOLS_DIR="$SCRIPT_DIR/../tooling/mcp-gitlab/tools"

[ -f "$TOOLS_DIR/lib/mr-support.cjs" ] || { echo "ERROR: module not found at $TOOLS_DIR/lib/mr-support.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-mr-changed-diffs.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);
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

const HEAD = 'a'.repeat(40);
const entry = (i) => ({ old_path: 'f' + i + '.md', new_path: 'f' + i + '.md', new_file: false, deleted_file: false, renamed_file: false });
const entries = (n) => Array.from({ length: n }, (_, i) => entry(i));

// A fake client: GET .../diffs serves `list` in pages of the requested per_page (endless when `endless`);
// GET .../merge_requests/:iid answers `rereadHead`.
function fakeClient({ list, endless, rereadHead }) {
  const calls = [];
  return {
    calls,
    async rest(req) {
      calls.push(req.path);
      if (/\/diffs$/.test(req.path)) {
        const perPage = req.query.per_page;
        const page = req.query.page;
        const rows = endless ? entries(perPage) : list.slice((page - 1) * perPage, page * perPage);
        const last = !endless && page * perPage >= list.length;
        return { json: rows, headers: { 'x-next-page': last ? '' : String(page + 1) } };
      }
      // Overflow path (Task #1167): both trees empty, so the tree comparison finds no changed path at all.
      if (/\/repository\/tree$/.test(req.path)) return { json: [], headers: {} };
      return { json: { diff_refs: { head_sha: rereadHead === undefined ? HEAD : rereadHead } }, headers: {} };
    },
  };
}
const mrOf = (changes, over) => Object.assign({ sha: HEAD, changes_count: changes, diff_refs: { base_sha: 'b'.repeat(40), head_sha: HEAD } }, over || {});
async function read(client, mr) {
  try {
    return { diffs: await readMrChangedDiffs({ client, projectId: 1, mr, mrIid: 7 }) };
  } catch (e) {
    return { error: e.message };
  }
}

async function main() {
  // 1. multi-page walk to the end
  const c = fakeClient({ list: entries(250) });
  let r = await read(c, mrOf('250'));
  check('1-walk-returns-all-entries', r.diffs && r.diffs.length === 250 && r.diffs[249].new_path === 'f249.md', JSON.stringify(r.error));
  check('1-walk-took-three-pages', c.calls.filter((p) => /\/diffs$/.test(p)).length === 3, JSON.stringify(c.calls));

  // 2. an endless walk is refused naming the bound
  r = await read(fakeClient({ endless: true }), mrOf('1000+'));
  check('2-page-bound-refused-naming-bound', r.error && /100-page safety bound/.test(r.error), JSON.stringify(r));

  // 3. head moved during the walk
  r = await read(fakeClient({ list: entries(3), rereadHead: 'c'.repeat(40) }), mrOf('3'));
  check('3-head-moved-refused', r.error && /head moved/.test(r.error), JSON.stringify(r));

  // 4. plain count
  r = await read(fakeClient({ list: entries(3) }), mrOf('5'));
  check('4-count-mismatch-refused', r.error && /changes_count/.test(r.error) && /"5"/.test(r.error), JSON.stringify(r));
  r = await read(fakeClient({ list: entries(3) }), mrOf('3'));
  check('4-count-equal-accepted', r.diffs && r.diffs.length === 3, JSON.stringify(r));

  // 5. "N+" means more than N
  r = await read(fakeClient({ list: entries(1000) }), mrOf('1000+'));
  check('5-exactly-N-refused', r.error && /"1000\+"/.test(r.error), JSON.stringify(r.error));
  // Task #1167: a /diffs list above N is no longer trusted on its own (every page may be the same truncated set); the
  // trees must confirm it (tests/mcp-gitlab-mr-changed-trees.test.sh holds the accepting cases).
  r = await read(fakeClient({ list: entries(1001) }), mrOf('1000+'));
  check('5-N-plus-1-not-trusted-without-trees', r.error && /"1000\+"/.test(r.error), JSON.stringify(r));

  // 6. missing inputs
  r = await read(fakeClient({ list: entries(1) }), mrOf(undefined));
  check('6-missing-count-refused', r.error && /changes_count/.test(r.error), JSON.stringify(r));
  r = await read(fakeClient({ list: entries(1) }), mrOf('1', { diff_refs: {} }));
  check('6-missing-head-refused', r.error && /head_sha/.test(r.error), JSON.stringify(r));

  // 7. a rename keeps both paths
  const renamed = { old_path: 'old/x.md', new_path: 'new/x.md', new_file: false, deleted_file: false, renamed_file: true };
  r = await read(fakeClient({ list: [renamed] }), mrOf('1'));
  check('7-rename-both-paths', r.diffs && r.diffs[0].old_path === 'old/x.md' && r.diffs[0].new_path === 'new/x.md', JSON.stringify(r));

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-mr-changed-diffs.test.sh cases passed (multi-page walk to the end, page-bound exhaustion refused naming the bound, ' +
      'head moved during the walk refused, count mismatch refused, "N+" with exactly N refused and N+1 not trusted without the trees, missing inputs refused, rename keeps both paths)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" node "$RUNNER"
