#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the baseline "look accepted" merge-gate leg and its recording tool (Task #1265, part of Issue #1263):
# tools/lib/look-accepted.cjs (the leg, evaluated through tools/lib/merge-gate.cjs by both mr_merge and
# mr_merge_checks) and tools/mr-look-accept.cjs.
#
# The defect it pins: a changed baseline was self-approving; a role committed what the CI artifact proposed and the
# pipeline went green. The reproduction (case 2) merges on the code without the leg:
#   MCP_TOOLS_DIR=<tooling/mcp-gitlab/tools of the pre-change tree> sh tests/mcp-gitlab-look-accepted.test.sh
#
# Deliberately at the repository ROOT, outside every vendored layer; runs against the WORKING TREE copy of
# tooling/mcp-gitlab/ unless MCP_TOOLS_DIR points elsewhere. Picked up by the tests-core CI job through the
# tests/mcp-gitlab-*.test.sh glob line of scripts/ci-test-groups/core.list. Self-contained: an in-process stub HTTP GitLab
# on loopback, a throwaway PAT file in a scratch directory, no network, no real token. Needs node.
#
# Cases:
#   1. A project without stack/ui (no instructions file, and one whose layers line omits it): a baseline change with no
#      record merges; the leg is not-applicable and neither the notes nor the MR diff were read.
#   2. stack/ui, baseline change, no record: mr_merge refuses under "baseline-look-accepted" naming the path and what to
#      do (the board, mr_look_accept); nothing merged; mr_merge_checks fails the leg with the same rule and text.
#   3. A record by another identity, and a malformed record (short sha) by the Architect, are ignored: refused.
#   4. A valid record, then a later commit touching a baseline: refused as stale, naming that commit.
#   5. A valid record, then a later commit touching only other files: passes and merges. A record of the head itself passes.
#   6. No baseline change (only other files in the diff): not-applicable, merges, no notes read.
#   7. A rename out of a baseline path counts as a baseline change (old path), and as a stale-making commit.
#   8. A merge of the target into the source branch after the record does not make it stale, unless a baseline path of the
#      merge differs from both parents (a conflict resolution); a merge that brings a baseline change the target does
#      not hold does. A record naming no commit of the MR is stale.
#   9. An unreadable layer line, notes list, commits list, diff or merge-commit comparison refuses (mr_merge) and fails the leg (mr_merge_checks); a config
#      without roles.architect.username fails it too.
#  10. mr_look_accept: posts one note naming the head sha it read (a given sha is not an input), returns note id and sha,
#      answers a POST without a note id with the `note` refusal, refuses a merged MR naming its state before any write; the posted record lets the merge through.
#  11. mr_look_accept is Architect-only: no other role may call it.
#  12. A non-baseline path under design/ is not a baseline; any file name under design/baselines/ is.
#
# Usage: sh tests/mcp-gitlab-look-accepted.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed case and exits non-zero.
#
# Docs facts checked here (docs/mcp, docs/ui, docs/tooling):
#   MCP-LOOK-1 — mr_look_accept is Architect-only, reads the MR first, names the head sha it read
#   MCP-LOOK-2 — a record is a fenced kekrop-look-accepted/1 block; a malformed one or one by another identity is ignored
#   MCP-LOOK-3 — a baseline change is an added, modified, deleted or renamed baseline file
#   MCP-LOOK-4 — with stack/ui, a baseline change merges only with a valid, current record
#   MCP-LOOK-5 — a record is stale when a later commit of the MR changes a baseline file
#   MCP-LOOK-6 — the refusal names baseline-look-accepted, the paths and what to do, in both tools
#   MCP-LOOK-7 — without stack/ui nothing changes and no extra read is made
#   MCP-LOOK-9 — an unreadable input refuses the merge and fails the check
#   UI-SCB-4 — a merge request that changes a baseline merges only with the Architect's look-accepted record
#   TOOL-MCPENF-5 — mr_merge checks every leg in one call, the look-accepted leg among them
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="${MCP_TOOLS_DIR:-$REPO_ROOT/tooling/mcp-gitlab/tools}"

