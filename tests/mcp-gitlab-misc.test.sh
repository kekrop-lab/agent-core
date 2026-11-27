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
# Picked up by the shared tests-core CI job (#250) via its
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
#   milestone_create, milestone_rename [replaced by milestone_update, #593 —
#   see "Plus milestone_update" below], milestone_close, label_events), plus:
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
# Plus #561 (release_create: mint a genuinely annotated tag and verify the
# tag object) — extends the same ALLOWED case above to also assert the POST
# body actually carried a non-empty `tag_message`; an explicitly-passed
# `tagMessage` reaching the wire verbatim; a `tagMessage` of "" or
# whitespace-only refused up front, no network call; the stub answering a
# LIGHTWEIGHT tag (no `message`) on the separate post-write
# `GET .../repository/tags/<tag>` release_create now makes, and the tool
# refusing, naming that state; and the stub answering a genuinely annotated
# tag on that same GET, the tool succeeding end to end.
#
# Plus #562 (release_create's attachToExistingTag REPAIR mode — the second
# half of parent Issue #560): reuses the SAME v9.9.9 pre-existing, lightweight
# tag fixture the default-flag-absent existing-tag refusal above already
# establishes has no Release object yet. Cases: attachToExistingTag:true
# together with ref, or with tagMessage, each refused with no network call
# (neither can apply to a tag that already exists); attachToExistingTag:true
# on a tag that does not exist, refused with no POST (a repair path, never an
# alternative create path); attachToExistingTag:true on v9.9.9 succeeds —
# exactly one POST /releases whose body carries no "ref"/"tag_message" key at
# all, and the result REPORTS (never refuses) the lightweight tag state plus
# the full "not an unqualified success" repair warning, asserted as actual
# prose, not merely a stray substring; and a second attachToExistingTag:true
# call against that now-repaired tag surfaces GitLab's own
# already-exists-a-Release refusal verbatim.
#
# Plus release_update (#428, tools/release-update.cjs — editing an ALREADY-
# published Release's description/name, PUT projects/:id/releases/:tag_name):
# one ALLOWED case (PUTs the fixture Release release_create's own happy-path
# case above just created, both description and name changed, verified off
# the ONE re-fetch), a no-Release-for-this-tag refusal naming the tag with no
# PUT ever sent (the deliberate mirror of release_create's own existing-tag
# refusal), and a #282 post-write-verify-catches-mismatch proof reusing the
# same one-shot mangle toggle release_create's own mismatch case already
# established.
#
# Plus protected_branches_list/protected_tags_list (#430, child of the #426
# audit, tools/protected-branches-list.cjs and tools/protected-tags-list.cjs
# — read-only GET projects/:id/protected_branches and .../protected_tags):
# per tool, the EMPTY-SET case first — a project with no protected refs
# configured must come back as an empty list, never an error, Task #430's
# own "Done when" line asks for this as its own oracle case, not merely an
# edge note — then a populated case reshaping a realistic fixture
# (push/merge access levels + allow_force_push for branches,
# create_access_levels for tags), toggling the same stub state between the
# two calls (the identical one-shot-toggle idiom the #282 mangle cases below
# already use, on a different axis). Both tools are READ_TOOLS, not
# Architect-only (Task #430's own Scope line) — no create/update/delete for
# protected refs exists anywhere in this tool family.
#
# Plus milestone_update (#593, tools/milestone-update.cjs — REPLACES
# milestone_rename, removed the same change, since it duplicated a strict
# subset of this tool's own capability): title-only, description-only and
# title+description ALLOWED cases (each verified off the one re-fetch, same
# #282 shape as release_update above); a nothing-to-update refusal (neither
# field given, no network call at all); a milestone-does-not-exist refusal
# (PUT to a dynamic milestone id nothing ever created 404s, surfaced
# verbatim, the same precheck-absent shape release_update's own
# no-Release-for-this-tag case uses); and a closed-milestone case — closing
# a freshly created dynamic milestone through the real milestone_close tool
# first, then asserting milestone_update on it both succeeds and reports
# `state: "closed"` unchanged, since this tool's own PUT body never carries
# `state_event` (#593's own "state and assignments untouched" requirement,
# proved rather than merely asserted in the tool's header comment).
#
# Plus pipeline_wait (agent-core Task #633, child of Issue #632,
# tools/pipeline-wait.cjs — a read-only, BLOCKING wait for one pipeline to
# reach a terminal status): a still-running pipeline that only reaches
# "success" on its third poll (proving the tool genuinely polls more than
# once rather than returning on the first non-terminal read, the identical
# property tests/pipeline-wait.test.sh's own oracle already pins for the
# shell script this tool mirrors); an immediately-"failed" pipeline (outcome
# "non-success", not folded into the timeout outcome); a pipeline that never
# leaves "running" within a short `timeoutSeconds`, proving the timeout
# outcome is genuinely distinct — reached only after the real, awaited delay
# actually elapsed, not merely inferred from the poll count; `mrIid`
# resolution to that MR's OWN head pipeline (a DIFFERENT pipeline id than a
# literal `pipelineId` case) which then reaches "success"; an MR reporting
# `"head_pipeline": null` refused with no pipeline endpoint ever hit; both
# `pipelineId` and `mrIid` given together refused with no network call at
# all; neither given refused with no network call either; and
# `timeoutSeconds` above this tool's own cap refused with no network call,
# naming the cap; and (#633 rework r2, Critical) a `pollIntervalSeconds` FAR
# larger than `timeoutSeconds` (the Reviewer's own reproduced combination,
# `timeoutSeconds: 1, pollIntervalSeconds: 60` against a pipeline that never
# leaves "running") still returns a graceful "timeout" outcome quickly,
# proved by measuring the case's own actual wall-clock duration rather than
# trusting the returned field alone — a fix that only changed the reported
# outcome while still blocking for the full 60s would pass every other
# assertion here and still be the exact defect this case exists to catch.
#
# Plus agent-core Task #638 (child of Issue #636): a pipeline resting in
# "manual" reaches outcome "awaiting-action" IMMEDIATELY (never after a
# timeout), naming the blocking job in "waitingJobs" and carrying
# "statusGroup": "awaiting-action"; a pipeline resting in "blocked" reaches
# the same outcome with an EMPTY job list (the jobs-list read genuinely
# succeeds but finds nothing blocking - never an error, "waitingJobs": []);
# a "scheduled" pipeline that never leaves that status is the "delayed"
# group, still timing out exactly like "running" (never "awaiting-action"),
# with "statusGroup": "delayed" on the timeout outcome. Rework r1 (Reviewer
# findings on !683): a "manual" pipeline whose own jobs GET genuinely FAILS
# (a 500) still reaches "awaiting-action" — never an error — with
# "waitingJobs": null, DISTINCT from the already-covered genuinely-empty []
# case above; and a pipeline reporting a status this classification has
# never heard of is classified "running" (never terminal) and still times
# out like an ordinary running pipeline.
#
# Usage: sh tests/mcp-gitlab-misc.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-PIPE-5 — pipeline_wait status groups
#   MCP-PIPE-6 — pipeline_wait timeout outcome means call again
#   MCP-PIPE-7 — pipeline_wait caps timeoutSeconds and clamps its sleeps
#   MCP-PIPE-8 — pipeline_wait takes exactly one of pipelineId or mrIid
#   MCP-REL-3 — release_create takes final tags and always sends a tag message
#   MCP-REL-4 — release_create confirms the tag is annotated
#   MCP-REL-5 — attachToExistingTag repair mode
#   MCP-REL-6 — release_update and release_delete
#   MCP-REL-8 — milestone_update
#   MCP-REL-9 — protected_branches_list and protected_tags_list
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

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
# all on the Node source below (the python-c-backtick hint's "a python -c inside
# double quotes lets the shell eat backtick syntax" trap, sidestepped the
# same way tests/mcp-gitlab-client.test.sh's own runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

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
// #788: every state_event a dynamic-milestone PUT carried, in order, so the
// milestone_reopen cases can assert the activate write was (not) sent.
const milestoneStateEvents = [];
let releaseCreatePosted = false;
let releaseUpdatePut = false;

