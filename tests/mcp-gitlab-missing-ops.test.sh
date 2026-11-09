#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for the seven tools #288 adds to tooling/mcp-gitlab/tools/ to close
# the three operations the #280 coverage audit found with NO tool at all: project
# CI/CD variables (variable_list, variable_get, variable_set), tag and
# Release deletion (tag_delete, release_delete), and pipeline/job retry
# (pipeline_retry, job_retry) — plus the shared context.cjs helper this Task
# adds, withPermissionFloorHint. #361 extends this same file with the two
# tools closing the one remaining no-tool-at-all gap: pipeline_cancel/
# job_cancel (field-notes.md §9's "cancel any superseded pipelines" line had
# no tool to perform it with). #427 extends this same file with job_play
# (child of the #426 audit) — the confirmed gap that actually blocked the
# v2.0.11 release cut: playing a manual job (`when: manual`, e.g.
# `sync-instructions`) had no tool at all. Same shape and spirit as
# tests/mcp-gitlab-misc.test.sh: deliberately at the repository ROOT,
# outside every vendored layer (core/, tooling/, stack/*) — nothing here is
# added to .claude/instructions.yml and the drift manifest does not grow.
# Runs against the WORKING TREE copies of every module this Task adds, never
# a vendored one.
#
# Self-contained: NO real network call and NO real GitLab token — the whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), using Node's stdlib `http` module, and a
# throwaway PAT file written into a scratch directory (the exact recipe
# tests/mcp-gitlab-client.test.sh already established). Each tool module is
# `require()`d and its `handler(args)` invoked directly — never through the
# JSON-RPC transport (server.cjs's own oracle already covers that layer).
#
# Picked up by the shared tests-core CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this Task adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# NEVER exercises a destructive operation against real GitLab state (#288's
# own instruction, extended to #361's two cancel tools too) — every case
# here runs entirely against this file's own stub server, proving behaviour
# against a fake, never a live instance.
#
# Cases:
#   One ALLOWED case per tool (7): variable_list, variable_get, variable_set
#   (both the CREATE branch — probe 404, then POST — and the UPDATE branch —
#   probe 200, then PUT), tag_delete, release_delete, pipeline_retry,
#   job_retry.
#   Precondition refusals, no network call at all: variable_get/variable_set
#   on a malformed key; variable_set on an empty value; pipeline_retry/
#   job_retry on a non-integer id; tag_delete/release_delete on an empty
#   name.
#   Guardrail cases (the destructive/permission-sensitive half, not just the
#   happy path):
#     - variable_list/variable_get/variable_set each rewrite a bare 403 into
#       a message naming the permission-floor cause (field-notes.md §6).
#     - The SAME rewrite does NOT fire on a different status code (500) —
#       proving the hint is narrowly scoped to 403, not a blanket rewrite.
#     - tag_delete reports GitLab's own protected-tag refusal text verbatim,
#       never translated into something vaguer.
#     - release_delete reports GitLab's own not-found refusal verbatim.
#     - variable_set never echoes the secret value back in its own result —
#       on the success path, on a write error whose raw GitLab body echoes
#       the value verbatim, and on a performVerification mismatch (the
#       re-fetch reporting a value different from what was sent) — neither
#       the sent value nor the wrongly-stored one leaks (#288 rework r1).
#     - pipeline_retry/job_retry report GitLab's own refusal verbatim too,
#       mirroring tag_delete/release_delete (#288 rework r1).
#     - job_retry's returned id differs from the requested jobId (GitLab
#       creates a new job on retry — unlike pipeline_retry, whose id is
#       unchanged).
#   #361's pipeline_cancel/job_cancel, per tool:
#     - happy path: a "running" pipeline/job is cancelled (the precheck GET
#       reports "running", the POST cancel is reached and its "canceled"
#       response is returned).
#     - an ALREADY-terminal pipeline/job (precheck GET reports "success") is
#       refused, naming that exact state in the refusal text, and the cancel
#       POST is never even reached (checked against requestLog) — proving
#       this is a real precondition check, not a silent success.
#     - a nonexistent id (precheck GET 404s) is refused, the same
#       asToolResult -> refused-tool-result path every other tool in this
#       family already uses.
#     - a non-integer id is refused before any network call at all, same
#       shape as pipeline_retry/job_retry's own precondition refusal above.
#     - Task #366: the RACED fall-through — precheck GET reports a
#       cancelable status, but the cancel POST comes back with the target
#       already terminal. The stub's response shape (200/201, object
#       unchanged, status still "success") is live-verified against a real
#       GitLab instance, not invented — see pipeline-cancel.cjs's/
#       job-cancel.cjs's own headers. Refused, naming the status found,
#       never forwarded as success.
#   #427's job_play:
#     - happy path: a "manual" job is played (the precheck GET reports
#       "manual", the play POST is reached and its "pending" response is
#       returned).
#     - an ALREADY-terminal job (precheck GET reports "success") is refused,
#       naming that exact state, and the play POST is never even reached
#       (checked against requestLog) — proving this is a real precondition
#       check, not a silent success.
#     - a nonexistent id (precheck GET 404s) is refused, GitLab's own
#       not-found message reported verbatim.
#     - a non-integer id is refused before any network call at all, same
#       shape as job_cancel's own precondition refusal above.
#
# Usage: sh tests/mcp-gitlab-missing-ops.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-ADM-1 — the CI/CD variable tools never echo a written value and have a delete counterpart verified by read-back
#   MCP-ADM-2 — a bare 403 from a variable tool is rewritten to name the permission floor
#   MCP-ADM-23 — on the DevOps server a 403 from a variable tool (list, set or delete) names the Maintainer requirement
#   MCP-PIPE-3 — pipeline_cancel/job_cancel read the status first and refuse a terminal target
#   MCP-PIPE-4 — job_play plays a manual job, refuses any other status before the POST, and retries only a 400 Unplayable Job
#   MCP-REL-6 — tag_delete/release_delete report GitLab's own refusal verbatim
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-missing-ops-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Written via a single-quoted heredoc so the shell performs NO expansion at
# all on the Node source below (the python-c-backtick hint's quoting trap).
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
const requestLog = []; // { method, path }
let variableCreatePosted = false;
let variableUpdatePut = false;
let tagDeleteReceived = false;
let releaseDeleteReceived = false;
let pipelineRetryReceived = false;
let jobRetryReceived = false;
let pipelineCancelReceived = false;
let jobCancelReceived = false;
let jobPlayReceived = false;
const playState = {}; // #854: jobId -> { posts }