[ -f "$TOOLS_DIR/mr-merge.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-merge.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-look-accepted.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const mrMerge = require(path.join(toolsDir, 'mr-merge.cjs'));
const mrMergeChecks = require(path.join(toolsDir, 'mr-merge-checks.cjs'));
const policy = require(path.join(toolsDir, '..', 'policy.cjs'));
const ctxLib = require(path.join(toolsDir, '..', 'context.cjs'));
let mrLookAccept = null;
try { mrLookAccept = require(path.join(toolsDir, 'mr-look-accept.cjs')); } catch (e) { mrLookAccept = null; }

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-do-not-use-1234567890\n', 'utf8');

let failCount = 0;
const failures = [];
function assertTrue(label, cond, detail) {
  if (!cond) {
    failCount += 1;
    failures.push('FAIL [' + label + ']: ' + (detail || 'assertion failed'));
  }
}

const PROJECT_ID = 1;
const MR_IID = 1;
const ARCHITECT = 'arch-user';
const sha = (n) => String(n).repeat(40).slice(0, 40);
const C1 = sha(1);
const C2 = sha(2);
const C3 = sha(3);
const HEAD = sha(4);
const HEAD_ID = 100;
const BASELINE = 'src/widget/design/baselines/default.png';
const BASELINE_B = 'src/other/design/baselines/hover.png';

// ---- mutable fake state, reset by reset() before every case ----------------
let layersText; // text of .claude/instructions.yml at the default branch, or null for a 404
let mrDiffs; // the MR's changed files
let notes;
let commits; // newest first, as the host answers
let commitDiffs; // commit id -> [{old_path, new_path}]
let notHeld; // parent ids the target does not hold
let failList; // 'notes' | 'commits' | 'diff' | 'commit-diff' | 'compare' | 'layer' | null
let compareDiffs; // 'from>to' -> the files the comparison of the two lists
let noIdOnPost;
let notesReads;
let diffsReads;
let mergeCalls;
let postedNotes;
let mrState;
let nextNoteId;

const LAYERS_UI = '# layers: core, stack/docs, stack/ui\nversion: 1\n';

function reset() {
  layersText = LAYERS_UI;
  mrDiffs = [{ old_path: BASELINE, new_path: BASELINE }];
  notes = [];
  commits = [commit(HEAD, [C2]), commit(C2, [C1]), commit(C1, ['base'])];
  commitDiffs = {};
  notHeld = new Set();
  failList = null;
  compareDiffs = {};
  noIdOnPost = false;
  notesReads = 0;
  diffsReads = 0;
  mergeCalls = 0;
  postedNotes = [];
  nextNoteId = 900;
  mrState = {
    id: MR_IID, iid: MR_IID, title: 'Add the thing', description: 'Nothing to see here.', state: 'opened', draft: false,
    source_branch: 'task/1265-probe', target_branch: 'main', labels: ['review::approved'], sha: HEAD,
    blocking_discussions_resolved: true, web_url: 'http://127.0.0.1/mr/' + MR_IID, changes_count: '1',
    diff_refs: { base_sha: 'base', head_sha: HEAD, start_sha: 'start' },
  };
  ctxLib.getProjectConfig().roles = { architect: { username: ARCHITECT } };
}
function commit(id, parents) {
  return { id, short_id: id.slice(0, 8), title: 'A clean commit', message: 'A clean commit', parent_ids: parents };
}
function note(id, username, body, extra) {
  return Object.assign({ id, body, system: false, author: { username } }, extra || {});
}
function record(shaValue) {
  return 'Look accepted.\n\n```kekrop-look-accepted/1\n' + JSON.stringify({ sha: shaValue }) + '\n```';
}
function setDiffs(list) {
  mrDiffs = list;
  mrState.changes_count = String(list.length);
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const text = Buffer.concat(chunks).toString('utf8');
    let parsed = {};
    try { parsed = text ? JSON.parse(text) : {}; } catch (e) { parsed = {}; }
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const p = decodeURIComponent(urlObj.pathname);
    const method = req.method;
    const root = '/api/v4/projects/' + PROJECT_ID;
    const mrBase = root + '/merge_requests/' + MR_IID;
    function json(status, obj, headers) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers));
      res.end(JSON.stringify(obj));
    }
    const page = { 'X-Next-Page': '' };

    if (p === root + '/repository/files/.claude/instructions.yml/raw' && method === 'GET') {
      if (failList === 'layer') return json(500, { message: 'stub: layer read failure' });
      if (layersText === null) return json(404, { message: '404 File Not Found' });
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(layersText);
    }
    if (p === root + '/repository/branches/main' && method === 'GET') return json(200, { name: 'main', commit: { id: 'f'.repeat(40) } });
    if (p === root + '/repository/compare' && method === 'GET') {
      const from = urlObj.searchParams.get('from');
      const to = urlObj.searchParams.get('to');
      // The held-by-target question is asked from the target branch; the conflict-resolution question from a parent.
      if (failList === 'compare' && from === 'main' && to !== 'f'.repeat(40)) return json(500, { message: 'stub: compare failure' });
      return json(200, { commits: notHeld.has(to) ? [{ id: to }] : [], diffs: compareDiffs[from + '>' + to] || [] });
    }
    const diffMatch = p.match(new RegExp('^' + root + '/repository/commits/([0-9a-f]+)/diff$'));
    if (diffMatch && method === 'GET') {
      if (failList === 'commit-diff') return json(500, { message: 'stub: commit diff failure' });
      return json(200, commitDiffs[diffMatch[1]] || [], page);
    }

    if (p === mrBase && method === 'GET') {
      return json(200, Object.assign({}, mrState, {
        head_pipeline: { id: HEAD_ID, status: 'success', sha: mrState.sha, source: 'merge_request_event', web_url: 'http://127.0.0.1/pipeline/' + HEAD_ID },
      }));
    }
    if (p === mrBase + '/diffs' && method === 'GET') {
      diffsReads += 1;
      if (failList === 'diff') return json(500, { message: 'stub: diffs failure' });
      return json(200, mrDiffs, page);
    }
    if (p === mrBase + '/notes' && method === 'GET') {
      notesReads += 1;
      if (failList === 'notes') return json(500, { message: 'stub: notes failure' });
      return json(200, notes, page);
    }
    if (p === mrBase + '/notes' && method === 'POST') {
      if (noIdOnPost) return json(201, {});
      const created = note(nextNoteId, ARCHITECT, parsed.body);
      nextNoteId += 1;
      notes.push(created);
      postedNotes.push(created);
      return json(201, created);
    }
    const noteMatch = p.match(new RegExp('^' + mrBase + '/notes/(\\d+)$'));
    if (noteMatch && method === 'GET') {
      const found = notes.find((n) => n.id === Number(noteMatch[1]));
      return found ? json(200, found) : json(404, { message: 'no note' });
    }
    if (p === mrBase + '/discussions' && method === 'GET') return json(200, [], page);
    if (p === mrBase + '/commits' && method === 'GET') {
      if (failList === 'commits') return json(500, { message: 'stub: commits failure' });
      return json(200, commits, page);
    }
    if (p === mrBase + '/merge' && method === 'PUT') {
      mergeCalls += 1;
      mrState.state = 'merged';
      return json(200, Object.assign({}, mrState, { merge_commit_sha: 'merged-' + parsed.sha, force_remove_source_branch: true }));
    }
    if (p === root + '/pipelines' && method === 'GET') return json(200, [], page);
    if (p === '/api/graphql') return json(200, { data: { project: { mergeRequest: { mergeabilityChecks: [] } } } });

    json(404, { message: 'not found in stub: ' + method + ' ' + p });
  });
});

