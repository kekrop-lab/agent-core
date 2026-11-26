#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the mr_* tool family (#255, child of the mcp-gitlab server Issue
# #248): tools/mr-create.cjs, tools/mr-update.cjs, tools/mr-thread-create.cjs,
# tools/mr-thread-reply.cjs, tools/mr-thread-resolve.cjs, tools/mr-get.cjs,
# tools/mr-list.cjs, tools/mr-discussions.cjs, and their shared
# tools/lib/mr-support.cjs + tools/lib/closing-keywords.cjs helpers. Same
# shape and spirit as tests/mcp-gitlab-labels-provision.test.sh: deliberately
# at the repository ROOT, outside every vendored layer (core/, tooling/,
# stack/*) — nothing here is added to .claude/instructions.yml and the drift
# manifest does not grow. Runs against the WORKING TREE copy of
# tooling/mcp-gitlab/, not a vendored one. Picked up by the shared
# tests-core CI job (#250) with no further wiring — this Task adds no CI
# job and edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Self-contained: NO real network call and NO real GitLab token — a stub
# HTTP GitLab server is started in-process (Node stdlib `http`, loopback,
# ephemeral port) and a throwaway PAT file is written into a scratch
# directory, exactly like tests/mcp-gitlab-client.test.sh's own stub.
#
# Cases, per #255's own Oracle line:
#   1. mr_create: draft enforced even when the caller asks otherwise
#      (draft:false, an unprefixed title) — the stub still stores/returns a
#      "Draft: "-prefixed title and draft:true.
#   (#692: mr_create/mr_update also refuse a non-Latin-script letter in the
#   title/description, incl. a carried-over untouched field; accept
#   non-ASCII punctuation and Latin diacritics.)
#   2. mr_create: refuses a closing keyword in the title, and separately in
#      the description's "why" part — never reaching the stub's POST.
#   3. mr_create: refuses a sourceBranch matching neither the task- nor the
#      release-branch pattern; accepts a genuine task branch AND a genuine
#      release branch.
#   4. mr_update: content-only change succeeds and is verified; refuses a
#      closing keyword introduced via a title-only change (checked against
#      the FINAL combined title+description, i.e. the untouched description
#      is still part of what gets scanned) and via a description-only
#      change (checked against the untouched, already-clean title).
#  4b. mr_update (#282): a COMBINED title+description update verifies BOTH
#      fields off ONE re-fetch — a mangled title is caught even when the
#      description matches, and a mangled description is caught even when
#      the title matches (the former one-field-per-call narrowing this Task
#      removes let the non-description field through unverified); a clean
#      combined update still succeeds, proving the two refusals are a real
#      fence rather than a permanently broken combined path.
#  4c. mr_update (#642, fixing #640): draft-state PRESERVATION, read from the
#      MR as it stood before the write, never forced into "always draft" —
#      a non-draft MR's description-only update succeeds and stays
#      non-draft (the !126 reproduction: the pre-fix code reported this as
#      REFUSED even though the write landed); a non-draft MR's title update
#      is sent to the stub WITHOUT a "Draft: " prefix and the MR stays
#      non-draft; a draft MR's title update still gets the prefix applied,
#      unchanged from before; and when the stub itself flips the MR's draft
#      state as a side effect of the PUT, the result says the write WAS
#      applied and names both the before/after draft states — the word
#      "refused" never appears in that result.
#   5. mr_thread_create: a positioned thread whose stub response type is
#      "DiffNote" succeeds; a positioned thread against a stub that
#      (mis)behaves like the known failure mode and returns type:null FAILS
#      the call even though the POST itself returned 201; a file-level
#      (unpositioned) thread succeeds without ever asserting DiffNote.
#   6. mr_thread_reply: never asserts DiffNote — succeeds against a stub
#      note whose type is null.
#   7. mr_discussions: computes the unresolved count correctly by counting
#      threads, while the stub's own MR resource reports
#      blocking_discussions_resolved:true regardless (this tool never even
#      fetches the MR resource, so it cannot be fooled by that field).
#   8. mr_thread_resolve and mr_get/mr_list smoke-tested for basic success.
#   9. closing-keywords.cjs's buildHitRegex() fails CLOSED (throws
#      ClosingKeywordSourceError naming the real file it read) rather than
#      degrading into an empty, always-matches-nothing pattern, against an
#      absent guard script, an unreadable-or-empty one (a directory, and an
#      empty file, respectively), one present but with ONLY its KEYWORD_RE
#      assignment reshaped, one present but with ONLY its REF_RE assignment
#      reshaped (kept as two independent fixtures, never combined into one —
#      #255 review round 2, MR !285 Major finding: a combined fixture let a
#      REF_RE-only regression pass undetected because buildHitRegex's
#      KEYWORD_RE lookup runs first and already throws), and one present,
#      correctly shell-quoted and non-empty on BOTH variables but with
#      semantically wrong or empty values that parse cleanly yet derive a
#      pattern that cannot recognise its own canonical closing-keyword shape
#      (#255 review round 2, MR !285 Major finding: this state let real
#      closing-keyword text like "Closes #123" through completely unrefused).
#
# Usage: sh tests/mcp-gitlab-mr.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-MR-19 — mr_label_verify handler refuses any action but "add" before any network call
#   MCP-MR-1 — mr_discussions counts threads
#   MCP-MR-3 — an anchored thread must come back as a DiffNote
#   MCP-MR-4 — English-only, no closing keyword, no NUL in MR text
#   MCP-MR-5 — mr_update verifies every changed field with one re-fetch
#   MCPT-21 - mr_create always creates a Draft with source-branch removal forced, and refuses while an open MR exists for the source branch
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
TOOLS_DIR="$MCP_DIR/tools"

for f in mr-create.cjs mr-label-verify.cjs mr-update.cjs mr-thread-create.cjs mr-thread-reply.cjs mr-thread-resolve.cjs mr-get.cjs mr-list.cjs mr-discussions.cjs; do
  [ -f "$TOOLS_DIR/$f" ] || { echo "ERROR: tool module not found at $TOOLS_DIR/$f" >&2; exit 1; }
done
[ -f "$TOOLS_DIR/lib/mr-support.cjs" ] || { echo "ERROR: shared lib not found at $TOOLS_DIR/lib/mr-support.cjs" >&2; exit 1; }
[ -f "$TOOLS_DIR/lib/closing-keywords.cjs" ] || { echo "ERROR: shared lib not found at $TOOLS_DIR/lib/closing-keywords.cjs" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-mr-test.$$)"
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

const mrCreate = require(path.join(toolsDir, 'mr-create.cjs'));
const mrUpdate = require(path.join(toolsDir, 'mr-update.cjs'));
const mrThreadCreate = require(path.join(toolsDir, 'mr-thread-create.cjs'));
const mrThreadReply = require(path.join(toolsDir, 'mr-thread-reply.cjs'));
const mrThreadResolve = require(path.join(toolsDir, 'mr-thread-resolve.cjs'));
const mrGet = require(path.join(toolsDir, 'mr-get.cjs'));
const mrList = require(path.join(toolsDir, 'mr-list.cjs'));
const mrDiscussions = require(path.join(toolsDir, 'mr-discussions.cjs'));
const mrLabelVerify = require(path.join(toolsDir, 'mr-label-verify.cjs'));
const closingKeywords = require(path.join(toolsDir, 'lib', 'closing-keywords.cjs'));

