#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the branches/tags/pipelines/milestones/label-events tool family
# added to tooling/mcp-gitlab/tools/ by #257 ("mcp-gitlab: branches, tags,
# pipelines and milestones"), plus its shared tooling/mcp-gitlab/context.cjs
# helper. Same shape and spirit as tests/mcp-gitlab-client.test.sh: deliberately
# at the repository ROOT, outside every vendored layer (core/, tooling/,
# stack/*) — nothing here is added to .claude/instructions.yml and the drift
# manifest does not grow. Runs against the WORKING TREE copies of every
# tooling/mcp-gitlab/tools/*.cjs module this Task adds, never a vendored one.
#
# Self-contained: NO real network call and NO real GitLab token — the whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), using Node's stdlib `http` module, and a
# throwaway PAT file written into a scratch directory (the exact recipe
# tests/mcp-gitlab-client.test.sh already established). Each tool module is
# `require()`d and its `handler(args)` invoked directly — never through the
# JSON-RPC transport (server.cjs's own oracle already covers that layer) —
# with MCP_GITLAB_HOST/MCP_GITLAB_ROLE/MCP_GITLAB_PROJECT_ID/
# MCP_GITLAB_SECRETS_DIR pointed at the stub, per context.cjs's own contract.
#
# Picked up by the shared mcp-gitlab-test CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this Task adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md (this Task's own
# Oracle text).
#
# Cases (per #257's own Oracle line: "one case per tool, plus a bad tag name
# refused, an existing tag refused, and a milestone close refused while an
# item is open"):
#   One ALLOWED case per tool (all 15 new tools this Task adds: branch_create,
#   branch_delete, branch_get, branch_compare, tag_create, pipeline_list,
#   pipeline_get, job_log, milestone_list, milestone_get, milestone_items,
#   milestone_create, milestone_rename, milestone_close, label_events), plus:
#     - tag_create refused on a bad name (vX.Y.Z pattern), no network call at
#       all (the stub records no request for this case).
#     - tag_create refused on an EXISTING tag name, never moving it (the stub
#       records no POST for this case).
#     - milestone_close refused while an assigned item is still open, and the
#       stub records no close PUT was ever sent for that milestone.
#
# Plus release_create (#270, tools/release-create.cjs — the tag+Release
# atomic creation workflow_overrides.md §12 requires): one ALLOWED case
# (posts to `POST projects/:id/releases`, never to the plain tags endpoint),
# a bad tag-name refusal (no network call at all, same shape as tag_create's
# own), and an existing-tag refusal (reusing the v9.9.9 fixture tag_create's
# own existing-tag case already establishes — never attaches a Release to a
# pre-existing tag).
#
# Usage: sh tests/mcp-gitlab-misc.test.sh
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
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-misc-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Written via a single-quoted heredoc so the shell performs NO expansion at
# all on the Node source below (field-notes.md §3's "a python -c inside
# double quotes lets the shell eat backtick syntax" trap, sidestepped the
# same way tests/mcp-gitlab-client.test.sh's own runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const workDir = process.env.WORK_DIR;

let failCount = 0;
const failures = [];

function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}

function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

function loadTool(fileName) {
  return require(path.join(toolsDir, fileName));
}

// ---- stub server state ----------------------------------------------------
const requestLog = []; // { method, url }
let tagCreatePosted = false;
let milestone20ClosePut = false;
let releaseCreatePosted = false;

// ---- #282: post-write verify state --------------------------------------
// milestone_create/milestone_rename now verify the title (gitlab.cjs's
// performVerification, added #282). Ids >= 30 are handled dynamically here
// (a registry, not a single hardcoded id 30) so BOTH the pre-existing
// happy-path cases below AND the new mismatch-detection cases each get
// their own milestone to verify against, without contaminating one
// another. `mangleNextMilestoneTitleRefetch` corrupts the title on the
// VERY NEXT GET to a dynamic-id milestone only (the automatic re-fetch
// gitlab.cjs's own verify makes right after the write) — same one-shot-
// toggle idiom tests/mcp-gitlab-client.test.sh's own `mangleNextEcho` uses.
let nextDynamicMilestoneId = 30;
const dynamicMilestones = new Map();
let mangleNextMilestoneTitleRefetch = false;

