#!/bin/bash
# ---------------------------------------------------------------------------
# Oracle for Task #1035: the `rest-merge-request` contract point of scripts/contract-check.cjs must discover its
# merge request from MERGED MRs, never from the newest-created MR of any state. A Draft MR opened at dispatch time
# has head == base, so GitLab answers `changes_count: null` for it; picking it failed the v2.24.0 tag pipeline.
#
# A loopback fake GitLab (node, ephemeral port, no token, no network) answers like the live instance: the bare
# list returns the empty Draft MR first (newest created), `state=merged` returns only merged MRs.
#   1 control: the fake's draft MR really is flagged by the single-GET shape check (so the fake is faithful, and
#     the old discovery would be red)
#   2 the point's run() skips the draft: it passes, fetches the merged MR and never the draft
#   3 no assertion is weakened: a merged MR without changes_count is still flagged
#   4 no SKIP path: an empty merged list is a FAILED violation, not a SKIPPED one
#   5 an empty-diff MERGED MR on top (changes_count null too) is skipped; the first non-empty-diff one is picked
#   6 every candidate empty: FAILED, not SKIPPED
#   7 a non-empty-diff merged MR with changes_count null is still flagged (not picked-by-non-null)
#
# Docs facts (docs/tooling/repo-scripts.md):
#   SCR-10 - contract-check.cjs compares the MCP server's response-shape assumptions with the live instance
#
# Lives at the repository root, outside every vendored layer; CI job tests-core. Needs bash and node.
# Usage: bash tests/contract-check-mr-discovery.test.sh
# Exit: 0 and one OK line; otherwise every failed case is listed, non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }
export CASE_GUARD="$REPO_ROOT/tests/lib/case-guard.cjs"
export REPO_ROOT

node - <<'JS'
'use strict';
const g = require(process.env.CASE_GUARD);
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = process.env.REPO_ROOT;
const cc = require(path.join(root, 'scripts', 'contract-check.cjs'));

const failures = [];
const check = (label, cond, detail) => { if (!cond) failures.push(`${label}: ${detail}`); };

const HEAD_SHA = 'b'.repeat(40);
const base = (iid, extra) => Object.assign({
  iid, title: `mr ${iid}`, state: 'merged', draft: false, labels: [],
  web_url: `http://x/mr/${iid}`, source_branch: `task/${iid}`, target_branch: 'master',
  diff_refs: { base_sha: 'a', head_sha: HEAD_SHA, start_sha: 'c' }, changes_count: '3',
  description: '', sha: HEAD_SHA,
}, extra);
// The empty Draft MR: newest created, head == base, changes_count null.
const emptyDiff = { base_sha: HEAD_SHA, head_sha: HEAD_SHA, start_sha: HEAD_SHA };
const draft = base(9, { state: 'opened', draft: true, changes_count: null, diff_refs: emptyDiff });
// A MERGED MR whose changes already sat in the target: empty diff, so changes_count is null too.
const emptyMerged = (iid) => base(iid, { changes_count: null, diff_refs: emptyDiff });