const secretsDir = path.join(workDir, 'secrets');
fs.mkdirSync(secretsDir, { recursive: true });
const TOKEN = 'test-stub-token-do-not-use-1234567890';
// A real policy.cjs ROLES value, never an invented one — this whole family
// now resolves role/host/projectId/secretsDir from the session's own
// environment (../context.cjs), exactly like every mr_* tool itself does
// post-#258; there is no "tools/call" argument left to carry a role at all.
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
// An MR iid on which the stub deliberately drops a requested position and
// returns a plain (type:null) note anyway — modelling the exact known
// failure mode of the retired shell recipe ("glab api -f
// 'position[...]=...' ... silently posts a plain, unpositioned note"), the
// one mr_thread_create exists to close.
const DROP_ANCHOR_MR_IID = 999;
// An MR seeded directly as non-draft (#642, fixing #640) — the shape of
// every chore/agent-core-vX.Y.Z bump-MR sync-instructions.sh opens, which is
// never a draft to begin with. mr_create always forces a draft (case 1), so
// this is the only way this suite gets a genuine non-draft MR to update.
const NON_DRAFT_MR_IID = 997;

let nextIid = 100;
let nextDiscussionId = 1;
const mrs = new Map(); // iid -> mr object
const discussionsByMr = new Map(); // iid -> array of discussion objects

// #282: mr_update now verifies EVERY field it actually changes (title AND
// description together, one re-fetch, two comparisons) instead of the
// former one-field-per-call narrowing. `lastPutMrIid` marks which mrIid the
// MOST RECENT PUT touched; the mangle toggles below apply ONLY to the very
// next GET for that SAME iid — i.e. exactly the automatic post-write verify
// re-fetch gitlab.cjs's own performVerification makes right after the PUT,
// never mr_update's own EARLIER "fetch current MR" GET (which happens
// BEFORE the PUT, so lastPutMrIid cannot match it yet).
let lastPutMrIid = null;
let mangleNextMrTitleRefetch = false;
let mangleNextMrDescriptionRefetch = false;
// #642: models a GitLab response that flips the MR's own draft state as a
// side effect of the very PUT this call sent — irrespective of what the PUT
// itself asked for. Applies to exactly the next PUT, on whichever iid it
// targets, then resets itself (same one-shot shape as the mangle toggles
// above).
let forceDraftFlipOnNextPut = false;

function draftFromTitle(title) {
  return /^draft:|^wip:/i.test(String(title || '').trim());
}

function makeDiscussion(body, position) {
  const id = 'disc-' + nextDiscussionId;
  nextDiscussionId += 1;
  const note = {
    id: nextDiscussionId,
    body,
    type: position ? 'DiffNote' : null,
    resolvable: true,
    resolved: false,
  };
  return { id, individual_note: !position, notes: [note] };
}

// Counts every request the stub sees, so a case can prove a refusal made no network call.
let requestCount = 0;