// release_create now verifies the description (#282) — same one-shot-toggle
// idiom, keyed by tag name instead of id since a Release has no numeric id
// of its own in this API.
const releases = new Map();
let mangleNextReleaseDescriptionRefetch = false;

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const bodyText = Buffer.concat(chunks).toString('utf8');
    let body = {};
    try {
      body = bodyText ? JSON.parse(bodyText) : {};
    } catch (e) {
      body = {};
    }
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;
    const q = u.searchParams;
    requestLog.push({ method: req.method, path: p, query: Object.fromEntries(q) });

    const send = (status, payload, contentType, extraHeaders) => {
      res.writeHead(status, Object.assign({ 'Content-Type': contentType || 'application/json; charset=utf-8' }, extraHeaders));
      res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
    };
    // TASK #343: every list-shaped GET below feeds a restPaginated-based
    // tool (pipeline_list, milestone_list, milestone_items, label_events),
    // which now reads GitLab's own X-Next-Page header to decide "last
    // page" rather than the response's own length — a real single-page
    // response still carries this header (empty, meaning "no more pages"),
    // so this fixture must too, or restPaginated fail-stops on the very
    // first request instead of returning the fixture at all.
    const sendLastPage = (payload) => send(200, payload, undefined, { 'X-Next-Page': '' });

    // ---- project (for branch_create's default-branch lookup) -------------
    if (req.method === 'GET' && p === '/api/v4/projects/1') {
      return send(200, { id: 1, default_branch: 'master' });
    }

    // ---- branches ----------------------------------------------------------
    if (req.method === 'POST' && p === '/api/v4/projects/1/repository/branches') {
      return send(201, {
        name: q.get('branch'),
        commit: { id: 'created-commit-sha' },
      });
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/repository/branches/existing-branch') {
      return send(200, { name: 'existing-branch', commit: { id: 'existing-sha' }, protected: false, default: false, merged: false });
    }
    if (req.method === 'DELETE' && p === '/api/v4/projects/1/repository/branches/to-delete-branch') {
      return send(204, '');
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/repository/compare') {
      return send(200, {
        commits: [
          { id: 'c1', short_id: 'c1s', title: 't1', message: 'm1', author_name: 'a1', authored_date: 'd1' },
        ],
        diffs: [{ old_path: 'f.txt', new_path: 'f.txt', new_file: false, deleted_file: false, renamed_file: false }],
      });
    }

    // ---- tags ----------------------------------------------------------------
    if (req.method === 'GET' && p === '/api/v4/projects/1/repository/tags/v1.2.3') {
      return send(404, { message: '404 Tag Not Found' });
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/repository/tags/v9.9.9') {
      return send(200, { name: 'v9.9.9', commit: { id: 'already-there-sha' } });
    }
    if (req.method === 'POST' && p === '/api/v4/projects/1/repository/tags') {
      tagCreatePosted = true;
      return send(201, { name: q.get('tag_name'), commit: { id: 'new-tag-sha' } });
    }

    // ---- releases (#270 — the tag+Release atomic creation) -----------------
    if (req.method === 'POST' && p === '/api/v4/projects/1/releases') {
      releaseCreatePosted = true;
      releases.set(body.tag_name, { tag_name: body.tag_name, name: body.name, description: body.description });
      return send(201, { tag_name: body.tag_name, name: body.name, description: body.description });
    }
    // Post-write verify's own re-fetch (#282, gitlab.cjs's own verify mechanic)
    // — established empirically that a Release description gets NEITHER of
    // the note-body transformations, so this stub echoes it back unchanged
    // except when the one-shot mangle toggle is armed.
    const releaseGetMatch = p.match(/^\/api\/v4\/projects\/1\/releases\/([^/]+)$/);
    if (req.method === 'GET' && releaseGetMatch) {
      const rec = releases.get(decodeURIComponent(releaseGetMatch[1]));
      if (!rec) return send(404, { message: '404 Release Not Found' });
      const description = mangleNextReleaseDescriptionRefetch ? rec.description + ' MANGLED-ON-ECHO' : rec.description;
      mangleNextReleaseDescriptionRefetch = false;
      return send(200, { tag_name: rec.tag_name, name: rec.name, description });
    }

    // ---- pipelines -------------------------------------------------------
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines') {
      return sendLastPage([
        { id: 100, source: 'push', status: 'success', ref: 'master', sha: 'abc', created_at: 'c', updated_at: 'u', web_url: 'w' },
      ]);
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/100') {
      return send(200, {
        id: 100,
        source: 'push',
        status: 'failed',
        duration: 42,
        ref: 'master',
        sha: 'abc',
        created_at: 'c',
        updated_at: 'u',
        web_url: 'w',
      });
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/jobs/5/trace') {
      return send(200, 'log line 1\nERROR: boom\n', 'text/plain');
    }

    // ---- milestones --------------------------------------------------------
    if (req.method === 'GET' && p === '/api/v4/projects/1/milestones') {
      return sendLastPage([{ id: 10, iid: 1, title: 'v1.0', description: '', state: 'active', due_date: null, start_date: null, web_url: 'w' }]);
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/milestones/10') {
      return send(200, { id: 10, iid: 1, title: 'v1.0', description: '', state: 'active', due_date: null, start_date: null, web_url: 'w' });
    }
    // milestone 10 has one still-open item -> milestone_items case AND the
    // milestone_close-refuses-while-open case both key off this fixture.
    if (req.method === 'GET' && p === '/api/v4/projects/1/milestones/10/issues') {
      return sendLastPage([
        { iid: 1, title: 'closed one', state: 'closed', issue_type: 'issue', web_url: 'w1' },
        { iid: 2, title: 'still open', state: 'opened', issue_type: 'task', web_url: 'w2' },
      ]);
    }
    // milestone 20 has everything closed -> the milestone_close-succeeds path
    // is not asserted by name in this oracle (per-tool case below uses 10's
    // refusal instead, since #257's own Oracle line asks specifically for
    // "a milestone close refused while an item is open"), but the fixture is
    // kept realistic: a real close PUT for milestone 20 is wired too.
    if (req.method === 'GET' && p === '/api/v4/projects/1/milestones/20/issues') {
      return sendLastPage([{ iid: 3, title: 'closed one', state: 'closed', issue_type: 'issue', web_url: 'w3' }]);
    }
    if (req.method === 'PUT' && p === '/api/v4/projects/1/milestones/20') {
      milestone20ClosePut = true;
      return send(200, { id: 20, iid: 2, title: 'v0.9', state: 'closed' });
    }
    if (req.method === 'POST' && p === '/api/v4/projects/1/milestones') {
      const id = nextDynamicMilestoneId++;
      const rec = { id, iid: id - 27, title: body.title, state: 'active' };
      dynamicMilestones.set(id, rec);
      return send(201, { id: rec.id, iid: rec.iid, title: rec.title, state: rec.state });
    }
    // milestone_create/milestone_rename both PUT/GET a dynamic-id milestone
    // (>= 30) — the create path's post-write verify re-fetch (#282) lands
    // here too, since it is a plain GET on the same resource.
    const dynamicMilestoneMatch = p.match(/^\/api\/v4\/projects\/1\/milestones\/(\d+)$/);
    if (dynamicMilestoneMatch && Number(dynamicMilestoneMatch[1]) >= 30) {
      const id = Number(dynamicMilestoneMatch[1]);
      if (req.method === 'PUT') {
        const rec = dynamicMilestones.get(id) || { id, iid: id - 27, title: null, state: 'active' };
        rec.title = body.title;
        dynamicMilestones.set(id, rec);
        return send(200, { id: rec.id, iid: rec.iid, title: rec.title, state: rec.state });
      }
      if (req.method === 'GET') {
        const rec = dynamicMilestones.get(id);
        if (!rec) return send(404, { message: '404 Milestone Not Found' });
        const title = mangleNextMilestoneTitleRefetch ? rec.title + ' MANGLED-ON-ECHO' : rec.title;
        mangleNextMilestoneTitleRefetch = false;
        return send(200, { id: rec.id, iid: rec.iid, title, state: rec.state });
      }
    }

    // ---- label events ------------------------------------------------------
    if (req.method === 'GET' && p === '/api/v4/projects/1/issues/7/resource_label_events') {
      return sendLastPage([
        { id: 1, action: 'add', label: { name: 'status::impl' }, created_at: 'c1', user: { id: 9 } },
      ]);
    }

    return send(404, { message: 'not found in stub: ' + req.method + ' ' + p });
  });
});

