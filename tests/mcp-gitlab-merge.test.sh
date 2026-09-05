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
# Also covers #313's re-vendor exemption: the approval leg (review::approved
# or review::not-applicable, and qa::passed when requireQaPassed is true) is
# skipped ONLY when the MR's source_branch matches policy.cjs's
# DEFAULT_REVENDOR_BRANCH_PATTERN — every other leg, including pipeline and
# unresolved-threads, still applies to a re-vendor MR, and a non-re-vendor
# branch (task/* or chore/release-v*) is NOT exempt and still refuses on the
# approval leg (#516 changed this leg's own refusal message to name BOTH
# labels it accepts; cases 18/19 assert the CURRENT text, not "unchanged").
# Rework r1 (review finding on
# !347) added the anchoring regression guard, cases 21-23: a branch name
# that merely embeds the pattern as a SUBSTRING — never anchored at both
# ends — must still refuse. Verified the hard way: temporarily un-anchoring
# the pattern inside mr-merge.cjs (dropping ^ and $, exactly the Reviewer's
# own mutation) turns cases 21-23 red; restoring the anchors turns the whole
# table green again.
#
# #516 adds review::not-applicable, the Architect-only carve-out
# mr_merge accepts in place of review::approved ONLY after checking the MR's
# own changed paths touch no executable logic (tooling/, core/, stack/,
# bootstrap.sh) — cases 24-26 below. The stub's GET .../repository/compare
# endpoint (added for this) mirrors the shape branch_compare's own tests
# already exercise: {commits: [...], diffs: [{old_path, new_path, ...}]}.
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
#  15. Re-vendor exemption: source_branch "chore/agent-core-v2.0.2", NO
#      review::approved label, green pipeline, no threads -> merges.
#  16. Re-vendor exemption, same branch, RED pipeline -> still refused, rule
#      "pipeline" (the exemption never reaches the pipeline leg).
#  17. Re-vendor exemption, same branch, an unresolved thread -> still
#      refused, rule "unresolved-threads".
#  18. NOT exempt: source_branch "task/999-whatever", no review::approved ->
#      still refused, rule "approval", with the UNCHANGED message.
#  19. NOT exempt: source_branch "chore/release-v9.9.9", no review::approved
#      -> still refused, rule "approval" (the release branch is never
#      exempt).
#  20. Re-vendor exemption, requireQaPassed:true, no qa::passed label
#      either -> merges (the qa leg is exempt too, not just review::approved).
#  21. Anchoring regression guard (#313 rework r1): source_branch
#      "task/1-chore/agent-core-v1.0.0" embeds the re-vendor pattern as a
#      SUFFIX but is not itself a re-vendor branch -> still refused, rule
#      "approval". Catches a dropped leading "^".
#  22. Anchoring regression guard: source_branch
#      "chore/agent-core-v1.0.0-evil" embeds the re-vendor pattern as a
#      PREFIX -> still refused, rule "approval". Catches a dropped trailing
#      "$".
#  23. Anchoring regression guard: source_branch "chore/agent-core-v1.0.0"
#      plus a trailing newline -> still refused, rule "approval". A JS "$"
#      without "m" does NOT match before a trailing newline (unlike Perl,
#      verified directly against Node — see the case's own comment), so the
#      correctly-anchored pattern does not match this string at all; an
#      unanchored (substring) version would wrongly match and exempt it.
#
# #516 — review::not-applicable, CHECKED against the diff, never trusted:
#  24. approval leg: review::not-applicable present (review::approved
#      absent), diff touches only a docs/ path -> succeeds, merges (proves
#      the label alone satisfies the approval leg once the diff checks out).
#  25. not-applicable-diff leg: review::not-applicable present, diff touches
#      a tooling/ path -> refused, rule "not-applicable-diff", naming the
#      offending path — proves the label is CHECKED, not taken on trust.
#  26. not-applicable-diff leg: same shape, a core/ path -> also refused,
#      rule "not-applicable-diff" (a second forbidden prefix, not just the
#      one case 25 already covers).
#  27. Every refusal in 25-26 is proven non-mutating, the same way case 12
#      proves it for cases 2-11.
#
# #516 rework r1 — the truncation defense: repository/compare's own diffs
# array is never trusted as exhaustive without cross-checking it against
# the MR's own changes_count first:
#  28. not-applicable-diff leg: diff genuinely clean (a single docs/ path)
#      but changes_count disagrees with the compare response's own
#      diffs.length -> refused, rule "not-applicable-diff" — a mismatch
#      refuses even when every actually-returned path would otherwise pass.
#  29. not-applicable-diff leg: changes_count missing entirely -> refused,
#      rule "not-applicable-diff" — cannot confirm the compare response is
#      not truncated, so it is never trusted regardless of its contents.
#  30. not-applicable-diff leg: changes_count reports GitLab's own overflow
#      shape ("1000+") -> refused, rule "not-applicable-diff" — the one
#      case where GitLab itself admits it stopped counting.
#  31. Every refusal in 28-30 is proven non-mutating, the same way case 12
#      proves it for cases 2-11.
#
# Usage: sh tests/mcp-gitlab-merge.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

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
// #516: iid -> diffs array served by GET .../repository/compare for that
// MR's own diff_refs.base_sha/head_sha pair — only cases 24-26 and 28-30
// (the review::not-applicable leg) ever populate this with anything but
// the clean, empty default baseMr() sets below.
const compareDiffsByMr = new Map();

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
      // A non-re-vendor branch by default (#313's exemption keys off this
      // field) — every case that means to exercise the exemption overrides
      // it explicitly to a chore/agent-core-vX.Y.Z value.
      source_branch: 'task/256-mr-merge',
      labels: ['review::approved'],
      head_pipeline: { id: 500 + iid, status: 'success' },
      sha: FULL_SHA,
      // Deliberately misleading everywhere except where a case relies on it
      // being read (never — mr_merge must not read this field at all).
      blocking_discussions_resolved: true,
      web_url: 'http://127.0.0.1/mr/' + iid,
      // #516: needed only by the review::not-applicable leg (cases 24-26),
      // present on every MR here for uniformity — mr_merge reads it only
      // when that leg is actually exercised.
      diff_refs: { base_sha: 'base-sha-' + iid, head_sha: 'head-sha-' + iid, start_sha: 'start-sha-' + iid },
    },
    overrides || {},
  );
  mrs.set(iid, mr);
  discussionsByMr.set(iid, [cleanDiscussion()]);
  commitsByMr.set(iid, [{ id: 'commit-' + iid, short_id: 'c' + iid, title: 'A clean commit', message: 'A clean commit\n\nNo keyword here.' }]);
  mergeCalledByMr.set(iid, 0);
  putCalledByMr.set(iid, 0);
  compareDiffsByMr.set(iid, []); // clean diff by default — only cases 24-26/28-30 override this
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

    function json(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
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
      // TASK #343: countUnresolvedDiscussions (mr-support.cjs) reads this
      // endpoint through fetchAllPages/restPaginated, which now reads
      // X-Next-Page rather than the response's own length to decide "last
      // page".
      return json(200, discussionsByMr.get(iid) || [], { 'X-Next-Page': '' });
    }

    const commitsMatch = pathname.match(new RegExp('^' + base + '/(\\d+)/commits$'));
    if (commitsMatch && method === 'GET') {
      const iid = Number(commitsMatch[1]);
      // TASK #343: mr-merge.cjs's closing-keyword leg reads this endpoint
      // through fetchAllPages/restPaginated, which now reads X-Next-Page
      // rather than the response's own length to decide "last page".
      return json(200, commitsByMr.get(iid) || [], { 'X-Next-Page': '' });
    }

    // #516: GET .../repository/compare?from=<base_sha>&to=<head_sha> — the
    // review::not-applicable leg's own diff read. Looked up by matching the
    // from/to query pair against each stub MR's own diff_refs, the same way
    // the real mr-merge.cjs finds its own MR's base/head shas before making
    // this call — never by iid, since this endpoint is project-scoped, not
    // MR-scoped, on the real GitLab API either.
    if (pathname === `/api/v4/projects/${PROJECT_ID}/repository/compare` && method === 'GET') {
      const from = urlObj.searchParams.get('from');
      const to = urlObj.searchParams.get('to');
      let matchedIid = null;
      for (const [iid, mr] of mrs.entries()) {
        const refs = mr.diff_refs || {};
        if (refs.base_sha === from && refs.head_sha === to) {
          matchedIid = iid;
          break;
        }
      }
      const diffs = matchedIid !== null ? compareDiffsByMr.get(matchedIid) || [] : [];
      return json(200, { commits: [], diffs });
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

  // =====================================================================
  // Case 15: re-vendor exemption — source_branch matches
  // DEFAULT_REVENDOR_BRANCH_PATTERN, NO review::approved label, green
  // pipeline, no threads: succeeds, merges.
  // =====================================================================
  baseMr(15, { source_branch: 'chore/agent-core-v2.0.2', labels: [], draft: false, title: 'Vendor bump v2.0.2' });
  const revendorGreenRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 15, requireQaPassed: false }));
  assertTrue('revendor-green-ok', revendorGreenRes.isError === false, JSON.stringify(revendorGreenRes));
  assertTrue('revendor-green-merge-called-once', mergeCalledByMr.get(15) === 1, 'merge endpoint call count: ' + mergeCalledByMr.get(15));

  // =====================================================================
  // Case 16: re-vendor exemption, same branch shape, RED pipeline — still
  // refused, rule "pipeline" (the exemption never reaches the pipeline leg).
  // =====================================================================
  baseMr(16, { source_branch: 'chore/agent-core-v2.0.2', labels: [], head_pipeline: { id: 916, status: 'failed' } });
  const revendorRedPipelineRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 16, requireQaPassed: false }));
  assertTrue('revendor-red-pipeline-refused', revendorRedPipelineRes.isError === true, JSON.stringify(revendorRedPipelineRes));
  assertTrue(
    'revendor-red-pipeline-names-rule',
    /\(pipeline\)/.test(revendorRedPipelineRes.content[0].text),
    revendorRedPipelineRes.content[0].text,
  );

  // =====================================================================
  // Case 17: re-vendor exemption, same branch shape, an unresolved thread —
  // still refused, rule "unresolved-threads".
  // =====================================================================
  baseMr(17, { source_branch: 'chore/agent-core-v2.0.2', labels: [] });
  discussionsByMr.set(17, [cleanDiscussion(), unresolvedDiscussion()]);
  const revendorUnresolvedRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 17, requireQaPassed: false }));
  assertTrue('revendor-unresolved-refused', revendorUnresolvedRes.isError === true, JSON.stringify(revendorUnresolvedRes));
  assertTrue(
    'revendor-unresolved-names-rule',
    /\(unresolved-threads\)/.test(revendorUnresolvedRes.content[0].text),
    revendorUnresolvedRes.content[0].text,
  );

  // =====================================================================
  // Case 18: NOT exempt — source_branch "task/999-whatever", neither
  // review::approved nor review::not-applicable — still refused, rule
  // "approval". #516 changed this message to name BOTH labels the leg would
  // accept (it used to name only review::approved) — asserted here as the
  // CURRENT message, not "unchanged" any more.
  // =====================================================================
  baseMr(18, { source_branch: 'task/999-whatever', labels: [] });
  const taskBranchNoApprovalRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 18, requireQaPassed: false }));
  assertTrue('task-branch-approval-refused', taskBranchNoApprovalRes.isError === true, JSON.stringify(taskBranchNoApprovalRes));
  assertTrue(
    'task-branch-approval-names-rule',
    /\(approval\)/.test(taskBranchNoApprovalRes.content[0].text),
    taskBranchNoApprovalRes.content[0].text,
  );
  assertTrue(
    'task-branch-approval-names-both-labels',
    /carries neither "review::approved" nor "review::not-applicable"/.test(taskBranchNoApprovalRes.content[0].text),
    taskBranchNoApprovalRes.content[0].text,
  );

  // =====================================================================
  // Case 19: NOT exempt — source_branch "chore/release-v9.9.9", no
  // review::approved — still refused, rule "approval" (the release branch
  // is never exempt).
  // =====================================================================
  baseMr(19, { source_branch: 'chore/release-v9.9.9', labels: [] });
  const releaseBranchNoApprovalRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 19, requireQaPassed: false }));
  assertTrue('release-branch-approval-refused', releaseBranchNoApprovalRes.isError === true, JSON.stringify(releaseBranchNoApprovalRes));
  assertTrue(
    'release-branch-approval-names-rule',
    /\(approval\)/.test(releaseBranchNoApprovalRes.content[0].text),
    releaseBranchNoApprovalRes.content[0].text,
  );

  // Cases 16-19 above are refusals — proven non-mutating the same way case
  // 12 proves it for cases 2-11.
  for (const iid of [16, 17, 18, 19]) {
    assertTrue('non-mutating-merge-' + iid, (mergeCalledByMr.get(iid) || 0) === 0, 'merge endpoint was called for a refused mrIid=' + iid);
    assertTrue('non-mutating-put-' + iid, (putCalledByMr.get(iid) || 0) === 0, 'content-update PUT was called for a refused mrIid=' + iid);
  }

  // =====================================================================
  // Case 20: re-vendor exemption, requireQaPassed:true, no qa::passed label
  // either — merges (the qa leg is exempt too, not just review::approved).
  // =====================================================================
  baseMr(20, { source_branch: 'chore/agent-core-v2.0.3', labels: [], draft: false, title: 'Vendor bump v2.0.3' });
  const revendorQaExemptRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 20, requireQaPassed: true }));
  assertTrue('revendor-qa-exempt-ok', revendorQaExemptRes.isError === false, JSON.stringify(revendorQaExemptRes));
  assertTrue('revendor-qa-exempt-merge-called-once', mergeCalledByMr.get(20) === 1, 'merge endpoint call count: ' + mergeCalledByMr.get(20));

  // =====================================================================
  // Case 21 (#313 rework r1): anchoring regression guard -- the pattern IS
  // embedded as a SUFFIX of this branch name, but the branch is not itself
  // a re-vendor branch. An unanchored version of the same pattern (missing
  // ^) would wrongly treat this as exempt; still refused, rule "approval".
  // =====================================================================
  baseMr(21, { source_branch: 'task/1-chore/agent-core-v1.0.0', labels: [] });
  const suffixEmbedRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 21, requireQaPassed: false }));
  assertTrue('anchor-suffix-embed-refused', suffixEmbedRes.isError === true, JSON.stringify(suffixEmbedRes));
  assertTrue(
    'anchor-suffix-embed-names-rule',
    /\(approval\)/.test(suffixEmbedRes.content[0].text),
    suffixEmbedRes.content[0].text,
  );

  // =====================================================================
  // Case 22 (#313 rework r1): anchoring regression guard -- the pattern IS
  // embedded as a PREFIX of this branch name. An unanchored version of the
  // same pattern (missing $) would wrongly treat this as exempt; still
  // refused, rule "approval".
  // =====================================================================
  baseMr(22, { source_branch: 'chore/agent-core-v1.0.0-evil', labels: [] });
  const prefixEmbedRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 22, requireQaPassed: false }));
  assertTrue('anchor-prefix-embed-refused', prefixEmbedRes.isError === true, JSON.stringify(prefixEmbedRes));
  assertTrue(
    'anchor-prefix-embed-names-rule',
    /\(approval\)/.test(prefixEmbedRes.content[0].text),
    prefixEmbedRes.content[0].text,
  );

  // =====================================================================
  // Case 23 (#313 rework r1): anchoring regression guard -- a trailing
  // newline after an otherwise-exact match. Verified empirically (Node):
  // UNLIKE Perl, a JS "$" without the "m" flag does NOT match before a
  // trailing newline (confirmed directly: /^foo$/.test("foo" +
  // String.fromCharCode(10)) is false in Node). So the correctly-anchored
  // pattern does NOT match this branch name at all and the approval leg
  // still applies (refused). An unanchored version, being a plain
  // substring test, DOES still find "chore/agent-core-v1.0.0" inside it
  // and would wrongly exempt it (would attempt to merge) -- a real
  // distinguishing case, just not via a trailing-newline exception itself
  // (JS has none), via anchoring vs. substring matching instead.
  // =====================================================================
  baseMr(23, { source_branch: 'chore/agent-core-v1.0.0' + String.fromCharCode(10), labels: [] });
  const trailingNewlineRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 23, requireQaPassed: false }));
  assertTrue('anchor-trailing-newline-refused', trailingNewlineRes.isError === true, JSON.stringify(trailingNewlineRes));
  assertTrue(
    'anchor-trailing-newline-names-rule',
    /\(approval\)/.test(trailingNewlineRes.content[0].text),
    trailingNewlineRes.content[0].text,
  );

  // Cases 21-23 above are refusals -- proven non-mutating the same way case
  // 12 proves it for cases 2-11.
  for (const iid of [21, 22, 23]) {
    assertTrue('non-mutating-merge-' + iid, (mergeCalledByMr.get(iid) || 0) === 0, 'merge endpoint was called for a refused mrIid=' + iid);
    assertTrue('non-mutating-put-' + iid, (putCalledByMr.get(iid) || 0) === 0, 'content-update PUT was called for a refused mrIid=' + iid);
  }

  // =====================================================================
  // #516: review::not-applicable — CHECKED against the diff, never trusted.
  // =====================================================================

  // Case 24: review::not-applicable present (review::approved absent), diff
  // touches only a docs/ path -> succeeds, merges. Proves the label alone
  // satisfies the approval leg once the diff genuinely checks out.
  baseMr(24, { labels: ['review::not-applicable'], changes_count: '1' });
  compareDiffsByMr.set(24, [{ old_path: 'docs/measurement-baseline.md', new_path: 'docs/measurement-baseline.md' }]);
  const notApplicableCleanRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 24, requireQaPassed: false }));
  assertTrue('not-applicable-clean-ok', notApplicableCleanRes.isError === false, JSON.stringify(notApplicableCleanRes));
  assertTrue('not-applicable-clean-merge-called-once', mergeCalledByMr.get(24) === 1, 'merge endpoint call count: ' + mergeCalledByMr.get(24));

  // Case 25: review::not-applicable present, diff touches a tooling/ path ->
  // refused, rule "not-applicable-diff", naming the offending path — proves
  // the label is CHECKED, not taken on trust.
  baseMr(25, { labels: ['review::not-applicable'], changes_count: '2' });
  compareDiffsByMr.set(25, [
    { old_path: 'docs/measurement-baseline.md', new_path: 'docs/measurement-baseline.md' },
    { old_path: 'tooling/mcp-gitlab/policy.cjs', new_path: 'tooling/mcp-gitlab/policy.cjs' },
  ]);
  const notApplicableToolingRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 25, requireQaPassed: false }));
  assertTrue('not-applicable-tooling-refused', notApplicableToolingRes.isError === true, JSON.stringify(notApplicableToolingRes));
  assertTrue(
    'not-applicable-tooling-names-rule',
    /\(not-applicable-diff\)/.test(notApplicableToolingRes.content[0].text),
    notApplicableToolingRes.content[0].text,
  );
  assertTrue(
    'not-applicable-tooling-names-path',
    /tooling\/mcp-gitlab\/policy\.cjs/.test(notApplicableToolingRes.content[0].text),
    notApplicableToolingRes.content[0].text,
  );

  // Case 26: same shape, a core/ path -> also refused, rule
  // "not-applicable-diff" (a second forbidden prefix, not just the one case
  // 25 already covers).
  baseMr(26, { labels: ['review::not-applicable'], changes_count: '1' });
  compareDiffsByMr.set(26, [{ old_path: 'core/workflow.md', new_path: 'core/workflow.md' }]);
  const notApplicableCoreRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 26, requireQaPassed: false }));
  assertTrue('not-applicable-core-refused', notApplicableCoreRes.isError === true, JSON.stringify(notApplicableCoreRes));
  assertTrue(
    'not-applicable-core-names-rule',
    /\(not-applicable-diff\)/.test(notApplicableCoreRes.content[0].text),
    notApplicableCoreRes.content[0].text,
  );
  assertTrue(
    'not-applicable-core-names-path',
    /core\/workflow\.md/.test(notApplicableCoreRes.content[0].text),
    notApplicableCoreRes.content[0].text,
  );

  // Case 27: cases 25-26 above are refusals -- proven non-mutating the same
  // way case 12 proves it for cases 2-11.
  for (const iid of [25, 26]) {
    assertTrue('non-mutating-merge-' + iid, (mergeCalledByMr.get(iid) || 0) === 0, 'merge endpoint was called for a refused mrIid=' + iid);
    assertTrue('non-mutating-put-' + iid, (putCalledByMr.get(iid) || 0) === 0, 'content-update PUT was called for a refused mrIid=' + iid);
  }

  // =====================================================================
  // #516 rework r1 — the truncation defense: repository/compare's own
  // diffs array is never trusted as exhaustive on its own, cross-checked
  // against the MR's own changes_count BEFORE any path is scanned.
  // =====================================================================

  // Case 28: review::not-applicable present, diff genuinely clean (a single
  // docs/ path, same shape as case 24), but changes_count disagrees with
  // the compare response's own diffs.length (reports "2" while the stub
  // serves only 1 diff) -> refused, rule "not-applicable-diff" — proves
  // the leg refuses on a mismatch even when every actually-returned path
  // would otherwise pass.
  baseMr(28, { labels: ['review::not-applicable'], changes_count: '2' });
  compareDiffsByMr.set(28, [{ old_path: 'docs/measurement-baseline.md', new_path: 'docs/measurement-baseline.md' }]);
  const truncatedMismatchRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 28, requireQaPassed: false }));
  assertTrue('truncated-mismatch-refused', truncatedMismatchRes.isError === true, JSON.stringify(truncatedMismatchRes));
  assertTrue(
    'truncated-mismatch-names-rule',
    /\(not-applicable-diff\)/.test(truncatedMismatchRes.content[0].text),
    truncatedMismatchRes.content[0].text,
  );
  assertTrue(
    'truncated-mismatch-names-changes-count',
    /changes_count/.test(truncatedMismatchRes.content[0].text),
    truncatedMismatchRes.content[0].text,
  );

  // Case 29: review::not-applicable present, changes_count missing entirely
  // -> refused, rule "not-applicable-diff" — cannot confirm the compare
  // response is not truncated at all, so it never gets to trust it.
  baseMr(29, { labels: ['review::not-applicable'], changes_count: undefined });
  compareDiffsByMr.set(29, [{ old_path: 'docs/measurement-baseline.md', new_path: 'docs/measurement-baseline.md' }]);
  const truncatedMissingRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 29, requireQaPassed: false }));
  assertTrue('truncated-missing-refused', truncatedMissingRes.isError === true, JSON.stringify(truncatedMissingRes));
  assertTrue(
    'truncated-missing-names-rule',
    /\(not-applicable-diff\)/.test(truncatedMissingRes.content[0].text),
    truncatedMissingRes.content[0].text,
  );

  // Case 30: review::not-applicable present, changes_count reports GitLab's
  // own overflow shape ("1000+") -> refused, rule "not-applicable-diff" —
  // the one case where GitLab itself admits it stopped counting, so the
  // compare response can never be trusted as exhaustive regardless of what
  // it actually returned.
  baseMr(30, { labels: ['review::not-applicable'], changes_count: '1000+' });
  compareDiffsByMr.set(30, [{ old_path: 'docs/measurement-baseline.md', new_path: 'docs/measurement-baseline.md' }]);
  const truncatedOverflowRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 30, requireQaPassed: false }));
  assertTrue('truncated-overflow-refused', truncatedOverflowRes.isError === true, JSON.stringify(truncatedOverflowRes));
  assertTrue(
    'truncated-overflow-names-rule',
    /\(not-applicable-diff\)/.test(truncatedOverflowRes.content[0].text),
    truncatedOverflowRes.content[0].text,
  );
  assertTrue(
    'truncated-overflow-names-value',
    /1000\+/.test(truncatedOverflowRes.content[0].text),
    truncatedOverflowRes.content[0].text,
  );

  // Case 31: cases 28-30 above are refusals -- proven non-mutating the same
  // way case 12 proves it for cases 2-11.
  for (const iid of [28, 29, 30]) {
    assertTrue('non-mutating-merge-' + iid, (mergeCalledByMr.get(iid) || 0) === 0, 'merge endpoint was called for a refused mrIid=' + iid);
    assertTrue('non-mutating-put-' + iid, (putCalledByMr.get(iid) || 0) === 0, 'content-update PUT was called for a refused mrIid=' + iid);
  }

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
      'call, all-green already-non-draft with qa::passed required, re-vendor-branch exemption merges without ' +
      'review::approved/qa::passed while pipeline+unresolved-threads legs still apply, task/*+chore/release-v* ' +
      'branches remain non-exempt naming both accepted approval labels, the anchoring regression guard rejects ' +
      'branch names that merely embed the re-vendor pattern as a substring — suffix, prefix, and trailing-newline, ' +
      'and review::not-applicable (#516) merges a logic-free diff while refusing the identical label on a diff ' +
      'touching tooling/ or core/, naming the offending path, non-mutating either way)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