async function withFake(mrs, fn) {
  const log = [];
  const srv = http.createServer((req, res) => {
    log.push(req.url);
    const u = new URL(req.url, 'http://x');
    const m = u.pathname.match(/\/merge_requests(?:\/(\d+))?$/);
    res.writeHead(m ? 200 : 404, { 'Content-Type': 'application/json' });
    if (!m) return res.end('{}');
    if (m[1]) return res.end(JSON.stringify(mrs.find((x) => x.iid === Number(m[1])) || {}));
    const state = u.searchParams.get('state');
    // Newest created first; the state filter is honoured like the live instance.
    return res.end(JSON.stringify(mrs.filter((x) => !state || state === 'all' || x.state === state)));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try { return await fn(`http://127.0.0.1:${srv.address().port}`, log); } finally { srv.close(); }
}

(async () => {
  const sources = ['work-items.cjs', path.join('tools', 'lib', 'mergeability-checks.cjs'), path.join('tools', 'lib', 'time-tracking.cjs')]
    .map((f) => fs.readFileSync(path.join(root, 'tooling', 'mcp-gitlab', f), 'utf8'));
  const point = cc.buildContractPoints(...sources).find((p) => p.name === 'rest-merge-request');
  check('setup', !!point, 'rest-merge-request contract point not found');

  // 1 control
  const ctl = cc.violationsForRestMergeRequest(draft);
  check('1 control', ctl.some((v) => v.includes('changes_count')), `draft MR not flagged: ${JSON.stringify(ctl)}`);

  // 2 draft on top of the list, merged MR below
  await withFake([draft, base(5)], async (host, log) => {
    const r = await point.run(host, 't', 'g/p');
    check('2 pass', r.violations.length === 0, `expected clean, got ${JSON.stringify(r.violations)}`);
    check('2 picked merged', r.evidence && r.evidence.single && r.evidence.single.iid === 5, `picked ${JSON.stringify(r.evidence && r.evidence.single && r.evidence.single.iid)}`);
    check('2 draft never fetched', !log.some((u) => /merge_requests\/9(\?|$)/.test(u)), `draft was fetched: ${log.join(' ')}`);
  });

  // 3 changes_count stays required on the merged MR
  await withFake([draft, base(5, { changes_count: null })], async (host) => {
    const r = await point.run(host, 't', 'g/p');
    check('3 required', r.violations.some((v) => v.includes('changes_count')), `not flagged: ${JSON.stringify(r.violations)}`);
  });

  // 4 no SKIP path
  await withFake([draft], async (host) => {
    const r = await point.run(host, 't', 'g/p');
    check('4 fail', r.violations.length === 1 && r.violations[0].includes('FAILED') && !r.violations[0].includes('SKIPPED'), `got ${JSON.stringify(r.violations)}`);
  });

  // 5 an empty-diff MERGED MR on top: skipped, the normal merged one is picked
  await withFake([emptyMerged(8), emptyMerged(7), base(5)], async (host) => {
    const r = await point.run(host, 't', 'g/p');
    check('5 pass', r.violations.length === 0, `expected clean, got ${JSON.stringify(r.violations)}`);
    check('5 picked normal', r.evidence && r.evidence.single && r.evidence.single.iid === 5, `picked ${JSON.stringify(r.evidence && r.evidence.single && r.evidence.single.iid)}`);
  });

  // 6 every candidate empty: FAILED naming the empty diff, never a SKIP
  await withFake([emptyMerged(8), emptyMerged(7)], async (host) => {
    const r = await point.run(host, 't', 'g/p');
    check('6 fail', r.violations.length === 1 && r.violations[0].includes('FAILED') && r.violations[0].includes('non-empty diff') && !r.violations[0].includes('SKIPPED'), `got ${JSON.stringify(r.violations)}`);
  });

  // 7 a NON-empty merged MR whose changes_count is null is still flagged (picking by non-null would hide this)
  await withFake([base(5, { changes_count: null }), base(4)], async (host) => {
    const r = await point.run(host, 't', 'g/p');
    check('7 flagged', r.violations.some((v) => v.includes('changes_count')), `not flagged: ${JSON.stringify(r.violations)}`);
    check('7 picked first', r.evidence && r.evidence.single && r.evidence.single.iid === 5, `picked ${JSON.stringify(r.evidence && r.evidence.single && r.evidence.single.iid)}`);
  });

  if (failures.length > 0) {
    failures.forEach((f) => console.log(`FAIL [${f}`.replace(/: /, '] ')));
    process.exitCode = 1;
    return;
  }
  g.reached();
  console.log('OK: contract-check-mr-discovery (empty Draft MR skipped, merged MR picked, changes_count still required, no SKIP path)');
})();
JS