function listen() {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function main() {
  const port = await listen();

  const secretsDir = path.join(workDir, 'secrets');
  fs.mkdirSync(secretsDir, { recursive: true });
  // A real policy.cjs ROLES value — ../context.cjs's resolveContext() now
  // validates MCP_GITLAB_ROLE against that enum (#258, session identity:
  // "no default role, no ambient fallback — an undeclared role is a
  // fail-stop"), so an invented role like the former "teststub" no longer
  // resolves at all.
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');

  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = '1';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  async function callOk(label, fileName, args) {
    const tool = loadTool(fileName);
    let result;
    try {
      result = await tool.handler(args || {});
    } catch (e) {
      fail(label, 'unexpected throw: ' + (e && e.stack));
      return null;
    }
    assertTrue(label + '-not-error', result && result.isError === false, 'expected isError:false, got: ' + JSON.stringify(result));
    return result;
  }

  async function callRefused(label, fileName, args) {
    const tool = loadTool(fileName);
    let result;
    try {
      result = await tool.handler(args || {});
    } catch (e) {
      fail(label, 'unexpected throw (expected a refused tool result, not an exception): ' + (e && e.stack));
      return null;
    }
    assertTrue(label + '-is-error', result && result.isError === true, 'expected isError:true, got: ' + JSON.stringify(result));
    return result;
  }

  // ---- One ALLOWED case per tool (15 tools) -------------------------------

  await callOk('branch_create', 'branch-create.cjs', { name: 'task/257-mcp-branches-tags-pipelines' });
  await callOk('branch_delete', 'branch-delete.cjs', { name: 'to-delete-branch' });
  await callOk('branch_get', 'branch-get.cjs', { name: 'existing-branch' });
  await callOk('branch_compare', 'branch-compare.cjs', { from: 'master', to: 'task/257-mcp-branches-tags-pipelines' });

  await callOk('tag_create', 'tag-create.cjs', { name: 'v1.2.3', ref: 'master' });
  assertTrue('tag_create-posted', tagCreatePosted, 'tag_create success case never reached the stub POST');

  const beforeReleasePosts = requestLog.filter((r) => r.method === 'POST' && r.path === '/api/v4/projects/1/releases').length;
  await callOk('release_create', 'release-create.cjs', {
    tagName: 'v1.2.3',
    ref: 'master',
    description: 'Release notes body.',
  });
  assertTrue('release_create-posted', releaseCreatePosted, 'release_create success case never reached the stub POST /releases');
  const afterReleasePosts = requestLog.filter((r) => r.method === 'POST' && r.path === '/api/v4/projects/1/releases').length;
  assertTrue(
    'release_create-posted-exactly-once-to-releases-endpoint',
    afterReleasePosts === beforeReleasePosts + 1,
    'expected exactly one POST to /releases, saw ' + (afterReleasePosts - beforeReleasePosts),
  );

  await callOk('pipeline_list', 'pipeline-list.cjs', {});
  await callOk('pipeline_get', 'pipeline-get.cjs', { pipelineId: 100 });
  const jobLogRes = await callOk('job_log', 'job-log.cjs', { jobId: 5 });
  if (jobLogRes) {
    assertTrue('job_log-content', jobLogRes.content[0].text.indexOf('ERROR: boom') !== -1, 'job_log did not return the stub trace text: ' + jobLogRes.content[0].text);
  }

  await callOk('milestone_list', 'milestone-list.cjs', {});
  await callOk('milestone_get', 'milestone-get.cjs', { milestoneId: 10 });
  const itemsRes = await callOk('milestone_items', 'milestone-items.cjs', { milestoneId: 10 });
  if (itemsRes) {
    const parsed = JSON.parse(itemsRes.content[0].text);
    assertTrue('milestone_items-open-subset', parsed.openItems.length === 1 && parsed.openItems[0].iid === 2, 'milestone_items did not isolate the one open item: ' + itemsRes.content[0].text);
    assertTrue('milestone_items-full-list', parsed.items.length === 2, 'milestone_items did not return the full membership: ' + itemsRes.content[0].text);
  }
  await callOk('milestone_create', 'milestone-create.cjs', { title: 'v2.1.0' });
  await callOk('milestone_rename', 'milestone-rename.cjs', { milestoneId: 30, newTitle: 'v2.1.0-renamed' });

  await callOk('label_events', 'label-events.cjs', { iid: 7 });

  // ---- Extra required cases (#257's own Oracle line) ----------------------

  // Bad tag name refused, no network call at all.
  const beforeBadName = requestLog.length;
  const badNameRes = await callRefused('tag_create-bad-name', 'tag-create.cjs', { name: 'not-a-valid-tag', ref: 'master' });
  assertTrue('tag_create-bad-name-no-network', requestLog.length === beforeBadName, 'a bad tag name should refuse before any network call, but a request was made');
  if (badNameRes) {
    assertTrue('tag_create-bad-name-message', badNameRes.content[0].text.indexOf('tag-name') !== -1, 'refusal did not name the tag-name rule: ' + badNameRes.content[0].text);
  }

  // Existing tag refused, never moved (no POST for this case).
  const beforePostCount = requestLog.filter((r) => r.method === 'POST' && r.path === '/api/v4/projects/1/repository/tags').length;
  const existingRes = await callRefused('tag_create-existing', 'tag-create.cjs', { name: 'v9.9.9', ref: 'master' });
  const afterPostCount = requestLog.filter((r) => r.method === 'POST' && r.path === '/api/v4/projects/1/repository/tags').length;
  assertTrue('tag_create-existing-no-move', afterPostCount === beforePostCount, 'an existing tag must never be moved — a POST was made anyway');
  if (existingRes) {
    assertTrue('tag_create-existing-message', existingRes.content[0].text.indexOf('already exists') !== -1, 'refusal did not say the tag already exists: ' + existingRes.content[0].text);
  }

  // release_create: bad tag name refused, no network call at all.
  const beforeReleaseBadName = requestLog.length;
  const releaseBadNameRes = await callRefused('release_create-bad-name', 'release-create.cjs', {
    tagName: 'not-a-valid-tag',
    ref: 'master',
    description: 'notes',
  });
  assertTrue(
    'release_create-bad-name-no-network',
    requestLog.length === beforeReleaseBadName,
    'a bad tag name should refuse before any network call, but a request was made',
  );
  if (releaseBadNameRes) {
    assertTrue(
      'release_create-bad-name-message',
      releaseBadNameRes.content[0].text.indexOf('tag-name') !== -1,
      'refusal did not name the tag-name rule: ' + releaseBadNameRes.content[0].text,
    );
  }

  // release_create: existing tag refused, never attaches a Release to it (no POST /releases for this case).
  const beforeReleasePostsExisting = requestLog.filter((r) => r.method === 'POST' && r.path === '/api/v4/projects/1/releases').length;
  const releaseExistingRes = await callRefused('release_create-existing-tag', 'release-create.cjs', {
    tagName: 'v9.9.9',
    ref: 'master',
    description: 'notes',
  });
  const afterReleasePostsExisting = requestLog.filter((r) => r.method === 'POST' && r.path === '/api/v4/projects/1/releases').length;
  assertTrue(
    'release_create-existing-tag-no-post',
    afterReleasePostsExisting === beforeReleasePostsExisting,
    'release_create must never attach a Release to a pre-existing tag, but a POST /releases was made anyway',
  );
  if (releaseExistingRes) {
    assertTrue(
      'release_create-existing-tag-message',
      releaseExistingRes.content[0].text.indexOf('already exists') !== -1,
      'refusal did not say the tag already exists: ' + releaseExistingRes.content[0].text,
    );
  }

  // milestone_close refused while an assigned item (milestone 10) is open;
  // asserts the close PUT for milestone 10 is never sent.
  const closeRes = await callRefused('milestone_close-open-item', 'milestone-close.cjs', { milestoneId: 10 });
  const milestone10ClosePut = requestLog.some((r) => r.method === 'PUT' && r.path === '/api/v4/projects/1/milestones/10');
  assertTrue('milestone_close-no-put-while-open', !milestone10ClosePut, 'milestone_close must not PUT-close while an item is still open, but it did');
  if (closeRes) {
    assertTrue('milestone_close-message', closeRes.content[0].text.indexOf('open') !== -1, 'refusal did not mention the open item: ' + closeRes.content[0].text);
  }

  // Sanity: milestone_close DOES succeed once nothing is open (milestone 20),
  // proving the refusal above is a real fence, not a permanently-broken tool.
  await callOk('milestone_close-all-closed', 'milestone-close.cjs', { milestoneId: 20 });
  assertTrue('milestone_close-put-when-all-closed', milestone20ClosePut, 'milestone_close never reached the close PUT once every item was closed');

  // ---- #282: post-write verify actually FIRES on a mismatch (not only the
  // happy path staying green) — one proof per newly-verified write. Each
  // case arms the stub's one-shot mangle toggle, makes the write, and
  // asserts the tool call comes back isError:true naming the verification
  // failure, never a silent success on a stored value that disagrees with
  // what was sent.

  // release_create: the description gets corrupted on the automatic
  // re-fetch verify makes right after the POST.
  mangleNextReleaseDescriptionRefetch = true;
  const releaseMismatchRes = await callRefused('release_create-verify-catches-mismatch', 'release-create.cjs', {
    tagName: 'v1.2.5',
    ref: 'master',
    description: 'Release notes body that the stub will mangle on re-fetch.',
  });
  if (releaseMismatchRes) {
    assertTrue(
      'release_create-verify-catches-mismatch-message',
      releaseMismatchRes.content[0].text.indexOf('post-write verification failed') !== -1,
      'release_create did not report a post-write verification failure: ' + releaseMismatchRes.content[0].text,
    );
  }
  assertTrue(
    'release_create-verify-mangle-toggle-consumed',
    mangleNextReleaseDescriptionRefetch === false,
    'the one-shot mangle toggle was armed but the stub never received the expected re-fetch GET',
  );

  // milestone_create: the title gets corrupted on the automatic re-fetch.
  mangleNextMilestoneTitleRefetch = true;
  const milestoneCreateMismatchRes = await callRefused('milestone_create-verify-catches-mismatch', 'milestone-create.cjs', {
    title: 'zz-verify-mismatch-create',
  });
  if (milestoneCreateMismatchRes) {
    assertTrue(
      'milestone_create-verify-catches-mismatch-message',
      milestoneCreateMismatchRes.content[0].text.indexOf('post-write verification failed') !== -1,
      'milestone_create did not report a post-write verification failure: ' + milestoneCreateMismatchRes.content[0].text,
    );
  }
  assertTrue(
    'milestone_create-verify-mangle-toggle-consumed',
    mangleNextMilestoneTitleRefetch === false,
    'the one-shot mangle toggle was armed but the stub never received the expected re-fetch GET',
  );

  // milestone_rename: a clean fixture milestone first (unmangled create),
  // then the mangle toggle armed only for the rename's own re-fetch — proves
  // the case is the rename's verify catching it, not a leftover from create.
  const renameFixtureRes = await callOk('milestone_create-for-rename-mismatch-fixture', 'milestone-create.cjs', {
    title: 'zz-rename-mismatch-fixture',
  });
  const renameFixtureId = renameFixtureRes ? JSON.parse(renameFixtureRes.content[0].text).id : null;
  assertTrue('milestone_rename-mismatch-fixture-created', typeof renameFixtureId === 'number', 'could not read back the fixture milestone id');
  mangleNextMilestoneTitleRefetch = true;
  const milestoneRenameMismatchRes = await callRefused('milestone_rename-verify-catches-mismatch', 'milestone-rename.cjs', {
    milestoneId: renameFixtureId,
    newTitle: 'zz-verify-mismatch-renamed',
  });
  if (milestoneRenameMismatchRes) {
    assertTrue(
      'milestone_rename-verify-catches-mismatch-message',
      milestoneRenameMismatchRes.content[0].text.indexOf('post-write verification failed') !== -1,
      'milestone_rename did not report a post-write verification failure: ' + milestoneRenameMismatchRes.content[0].text,
    );
  }
  assertTrue(
    'milestone_rename-verify-mangle-toggle-consumed',
    mangleNextMilestoneTitleRefetch === false,
    'the one-shot mangle toggle was armed but the stub never received the expected re-fetch GET',
  );

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    'OK: all mcp-gitlab-misc.test.sh cases passed (one case per tool: branch_create/delete/get/compare, ' +
      'tag_create, pipeline_list/get, job_log, milestone_list/get/items/create/rename/close, label_events, ' +
      'release_create, plus bad-tag-name refusal, existing-tag refusal, milestone_close refused-while-open, ' +
      'release_create bad-tag-name/existing-tag refusals, and #282 post-write verify catching a mangled ' +
      're-fetch for release_create/milestone_create/milestone_rename)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
