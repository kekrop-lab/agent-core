#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the mr_merge tool (#256, child of the mcp-gitlab server Issue
# #248): tools/mr-merge.cjs plus the checkClosingKeywordsInCommits addition
# to tools/lib/mr-support.cjs. Same shape and spirit as
# tests/mcp-gitlab-mr.test.sh: deliberately at the repository ROOT, outside
# every vendored layer (core/, tooling/, stack/*) — nothing here is added to
# .claude/instructions.yml and the drift manifest does not grow. Runs
# against the WORKING TREE copy of tooling/mcp-gitlab/, not a vendored one.
# Picked up by the shared tests-core CI job (#250) with no further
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
#   3. pipeline leg: no head_pipeline reported (no pipeline of the head sha) -> waited for
#      within the budget, then refused retryably, rule "pipeline-running", naming the head sha.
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
#
# Docs facts checked here (docs/mcp):
#   MCP-MR-6 — mr_merge sends the full sha
#   MCP-MR-7 — closing keywords refused in title, description and commits
#   MCP-MR-8 — a running or delayed covered pipeline, or none yet for a just-pushed head (within the grace period of MCP-MR-47), is waited on
#   MCP-MR-9 — a manual or blocked pipeline is refused at once
#   MCP-MR-10 — a stale source branch is refused
#   MCP-MR-11 — declared barrier jobs are played and a failure is reported
#   MCP-MR-12 — mr_merge_checks is a read-only dry run
#   MCP-MR-13 — mr_merge_checks never waits
#   MCP-MR-14 — host mergeability checks appear verbatim
#   MCP-CONF-12 — reviewNotApplicable.logicPaths declares the diff leg's logic paths
#   MCP-CONF-14 — the review::not-applicable refusal names the path list applied and its source
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export TREE_LISTING="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/tree-listing.cjs"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
TOOLS_DIR="$MCP_DIR/tools"

