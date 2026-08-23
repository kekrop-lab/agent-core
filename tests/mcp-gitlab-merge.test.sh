#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the mr_merge tool (#256, child of the mcp-gitlab server Issue
# #248): tools/mr-merge.cjs plus the checkClosingKeywordsInCommits addition
# to tools/lib/mr-support.cjs. Same shape and spirit as
# tests/mcp-gitlab-mr.test.sh: deliberately at the repository ROOT, outside
# every vendored layer (core/, tooling/, stack/*) — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Runs
# against the WORKING TREE copy of tooling/mcp-gitlab/, not a vendored one.
# Picked up by the shared mcp-gitlab-test CI job (#250) with no further
# wiring — this Task adds no CI job and edits neither .gitlab-ci.yml nor
# .claude/project_params.md.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP GitLab server is started in-process (Node stdlib `http`, loopback,
# ephemeral port) and a throwaway PAT file is written into a scratch
# directory, exactly like tests/mcp-gitlab-mr.test.sh's own stub.
#
# Cases, per #256's own Oracle line ("one case per leg failing in isolation
# with the right leg named, the all-green case, and specifically a stub
# reporting blocking_discussions_resolved:true while an open thread exists —
# the call must still refuse"):
#   1. args validation: requireQaPassed omitted -> refused, rule "args";
#      nothing fetched from the stub.
#   2. mr-state leg: MR already merged -> refused, rule "mr-state".
#   3. pipeline leg: no head_pipeline reported -> refused, rule "pipeline".
#   4. pipeline leg: head_pipeline status "failed" -> refused, rule
#      "pipeline".
#   5. approval leg: missing review::approved -> refused, rule "approval".
#   6. approval leg: requireQaPassed:true, review::approved present but
#      qa::passed missing -> refused, rule "approval".
#   7. unresolved-threads leg, THE LOAD-BEARING CASE: the stub's MR resource
#      reports blocking_discussions_resolved:true while its discussions list
#      has one genuinely unresolved thread — mr_merge must still refuse
#      (rule "unresolved-threads"), because it counts threads and never
#      reads that field at all.
#   8. closing-keyword leg, title: refused, rule "closing-keyword".
#   9. closing-keyword leg, description: refused, rule "closing-keyword".
#  10. closing-keyword leg, a commit message in the range (title/description
#      both clean): refused, rule "closing-keyword" — proves the SECOND
#      channel (commits) is actually scanned, not just title/description.
#  11. sha leg: MR's own "sha" field is a short prefix, not a full
#      40-character sha -> refused, rule "sha".
#  12. Every refusal case above is proven NON-MUTATING: the stub's merge
#      endpoint was never called and the MR's own title/draft/state are
#      unchanged.
#  13. All-green, requireQaPassed:false, MR currently draft: succeeds,
#      un-drafts (title prefix stripped, draft flips to false) INSIDE the
#      same call, then merges (stub's merge endpoint called exactly once
#      with the full sha).
#  14. All-green, requireQaPassed:true, both review::approved and
#      qa::passed present, MR already non-draft: succeeds, merges, and
#      reports undrafted:false (nothing to un-draft).
#
# Usage: sh tests/mcp-gitlab-merge.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
TOOLS_DIR="$MCP_DIR/tools"

[ -f "$TOOLS_DIR/mr-merge.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-merge.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/lib/mr-support.cjs" ] || { echo "ERROR: shared lib not found at $TOOLS_DIR/lib/mr-support.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/lib/closing-keywords.cjs" ] || { echo "ERROR: shared lib not found at $TOOLS_DIR/lib/closing-keywords.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-merge-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Written via a single-quoted heredoc so the shell performs NO expansion at
# all on the Node source below (field-notes.md §3's "a python -c inside
# double quotes lets the shell eat backtick syntax" trap, sidestepped the
# same way every other tests/mcp-gitlab-*.test.sh runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const mrMerge = require(path.join(toolsDir, 'mr-merge.cjs'));

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const TOKEN = 'test-stub-token-do-not-use-1234567890';
// A real policy.cjs ROLES value — mr_merge is Architect-only (#256's own
// header) and, post-#258, resolves role/host/projectId/secretsDir from the
// session's own environment (../context.cjs), never a "tools/call" argument.
const ROLE = 'architect';
fs.writeFileSync(path.join(secretsDir, ROLE + '.pat'), TOKEN + '\n', 'utf8');

let failCount = 0;
const failures = [];

function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}

function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

// ---- stub GitLab server -------------------------------------------------
const PROJECT_ID = 1;
const FULL_SHA = 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2';