// #561: release_create now sends `tag_message` on every write and makes a
// SEPARATE post-write GET /repository/tags/<tag> to confirm the tag object
// itself came out annotated. `releaseCreatedTags` tracks, by tag name, what
// that side-effect tag object looks like (a real `message`, or null for a
// simulated lightweight tag); `v9.9.9` stays the fixed pre-existing-tag
// fixture handled separately below, never tracked here. `lastReleaseCreateTagMessage`
// captures the most recent POST /releases body's own `tag_message`, so a
// test can assert it was sent, and sent verbatim. `nextReleaseTagLightweight`
// is a one-shot toggle: when armed, the VERY NEXT POST /releases mints a
// LIGHTWEIGHT tag (no message) regardless of the `tag_message` it was sent —
// simulating the real defect #561 measured against a live instance.
const releaseCreatedTags = new Map(); // tagName -> { message: string|null }
let lastReleaseCreateTagMessage = null;
let nextReleaseTagLightweight = false;
// #562: attachToExistingTag repair mode. `lastReleaseCreatePostBody` captures
// the most recent POST /releases request body verbatim (never just its
// `tag_message`, unlike the #561 variable above) so a test can assert the
// wire body carries no `ref`/`tag_message` KEY AT ALL in attach mode, not
// merely an empty value for either. The stub also refuses a second
// POST /releases for a tag that already has a Release object (409, GitLab's
// own real-world response shape for this collision) — this is what backs
// the "GitLab's own refusal reaches the caller verbatim" case, reusing the
// same `releases` map release_update's own precheck already reads.
let lastReleaseCreatePostBody = null;

// ---- #282: post-write verify state --------------------------------------
// milestone_create/milestone_update now verify the fields they actually
// write (gitlab.cjs's performVerification, added #282). Ids >= 30 are
// handled dynamically here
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
// A countdown, not a plain one-shot boolean: release_update (#428) issues a
// PRECHECK GET against this same /releases/:tag_name path before its own
// write, so a simple "mangle the very next GET" toggle would corrupt the
// precheck instead of the post-write verify refetch it is meant to catch.
// -1 = disabled; 0 = mangle the very next GET (release_create's own case —
// its precheck hits the /repository/tags endpoint, never this one, so its
// very next GET here IS the verify refetch); N > 0 = let N GETs through
// unmangled first (release_update's own precheck), then mangle the one
// right after.
let releaseDescriptionMangleCountdown = -1;

// #430's protected_branches_list/protected_tags_list — a one-shot-per-call
// toggle (not a countdown, unlike releaseDescriptionMangleCountdown above:
// there is no precheck GET to let through first, each tool makes exactly
// one GET) so the SAME stub route serves the empty-set case first, then the
// populated case, proving both shapes off one fixture rather than inventing
// a second project id.
let protectedBranchesEmpty = true;
let protectedTagsEmpty = true;