const server = http.createServer((req, res) => {
  requestCount += 1;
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

    // ---- create ------------------------------------------------------
    if (method === 'POST' && pathname === base) {
      const iid = nextIid;
      nextIid += 1;
      const mr = {
        id: iid,
        iid,
        title: parsed.title,
        description: parsed.description,
        source_branch: parsed.source_branch,
        target_branch: parsed.target_branch,
        state: 'opened',
        draft: draftFromTitle(parsed.title),
        remove_source_branch: parsed.remove_source_branch === true,
        diff_refs: { base_sha: 'base-sha-1', head_sha: 'head-sha-1', start_sha: 'start-sha-1' },
        blocking_discussions_resolved: true, // deliberately misleading — see mr_discussions case
        web_url: `http://127.0.0.1/mr/${iid}`,
      };
      mrs.set(iid, mr);
      discussionsByMr.set(iid, []);
      json(201, mr);
      return;
    }

    // ---- list ----------------------------------------------------------
    if (method === 'GET' && pathname === base) {
      let list = Array.from(mrs.values());
      const sb = urlObj.searchParams.get('source_branch');
      const tb = urlObj.searchParams.get('target_branch');
      const state = urlObj.searchParams.get('state');
      if (sb) list = list.filter((m) => m.source_branch === sb);
      if (tb) list = list.filter((m) => m.target_branch === tb);
      if (state && state !== 'all') list = list.filter((m) => m.state === state);
      // TASK #343: mr_list (fetchAllPages/restPaginated) now reads
      // X-Next-Page rather than the response's own length to decide "last
      // page".
      json(200, list, { 'X-Next-Page': '' });
      return;
    }

    const mrMatch = pathname.match(new RegExp('^' + base + '/(\\d+)$'));
    if (mrMatch) {
      const iid = Number(mrMatch[1]);
      const mr = mrs.get(iid);
      if (!mr) return json(404, { message: 'not found in stub' });
      if (method === 'GET') {
        // Only the GET immediately following a PUT to THIS iid is eligible
        // to be mangled — see the toggle declarations' own comment above.
        if (iid === lastPutMrIid) {
          lastPutMrIid = null;
          if (mangleNextMrTitleRefetch || mangleNextMrDescriptionRefetch) {
            const echoed = Object.assign({}, mr);
            if (mangleNextMrTitleRefetch) echoed.title = mr.title + ' MANGLED-ON-ECHO';
            if (mangleNextMrDescriptionRefetch) echoed.description = mr.description + ' MANGLED-ON-ECHO';
            mangleNextMrTitleRefetch = false;
            mangleNextMrDescriptionRefetch = false;
            return json(200, echoed);
          }
        }
        return json(200, mr);
      }
      if (method === 'PUT') {
        if (parsed.title !== undefined) {
          mr.title = parsed.title;
          mr.draft = draftFromTitle(parsed.title);
        }
        if (parsed.description !== undefined) mr.description = parsed.description;
        if (parsed.remove_source_branch !== undefined) mr.remove_source_branch = parsed.remove_source_branch;
        if (forceDraftFlipOnNextPut) {
          mr.draft = !mr.draft;
          forceDraftFlipOnNextPut = false;
        }
        lastPutMrIid = iid;
        return json(200, mr);
      }
    }

    const discussionsListMatch = pathname.match(new RegExp('^' + base + '/(\\d+)/discussions$'));
    if (discussionsListMatch) {
      const iid = Number(discussionsListMatch[1]);
      if (method === 'POST') {
        const list = discussionsByMr.get(iid) || [];
        const dropAnchor = iid === DROP_ANCHOR_MR_IID;
        const discussion = makeDiscussion(parsed.body, parsed.position && !dropAnchor);
        list.push(discussion);
        discussionsByMr.set(iid, list);
        return json(201, discussion);
      }
      if (method === 'GET') {
        // TASK #343: mr_discussions/countUnresolvedDiscussions
        // (fetchAllPages/restPaginated) now read X-Next-Page rather than
        // the response's own length to decide "last page".
        return json(200, discussionsByMr.get(iid) || [], { 'X-Next-Page': '' });
      }
    }

    const discussionMatch = pathname.match(new RegExp('^' + base + '/(\\d+)/discussions/([^/]+)$'));
    if (discussionMatch) {
      const iid = Number(discussionMatch[1]);
      const discId = discussionMatch[2];
      const list = discussionsByMr.get(iid) || [];
      const discussion = list.find((d) => d.id === discId);
      if (!discussion) return json(404, { message: 'not found in stub' });
      if (method === 'GET') return json(200, discussion);
      if (method === 'PUT') {
        // "stubborn-*" discussion ids model a server response this tool must
        // not silently trust: the PUT succeeds (200) but deliberately does
        // NOT actually resolve the note, unlike every other discussion id.
        if (parsed.resolved === true && !discId.startsWith('stubborn-')) {
          discussion.notes.forEach((n) => {
            if (n.resolvable) n.resolved = true;
          });
        }
        return json(200, discussion);
      }
    }

    const replyMatch = pathname.match(new RegExp('^' + base + '/(\\d+)/discussions/([^/]+)/notes$'));
    if (replyMatch && method === 'POST') {
      const iid = Number(replyMatch[1]);
      const discId = replyMatch[2];
      const list = discussionsByMr.get(iid) || [];
      const discussion = list.find((d) => d.id === discId);
      if (!discussion) return json(404, { message: 'not found in stub' });
      const note = { id: nextDiscussionId, body: parsed.body, type: null, resolvable: true, resolved: false };
      nextDiscussionId += 1;
      discussion.notes.push(note);
      return json(201, note);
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
  // #577: mr_create's source-branch check now reads this project's own
  // config (context.cjs's getProjectConfig()) for naming["extra-branches"].
  // getProjectConfig() throws unless loadAndCacheProjectConfig() ran first
  // — normally server.cjs's own main() does this before any "tools/call" is
  // ever answered; this harness calls tool handlers directly (never through
  // server.cjs), so it must do the same startup step itself. Since
  // agent-core Task #578, an absent MCP_GITLAB_PROJECT_CONFIG is FATAL at
  // that priming call, so this file — which is not about naming/config at
  // all — now points it at a minimal config with "naming: {}" (no
  // extra-branches key): behaviour for every case below stays exactly what
  // it already was, since a config carrying no extra-branches key is the
  // same no-widening baseline the absent-config path used to exercise.
  const mrConfigPath = path.join(workDir, 'mr-project-config.json');
  fs.writeFileSync(
    mrConfigPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: 'group/project',
      projectId: PROJECT_ID,
      defaultBranch: 'main',
      labels: { repo: 'repo::example' },
      roles: {},
      naming: {},
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = mrConfigPath;
  require(path.join(toolsDir, '..', 'context.cjs')).loadAndCacheProjectConfig();
  const base = {};

  // Seed the drop-anchor MR directly on the stub — it exists purely to model
  // the server-side "position silently dropped" failure mode and is never
  // created through mr_create.
  mrs.set(DROP_ANCHOR_MR_IID, {
    id: DROP_ANCHOR_MR_IID,
    iid: DROP_ANCHOR_MR_IID,
    title: 'Draft: pre-seeded for the dropped-anchor case',
    description: 'n/a',
    source_branch: 'task/999-drop-anchor',
    target_branch: 'master',
    state: 'opened',
    draft: true,
    diff_refs: { base_sha: 'base-sha-1', head_sha: 'head-sha-1', start_sha: 'start-sha-1' },
    blocking_discussions_resolved: true,
    web_url: 'http://127.0.0.1/mr/' + DROP_ANCHOR_MR_IID,
  });
  discussionsByMr.set(DROP_ANCHOR_MR_IID, []);

  // Seed a genuine non-draft MR directly on the stub (#642) — the shape of
  // a chore/agent-core-vX.Y.Z bump-MR, never opened through mr_create
  // (which always forces draft, case 1 below).
  mrs.set(NON_DRAFT_MR_IID, {
    id: NON_DRAFT_MR_IID,
    iid: NON_DRAFT_MR_IID,
    title: 'Re-vendor .claude/ from the public mirror at v1.0.0',
    description: 'n/a',
    source_branch: 'chore/agent-core-v1.0.0',
    target_branch: 'master',
    state: 'opened',
    draft: false,
    remove_source_branch: false,
    diff_refs: { base_sha: 'base-sha-1', head_sha: 'head-sha-1', start_sha: 'start-sha-1' },
    blocking_discussions_resolved: true,
    web_url: 'http://127.0.0.1/mr/' + NON_DRAFT_MR_IID,
  });
  discussionsByMr.set(NON_DRAFT_MR_IID, []);

  // =====================================================================
  // Case 1: draft enforced even when the caller asks otherwise.
  // =====================================================================
  const createRes = await mrCreate.handler(
    Object.assign({}, base, {
      sourceBranch: 'task/255-mcp-merge-requests-threads',
      targetBranch: 'master',
      title: 'Add mr_* tools',
      description: { why: 'Part of the mcp-gitlab MR/thread family.', refs: [255] },
      draft: false, // "asks otherwise" — must be ignored, never trusted
    }),
  );
  assertTrue('create-not-error', createRes.isError === false, 'unexpected refusal: ' + JSON.stringify(createRes));
  const createdIidMatch = /!(\d+)/.exec(createRes.content[0].text);
  const mrIid = createdIidMatch ? Number(createdIidMatch[1]) : null;
  assertTrue('create-parsed-iid', mrIid !== null, 'could not parse created iid from: ' + createRes.content[0].text);
  const storedMr = mrs.get(mrIid);
  assertTrue('create-stub-title-draft-prefixed', /^draft:/i.test(storedMr.title), 'stub stored title: ' + storedMr.title);
  assertTrue('create-stub-draft-true', storedMr.draft === true, 'stub stored draft=' + storedMr.draft);
  assertTrue('create-source-branch-removal-forced', storedMr.remove_source_branch === true, 'stub stored remove_source_branch=' + storedMr.remove_source_branch);
  assertTrue(
    'create-description-has-refs',
    storedMr.description.indexOf('Refs: #255') !== -1,
    'stub stored description: ' + storedMr.description,
  );
  assertTrue(
    'create-blocking-discussions-resolved-misleading',
    storedMr.blocking_discussions_resolved === true,
    'test setup: stub MR must report blocking_discussions_resolved:true regardless',
  );

  // =====================================================================
  // Case 2: closing-keyword refusal at create — title, then description.
  // =====================================================================
  const mrCountBeforeKeywordCases = mrs.size;
  const titleKeywordRes = await mrCreate.handler(
    Object.assign({}, base, {
      sourceBranch: 'task/255-mcp-merge-requests-threads',
      targetBranch: 'master',
      title: 'Closes #255 add mr tools',
      description: { why: 'harmless' },
    }),
  );
  assertTrue('create-refuses-title-closing-keyword', titleKeywordRes.isError === true, 'expected a refusal: ' + JSON.stringify(titleKeywordRes));
  assertTrue(
    'create-title-keyword-names-rule',
    /closing-keyword/i.test(titleKeywordRes.content[0].text),
    titleKeywordRes.content[0].text,
  );

  const descKeywordRes = await mrCreate.handler(
    Object.assign({}, base, {
      sourceBranch: 'task/255-mcp-merge-requests-threads',
      targetBranch: 'master',
      title: 'Add mr tools',
      description: { why: 'This Fixes #12 as well.' },
    }),
  );
  assertTrue('create-refuses-description-closing-keyword', descKeywordRes.isError === true, JSON.stringify(descKeywordRes));
  assertTrue(
    'create-no-mr-created-on-keyword-refusal',
    mrs.size === mrCountBeforeKeywordCases,
    'a refused create still created an MR on the stub',
  );

  // =====================================================================
  // Case 3: source-branch naming — refused, task-branch accepted, and a
  // release-branch accepted too.
  // =====================================================================
  const badBranchRes = await mrCreate.handler(
    Object.assign({}, base, {
      sourceBranch: 'totally-not-a-conventional-branch',
      targetBranch: 'master',
      title: 'Add mr tools',
      description: { why: 'harmless' },
    }),
  );
  assertTrue('create-refuses-bad-source-branch', badBranchRes.isError === true, JSON.stringify(badBranchRes));
  assertTrue('create-bad-branch-names-rule', /source-branch/i.test(badBranchRes.content[0].text), badBranchRes.content[0].text);

  const releaseBranchRes = await mrCreate.handler(
    Object.assign({}, base, {
      sourceBranch: 'chore/release-v1.2.3',
      targetBranch: 'master',
      title: 'Release v1.2.3',
      description: { why: 'harmless' },
    }),
  );
  assertTrue('create-accepts-release-branch', releaseBranchRes.isError === false, JSON.stringify(releaseBranchRes));

  // =====================================================================
  // Case 3a (MCPT-21): an OPEN MR on the same source branch refuses the
  // create, naming its iid and URL; a branch whose only MRs are merged or
  // closed still gets a new one.
  // =====================================================================
  const mrCountBeforeDupCase = mrs.size;
  const dupRes = await mrCreate.handler(
    Object.assign({}, base, {
      sourceBranch: 'task/255-mcp-merge-requests-threads',
      targetBranch: 'master',
      title: 'Second MR for the same branch',
      description: { why: 'harmless' },
    }),
  );
  assertTrue('create-refuses-open-duplicate', dupRes.isError === true, JSON.stringify(dupRes));
  assertTrue(
    'create-duplicate-names-iid-and-url',
    dupRes.content[0].text.indexOf('!' + mrIid) !== -1 && dupRes.content[0].text.indexOf('http://127.0.0.1/mr/' + mrIid) !== -1,
    dupRes.content[0].text,
  );
  assertTrue('create-duplicate-creates-nothing', mrs.size === mrCountBeforeDupCase, 'a refused duplicate still created an MR');

  for (const [state, iid, branch] of [
    ['merged', 995, 'task/995-only-merged'],
    ['closed', 996, 'task/996-only-closed'],
  ]) {
    mrs.set(iid, {
      id: iid, iid, title: 'old', description: 'n/a', source_branch: branch, target_branch: 'master',
      state, draft: false, web_url: 'http://127.0.0.1/mr/' + iid,
    });
    discussionsByMr.set(iid, []);
    const reRes = await mrCreate.handler(
      Object.assign({}, base, { sourceBranch: branch, targetBranch: 'master', title: 'New MR', description: { why: 'harmless' } }),
    );
    assertTrue('create-allowed-after-' + state, reRes.isError === false, JSON.stringify(reRes));
  }

  // =====================================================================
  // Case 3b: NUL-byte rejection — each tool
  // implements this check independently (no shared helper), so each is
  // exercised on its own rather than assuming one covers the rest.
  // =====================================================================
  const NUL = String.fromCharCode(0);
  const mrCountBeforeNulCase = mrs.size;
  const nulTitleRes = await mrCreate.handler(
    Object.assign({}, base, {
      sourceBranch: 'task/255-mcp-merge-requests-threads',
      targetBranch: 'master',
      title: 'Bad title' + NUL,
      description: { why: 'harmless' },
    }),
  );
  assertTrue('create-refuses-nul-title', nulTitleRes.isError === true, JSON.stringify(nulTitleRes));
  assertTrue('create-nul-names-invariant', /NUL byte/.test(nulTitleRes.content[0].text), nulTitleRes.content[0].text);
  assertTrue('create-no-mr-created-on-nul-refusal', mrs.size === mrCountBeforeNulCase, 'a refused NUL create still created an MR');

  // =====================================================================
  // Case 3c (#692): MR title/description are English — a letter of a
  // non-Latin script refuses BOTH tools; punctuation/symbols/diacritics do
  // not. The non-ASCII test text is built with String.fromCodePoint, so these
  // cases do not depend on file-encoding handling.
  // =====================================================================
  const cp = (...codes) => String.fromCodePoint(...codes);
  const CYR_TITLE = cp(0x414, 0x43e, 0x431) + ' mr tools'; // Cyrillic letters
  const CYR_WHY = 'Why: ' + cp(0x43f, 0x43e, 0x447, 0x435, 0x43c, 0x443) + '.'; // Cyrillic letters
  const mrCountBeforeLatinCase = mrs.size;
  const cyrTitleCreate = await mrCreate.handler(
    Object.assign({}, base, {
      sourceBranch: 'task/255-mcp-merge-requests-threads',
      targetBranch: 'master',
      title: CYR_TITLE,
      description: { why: 'harmless' },
    }),
  );
  assertTrue('create-refuses-non-latin-title', cyrTitleCreate.isError === true, JSON.stringify(cyrTitleCreate));
  assertTrue(
    'create-non-latin-title-message',
    /MR title and description are English; no MR is created or changed/.test(cyrTitleCreate.content[0].text) &&
      /U\+0414/.test(cyrTitleCreate.content[0].text) &&
      /title/.test(cyrTitleCreate.content[0].text),
    cyrTitleCreate.content[0].text,
  );
  const cyrDescCreate = await mrCreate.handler(
    Object.assign({}, base, {
      sourceBranch: 'task/255-mcp-merge-requests-threads',
      targetBranch: 'master',
      title: 'Add mr tools',
      description: { why: CYR_WHY },
    }),
  );
  assertTrue('create-refuses-non-latin-description', cyrDescCreate.isError === true, JSON.stringify(cyrDescCreate));
  assertTrue('create-non-latin-description-code-point', /U\+043F/.test(cyrDescCreate.content[0].text), cyrDescCreate.content[0].text);
  assertTrue('create-no-mr-created-on-non-latin-refusal', mrs.size === mrCountBeforeLatinCase, 'a refused non-Latin create still created an MR');

  // Punctuation, symbols and a Latin letter with a diacritic are NOT refused
  // (em-dash, curly quotes, arrow, multiplication sign, "naive" with a diaeresis).
  const punctCreate = await mrCreate.handler(
    Object.assign({}, base, {
      sourceBranch: 'task/255-punctuation-case',
      targetBranch: 'master',
      title: 'Add mr tools ' + cp(0x2014) + ' ' + cp(0x201c) + 'quoted' + cp(0x201d),
      description: { why: 'Arrow ' + cp(0x2192) + ' and 2 ' + cp(0xd7) + ' 3, na' + cp(0xef) + 've caf' + cp(0xe9) + '.' },
    }),
  );
  assertTrue('create-accepts-non-ascii-punctuation-and-diacritics', punctCreate.isError === false, JSON.stringify(punctCreate));

  // =====================================================================
  // Case 4: mr_update — content-only success, and closing-keyword refusal
  // checked against the FINAL combined title+description either way.
  // =====================================================================
  const updateOkRes = await mrUpdate.handler(
    Object.assign({}, base, { mrIid, description: { why: 'Updated why text.', refs: [255, 262] } }),
  );
  assertTrue('update-ok', updateOkRes.isError === false, JSON.stringify(updateOkRes));
  assertTrue(
    'update-persisted',
    mrs.get(mrIid).description.indexOf('Updated why text.') !== -1,
    'stub description after update: ' + mrs.get(mrIid).description,
  );
  assertTrue('update-still-draft', mrs.get(mrIid).draft === true, 'draft flipped by a content-only update');

  const beforeTitleKeywordUpdate = mrs.get(mrIid).title;
  const updateTitleKeywordRes = await mrUpdate.handler(
    Object.assign({}, base, { mrIid, title: 'Resolves #255 update' }),
  );
  assertTrue('update-refuses-title-closing-keyword', updateTitleKeywordRes.isError === true, JSON.stringify(updateTitleKeywordRes));
  assertTrue(
    'update-title-keyword-not-persisted',
    mrs.get(mrIid).title === beforeTitleKeywordUpdate,
    'a refused title update still changed the stub',
  );

  const updateDescKeywordRes = await mrUpdate.handler(
    Object.assign({}, base, { mrIid, description: { why: 'Implements #12 right here.' } }),
  );
  assertTrue('update-refuses-description-closing-keyword', updateDescKeywordRes.isError === true, JSON.stringify(updateDescKeywordRes));

  const updateNothingRes = await mrUpdate.handler(Object.assign({}, base, { mrIid }));
  assertTrue('update-refuses-nothing-to-update', updateNothingRes.isError === true, JSON.stringify(updateNothingRes));
  assertTrue('update-nothing-names-reason', /nothing to update/i.test(updateNothingRes.content[0].text), updateNothingRes.content[0].text);

  // MCP-MR-19: mr_label_verify is add-only — the handler itself refuses any action other than "add"
  // before any network call (the role narrowing in policy.cjs is a separate, earlier layer).
  const requestsBeforeLabelRemove = requestCount;
  const labelRemoveRes = await mrLabelVerify.handler(Object.assign({}, base, { mrIid, action: 'remove', label: 'review::approved' }));
  assertTrue('label-verify-refuses-remove', labelRemoveRes.isError === true, JSON.stringify(labelRemoveRes));
  assertTrue('label-verify-remove-says-add-only', /may only ADD/.test(labelRemoveRes.content[0].text), labelRemoveRes.content[0].text);
  assertTrue('label-verify-remove-no-network', requestCount === requestsBeforeLabelRemove, 'a refused remove still reached the stub: ' + (requestCount - requestsBeforeLabelRemove) + ' request(s)');

  const beforeNulTitleUpdate = mrs.get(mrIid).title;
  const updateNulRes = await mrUpdate.handler(Object.assign({}, base, { mrIid, title: 'Bad' + NUL + 'title' }));
  assertTrue('update-refuses-nul-title', updateNulRes.isError === true, JSON.stringify(updateNulRes));
  assertTrue('update-nul-not-persisted', mrs.get(mrIid).title === beforeNulTitleUpdate, 'a refused NUL title update still changed the stub');

  // Case 4a (#692): mr_update refuses a non-Latin letter in the new title or
  // description, and — like the closing-keyword check — in the field this
  // call does NOT change (carried over from the current MR).
  const beforeLatinUpdate = { title: mrs.get(mrIid).title, description: mrs.get(mrIid).description };
  const updCyrTitle = await mrUpdate.handler(Object.assign({}, base, { mrIid, title: CYR_TITLE }));
  assertTrue('update-refuses-non-latin-title', updCyrTitle.isError === true, JSON.stringify(updCyrTitle));
  assertTrue(
    'update-non-latin-title-message',
    /MR title and description are English; no MR is created or changed/.test(updCyrTitle.content[0].text) &&
      /U\+0414/.test(updCyrTitle.content[0].text),
    updCyrTitle.content[0].text,
  );
  const updCyrDesc = await mrUpdate.handler(Object.assign({}, base, { mrIid, description: { why: CYR_WHY } }));
  assertTrue('update-refuses-non-latin-description', updCyrDesc.isError === true, JSON.stringify(updCyrDesc));
  assertTrue(
    'update-non-latin-not-persisted',
    mrs.get(mrIid).title === beforeLatinUpdate.title && mrs.get(mrIid).description === beforeLatinUpdate.description,
    'a refused non-Latin update still changed the stub',
  );
  const updPunct = await mrUpdate.handler(
    Object.assign({}, base, { mrIid, title: 'Update ' + cp(0x2014) + ' na' + cp(0xef) + 've ' + cp(0x2192) + ' ok', description: { why: 'Fine ' + cp(0x201c) + 'quotes' + cp(0x201d) + ' ' + cp(0xd7) + ' 2.' } }),
  );
  assertTrue('update-accepts-non-ascii-punctuation-and-diacritics', updPunct.isError === false, JSON.stringify(updPunct));
  // Untouched-field carry-over: the stored description is made non-Latin
  // out-of-band; a title-only update must still be refused.
  const savedDescription = mrs.get(mrIid).description;
  mrs.get(mrIid).description = CYR_WHY;
  const updCarryOver = await mrUpdate.handler(Object.assign({}, base, { mrIid, title: 'Plain English title' }));
  assertTrue('update-refuses-carried-over-non-latin-description', updCarryOver.isError === true, JSON.stringify(updCarryOver));
  assertTrue(
    'update-carried-over-message-names-stored-field-and-fix',
    /stored description \(which you did not send in this call\)/.test(updCarryOver.content[0].text) &&
      /pass a corrected description in this same call/.test(updCarryOver.content[0].text) &&
      /^ERROR: mr_update refused: \(english-only\) MR title and description are English; no MR is created or changed\./.test(updCarryOver.content[0].text),
    updCarryOver.content[0].text,
  );
  assertTrue(
    'update-sent-field-message-has-no-stored-wording',
    !/stored/.test(updCyrTitle.content[0].text) && /Rewrite the title in English/.test(updCyrTitle.content[0].text),
    updCyrTitle.content[0].text,
  );
  mrs.get(mrIid).description = savedDescription;

  // =====================================================================
  // Case 4b (#282): a COMBINED title+description update now verifies BOTH
  // fields off the SAME re-fetch, not only the description (the former
  // one-field-per-call narrowing this Task removes). Two independent
  // mangle cases prove each field's own check actually fires — mangling
  // only the title must be caught even though the description matches, and
  // vice versa; neither field can hide behind the other passing.
  // =====================================================================
  mangleNextMrTitleRefetch = true;
  const updateCombinedTitleMismatchRes = await mrUpdate.handler(
    Object.assign({}, base, {
      mrIid,
      title: 'Combined update title A',
      description: { why: 'Combined update description A.', refs: [255] },
    }),
  );
  assertTrue(
    'update-combined-catches-title-mismatch',
    updateCombinedTitleMismatchRes.isError === true &&
      /post-write verification failed \(field: title\)/.test(updateCombinedTitleMismatchRes.content[0].text),
    'mr_update did not catch a mangled TITLE in a combined title+description update: ' +
      JSON.stringify(updateCombinedTitleMismatchRes),
  );

  mangleNextMrDescriptionRefetch = true;
  const updateCombinedDescMismatchRes = await mrUpdate.handler(
    Object.assign({}, base, {
      mrIid,
      title: 'Combined update title B',
      description: { why: 'Combined update description B.', refs: [255] },
    }),
  );
  assertTrue(
    'update-combined-catches-description-mismatch',
    updateCombinedDescMismatchRes.isError === true &&
      /post-write verification failed \(field: description\)/.test(updateCombinedDescMismatchRes.content[0].text),
    'mr_update did not catch a mangled DESCRIPTION in a combined title+description update: ' +
      JSON.stringify(updateCombinedDescMismatchRes),
  );

  // Sanity: the SAME combined shape genuinely succeeds once nothing is
  // mangled — proving the two refusals above are a real fence catching a
  // real disagreement, not a permanently-broken combined update.
  const updateCombinedOkRes = await mrUpdate.handler(
    Object.assign({}, base, {
      mrIid,
      title: 'Combined update title C',
      description: { why: 'Combined update description C.', refs: [255] },
    }),
  );
  assertTrue('update-combined-ok', updateCombinedOkRes.isError === false, JSON.stringify(updateCombinedOkRes));
  assertTrue(
    'update-combined-title-persisted',
    mrs.get(mrIid).title === 'Draft: Combined update title C', // mr_update always re-prefixes a changed title (SKILL/mr-update.cjs's own ensureDraftTitle)
    mrs.get(mrIid).title,
  );
  assertTrue(
    'update-combined-description-persisted',
    mrs.get(mrIid).description.indexOf('Combined update description C.') !== -1,
    mrs.get(mrIid).description,
  );

  // =====================================================================
  // Case 4c (#642, fixing #640): draft-state PRESERVATION.
  // =====================================================================

  // (i) non-draft MR + description-only update -> OK, stays non-draft. The
  // !126 reproduction: the pre-fix code reported this as REFUSED
  // ("no longer a draft") even though the write landed.
  const nonDraftDescRes = await mrUpdate.handler(
    Object.assign({}, base, {
      mrIid: NON_DRAFT_MR_IID,
      description: { why: 'Non-draft description update (#640 repro).' },
    }),
  );
  assertTrue('update-non-draft-description-ok', nonDraftDescRes.isError === false, JSON.stringify(nonDraftDescRes));
  assertTrue(
    'update-non-draft-description-persisted',
    mrs.get(NON_DRAFT_MR_IID).description.indexOf('Non-draft description update (#640 repro).') !== -1,
    'stub description after update: ' + mrs.get(NON_DRAFT_MR_IID).description,
  );
  assertTrue(
    'update-non-draft-stays-non-draft',
    mrs.get(NON_DRAFT_MR_IID).draft === false,
    'draft flipped by a description-only update on a non-draft MR: ' + mrs.get(NON_DRAFT_MR_IID).draft,
  );

  // (ii) non-draft MR + title update -> the PUT carries the title WITHOUT a
  // "Draft: " prefix, and the MR stays non-draft.
  const nonDraftTitleRes = await mrUpdate.handler(
    Object.assign({}, base, { mrIid: NON_DRAFT_MR_IID, title: 'Bump agent-core to v1.1.0' }),
  );
  assertTrue('update-non-draft-title-ok', nonDraftTitleRes.isError === false, JSON.stringify(nonDraftTitleRes));
  assertTrue(
    'update-non-draft-title-no-prefix',
    mrs.get(NON_DRAFT_MR_IID).title === 'Bump agent-core to v1.1.0',
    'stub title after update: ' + mrs.get(NON_DRAFT_MR_IID).title,
  );
  assertTrue(
    'update-non-draft-title-stays-non-draft',
    mrs.get(NON_DRAFT_MR_IID).draft === false,
    'a title update with no Draft: prefix flipped draft to: ' + mrs.get(NON_DRAFT_MR_IID).draft,
  );

  // (iii) draft MR + title update -> the prefix is still applied, unchanged
  // from before this Task (also proven above by case 4b's own
  // "update-combined-title-persisted"; re-asserted here as its own
  // dedicated, easy-to-find case per #642's "Done when" list).
  const draftTitleRes = await mrUpdate.handler(Object.assign({}, base, { mrIid, title: 'Draft-preservation title check' }));
  assertTrue('update-draft-title-ok', draftTitleRes.isError === false, JSON.stringify(draftTitleRes));
  assertTrue(
    'update-draft-title-prefix-applied',
    mrs.get(mrIid).title === 'Draft: Draft-preservation title check',
    'stub title after update: ' + mrs.get(mrIid).title,
  );
  assertTrue('update-draft-stays-draft', mrs.get(mrIid).draft === true, 'stub draft flag after update: ' + mrs.get(mrIid).draft);

  // (iv) the fake server flips draft state on PUT (a description-only
  // update on the non-draft MR, so nothing mr_update itself sent could
  // explain the flip) -> the result says the write WAS applied and names
  // both the before/after draft states, and never uses the word "refused".
  forceDraftFlipOnNextPut = true;
  const draftFlipRes = await mrUpdate.handler(
    Object.assign({}, base, {
      mrIid: NON_DRAFT_MR_IID,
      description: { why: 'This update triggers a server-side draft flip.' },
    }),
  );
  assertTrue('update-draft-flip-is-error', draftFlipRes.isError === true, JSON.stringify(draftFlipRes));
  assertTrue(
    'update-draft-flip-never-says-refused',
    !/refused/i.test(draftFlipRes.content[0].text),
    draftFlipRes.content[0].text,
  );
  assertTrue(
    'update-draft-flip-names-both-states',
    /was draft: false/i.test(draftFlipRes.content[0].text) && /now draft: true/i.test(draftFlipRes.content[0].text),
    draftFlipRes.content[0].text,
  );
  assertTrue(
    'update-draft-flip-write-applied',
    mrs.get(NON_DRAFT_MR_IID).description.indexOf('This update triggers a server-side draft flip.') !== -1,
    'stub description after the flip case: ' + mrs.get(NON_DRAFT_MR_IID).description,
  );

  // =====================================================================
  // Case 5: mr_thread_create — positioned success, dropped-anchor failure,
  // file-level success.
  // =====================================================================
  const positionedRes = await mrThreadCreate.handler(
    Object.assign({}, base, { mrIid, body: 'Please fix this line.', position: { newPath: 'src/foo.js', newLine: 12 } }),
  );
  assertTrue('thread-create-positioned-ok', positionedRes.isError === false, JSON.stringify(positionedRes));
  const positionedDiscussions = discussionsByMr.get(mrIid);
  const lastPositioned = positionedDiscussions[positionedDiscussions.length - 1];
  assertTrue('thread-create-positioned-is-diffnote', lastPositioned.notes[0].type === 'DiffNote', JSON.stringify(lastPositioned));

  const droppedAnchorRes = await mrThreadCreate.handler(
    Object.assign({}, base, {
      mrIid: DROP_ANCHOR_MR_IID,
      body: 'This anchor will be silently dropped by the stub.',
      position: { newPath: 'src/foo.js', newLine: 5 },
    }),
  );
  assertTrue('thread-create-dropped-anchor-fails', droppedAnchorRes.isError === true, JSON.stringify(droppedAnchorRes));
  assertTrue(
    'thread-create-dropped-anchor-names-diffnote',
    /DiffNote/.test(droppedAnchorRes.content[0].text),
    droppedAnchorRes.content[0].text,
  );

  const fileLevelRes = await mrThreadCreate.handler(Object.assign({}, base, { mrIid, body: 'A file-level finding.' }));
  assertTrue('thread-create-file-level-ok', fileLevelRes.isError === false, JSON.stringify(fileLevelRes));

  const discussionCountBeforeNul = (discussionsByMr.get(mrIid) || []).length;
  const nulThreadRes = await mrThreadCreate.handler(Object.assign({}, base, { mrIid, body: 'Bad' + NUL + 'body' }));
  assertTrue('thread-create-refuses-nul-body', nulThreadRes.isError === true, JSON.stringify(nulThreadRes));
  assertTrue(
    'thread-create-no-discussion-on-nul-refusal',
    (discussionsByMr.get(mrIid) || []).length === discussionCountBeforeNul,
    'a refused NUL thread_create still created a discussion on the stub',
  );

  // =====================================================================
  // Case 6: mr_thread_reply — never asserts DiffNote.
  // =====================================================================
  const discussionForReply = positionedDiscussions[0];
  const replyRes = await mrThreadReply.handler(
    Object.assign({}, base, { mrIid, discussionId: discussionForReply.id, body: 'Acknowledged, fixing now.' }),
  );
  assertTrue('thread-reply-ok', replyRes.isError === false, JSON.stringify(replyRes));
  assertTrue(
    'thread-reply-appended',
    discussionForReply.notes[discussionForReply.notes.length - 1].body === 'Acknowledged, fixing now.',
    JSON.stringify(discussionForReply),
  );

  const replyNoteCountBeforeNul = discussionForReply.notes.length;
  const nulReplyRes = await mrThreadReply.handler(
    Object.assign({}, base, { mrIid, discussionId: discussionForReply.id, body: 'Bad' + NUL + 'reply' }),
  );
  assertTrue('thread-reply-refuses-nul-body', nulReplyRes.isError === true, JSON.stringify(nulReplyRes));
  assertTrue(
    'thread-reply-no-note-on-nul-refusal',
    discussionForReply.notes.length === replyNoteCountBeforeNul,
    'a refused NUL thread_reply still appended a note on the stub',
  );

  // =====================================================================
  // Case 7: mr_thread_resolve — success, and the "still open after resolve"
  // refusal against a stub deliberately rigged to no-op on a specific
  // discussion id (models a server response this tool must not silently
  // trust).
  // =====================================================================
  const resolveRes = await mrThreadResolve.handler(Object.assign({}, base, { mrIid, discussionId: discussionForReply.id }));
  assertTrue('thread-resolve-ok', resolveRes.isError === false, JSON.stringify(resolveRes));
  assertTrue(
    'thread-resolve-persisted',
    discussionForReply.notes.every((n) => !n.resolvable || n.resolved === true),
    JSON.stringify(discussionForReply),
  );

  const stubbornDiscussion = { id: 'stubborn-1', individual_note: true, notes: [{ id: 9001, body: 'stuck', type: null, resolvable: true, resolved: false }] };
  discussionsByMr.get(mrIid).push(stubbornDiscussion);
  const stuckResolveRes = await mrThreadResolve.handler(Object.assign({}, base, { mrIid, discussionId: 'stubborn-1' }));
  assertTrue('thread-resolve-refuses-still-open', stuckResolveRes.isError === true, JSON.stringify(stuckResolveRes));
  assertTrue(
    'thread-resolve-still-open-names-reason',
    /still has an unresolved note/.test(stuckResolveRes.content[0].text),
    stuckResolveRes.content[0].text,
  );

  // =====================================================================
  // Case 8: mr_discussions — truthful count despite the misleading
  // blocking_discussions_resolved:true on the MR resource itself.
  // =====================================================================
  const discussionsRes = await mrDiscussions.handler(Object.assign({}, base, { mrIid }));
  assertTrue('discussions-ok', discussionsRes.isError === false, JSON.stringify(discussionsRes));
  const reportLine = discussionsRes.content[0].text.split('\n')[1];
  const report = JSON.parse(reportLine);
  // At this point: discussionForReply is resolved; fileLevelRes's discussion
  // and the earlier positioned one are still open — at least one unresolved.
  assertTrue('discussions-unresolved-gt-zero', report.unresolvedCount > 0, JSON.stringify(report));
  assertTrue(
    'discussions-resolvable-includes-resolved-one',
    report.resolvedCount >= 1,
    JSON.stringify(report),
  );
  assertTrue(
    'mr-still-reports-misleading-flag',
    mrs.get(mrIid).blocking_discussions_resolved === true,
    'test setup drifted: the stub MR must still report blocking_discussions_resolved:true',
  );

  // =====================================================================
  // mr_get / mr_list smoke tests.
  // =====================================================================
  const getRes = await mrGet.handler(Object.assign({}, base, { mrIid }));
  assertTrue('get-ok', getRes.isError === false, JSON.stringify(getRes));
  assertTrue('get-returns-iid', JSON.parse(getRes.content[0].text).iid === mrIid, getRes.content[0].text);

  const listRes = await mrList.handler(Object.assign({}, base, { state: 'all' }));
  assertTrue('list-ok', listRes.isError === false, JSON.stringify(listRes));
  assertTrue(
    'list-includes-created-mr',
    listRes.content[0].text.indexOf('"iid":' + mrIid) !== -1,
    listRes.content[0].text,
  );

  // =====================================================================
  // Case 9: closing-keywords.cjs fails CLOSED — never silently degrades into
  // an empty pattern that matches nothing — when the guard script it parses
  // is absent, unreadable-or-empty, or present but reshaped (#255 review
  // round 1, MR !285 Minor finding). Each sub-case calls buildHitRegex()
  // directly with an `guardScriptPath` override (the function's own
  // documented "oracle use only" escape hatch) so the fixture never touches
  // the real closing-keyword-guard.sh, and asserts BOTH that it throws
  // ClosingKeywordSourceError AND that the thrown message names the actual
  // fixture path passed in — never the module-level GUARD_SCRIPT_PATH
  // constant, which is exactly the bug the same review round's Minor
  // finding fixed in extractShellVar.
  // =====================================================================
  const guardFixtureDir = path.join(workDir, 'guard-fixtures');
  fs.mkdirSync(guardFixtureDir, { recursive: true });

  function assertFailsClosed(label, scriptPath) {
    let threw = null;
    try {
      closingKeywords.buildHitRegex(scriptPath);
    } catch (e) {
      threw = e;
    }
    assertTrue(label + '-throws', threw !== null, 'buildHitRegex(' + scriptPath + ') did not throw — fail-closed behaviour is missing');
    if (threw === null) return;
    assertTrue(
      label + '-is-source-error',
      threw instanceof closingKeywords.ClosingKeywordSourceError,
      'wrong error type: ' + (threw && threw.constructor && threw.constructor.name),
    );
    assertTrue(
      label + '-names-real-path',
      threw.message.indexOf(scriptPath) !== -1,
      'error did not name the actual fixture path (' + scriptPath + '): ' + threw.message,
    );
  }

  // 9a. Absent — no file at all at the given path.
  const missingGuardPath = path.join(guardFixtureDir, 'does-not-exist.sh');
  assertFailsClosed('closing-keywords-guard-absent', missingGuardPath);

  // 9b. Unreadable-or-empty — modelled two ways: a path that exists but is a
  // directory (readFileSync always fails on it, on every platform this
  // suite runs on, unlike a chmod-based permission case which behaves
  // differently on Windows vs. POSIX and would not be portable), and a
  // regular file that exists and reads fine but is empty (parses cleanly as
  // UTF-8, then fails to find either shell variable — the "empty pattern"
  // failure mode this whole Task exists to close, never degrading into a
  // regex that matches nothing).
  const guardIsADirectory = path.join(guardFixtureDir, 'guard-is-a-directory.sh');
  fs.mkdirSync(guardIsADirectory, { recursive: true });
  assertFailsClosed('closing-keywords-guard-unreadable', guardIsADirectory);

  const emptyGuardPath = path.join(guardFixtureDir, 'empty-guard.sh');
  fs.writeFileSync(emptyGuardPath, '', 'utf8');
  assertFailsClosed('closing-keywords-guard-empty', emptyGuardPath);

  // 9c. Present but reshaped — the file exists and reads fine, but one of
  // KEYWORD_RE/REF_RE is not the single-quoted shell assignment
  // extractShellVar looks for — closing-keyword-guard.sh's own format having
  // changed underneath this module without a matching update here. Kept as
  // TWO independent fixtures, each reshaping exactly ONE variable while
  // leaving the other correct, rather than one fixture reshaping both at
  // once (#255 review round 2, MR !285 Major finding): buildHitRegex looks
  // up KEYWORD_RE before REF_RE, so a single combined fixture that broke
  // both always throws on the KEYWORD_RE lookup and never actually reaches
  // the REF_RE lookup — a REF_RE-only regression would pass the suite
  // undetected. Each sub-case below is proven load-bearing on its own (see
  // the mutation note in each).

  // 9c1. ONLY KEYWORD_RE reshaped (double-quoted instead of single-quoted);
  // REF_RE is left correct and single-quoted. Proves the KEYWORD_RE lookup's
  // own throw path independently of REF_RE. Mutation proof: with
  // extractShellVar's KEYWORD_RE branch changed to swallow the miss and
  // return '' instead of throwing, this sub-case alone goes from throwing
  // ClosingKeywordSourceError to returning a (degenerate but non-throwing)
  // regex — i.e. it fails red the moment that specific branch stops
  // fail-closing, with REF_RE's own branch untouched.
  const reshapedKeywordGuardPath = path.join(guardFixtureDir, 'reshaped-keyword-guard.sh');
  fs.writeFileSync(
    reshapedKeywordGuardPath,
    '#!/bin/sh\n' + 'KEYWORD_RE="closes|fixes|resolves|implements"\n' + "REF_RE='#[0-9]+'\n",
    'utf8',
  );
  assertFailsClosed('closing-keywords-guard-reshaped-keyword', reshapedKeywordGuardPath);

  // 9c2. ONLY REF_RE reshaped (renamed to REF_RE_RENAMED); KEYWORD_RE is
  // left correct and single-quoted, so this fixture reaches the REF_RE
  // lookup instead of failing earlier on KEYWORD_RE. Proves the REF_RE
  // lookup's own throw path independently of KEYWORD_RE — the exact case
  // 9c's combined fixture could not exercise. Mutation proof: with
  // extractShellVar's REF_RE branch changed to swallow the miss and return
  // '' instead of throwing, this sub-case alone goes from throwing
  // ClosingKeywordSourceError to silently building a degenerate,
  // REF_RE-less pattern (KEYWORD_RE untouched, so it would still parse and
  // throw here only because of THIS branch specifically) — i.e. it fails
  // red the moment the REF_RE branch stops fail-closing, exactly the branch
  // 9c's old combined fixture never reached.
  const reshapedRefGuardPath = path.join(guardFixtureDir, 'reshaped-ref-guard.sh');
  fs.writeFileSync(
    reshapedRefGuardPath,
    '#!/bin/sh\n' +
      "KEYWORD_RE='(close|closes|closed|closing|fix|fixes|fixed|fixing|resolve|resolves|resolved|resolving|implement|implements|implemented|implementing)'\n" +
      "REF_RE_RENAMED='#[0-9]+'\n",
    'utf8',
  );
  assertFailsClosed('closing-keywords-guard-reshaped-ref', reshapedRefGuardPath);

  // =====================================================================
  // Case 9d: a guard script that exists, reads fine, and is correctly
  // shell-quoted on BOTH KEYWORD_RE and REF_RE — so extractShellVar finds
  // both assignments and raises nothing — but whose values are wrong or
  // empty. buildHitRegex must still refuse this: a pattern that parsed but
  // cannot recognise its own canonical closing-keyword shape is not a
  // pattern (#255 review round 2, MR !285 Major finding, confirmed live:
  // before validateDerivedPattern existed, checkClosingKeywords({title:
  // 'Closes #123'}) against this exact wrong-values fixture returned
  // {ok:true} — a real closing keyword would have passed mr_create/
  // mr_update completely unrefused). Two independent fixtures, mirroring
  // 9b's own "unreadable-or-empty" pairing: values that are non-empty but
  // semantically wrong, and values that are empty outright.
  // =====================================================================

  // 9d1. Well-formed but semantically wrong (non-empty) values.
  const wrongValuesGuardPath = path.join(guardFixtureDir, 'wrong-values-guard.sh');
  fs.writeFileSync(
    wrongValuesGuardPath,
    '#!/bin/sh\n' + "KEYWORD_RE='totally-unrelated-word'\n" + "REF_RE='xyz-not-a-ref-pattern'\n",
    'utf8',
  );
  assertFailsClosed('closing-keywords-guard-wrong-values', wrongValuesGuardPath);
  assertTrue(
    'closing-keywords-guard-wrong-values-would-have-let-closing-text-through',
    (function () {
      // Proves this is the exact fail-open buildHitRegex now closes: without
      // validateDerivedPattern's control check, this fixture's own KEYWORD_RE
      // ('totally-unrelated-word') and REF_RE ('xyz-not-a-ref-pattern') parse
      // fine and neither matches real closing-keyword text — i.e. the
      // degenerate pattern this fixture would derive really does fail to
      // recognise "Closes #123", which is exactly why buildHitRegex must
      // refuse it up front rather than hand it back.
      const degeneratePattern = '\\btotally-unrelated-word\\b:? +(issues? +)?xyz-not-a-ref-pattern';
      const degenerateRegex = new RegExp(degeneratePattern, 'i');
      return degenerateRegex.test('Closes #123') === false;
    })(),
    'test setup drifted: the wrong-values fixture no longer models a pattern that misses real closing-keyword text',
  );

  // 9d2. Well-formed but empty values.
  const emptyValuesGuardPath = path.join(guardFixtureDir, 'empty-values-guard.sh');
  fs.writeFileSync(emptyValuesGuardPath, '#!/bin/sh\n' + "KEYWORD_RE=''\n" + "REF_RE=''\n", 'utf8');
  assertFailsClosed('closing-keywords-guard-empty-values', emptyValuesGuardPath);

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-mr.test.sh cases passed (draft-enforced-regardless-at-create, closing-keyword refusal at ' +
      'create+update, branch-naming validation, mr_update draft-state preservation on both a non-draft and a ' +
      'draft MR (title and description alike) plus honest not-refused reporting of a server-side draft flip, ' +
      'positioned-thread DiffNote assertion + dropped-anchor ' +
      'failure, unpositioned thread success, reply never asserting DiffNote, thread resolve, truthful ' +
      'unresolved-discussion count vs. misleading blocking_discussions_resolved, mr_get/mr_list smoke, ' +
      'closing-keywords.cjs fails closed on an absent/unreadable-or-empty/reshaped-KEYWORD_RE/reshaped-REF_RE/ ' +
      'wrong-or-empty-values guard script and names the real fixture path in each thrown error)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