const mrs = new Map(); // iid -> mr object
const discussionsByMr = new Map(); // iid -> array of discussion objects
const commitsByMr = new Map(); // iid -> array of commit objects
const mergeCalledByMr = new Map(); // iid -> count of PUT .../merge calls
const putCalledByMr = new Map(); // iid -> count of PUT (content-update) calls

function draftFromTitle(title) {
  return /^draft:|^wip:/i.test(String(title || '').trim());
}

function cleanDiscussion() {
  return {
    id: 'disc-clean',
    individual_note: false,
    notes: [{ id: 1, body: 'looks good', type: 'DiffNote', resolvable: true, resolved: true }],
  };
}

function unresolvedDiscussion() {
  return {
    id: 'disc-open',
    individual_note: false,
    notes: [{ id: 2, body: 'please fix', type: 'DiffNote', resolvable: true, resolved: false }],
  };
}

function baseMr(iid, overrides) {
  const mr = Object.assign(
    {
      id: iid,
      iid,
      title: 'Draft: Add mr_merge tool',
      description: 'Part of the mcp-gitlab merge-gate family.',
      state: 'opened',
      draft: true,
      labels: ['review::approved'],
      head_pipeline: { id: 500 + iid, status: 'success' },
      sha: FULL_SHA,
      // Deliberately misleading everywhere except where a case relies on it
      // being read (never — mr_merge must not read this field at all,
      // field-notes.md §5).
      blocking_discussions_resolved: true,
      web_url: 'http://127.0.0.1/mr/' + iid,
    },
    overrides || {},
  );
  mrs.set(iid, mr);
  discussionsByMr.set(iid, [cleanDiscussion()]);
  commitsByMr.set(iid, [{ id: 'commit-' + iid, short_id: 'c' + iid, title: 'A clean commit', message: 'A clean commit\n\nNo keyword here.' }]);
  mergeCalledByMr.set(iid, 0);
  putCalledByMr.set(iid, 0);
  return mr;
}

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    let parsed = {};
    try {
      parsed = bodyText ? JSON.parse(bodyText) : {};
    } catch (e) {
      parsed = {};
    }
    const urlObj = new URL(req.url, 'http://127.0.0.1');
    const pathname = urlObj.pathname;
    const method = req.method;
    const base = `/api/v4/projects/${PROJECT_ID}/merge_requests`;

    function json(status, obj) {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(obj));
    }

    const mergeMatch = pathname.match(new RegExp('^' + base + '/(\\d+)/merge$'));
    if (mergeMatch && method === 'PUT') {
      const iid = Number(mergeMatch[1]);
      const mr = mrs.get(iid);
      if (!mr) return json(404, { message: 'not found in stub' });
      mergeCalledByMr.set(iid, (mergeCalledByMr.get(iid) || 0) + 1);
      mr.state = 'merged';
      mr.merge_commit_sha = 'merged-' + parsed.sha;
      mr.force_remove_source_branch = true;
      return json(200, mr);
    }

    const discussionsMatch = pathname.match(new RegExp('^' + base + '/(\\d+)/discussions$'));
    if (discussionsMatch && method === 'GET') {
      const iid = Number(discussionsMatch[1]);
      return json(200, discussionsByMr.get(iid) || []);
    }

    const commitsMatch = pathname.match(new RegExp('^' + base + '/(\\d+)/commits$'));
    if (commitsMatch && method === 'GET') {
      const iid = Number(commitsMatch[1]);
      return json(200, commitsByMr.get(iid) || []);
    }

    const mrMatch = pathname.match(new RegExp('^' + base + '/(\\d+)$'));
    if (mrMatch) {
      const iid = Number(mrMatch[1]);
      const mr = mrs.get(iid);
      if (!mr) return json(404, { message: 'not found in stub' });
      if (method === 'GET') return json(200, mr);
      if (method === 'PUT') {
        putCalledByMr.set(iid, (putCalledByMr.get(iid) || 0) + 1);
        if (parsed.title !== undefined) {
          mr.title = parsed.title;
          mr.draft = draftFromTitle(parsed.title);
        }
        return json(200, mr);
      }
    }

    json(404, { message: 'not found in stub: ' + method + ' ' + pathname });
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function main() {
  const port = await listen();
  const host = 'http://127.0.0.1:' + port;
  // Connection facts go through the environment now (../context.cjs), never
  // a "tools/call" argument (#258) — "base" stays an empty object purely so
  // every existing "Object.assign({}, base, {...})" call site below keeps
  // working unchanged.
  process.env.MCP_GITLAB_HOST = host;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;
  const base = {};

  // =====================================================================
  // Case 1: args validation — requireQaPassed omitted entirely.
  // =====================================================================
  const argsRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 1 }));
  assertTrue('args-refused', argsRes.isError === true, JSON.stringify(argsRes));
  assertTrue('args-names-rule', /\(args\)/.test(argsRes.content[0].text), argsRes.content[0].text);

  // =====================================================================
  // Case 2: mr-state leg — MR already merged.
  // =====================================================================
  baseMr(2, { state: 'merged' });
  const stateRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 2, requireQaPassed: false }));
  assertTrue('mr-state-refused', stateRes.isError === true, JSON.stringify(stateRes));
  assertTrue('mr-state-names-rule', /\(mr-state\)/.test(stateRes.content[0].text), stateRes.content[0].text);

  // =====================================================================
  // Case 3: pipeline leg — no head_pipeline at all.
  // =====================================================================
  baseMr(3, { head_pipeline: null });
  const noPipelineRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 3, requireQaPassed: false }));
  assertTrue('pipeline-missing-refused', noPipelineRes.isError === true, JSON.stringify(noPipelineRes));
  assertTrue('pipeline-missing-names-rule', /\(pipeline\)/.test(noPipelineRes.content[0].text), noPipelineRes.content[0].text);

  // =====================================================================
  // Case 4: pipeline leg — head_pipeline status "failed".
  // =====================================================================
  baseMr(4, { head_pipeline: { id: 504, status: 'failed' } });
  const failedPipelineRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 4, requireQaPassed: false }));
  assertTrue('pipeline-failed-refused', failedPipelineRes.isError === true, JSON.stringify(failedPipelineRes));
  assertTrue('pipeline-failed-names-rule', /\(pipeline\)/.test(failedPipelineRes.content[0].text), failedPipelineRes.content[0].text);

  // =====================================================================
  // Case 5: approval leg — review::approved missing.
  // =====================================================================
  baseMr(5, { labels: [] });
  const noApprovalRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 5, requireQaPassed: false }));
  assertTrue('approval-missing-refused', noApprovalRes.isError === true, JSON.stringify(noApprovalRes));
  assertTrue('approval-missing-names-rule', /\(approval\)/.test(noApprovalRes.content[0].text), noApprovalRes.content[0].text);

  // =====================================================================
  // Case 6: approval leg — requireQaPassed:true, qa::passed missing.
  // =====================================================================
  baseMr(6, { labels: ['review::approved'] });
  const noQaRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 6, requireQaPassed: true }));
  assertTrue('approval-qa-missing-refused', noQaRes.isError === true, JSON.stringify(noQaRes));
  assertTrue('approval-qa-missing-names-rule', /\(approval\)/.test(noQaRes.content[0].text), noQaRes.content[0].text);
  assertTrue('approval-qa-missing-names-qa-label', /qa::passed/.test(noQaRes.content[0].text), noQaRes.content[0].text);

  // =====================================================================
  // Case 7 — THE LOAD-BEARING CASE: blocking_discussions_resolved:true on
  // the MR resource itself, while the discussions list has one genuinely
  // unresolved thread. mr_merge must still refuse.
  // =====================================================================
  baseMr(7);
  discussionsByMr.set(7, [cleanDiscussion(), unresolvedDiscussion()]);
  assertTrue(
    'unresolved-setup-still-misleading',
    mrs.get(7).blocking_discussions_resolved === true,
    'test setup drifted: the stub MR must still report blocking_discussions_resolved:true',
  );
  const unresolvedRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 7, requireQaPassed: false }));
  assertTrue('unresolved-refused', unresolvedRes.isError === true, JSON.stringify(unresolvedRes));
  assertTrue(
    'unresolved-names-rule',
    /\(unresolved-threads\)/.test(unresolvedRes.content[0].text),
    unresolvedRes.content[0].text,
  );

  // =====================================================================
  // Case 8: closing-keyword leg — title.
  // =====================================================================
  baseMr(8, { title: 'Draft: Closes #99 add mr_merge' });
  const titleKeywordRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 8, requireQaPassed: false }));
  assertTrue('closing-title-refused', titleKeywordRes.isError === true, JSON.stringify(titleKeywordRes));
  assertTrue('closing-title-names-rule', /\(closing-keyword\)/.test(titleKeywordRes.content[0].text), titleKeywordRes.content[0].text);

  // =====================================================================
  // Case 9: closing-keyword leg — description.
  // =====================================================================
  baseMr(9, { description: 'This Fixes #5 as well.' });
  const descKeywordRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 9, requireQaPassed: false }));
  assertTrue('closing-desc-refused', descKeywordRes.isError === true, JSON.stringify(descKeywordRes));
  assertTrue('closing-desc-names-rule', /\(closing-keyword\)/.test(descKeywordRes.content[0].text), descKeywordRes.content[0].text);

  // =====================================================================
  // Case 10: closing-keyword leg — a COMMIT message, title/description both
  // clean. Proves the second channel is genuinely scanned.
  // =====================================================================
  baseMr(10);
  commitsByMr.set(10, [
    { id: 'commit-clean', short_id: 'cclean', title: 'A clean commit', message: 'A clean commit\n\nNo keyword here.' },
    { id: 'commit-bad', short_id: 'cbad', title: 'Resolves #7 oops', message: 'Resolves #7 oops\n\nshould not have been committed' },
  ]);
  const commitKeywordRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 10, requireQaPassed: false }));
  assertTrue('closing-commit-refused', commitKeywordRes.isError === true, JSON.stringify(commitKeywordRes));
  assertTrue('closing-commit-names-rule', /\(closing-keyword\)/.test(commitKeywordRes.content[0].text), commitKeywordRes.content[0].text);
  assertTrue('closing-commit-names-commit', /cbad|commit-bad/.test(commitKeywordRes.content[0].text), commitKeywordRes.content[0].text);

  // =====================================================================
  // Case 11: sha leg — short prefix, not a full 40-character sha.
  // =====================================================================
  baseMr(11, { sha: 'a1b2c3d' });
  const badShaRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 11, requireQaPassed: false }));
  assertTrue('sha-refused', badShaRes.isError === true, JSON.stringify(badShaRes));
  assertTrue('sha-names-rule', /\(sha\)/.test(badShaRes.content[0].text), badShaRes.content[0].text);

  // =====================================================================
  // Case 12: every refusal above is non-mutating — merge never called, and
  // no content-update PUT ever landed either (un-drafting only happens
  // after every leg already passed).
  // =====================================================================
  for (const iid of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) {
    assertTrue('non-mutating-merge-' + iid, (mergeCalledByMr.get(iid) || 0) === 0, 'merge endpoint was called for a refused mrIid=' + iid);
    assertTrue('non-mutating-put-' + iid, (putCalledByMr.get(iid) || 0) === 0, 'content-update PUT was called for a refused mrIid=' + iid);
  }

  // =====================================================================
  // Case 13: all-green, requireQaPassed:false, MR currently draft — succeeds,
  // un-drafts INSIDE the call, then merges.
  // =====================================================================
  baseMr(13);
  assertTrue('green-setup-draft', mrs.get(13).draft === true, 'test setup: MR 13 must start as draft');
  const greenRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 13, requireQaPassed: false }));
  assertTrue('green-ok', greenRes.isError === false, JSON.stringify(greenRes));
  assertTrue('green-undrafted-true', /undrafted: true/.test(greenRes.content[0].text), greenRes.content[0].text);
  assertTrue('green-merge-called-once', mergeCalledByMr.get(13) === 1, 'merge endpoint call count: ' + mergeCalledByMr.get(13));
  assertTrue('green-mr-title-stripped', !/^draft:/i.test(mrs.get(13).title), 'stub title after merge: ' + mrs.get(13).title);
  assertTrue('green-mr-state-merged', mrs.get(13).state === 'merged', 'stub state after merge: ' + mrs.get(13).state);

  // =====================================================================
  // Case 14: all-green, requireQaPassed:true, both labels present, MR
  // already non-draft — succeeds, reports undrafted:false.
  // =====================================================================
  baseMr(14, { draft: false, title: 'Add mr_merge tool', labels: ['review::approved', 'qa::passed'] });
  const greenQaRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 14, requireQaPassed: true }));
  assertTrue('green-qa-ok', greenQaRes.isError === false, JSON.stringify(greenQaRes));
  assertTrue('green-qa-undrafted-false', /undrafted: false/.test(greenQaRes.content[0].text), greenQaRes.content[0].text);
  assertTrue('green-qa-merge-called-once', mergeCalledByMr.get(14) === 1, 'merge endpoint call count: ' + mergeCalledByMr.get(14));
  // No content-update PUT should have fired either, since there was nothing
  // to un-draft.
  assertTrue('green-qa-no-content-put', (putCalledByMr.get(14) || 0) === 0, 'content-update PUT fired for an already non-draft MR');

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    'OK: all mcp-gitlab-merge.test.sh cases passed (args validation, mr-state/pipeline/approval(+qa)/' +
      'unresolved-threads(counted, not blocking_discussions_resolved)/closing-keyword(title+description+commit)/sha ' +
      'legs each refuse in isolation and are non-mutating, all-green draft-then-merge with un-drafting inside the ' +
      'call, all-green already-non-draft with qa::passed required)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