function text(res) {
  return res.content[0].text;
}
async function checks() {
  const res = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  if (res.isError) throw new Error('mr_merge_checks errored: ' + text(res));
  return JSON.parse(text(res));
}
function legOf(report) {
  return report.legs.find((l) => l.leg === 'baseline-look-accepted');
}
async function merge() {
  return mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
}
function refusedByLeg(res) {
  return res.isError === true && /\(baseline-look-accepted\)/.test(text(res));
}

async function main() {
  const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  const configPath = path.join(workDir, 'config.json');
  fs.writeFileSync(configPath, JSON.stringify({
    schema: 'kekrop-mcp-gitlab-config/1', host: 'http://example.invalid', projectPath: 'group/project', projectId: PROJECT_ID,
    defaultBranch: 'main', labels: { repo: 'repo::example' }, roles: { architect: { username: ARCHITECT, patFile: 'a.pat' } },
  }), 'utf8');
  process.env.MCP_GITLAB_PROJECT_CONFIG = configPath;
  ctxLib.loadAndCacheProjectConfig();

  // ===== Case 1: without stack/ui nothing changes (MCP-LOOK-7) ===============
  for (const variant of [null, '# layers: core, stack/docs\n']) {
    reset();
    layersText = variant;
    const rep1 = await checks();
    const leg1 = legOf(rep1);
    assertTrue('no-ui-leg-not-applicable', leg1 && leg1.status === 'not-applicable', JSON.stringify(leg1));
    assertTrue('no-ui-no-fail', rep1.legs.every((l) => l.status !== 'fail'), JSON.stringify(rep1.legs.filter((l) => l.status === 'fail')));
    const r1 = await merge();
    assertTrue('no-ui-merges', r1.isError === false && mergeCalls === 1, JSON.stringify(r1));
    assertTrue('no-ui-no-extra-reads', notesReads === 0 && diffsReads === 0, 'notes reads ' + notesReads + ', diff reads ' + diffsReads);
  }

  // ===== Case 2: the reproduction (MCP-LOOK-4, MCP-LOOK-6, UI-SCB-4) =========
  reset();
  const r2 = await merge();
  assertTrue('repro-refused', refusedByLeg(r2), 'mr_merge merged a baseline change without a record: ' + JSON.stringify(r2));
  assertTrue('repro-no-merge', mergeCalls === 0, 'merge calls: ' + mergeCalls);
  if (r2.isError) {
    assertTrue('repro-names-path', text(r2).includes(BASELINE), text(r2));
    assertTrue('repro-says-what-to-do', /board/.test(text(r2)) && /mr_look_accept/.test(text(r2)) && /repeat the merge/.test(text(r2)), text(r2));
    assertTrue('repro-says-no-record', /No "look accepted" record exists/.test(text(r2)), text(r2));
  }
  const leg2 = legOf(await checks());
  assertTrue('repro-checks-fail', leg2 && leg2.status === 'fail' && leg2.rule === 'baseline-look-accepted', JSON.stringify(leg2));
  assertTrue('repro-checks-same-text', leg2 && r2.isError && text(r2).includes(leg2.reason), JSON.stringify(leg2));

  // ===== Case 3: records by another identity and malformed ones are ignored ===
  reset();
  notes = [note(1, 'someone-else', record(HEAD)), note(2, ARCHITECT, record('abc123')), note(3, ARCHITECT, 'Look accepted.\n\n```kekrop-look-accepted/1\n{not json\n```')];
  const r3 = await merge();
  assertTrue('ignored-refused', refusedByLeg(r3) && mergeCalls === 0, JSON.stringify(r3));
  assertTrue('ignored-says-why', r3.isError && /1 by another identity and 2 malformed/.test(text(r3)), text(r3));
  const leg3 = legOf(await checks());
  assertTrue('ignored-checks-fail', leg3 && leg3.status === 'fail', JSON.stringify(leg3));
  // A system note quoting a record is no record either.
  reset();
  notes = [note(1, ARCHITECT, record(HEAD), { system: true })];
  assertTrue('system-note-ignored', refusedByLeg(await merge()), 'system note counted');

  // ===== Case 4: a valid record, then a later commit touching a baseline =====
  reset();
  notes = [note(1, ARCHITECT, record(C1))];
  commitDiffs[C2] = [{ old_path: BASELINE_B, new_path: BASELINE_B }];
  const r4 = await merge();
  assertTrue('stale-refused', refusedByLeg(r4) && mergeCalls === 0, JSON.stringify(r4));
  assertTrue('stale-names-commit', r4.isError && text(r4).includes(C2) && text(r4).includes(BASELINE_B) && /stale/.test(text(r4)), text(r4));
  const leg4 = legOf(await checks());
  assertTrue('stale-checks-fail', leg4 && leg4.status === 'fail' && leg4.rule === 'baseline-look-accepted', JSON.stringify(leg4));
  // The Architect records again for the new head: the newer record passes while the older stays stale.
  notes.push(note(2, ARCHITECT, record(HEAD)));
  const r4b = await merge();
  assertTrue('re-recorded-merges', r4b.isError === false && mergeCalls === 1, JSON.stringify(r4b));

  // ===== Case 5: a later commit touching other files only keeps the record ===
  reset();
  notes = [note(1, ARCHITECT, record(C1))];
  commitDiffs[C2] = [{ old_path: 'src/widget/widget.cjs', new_path: 'src/widget/widget.cjs' }, { old_path: 'src/widget/design/widget.json', new_path: 'src/widget/design/widget.json' }];
  commitDiffs[HEAD] = [{ old_path: 'README.md', new_path: 'README.md' }];
  const leg5 = legOf(await checks());
  assertTrue('current-checks-pass', leg5 && leg5.status === 'pass', JSON.stringify(leg5));
  const r5 = await merge();
  assertTrue('current-merges', r5.isError === false && mergeCalls === 1, JSON.stringify(r5));
  // The record of the head itself has nothing after it.
  reset();
  notes = [note(1, ARCHITECT, record(HEAD))];
  const r5b = await merge();
  assertTrue('head-record-merges', r5b.isError === false && mergeCalls === 1, JSON.stringify(r5b));

  // ===== Case 6: no baseline change is not subject to the leg ================
  reset();
  setDiffs([{ old_path: 'src/widget/widget.cjs', new_path: 'src/widget/widget.cjs' }, { old_path: 'src/widget/design/widget.json', new_path: 'src/widget/design/widget.json' }]);
  const rep6 = await checks();
  assertTrue('no-baseline-not-applicable', (legOf(rep6) || {}).status === 'not-applicable', JSON.stringify(legOf(rep6)));
  const r6 = await merge();
  assertTrue('no-baseline-merges', r6.isError === false && mergeCalls === 1 && notesReads === 0, JSON.stringify(r6) + ' notes reads ' + notesReads);

  // ===== Case 7: a rename out of a baseline path (MCP-LOOK-3) ================
  reset();
  setDiffs([{ old_path: BASELINE, new_path: 'src/widget/old/default.png' }]);
  const r7 = await merge();
  assertTrue('rename-counts', refusedByLeg(r7) && text(r7).includes(BASELINE), JSON.stringify(r7));
  reset();
  setDiffs([{ old_path: BASELINE, new_path: BASELINE }, { old_path: 'src/x/a.png', new_path: BASELINE_B }]);
  notes = [note(1, ARCHITECT, record(C1))];
  commitDiffs[C2] = [{ old_path: BASELINE_B, new_path: 'src/x/gone.png' }];
  const r7b = await merge();
  assertTrue('rename-makes-stale', refusedByLeg(r7b) && text(r7b).includes(C2), JSON.stringify(r7b));
  assertTrue('rename-lists-every-path', text(r7b).includes(BASELINE) && text(r7b).includes(BASELINE_B), text(r7b));

  // ===== Case 8: merges of the target, and a record naming no commit ==========
  reset();
  const M = sha(5);
  commits = [commit(M, [C2, 'targetside']), commit(C2, [C1]), commit(C1, ['base'])];
  mrState.sha = M;
  mrState.diff_refs.head_sha = M;
  notes = [note(1, ARCHITECT, record(C1))];
  // What the target brought in carries a baseline change of another MR, but it is held by the target.
  commitDiffs[M] = [{ old_path: BASELINE_B, new_path: BASELINE_B }];
  const r8 = await merge();
  assertTrue('target-merge-keeps-record', r8.isError === false && mergeCalls === 1, JSON.stringify(r8));
  // A conflict resolution inside the same target merge (the result differs from the target-side parent too) counts,
  // and only for the path that differs from both parents.
  reset();
  commits = [commit(M, [C2, 'targetside']), commit(C2, [C1]), commit(C1, ['base'])];
  mrState.sha = M;
  mrState.diff_refs.head_sha = M;
  notes = [note(1, ARCHITECT, record(C1))];
  commitDiffs[M] = [{ old_path: BASELINE_B, new_path: BASELINE_B }, { old_path: BASELINE, new_path: BASELINE }];
  compareDiffs['targetside>' + M] = [{ old_path: BASELINE_B, new_path: BASELINE_B }];
  const r8r = await merge();
  assertTrue('conflict-resolution-stale', refusedByLeg(r8r) && text(r8r).includes(M) && mergeCalls === 0, JSON.stringify(r8r));
  assertTrue('conflict-resolution-names-differing-path', r8r.isError && (text(r8r).includes('changes baseline file(s) ' + BASELINE_B + ';') || text(r8r).includes('changes baseline file(s) ' + BASELINE_B + '.')), text(r8r));
  reset();
  commits = [commit(M, [C2, 'sidebranch']), commit(C2, [C1]), commit(C1, ['base'])];
  mrState.sha = M;
  mrState.diff_refs.head_sha = M;
  notes = [note(1, ARCHITECT, record(C1))];
  notHeld.add('sidebranch');
  commitDiffs[M] = [{ old_path: BASELINE_B, new_path: BASELINE_B }];
  const r8b = await merge();
  assertTrue('foreign-merge-makes-stale', refusedByLeg(r8b) && text(r8b).includes(M), JSON.stringify(r8b));
  reset();
  notes = [note(1, ARCHITECT, record(sha(9)))];
  const r8c = await merge();
  assertTrue('unknown-sha-stale', refusedByLeg(r8c) && /no commit of this MR/.test(text(r8c)), JSON.stringify(r8c));

  // ===== Case 9: an unreadable input refuses (MCP-LOOK-9) =====================
  for (const [what, needle] of [['notes', 'notes'], ['commits', 'commits'], ['diff', 'changed files'], ['commit-diff', 'commit']]) {
    reset();
    notes = [note(1, ARCHITECT, record(C1))];
    commitDiffs[C2] = [];
    failList = what;
    const r9 = await merge();
    assertTrue('unread-' + what + '-refused', refusedByLeg(r9) && mergeCalls === 0 && text(r9).includes(needle), JSON.stringify(r9));
    const leg9 = legOf(await checks());
    assertTrue('unread-' + what + '-checks-fail', leg9 && leg9.status === 'fail' && leg9.rule === 'baseline-look-accepted', JSON.stringify(leg9));
  }
  // The layer read itself failing refuses in any project (MCP-LOOK-7), and so does the comparison of a merge commit.
  for (const variant of [LAYERS_UI, null]) {
    reset();
    layersText = variant;
    failList = 'layer';
    const r9l = await merge();
    assertTrue('unread-layer-refused', refusedByLeg(r9l) && mergeCalls === 0 && /stack\/ui/.test(text(r9l)), JSON.stringify(r9l));
    const leg9l = legOf(await checks());
    assertTrue('unread-layer-checks-fail', leg9l && leg9l.status === 'fail' && leg9l.rule === 'baseline-look-accepted', JSON.stringify(leg9l));
  }
  reset();
  commits = [commit(sha(5), [C2, 'targetside']), commit(C2, [C1]), commit(C1, ['base'])];
  mrState.sha = sha(5);
  mrState.diff_refs.head_sha = sha(5);
  notes = [note(1, ARCHITECT, record(C1))];
  failList = 'compare';
  const r9c = await merge();
  assertTrue('unread-compare-refused', refusedByLeg(r9c) && mergeCalls === 0 && text(r9c).includes(sha(5)), JSON.stringify(r9c));
  const leg9c = legOf(await checks());
  assertTrue('unread-compare-checks-fail', leg9c && leg9c.status === 'fail' && leg9c.rule === 'baseline-look-accepted', JSON.stringify(leg9c));
  reset();
  ctxLib.getProjectConfig().roles = {};
  const r9b = await merge();
  assertTrue('no-architect-config-refused', refusedByLeg(r9b) && /roles\.architect\.username/.test(text(r9b)) && mergeCalls === 0, JSON.stringify(r9b));
  reset();
  layersText = null;
  ctxLib.getProjectConfig().roles = {};
  assertTrue('no-architect-config-without-ui-merges', (await merge()).isError === false, 'a project without stack/ui needs no architect username');

  // ===== Case 10: mr_look_accept (MCP-LOOK-1, MCP-LOOK-2) =====================
  assertTrue('tool-exists', mrLookAccept !== null && mrLookAccept.name === 'mr_look_accept', 'tools/mr-look-accept.cjs is missing');
  if (mrLookAccept !== null) {
    reset();
    const a10 = await mrLookAccept.handler({ mrIid: MR_IID, sha: sha(7) });
    assertTrue('accept-ok', a10.isError === false, JSON.stringify(a10));
    const out10 = a10.isError === false ? JSON.parse(text(a10)) : {};
    assertTrue('accept-returns-id-and-sha', out10.noteId === 900 && out10.sha === HEAD, JSON.stringify(out10));
    assertTrue('accept-one-note-with-block', postedNotes.length === 1 && postedNotes[0].body.includes('```kekrop-look-accepted/1\n{"sha":"' + HEAD + '"}\n```'), JSON.stringify(postedNotes));
    assertTrue('accept-ignores-given-sha', !postedNotes[0].body.includes(sha(7)), postedNotes[0].body);
    // The record the tool posted satisfies the gate, end to end.
    const r10 = await merge();
    assertTrue('accept-then-merge', r10.isError === false && mergeCalls === 1, JSON.stringify(r10));

    reset();
    mrState.state = 'merged';
    const a10b = await mrLookAccept.handler({ mrIid: MR_IID });
    assertTrue('accept-merged-refused', a10b.isError === true && /merged/.test(text(a10b)) && postedNotes.length === 0, JSON.stringify(a10b));
    mrState.state = 'closed';
    const a10c = await mrLookAccept.handler({ mrIid: MR_IID });
    assertTrue('accept-closed-refused', a10c.isError === true && /closed/.test(text(a10c)) && postedNotes.length === 0, JSON.stringify(a10c));
    reset();
    noIdOnPost = true;
    const a10e = await mrLookAccept.handler({ mrIid: MR_IID });
    assertTrue('accept-no-id-named-refusal', a10e.isError === true && /refused \(note\)/.test(text(a10e)) && /without a note id/.test(text(a10e)), JSON.stringify(a10e));
    assertTrue('accept-no-id-no-note', postedNotes.length === 0 && notes.length === 0, JSON.stringify(notes));
    reset();
    const a10d = await mrLookAccept.handler({ mrIid: 0 });
    assertTrue('accept-bad-iid-refused', a10d.isError === true && postedNotes.length === 0, JSON.stringify(a10d));
  }

  // ===== Case 11: Architect-only (MCP-LOOK-1) =================================
  for (const role of policy.ROLES.filter((r) => r !== 'architect')) {
    const verdict = policy.checkToolPermission(role, 'mr_look_accept', {}, {});
    assertTrue('architect-only-' + role, verdict.ok === false, JSON.stringify(verdict));
  }
  assertTrue('architect-may', policy.checkToolPermission('architect', 'mr_look_accept', {}, {}).ok === true, 'architect refused');

  // ===== Case 12: what a baseline path is (MCP-LOOK-3) ========================
  let look = null;
  try { look = require(path.join(toolsDir, 'lib', 'look-accepted.cjs')); } catch (e) { look = null; }
  assertTrue('lib-exists', look !== null, 'tools/lib/look-accepted.cjs is missing');
  if (look !== null) {
  assertTrue('path-any-name', look.isBaselinePath('a/b/design/baselines/whatever.name.png') && look.isBaselinePath('design/baselines/x.png'), 'baseline path not recognised');
  assertTrue('path-not-design-file', !look.isBaselinePath('a/design/widget.json') && !look.isBaselinePath('a/design/baselines') && !look.isBaselinePath('a/mydesign/baselines/x.png') && !look.isBaselinePath(''), 'a non-baseline path counted');
  }

  server.close();
  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-look-accepted.test.sh cases passed (no stack/ui: leg not-applicable, no extra read; a baseline ' +
      'change without a record is refused under baseline-look-accepted naming paths and what to do, in both tools; a record ' +
      'by another identity, a malformed one or a system note is ignored; a later commit touching a baseline, a rename or a ' +
      'foreign merge makes the record stale, a later commit touching other files or a merge of the target does not; a record ' +
      'of no commit of the MR is stale; no baseline change is unaffected; an unreadable input refuses; mr_look_accept names ' +
      'the head it read, refuses a merged or closed MR and is Architect-only)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  server.close();
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