[ -f "$TOOLS_DIR/mr-merge.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-merge.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/lib/mr-support.cjs" ] || { echo "ERROR: shared lib not found at $TOOLS_DIR/lib/mr-support.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/lib/closing-keywords.cjs" ] || { echo "ERROR: shared lib not found at $TOOLS_DIR/lib/closing-keywords.cjs" >&2; exit 1; }
# agent-core Task #630 (child of Issue #628): the shared evaluator, the
# mr_merge_checks tool itself, and the host mergeability-checks reader.
[ -f "$TOOLS_DIR/lib/merge-gate.cjs" ] || { echo "ERROR: shared lib not found at $TOOLS_DIR/lib/merge-gate.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/mr-merge-checks.cjs" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/mr-merge-checks.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/lib/mergeability-checks.cjs" ] || { echo "ERROR: shared lib not found at $TOOLS_DIR/lib/mergeability-checks.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-merge-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Written via a single-quoted heredoc so the shell performs NO expansion at
# all on the Node source below (the python-c-backtick hint's "a python -c inside
# double quotes lets the shell eat backtick syntax" trap, sidestepped the
# same way every other tests/mcp-gitlab-*.test.sh runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const mrMerge = require(path.join(toolsDir, 'mr-merge.cjs'));
const pipelinePollFirst = require(path.join(toolsDir, 'lib', 'pipeline-poll.cjs'));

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
// Task #1162: the paginated GET .../merge_requests/:iid/diffs serves the same lists, uncapped (compare is capped at
// 1000 entries like GitLab's). shortByMr drops trailing entries of the paginated read; movesHeadMr makes the MR's
// head sha change as soon as its diffs were read (a push during the read).
const shortByMr = new Map();
const movesHeadMr = new Set();
const origHeadByMr = new Map(); // iid -> the head sha an MR in movesHeadMr had before its diffs were read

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
      target_branch: 'main',
      labels: ['review::approved'],
      head_pipeline: { id: 500 + iid, status: 'success', sha: FULL_SHA },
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

// #693: branch-currency leg stubs. The TARGET BRANCH NAME selects the scenario
// (MRs share one FULL_SHA, so a per-MR key is not possible on the compare
// side): "main" = up to date; "behind-main" = the target has a commit the
// source lacks; "api-fail-main" = branches GET answers 500; "cmp-fail-main"
// = compare answers 500; "cmp-shape-main" = compare answers a body with no
// commits array; "tip-shape-main" = branches answers no commit id.
// Shapes measured live (branch_get / branch_compare against this project).
const CURRENCY_TIPS = {
  main: '1111111111111111111111111111111111111111',
  'behind-main': '2222222222222222222222222222222222222222',
  'cmp-fail-main': '3333333333333333333333333333333333333333',
  'cmp-shape-main': '4444444444444444444444444444444444444444',
};
const currencyCompareCalls = []; // {from, to} of every currency compare the stub answered

function currencyStub(pathname, urlObj, method, json) {
  const brMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/repository/branches/([^/]+)$'));
  if (brMatch && method === 'GET') {
    const name = decodeURIComponent(brMatch[1]);
    if (name === 'api-fail-main') return json(500, { message: 'stub: branches failure' }) || true;
    if (name === 'tip-shape-main') return json(200, { name, commit: {} }) || true;
    if (CURRENCY_TIPS[name]) return json(200, { name, protected: true, default: true, commit: { id: CURRENCY_TIPS[name] } }) || true;
    return json(404, { message: 'stub: unknown branch ' + name }) || true;
  }
  if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/compare' && method === 'GET') {
    const from = urlObj.searchParams.get('from');
    const to = urlObj.searchParams.get('to');
    if (Object.values(CURRENCY_TIPS).includes(to)) {
      currencyCompareCalls.push({ from, to });
      if (to === CURRENCY_TIPS['cmp-fail-main']) return json(500, { message: 'stub: compare failure' }) || true;
      if (to === CURRENCY_TIPS['cmp-shape-main']) return json(200, { diffs: [] }) || true;
      if (to === CURRENCY_TIPS['behind-main']) return json(200, { commits: [{ id: to }], diffs: [] }) || true;
      return json(200, { commits: [], diffs: [] }) || true;
    }
  }
  return false;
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

    if (currencyStub(pathname, urlObj, method, json)) return;

    // #949: the pipeline leg lists the source branch's push pipelines; none exist in these fixtures.
    if (pathname === `/api/v4/projects/${PROJECT_ID}/pipelines` && method === 'GET') return json(200, [], { 'X-Next-Page': '' });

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
      return json(200, { commits: [], diffs: diffs.slice(0, 1000) });
    }

    // Task #1167: GET .../repository/tree, the recursive trees an over-the-limit MR is read from (keyset pagination,
    // Link rel="next"). The base tree is empty and the head tree holds every path of the MR's list, so the tree
    // comparison yields exactly that list.
    if (pathname === `/api/v4/projects/${PROJECT_ID}/repository/tree` && method === 'GET') {
      if (urlObj.searchParams.get('pagination') !== 'keyset') {
        return json(500, { message: 'stub: the tree must be read with keyset pagination' });
      }
      const ref = urlObj.searchParams.get('ref');
      let rows = [];
      for (const [iid, mr] of mrs.entries()) {
        if (mr.diff_refs && (mr.diff_refs.head_sha === ref || origHeadByMr.get(iid) === ref)) {
          rows = (compareDiffsByMr.get(iid) || []).map((d, i) => ({ id: 'blob' + i, name: d.new_path.split('/').pop(), type: 'blob', path: d.new_path, mode: '100644' }));
        }
      }
      rows = require(process.env.TREE_LISTING).treeListing(rows, urlObj.searchParams.get('path') || '', urlObj.searchParams.get('recursive') === 'true');
      const perPage = Number(urlObj.searchParams.get('per_page') || 20);
      const offset = Number(urlObj.searchParams.get('page_token') || 0);
      const next = offset + perPage;
      return json(200, rows.slice(offset, next), next < rows.length ? { Link: '<http://stub/tree?page_token=' + next + '&pagination=keyset>; rel="next"' } : {});
    }

    // Task #1162: GET .../merge_requests/:iid/diffs, paginated via X-Next-Page, never capped.
    const mrDiffsMatch = pathname.match(new RegExp('^' + base + '/(\\d+)/diffs$'));
    if (mrDiffsMatch && method === 'GET') {
      const iid = Number(mrDiffsMatch[1]);
      const full = compareDiffsByMr.get(iid) || [];
      const all = full.slice(0, full.length - (shortByMr.get(iid) || 0));
      const perPage = Number(urlObj.searchParams.get('per_page') || 20);
      const page = Number(urlObj.searchParams.get('page') || 1);
      const last = page * perPage >= all.length;
      if (movesHeadMr.has(iid) && last && !origHeadByMr.has(iid)) {
        origHeadByMr.set(iid, mrs.get(iid).diff_refs.head_sha);
        mrs.get(iid).diff_refs.head_sha = 'moved-head-sha';
      }
      return json(200, all.slice((page - 1) * perPage, page * perPage), { 'X-Next-Page': last ? '' : String(page + 1) });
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
  // #624: mr-merge.cjs's declared-barrier-jobs leg now reads this project's
  // own config (context.cjs's getProjectConfig()) unconditionally, even when
  // no barrier is declared, to learn that fact in the first place.
  // getProjectConfig() throws unless loadAndCacheProjectConfig() ran first —
  // normally server.cjs's own main() does this before any "tools/call" is
  // ever answered; this harness calls tool handlers directly (never through
  // server.cjs), so it must do the same startup step itself, the same way
  // tests/mcp-gitlab-mr.test.sh already does for mr-create.cjs's own
  // naming["extra-branches"] read. NO "barrier" key at all here — this is
  // the "absent" shape every one of cases 1-31 below must keep behaving
  // exactly as it already did, byte-for-byte (this Task's own oracle line).
  const mergeConfigPath = path.join(workDir, 'merge-project-config.json');
  fs.writeFileSync(
    mergeConfigPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: 'group/project',
      projectId: PROJECT_ID,
      defaultBranch: 'main',
      labels: { repo: 'repo::example' },
      roles: {},
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = mergeConfigPath;
  require(path.join(toolsDir, '..', 'context.cjs')).loadAndCacheProjectConfig();
  const base = {};

  // =====================================================================
  // Case 1: args validation — requireQaPassed omitted entirely.
  // =====================================================================
  const argsRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 1 }));
  assertTrue('args-refused', argsRes.isError === true, JSON.stringify(argsRes));
  assertTrue('args-names-rule', /\(args\)/.test(argsRes.content[0].text), argsRes.content[0].text);

  // =====================================================================
  // Case 2: mr-state leg — MR closed (a merged one is a success since MCP-MR-59, mcp-gitlab-merge-run.test.sh).
  // =====================================================================
  baseMr(2, { state: 'closed' });
  const stateRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 2, requireQaPassed: false }));
  assertTrue('mr-state-refused', stateRes.isError === true, JSON.stringify(stateRes));
  assertTrue('mr-state-names-rule', /\(mr-state\)/.test(stateRes.content[0].text), stateRes.content[0].text);

  // =====================================================================
  // Case 3: pipeline leg — no head_pipeline at all.
  // =====================================================================
  // No pipeline of the head sha exists: mr_merge waits for one (MCP-MR-8), so the
  // call-wide budget is shortened here to keep the case quick, then restored.
  baseMr(3, { head_pipeline: null });
  const budget3 = pipelinePollFirst.MR_MERGE_WAIT_BUDGET.timeoutSeconds;
  pipelinePollFirst.MR_MERGE_WAIT_BUDGET.timeoutSeconds = 1;
  const noPipelineRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 3, requireQaPassed: false }));
  pipelinePollFirst.MR_MERGE_WAIT_BUDGET.timeoutSeconds = budget3;
  assertTrue('pipeline-missing-refused', noPipelineRes.isError === true, JSON.stringify(noPipelineRes));
  assertTrue('pipeline-missing-names-rule', /\(pipeline-running\)/.test(noPipelineRes.content[0].text), noPipelineRes.content[0].text);
  assertTrue('pipeline-missing-names-head-sha', noPipelineRes.content[0].text.includes(FULL_SHA), noPipelineRes.content[0].text);

  // =====================================================================
  // Case 4: pipeline leg — head_pipeline status "failed".
  // =====================================================================
  baseMr(4, { head_pipeline: { id: 504, status: 'failed', sha: FULL_SHA } });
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
  // The head pipeline carries the same short sha so the pipeline leg covers it and the sha leg is the one that refuses.
  baseMr(11, { sha: 'a1b2c3d', head_pipeline: { id: 511, status: 'success', sha: 'a1b2c3d' } });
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
  baseMr(16, { source_branch: 'chore/agent-core-v2.0.2', labels: [], head_pipeline: { id: 916, status: 'failed', sha: FULL_SHA } });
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
  // Task #864 (MCP-CONF-12, MCP-CONF-14): the diff leg's path list comes from
  // the project's reviewNotApplicable.logicPaths when configured, the
  // built-in list otherwise, and the refusal names the list and its source.
  // The config is cached once per process, so the configured shape is set on
  // the cached object itself (validation of the key is covered by
  // tests/mcp-gitlab-project-config.test.sh, MCP-CONF-13).
  // =====================================================================

  // Case 70 (oracle 2, MCP-CONF-12): no key -> built-in list, tooling/ still
  // refused, and the refusal names the built-in list and its source.
  baseMr(70, { labels: ['review::not-applicable'], changes_count: '1' });
  compareDiffsByMr.set(70, [{ old_path: 'tooling/x', new_path: 'tooling/x' }]);
  const logicDefaultRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 70, requireQaPassed: false }));
  assertTrue('logic-default-refused', logicDefaultRes.isError === true, JSON.stringify(logicDefaultRes));
  assertTrue(
    'logic-default-names-list-and-source',
    /tooling\/, core\/, stack\/, bootstrap\.sh; list source: built-in default/.test(logicDefaultRes.content[0].text),
    logicDefaultRes.content[0].text,
  );

  const cachedConfig = require(path.join(toolsDir, '..', 'context.cjs')).getProjectConfig();
  cachedConfig.reviewNotApplicable = { logicPaths: ['src/', 'build.gradle'] };

  // Case 71 (oracle 1, MCP-CONF-12/14): configured ["src/", ...] -> a src/ path
  // is refused, naming the configured list and the "config" source.
  baseMr(71, { labels: ['review::not-applicable'], changes_count: '1' });
  compareDiffsByMr.set(71, [{ old_path: 'src/a.js', new_path: 'src/a.js' }]);
  const logicConfigRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 71, requireQaPassed: false }));
  assertTrue('logic-config-refused', logicConfigRes.isError === true, JSON.stringify(logicConfigRes));
  assertTrue('logic-config-names-rule', /\(not-applicable-diff\)/.test(logicConfigRes.content[0].text), logicConfigRes.content[0].text);
  assertTrue('logic-config-names-path', /"src\/a\.js"/.test(logicConfigRes.content[0].text), logicConfigRes.content[0].text);
  assertTrue(
    'logic-config-names-list-and-source',
    /\(src\/, build\.gradle; list source: config\)/.test(logicConfigRes.content[0].text),
    logicConfigRes.content[0].text,
  );
  assertTrue('logic-config-not-merged', (mergeCalledByMr.get(71) || 0) === 0, 'merge endpoint was called for a refused mrIid=71');

  // Case 72 (oracle 1): configured list, an exact-file entry also matches.
  baseMr(72, { labels: ['review::not-applicable'], changes_count: '1' });
  compareDiffsByMr.set(72, [{ old_path: 'build.gradle', new_path: 'build.gradle' }]);
  const logicExactRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 72, requireQaPassed: false }));
  assertTrue('logic-config-exact-refused', logicExactRes.isError === true, JSON.stringify(logicExactRes));

  // Case 73 (oracle 1): configured list, an MR touching only docs/x.md passes,
  // and a built-in path (tooling/) is NOT refused any more: the configured
  // list replaces the default, it does not extend it.
  baseMr(73, { labels: ['review::not-applicable'], changes_count: '2' });
  compareDiffsByMr.set(73, [
    { old_path: 'docs/x.md', new_path: 'docs/x.md' },
    { old_path: 'tooling/y', new_path: 'tooling/y' },
  ]);
  const logicCleanRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 73, requireQaPassed: false }));
  assertTrue('logic-config-clean-ok', logicCleanRes.isError === false, JSON.stringify(logicCleanRes));
  assertTrue('logic-config-clean-merged', mergeCalledByMr.get(73) === 1, 'merge endpoint call count: ' + mergeCalledByMr.get(73));

  // Case 74 (MCP-CONF-12): a renamed file is checked by BOTH paths. Moving a
  // file OUT of a logic directory (old_path src/, new_path docs/) is refused,
  // and so is moving one INTO it (old_path docs/, new_path src/).
  baseMr(74, { labels: ['review::not-applicable'], changes_count: '1' });
  compareDiffsByMr.set(74, [{ old_path: 'src/a.js', new_path: 'docs/a.js', renamed_file: true }]);
  const logicRenameOutRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 74, requireQaPassed: false }));
  assertTrue('logic-rename-out-refused', logicRenameOutRes.isError === true, JSON.stringify(logicRenameOutRes));
  assertTrue('logic-rename-out-names-old-path', /"src\/a\.js"/.test(logicRenameOutRes.content[0].text), logicRenameOutRes.content[0].text);
  baseMr(75, { labels: ['review::not-applicable'], changes_count: '1' });
  compareDiffsByMr.set(75, [{ old_path: 'docs/a.js', new_path: 'src/a.js', renamed_file: true }]);
  const logicRenameInRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 75, requireQaPassed: false }));
  assertTrue('logic-rename-in-refused', logicRenameInRes.isError === true, JSON.stringify(logicRenameInRes));
  assertTrue('logic-rename-in-names-new-path', /"src\/a\.js"/.test(logicRenameInRes.content[0].text), logicRenameInRes.content[0].text);

  // Case 76 (MCP-CONF-12): matching is case-sensitive and byte-exact, so
  // Src/a.js does not match "src/" and the MR passes. A bare "src" entry is an
  // exact file, so src/a.js is not matched by an entry "src" either.
  baseMr(76, { labels: ['review::not-applicable'], changes_count: '1' });
  compareDiffsByMr.set(76, [{ old_path: 'Src/a.js', new_path: 'Src/a.js' }]);
  const logicCaseRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 76, requireQaPassed: false }));
  assertTrue('logic-case-differs-passes', logicCaseRes.isError === false, JSON.stringify(logicCaseRes));
  assertTrue('logic-case-merged', mergeCalledByMr.get(76) === 1, 'merge endpoint call count: ' + mergeCalledByMr.get(76));
  cachedConfig.reviewNotApplicable = { logicPaths: ['src'] };
  baseMr(77, { labels: ['review::not-applicable'], changes_count: '1' });
  compareDiffsByMr.set(77, [{ old_path: 'src/a.js', new_path: 'src/a.js' }]);
  const logicBareDirRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 77, requireQaPassed: false }));
  assertTrue('logic-no-trailing-slash-is-exact-file', logicBareDirRes.isError === false, JSON.stringify(logicBareDirRes));

  // Back to the shape every later case expects: no key.
  delete cachedConfig.reviewNotApplicable;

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
  // Task #1167: a disagreeing count falls back to the trees, which needs diff_refs.head_sha == the MR sha; the trees
  // then also hold only the one path, so the count still cannot be confirmed.
  baseMr(28, {
    labels: ['review::not-applicable'],
    changes_count: '2',
    sha: 'a'.repeat(38) + '28',
    head_pipeline: { id: 528, status: 'success', sha: 'a'.repeat(38) + '28' },
    diff_refs: { base_sha: 'base-sha-28', head_sha: 'a'.repeat(38) + '28', start_sha: 'start-sha-28' },
  });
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

  // =====================================================================
  // Task #1162 (MCP-CONF-12): an MR over GitLab's diff limits (1200 files, changes_count "1000+", repository/compare
  // capped at 1000 entries) is judged over its COMPLETE paginated diff list.
  // =====================================================================
  const bigDocs = [];
  for (let i = 0; i < 1200; i += 1) bigDocs.push({ old_path: 'docs/big-' + i + '.md', new_path: 'docs/big-' + i + '.md' });

  // Task #1167: an over-the-limit MR is read from the base/head trees, which needs diff_refs.head_sha == the MR sha
  // (a distinct head per MR also tells the tree stub whose paths to serve).
  const bigOverrides = (iid) => {
    const head = String(iid).padStart(40, 'a');
    return {
      labels: ['review::not-applicable'],
      changes_count: '1000+',
      sha: head,
      head_pipeline: { id: 500 + iid, status: 'success', sha: head },
      diff_refs: { base_sha: 'base-sha-' + iid, head_sha: head, start_sha: 'start-sha-' + iid },
    };
  };

  // Case 1162-a: all 1200 paths are measurement-only -> merges (the leg no longer refuses an overflow count).
  baseMr(32, bigOverrides(32));
  compareDiffsByMr.set(32, bigDocs);
  const bigCleanRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 32, requireQaPassed: false }));
  assertTrue('big-mr-clean-ok', bigCleanRes.isError === false, JSON.stringify(bigCleanRes));
  assertTrue('big-mr-clean-merge-called-once', mergeCalledByMr.get(32) === 1, 'merge endpoint call count: ' + mergeCalledByMr.get(32));

  // Case 1162-b: a logic path at index 1100 (beyond compare's cap) is found -> refused naming it.
  baseMr(33, bigOverrides(33));
  const bigLogic = bigDocs.slice();
  bigLogic[1100] = { old_path: 'tooling/beyond-cap.cjs', new_path: 'tooling/beyond-cap.cjs' };
  compareDiffsByMr.set(33, bigLogic);
  const bigLogicRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 33, requireQaPassed: false }));
  assertTrue('big-mr-logic-refused', bigLogicRes.isError === true && /tooling\/beyond-cap\.cjs/.test(bigLogicRes.content[0].text), JSON.stringify(bigLogicRes));

  // Case 1162-c (Task #1167): a /diffs read cut short (what the instance serves for an over-the-limit MR) no longer
  // refuses: the complete list comes from the trees, so the MR is judged over all 1200 paths and merges.
  baseMr(34, bigOverrides(34));
  compareDiffsByMr.set(34, bigDocs);
  shortByMr.set(34, 300);
  const bigShortRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 34, requireQaPassed: false }));
  assertTrue('big-mr-short-diffs-read-served-by-trees', bigShortRes.isError === false && mergeCalledByMr.get(34) === 1, JSON.stringify(bigShortRes));

  // Case 1162-d: the head moved while the list was read -> refused, rule not-applicable-diff.
  baseMr(35, bigOverrides(35));
  compareDiffsByMr.set(35, bigDocs);
  movesHeadMr.add(35);
  const bigMovedRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 35, requireQaPassed: false }));
  assertTrue('big-mr-head-moved-refused', bigMovedRes.isError === true && /\(not-applicable-diff\)/.test(bigMovedRes.content[0].text) && /head moved/.test(bigMovedRes.content[0].text), JSON.stringify(bigMovedRes));
  // Case 1162-e/f (MCP-CONF-12): "1000+" means MORE than 1000 -- exactly 1000 entries is a read cut at the limit
  // (refused), 1001 is accepted.
  baseMr(36, bigOverrides(36));
  compareDiffsByMr.set(36, bigDocs.slice(0, 1000));
  const bigExactRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 36, requireQaPassed: false }));
  assertTrue('big-mr-exactly-N-refused', bigExactRes.isError === true && /\(not-applicable-diff\)/.test(bigExactRes.content[0].text), JSON.stringify(bigExactRes));
  baseMr(37, bigOverrides(37));
  compareDiffsByMr.set(37, bigDocs.slice(0, 1001));
  const bigNPlusOneRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 37, requireQaPassed: false }));
  assertTrue('big-mr-N-plus-1-ok', bigNPlusOneRes.isError === false, JSON.stringify(bigNPlusOneRes));
  for (const iid of [33, 35, 36]) {
    assertTrue('non-mutating-merge-' + iid, (mergeCalledByMr.get(iid) || 0) === 0, 'merge endpoint was called for a refused mrIid=' + iid);
  }

  // =====================================================================
  // #693: branch-currency leg — the source branch must contain the target
  // branch's CURRENT tip. The stub answers in the real measured shapes
  // (branches/<name> -> commit.id; compare?from=<head>&to=<tip> -> commits).
  // =====================================================================

  // Case 56: up to date (compare answers an EMPTY commits list) -> merges.
  // The currency compare must be asked about THIS MR's own head sha and the
  // target's tip — never a base/head pair.
  baseMr(56, { draft: false });
  currencyCompareCalls.length = 0;
  const currentRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 56, requireQaPassed: false }));
  assertTrue('currency-up-to-date-ok', currentRes.isError === false, JSON.stringify(currentRes));
  assertTrue('currency-up-to-date-merged', mergeCalledByMr.get(56) === 1, 'merge endpoint call count: ' + mergeCalledByMr.get(56));
  assertTrue(
    'currency-compare-asked-head-vs-tip',
    currencyCompareCalls.length === 1 && currencyCompareCalls[0].from === FULL_SHA && currencyCompareCalls[0].to === CURRENCY_TIPS.main,
    JSON.stringify(currencyCompareCalls),
  );

  // Case 57: behind (the target has a commit the branch lacks) -> refused,
  // distinct rule "branch-currency", naming BOTH shas and the fix, and
  // non-mutating (a Draft MR is not un-drafted either).
  baseMr(57, { target_branch: 'behind-main' });
  const behindRes = await mrMerge.handler(Object.assign({}, base, { mrIid: 57, requireQaPassed: false }));
  const behindText = behindRes.content[0].text;
  assertTrue('currency-behind-refused', behindRes.isError === true, JSON.stringify(behindRes));
  assertTrue('currency-behind-names-rule', /\(branch-currency\)/.test(behindText), behindText);
  assertTrue('currency-behind-names-source-sha', behindText.includes(FULL_SHA), behindText);
  assertTrue('currency-behind-names-tip-sha', behindText.includes(CURRENCY_TIPS['behind-main']), behindText);
  assertTrue('currency-behind-names-fix', /Merge "behind-main" into the source branch.*call mr_merge again/.test(behindText), behindText);
  assertTrue('currency-behind-no-merge', (mergeCalledByMr.get(57) || 0) === 0, 'merge endpoint was called');
  assertTrue('currency-behind-no-undraft', (putCalledByMr.get(57) || 0) === 0, 'content-update PUT was called');

  // Cases 58-61: every way the check itself can fail REFUSES — an
  // unverifiable currency claim never passes silently.
  const apiFailCases = [
    [58, 'api-fail-main', 'branches-api-failure'],
    [59, 'cmp-fail-main', 'compare-api-failure'],
    [60, 'cmp-shape-main', 'compare-no-commits-array'],
    [61, 'tip-shape-main', 'branches-no-tip-id'],
  ];
  for (const [iid, target, label] of apiFailCases) {
    baseMr(iid, { target_branch: target });
    const r = await mrMerge.handler(Object.assign({}, base, { mrIid: iid, requireQaPassed: false }));
    assertTrue('currency-' + label + '-refused', r.isError === true, JSON.stringify(r));
    assertTrue('currency-' + label + '-names-rule', /\(branch-currency\)/.test(r.content[0].text), r.content[0].text);
    assertTrue('currency-' + label + '-no-merge', (mergeCalledByMr.get(iid) || 0) === 0, 'merge endpoint was called');
    assertTrue('currency-' + label + '-no-undraft', (putCalledByMr.get(iid) || 0) === 0, 'content-update PUT was called');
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

# ===========================================================================
# RUNNER2 (#624, child of Issue #620) — the declared-barrier-jobs leg. A
# SEPARATE Node process/stub server, deliberately: the project config
# RUNNER above already loaded (no "barrier" key at all) is cached for that
# process's entire lifetime (context.cjs's own "once per process" contract,
# case "present: a second load call never re-reads the file" in
# tests/mcp-gitlab-project-config.test.sh) — a second, DIFFERENT config
# declaring "barrier": { "jobs": [...] } needs its own fresh process, not a
# second load call inside the same one.
#
# Barrier declared as TWO job names, "barrier-a"/"barrier-b" — deliberately
# more than one, so the "missing" case can single out ONE of the two while
# the other is genuinely green, and so the pipeline's own status can stay
# ambiguous ("manual"/"failed"/"running") exactly the way #623's own
# measurement (recorded on Issue #620) found it does, while this leg still
# reads each job's OWN status individually rather than trusting that
# aggregate.
#
# Cases (continuing the numbering from RUNNER above):
#  32. All declared jobs green (both "success"), an ordinary third job also
#      green, pipeline.status "success" -> merges (falls through to the
#      ordinary pipeline leg, unchanged).
#  33. One declared job ("barrier-b") entirely ABSENT from the pipeline's
#      own job list, the other green, pipeline.status "success" (nothing
#      failed) -> refused, rule "barrier-broken", naming "barrier-b". Never
#      treated as a pass even though the aggregate status reads "success".
#  34. One declared job "failed" (allow_failure:false, per #623's own
#      measurement this takes the WHOLE pipeline to "failed"), the other
#      green -> refused, rule "barrier-failed", naming "barrier-b"; an MR
#      thread was posted naming it with a link. Non-mutating (merge never
#      called).
#  35. Phase 1 -> phase 2 across repeated calls, single manual job:
#      "barrier-a" starts "manual" (unplayed), "barrier-b" already green,
#      pipeline.status "manual" (#623's own measured shape for an unplayed
#      barrier job).
#        a. First call -> refused, rule "barrier-started", naming
#           "barrier-a"; the stub's own job/:id/play endpoint was called
#           EXACTLY ONCE for "barrier-a"'s id, and nothing was merged.
#        b. Stub flips "barrier-a" to "running" (simulating the play having
#           taken effect but the job not yet finished) — a SECOND call
#           (still "phase 1" in spirit, since nothing is done) -> refused,
#           rule "barrier-running", naming "barrier-a", and the play
#           endpoint's own call count is STILL exactly 1 (#624's own Task
#           text: "a second phase-1 call while jobs already run does not
#           re-play them").
#        c. Stub flips "barrier-a" to "success" and the pipeline's own
#           status to "success" (simulating CI finishing) — a THIRD call
#           -> merges, and the play endpoint's own call count is still
#           exactly 1 throughout.
#
#  36. Rework r1 on #624 (Reviewer Critical finding): an ORDINARY
#      (non-barrier) job in the same pipeline has already genuinely failed
#      (allow_failure:false) while "barrier-a" still sits unplayed
#      ("manual") -> refused on the ORDINARY pipeline leg, rule "pipeline",
#      naming the real offender ("ordinary") — the play endpoint is NEVER
#      called; the expensive barrier check is never spent on a branch that
#      is not otherwise ready.
#  37. The SAME shape, but the ordinary job is merely "running" (never
#      failed) -> NOT a reason to withhold play: "barrier-a" IS played,
#      refused as "barrier-started" exactly like case 35a.
#  38. The SAME shape, but the ordinary job FAILED with allow_failure:true
#      -> also NOT a reason to withhold play (GitLab itself does not fail
#      the pipeline for one either): "barrier-a" IS played.
#  49-50. See agent-core Task #634's own cases below (genuine wait/ceiling).
#  52. Agent-core Task #638 (child of Issue #636): a head pipeline resting
#      in "manual"/"blocked" because of an UNDECLARED job (both declared
#      barrier jobs already green) refuses IMMEDIATELY — rule
#      "pipeline-awaiting-action", naming the real offender, never
#      "pipeline-running" (which would say "call again" about a pipeline
#      that will never move on its own).
#  52b. Rework r1 (Reviewer Major finding): the SAME shape as 52, but the
#      pipeline-status leg's OWN jobs read genuinely FAILS (500, isolated
#      from the barrier leg's own earlier, successful jobs fetch on the same
#      endpoint by a per-call-index toggle) — still "pipeline-awaiting-
#      action", never an error, with waitingJobs:null in the refusal.
#  53. The SAME shape with "blocked" instead of "manual".
#  54. The ordinary pipeline-status leg's own WAIT reaches
#      "pipeline-awaiting-action" genuinely mid-poll (the undeclared job
#      flips to "manual" on the third read) — stops immediately rather than
#      waiting for the call's own ceiling. Cases 35a/35b also pin that a
#      declared barrier job still sitting "manual" keeps producing
#      barrier-started/barrier-running, never this new rule (the ordering
#      the barrier leg's own precedence already guarantees).
#  55. Rework r1 (Reviewer Major finding): an UNRECOGNIZED future status on
#      the head pipeline's own initial snapshot is classified "running"
#      (never terminal) and proceeds to the WAIT branch exactly like an
#      ordinary "running" pipeline, reaching "pipeline-running" at the
#      call's own ceiling, never "pipeline-awaiting-action".
#
# Usage note: this second runner is deliberately smaller and does not
# re-exercise every leg RUNNER above already covers (approval, closing
# keywords, sha, ...) — every MR here starts already-approved, non-draft,
# with a clean commit/discussion history, so only the barrier leg itself
# varies case to case.
# ===========================================================================

RUNNER2="$WORK_DIR/run-barrier.cjs"

cat > "$RUNNER2" <<'NODE_EOF2'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const mrMerge = require(path.join(toolsDir, 'mr-merge.cjs'));
const pipelinePoll = require(path.join(toolsDir, 'lib', 'pipeline-poll.cjs'));

// agent-core Task #634: mr_merge's declared-barrier-job "running" bucket
// now WAITS (on the same call-wide budget the ordinary pipeline leg uses)
// instead of refusing on sight — case 35b below deliberately drives that
// wait all the way to its own ceiling (the stub's own job state never
// transitions on its own; only case 35c's explicit setJob() call moves it
// forward). A real GitLab instance never has a caller-facing way to shrink
// this budget (see mr-merge.cjs's own header, "THE PIPELINE WAIT IS
// MANDATORY, NEVER AN OPT-OUT") — this is the ONE, deliberate, test-only
// seam: `pipelinePoll.MR_MERGE_WAIT_BUDGET` is the SAME mutable object
// `tools/lib/merge-gate.cjs` and `tools/mr-merge.cjs` both read from
// (Node's own require cache resolves the identical file both ways), so
// mutating it here — never wired to any tool's own inputSchema — makes
// case 35b's own ceiling-reached wait complete in about a second instead of
// this tool's own real 40s default.
pipelinePoll.MR_MERGE_WAIT_BUDGET.timeoutSeconds = 1;
pipelinePoll.MR_MERGE_WAIT_BUDGET.pollIntervalSeconds = 1;

const secretsDir = path.join(workDir, 'secrets-barrier');
fs.mkdirSync(secretsDir, { recursive: true });
const TOKEN = 'test-stub-token-do-not-use-1234567890';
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

const PROJECT_ID = 1;
const FULL_SHA = 'b1c2d3e4f5a6b1c2d3e4f5a6b1c2d3e4f5a6b1c2';
const PIPELINE_ID = 9001;

// Mutable pipeline job state — keyed by job name. Each case resets this
// before calling mr_merge; case 35 (a/b/c below) mutates it BETWEEN calls
// to simulate a job actually finishing, without going through the stub's
// own play endpoint again (the play endpoint's own job flips the SAME map
// entry — see the POST handler below).
let jobsByName = new Map();
let pipelineStatus = 'success';
let playCallCount = 0;
let playedJobIds = [];
let mergeCallCount = 0;
let discussionBodies = [];

// agent-core Task #634 — the ordinary pipeline-status leg's own dedicated
// GET /pipelines/:id stub route (see that route's own comment above).
let ordinaryPipelinePollMode = 'immediate-success';
let ordinaryPipelinePollCount = 0;

// agent-core Task #638 rework r1 — per-call-index toggle: the Nth
// pipelines/:id/jobs GET (1-based) fails outright, 0 meaning "never fail"
// (see the jobsMatch route above for why an index, not a blanket boolean).
let jobsGetCallCount = 0;
let jobsGetFailOnCall = 0;

let nextJobId = 1;
// `allowFailure` (rework r1 on #624): omitted entirely means "keep whatever
// this job already had, defaulting to false for a brand-new job" — the same
// shape the play handler below relies on to preserve a job's own
// allow_failure across the status flip play causes, without every call site
// needing to repeat it.
function setJob(name, status, allowFailure) {
  const existing = jobsByName.get(name);
  const id = existing ? existing.id : nextJobId++;
  const resolvedAllowFailure = allowFailure !== undefined ? allowFailure : existing ? existing.allow_failure : false;
  jobsByName.set(name, { id, name, status, web_url: 'http://127.0.0.1/job/' + id, allow_failure: resolvedAllowFailure });
}

// `jobSpecs` maps a job name to either a plain status string (allow_failure
// defaults to false) or, for the "an ordinary job's own allow_failure
// matters" cases (36-38 below), `{ status, allowFailure }`.
function resetPipeline(status, jobSpecs) {
  jobsByName = new Map();
  pipelineStatus = status;
  for (const [name, spec] of Object.entries(jobSpecs)) {
    if (spec && typeof spec === 'object') {
      setJob(name, spec.status, spec.allowFailure);
    } else {
      setJob(name, spec);
    }
  }
}

const MR_IID = 1;
let mrState;
function resetMr() {
  mrState = {
    id: MR_IID,
    iid: MR_IID,
    title: 'Add the thing',
    description: 'Nothing to see here.',
    state: 'opened',
    draft: false,
    source_branch: 'task/900-barrier-probe',
    target_branch: 'main',
    labels: ['review::approved'],
    sha: FULL_SHA,
    blocking_discussions_resolved: true,
    web_url: 'http://127.0.0.1/mr/' + MR_IID,
    diff_refs: { base_sha: 'base', head_sha: 'head', start_sha: 'start' },
  };
  mergeCallCount = 0;
  discussionBodies = [];
}

// #693: branch-currency leg stubs. The TARGET BRANCH NAME selects the scenario
// (MRs share one FULL_SHA, so a per-MR key is not possible on the compare
// side): "main" = up to date; "behind-main" = the target has a commit the
// source lacks; "api-fail-main" = branches GET answers 500; "cmp-fail-main"
// = compare answers 500; "cmp-shape-main" = compare answers a body with no
// commits array; "tip-shape-main" = branches answers no commit id.
// Shapes measured live (branch_get / branch_compare against this project).
const CURRENCY_TIPS = {
  main: '1111111111111111111111111111111111111111',
  'behind-main': '2222222222222222222222222222222222222222',
  'cmp-fail-main': '3333333333333333333333333333333333333333',
  'cmp-shape-main': '4444444444444444444444444444444444444444',
};
const currencyCompareCalls = []; // {from, to} of every currency compare the stub answered

function currencyStub(pathname, urlObj, method, json) {
  const brMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/repository/branches/([^/]+)$'));
  if (brMatch && method === 'GET') {
    const name = decodeURIComponent(brMatch[1]);
    if (name === 'api-fail-main') return json(500, { message: 'stub: branches failure' }) || true;
    if (name === 'tip-shape-main') return json(200, { name, commit: {} }) || true;
    if (CURRENCY_TIPS[name]) return json(200, { name, protected: true, default: true, commit: { id: CURRENCY_TIPS[name] } }) || true;
    return json(404, { message: 'stub: unknown branch ' + name }) || true;
  }
  if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/compare' && method === 'GET') {
    const from = urlObj.searchParams.get('from');
    const to = urlObj.searchParams.get('to');
    if (Object.values(CURRENCY_TIPS).includes(to)) {
      currencyCompareCalls.push({ from, to });
      if (to === CURRENCY_TIPS['cmp-fail-main']) return json(500, { message: 'stub: compare failure' }) || true;
      if (to === CURRENCY_TIPS['cmp-shape-main']) return json(200, { diffs: [] }) || true;
      if (to === CURRENCY_TIPS['behind-main']) return json(200, { commits: [{ id: to }], diffs: [] }) || true;
      return json(200, { commits: [], diffs: [] }) || true;
    }
  }
  return false;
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
    const mrBase = `/api/v4/projects/${PROJECT_ID}/merge_requests`;

    function json(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(obj));
    }

    if (currencyStub(pathname, urlObj, method, json)) return;

    // #949: the pipeline leg lists the source branch's push pipelines; none exist in these fixtures.
    if (pathname === `/api/v4/projects/${PROJECT_ID}/pipelines` && method === 'GET') return json(200, [], { 'X-Next-Page': '' });

    if (pathname === `${mrBase}/${MR_IID}` && method === 'GET') {
      return json(200, Object.assign({}, mrState, { head_pipeline: { id: PIPELINE_ID, status: pipelineStatus, sha: FULL_SHA } }));
    }

    if (pathname === `${mrBase}/${MR_IID}/discussions` && method === 'GET') {
      return json(200, [], { 'X-Next-Page': '' });
    }
    if (pathname === `${mrBase}/${MR_IID}/discussions` && method === 'POST') {
      discussionBodies.push(parsed.body);
      return json(201, { id: 'disc-barrier-' + discussionBodies.length, notes: [{ id: 1, body: parsed.body, type: null }] });
    }

    if (pathname === `${mrBase}/${MR_IID}/commits` && method === 'GET') {
      return json(200, [{ id: 'commit-1', short_id: 'c1', title: 'A clean commit', message: 'A clean commit\n\nNo keyword here.' }], { 'X-Next-Page': '' });
    }

    const jobsMatch = pathname.match(new RegExp(`^/api/v4/projects/${PROJECT_ID}/pipelines/(\\d+)/jobs$`));
    if (jobsMatch && method === 'GET') {
      // agent-core Task #638 rework r1 (Reviewer Major finding): a
      // per-CALL-INDEX toggle (never a blanket boolean) proving
      // fetchAwaitingActionJobs' own catch branch — a genuinely FAILED jobs
      // read — never turns an awaiting-action outcome into an error. A
      // blanket "always fail" would ALSO fail the barrier leg's own
      // (earlier) jobs fetch on the SAME endpoint, refusing "barrier-broken"
      // before the pipeline-status leg's own extra fetch is ever reached —
      // the index lets the barrier leg's own check succeed first and fails
      // only the SECOND call, isolating the leg actually under test.
      jobsGetCallCount += 1;
      if (jobsGetFailOnCall !== 0 && jobsGetCallCount === jobsGetFailOnCall) {
        return json(500, { message: 'stub: jobs list transport failure' });
      }
      return json(200, Array.from(jobsByName.values()), { 'X-Next-Page': '' });
    }

    // agent-core Task #634: the ordinary pipeline-status leg's own WAIT
    // (`evaluatePipelineStatusLegWait`, via tools/lib/pipeline-poll.cjs)
    // polls this SEPARATE resource — never the MR's own embedded
    // head_pipeline snapshot — so it needs its own dedicated stub route,
    // independent of `pipelineStatus` above (which only ever answers the
    // ONE-TIME MR fetch). `ordinaryPipelinePollMode` selects the shape:
    // "flip-after-two" (genuine polling, mirrors #633's own
    // still-running-then-success pipeline_wait fixture), "always-running"
    // (never terminal — only this call's own ceiling ends the wait), or
    // (agent-core Task #638) "flip-to-awaiting-action-after-two" — running
    // for the first two polls, then "manual" from the third on, proving the
    // WAIT loop stops IMMEDIATELY on reaching the awaiting-action group
    // rather than treating it as "still running" until the ceiling.
    const pipelineIdMatch = pathname.match(new RegExp(`^/api/v4/projects/${PROJECT_ID}/pipelines/(\\d+)$`));
    if (pipelineIdMatch && method === 'GET') {
      const id = Number(pipelineIdMatch[1]);
      ordinaryPipelinePollCount += 1;
      let status;
      if (ordinaryPipelinePollMode === 'flip-after-two') {
        status = ordinaryPipelinePollCount < 3 ? 'running' : 'success';
      } else if (ordinaryPipelinePollMode === 'always-running') {
        status = 'running';
      } else if (ordinaryPipelinePollMode === 'flip-to-awaiting-action-after-two') {
        status = ordinaryPipelinePollCount < 3 ? 'running' : 'manual';
      } else {
        status = 'success';
      }
      return json(200, { id, status, web_url: 'http://127.0.0.1/pipeline/' + id });
    }

    const playMatch = pathname.match(new RegExp(`^/api/v4/projects/${PROJECT_ID}/jobs/(\\d+)/play$`));
    if (playMatch && method === 'POST') {
      const jobId = Number(playMatch[1]);
      playCallCount += 1;
      playedJobIds.push(jobId);
      for (const [name, job] of jobsByName.entries()) {
        if (job.id === jobId) {
          setJob(name, 'running', job.allow_failure);
          break;
        }
      }
      return json(201, { id: jobId, status: 'running' });
    }

    if (pathname === `${mrBase}/${MR_IID}/merge` && method === 'PUT') {
      mergeCallCount += 1;
      mrState.state = 'merged';
      mrState.merge_commit_sha = 'merged-' + parsed.sha;
      mrState.force_remove_source_branch = true;
      return json(200, mrState);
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
  process.env.MCP_GITLAB_HOST = host;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  const barrierConfigPath = path.join(workDir, 'merge-barrier-config.json');
  fs.writeFileSync(
    barrierConfigPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: 'group/project',
      projectId: PROJECT_ID,
      defaultBranch: 'main',
      labels: { repo: 'repo::example' },
      roles: {},
      barrier: { jobs: ['barrier-a', 'barrier-b'] },
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = barrierConfigPath;
  require(path.join(toolsDir, '..', 'context.cjs')).loadAndCacheProjectConfig();

  // =====================================================================
  // Case 32: both declared jobs green, an ordinary job also green,
  // pipeline "success" -> merges.
  // =====================================================================
  resetMr();
  resetPipeline('success', { 'barrier-a': 'success', 'barrier-b': 'success', ordinary: 'success' });
  const greenRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('barrier-green-ok', greenRes.isError === false, JSON.stringify(greenRes));
  assertTrue('barrier-green-merge-called-once', mergeCallCount === 1, 'merge call count: ' + mergeCallCount);

  // =====================================================================
  // Case 33: "barrier-b" entirely absent from the pipeline's own job list,
  // "barrier-a" green, pipeline "success" (nothing failed) -> refused,
  // rule "barrier-broken", naming "barrier-b". Never a pass.
  // =====================================================================
  resetMr();
  resetPipeline('success', { 'barrier-a': 'success' });
  const missingRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('barrier-missing-refused', missingRes.isError === true, JSON.stringify(missingRes));
  assertTrue('barrier-missing-names-rule', /\(barrier-broken\)/.test(missingRes.content[0].text), missingRes.content[0].text);
  assertTrue('barrier-missing-names-job', /barrier-b/.test(missingRes.content[0].text), missingRes.content[0].text);
  assertTrue('barrier-missing-non-mutating', mergeCallCount === 0, 'merge call count: ' + mergeCallCount);

  // =====================================================================
  // Case 34: "barrier-b" failed (allow_failure:false takes the whole
  // pipeline to "failed", per #623's own measurement), "barrier-a" green
  // -> refused, rule "barrier-failed", naming "barrier-b"; an MR thread was
  // posted naming it with a link. Non-mutating.
  // =====================================================================
  resetMr();
  resetPipeline('failed', { 'barrier-a': 'success', 'barrier-b': 'failed' });
  const failedRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('barrier-failed-refused', failedRes.isError === true, JSON.stringify(failedRes));
  assertTrue('barrier-failed-names-rule', /\(barrier-failed\)/.test(failedRes.content[0].text), failedRes.content[0].text);
  assertTrue('barrier-failed-names-job', /barrier-b/.test(failedRes.content[0].text), failedRes.content[0].text);
  assertTrue('barrier-failed-thread-posted', discussionBodies.length === 1, 'discussion post count: ' + discussionBodies.length);
  assertTrue('barrier-failed-thread-names-job', /barrier-b/.test(discussionBodies[0] || ''), JSON.stringify(discussionBodies));
  assertTrue('barrier-failed-thread-names-link', /job\//.test(discussionBodies[0] || ''), JSON.stringify(discussionBodies));
  assertTrue('barrier-failed-non-mutating', mergeCallCount === 0, 'merge call count: ' + mergeCallCount);

  // =====================================================================
  // #693: a branch that does not carry the target's tip is refused BEFORE
  // the barrier leg — the expensive declared job is never played for it.
  // =====================================================================
  resetMr();
  mrState.target_branch = 'behind-main';
  resetPipeline('manual', { 'barrier-a': 'manual', 'barrier-b': 'success' });
  playCallCount = 0;
  const staleBarrierRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('currency-before-barrier-refused', staleBarrierRes.isError === true, JSON.stringify(staleBarrierRes));
  assertTrue('currency-before-barrier-rule', /\(branch-currency\)/.test(staleBarrierRes.content[0].text), staleBarrierRes.content[0].text);
  assertTrue('currency-before-barrier-never-played', playCallCount === 0, 'play call count: ' + playCallCount);
  assertTrue('currency-before-barrier-no-merge', mergeCallCount === 0, 'merge call count: ' + mergeCallCount);

  // =====================================================================
  // Case 35: phase 1 -> phase 2 across repeated calls, single manual job.
  // =====================================================================
  resetMr();
  resetPipeline('manual', { 'barrier-a': 'manual', 'barrier-b': 'success' });
  playCallCount = 0;
  playedJobIds = [];

  // 35a. First call: "barrier-a" is unplayed -> played inside this call,
  // refused (not merged), rule "barrier-started", naming "barrier-a".
  const startedRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('barrier-started-refused', startedRes.isError === true, JSON.stringify(startedRes));
  assertTrue('barrier-started-names-rule', /\(barrier-started\)/.test(startedRes.content[0].text), startedRes.content[0].text);
  assertTrue('barrier-started-names-job', /barrier-a/.test(startedRes.content[0].text), startedRes.content[0].text);
  assertTrue('barrier-started-play-called-once', playCallCount === 1, 'play call count: ' + playCallCount);
  assertTrue('barrier-started-non-mutating', mergeCallCount === 0, 'merge call count: ' + mergeCallCount);
  assertTrue('barrier-started-job-now-running', jobsByName.get('barrier-a').status === 'running', 'barrier-a status: ' + jobsByName.get('barrier-a').status);
  // agent-core Task #638's own "mind the ordering case": a declared barrier
  // job still sitting "manual" is the barrier leg's own job, never the new
  // awaiting-action rule — the barrier leg runs BEFORE the ordinary
  // pipeline-status leg and short-circuits first.
  assertTrue('barrier-started-never-awaiting-action', !/\(pipeline-awaiting-action\)/.test(startedRes.content[0].text), startedRes.content[0].text);

  // 35b. Second call, "barrier-a" now "running" (the stub's own play
  // handler already flipped it) -> refused, rule "barrier-running", naming
  // "barrier-a" — and NOT re-played (play call count stays 1): "a second
  // phase-1 call while jobs already run does not re-play them."
  const stillRunningRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('barrier-running-refused', stillRunningRes.isError === true, JSON.stringify(stillRunningRes));
  assertTrue('barrier-running-names-rule', /\(barrier-running\)/.test(stillRunningRes.content[0].text), stillRunningRes.content[0].text);
  assertTrue('barrier-running-names-job', /barrier-a/.test(stillRunningRes.content[0].text), stillRunningRes.content[0].text);
  assertTrue('barrier-running-says-call-again', /call mr_merge again/.test(stillRunningRes.content[0].text), stillRunningRes.content[0].text);
  assertTrue('barrier-running-not-replayed', playCallCount === 1, 'play call count: ' + playCallCount);
  assertTrue('barrier-running-non-mutating', mergeCallCount === 0, 'merge call count: ' + mergeCallCount);
  assertTrue('barrier-running-never-awaiting-action', !/\(pipeline-awaiting-action\)/.test(stillRunningRes.content[0].text), stillRunningRes.content[0].text);

  // 35c. CI finishes: "barrier-a" flips to "success" (never through the
  // play endpoint again) and the pipeline's own aggregate status follows —
  // third call -> merges, play call count still exactly 1 throughout.
  setJob('barrier-a', 'success');
  pipelineStatus = 'success';
  const nowGreenRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('barrier-phase2-ok', nowGreenRes.isError === false, JSON.stringify(nowGreenRes));
  assertTrue('barrier-phase2-merge-called-once', mergeCallCount === 1, 'merge call count: ' + mergeCallCount);
  assertTrue('barrier-phase2-play-still-once', playCallCount === 1, 'play call count: ' + playCallCount);

  // =====================================================================
  // Case 36 (rework r1 on #624, Reviewer Critical finding): a non-barrier
  // ("ordinary") job in the same pipeline has already genuinely failed
  // (allow_failure:false) while "barrier-a" is still sitting unplayed
  // ("manual") -> refuse on the ORDINARY pipeline leg ("pipeline"), naming
  // the real offender, BEFORE playing anything. The play endpoint must
  // never be called — the whole point of the tier is to pay its cost at
  // most once, never on a branch that was not otherwise ready.
  // =====================================================================
  resetMr();
  resetPipeline('failed', {
    'barrier-a': 'manual',
    'barrier-b': 'success',
    ordinary: { status: 'failed', allowFailure: false },
  });
  playCallCount = 0;
  playedJobIds = [];
  const blockedByOtherFailureRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('barrier-blocked-by-other-failure-refused', blockedByOtherFailureRes.isError === true, JSON.stringify(blockedByOtherFailureRes));
  assertTrue('barrier-blocked-by-other-failure-names-rule', /\(pipeline\)/.test(blockedByOtherFailureRes.content[0].text), blockedByOtherFailureRes.content[0].text);
  assertTrue('barrier-blocked-by-other-failure-names-job', /ordinary/.test(blockedByOtherFailureRes.content[0].text), blockedByOtherFailureRes.content[0].text);
  assertTrue('barrier-blocked-by-other-failure-never-played', playCallCount === 0, 'play call count: ' + playCallCount);
  assertTrue('barrier-blocked-by-other-failure-non-mutating', mergeCallCount === 0, 'merge call count: ' + mergeCallCount);

  // =====================================================================
  // Case 37: a non-barrier job that is merely STILL RUNNING (never failed)
  // is NOT a reason to withhold play — "barrier-a" is played exactly as
  // case 35a, refused as "barrier-started".
  // =====================================================================
  resetMr();
  resetPipeline('manual', {
    'barrier-a': 'manual',
    'barrier-b': 'success',
    ordinary: { status: 'running', allowFailure: false },
  });
  playCallCount = 0;
  playedJobIds = [];
  const otherStillRunningRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('barrier-other-running-still-plays-refused', otherStillRunningRes.isError === true, JSON.stringify(otherStillRunningRes));
  assertTrue('barrier-other-running-still-plays-rule', /\(barrier-started\)/.test(otherStillRunningRes.content[0].text), otherStillRunningRes.content[0].text);
  assertTrue('barrier-other-running-still-plays-played-once', playCallCount === 1, 'play call count: ' + playCallCount);

  // =====================================================================
  // Case 38: a non-barrier job that FAILED but is allow_failure:true is NOT
  // treated as a pipeline failure (GitLab itself does not fail the
  // pipeline for one either) — "barrier-a" is still played.
  // =====================================================================
  resetMr();
  resetPipeline('manual', {
    'barrier-a': 'manual',
    'barrier-b': 'success',
    ordinary: { status: 'failed', allowFailure: true },
  });
  playCallCount = 0;
  playedJobIds = [];
  const otherAllowFailureRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('barrier-other-allow-failure-still-plays-refused', otherAllowFailureRes.isError === true, JSON.stringify(otherAllowFailureRes));
  assertTrue('barrier-other-allow-failure-still-plays-rule', /\(barrier-started\)/.test(otherAllowFailureRes.content[0].text), otherAllowFailureRes.content[0].text);
  assertTrue('barrier-other-allow-failure-still-plays-played-once', playCallCount === 1, 'play call count: ' + playCallCount);

  // =====================================================================
  // Case 49 (agent-core Task #634): the ORDINARY pipeline-status leg waits
  // on a non-terminal head pipeline and genuinely POLLS MORE THAN ONCE
  // before resolving — mirrors #633's own still-running-then-success
  // pipeline_wait fixture, proven here through mr_merge itself. Both
  // declared barrier jobs are already green, so the barrier leg falls
  // through immediately; the MR's own embedded head_pipeline status is
  // "running" (non-terminal), so evaluatePipelineStatusLegWait's own poll
  // against GET /pipelines/:id takes over — flips to "success" on its
  // third read.
  // =====================================================================
  resetMr();
  resetPipeline('running', { 'barrier-a': 'success', 'barrier-b': 'success' });
  ordinaryPipelinePollMode = 'flip-after-two';
  ordinaryPipelinePollCount = 0;
  pipelinePoll.MR_MERGE_WAIT_BUDGET.timeoutSeconds = 3;
  pipelinePoll.MR_MERGE_WAIT_BUDGET.pollIntervalSeconds = 1;
  const waitsThenSucceedsRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('pipeline-wait-then-success-merges', waitsThenSucceedsRes.isError === false, JSON.stringify(waitsThenSucceedsRes));
  assertTrue('pipeline-wait-then-success-merge-called-once', mergeCallCount === 1, 'merge call count: ' + mergeCallCount);
  assertTrue(
    'pipeline-wait-then-success-genuinely-polled',
    ordinaryPipelinePollCount >= 3,
    'evaluatePipelineStatusLegWait did not genuinely poll past the first still-running read: pollCount=' + ordinaryPipelinePollCount,
  );

  // =====================================================================
  // Case 50 (agent-core Task #634): the ordinary pipeline-status leg's own
  // CEILING — a head pipeline that never leaves "running" produces a
  // DISTINCT outcome (rule "pipeline-running"), never collapsed into the
  // ordinary terminal-failure refusal (rule "pipeline") — "still running"
  // and "known and bad" are different facts. Non-mutating.
  // =====================================================================
  resetMr();
  resetPipeline('running', { 'barrier-a': 'success', 'barrier-b': 'success' });
  ordinaryPipelinePollMode = 'always-running';
  ordinaryPipelinePollCount = 0;
  pipelinePoll.MR_MERGE_WAIT_BUDGET.timeoutSeconds = 1;
  pipelinePoll.MR_MERGE_WAIT_BUDGET.pollIntervalSeconds = 1;
  const waitCeilingRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('pipeline-wait-ceiling-refused', waitCeilingRes.isError === true, JSON.stringify(waitCeilingRes));
  assertTrue('pipeline-wait-ceiling-distinct-rule', /\(pipeline-running\)/.test(waitCeilingRes.content[0].text), waitCeilingRes.content[0].text);
  assertTrue('pipeline-wait-ceiling-never-the-failure-rule', !/\(pipeline\)/.test(waitCeilingRes.content[0].text), waitCeilingRes.content[0].text);
  assertTrue('pipeline-wait-ceiling-says-call-again', /call mr_merge again/.test(waitCeilingRes.content[0].text), waitCeilingRes.content[0].text);
  assertTrue('pipeline-wait-ceiling-non-mutating', mergeCallCount === 0, 'merge call count: ' + mergeCallCount);

  // =====================================================================
  // Case 52 (agent-core Task #638, child of Issue #636): a head pipeline
  // resting in "manual" because of an UNDECLARED job (never a declared
  // barrier job — both barrier-a/barrier-b are already green) refuses
  // IMMEDIATELY, a DISTINCT rule ("pipeline-awaiting-action") naming the
  // real offender ("ordinary") — never "pipeline-running"/"call again",
  // which would be the wrong answer for a pipeline that will never move on
  // its own. The play endpoint is never called for an undeclared job.
  // =====================================================================
  resetMr();
  resetPipeline('manual', { 'barrier-a': 'success', 'barrier-b': 'success', ordinary: 'manual' });
  playCallCount = 0;
  playedJobIds = [];
  const awaitingActionRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('awaiting-action-refused', awaitingActionRes.isError === true, JSON.stringify(awaitingActionRes));
  assertTrue('awaiting-action-distinct-rule', /\(pipeline-awaiting-action\)/.test(awaitingActionRes.content[0].text), awaitingActionRes.content[0].text);
  assertTrue('awaiting-action-never-pipeline-running', !/\(pipeline-running\)/.test(awaitingActionRes.content[0].text), awaitingActionRes.content[0].text);
  assertTrue('awaiting-action-names-job', /ordinary/.test(awaitingActionRes.content[0].text), awaitingActionRes.content[0].text);
  assertTrue('awaiting-action-not-played', playCallCount === 0, 'play call count: ' + playCallCount);
  assertTrue('awaiting-action-non-mutating', mergeCallCount === 0, 'merge call count: ' + mergeCallCount);

  // =====================================================================
  // Case 52b (agent-core Task #638 rework r1, Reviewer Major finding): the
  // SAME shape, but the pipeline-status leg's OWN jobs read genuinely FAILS
  // (500) — still refuses as "pipeline-awaiting-action" (never an error,
  // never collapsed into any other rule), with waitingJobs:null in the
  // refusal's own extra payload, distinct from the already-covered case
  // where the job is named. The barrier leg's OWN (earlier) jobs fetch on
  // the same endpoint is left to succeed (call #1) — only call #2, the
  // pipeline-status leg's own extra fetch, fails, isolating the leg
  // actually under test.
  // =====================================================================
  resetMr();
  resetPipeline('manual', { 'barrier-a': 'success', 'barrier-b': 'success', ordinary: 'manual' });
  jobsGetCallCount = 0;
  jobsGetFailOnCall = 2;
  const awaitingActionJobsFailRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  jobsGetFailOnCall = 0;
  assertTrue('awaiting-action-jobs-fail-refused', awaitingActionJobsFailRes.isError === true, JSON.stringify(awaitingActionJobsFailRes));
  assertTrue('awaiting-action-jobs-fail-distinct-rule', /\(pipeline-awaiting-action\)/.test(awaitingActionJobsFailRes.content[0].text), awaitingActionJobsFailRes.content[0].text);
  assertTrue('awaiting-action-jobs-fail-null-jobs', /"waitingJobs":null/.test(awaitingActionJobsFailRes.content[0].text), awaitingActionJobsFailRes.content[0].text);
  assertTrue('awaiting-action-jobs-fail-non-mutating', mergeCallCount === 0, 'merge call count: ' + mergeCallCount);

  // =====================================================================
  // Case 53: the SAME shape, but "blocked" instead of "manual" — the other
  // awaiting-action status, same refusal rule.
  // =====================================================================
  resetMr();
  resetPipeline('blocked', { 'barrier-a': 'success', 'barrier-b': 'success', ordinary: 'blocked' });
  const awaitingActionBlockedRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('awaiting-action-blocked-refused', awaitingActionBlockedRes.isError === true, JSON.stringify(awaitingActionBlockedRes));
  assertTrue('awaiting-action-blocked-distinct-rule', /\(pipeline-awaiting-action\)/.test(awaitingActionBlockedRes.content[0].text), awaitingActionBlockedRes.content[0].text);
  assertTrue('awaiting-action-blocked-non-mutating', mergeCallCount === 0, 'merge call count: ' + mergeCallCount);

  // =====================================================================
  // Case 55 (agent-core Task #638 rework r1, Reviewer Major finding): an
  // UNRECOGNIZED future status on the head pipeline's own initial snapshot
  // must be classified "running" (never "awaiting-action", never
  // terminal-failure) — proceeds to the WAIT branch exactly like an
  // ordinary "running" pipeline, and its own ceiling produces
  // "pipeline-running", never a crash or a wrong rule.
  // =====================================================================
  resetMr();
  resetPipeline('totally-unknown-future-status', { 'barrier-a': 'success', 'barrier-b': 'success' });
  ordinaryPipelinePollMode = 'always-running';
  ordinaryPipelinePollCount = 0;
  pipelinePoll.MR_MERGE_WAIT_BUDGET.timeoutSeconds = 1;
  pipelinePoll.MR_MERGE_WAIT_BUDGET.pollIntervalSeconds = 1;
  const unknownStatusRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('unknown-status-refused', unknownStatusRes.isError === true, JSON.stringify(unknownStatusRes));
  assertTrue('unknown-status-is-pipeline-running', /\(pipeline-running\)/.test(unknownStatusRes.content[0].text), unknownStatusRes.content[0].text);
  assertTrue('unknown-status-never-awaiting-action', !/\(pipeline-awaiting-action\)/.test(unknownStatusRes.content[0].text), unknownStatusRes.content[0].text);
  assertTrue('unknown-status-non-mutating', mergeCallCount === 0, 'merge call count: ' + mergeCallCount);

  // =====================================================================
  // Case 54 (agent-core Task #638's own "mind the ordering case"): the
  // ordinary pipeline-status leg WAITS on a non-terminal head pipeline and
  // the SAME undeclared job flips to "manual" mid-wait — the wait loop
  // stops IMMEDIATELY on reaching the awaiting-action group (never treated
  // as "still running" until the call's own ceiling): rule
  // "pipeline-awaiting-action", reached genuinely mid-poll (pollCount
  // proves the loop actually polled more than once first), never
  // "pipeline-running".
  // =====================================================================
  resetMr();
  resetPipeline('running', { 'barrier-a': 'success', 'barrier-b': 'success', ordinary: 'manual' });
  ordinaryPipelinePollMode = 'flip-to-awaiting-action-after-two';
  ordinaryPipelinePollCount = 0;
  pipelinePoll.MR_MERGE_WAIT_BUDGET.timeoutSeconds = 5;
  pipelinePoll.MR_MERGE_WAIT_BUDGET.pollIntervalSeconds = 1;
  const waitThenAwaitingActionRes = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('wait-then-awaiting-action-refused', waitThenAwaitingActionRes.isError === true, JSON.stringify(waitThenAwaitingActionRes));
  assertTrue('wait-then-awaiting-action-distinct-rule', /\(pipeline-awaiting-action\)/.test(waitThenAwaitingActionRes.content[0].text), waitThenAwaitingActionRes.content[0].text);
  assertTrue('wait-then-awaiting-action-never-pipeline-running', !/\(pipeline-running\)/.test(waitThenAwaitingActionRes.content[0].text), waitThenAwaitingActionRes.content[0].text);
  assertTrue(
    'wait-then-awaiting-action-genuinely-polled',
    ordinaryPipelinePollCount >= 3,
    'evaluatePipelineStatusLegWait did not genuinely poll before reaching awaiting-action: pollCount=' + ordinaryPipelinePollCount,
  );
  assertTrue('wait-then-awaiting-action-non-mutating', mergeCallCount === 0, 'merge call count: ' + mergeCallCount);

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-merge.test.sh barrier cases passed (declared barrier jobs: all green merges / one ' +
      'entirely absent from the pipeline refuses as "barrier-broken" even on an aggregate "success" status / a ' +
      'failed declared job refuses as "barrier-failed" and posts an MR thread naming it with a link / an ' +
      'unplayed manual job is played and refuses as "barrier-started" without merging / a repeat call against the ' +
      'same still-running job refuses as "barrier-running" and never re-plays it / once every declared job is ' +
      'green the call merges, with the play endpoint called exactly once throughout / rework r1 on #624: an ' +
      'already-failed ORDINARY (non-barrier) job refuses on rule "pipeline" and the play endpoint is never called, ' +
      'while a merely-still-running ordinary job or one that failed with allow_failure:true is NOT a reason to ' +
      'withhold play — the barrier job is played in both of those cases exactly as it would be with no ordinary ' +
      'job in the picture at all, and (agent-core Task #634) the ordinary pipeline-status leg genuinely POLLS ' +
      'more than once on a non-terminal head pipeline before resolving to a merge, and its own ceiling reached ' +
      'while still non-terminal returns a DISTINCT, non-mutating outcome — rule "pipeline-running", never the ' +
      'terminal-failure rule "pipeline" — naming call mr_merge again, and (agent-core Task #638) a head pipeline ' +
      'sitting "manual"/"blocked" because of an UNDECLARED job refuses IMMEDIATELY with the distinct rule ' +
      '"pipeline-awaiting-action" naming the real offender, never "pipeline-running", whether reached on the ' +
      'initial snapshot or genuinely mid-wait, while a declared barrier job still sitting "manual" keeps ' +
      'producing today\'s barrier-started/barrier-running answers unchanged, plus (rework r1, Reviewer Major ' +
      'findings) a jobs read that genuinely FAILS still reaches "pipeline-awaiting-action" with waitingJobs:null ' +
      '(never an error, isolated from the barrier leg\'s own separate, successful jobs fetch on the same ' +
      'endpoint), and an UNRECOGNIZED future status on the pipeline\'s own initial snapshot is classified ' +
      '"running", never terminal, proceeding to the ordinary wait/ceiling exactly like a real "running" status)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF2

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER2"

# ===========================================================================
# RUNNER3 (agent-core Task #630, child of Issue #628) — mr_merge_checks: the
# read-only dry run. A THIRD, separate stub server/process (its own project
# config, own GraphQL endpoint for the host's mergeability-check list) for
# the same "context.cjs caches its config once per process" reason RUNNER2
# needed its own process.
#
# The load-bearing property under test is "one evaluator, two callers": for
# every fixture below where mrMerge.handler() would itself refuse on a
# specific leg, mrMergeChecks.handler() must report that SAME leg failing,
# with the SAME rule name and (where mr_merge's own refusal text embeds it)
# the SAME reason text — never a second, independently-derived verdict.
#
# Cases (continuing the numbering from RUNNER2 above):
#  39. Agree-leg-for-leg, missing approval: mrMerge.handler() refuses rule
#      "approval" with a specific message; mrMergeChecks.handler() on the
#      IDENTICAL fixture reports the "approval" leg status "fail" with the
#      IDENTICAL reason text, while every other leg is still evaluated
#      (unresolved-threads/closing-keyword/sha all "pass" — the dry run never
#      stops at the first failure).
#  40. Agree-leg-for-leg, missing qa::passed (requireQaPassed:true,
#      review::approved present): mrMergeChecks reports the SAME "approval"
#      rule, SAME reason text naming "qa::passed", that mrMerge itself would
#      refuse with — proving the combined review+qa check was not split into
#      two diverging implementations.
#  41. All-green: every leg reports "pass", summary.fail === 0 — and,
#      CRITICALLY, none of the merge/put/play/discussion-post endpoints was
#      ever called, even though mrMerge.handler() on this IDENTICAL fixture
#      would merge it.
#  42. No barrier declared: the "barrier" leg reports "not-applicable", never
#      "pass" — a leg this project's route never even ran must not read as a
#      green light.
#  43. Barrier declared, a job sitting "manual" (playable): the "barrier" leg
#      reports "fail" (rule "barrier-not-started"), and the play endpoint is
#      NEVER called — read-only means read-only, proven directly against the
#      one leg that could otherwise mutate.
#  44. Barrier declared, a job "failed": the "barrier" leg reports "fail"
#      (rule "barrier-failed"), its own reason text says explicitly no
#      thread was posted (dry run), and the discussions POST endpoint is
#      NEVER called.
#  45. Re-vendor MR, no review::approved label: the "approval" leg reports
#      "not-applicable" (never "pass" or "fail") — mirrors mr_merge's own
#      exemption exactly, without ever reaching the label check at all.
#  46. Host section: GraphQL reports a genuine mix of SUCCESS, CHECKING,
#      FAILED, INACTIVE and WARNING — every entry rendered VERBATIM
#      (identifier + status exactly as returned), none of them collapsed
#      into this tool's own pass/fail/not-applicable vocabulary, and never
#      merged into the "legs" array.
#  47. Host section unavailable (GraphQL transport error): host.available is
#      false with a non-empty error string, while `legs` is STILL fully
#      populated and the call itself still succeeds (isError:false) — a
#      failure to read the host's own opinion never breaks the whole dry
#      run.
#  52. Agent-core Task #638 (child of Issue #636): a head pipeline sitting
#      "manual" because of an undeclared job reports the "pipeline" leg
#      "fail" with the distinct rule "pipeline-awaiting-action", naming the
#      offender — the SAME rule mr_merge itself refuses on for the
#      identical fixture (agree-leg-for-leg) — via one extra, non-mutating
#      jobs read that never turns into a wait (still fast).
#  52b. Rework r1 (Reviewer Major finding): the SAME shape, but the pipeline
#      leg's OWN jobs read genuinely FAILS (500) — still "fail"/"pipeline-
#      awaiting-action", never breaking the dry run, with waitingJobs:null.
#      mr_merge_checks evaluates the pipeline leg BEFORE the barrier leg
#      (the opposite order from mr_merge's own gate), so it is the FIRST
#      jobs call that must fail here, not the second.
# ===========================================================================

RUNNER3="$WORK_DIR/run-checks.cjs"

cat > "$RUNNER3" <<'NODE_EOF3'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

const mrMerge = require(path.join(toolsDir, 'mr-merge.cjs'));
const mrMergeChecks = require(path.join(toolsDir, 'mr-merge-checks.cjs'));

const secretsDir = path.join(workDir, 'secrets-checks');
fs.mkdirSync(secretsDir, { recursive: true });
const TOKEN = 'test-stub-token-do-not-use-1234567890';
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

/** Finds one leg entry by its own `leg` key in a mr_merge_checks report. */
function legByName(report, name) {
  return report.legs.find((l) => l.leg === name);
}

const PROJECT_ID = 1;
const FULL_SHA = 'c1d2e3f4a5b6c1d2e3f4a5b6c1d2e3f4a5b6c1d2';
const PIPELINE_ID = 9101;

let jobsByName = new Map();
let pipelineStatus = 'success';
let playCallCount = 0;
let mergeCallCount = 0;
let putCallCount = 0;
let discussionBodies = [];
let graphqlChecks = [];
let graphqlShouldFail = false;
// agent-core Task #638 rework r1 — see RUNNER2's own identical declaration.
// GET /pipelines/:id status reads. The wait loop of mr_merge re-reads that resource on
// every poll, so a dry run that never waits must leave this at zero.
let ordinaryPipelinePollCount = 0;
let jobsGetCallCount = 0;
let jobsGetFailOnCall = 0;
// Task #864: the diffs repository/compare answers for the MR's base/head shas.
let notApplicableDiffs = [];

let nextJobId = 1;
function setJob(name, status, allowFailure) {
  const existing = jobsByName.get(name);
  const id = existing ? existing.id : nextJobId++;
  jobsByName.set(name, { id, name, status, web_url: 'http://127.0.0.1/job/' + id, allow_failure: allowFailure || false });
}

function resetPipeline(status, jobSpecs) {
  jobsByName = new Map();
  pipelineStatus = status;
  for (const [name, spec] of Object.entries(jobSpecs || {})) {
    if (spec && typeof spec === 'object') setJob(name, spec.status, spec.allowFailure);
    else setJob(name, spec);
  }
}

const MR_IID = 1;
let mrState;
function resetMr(overrides) {
  mrState = Object.assign(
    {
      id: MR_IID,
      iid: MR_IID,
      title: 'Add the thing',
      description: 'Nothing to see here.',
      state: 'opened',
      draft: true,
      source_branch: 'task/901-checks-probe',
      target_branch: 'main',
      labels: [],
      sha: FULL_SHA,
      blocking_discussions_resolved: true,
      web_url: 'http://127.0.0.1/mr/' + MR_IID,
      diff_refs: { base_sha: 'base', head_sha: 'head', start_sha: 'start' },
    },
    overrides || {},
  );
  mergeCallCount = 0;
  putCallCount = 0;
  playCallCount = 0;
  discussionBodies = [];
}

// #693: branch-currency leg stubs. The TARGET BRANCH NAME selects the scenario
// (MRs share one FULL_SHA, so a per-MR key is not possible on the compare
// side): "main" = up to date; "behind-main" = the target has a commit the
// source lacks; "api-fail-main" = branches GET answers 500; "cmp-fail-main"
// = compare answers 500; "cmp-shape-main" = compare answers a body with no
// commits array; "tip-shape-main" = branches answers no commit id.
// Shapes measured live (branch_get / branch_compare against this project).
const CURRENCY_TIPS = {
  main: '1111111111111111111111111111111111111111',
  'behind-main': '2222222222222222222222222222222222222222',
  'cmp-fail-main': '3333333333333333333333333333333333333333',
  'cmp-shape-main': '4444444444444444444444444444444444444444',
};
const currencyCompareCalls = []; // {from, to} of every currency compare the stub answered

function currencyStub(pathname, urlObj, method, json) {
  const brMatch = pathname.match(new RegExp('^/api/v4/projects/' + PROJECT_ID + '/repository/branches/([^/]+)$'));
  if (brMatch && method === 'GET') {
    const name = decodeURIComponent(brMatch[1]);
    if (name === 'api-fail-main') return json(500, { message: 'stub: branches failure' }) || true;
    if (name === 'tip-shape-main') return json(200, { name, commit: {} }) || true;
    if (CURRENCY_TIPS[name]) return json(200, { name, protected: true, default: true, commit: { id: CURRENCY_TIPS[name] } }) || true;
    return json(404, { message: 'stub: unknown branch ' + name }) || true;
  }
  if (pathname === '/api/v4/projects/' + PROJECT_ID + '/repository/compare' && method === 'GET') {
    const from = urlObj.searchParams.get('from');
    const to = urlObj.searchParams.get('to');
    // The review::not-applicable diff leg compares the MR's own base/head shas (resetMr's diff_refs).
    if (from === 'base' && to === 'head') return json(200, { commits: [], diffs: notApplicableDiffs.slice(0, 1000) }) || true;
    if (Object.values(CURRENCY_TIPS).includes(to)) {
      currencyCompareCalls.push({ from, to });
      if (to === CURRENCY_TIPS['cmp-fail-main']) return json(500, { message: 'stub: compare failure' }) || true;
      if (to === CURRENCY_TIPS['cmp-shape-main']) return json(200, { diffs: [] }) || true;
      if (to === CURRENCY_TIPS['behind-main']) return json(200, { commits: [{ id: to }], diffs: [] }) || true;
      return json(200, { commits: [], diffs: [] }) || true;
    }
  }
  return false;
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
    const mrBase = `/api/v4/projects/${PROJECT_ID}/merge_requests`;
    if (pathname === `${mrBase}/${MR_IID}/diffs` && method === 'GET') {
      return json(200, notApplicableDiffs, { 'X-Next-Page': '' });
    }

    function json(status, obj, extraHeaders) {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(obj));
    }

    if (currencyStub(pathname, urlObj, method, json)) return;

    // #949: the pipeline leg lists the source branch's push pipelines; none exist in these fixtures.
    if (pathname === `/api/v4/projects/${PROJECT_ID}/pipelines` && method === 'GET') return json(200, [], { 'X-Next-Page': '' });

    if (pathname === '/api/graphql' && method === 'POST') {
      if (graphqlShouldFail) return json(500, { message: 'stub: graphql transport failure' });
      return json(200, { data: { project: { mergeRequest: { mergeabilityChecks: graphqlChecks } } } });
    }

    if (pathname === `${mrBase}/${MR_IID}` && method === 'GET') {
      return json(200, Object.assign({}, mrState, { head_pipeline: { id: PIPELINE_ID, status: pipelineStatus, sha: FULL_SHA } }));
    }
    if (pathname === `${mrBase}/${MR_IID}` && method === 'PUT') {
      putCallCount += 1;
      if (parsed.title !== undefined) {
        mrState.title = parsed.title;
        mrState.draft = /^draft:|^wip:/i.test(String(parsed.title).trim());
      }
      return json(200, mrState);
    }

    if (pathname === `${mrBase}/${MR_IID}/discussions` && method === 'GET') {
      return json(200, [], { 'X-Next-Page': '' });
    }
    if (pathname === `${mrBase}/${MR_IID}/discussions` && method === 'POST') {
      discussionBodies.push(parsed.body);
      return json(201, { id: 'disc-checks-' + discussionBodies.length, notes: [{ id: 1, body: parsed.body, type: null }] });
    }

    if (pathname === `${mrBase}/${MR_IID}/commits` && method === 'GET') {
      return json(200, [{ id: 'commit-1', short_id: 'c1', title: 'A clean commit', message: 'A clean commit\n\nNo keyword here.' }], { 'X-Next-Page': '' });
    }

    const pipelineIdMatch = pathname.match(new RegExp(`^/api/v4/projects/${PROJECT_ID}/pipelines/(\\d+)$`));
    if (pipelineIdMatch && method === 'GET') {
      ordinaryPipelinePollCount += 1;
      return json(200, { id: Number(pipelineIdMatch[1]), status: pipelineStatus, web_url: 'http://127.0.0.1/pipeline/' + pipelineIdMatch[1] });
    }

    const jobsMatch = pathname.match(new RegExp(`^/api/v4/projects/${PROJECT_ID}/pipelines/(\\d+)/jobs$`));
    if (jobsMatch && method === 'GET') {
      // agent-core Task #638 rework r1 (Reviewer Major finding) — same
      // per-call-index toggle RUNNER2 uses, for the identical reason: a
      // blanket failure would also fail the barrier leg's own (earlier)
      // jobs fetch on this same endpoint before the pipeline leg's own
      // extra fetch is ever reached.
      jobsGetCallCount += 1;
      if (jobsGetFailOnCall !== 0 && jobsGetCallCount === jobsGetFailOnCall) {
        return json(500, { message: 'stub: jobs list transport failure' });
      }
      return json(200, Array.from(jobsByName.values()), { 'X-Next-Page': '' });
    }

    const playMatch = pathname.match(new RegExp(`^/api/v4/projects/${PROJECT_ID}/jobs/(\\d+)/play$`));
    if (playMatch && method === 'POST') {
      playCallCount += 1;
      return json(201, { id: Number(playMatch[1]), status: 'running' });
    }

    if (pathname === `${mrBase}/${MR_IID}/merge` && method === 'PUT') {
      mergeCallCount += 1;
      mrState.state = 'merged';
      mrState.merge_commit_sha = 'merged-' + parsed.sha;
      return json(200, mrState);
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
  process.env.MCP_GITLAB_HOST = host;
  process.env.MCP_GITLAB_PROJECT_ID = String(PROJECT_ID);
  process.env.MCP_GITLAB_ROLE = ROLE;
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  const configPath = path.join(workDir, 'merge-checks-config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: 'group/project',
      projectId: PROJECT_ID,
      defaultBranch: 'main',
      labels: { repo: 'repo::example' },
      roles: {},
      barrier: { jobs: ['barrier-a'] },
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = configPath;
  require(path.join(toolsDir, '..', 'context.cjs')).loadAndCacheProjectConfig();

  // =====================================================================
  // Case 39: agree-leg-for-leg — missing approval label.
  // =====================================================================
  resetMr({ labels: [] });
  resetPipeline('success', { 'barrier-a': 'success' });
  graphqlChecks = [];
  const gateRes39 = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('agree-approval-gate-refused', gateRes39.isError === true, JSON.stringify(gateRes39));
  assertTrue('agree-approval-gate-names-rule', /\(approval\)/.test(gateRes39.content[0].text), gateRes39.content[0].text);
  const checksRes39 = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('agree-approval-checks-ok', checksRes39.isError === false, JSON.stringify(checksRes39));
  const report39 = JSON.parse(checksRes39.content[0].text);
  const approvalLeg39 = legByName(report39, 'approval');
  assertTrue('agree-approval-checks-fail', approvalLeg39.status === 'fail', JSON.stringify(approvalLeg39));
  assertTrue('agree-approval-checks-rule', approvalLeg39.rule === 'approval', JSON.stringify(approvalLeg39));
  assertTrue(
    'agree-approval-checks-same-reason-text',
    gateRes39.content[0].text.indexOf(approvalLeg39.reason) !== -1,
    'gate text: ' + gateRes39.content[0].text + '\nchecks reason: ' + approvalLeg39.reason,
  );
  // The dry run never stops at the first failure — every other leg is still
  // evaluated, and a clean commit/discussion/sha fixture still reports pass.
  assertTrue('agree-approval-checks-other-legs-still-pass', legByName(report39, 'unresolved-threads').status === 'pass', JSON.stringify(report39.legs));
  assertTrue('agree-approval-checks-sha-still-pass', legByName(report39, 'sha').status === 'pass', JSON.stringify(report39.legs));
  assertTrue('agree-approval-checks-non-mutating', mergeCallCount === 0 && putCallCount === 0, 'merge=' + mergeCallCount + ' put=' + putCallCount);

  // =====================================================================
  // Case 40: agree-leg-for-leg — missing qa::passed (requireQaPassed:true,
  // review::approved present).
  // =====================================================================
  resetMr({ labels: ['review::approved'] });
  resetPipeline('success', { 'barrier-a': 'success' });
  const gateRes40 = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: true });
  assertTrue('agree-qa-gate-refused', gateRes40.isError === true, JSON.stringify(gateRes40));
  assertTrue('agree-qa-gate-names-rule', /\(approval\)/.test(gateRes40.content[0].text), gateRes40.content[0].text);
  assertTrue('agree-qa-gate-names-qa-label', /qa::passed/.test(gateRes40.content[0].text), gateRes40.content[0].text);
  const checksRes40 = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: true });
  const report40 = JSON.parse(checksRes40.content[0].text);
  const approvalLeg40 = legByName(report40, 'approval');
  assertTrue('agree-qa-checks-fail', approvalLeg40.status === 'fail', JSON.stringify(approvalLeg40));
  assertTrue('agree-qa-checks-names-qa-label', /qa::passed/.test(approvalLeg40.reason), approvalLeg40.reason);
  assertTrue(
    'agree-qa-checks-same-reason-text',
    gateRes40.content[0].text.indexOf(approvalLeg40.reason) !== -1,
    'gate text: ' + gateRes40.content[0].text + '\nchecks reason: ' + approvalLeg40.reason,
  );

  // =====================================================================
  // Case 41: all-green — every leg passes, summary.fail === 0, and NOTHING
  // is mutated even though mrMerge.handler() on this identical fixture would
  // merge it.
  // =====================================================================
  resetMr({ labels: ['review::approved'], draft: true });
  resetPipeline('success', { 'barrier-a': 'success' });
  graphqlChecks = [{ identifier: 'CI_MUST_PASS', status: 'SUCCESS' }];
  const checksRes41 = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('all-green-checks-ok', checksRes41.isError === false, JSON.stringify(checksRes41));
  const report41 = JSON.parse(checksRes41.content[0].text);
  assertTrue('all-green-summary-fail-zero', report41.summary.fail === 0, JSON.stringify(report41.summary));
  assertTrue('all-green-non-mutating-merge', mergeCallCount === 0, 'merge call count: ' + mergeCallCount);
  assertTrue('all-green-non-mutating-put', putCallCount === 0, 'put call count: ' + putCallCount);
  assertTrue('all-green-non-mutating-play', playCallCount === 0, 'play call count: ' + playCallCount);
  assertTrue('all-green-non-mutating-discussion', discussionBodies.length === 0, 'discussion post count: ' + discussionBodies.length);
  // Proof the fixture really was all-green under the real gate too — a dry
  // run reporting "clean" on a fixture the gate would actually refuse would
  // be exactly the "disagrees with the gate it describes" defect this Task
  // exists to prevent.
  const gateRes41 = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('all-green-gate-actually-merges', gateRes41.isError === false, JSON.stringify(gateRes41));
  resetMr({ labels: ['review::approved'], draft: true }); // undo the gate's own merge mutation for the next case
  resetPipeline('success', { 'barrier-a': 'success' });

  // =====================================================================
  // Case 42: no barrier declared for THIS call's own fixture is not
  // representable here (this process's config always declares one) — see
  // case 43 below for barrier PRESENT. The "not declared" shape is already
  // covered by RUNNER's own cases 1-31 above (a fresh process with no
  // "barrier" key at all), which this file's own header already documents
  // as byte-for-byte unchanged; mrMergeChecks shares the identical
  // evaluateBarrierLeg() that produces "not-applicable" for that shape, so
  // no separate live re-proof is needed here — asserted directly instead,
  // against evaluateBarrierLeg() itself, with no network at all.
  // =====================================================================
  const mergeGateLib = require(path.join(toolsDir, 'lib', 'merge-gate.cjs'));
  const noBarrierResult = await mergeGateLib.evaluateBarrierLeg({
    client: null, projectId: PROJECT_ID, pipelines: [{ id: 1, status: 'success', kind: 'head' }], barrierJobNames: [], mrIid: MR_IID, dryRun: true,
  });
  assertTrue('no-barrier-not-applicable', noBarrierResult.ok === true && noBarrierResult.notApplicable === true, JSON.stringify(noBarrierResult));

  // =====================================================================
  // Case 48 (Task #630 rework round 1, Reviewer Blocker finding on !675):
  // evaluateBarrierLeg() REQUIRES "dryRun" as an explicit boolean and THROWS
  // otherwise — the read-only boundary must fail CLOSED, never silently
  // toward the mutating branch on an omitted/malformed argument. Asserted
  // directly against the function, with no network at all: omitted entirely,
  // and a non-boolean truthy value, both throw; neither existing caller's
  // own literal `dryRun: true`/`dryRun: false` is affected (proven by every
  // other case in this file still passing unmodified).
  // =====================================================================
  let dryRunOmittedThrew = false;
  let dryRunOmittedMessage = '';
  try {
    await mergeGateLib.evaluateBarrierLeg({
      client: null, projectId: PROJECT_ID, pipelines: [{ id: 1, status: 'success', kind: 'head' }], barrierJobNames: ['barrier-a'], mrIid: MR_IID,
      // "dryRun" deliberately omitted.
    });
  } catch (e) {
    dryRunOmittedThrew = true;
    dryRunOmittedMessage = e.message;
  }
  assertTrue('dry-run-omitted-throws', dryRunOmittedThrew === true, 'evaluateBarrierLeg() did not throw when "dryRun" was omitted entirely');
  assertTrue('dry-run-omitted-message-names-dry-run', /dryRun/.test(dryRunOmittedMessage), dryRunOmittedMessage);

  let dryRunStringThrew = false;
  try {
    await mergeGateLib.evaluateBarrierLeg({
      client: null, projectId: PROJECT_ID, pipelines: [{ id: 1, status: 'success', kind: 'head' }], barrierJobNames: ['barrier-a'], mrIid: MR_IID,
      dryRun: 'true', // a truthy STRING, not a boolean — must still throw, never silently treated as true
    });
  } catch (e) {
    dryRunStringThrew = true;
  }
  assertTrue('dry-run-non-boolean-throws', dryRunStringThrew === true, 'evaluateBarrierLeg() did not throw when "dryRun" was a non-boolean truthy value');

  // =====================================================================
  // #693: mr_merge_checks reports the branch-currency leg — "pass" when the
  // branch carries the tip (case 41's fixture, asserted here), "fail" with
  // both shas when behind — and stays read-only either way.
  // =====================================================================
  assertTrue('currency-checks-pass-row', legByName(report41, 'branch-currency').status === 'pass', JSON.stringify(legByName(report41, 'branch-currency')));
  resetMr({ labels: ['review::approved'], target_branch: 'behind-main' });
  resetPipeline('success', { 'barrier-a': 'success' });
  const checksBehind = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  const reportBehind = JSON.parse(checksBehind.content[0].text);
  const currencyBehindLeg = legByName(reportBehind, 'branch-currency');
  assertTrue('currency-checks-behind-fail', currencyBehindLeg.status === 'fail' && currencyBehindLeg.rule === 'branch-currency', JSON.stringify(currencyBehindLeg));
  assertTrue(
    'currency-checks-behind-names-shas',
    currencyBehindLeg.reason.includes(FULL_SHA) && currencyBehindLeg.reason.includes(CURRENCY_TIPS['behind-main']),
    JSON.stringify(currencyBehindLeg),
  );
  assertTrue('currency-checks-behind-non-mutating', mergeCallCount === 0 && putCallCount === 0 && playCallCount === 0, 'mutation counts');

  // =====================================================================
  // Case 43: barrier declared, a job sitting "manual" (playable) — the
  // "barrier" leg reports "fail" (rule "barrier-not-started"), and the play
  // endpoint is NEVER called.
  // =====================================================================
  resetMr({ labels: ['review::approved'] });
  resetPipeline('manual', { 'barrier-a': 'manual' });
  const checksRes43 = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  const report43 = JSON.parse(checksRes43.content[0].text);
  const barrierLeg43 = legByName(report43, 'barrier');
  assertTrue('barrier-playable-checks-fail', barrierLeg43.status === 'fail', JSON.stringify(barrierLeg43));
  assertTrue('barrier-playable-checks-rule', barrierLeg43.rule === 'barrier-not-started', JSON.stringify(barrierLeg43));
  assertTrue('barrier-playable-checks-never-played', playCallCount === 0, 'play call count: ' + playCallCount);

  // =====================================================================
  // Case 44: barrier declared, a job "failed" — the "barrier" leg reports
  // "fail" (rule "barrier-failed"), its own reason names "dry run", and the
  // discussions POST endpoint is NEVER called.
  // =====================================================================
  resetMr({ labels: ['review::approved'] });
  resetPipeline('failed', { 'barrier-a': 'failed' });
  const checksRes44 = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  const report44 = JSON.parse(checksRes44.content[0].text);
  const barrierLeg44 = legByName(report44, 'barrier');
  assertTrue('barrier-failed-checks-fail', barrierLeg44.status === 'fail', JSON.stringify(barrierLeg44));
  assertTrue('barrier-failed-checks-rule', barrierLeg44.rule === 'barrier-failed', JSON.stringify(barrierLeg44));
  assertTrue('barrier-failed-checks-names-dry-run', /dry run/.test(barrierLeg44.reason), barrierLeg44.reason);
  assertTrue('barrier-failed-checks-never-posted', discussionBodies.length === 0, 'discussion post count: ' + discussionBodies.length);

  // =====================================================================
  // Case 45: re-vendor MR, no review::approved — the "approval" leg reports
  // "not-applicable", never "pass" or "fail".
  // =====================================================================
  resetMr({ labels: [], source_branch: 'chore/agent-core-v2.0.2' });
  resetPipeline('success', { 'barrier-a': 'success' });
  const checksRes45 = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  const report45 = JSON.parse(checksRes45.content[0].text);
  const approvalLeg45 = legByName(report45, 'approval');
  assertTrue('revendor-checks-approval-not-applicable', approvalLeg45.status === 'not-applicable', JSON.stringify(approvalLeg45));

  // =====================================================================
  // Case 46: host section — a genuine mix of all five statuses, rendered
  // verbatim, never collapsed into this tool's own vocabulary.
  // =====================================================================
  resetMr({ labels: ['review::approved'] });
  resetPipeline('success', { 'barrier-a': 'success' });
  graphqlChecks = [
    { identifier: 'CI_MUST_PASS', status: 'SUCCESS' },
    { identifier: 'DISCUSSIONS_NOT_RESOLVED', status: 'CHECKING' },
    { identifier: 'CONFLICT', status: 'FAILED' },
    { identifier: 'MERGE_TIME', status: 'INACTIVE' },
    { identifier: 'CI_MUST_PASS_2', status: 'WARNING' },
  ];
  const checksRes46 = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  const report46 = JSON.parse(checksRes46.content[0].text);
  assertTrue('host-available', report46.host.available === true, JSON.stringify(report46.host));
  assertTrue('host-checks-count', report46.host.checks.length === 5, JSON.stringify(report46.host.checks));
  for (const expected of graphqlChecks) {
    const found = report46.host.checks.find((c) => c.identifier === expected.identifier);
    assertTrue('host-checks-verbatim-' + expected.identifier, found && found.status === expected.status, JSON.stringify(found));
  }
  assertTrue('host-never-in-legs', report46.legs.every((l) => l.leg !== 'host'), JSON.stringify(report46.legs.map((l) => l.leg)));

  // =====================================================================
  // Case 47: host section unavailable — a genuine transport failure never
  // breaks the whole dry run; `legs` is still fully populated.
  // =====================================================================
  graphqlShouldFail = true;
  const checksRes47 = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('host-unavailable-call-still-ok', checksRes47.isError === false, JSON.stringify(checksRes47));
  const report47 = JSON.parse(checksRes47.content[0].text);
  assertTrue('host-unavailable-available-false', report47.host.available === false, JSON.stringify(report47.host));
  assertTrue('host-unavailable-error-non-empty', typeof report47.host.error === 'string' && report47.host.error.length > 0, JSON.stringify(report47.host));
  assertTrue('host-unavailable-legs-still-full', report47.legs.length === 24, JSON.stringify(report47.legs));
  graphqlShouldFail = false;

  // =====================================================================
  // Case 51 (agent-core Task #634, this Task's own §5): mr_merge_checks is
  // a READ-ONLY DRY RUN and must NEVER start waiting — a non-terminal head
  // pipeline reports the pipeline leg "fail" (rule "pipeline") IMMEDIATELY,
  // the same shape it always reported before this Task, never "not yet
  // terminal, waiting". Asserted two ways so a future regression that made
  // this dry run share mr_merge's own waiting leg would be CAUGHT, not
  // merely slow: (a) the leg's own reported rule/status, and (b) the stub
  // saw zero GET /pipelines/:id status polls (a wait loop re-reads it on every
  // poll; no wall-clock bound, that flakes under load) - a dry run that started
  // blocking would make this assertion fail outright, not just run slower.
  // =====================================================================
  resetMr({ labels: ['review::approved'] });
  resetPipeline('running', { 'barrier-a': 'success' });
  ordinaryPipelinePollCount = 0;
  const checksRes51 = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('dry-run-never-waits-ok', checksRes51.isError === false, JSON.stringify(checksRes51));
  const report51 = JSON.parse(checksRes51.content[0].text);
  const pipelineLeg51 = legByName(report51, 'pipeline');
  assertTrue('dry-run-never-waits-pipeline-fails-immediately', pipelineLeg51.status === 'fail', JSON.stringify(pipelineLeg51));
  assertTrue('dry-run-never-waits-pipeline-rule', pipelineLeg51.rule === 'pipeline', JSON.stringify(pipelineLeg51));
  assertTrue(
    'dry-run-never-waits-no-poll',
    ordinaryPipelinePollCount === 0,
    'mr_merge_checks polled the pipeline status ' + ordinaryPipelinePollCount + ' time(s) against a non-terminal head pipeline - it must never wait at all',
  );

  // =====================================================================
  // Case 52 (agent-core Task #638, child of Issue #636): a head pipeline
  // sitting "manual" because of an UNDECLARED job (barrier-a is already
  // green) reports the "pipeline" leg "fail" with the DISTINCT rule
  // "pipeline-awaiting-action", naming the real offender — the SAME rule
  // mr_merge itself refuses on, proving the two callers still agree. This
  // dry run makes one extra, non-mutating jobs GET to name the job, but
  // still never waits (fast, same discipline case 51 already proves).
  // =====================================================================
  resetMr({ labels: ['review::approved'] });
  resetPipeline('manual', { 'barrier-a': 'success', ordinary: 'manual' });
  ordinaryPipelinePollCount = 0;
  const checksRes52 = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('awaiting-action-checks-ok', checksRes52.isError === false, JSON.stringify(checksRes52));
  const report52 = JSON.parse(checksRes52.content[0].text);
  const pipelineLeg52 = legByName(report52, 'pipeline');
  assertTrue('awaiting-action-checks-fail', pipelineLeg52.status === 'fail', JSON.stringify(pipelineLeg52));
  assertTrue('awaiting-action-checks-rule', pipelineLeg52.rule === 'pipeline-awaiting-action', JSON.stringify(pipelineLeg52));
  assertTrue('awaiting-action-checks-names-job', /ordinary/.test(pipelineLeg52.reason), pipelineLeg52.reason);
  assertTrue(
    'awaiting-action-checks-still-no-poll',
    ordinaryPipelinePollCount === 0,
    'mr_merge_checks polled the pipeline status ' + ordinaryPipelinePollCount + ' time(s) against an awaiting-action head pipeline - the extra jobs read must never turn into a wait',
  );
  assertTrue('awaiting-action-checks-never-played', playCallCount === 0, 'play call count: ' + playCallCount);
  assertTrue('awaiting-action-checks-non-mutating', mergeCallCount === 0 && putCallCount === 0, 'merge=' + mergeCallCount + ' put=' + putCallCount);
  // Agree-leg-for-leg against the real gate's own refusal text (the same
  // discipline cases 39/40 above already establish for the approval leg).
  const gateRes52 = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue('awaiting-action-gate-refused', gateRes52.isError === true, JSON.stringify(gateRes52));
  assertTrue('awaiting-action-gate-same-rule', /\(pipeline-awaiting-action\)/.test(gateRes52.content[0].text), gateRes52.content[0].text);

  // =====================================================================
  // Case 52b (agent-core Task #638 rework r1, Reviewer Major finding): the
  // SAME shape as case 52, but the pipeline leg's OWN jobs read genuinely
  // FAILS (500) — still reports "fail"/"pipeline-awaiting-action" (never
  // breaking the whole dry run), with a null "waitingJobs" in its own
  // extra payload. UNLIKE mr_merge's own leg order, mr_merge_checks
  // evaluates the pipeline leg BEFORE the barrier leg (see
  // mr-merge-checks.cjs's own leg order) — so it is call #1, not #2, that
  // must fail here; the barrier leg's own (later) jobs fetch on the same
  // endpoint is left to succeed afterward.
  // =====================================================================
  resetMr({ labels: ['review::approved'] });
  resetPipeline('manual', { 'barrier-a': 'success', ordinary: 'manual' });
  jobsGetCallCount = 0;
  jobsGetFailOnCall = 1;
  const checksRes52b = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  jobsGetFailOnCall = 0;
  assertTrue('awaiting-action-jobs-fail-checks-ok', checksRes52b.isError === false, JSON.stringify(checksRes52b));
  const report52b = JSON.parse(checksRes52b.content[0].text);
  const pipelineLeg52b = legByName(report52b, 'pipeline');
  assertTrue('awaiting-action-jobs-fail-checks-fail', pipelineLeg52b.status === 'fail', JSON.stringify(pipelineLeg52b));
  assertTrue('awaiting-action-jobs-fail-checks-rule', pipelineLeg52b.rule === 'pipeline-awaiting-action', JSON.stringify(pipelineLeg52b));
  assertTrue('awaiting-action-jobs-fail-checks-null-jobs', pipelineLeg52b.extra && pipelineLeg52b.extra.waitingJobs === null, JSON.stringify(pipelineLeg52b));

  // =====================================================================
  // Task #864 (MCP-CONF-14): mr_merge_checks reports the SAME list and source
  // as mr_merge for a refused review::not-applicable diff. The cached config
  // is set directly (its validation is covered by
  // tests/mcp-gitlab-project-config.test.sh); built-in default first, then
  // a configured list.
  // =====================================================================
  const ctxForLogic = require(path.join(toolsDir, '..', 'context.cjs'));
  resetMr({ labels: ['review::not-applicable'], changes_count: '1' });
  resetPipeline('success', { 'barrier-a': 'success' });
  notApplicableDiffs = [{ old_path: 'tooling/x', new_path: 'tooling/x' }];
  const checksLogicDefault = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  const diffLegDefault = legByName(JSON.parse(checksLogicDefault.content[0].text), 'not-applicable-diff');
  assertTrue('checks-logic-default-fails', diffLegDefault.status === 'fail', JSON.stringify(diffLegDefault));
  assertTrue(
    'checks-logic-default-names-list-and-source',
    /tooling\/, core\/, stack\/, bootstrap\.sh; list source: built-in default/.test(diffLegDefault.reason),
    JSON.stringify(diffLegDefault),
  );
  ctxForLogic.getProjectConfig().reviewNotApplicable = { logicPaths: ['src/', 'build.gradle'] };
  notApplicableDiffs = [{ old_path: 'src/a.js', new_path: 'docs/a.js' }];
  const checksLogicConfig = await mrMergeChecks.handler({ mrIid: MR_IID, requireQaPassed: false });
  const diffLegConfig = legByName(JSON.parse(checksLogicConfig.content[0].text), 'not-applicable-diff');
  assertTrue('checks-logic-config-fails', diffLegConfig.status === 'fail', JSON.stringify(diffLegConfig));
  assertTrue(
    'checks-logic-config-names-list-and-source',
    /\(src\/, build\.gradle; list source: config\)/.test(diffLegConfig.reason),
    JSON.stringify(diffLegConfig),
  );
  const gateLogicConfig = await mrMerge.handler({ mrIid: MR_IID, requireQaPassed: false });
  assertTrue(
    'checks-logic-config-agrees-with-mr-merge',
    gateLogicConfig.isError === true && gateLogicConfig.content[0].text.includes('(src/, build.gradle; list source: config)'),
    JSON.stringify(gateLogicConfig),
  );
  delete ctxForLogic.getProjectConfig().reviewNotApplicable;
  notApplicableDiffs = [];

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-merge.test.sh mr_merge_checks cases passed (agree-leg-for-leg against mr_merge\'s own ' +
      'refusal text for a missing approval label and a missing qa::passed label, the dry run never stops at the ' +
      'first failure, an all-green fixture proven non-mutating against merge/put/play/discussion-post endpoints ' +
      'while the identical fixture genuinely merges under the real gate, a not-declared barrier reports ' +
      '"not-applicable" never "pass", a playable declared barrier job reports "fail" without ever being played, a ' +
      'failed declared barrier job reports "fail" naming "dry run" without ever posting a thread, a re-vendor MR\'s ' +
      'approval leg reports "not-applicable", the host mergeability-check section renders SUCCESS/CHECKING/FAILED/' +
      'INACTIVE/WARNING verbatim and never folds into the legs array, a host GraphQL failure is reported ' +
      'in-section without breaking the rest of the dry run, (rework r1, Reviewer Blocker finding) ' +
      'evaluateBarrierLeg() throws rather than silently defaulting toward the mutating branch when its own ' +
      '"dryRun" argument is omitted entirely or given as a non-boolean truthy value, and (agent-core Task #634) ' +
      'a non-terminal head pipeline reports the pipeline leg "fail" IMMEDIATELY, never waiting — proven both by ' +
      'the reported rule and by a zero status-poll count, so a future regression sharing mr_merge\'s own waiting ' +
      'leg with this dry run would be caught outright, not merely observed as slower, and (agent-core Task #638) ' +
      'a head pipeline sitting "manual" because of an undeclared job reports the pipeline leg "fail" with the ' +
      'distinct rule "pipeline-awaiting-action" naming the real offender — agreeing leg-for-leg with mr_merge\'s ' +
      'own refusal, making one extra non-mutating jobs read that never turns into a wait, plus (rework r1, ' +
      'Reviewer Major finding) the identical jobs read genuinely FAILING still reports "pipeline-awaiting-action" ' +
      'with waitingJobs:null, never breaking the dry run)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF3

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER3"