// The variable created via variable_set's own CREATE branch is stored here
// so its post-write verify re-fetch (performVerification's own automatic
// GET) reads back the exact value that was sent — proving the write path,
// not just that the stub always answers 200.
const createdVariables = new Map(); // key -> { value, ... }

// One-shot toggle (same idiom tests/mcp-gitlab-misc.test.sh's own
// `mangleNextMilestoneTitleRefetch` already uses): variable_list has no
// per-call argument to route a stub response by (its own inputSchema takes
// no properties at all), so the ONE test needing it to answer 403 flips this
// flag directly from the test runner's own JS, not through the tool's args.
let forceVariableListPermissionDenied = false;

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
    requestLog.push({ method: req.method, path: p });

    const send = (status, payload, contentType, extraHeaders) => {
      res.writeHead(status, Object.assign({ 'Content-Type': contentType || 'application/json; charset=utf-8' }, extraHeaders));
      res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
    };

    // ---- CI/CD variables ---------------------------------------------------

    // GET/PUT on an EXISTING variable — the variable_set UPDATE branch.
    if (p === '/api/v4/projects/1/variables/EXISTING_KEY') {
      if (req.method === 'GET') {
        return send(200, {
          key: 'EXISTING_KEY',
          value: 'old-value',
          variable_type: 'env_var',
          protected: false,
          masked: false,
          raw: false,
          environment_scope: '*',
          description: null,
        });
      }
      if (req.method === 'PUT') {
        variableUpdatePut = true;
        return send(200, { key: 'EXISTING_KEY', value: body.value, variable_type: body.variable_type });
      }
    }

    // A write error whose raw body echoes the submitted value verbatim
    // (Rails-validation-style) — #288 Blocker rework r1. Checked BEFORE the
    // generic create-success route below, same "specific key before generic
    // path" ordering already used elsewhere in this stub.
    if (req.method === 'POST' && p === '/api/v4/projects/1/variables' && body.key === 'LEAK_TEST_KEY') {
      return send(400, { message: { value: ['is invalid, offending content: ' + body.value] } });
    }

    if (req.method === 'POST' && p === '/api/v4/projects/1/variables') {
      variableCreatePosted = true;
      createdVariables.set(body.key, body);
      return send(201, { key: body.key, value: body.value, variable_type: body.variable_type });
    }
    // The probe GET for LEAK_TEST_KEY (before the POST above ever runs) —
    // reports "not found yet" so variable_set takes the CREATE branch.
    if (req.method === 'GET' && p === '/api/v4/projects/1/variables/LEAK_TEST_KEY') {
      return send(404, { message: '404 Variable Not Found' });
    }

    // GET/PUT on a key whose re-fetch reports a value DIFFERENT from what
    // was sent — performVerification's own GitlabVerificationError mismatch
    // branch — #288 Major rework r1 (tests/mcp-gitlab-missing-ops.test.sh:328
    // in the pre-rework file). The GET route answers unconditionally with
    // the "wrongly-stored" value regardless of caller — used both as the
    // pre-write existence probe (existence only is read from it, never the
    // value) and as performVerification's own post-write re-fetch.
    if (p === '/api/v4/projects/1/variables/MISMATCH_KEY') {
      if (req.method === 'GET') {
        return send(200, {
          key: 'MISMATCH_KEY',
          value: 'wrongly-stored-value-QQQQQ',
          variable_type: 'env_var',
          protected: false,
          masked: false,
          raw: false,
          environment_scope: '*',
          description: null,
        });
      }
      if (req.method === 'PUT') {
        return send(200, { key: 'MISMATCH_KEY', value: body.value, variable_type: body.variable_type });
      }
    }
    // Post-write verify's own re-fetch for the just-created variable — MUST
    // be checked before the static "not found yet" route immediately below,
    // since both match the identical path (/variables/NEW_KEY): the probe
    // GET (before the POST) is a genuine 404, but performVerification's own
    // automatic re-fetch GET (right after the POST) must see the just-stored
    // record, not the same static 404 the probe got — order here is
    // load-bearing, not incidental (caught empirically while writing this
    // oracle: the static route below, checked first, made the create
    // branch's OWN post-write verify fail against its own fixture).
    const createdMatch = p.match(/^\/api\/v4\/projects\/1\/variables\/([^/]+)$/);
    if (req.method === 'GET' && createdMatch && createdVariables.has(decodeURIComponent(createdMatch[1]))) {
      const rec = createdVariables.get(decodeURIComponent(createdMatch[1]));
      return send(200, {
        key: rec.key,
        value: rec.value,
        variable_type: rec.variable_type,
        protected: rec.protected,
        masked: rec.masked,
        raw: rec.raw,
        environment_scope: rec.environment_scope,
        description: rec.description || null,
      });
    }
    // GET on a variable that does not exist yet — the variable_set CREATE
    // branch's own probe (reached only before the POST above has run;
    // checked AFTER createdMatch, see that block's own comment on why).
    if (req.method === 'GET' && p === '/api/v4/projects/1/variables/NEW_KEY') {
      return send(404, { message: '404 Variable Not Found' });
    }

    // GET on the project's whole variable list.
    if (req.method === 'GET' && p === '/api/v4/projects/1/variables') {
      if (forceVariableListPermissionDenied) {
        forceVariableListPermissionDenied = false;
        return send(403, { message: '403 Forbidden' });
      }
      // TASK #343: variable_list goes through gitlab.cjs's restPaginated,
      // which now reads X-Next-Page rather than the response's own length
      // to decide "last page".
      return send(200, [
        { key: 'EXISTING_KEY', value: 'old-value', variable_type: 'env_var', protected: false, masked: false, raw: false, environment_scope: '*', description: null },
      ], undefined, { 'X-Next-Page': '' });
    }

    // A bare 403 with no reason — the field-notes.md §6 trap this Task's own
    // withPermissionFloorHint exists to rewrite. Wired for GET (list/get)
    // and for variable_set's own probe GET at this same key.
    if (p === '/api/v4/projects/1/variables/PERM_DENIED_KEY') {
      return send(403, { message: '403 Forbidden' });
    }

    // A DIFFERENT status code at a DIFFERENT key — proves the permission-
    // floor rewrite is 403-specific, not a blanket rewrite of every error.
    if (req.method === 'GET' && p === '/api/v4/projects/1/variables/SERVER_ERROR_KEY') {
      return send(500, { message: 'internal server error, nothing to do with permissions' });
    }

    // ---- tags ----------------------------------------------------------------
    if (req.method === 'DELETE' && p === '/api/v4/projects/1/repository/tags/to-delete-tag') {
      tagDeleteReceived = true;
      return send(204, '');
    }
    // A protected-tag refusal — GitLab's own wording, reported VERBATIM by
    // tag_delete rather than translated into something vaguer.
    if (req.method === 'DELETE' && p === '/api/v4/projects/1/repository/tags/v9.9.9') {
      return send(403, { message: 'Protected tags cannot be deleted' });
    }

    // ---- releases ------------------------------------------------------------
    if (req.method === 'DELETE' && p === '/api/v4/projects/1/releases/v9.9.9') {
      releaseDeleteReceived = true;
      return send(200, { tag_name: 'v9.9.9', name: 'v9.9.9' });
    }
    if (req.method === 'DELETE' && p === '/api/v4/projects/1/releases/does-not-exist') {
      return send(404, { message: '404 Release Not Found' });
    }

    // ---- pipelines / jobs -----------------------------------------------------
    if (req.method === 'POST' && p === '/api/v4/projects/1/pipelines/100/retry') {
      pipelineRetryReceived = true;
      return send(200, { id: 100, status: 'pending', web_url: 'w-pipeline' });
    }
    if (req.method === 'POST' && p === '/api/v4/projects/1/jobs/5/retry') {
      jobRetryReceived = true;
      // GitLab creates a NEW job on retry — a different id from the one retried.
      return send(201, { id: 999, name: 'build', status: 'pending', web_url: 'w-job' });
    }
    // A 4xx refusal for each retry endpoint, mirroring the tag_delete/
    // release_delete verbatim-passthrough proof below — #288 Major rework r1
    // (tests/mcp-gitlab-missing-ops.test.sh:341 in the pre-rework file).
    if (req.method === 'POST' && p === '/api/v4/projects/1/pipelines/909/retry') {
      return send(403, { message: '403 Forbidden: Unable to retry pipeline' });
    }
    if (req.method === 'POST' && p === '/api/v4/projects/1/jobs/909/retry') {
      return send(403, { message: '403 Forbidden: Unable to retry this job' });
    }

    // ---- #361: pipeline_cancel / job_cancel -----------------------------------

    // Happy path — the precheck GET reports "running", cancelable.
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/700') {
      return send(200, { id: 700, status: 'running', web_url: 'w-pipeline-700' });
    }
    if (req.method === 'POST' && p === '/api/v4/projects/1/pipelines/700/cancel') {
      pipelineCancelReceived = true;
      return send(200, { id: 700, status: 'canceled', web_url: 'w-pipeline-700' });
    }
    // Already-terminal — the precheck GET reports "success"; the handler
    // must refuse WITHOUT ever reaching the cancel POST below (there is no
    // route registered for it, and requestLog is checked directly).
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/701') {
      return send(200, { id: 701, status: 'success', web_url: 'w-pipeline-701' });
    }
    // Nonexistent id — the precheck GET itself 404s.
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/702') {
      return send(404, { message: '404 Pipeline Not Found' });
    }

    if (req.method === 'GET' && p === '/api/v4/projects/1/jobs/800') {
      return send(200, { id: 800, name: 'build', status: 'running', web_url: 'w-job-800' });
    }
    if (req.method === 'POST' && p === '/api/v4/projects/1/jobs/800/cancel') {
      jobCancelReceived = true;
      return send(200, { id: 800, name: 'build', status: 'canceled', web_url: 'w-job-800' });
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/jobs/801') {
      return send(200, { id: 801, name: 'build', status: 'success', web_url: 'w-job-801' });
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/jobs/802') {
      return send(404, { message: '404 Job Not Found' });
    }

    // Raced fall-through — the precheck GET reports a cancelable status, but
    // by the time the cancel POST lands the target has already turned
    // terminal. The response shape below (HTTP 200 for the pipeline, HTTP
    // 201 for the job, object UNCHANGED — status still "success", not
    // "canceled") is live-verified against a real GitLab instance (Task
    // #366's own exploration script, driven against pipeline 1286 / job
    // 2888 — both already terminal — bypassing the precheck entirely), not
    // invented for this fixture.
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/703') {
      return send(200, { id: 703, status: 'running', web_url: 'w-pipeline-703' });
    }
    if (req.method === 'POST' && p === '/api/v4/projects/1/pipelines/703/cancel') {
      return send(200, { id: 703, status: 'success', web_url: 'w-pipeline-703' });
    }
    if (req.method === 'GET' && p === '/api/v4/projects/1/jobs/803') {
      return send(200, { id: 803, name: 'build', status: 'running', web_url: 'w-job-803' });
    }
    if (req.method === 'POST' && p === '/api/v4/projects/1/jobs/803/cancel') {
      return send(201, { id: 803, name: 'build', status: 'success', web_url: 'w-job-803' });
    }

    // ---- #427: job_play -------------------------------------------------------

    // Happy path — the precheck GET reports "manual" (playable).
    if (req.method === 'GET' && p === '/api/v4/projects/1/jobs/900') {
      return send(200, { id: 900, name: 'sync-instructions', status: 'manual', web_url: 'w-job-900' });
    }
    if (req.method === 'POST' && p === '/api/v4/projects/1/jobs/900/play') {
      jobPlayReceived = true;
      return send(200, { id: 900, name: 'sync-instructions', status: 'pending', web_url: 'w-job-900' });
    }
    // Already-terminal — the precheck GET reports "success"; the handler
    // must refuse WITHOUT ever reaching the play POST below (there is no
    // route registered for it, and requestLog is checked directly).
    if (req.method === 'GET' && p === '/api/v4/projects/1/jobs/901') {
      return send(200, { id: 901, name: 'build', status: 'success', web_url: 'w-job-901' });
    }
    // Nonexistent id — the precheck GET itself 404s.
    if (req.method === 'GET' && p === '/api/v4/projects/1/jobs/902') {
      return send(404, { message: '404 Job Not Found' });
    }

    // ---- #854: job_play retry of 400 "Unplayable Job" (MCP-PIPE-4) ------------
    // GitLab's real shape: {"message":"400 Bad request - Unplayable Job"}.
    // 910: two 400s, then 200. 911: 400 forever. 912: 400 with another message.
    // 913: 403. 914: first POST 400, then the job turns "pending".
    const playJobMatch = /^\/api\/v4\/projects\/1\/jobs\/(91[0-4])(\/play)?$/.exec(p);
    if (playJobMatch) {
      const jid = Number(playJobMatch[1]);
      const st = (playState[jid] = playState[jid] || { posts: 0 });
      if (!playJobMatch[2]) {
        const turned = jid === 914 && st.posts >= 1;
        return send(200, { id: jid, name: 'sync-instructions', status: turned ? 'pending' : 'manual', web_url: 'w-job-' + jid });
      }
      st.posts += 1;
      if (jid === 910) {
        if (st.posts <= 2) return send(400, { message: '400 Bad request - Unplayable Job' });
        return send(200, { id: 910, name: 'sync-instructions', status: 'pending', web_url: 'w-job-910' });
      }
      if (jid === 912) return send(400, { message: '400 Bad request - something else' });
      if (jid === 913) return send(403, { message: '403 Forbidden' });
      return send(400, { message: '400 Bad request - Unplayable Job' }); // 911, 914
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
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');
  fs.writeFileSync(path.join(secretsDir, 'devops.pat'), 'test-stub-token-1234567890\n', 'utf8');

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

  // ---- One ALLOWED case per tool -------------------------------------------

  const listRes = await callOk('variable_list', 'variable-list.cjs', {});
  if (listRes) {
    const parsed = JSON.parse(listRes.content[0].text);
    assertTrue('variable_list-shape', Array.isArray(parsed.variables) && parsed.variables.length === 1 && parsed.variables[0].key === 'EXISTING_KEY', 'variable_list did not return the stub fixture: ' + listRes.content[0].text);
    assertTrue('variable_list-omits-value', !Object.prototype.hasOwnProperty.call(parsed.variables[0], 'value'), 'variable_list must never include the "value" field (see its own header) — it leaked: ' + listRes.content[0].text);
  }

  const getRes = await callOk('variable_get', 'variable-get.cjs', { key: 'EXISTING_KEY' });
  if (getRes) {
    const parsed = JSON.parse(getRes.content[0].text);
    assertTrue('variable_get-value', parsed.key === 'EXISTING_KEY' && parsed.value === 'old-value', 'variable_get did not return the stub value: ' + getRes.content[0].text);
  }

  // variable_set CREATE branch (probe 404 -> POST).
  const setCreateRes = await callOk('variable_set-create', 'variable-set.cjs', { key: 'NEW_KEY', value: 'fresh-secret-value' });
  assertTrue('variable_set-create-posted', variableCreatePosted, 'variable_set CREATE branch never reached the stub POST');
  if (setCreateRes) {
    const parsed = JSON.parse(setCreateRes.content[0].text);
    assertTrue('variable_set-create-action', parsed.action === 'created', 'variable_set did not report action:"created": ' + setCreateRes.content[0].text);
    assertTrue('variable_set-create-never-echoes-value', setCreateRes.content[0].text.indexOf('fresh-secret-value') === -1, 'variable_set must NEVER echo the secret value back in its own result (see its own header) — it leaked: ' + setCreateRes.content[0].text);
  }

  // variable_set UPDATE branch (probe 200 -> PUT).
  const setUpdateRes = await callOk('variable_set-update', 'variable-set.cjs', { key: 'EXISTING_KEY', value: 'old-value' });
  assertTrue('variable_set-update-put', variableUpdatePut, 'variable_set UPDATE branch never reached the stub PUT');
  if (setUpdateRes) {
    const parsed = JSON.parse(setUpdateRes.content[0].text);
    assertTrue('variable_set-update-action', parsed.action === 'updated', 'variable_set did not report action:"updated": ' + setUpdateRes.content[0].text);
  }

  // variable_set: a write error must NEVER let GitLab's raw response body
  // escape — even one that echoes the submitted value verbatim (#288
  // Blocker rework r1).
  const beforeLeakTest = requestLog.length;
  const leakRes = await callRefused('variable_set-write-error-no-leak', 'variable-set.cjs', { key: 'LEAK_TEST_KEY', value: 'top-secret-marker-XYZZY-12345' });
  assertTrue('variable_set-write-error-network-reached', requestLog.length > beforeLeakTest, 'the write-error stub was never reached — this case proves nothing without a real network round trip');
  if (leakRes) {
    assertTrue('variable_set-write-error-no-value-leak', leakRes.content[0].text.indexOf('top-secret-marker-XYZZY-12345') === -1, 'variable_set must never leak the submitted value on a write error — it leaked: ' + leakRes.content[0].text);
    assertTrue('variable_set-write-error-no-raw-body', leakRes.content[0].text.indexOf('offending content') === -1, 'variable_set must not surface GitLab\'s raw response body on a write error at all (not merely redact the value inside it): ' + leakRes.content[0].text);
    assertTrue('variable_set-write-error-statuscode-survives', leakRes.content[0].text.indexOf('400') !== -1, 'the HTTP status code should still survive in the refusal even with the raw body withheld: ' + leakRes.content[0].text);
  }

  // variable_set UPDATE with a re-fetch that reports a DIFFERENT value than
  // what was sent — performVerification's own GitlabVerificationError
  // mismatch branch — must never leak either the sent value or the
  // wrongly-stored one (#288 Major rework r1).
  const mismatchRes = await callRefused('variable_set-verification-mismatch', 'variable-set.cjs', { key: 'MISMATCH_KEY', value: 'new-value-for-mismatch' });
  if (mismatchRes) {
    assertTrue('variable_set-mismatch-no-sent-value-leak', mismatchRes.content[0].text.indexOf('new-value-for-mismatch') === -1, 'a verification mismatch must never leak the value that was sent: ' + mismatchRes.content[0].text);
    assertTrue('variable_set-mismatch-no-stored-value-leak', mismatchRes.content[0].text.indexOf('wrongly-stored-value-QQQQQ') === -1, 'a verification mismatch must never leak the value GitLab actually stored: ' + mismatchRes.content[0].text);
  }

  await callOk('tag_delete', 'tag-delete.cjs', { name: 'to-delete-tag' });
  assertTrue('tag_delete-received', tagDeleteReceived, 'tag_delete success case never reached the stub DELETE');

  await callOk('release_delete', 'release-delete.cjs', { tagName: 'v9.9.9' });
  assertTrue('release_delete-received', releaseDeleteReceived, 'release_delete success case never reached the stub DELETE');

  const pipelineRetryRes = await callOk('pipeline_retry', 'pipeline-retry.cjs', { pipelineId: 100 });
  assertTrue('pipeline_retry-received', pipelineRetryReceived, 'pipeline_retry success case never reached the stub POST');
  if (pipelineRetryRes) {
    const parsed = JSON.parse(pipelineRetryRes.content[0].text);
    assertTrue('pipeline_retry-id-unchanged', parsed.id === 100, 'pipeline_retry must report the SAME pipeline id: ' + pipelineRetryRes.content[0].text);
  }

  const jobRetryRes = await callOk('job_retry', 'job-retry.cjs', { jobId: 5 });
  assertTrue('job_retry-received', jobRetryReceived, 'job_retry success case never reached the stub POST');
  if (jobRetryRes) {
    const parsed = JSON.parse(jobRetryRes.content[0].text);
    assertTrue('job_retry-new-id', parsed.id === 999 && parsed.id !== 5, 'job_retry must report the NEW job id (999), never the retried jobId (5): ' + jobRetryRes.content[0].text);
  }

  // #361: pipeline_cancel/job_cancel happy path — precheck GET reports
  // "running" (cancelable), the cancel POST is reached and its "canceled"
  // response is returned.
  const pipelineCancelRes = await callOk('pipeline_cancel', 'pipeline-cancel.cjs', { pipelineId: 700 });
  assertTrue('pipeline_cancel-received', pipelineCancelReceived, 'pipeline_cancel success case never reached the stub POST cancel');
  if (pipelineCancelRes) {
    const parsed = JSON.parse(pipelineCancelRes.content[0].text);
    assertTrue('pipeline_cancel-shape', parsed.id === 700 && parsed.status === 'canceled', 'pipeline_cancel did not report the cancelled pipeline: ' + pipelineCancelRes.content[0].text);
  }

  const jobCancelRes = await callOk('job_cancel', 'job-cancel.cjs', { jobId: 800 });
  assertTrue('job_cancel-received', jobCancelReceived, 'job_cancel success case never reached the stub POST cancel');
  if (jobCancelRes) {
    const parsed = JSON.parse(jobCancelRes.content[0].text);
    assertTrue('job_cancel-shape', parsed.id === 800 && parsed.status === 'canceled', 'job_cancel did not report the cancelled job: ' + jobCancelRes.content[0].text);
  }

  // #427: job_play happy path — precheck GET reports "manual" (playable),
  // the play POST is reached and its "pending" response is returned.
  const jobPlayRes = await callOk('job_play', 'job-play.cjs', { jobId: 900 });
  assertTrue('job_play-received', jobPlayReceived, 'job_play success case never reached the stub POST play');
  if (jobPlayRes) {
    const parsed = JSON.parse(jobPlayRes.content[0].text);
    assertTrue('job_play-shape', parsed.id === 900 && parsed.status === 'pending', 'job_play did not report the played job: ' + jobPlayRes.content[0].text);
  }

  // ---- Precondition refusals — no network call at all ----------------------

  const beforeBadKeyGet = requestLog.length;
  const badKeyGetRes = await callRefused('variable_get-bad-key', 'variable-get.cjs', { key: 'not a valid key!' });
  assertTrue('variable_get-bad-key-no-network', requestLog.length === beforeBadKeyGet, 'a malformed key should refuse before any network call, but a request was made');
  if (badKeyGetRes) {
    assertTrue('variable_get-bad-key-message', badKeyGetRes.content[0].text.indexOf('key') !== -1, 'refusal did not name the key rule: ' + badKeyGetRes.content[0].text);
  }

  const beforeBadKeySet = requestLog.length;
  await callRefused('variable_set-bad-key', 'variable-set.cjs', { key: 'bad key', value: 'x' });
  assertTrue('variable_set-bad-key-no-network', requestLog.length === beforeBadKeySet, 'a malformed key should refuse before any network call, but a request was made');

  const beforeEmptyValue = requestLog.length;
  const emptyValueRes = await callRefused('variable_set-empty-value', 'variable-set.cjs', { key: 'NEW_KEY', value: '' });
  assertTrue('variable_set-empty-value-no-network', requestLog.length === beforeEmptyValue, 'an empty value should refuse before any network call, but a request was made');
  if (emptyValueRes) {
    assertTrue('variable_set-empty-value-message', emptyValueRes.content[0].text.indexOf('value') !== -1, 'refusal did not name the value rule: ' + emptyValueRes.content[0].text);
  }

  const beforePipelineRetryBadId = requestLog.length;
  await callRefused('pipeline_retry-bad-id', 'pipeline-retry.cjs', { pipelineId: -1 });
  assertTrue('pipeline_retry-bad-id-no-network', requestLog.length === beforePipelineRetryBadId, 'a bad pipelineId should refuse before any network call, but a request was made');

  const beforeJobRetryBadId = requestLog.length;
  await callRefused('job_retry-bad-id', 'job-retry.cjs', { jobId: 0 });
  assertTrue('job_retry-bad-id-no-network', requestLog.length === beforeJobRetryBadId, 'a bad jobId should refuse before any network call, but a request was made');

  const beforePipelineCancelBadId = requestLog.length;
  await callRefused('pipeline_cancel-bad-id', 'pipeline-cancel.cjs', { pipelineId: -1 });
  assertTrue('pipeline_cancel-bad-id-no-network', requestLog.length === beforePipelineCancelBadId, 'a bad pipelineId should refuse before any network call, but a request was made');

  const beforeJobCancelBadId = requestLog.length;
  await callRefused('job_cancel-bad-id', 'job-cancel.cjs', { jobId: 0 });
  assertTrue('job_cancel-bad-id-no-network', requestLog.length === beforeJobCancelBadId, 'a bad jobId should refuse before any network call, but a request was made');

  const beforeJobPlayBadId = requestLog.length;
  await callRefused('job_play-bad-id', 'job-play.cjs', { jobId: 0 });
  assertTrue('job_play-bad-id-no-network', requestLog.length === beforeJobPlayBadId, 'a bad jobId should refuse before any network call, but a request was made');

  const beforeTagDeleteEmpty = requestLog.length;
  await callRefused('tag_delete-empty-name', 'tag-delete.cjs', { name: '' });
  assertTrue('tag_delete-empty-name-no-network', requestLog.length === beforeTagDeleteEmpty, 'an empty name should refuse before any network call, but a request was made');

  const beforeReleaseDeleteEmpty = requestLog.length;
  await callRefused('release_delete-empty-tagname', 'release-delete.cjs', { tagName: '' });
  assertTrue('release_delete-empty-tagname-no-network', requestLog.length === beforeReleaseDeleteEmpty, 'an empty tagName should refuse before any network call, but a request was made');

  // ---- Guardrail cases -------------------------------------------------------

  // variable_list/variable_get/variable_set each rewrite a bare 403 to name
  // the permission-floor cause.
  forceVariableListPermissionDenied = true;
  const listPermRes = await callRefused('variable_list-permission-floor', 'variable-list.cjs', {});
  if (listPermRes) {
    assertTrue('variable_list-permission-floor-message', listPermRes.content[0].text.indexOf('PERMISSION FLOOR') !== -1 && listPermRes.content[0].text.indexOf('Maintainer') !== -1, 'variable_list did not rewrite the bare 403 with the permission-floor hint: ' + listPermRes.content[0].text);
  }
  assertTrue('variable_list-permission-floor-toggle-consumed', forceVariableListPermissionDenied === false, 'the one-shot 403 toggle was armed but the stub never received the expected GET /variables');

  const getPermRes = await callRefused('variable_get-permission-floor', 'variable-get.cjs', { key: 'PERM_DENIED_KEY' });
  if (getPermRes) {
    assertTrue('variable_get-permission-floor-message', getPermRes.content[0].text.indexOf('PERMISSION FLOOR') !== -1 && getPermRes.content[0].text.indexOf('Maintainer') !== -1, 'variable_get did not rewrite the bare 403 with the permission-floor hint: ' + getPermRes.content[0].text);
  }

  const setPermRes = await callRefused('variable_set-permission-floor', 'variable-set.cjs', { key: 'PERM_DENIED_KEY', value: 'x' });
  if (setPermRes) {
    assertTrue('variable_set-permission-floor-message', setPermRes.content[0].text.indexOf('PERMISSION FLOOR') !== -1, 'variable_set did not rewrite the bare 403 (hit during its own probe GET) with the permission-floor hint: ' + setPermRes.content[0].text);
  }

  // #899 (MCP-ADM-23): on the DevOps server the same bare 403 names the Maintainer
  // requirement of the DevOps identity instead of pointing at "whoever holds Maintainer+".
  process.env.MCP_GITLAB_ROLE = 'devops';
  forceVariableListPermissionDenied = true;
  const devopsListRes = await callRefused('devops-variable_list-permission-floor', 'variable-list.cjs', {});
  if (devopsListRes) {
    const t = devopsListRes.content[0].text;
    assertTrue('devops-variable_list-maintainer-message', t.indexOf('DevOps identity must be a project Maintainer') !== -1, 'variable_list on the DevOps server did not name the Maintainer requirement: ' + t);
    assertTrue('devops-variable_list-no-generic-escalation', t.indexOf('whoever holds Maintainer+') === -1, 'the DevOps text must not send the reader to another Maintainer: ' + t);
  }
  const devopsSetRes = await callRefused('devops-variable_set-permission-floor', 'variable-set.cjs', { key: 'PERM_DENIED_KEY', value: 'x' });
  if (devopsSetRes) {
    const t = devopsSetRes.content[0].text;
    assertTrue('devops-variable_set-maintainer-message', t.indexOf('DevOps identity must be a project Maintainer') !== -1, 'variable_set on the DevOps server did not name the Maintainer requirement: ' + t);
    assertTrue('devops-variable_set-value-not-echoed', t.indexOf('"x"') === -1, 'the sent value must not appear in the refusal: ' + t);
  }
  process.env.MCP_GITLAB_ROLE = 'architect';

  // The rewrite is 403-specific — a 500 at a DIFFERENT key is reported as-is,
  // with NO permission-floor language attached.
  const serverErrorRes = await callRefused('variable_get-non-403-not-rewritten', 'variable-get.cjs', { key: 'SERVER_ERROR_KEY' });
  if (serverErrorRes) {
    assertTrue('variable_get-non-403-no-hint', serverErrorRes.content[0].text.indexOf('PERMISSION FLOOR') === -1, 'a 500 must NOT be rewritten with the 403-only permission-floor hint, but it was: ' + serverErrorRes.content[0].text);
    assertTrue('variable_get-non-403-message-preserved', serverErrorRes.content[0].text.indexOf('internal server error') !== -1, 'the original GitLab error text must survive unrewritten: ' + serverErrorRes.content[0].text);
  }

  // tag_delete reports GitLab's own protected-tag wording verbatim.
  const tagProtectedRes = await callRefused('tag_delete-protected', 'tag-delete.cjs', { name: 'v9.9.9' });
  if (tagProtectedRes) {
    assertTrue('tag_delete-protected-verbatim', tagProtectedRes.content[0].text.indexOf('Protected tags cannot be deleted') !== -1, 'tag_delete did not report GitLab\'s own protected-tag message verbatim: ' + tagProtectedRes.content[0].text);
  }

  // release_delete reports GitLab's own not-found wording verbatim.
  const releaseNotFoundRes = await callRefused('release_delete-not-found', 'release-delete.cjs', { tagName: 'does-not-exist' });
  if (releaseNotFoundRes) {
    assertTrue('release_delete-not-found-verbatim', releaseNotFoundRes.content[0].text.indexOf('404 Release Not Found') !== -1, 'release_delete did not report GitLab\'s own not-found message verbatim: ' + releaseNotFoundRes.content[0].text);
  }

  // pipeline_retry/job_retry report GitLab's own refusal verbatim too,
  // mirroring the tag_delete/release_delete proof just above — #288 Major
  // rework r1 (previously only their happy path and a no-network
  // precondition refusal were exercised).
  const pipelineRetryRefusedRes = await callRefused('pipeline_retry-refused', 'pipeline-retry.cjs', { pipelineId: 909 });
  if (pipelineRetryRefusedRes) {
    assertTrue('pipeline_retry-refused-verbatim', pipelineRetryRefusedRes.content[0].text.indexOf('Unable to retry pipeline') !== -1, 'pipeline_retry did not report GitLab\'s own refusal message verbatim: ' + pipelineRetryRefusedRes.content[0].text);
  }

  const jobRetryRefusedRes = await callRefused('job_retry-refused', 'job-retry.cjs', { jobId: 909 });
  if (jobRetryRefusedRes) {
    assertTrue('job_retry-refused-verbatim', jobRetryRefusedRes.content[0].text.indexOf('Unable to retry this job') !== -1, 'job_retry did not report GitLab\'s own refusal message verbatim: ' + jobRetryRefusedRes.content[0].text);
  }

  // #361: pipeline_cancel/job_cancel — an ALREADY-terminal pipeline/job
  // (precheck GET reports "success") is refused, naming that exact status,
  // and the cancel POST is NEVER reached — there is no stub route for it,
  // so requestLog itself proves the precondition check ran instead of a
  // silent success.
  const beforePipelineCancelTerminal = requestLog.length;
  const pipelineCancelTerminalRes = await callRefused('pipeline_cancel-terminal', 'pipeline-cancel.cjs', { pipelineId: 701 });
  if (pipelineCancelTerminalRes) {
    assertTrue('pipeline_cancel-terminal-names-status', pipelineCancelTerminalRes.content[0].text.indexOf('success') !== -1, 'pipeline_cancel refusal did not name the actual terminal status found: ' + pipelineCancelTerminalRes.content[0].text);
  }
  assertTrue(
    'pipeline_cancel-terminal-no-cancel-post',
    requestLog.slice(beforePipelineCancelTerminal).every((r) => !(r.method === 'POST' && r.path === '/api/v4/projects/1/pipelines/701/cancel')),
    'pipeline_cancel must never POST cancel against an already-terminal pipeline — not a silent success',
  );

  const beforeJobCancelTerminal = requestLog.length;
  const jobCancelTerminalRes = await callRefused('job_cancel-terminal', 'job-cancel.cjs', { jobId: 801 });
  if (jobCancelTerminalRes) {
    assertTrue('job_cancel-terminal-names-status', jobCancelTerminalRes.content[0].text.indexOf('success') !== -1, 'job_cancel refusal did not name the actual terminal status found: ' + jobCancelTerminalRes.content[0].text);
  }
  assertTrue(
    'job_cancel-terminal-no-cancel-post',
    requestLog.slice(beforeJobCancelTerminal).every((r) => !(r.method === 'POST' && r.path === '/api/v4/projects/1/jobs/801/cancel')),
    'job_cancel must never POST cancel against an already-terminal job — not a silent success',
  );

  // A nonexistent id — the precheck GET itself 404s, same asToolResult ->
  // refused-tool-result path every other tool in this family already uses.
  const pipelineCancelMissingRes = await callRefused('pipeline_cancel-nonexistent', 'pipeline-cancel.cjs', { pipelineId: 702 });
  if (pipelineCancelMissingRes) {
    assertTrue('pipeline_cancel-nonexistent-verbatim', pipelineCancelMissingRes.content[0].text.indexOf('404 Pipeline Not Found') !== -1, 'pipeline_cancel did not report GitLab\'s own not-found message verbatim: ' + pipelineCancelMissingRes.content[0].text);
  }

  const jobCancelMissingRes = await callRefused('job_cancel-nonexistent', 'job-cancel.cjs', { jobId: 802 });
  if (jobCancelMissingRes) {
    assertTrue('job_cancel-nonexistent-verbatim', jobCancelMissingRes.content[0].text.indexOf('404 Job Not Found') !== -1, 'job_cancel did not report GitLab\'s own not-found message verbatim: ' + jobCancelMissingRes.content[0].text);
  }

  // Task #366: the RACED fall-through path — precheck GET reports a
  // cancelable status ("running"), but the cancel POST comes back with the
  // target already terminal (live-verified GitLab response shape: 200/201,
  // object unchanged). Must be refused, naming the status found, never
  // forwarded as a success.
  const pipelineCancelRacedRes = await callRefused('pipeline_cancel-raced-fallthrough', 'pipeline-cancel.cjs', { pipelineId: 703 });
  if (pipelineCancelRacedRes) {
    assertTrue(
      'pipeline_cancel-raced-fallthrough-names-status',
      pipelineCancelRacedRes.content[0].text.indexOf('success') !== -1,
      'pipeline_cancel did not name the actual terminal status found on the raced fall-through: ' + pipelineCancelRacedRes.content[0].text,
    );
    assertTrue(
      'pipeline_cancel-raced-fallthrough-not-forwarded-as-success',
      pipelineCancelRacedRes.isError === true,
      'pipeline_cancel must never forward a raced no-op cancel POST response as success',
    );
  }

  const jobCancelRacedRes = await callRefused('job_cancel-raced-fallthrough', 'job-cancel.cjs', { jobId: 803 });
  if (jobCancelRacedRes) {
    assertTrue(
      'job_cancel-raced-fallthrough-names-status',
      jobCancelRacedRes.content[0].text.indexOf('success') !== -1,
      'job_cancel did not name the actual terminal status found on the raced fall-through: ' + jobCancelRacedRes.content[0].text,
    );
    assertTrue(
      'job_cancel-raced-fallthrough-not-forwarded-as-success',
      jobCancelRacedRes.isError === true,
      'job_cancel must never forward a raced no-op cancel POST response as success',
    );
  }

  // #427: job_play — an already-terminal job (precheck GET reports
  // "success") is refused, naming that exact status, and the play POST is
  // NEVER reached — there is no stub route for it, so requestLog itself
  // proves the precondition check ran instead of a silent success.
  const beforeJobPlayTerminal = requestLog.length;
  const jobPlayTerminalRes = await callRefused('job_play-terminal', 'job-play.cjs', { jobId: 901 });
  if (jobPlayTerminalRes) {
    assertTrue('job_play-terminal-names-status', jobPlayTerminalRes.content[0].text.indexOf('success') !== -1, 'job_play refusal did not name the actual status found: ' + jobPlayTerminalRes.content[0].text);
  }
  assertTrue(
    'job_play-terminal-no-play-post',
    requestLog.slice(beforeJobPlayTerminal).every((r) => !(r.method === 'POST' && r.path === '/api/v4/projects/1/jobs/901/play')),
    'job_play must never POST play against an already-terminal job — not a silent success',
  );

  // A nonexistent id — the precheck GET itself 404s, same asToolResult ->
  // refused-tool-result path every other tool in this family already uses.
  const jobPlayMissingRes = await callRefused('job_play-nonexistent', 'job-play.cjs', { jobId: 902 });
  if (jobPlayMissingRes) {
    assertTrue('job_play-nonexistent-verbatim', jobPlayMissingRes.content[0].text.indexOf('404 Job Not Found') !== -1, 'job_play did not report GitLab\'s own not-found message verbatim: ' + jobPlayMissingRes.content[0].text);
  }

  // #854 / MCP-PIPE-4: job_play retries exactly HTTP 400 "Unplayable Job".
  // The clock/sleep pair is injected, so no case waits; the fake clock
  // advances only by the requested sleeps.
  const playTool = loadTool('job-play.cjs');
  let fakeNow = 0;
  const sleeps = [];
  playTool.setTimersForTest({
    now: () => fakeNow,
    sleep: async (ms) => { sleeps.push(ms); fakeNow += ms; },
  });
  const playPosts = (jid) => requestLog.filter((r) => r.method === 'POST' && r.path === '/api/v4/projects/1/jobs/' + jid + '/play').length;

  // Case 1: 400 twice, then 200 -> success, retries reported as 2.
  const retryOkRes = await callOk('job_play-retry-ok', 'job-play.cjs', { jobId: 910 });
  if (retryOkRes) {
    const parsed = JSON.parse(retryOkRes.content[0].text);
    assertTrue('job_play-retry-ok-count', parsed.retries === 2 && parsed.status === 'pending', 'expected success with retries:2, got: ' + retryOkRes.content[0].text);
  }
  assertTrue('job_play-retry-ok-posts', playPosts(910) === 3, 'expected exactly 3 play POSTs, got ' + playPosts(910));

  // Case 2: 400 until the bound -> the last 400 returned unchanged, bounded.
  fakeNow = 0;
  sleeps.length = 0;
  const retryBoundRes = await callRefused('job_play-retry-bound', 'job-play.cjs', { jobId: 911 });
  if (retryBoundRes) {
    assertTrue('job_play-retry-bound-last-error', retryBoundRes.content[0].text.indexOf('HTTP 400') !== -1 && retryBoundRes.content[0].text.indexOf('Unplayable Job') !== -1, 'the last 400 should be returned unchanged: ' + retryBoundRes.content[0].text);
  }
  const boundPosts = playPosts(911);
  // Pins doubling (1,2,4), the 5 s cap and the 30 s bound: the next 5 s step would pass 30 s.
  assertTrue('job_play-retry-bound-requests', boundPosts === 8 && fakeNow === 27000 && JSON.stringify(sleeps) === JSON.stringify([1000, 2000, 4000, 5000, 5000, 5000, 5000]), 'backoff/bound drifted: posts=' + boundPosts + ' slept=' + fakeNow + ' steps=' + JSON.stringify(sleeps));

  // Case 3: another 400 message, or a 403 -> returned at once, one request.
  const otherRes = await callRefused('job_play-other-400', 'job-play.cjs', { jobId: 912 });
  assertTrue('job_play-other-400-one-post', playPosts(912) === 1, 'another 400 must not be retried, POSTs: ' + playPosts(912));
  if (otherRes) assertTrue('job_play-other-400-verbatim', otherRes.content[0].text.indexOf('something else') !== -1, 'message not surfaced: ' + otherRes.content[0].text);
  await callRefused('job_play-403', 'job-play.cjs', { jobId: 913 });
  assertTrue('job_play-403-one-post', playPosts(913) === 1, 'a 403 must not be retried, POSTs: ' + playPosts(913));

  // Case 4: the job turns non-manual between attempts -> status refusal, no further POST.
  const turnedRes = await callRefused('job_play-turned', 'job-play.cjs', { jobId: 914 });
  if (turnedRes) assertTrue('job_play-turned-names-status', turnedRes.content[0].text.indexOf('pending') !== -1, 'refusal should name the actual status: ' + turnedRes.content[0].text);
  assertTrue('job_play-turned-one-post', playPosts(914) === 1, 'no POST after the job left manual, POSTs: ' + playPosts(914));
  playTool.setTimersForTest();

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-missing-ops.test.sh cases passed (one case per tool: variable_list/get/set ' +
      '(create+update branches), tag_delete, release_delete, pipeline_retry, job_retry, pipeline_cancel, ' +
      'job_cancel, plus precondition refusals with no network call, the 403-only permission-floor hint ' +
      '(and its non-rewrite on a 500), GitLab\'s own protected-tag/not-found/retry-refusal messages ' +
      'reported verbatim, variable_set never echoing its own secret value (success path + write-error ' +
      'raw-body-withheld path + verification-mismatch path), job_retry\'s new-id-vs-old-id contract, and ' +
      'pipeline_cancel/job_cancel\'s precheck-then-act contract — an already-terminal pipeline/job is ' +
      'refused, naming the actual status, with the cancel POST never reached; job_play\'s identical ' +
      'precheck-then-act contract for a manual job)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