// #633's pipeline_wait — pipeline 200 stays "running" for its first two
// polls and reaches "success" on the third, proving the tool genuinely
// polls more than once (never returns on the first still-running read),
// the same shape tests/pipeline-wait.test.sh's own stub already uses for
// the shell script this tool mirrors. In-process counter, never a
// WORK_DIR file: unlike that shell test's own stub (a fresh `curl` process
// per poll, no memory of its own), this whole test runs inside ONE Node
// process, so a closure variable is the honest, simpler equivalent.
let pipeline200PollCount = 0;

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
    // Task #1168: branch_compare takes its changed paths from the trees (empty base, head holding the one compared file).
    if (req.method === 'GET' && p === '/api/v4/projects/1/repository/merge_base') return send(200, { id: 'base-sha' });
    if (req.method === 'GET' && p.startsWith('/api/v4/projects/1/repository/commits/')) return send(200, { id: 'head-sha' });
    if (req.method === 'GET' && p === '/api/v4/projects/1/repository/tree') {
      const isHead = new URL(req.url, 'http://x').searchParams.get('ref') === 'head-sha';
      return send(200, isHead ? [{ id: 'blob-f', name: 'f.txt', type: 'blob', path: 'f.txt', mode: '100644' }] : []);
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/repository/compare') {
      return send(200, {
        commits: [
          { id: 'c1', short_id: 'c1s', title: 't1', message: 'm1', author_name: 'a1', authored_date: 'd1' },
        ],
        diffs: [{ old_path: 'f.txt', new_path: 'f.txt', new_file: false, deleted_file: false, renamed_file: false }],
      });
    }

    // ---- protected refs (#430, child of the #426 audit) --------------------
    if (req.method === 'GET' && p === '/api/v4/projects/1/protected_branches') {
      if (protectedBranchesEmpty) return sendLastPage([]);
      return sendLastPage([
        {
          id: 1,
          name: 'chore/release-v*',
          push_access_levels: [{ id: 1, access_level: 40, access_level_description: 'Maintainers', user_id: null, group_id: null }],
          merge_access_levels: [{ id: 2, access_level: 40, access_level_description: 'Maintainers', user_id: null, group_id: null }],
          unprotect_access_levels: [],
          allow_force_push: false,
        },
      ]);
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/protected_tags') {
      if (protectedTagsEmpty) return sendLastPage([]);
      return sendLastPage([
        {
          name: 'v*',
          create_access_levels: [{ id: 3, access_level: 30, access_level_description: 'Developers + Maintainers', user_id: null, group_id: null }],
        },
      ]);
    }

    // ---- tags ----------------------------------------------------------------
    // #561: a single GET .../repository/tags/<name> handler covers both
    // tag_create's own precheck (a name never created here is always 404,
    // `v9.9.9` stays the fixed already-there fixture) AND release_create's
    // own post-write tag-object verify (a name release_create's own POST
    // /releases actually created answers from `releaseCreatedTags`, real
    // `message` or simulated lightweight `null` alike).
    const tagGetMatch = p.match(/^\/api\/v4\/projects\/1\/repository\/tags\/([^/]+)$/);
    if (req.method === 'GET' && tagGetMatch) {
      const tagName = decodeURIComponent(tagGetMatch[1]);
      if (tagName === 'v9.9.9') {
        return send(200, { name: 'v9.9.9', commit: { id: 'already-there-sha' } });
      }
      if (releaseCreatedTags.has(tagName)) {
        const rec = releaseCreatedTags.get(tagName);
        return send(200, { name: tagName, message: rec.message, commit: { id: 'release-create-tag-sha' } });
      }
      return send(404, { message: '404 Tag Not Found' });
    }
    if (req.method === 'POST' && p === '/api/v4/projects/1/repository/tags') {
      tagCreatePosted = true;
      return send(201, { name: q.get('tag_name'), commit: { id: 'new-tag-sha' } });
    }

    // ---- releases (#270 — the tag+Release atomic creation) -----------------
    if (req.method === 'POST' && p === '/api/v4/projects/1/releases') {
      lastReleaseCreatePostBody = body;
      // #562: GitLab's own refusal for a tag that already carries a Release
      // object — surfaced verbatim by the tool (asToolResult's own
      // GitlabRequestError catch), never translated or swallowed. Checked
      // BEFORE the ordinary write path so a second attach-mode call against
      // an already-repaired tag hits this instead of silently overwriting.
      if (releases.has(body.tag_name)) {
        return send(409, { message: `Release already exists for tag "${body.tag_name}"` });
      }
      releaseCreatePosted = true;
      lastReleaseCreateTagMessage = body.tag_message;
      releases.set(body.tag_name, { tag_name: body.tag_name, name: body.name, description: body.description });
      // #561: mint the side-effect tag object — lightweight (null message)
      // when the one-shot toggle is armed, otherwise annotated with
      // whatever non-empty tag_message this POST actually carried.
      const tagMessage = nextReleaseTagLightweight
        ? null
        : typeof body.tag_message === 'string' && body.tag_message.trim() !== ''
          ? body.tag_message
          : null;
      nextReleaseTagLightweight = false;
      releaseCreatedTags.set(body.tag_name, { message: tagMessage });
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
      let description = rec.description;
      if (releaseDescriptionMangleCountdown === 0) {
        description = rec.description + ' MANGLED-ON-ECHO';
        releaseDescriptionMangleCountdown = -1;
      } else if (releaseDescriptionMangleCountdown > 0) {
        releaseDescriptionMangleCountdown -= 1;
      }
      return send(200, { tag_name: rec.tag_name, name: rec.name, description });
    }
    // release_update (#428) — edits description/name of an ALREADY-existing
    // Release in place; GitLab's own 404 for a tag with no Release attached
    // is what backs the "no Release for this tag" refusal case below.
    if (req.method === 'PUT' && releaseGetMatch) {
      const tagName = decodeURIComponent(releaseGetMatch[1]);
      const rec = releases.get(tagName);
      if (!rec) return send(404, { message: '404 Release Not Found' });
      releaseUpdatePut = true;
      if (typeof body.description === 'string') rec.description = body.description;
      if (typeof body.name === 'string') rec.name = body.name;
      releases.set(tagName, rec);
      return send(200, { tag_name: rec.tag_name, name: rec.name, description: rec.description });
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

    // ---- #633's pipeline_wait fixtures ------------------------------------
    // Pipeline 200: "running" for its first two polls, "success" on the
    // third — the still-running-then-succeeds case.
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/200') {
      pipeline200PollCount += 1;
      const status = pipeline200PollCount < 3 ? 'running' : 'success';
      return send(200, { id: 200, status, web_url: 'w200' });
    }
    // Pipeline 201: immediately "failed" — a terminal non-success outcome,
    // never folded into the timeout outcome.
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/201') {
      return send(200, { id: 201, status: 'failed', web_url: 'w201' });
    }
    // Pipeline 202: always "running" — never reaches a terminal status, so
    // only the tool's own --timeout ends the wait.
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/202') {
      return send(200, { id: 202, status: 'running', web_url: 'w202' });
    }
    // Pipeline 104: the DIFFERENT pipeline id --mrIid 50 (below) resolves to
    // — "success" on the very first poll, so mrIid resolution is exercised
    // against a pipeline id distinct from any literal --pipelineId case.
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/104') {
      return send(200, { id: 104, status: 'success', web_url: 'w104' });
    }
    // #638's pipeline_wait fixtures — "awaiting-action": Pipeline 203 rests
    // in "manual" (terminal for waiting purposes, immediate outcome), and
    // its own jobs list names exactly one blocking job ("deploy-prod").
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/203') {
      return send(200, { id: 203, status: 'manual', web_url: 'w203' });
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/203/jobs') {
      return sendLastPage([
        { id: 5001, status: 'manual', stage: 'deploy', name: 'deploy-prod', web_url: 'w203-deploy-prod' },
        { id: 5002, status: 'success', stage: 'test', name: 'unit-tests', web_url: 'w203-unit-tests' },
      ]);
    }
    // Pipeline 204 rests in "blocked" — the other awaiting-action status —
    // with an EMPTY jobs list (the read succeeds, nothing is actually
    // manual/blocked right now, e.g. a race): "waitingJobs" must be [],
    // never null (null means the READ itself failed, a different fact).
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/204') {
      return send(200, { id: 204, status: 'blocked', web_url: 'w204' });
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/204/jobs') {
      return sendLastPage([]);
    }
    // Pipeline 205 is "scheduled" (the "delayed" group) and never leaves it
    // — still waited on exactly like "running" until the tool's own
    // timeout, never "awaiting-action".
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/205') {
      return send(200, { id: 205, status: 'scheduled', web_url: 'w205' });
    }
    // Pipeline 206 rests in "manual" too, but its own jobs GET genuinely
    // FAILS (a 500) — the outcome must still be "awaiting-action", with
    // "waitingJobs": null (agent-core Task #638 rework r1, Reviewer Major
    // finding: this degrade-gracefully path — fetchAwaitingActionJobs'
    // OWN catch branch — was previously exercised zero times).
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/206') {
      return send(200, { id: 206, status: 'manual', web_url: 'w206' });
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/206/jobs') {
      return send(500, { message: 'stub: jobs list transport failure' });
    }
    // Pipeline 207 reports a status this classification has never heard of
    // — an UNRECOGNIZED future GitLab status must land in "running", never
    // treated as terminal (agent-core Task #638 rework r1, Reviewer Major
    // finding: this "unknown status must never be classified as terminal"
    // guarantee was previously asserted by comment only).
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/207') {
      return send(200, { id: 207, status: 'totally-unknown-future-status', web_url: 'w207' });
    }
    // MR 50 reports head_pipeline 104; MR 51 reports no head pipeline at
    // all — GitLab's own explicit "head_pipeline": null shape, never an
    // absent key.
    if (req.method === 'GET' && p === '/api/v4/projects/1/merge_requests/50') {
      return send(200, { iid: 50, head_pipeline: { id: 104 } });
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/merge_requests/51') {
      return send(200, { iid: 51, head_pipeline: null });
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
      const rec = { id, iid: id - 27, title: body.title, description: typeof body.description === 'string' ? body.description : null, state: 'active' };
      dynamicMilestones.set(id, rec);
      return send(201, { id: rec.id, iid: rec.iid, title: rec.title, description: rec.description, state: rec.state });
    }
    // milestone_create/milestone_update both PUT/GET a dynamic-id milestone
    // (>= 30) — the create path's post-write verify re-fetch (#282) lands
    // here too, since it is a plain GET on the same resource. #593:
    // milestone_update's own PUT no longer auto-vivifies a missing record —
    // a real GitLab PUT to a milestone id that was never created 404s, and
    // that is exactly the "milestone does not exist" refusal case this file
    // now tests; the PUT also learned "description" and a synthetic
    // `state_event: close` (mirroring milestone-close.cjs's own real write)
    // so a test can close a dynamic milestone first, then prove
    // milestone_update on it leaves that state alone.
    const dynamicMilestoneMatch = p.match(/^\/api\/v4\/projects\/1\/milestones\/(\d+)$/);
    if (dynamicMilestoneMatch && Number(dynamicMilestoneMatch[1]) >= 30) {
      const id = Number(dynamicMilestoneMatch[1]);
      if (req.method === 'PUT') {
        const rec = dynamicMilestones.get(id);
        if (!rec) return send(404, { message: '404 Milestone Not Found' });
        if (typeof body.title === 'string') rec.title = body.title;
        if (typeof body.description === 'string') rec.description = body.description;
        if (body.state_event) milestoneStateEvents.push({ id, state_event: body.state_event });
        if (body.state_event === 'close') rec.state = 'closed';
        if (body.state_event === 'activate') rec.state = 'active';
        dynamicMilestones.set(id, rec);
        return send(200, { id: rec.id, iid: rec.iid, title: rec.title, description: rec.description, state: rec.state });
      }
      if (req.method === 'GET') {
        const rec = dynamicMilestones.get(id);
        if (!rec) return send(404, { message: '404 Milestone Not Found' });
        const title = mangleNextMilestoneTitleRefetch ? rec.title + ' MANGLED-ON-ECHO' : rec.title;
        mangleNextMilestoneTitleRefetch = false;
        return send(200, { id: rec.id, iid: rec.iid, title, description: rec.description, state: rec.state });
      }
    }
    // milestone_close's own precondition GET, for a dynamic-id milestone —
    // #593's "closed milestone" milestone_update case closes a freshly
    // created dynamic milestone first (via the real milestone_close tool,
    // not a shortcut), which needs this route: no items ever assigned, so
    // the open-item refusal never fires and the close PUT above is reached.
    const dynamicMilestoneIssuesMatch = p.match(/^\/api\/v4\/projects\/1\/milestones\/(\d+)\/issues$/);
    if (req.method === 'GET' && dynamicMilestoneIssuesMatch && Number(dynamicMilestoneIssuesMatch[1]) >= 30) {
      return sendLastPage([]);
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
  // #577: branch_create's own name check now reads this project's own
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
  const miscConfigPath = path.join(workDir, 'misc-project-config.json');
  fs.writeFileSync(
    miscConfigPath,
    JSON.stringify({
      schema: 'kekrop-mcp-gitlab-config/1',
      host: 'http://example.invalid',
      projectPath: 'group/project',
      projectId: 1,
      defaultBranch: 'main',
      labels: { repo: 'repo::example' },
      roles: {},
      naming: {},
    }),
    'utf8',
  );
  process.env.MCP_GITLAB_PROJECT_CONFIG = miscConfigPath;
  require(path.join(toolsDir, '..', 'context.cjs')).loadAndCacheProjectConfig();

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
  // #561: the happy path must always carry a non-empty tag_message — GitLab
  // mints a lightweight tag otherwise. No tagMessage was passed above, so
  // this also proves the default (the effective release title) landed on
  // the wire.
  assertTrue(
    'release_create-tag-message-nonempty',
    typeof lastReleaseCreateTagMessage === 'string' && lastReleaseCreateTagMessage.trim() !== '',
    'release_create happy path did not send a non-empty tag_message in the POST body: ' + JSON.stringify(lastReleaseCreateTagMessage),
  );

  // #561: an explicitly-passed tagMessage reaches the wire verbatim.
  lastReleaseCreateTagMessage = null;
  await callOk('release_create-explicit-tag-message', 'release-create.cjs', {
    tagName: 'v1.2.7',
    ref: 'master',
    description: 'Release notes body for the explicit tag-message case.',
    tagMessage: 'Explicit tag message text -- v1.2.7',
  });
  assertTrue(
    'release_create-tag-message-verbatim',
    lastReleaseCreateTagMessage === 'Explicit tag message text -- v1.2.7',
    'release_create did not send the explicitly-passed tagMessage verbatim on the wire: ' + JSON.stringify(lastReleaseCreateTagMessage),
  );

  // #561: a tagMessage of "" or whitespace-only is refused up front, no
  // network call at all — never silently replaced by the default.
  const beforeTagMessageEmpty = requestLog.length;
  const tagMessageEmptyRes = await callRefused('release_create-tag-message-empty', 'release-create.cjs', {
    tagName: 'v1.2.8',
    ref: 'master',
    description: 'notes',
    tagMessage: '   ',
  });
  assertTrue(
    'release_create-tag-message-empty-no-network',
    requestLog.length === beforeTagMessageEmpty,
    'an empty/whitespace tagMessage should refuse before any network call, but a request was made',
  );
  if (tagMessageEmptyRes) {
    assertTrue(
      'release_create-tag-message-empty-message',
      tagMessageEmptyRes.content[0].text.indexOf('tagMessage') !== -1,
      'refusal did not name tagMessage: ' + tagMessageEmptyRes.content[0].text,
    );
  }

  // #561: the stub answers a LIGHTWEIGHT tag (no message) on the separate
  // post-write tags GET — release_create must refuse, naming that state,
  // even though the Release object itself was created successfully.
  nextReleaseTagLightweight = true;
  const lightweightTagRes = await callRefused('release_create-lightweight-tag-refused', 'release-create.cjs', {
    tagName: 'v1.2.6',
    ref: 'master',
    description: 'notes for the lightweight-tag refusal case',
  });
  if (lightweightTagRes) {
    assertTrue(
      'release_create-lightweight-tag-refused-message',
      lightweightTagRes.content[0].text.indexOf('LIGHTWEIGHT') !== -1,
      'release_create did not refuse naming the lightweight tag state: ' + lightweightTagRes.content[0].text,
    );
  }
  assertTrue(
    'release_create-lightweight-tag-toggle-consumed',
    nextReleaseTagLightweight === false,
    'the lightweight-tag one-shot toggle was armed but the stub never received the expected POST /releases',
  );

  // #561: the stub answers a genuinely ANNOTATED tag on the post-write GET
  // (the ordinary, unmangled case) and the tool succeeds end to end.
  await callOk('release_create-annotated-tag-succeeds', 'release-create.cjs', {
    tagName: 'v1.2.9',
    ref: 'master',
    description: 'notes for the annotated-tag success case',
  });

  // #428's release_update — edits the v1.2.3 Release the release_create case
  // just published, both description and name in the same call, verified
  // off the one PUT re-fetch (#282).
  const releaseUpdateRes = await callOk('release_update', 'release-update.cjs', {
    tagName: 'v1.2.3',
    description: 'Updated release notes body.',
    name: 'v1.2.3 (updated title)',
  });
  assertTrue('release_update-put', releaseUpdatePut, 'release_update success case never reached the stub PUT /releases/:tag_name');
  if (releaseUpdateRes) {
    const parsedUpdate = JSON.parse(releaseUpdateRes.content[0].text);
    assertTrue(
      'release_update-shape',
      parsedUpdate.tagName === 'v1.2.3' && parsedUpdate.name === 'v1.2.3 (updated title)',
      'release_update did not report the updated Release: ' + releaseUpdateRes.content[0].text,
    );
  }
  const releaseAfterUpdate = releases.get('v1.2.3');
  assertTrue(
    'release_update-stored-description',
    releaseAfterUpdate && releaseAfterUpdate.description === 'Updated release notes body.',
    'release_update did not actually change the stored description',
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
  // milestone_update (#593) — the one-ALLOWED-case-per-tool slot: title and
  // description together, off the milestone milestone_create just created
  // (dynamic id 30, the first one handed out — see nextDynamicMilestoneId).
  const milestoneUpdateRes = await callOk('milestone_update', 'milestone-update.cjs', {
    milestoneId: 30,
    title: 'v2.1.0-renamed',
    description: 'Updated description text.',
  });
  if (milestoneUpdateRes) {
    const parsed = JSON.parse(milestoneUpdateRes.content[0].text);
    assertTrue(
      'milestone_update-shape',
      parsed.title === 'v2.1.0-renamed' && parsed.description === 'Updated description text.',
      'milestone_update did not report the updated title/description: ' + milestoneUpdateRes.content[0].text,
    );
  }

  await callOk('label_events', 'label-events.cjs', { iid: 7 });

  // ---- #430's protected_branches_list/protected_tags_list ----------------
  // Empty-set case FIRST — Task #430's own "Done when" line asks for this
  // as its own oracle case, never merely an edge note: a project with no
  // protected refs configured must come back as an empty list, isError:
  // false, not a refusal.
  const pbEmptyRes = await callOk('protected_branches_list-empty', 'protected-branches-list.cjs', {});
  if (pbEmptyRes) {
    const parsed = JSON.parse(pbEmptyRes.content[0].text);
    assertTrue(
      'protected_branches_list-empty-shape',
      Array.isArray(parsed.protectedBranches) && parsed.protectedBranches.length === 0,
      'expected an empty protectedBranches array for a project with none configured: ' + pbEmptyRes.content[0].text,
    );
  }
  // Now the populated case — same endpoint, toggled fixture, proving the
  // reshape (push/merge access levels, allow_force_push) is correct too.
  protectedBranchesEmpty = false;
  const pbRes = await callOk('protected_branches_list', 'protected-branches-list.cjs', {});
  if (pbRes) {
    const parsed = JSON.parse(pbRes.content[0].text);
    const entry = parsed.protectedBranches[0];
    assertTrue(
      'protected_branches_list-shape',
      !!entry &&
        entry.name === 'chore/release-v*' &&
        entry.allowForcePush === false &&
        Array.isArray(entry.pushAccessLevels) &&
        entry.pushAccessLevels[0].accessLevel === 40 &&
        Array.isArray(entry.mergeAccessLevels) &&
        entry.mergeAccessLevels[0].accessLevel === 40,
      'protected_branches_list did not reshape the fixture correctly: ' + pbRes.content[0].text,
    );
  }

  const ptEmptyRes = await callOk('protected_tags_list-empty', 'protected-tags-list.cjs', {});
  if (ptEmptyRes) {
    const parsed = JSON.parse(ptEmptyRes.content[0].text);
    assertTrue(
      'protected_tags_list-empty-shape',
      Array.isArray(parsed.protectedTags) && parsed.protectedTags.length === 0,
      'expected an empty protectedTags array for a project with none configured: ' + ptEmptyRes.content[0].text,
    );
  }
  protectedTagsEmpty = false;
  const ptRes = await callOk('protected_tags_list', 'protected-tags-list.cjs', {});
  if (ptRes) {
    const parsed = JSON.parse(ptRes.content[0].text);
    const entry = parsed.protectedTags[0];
    assertTrue(
      'protected_tags_list-shape',
      !!entry && entry.name === 'v*' && Array.isArray(entry.createAccessLevels) && entry.createAccessLevels[0].accessLevel === 30,
      'protected_tags_list did not reshape the fixture correctly: ' + ptRes.content[0].text,
    );
  }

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

  // ---- #562: release_create's attachToExistingTag repair mode ------------
  // The default-flag-absent case above (release_create-existing-tag) already
  // proves the ordinary refusal is untouched. Everything below is the new
  // repair mode, reusing the SAME v9.9.9 fixture — a pre-existing,
  // lightweight tag with no Release object yet — since that is exactly the
  // out-of-band state this mode exists to repair.

  // attachToExistingTag: true together with ref — refused, no network call,
  // naming why: the tag already exists, there is nothing left to cut it from.
  const beforeAttachRefRef = requestLog.length;
  const attachWithRefRes = await callRefused('release_create-attach-refuses-ref', 'release-create.cjs', {
    tagName: 'v9.9.9',
    ref: 'master',
    description: 'attach-mode notes',
    attachToExistingTag: true,
  });
  assertTrue(
    'release_create-attach-refuses-ref-no-network',
    requestLog.length === beforeAttachRefRef,
    'attachToExistingTag:true together with ref should refuse before any network call, but a request was made',
  );
  if (attachWithRefRes) {
    assertTrue(
      'release_create-attach-refuses-ref-message',
      attachWithRefRes.content[0].text.indexOf('"ref"') !== -1 || attachWithRefRes.content[0].text.indexOf('ref') !== -1,
      'refusal did not name ref: ' + attachWithRefRes.content[0].text,
    );
  }

  // attachToExistingTag: true together with tagMessage — refused the same way.
  const beforeAttachTagMessage = requestLog.length;
  const attachWithTagMessageRes = await callRefused('release_create-attach-refuses-tag-message', 'release-create.cjs', {
    tagName: 'v9.9.9',
    description: 'attach-mode notes',
    attachToExistingTag: true,
    tagMessage: 'should be refused',
  });
  assertTrue(
    'release_create-attach-refuses-tag-message-no-network',
    requestLog.length === beforeAttachTagMessage,
    'attachToExistingTag:true together with tagMessage should refuse before any network call, but a request was made',
  );
  if (attachWithTagMessageRes) {
    assertTrue(
      'release_create-attach-refuses-tag-message-message',
      attachWithTagMessageRes.content[0].text.indexOf('tagMessage') !== -1,
      'refusal did not name tagMessage: ' + attachWithTagMessageRes.content[0].text,
    );
  }

  // attachToExistingTag: true on a tag that does NOT exist — refused, no
  // POST: this is a repair path, never an alternative create path.
  const beforeAttachMissingPosts = requestLog.filter((r) => r.method === 'POST' && r.path === '/api/v4/projects/1/releases').length;
  const attachMissingRes = await callRefused('release_create-attach-tag-does-not-exist', 'release-create.cjs', {
    tagName: 'v0.0.2-never-tagged',
    description: 'attach-mode notes',
    attachToExistingTag: true,
  });
  const afterAttachMissingPosts = requestLog.filter((r) => r.method === 'POST' && r.path === '/api/v4/projects/1/releases').length;
  assertTrue(
    'release_create-attach-tag-does-not-exist-no-post',
    afterAttachMissingPosts === beforeAttachMissingPosts,
    'attachToExistingTag:true must never mint a Release for a tag that does not exist, but a POST /releases was made anyway',
  );
  if (attachMissingRes) {
    assertTrue(
      'release_create-attach-tag-does-not-exist-message',
      attachMissingRes.content[0].text.indexOf('v0.0.2-never-tagged') !== -1,
      'refusal did not name the missing tag: ' + attachMissingRes.content[0].text,
    );
  }

  // attachToExistingTag: true on the pre-existing LIGHTWEIGHT v9.9.9 tag —
  // succeeds: exactly one POST /releases, whose body carries no "ref" and no
  // "tag_message" key at all, and the result REPORTS (never refuses) the
  // lightweight state plus the "tag pipeline already ran without a Release"
  // warning — the case #561's own verify would have refused outright.
  const beforeAttachSuccessPosts = requestLog.filter((r) => r.method === 'POST' && r.path === '/api/v4/projects/1/releases').length;
  const attachSuccessRes = await callOk('release_create-attach-lightweight-tag-succeeds', 'release-create.cjs', {
    tagName: 'v9.9.9',
    description: 'attach-mode notes for the lightweight-tag repair case',
    attachToExistingTag: true,
  });
  const afterAttachSuccessPosts = requestLog.filter((r) => r.method === 'POST' && r.path === '/api/v4/projects/1/releases').length;
  assertTrue(
    'release_create-attach-lightweight-tag-posted-exactly-once',
    afterAttachSuccessPosts === beforeAttachSuccessPosts + 1,
    'expected exactly one POST to /releases for the attach-mode success case, saw ' + (afterAttachSuccessPosts - beforeAttachSuccessPosts),
  );
  assertTrue(
    'release_create-attach-lightweight-tag-no-ref-in-body',
    !!lastReleaseCreatePostBody && !Object.prototype.hasOwnProperty.call(lastReleaseCreatePostBody, 'ref'),
    'attach-mode POST /releases body must carry no "ref" key at all: ' + JSON.stringify(lastReleaseCreatePostBody),
  );
  assertTrue(
    'release_create-attach-lightweight-tag-no-tag-message-in-body',
    !!lastReleaseCreatePostBody && !Object.prototype.hasOwnProperty.call(lastReleaseCreatePostBody, 'tag_message'),
    'attach-mode POST /releases body must carry no "tag_message" key at all: ' + JSON.stringify(lastReleaseCreatePostBody),
  );
  if (attachSuccessRes) {
    const attachSuccessText = attachSuccessRes.content[0].text;
    assertTrue(
      'release_create-attach-success-names-lightweight',
      attachSuccessText.indexOf('LIGHTWEIGHT') !== -1,
      'attach-mode success result did not name the lightweight tag state: ' + attachSuccessText,
    );
    // The Task's own oracle demands more than "the word appears somewhere":
    // the result must not be readable as an unqualified success — assert
    // the actual warning prose, not merely its presence as a stray string.
    assertTrue(
      'release_create-attach-success-warns-not-unqualified',
      attachSuccessText.indexOf('NOT AN UNQUALIFIED SUCCESS') !== -1 &&
        attachSuccessText.indexOf('tag pipeline has') !== -1 &&
        attachSuccessText.indexOf('already run with no Release object to read') !== -1 &&
        attachSuccessText.indexOf('checked BY HAND') !== -1,
      'attach-mode success result did not carry the full repair warning: ' + attachSuccessText,
    );
  }

  // attachToExistingTag: true AGAIN on the now-repaired v9.9.9 tag — GitLab's
  // own refusal (a Release already exists for this tag) reaches the caller
  // verbatim, never translated or swallowed.
  const attachAgainRes = await callRefused('release_create-attach-release-already-exists', 'release-create.cjs', {
    tagName: 'v9.9.9',
    description: 'attach-mode notes, second attempt',
    attachToExistingTag: true,
  });
  if (attachAgainRes) {
    assertTrue(
      'release_create-attach-release-already-exists-message',
      attachAgainRes.content[0].text.indexOf('Release already exists for tag') !== -1 &&
        attachAgainRes.content[0].text.indexOf('v9.9.9') !== -1 &&
        attachAgainRes.content[0].text.indexOf('409') !== -1,
      "GitLab's own already-exists refusal was not surfaced verbatim: " + attachAgainRes.content[0].text,
    );
  }

  // release_update: no Release exists for this tag — refused, naming the
  // tag, and it must never create one as a side effect (no PUT reaches the
  // stub for this case) — the deliberate mirror of release_create's own
  // refuse-on-existing-tag rule just above.
  const beforeReleaseUpdatePuts = requestLog.filter((r) => r.method === 'PUT' && r.path.indexOf('/releases/') !== -1).length;
  const releaseUpdateMissingRes = await callRefused('release_update-no-release-for-tag', 'release-update.cjs', {
    tagName: 'v0.0.1-never-released',
    description: 'notes',
  });
  const afterReleaseUpdatePuts = requestLog.filter((r) => r.method === 'PUT' && r.path.indexOf('/releases/') !== -1).length;
  assertTrue(
    'release_update-no-release-for-tag-no-put',
    afterReleaseUpdatePuts === beforeReleaseUpdatePuts,
    'release_update must never create a Release as a side effect of a missing-Release refusal, but a PUT was made anyway',
  );
  if (releaseUpdateMissingRes) {
    assertTrue(
      'release_update-no-release-for-tag-names-tag',
      releaseUpdateMissingRes.content[0].text.indexOf('v0.0.1-never-released') !== -1,
      'refusal did not name the tag: ' + releaseUpdateMissingRes.content[0].text,
    );
  }

  // release_update: nothing to update (neither description nor name given)
  // — refused before any network call.
  const beforeReleaseUpdateNothing = requestLog.length;
  const releaseUpdateNothingRes = await callRefused('release_update-nothing-to-update', 'release-update.cjs', { tagName: 'v1.2.3' });
  assertTrue(
    'release_update-nothing-to-update-no-network',
    requestLog.length === beforeReleaseUpdateNothing,
    'release_update with neither description nor name should refuse before any network call, but a request was made',
  );
  if (releaseUpdateNothingRes) {
    assertTrue(
      'release_update-nothing-to-update-message',
      releaseUpdateNothingRes.content[0].text.indexOf('nothing to update') !== -1,
      'refusal did not say there was nothing to update: ' + releaseUpdateNothingRes.content[0].text,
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
  // re-fetch verify makes right after the POST. release_create's own
  // precheck (does the TAG already exist) hits the /repository/tags
  // endpoint, never /releases — so the very next GET to /releases/:tag
  // here IS the verify refetch: countdown 0, mangle immediately.
  releaseDescriptionMangleCountdown = 0;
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
    releaseDescriptionMangleCountdown === -1,
    'the mangle countdown was armed but the stub never received the expected re-fetch GET',
  );

  // release_update: the description gets corrupted on the automatic
  // re-fetch verify makes right after the PUT — reuses the same fixture
  // (v1.2.3) release_update's own allowed case above already established.
  // UNLIKE release_create above, release_update's own precheck (does a
  // Release already exist for this tag) GETs this SAME /releases/:tag
  // endpoint before its write — so countdown 1 lets that one precheck GET
  // through unmangled and mangles the very next one, the actual post-write
  // verify refetch.
  releaseDescriptionMangleCountdown = 1;
  const releaseUpdateMismatchRes = await callRefused('release_update-verify-catches-mismatch', 'release-update.cjs', {
    tagName: 'v1.2.3',
    description: 'Release notes body that the stub will mangle on re-fetch.',
  });
  if (releaseUpdateMismatchRes) {
    assertTrue(
      'release_update-verify-catches-mismatch-message',
      releaseUpdateMismatchRes.content[0].text.indexOf('post-write verification failed') !== -1,
      'release_update did not report a post-write verification failure: ' + releaseUpdateMismatchRes.content[0].text,
    );
  }
  assertTrue(
    'release_update-verify-mangle-toggle-consumed',
    releaseDescriptionMangleCountdown === -1,
    'the mangle countdown was armed but the stub never received the expected precheck+verify GET pair',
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

  // milestone_update: a clean fixture milestone first (unmangled create),
  // then the mangle toggle armed only for the update's own re-fetch — proves
  // the case is milestone_update's own verify catching it, not a leftover
  // from create.
  const updateFixtureRes = await callOk('milestone_create-for-update-mismatch-fixture', 'milestone-create.cjs', {
    title: 'zz-update-mismatch-fixture',
  });
  const updateFixtureId = updateFixtureRes ? JSON.parse(updateFixtureRes.content[0].text).id : null;
  assertTrue('milestone_update-mismatch-fixture-created', typeof updateFixtureId === 'number', 'could not read back the fixture milestone id');
  mangleNextMilestoneTitleRefetch = true;
  const milestoneUpdateMismatchRes = await callRefused('milestone_update-verify-catches-mismatch', 'milestone-update.cjs', {
    milestoneId: updateFixtureId,
    title: 'zz-verify-mismatch-updated',
  });
  if (milestoneUpdateMismatchRes) {
    assertTrue(
      'milestone_update-verify-catches-mismatch-message',
      milestoneUpdateMismatchRes.content[0].text.indexOf('post-write verification failed') !== -1,
      'milestone_update did not report a post-write verification failure: ' + milestoneUpdateMismatchRes.content[0].text,
    );
  }
  assertTrue(
    'milestone_update-verify-mangle-toggle-consumed',
    mangleNextMilestoneTitleRefetch === false,
    'the one-shot mangle toggle was armed but the stub never received the expected re-fetch GET',
  );

  // milestone_update refusals (#593's own "Done when": no field given; a
  // milestone that does not exist; a closed milestone — decided ALLOWED,
  // proved by asserting the returned state stays "closed").
  const milestoneUpdateNoFieldRes = await callRefused('milestone_update-no-field', 'milestone-update.cjs', { milestoneId: updateFixtureId });
  if (milestoneUpdateNoFieldRes) {
    assertTrue(
      'milestone_update-no-field-message',
      milestoneUpdateNoFieldRes.content[0].text.indexOf('at least one') !== -1,
      'refusal did not explain that at least one of title/description is required: ' + milestoneUpdateNoFieldRes.content[0].text,
    );
  }
  const milestoneUpdateNotFoundBefore = requestLog.length;
  const milestoneUpdateNotFoundRes = await callRefused('milestone_update-not-found', 'milestone-update.cjs', { milestoneId: 999, title: 'irrelevant' });
  const milestoneUpdateNotFoundPut = requestLog.slice(milestoneUpdateNotFoundBefore).some((r) => r.method === 'PUT' && r.path === '/api/v4/projects/1/milestones/999');
  assertTrue('milestone_update-not-found-put-attempted', milestoneUpdateNotFoundPut, 'milestone_update never attempted the PUT for a milestone id nothing created');
  if (milestoneUpdateNotFoundRes) {
    assertTrue(
      'milestone_update-not-found-message',
      milestoneUpdateNotFoundRes.content[0].text.indexOf('404') !== -1 || milestoneUpdateNotFoundRes.content[0].text.toLowerCase().indexOf('not found') !== -1,
      'refusal did not surface the 404 for a nonexistent milestone: ' + milestoneUpdateNotFoundRes.content[0].text,
    );
  }

  // Closed milestone: milestone_update is ALLOWED — closes a freshly
  // created dynamic milestone through the real milestone_close tool first
  // (no items ever assigned to it, so its own open-item precondition
  // passes), then proves milestone_update both succeeds on it AND reports
  // "state": "closed" unchanged — this tool's PUT body never carries
  // state_event, so the fixture itself cannot reopen it either.
  const closedFixtureRes = await callOk('milestone_create-for-update-closed-fixture', 'milestone-create.cjs', {
    title: 'zz-closed-fixture',
  });
  const closedFixtureId = closedFixtureRes ? JSON.parse(closedFixtureRes.content[0].text).id : null;
  assertTrue('milestone_update-closed-fixture-created', typeof closedFixtureId === 'number', 'could not read back the fixture milestone id');
  await callOk('milestone_close-for-update-closed-fixture', 'milestone-close.cjs', { milestoneId: closedFixtureId });
  const milestoneUpdateOnClosedRes = await callOk('milestone_update-on-closed-milestone', 'milestone-update.cjs', {
    milestoneId: closedFixtureId,
    description: 'Fixed a typo in the SemVer rationale after the cut.',
  });
  if (milestoneUpdateOnClosedRes) {
    const parsed = JSON.parse(milestoneUpdateOnClosedRes.content[0].text);
    assertTrue(
      'milestone_update-closed-state-untouched',
      parsed.state === 'closed' && parsed.description === 'Fixed a typo in the SemVer rationale after the cut.',
      'milestone_update on a closed milestone either reopened it or did not persist the description: ' + milestoneUpdateOnClosedRes.content[0].text,
    );
  }

  // ---- #788: milestone_reopen (MCP-REL-13) ---------------------------------
  // Closed -> PUT state_event=activate; already active -> success, no write;
  // a non-Architect role is refused by the permission policy.
  const reopenFixtureRes = await callOk('milestone_create-for-reopen-fixture', 'milestone-create.cjs', { title: 'zz-reopen-fixture' });
  const reopenFixtureId = reopenFixtureRes ? JSON.parse(reopenFixtureRes.content[0].text).id : null;
  assertTrue('milestone_reopen-fixture-created', typeof reopenFixtureId === 'number', 'could not read back the fixture milestone id');
  await callOk('milestone_close-for-reopen-fixture', 'milestone-close.cjs', { milestoneId: reopenFixtureId });
  const reopenEventsBefore = milestoneStateEvents.length;
  const reopenClosedRes = await callOk('milestone_reopen-closed', 'milestone-reopen.cjs', { milestoneId: reopenFixtureId });
  assertTrue(
    'milestone_reopen-closed-sent-activate-put',
    milestoneStateEvents.length === reopenEventsBefore + 1 && milestoneStateEvents[reopenEventsBefore].id === reopenFixtureId && milestoneStateEvents[reopenEventsBefore].state_event === 'activate',
    'milestone_reopen on a closed milestone did not send exactly one PUT with state_event=activate: ' + JSON.stringify(milestoneStateEvents.slice(reopenEventsBefore)),
  );
  if (reopenClosedRes) {
    const parsed = JSON.parse(reopenClosedRes.content[0].text);
    assertTrue('milestone_reopen-closed-state-active', parsed.state === 'active' && parsed.alreadyActive === false, 'unexpected result: ' + reopenClosedRes.content[0].text);
  }
  const reopenEventsActive = milestoneStateEvents.length;
  const reopenActiveRes = await callOk('milestone_reopen-already-active', 'milestone-reopen.cjs', { milestoneId: reopenFixtureId });
  assertTrue('milestone_reopen-already-active-no-write', milestoneStateEvents.length === reopenEventsActive, 'milestone_reopen on an active milestone sent a write');
  if (reopenActiveRes) {
    const parsed = JSON.parse(reopenActiveRes.content[0].text);
    assertTrue('milestone_reopen-already-active-reported', parsed.state === 'active' && parsed.alreadyActive === true, 'unexpected result: ' + reopenActiveRes.content[0].text);
  }
  await callRefused('milestone_reopen-bad-id', 'milestone-reopen.cjs', { milestoneId: 0 });
  const reopenPolicy = require(path.join(toolsDir, '..', 'policy.cjs'));
  for (const role of ['coder', 'devops', 'tech-writer', 'reviewer', 'qa', 'runner']) {
    const verdict = reopenPolicy.checkToolPermission(role, 'milestone_reopen', { milestoneId: reopenFixtureId }, {});
    assertTrue('milestone_reopen-refused-for-' + role, verdict && verdict.ok === false, 'role ' + role + ' was not refused: ' + JSON.stringify(verdict));
  }
  const reopenArchitect = reopenPolicy.checkToolPermission('architect', 'milestone_reopen', { milestoneId: reopenFixtureId }, {});
  assertTrue('milestone_reopen-allowed-for-architect', reopenArchitect && reopenArchitect.ok === true, 'architect was refused: ' + JSON.stringify(reopenArchitect));

  // ---- #633's pipeline_wait -----------------------------------------------

  // Still-running pipeline that only succeeds on its third poll — proves
  // genuine polling (poll interval kept short so the test stays fast).
  const pw200Res = await callOk('pipeline_wait-still-running-then-success', 'pipeline-wait.cjs', {
    pipelineId: 200,
    pollIntervalSeconds: 1,
    timeoutSeconds: 30,
  });
  if (pw200Res) {
    const parsed = JSON.parse(pw200Res.content[0].text);
    assertTrue(
      'pipeline_wait-still-running-then-success-outcome',
      parsed.outcome === 'success' && parsed.status === 'success' && parsed.pollCount >= 3,
      'pipeline_wait did not genuinely poll past the first still-running read: ' + pw200Res.content[0].text,
    );
  }

  // Immediately-failed pipeline — a terminal "non-success" outcome, never
  // "timeout".
  const pw201Res = await callOk('pipeline_wait-immediately-failed', 'pipeline-wait.cjs', {
    pipelineId: 201,
    pollIntervalSeconds: 1,
    timeoutSeconds: 30,
  });
  if (pw201Res) {
    const parsed = JSON.parse(pw201Res.content[0].text);
    assertTrue(
      'pipeline_wait-immediately-failed-outcome',
      parsed.outcome === 'non-success' && parsed.status === 'failed',
      'pipeline_wait did not report the failed pipeline as a distinct non-success outcome: ' + pw201Res.content[0].text,
    );
  }

  // Never-terminal pipeline — only the tool's own timeout ends the wait, a
  // DISTINCT outcome from "non-success" above, never collapsed into it.
  const pw202Res = await callOk('pipeline_wait-timeout', 'pipeline-wait.cjs', {
    pipelineId: 202,
    pollIntervalSeconds: 1,
    timeoutSeconds: 2,
  });
  if (pw202Res) {
    const parsed = JSON.parse(pw202Res.content[0].text);
    assertTrue(
      'pipeline_wait-timeout-outcome',
      parsed.outcome === 'timeout' && parsed.status === 'running',
      'pipeline_wait did not report a distinct timeout outcome for a pipeline that never leaves running: ' + pw202Res.content[0].text,
    );
    // #753: the outcome-bound guidance lives in the result, not in the (length-capped) tool description.
    assertTrue(
      'pipeline_wait-timeout-nextstep',
      typeof parsed.nextStep === 'string' && parsed.nextStep.includes('call pipeline_wait again with pipelineId 202') && parsed.nextStep.includes('looks stuck'),
      'pipeline_wait timeout result carries no nextStep telling the caller to call again / how to spot a stuck pipeline: ' + pw202Res.content[0].text,
    );
  }

  // #633 rework r2 (Critical): a pollIntervalSeconds FAR larger than
  // timeoutSeconds — the Reviewer's own reproduced combination — must still
  // return a graceful timeout at ~timeoutSeconds, never block for the full
  // pollIntervalSeconds. Measures actual wall-clock time to prove the sleep
  // was genuinely clamped, not merely that the outcome field says the right
  // thing while the process silently blocked for 60s regardless.
  const pw202LargeIntervalStart = Date.now();
  const pw202LargeIntervalRes = await callOk('pipeline_wait-large-poll-interval', 'pipeline-wait.cjs', {
    pipelineId: 202,
    timeoutSeconds: 1,
    pollIntervalSeconds: 60,
  });
  const pw202LargeIntervalElapsedMs = Date.now() - pw202LargeIntervalStart;
  if (pw202LargeIntervalRes) {
    const parsed = JSON.parse(pw202LargeIntervalRes.content[0].text);
    assertTrue(
      'pipeline_wait-large-poll-interval-outcome',
      parsed.outcome === 'timeout' && parsed.status === 'running',
      'pipeline_wait did not report a graceful timeout for pollIntervalSeconds far larger than timeoutSeconds: ' + pw202LargeIntervalRes.content[0].text,
    );
  }
  assertTrue(
    'pipeline_wait-large-poll-interval-actually-clamped',
    pw202LargeIntervalElapsedMs < 10000,
    'pipeline_wait took ' + pw202LargeIntervalElapsedMs + 'ms for timeoutSeconds:1/pollIntervalSeconds:60 — the sleep was not actually clamped to the deadline',
  );

  // mrIid resolution to its own head pipeline (104, distinct from any
  // literal pipelineId case above), which then succeeds.
  const pw50Res = await callOk('pipeline_wait-mriid-resolves-head-pipeline', 'pipeline-wait.cjs', {
    mrIid: 50,
    pollIntervalSeconds: 1,
    timeoutSeconds: 30,
  });
  if (pw50Res) {
    const parsed = JSON.parse(pw50Res.content[0].text);
    assertTrue(
      'pipeline_wait-mriid-resolves-head-pipeline-id',
      parsed.pipelineId === 104 && parsed.outcome === 'success',
      'pipeline_wait did not resolve --mrIid 50 to its own head pipeline 104: ' + pw50Res.content[0].text,
    );
  }

  // mrIid whose MR reports no head pipeline at all — refused, no pipeline
  // endpoint ever hit.
  const pw51Before = requestLog.length;
  const pw51Res = await callRefused('pipeline_wait-mriid-no-head-pipeline', 'pipeline-wait.cjs', {
    mrIid: 51,
    pollIntervalSeconds: 1,
    timeoutSeconds: 30,
  });
  const pw51HitPipelinesEndpoint = requestLog.slice(pw51Before).some((r) => r.path.indexOf('/pipelines/') !== -1);
  assertTrue(
    'pipeline_wait-mriid-no-head-pipeline-no-pipeline-call',
    !pw51HitPipelinesEndpoint,
    'pipeline_wait hit a /pipelines/ endpoint despite MR 51 reporting no head pipeline at all',
  );
  if (pw51Res) {
    assertTrue(
      'pipeline_wait-mriid-no-head-pipeline-message',
      pw51Res.content[0].text.indexOf('no head pipeline') !== -1,
      'refusal did not name the missing head pipeline: ' + pw51Res.content[0].text,
    );
  }

  // Both pipelineId and mrIid given together, and neither given at all —
  // both refused with no network call.
  const pwBothBefore = requestLog.length;
  await callRefused('pipeline_wait-both-args', 'pipeline-wait.cjs', { pipelineId: 200, mrIid: 50 });
  assertTrue('pipeline_wait-both-args-no-network', requestLog.length === pwBothBefore, 'pipeline_wait made a network call despite both pipelineId and mrIid being given');

  const pwNeitherBefore = requestLog.length;
  await callRefused('pipeline_wait-neither-arg', 'pipeline-wait.cjs', {});
  assertTrue('pipeline_wait-neither-arg-no-network', requestLog.length === pwNeitherBefore, 'pipeline_wait made a network call despite neither pipelineId nor mrIid being given');

  // timeoutSeconds above this tool's own cap — refused, naming the cap, no
  // network call at all (this module's own header: a value above the
  // measured harness ceiling could never come back as a graceful outcome).
  const pwTooLongBefore = requestLog.length;
  const pwTooLongRes = await callRefused('pipeline_wait-timeout-too-long', 'pipeline-wait.cjs', { pipelineId: 200, timeoutSeconds: 999 });
  assertTrue('pipeline_wait-timeout-too-long-no-network', requestLog.length === pwTooLongBefore, 'pipeline_wait made a network call despite an out-of-range timeoutSeconds');
  if (pwTooLongRes) {
    assertTrue(
      'pipeline_wait-timeout-too-long-message',
      pwTooLongRes.content[0].text.indexOf('exceeds') !== -1,
      'refusal did not name the exceeded cap: ' + pwTooLongRes.content[0].text,
    );
  }

  // ---- #638's pipeline_wait "awaiting-action" outcome ---------------------

  // Pipeline 203 rests in "manual" — awaiting-action IMMEDIATELY, naming
  // "deploy-prod" (the one job actually sitting "manual"), never
  // "unit-tests" (already "success").
  const pw203Res = await callOk('pipeline_wait-awaiting-action-manual', 'pipeline-wait.cjs', {
    pipelineId: 203,
    pollIntervalSeconds: 1,
    timeoutSeconds: 30,
  });
  if (pw203Res) {
    const parsed = JSON.parse(pw203Res.content[0].text);
    assertTrue(
      'pipeline_wait-awaiting-action-manual-outcome',
      parsed.outcome === 'awaiting-action' && parsed.status === 'manual' && parsed.statusGroup === 'awaiting-action',
      'pipeline_wait did not report the immediate awaiting-action outcome for a "manual" pipeline: ' + pw203Res.content[0].text,
    );
    const jobNames = Array.isArray(parsed.waitingJobs) ? parsed.waitingJobs.map((j) => j.name) : null;
    assertTrue(
      'pipeline_wait-awaiting-action-manual-names-job',
      Array.isArray(jobNames) && jobNames.indexOf('deploy-prod') !== -1 && jobNames.indexOf('unit-tests') === -1,
      'pipeline_wait did not name exactly the blocking job: ' + pw203Res.content[0].text,
    );
    assertTrue(
      'pipeline_wait-awaiting-action-nextstep',
      typeof parsed.nextStep === 'string' && parsed.nextStep.includes('more waiting changes nothing') && parsed.nextStep.includes('waitingJobs'),
      'pipeline_wait awaiting-action result carries no nextStep saying a deliberate act, not more waiting, is needed: ' + pw203Res.content[0].text,
    );
  }

  // Pipeline 204 rests in "blocked" — awaiting-action too, but the jobs
  // read genuinely finds nothing blocking right now: waitingJobs is [],
  // never null (null is reserved for "the read itself failed").
  const pw204Res = await callOk('pipeline_wait-awaiting-action-blocked', 'pipeline-wait.cjs', {
    pipelineId: 204,
    pollIntervalSeconds: 1,
    timeoutSeconds: 30,
  });
  if (pw204Res) {
    const parsed = JSON.parse(pw204Res.content[0].text);
    assertTrue(
      'pipeline_wait-awaiting-action-blocked-outcome',
      parsed.outcome === 'awaiting-action' && parsed.status === 'blocked',
      'pipeline_wait did not report the immediate awaiting-action outcome for a "blocked" pipeline: ' + pw204Res.content[0].text,
    );
    assertTrue(
      'pipeline_wait-awaiting-action-blocked-empty-job-list',
      Array.isArray(parsed.waitingJobs) && parsed.waitingJobs.length === 0,
      'pipeline_wait did not report an empty (never null) waitingJobs for a genuinely job-less blocked pipeline: ' + pw204Res.content[0].text,
    );
  }

  // Pipeline 205 is "scheduled" (the "delayed" group) and never leaves it —
  // still times out exactly like "running", never "awaiting-action", with
  // statusGroup "delayed" on the timeout outcome.
  const pw205Res = await callOk('pipeline_wait-delayed-timeout', 'pipeline-wait.cjs', {
    pipelineId: 205,
    pollIntervalSeconds: 1,
    timeoutSeconds: 2,
  });
  if (pw205Res) {
    const parsed = JSON.parse(pw205Res.content[0].text);
    assertTrue(
      'pipeline_wait-delayed-timeout-outcome',
      parsed.outcome === 'timeout' && parsed.status === 'scheduled' && parsed.statusGroup === 'delayed',
      'pipeline_wait did not report a "delayed"-group timeout for a pipeline stuck "scheduled": ' + pw205Res.content[0].text,
    );
  }

  // Pipeline 206 rests in "manual" but its own jobs GET genuinely fails
  // (500) — the outcome must still be "awaiting-action" (never an error,
  // never collapsed into "timeout"), with "waitingJobs": null, DISTINCT
  // from the genuinely-empty [] case 204 already proves.
  const pw206Res = await callOk('pipeline_wait-awaiting-action-jobs-read-failure', 'pipeline-wait.cjs', {
    pipelineId: 206,
    pollIntervalSeconds: 1,
    timeoutSeconds: 30,
  });
  if (pw206Res) {
    const parsed = JSON.parse(pw206Res.content[0].text);
    assertTrue(
      'pipeline_wait-awaiting-action-jobs-read-failure-outcome',
      parsed.outcome === 'awaiting-action' && parsed.status === 'manual',
      'pipeline_wait did not report awaiting-action despite a failed jobs read: ' + pw206Res.content[0].text,
    );
    assertTrue(
      'pipeline_wait-awaiting-action-jobs-read-failure-null-jobs',
      parsed.waitingJobs === null,
      'pipeline_wait did not report waitingJobs:null (distinct from a genuinely empty []) when the jobs read itself failed: ' + pw206Res.content[0].text,
    );
  }

  // Pipeline 207 reports a status this classification has never heard of —
  // it must land in the "running" group, never treated as terminal: still
  // times out exactly like an ordinary "running" pipeline, never
  // "awaiting-action" and never a crash.
  const pw207Res = await callOk('pipeline_wait-unknown-status-is-running', 'pipeline-wait.cjs', {
    pipelineId: 207,
    pollIntervalSeconds: 1,
    timeoutSeconds: 2,
  });
  if (pw207Res) {
    const parsed = JSON.parse(pw207Res.content[0].text);
    assertTrue(
      'pipeline_wait-unknown-status-is-running-outcome',
      parsed.outcome === 'timeout' && parsed.status === 'totally-unknown-future-status' && parsed.statusGroup === 'running',
      'pipeline_wait did not classify an unrecognized status as the "running" group: ' + pw207Res.content[0].text,
    );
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
    'OK: all mcp-gitlab-misc.test.sh cases passed (one case per tool: branch_create/delete/get/compare, ' +
      'tag_create, pipeline_list/get, job_log, milestone_list/get/items/create/update/close, label_events, ' +
      'release_create, release_update, protected_branches_list, protected_tags_list, plus bad-tag-name ' +
      'refusal, existing-tag refusal, milestone_close refused-while-open, release_create ' +
      'bad-tag-name/existing-tag refusals, release_update no-Release-for-tag/nothing-to-update refusals, ' +
      'protected_branches_list/protected_tags_list empty-set-then-populated cases (#430), #561\'s ' +
      'release_create tag_message default/verbatim/empty-refusal and lightweight-tag-refused/' +
      'annotated-tag-succeeds post-write tag-object verify cases, #562\'s release_create ' +
      'attachToExistingTag repair mode (ref/tagMessage refused together with it, tag-must-already-exist ' +
      'refusal, lightweight-tag succeeds with the no-ref/no-tag_message wire body and the full ' +
      'not-an-unqualified-success warning, and GitLab\'s own release-already-exists refusal surfaced ' +
      'verbatim), #593\'s milestone_update (replacing milestone_rename: title/description update, ' +
      'nothing-to-update refusal, not-found refusal, and update-on-a-closed-milestone leaving state ' +
      'untouched), #282 ' +
      'post-write verify catching a mangled re-fetch for release_create/release_update/milestone_create/' +
      'milestone_update, #788\'s milestone_reopen (closed gets PUT state_event=activate, already-active no write, ' +
      'non-Architect roles refused), and #633\'s pipeline_wait (still-running-then-success proving genuine polling, ' +
      'immediately-failed as a distinct non-success outcome, a never-terminal pipeline reaching a distinct ' +
      'timeout outcome, mrIid resolution to its own head pipeline, mrIid with no head pipeline refused with ' +
      'no pipeline call, both/neither of pipelineId+mrIid refused with no network call, and an ' +
      'out-of-range timeoutSeconds refused naming the cap, and (#633 rework r2) a pollIntervalSeconds far ' +
      'larger than timeoutSeconds still returning a graceful, genuinely-clamped timeout rather than blocking ' +
      'for the full interval), and agent-core Task #638\'s pipeline_wait awaiting-action outcome (a "manual" ' +
      'pipeline reaches it immediately naming the one blocking job, a "blocked" pipeline reaches it with a ' +
      'genuinely empty (never null) waitingJobs, and a "scheduled" pipeline stays in the "delayed" group and ' +
      'still times out like "running", never "awaiting-action", plus (rework r1, Reviewer findings) a "manual" ' +
      'pipeline whose own jobs GET genuinely FAILS still reaches awaiting-action with waitingJobs:null (distinct ' +
      'from the already-empty [] case), and an unrecognized future status is classified as "running" and still ' +
      'times out, never awaiting-action))\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
