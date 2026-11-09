#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/tools/pipeline-jobs.cjs (#326: `job_log` and
# `job_retry` both require a numeric `jobId`, and nothing in this directory
# could ever produce one — `pipeline_list`/`pipeline_get` return
# pipeline-level data only). Same shape and spirit as
# tests/mcp-gitlab-misc.test.sh: deliberately at the repository ROOT,
# outside every vendored layer (core/, tooling/, stack/*) — nothing here is
# added to .claude/instructions.yml and the drift manifest does not grow.
# Runs against the WORKING TREE copy of pipeline-jobs.cjs, never a vendored
# one.
#
# Self-contained: NO real network call and NO real GitLab token — the whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), using Node's stdlib `http` module, and a
# throwaway PAT file written into a scratch directory (the exact recipe
# tests/mcp-gitlab-client.test.sh already established). The tool module is
# `require()`d and its `handler(args)` invoked directly — never through the
# JSON-RPC transport (server.cjs's own oracle already covers that layer).
#
# Picked up by the shared tests-core CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this Task adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Cases (#326's own Oracle line: "a pipeline with mixed job statuses, a
# pipeline with no jobs, an unknown pipeline id refused, and the field set
# asserted rather than assumed"):
#   - pipeline_jobs on a pipeline with mixed job statuses: the full list
#     comes back, in the stub's own order, each entry carrying exactly
#     id/name/stage/status/duration/webUrl and no other key.
#   - pipeline_jobs on a pipeline with zero jobs: an empty "jobs" array, not
#     an error.
#   - pipeline_jobs on an unknown pipeline id: refused (GitLab's own 404
#     surfaces as an isError:true tool result via asToolResult(), the same
#     path pipeline-get.cjs's own unknown-id case already exercises),
#     asserted rather than assumed.
#   - pipeline_jobs on a non-integer / non-positive pipelineId: refused
#     before any network call at all (the precondition check every other
#     tool in this family already applies).
#
# Usage: sh tests/mcp-gitlab-pipeline-jobs.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-PIPE-1 — pipeline_jobs lists one pipeline's jobs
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-pipeline-jobs-test.$$)"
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
const requestLog = []; // { method, path }

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;
    requestLog.push({ method: req.method, path: p });

    const send = (status, payload, contentType, extraHeaders) => {
      res.writeHead(status, Object.assign({ 'Content-Type': contentType || 'application/json; charset=utf-8' }, extraHeaders));
      res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
    };
    // TASK #343: pipeline_jobs goes through gitlab.cjs's restPaginated,
    // which now reads X-Next-Page rather than the response's own length to
    // decide "last page" — every jobs-list response below (including the
    // empty-jobs fixture) must carry it.
    const sendLastPage = (payload) => send(200, payload, undefined, { 'X-Next-Page': '' });

    // Pipeline 100: mixed job statuses, extra upstream fields a real GitLab
    // response carries (ref, tag, user, commit, pipeline, project_id, ...)
    // that shapeJob() must NOT leak through — the field-set assertion below
    // depends on this stub being realistically noisy, not a minimal fixture.
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/100/jobs') {
      return sendLastPage([
        {
          id: 5001, name: 'build', stage: 'build', status: 'success', duration: 12.5,
          web_url: 'https://example.test/jobs/5001', ref: 'master', tag: false,
          allow_failure: false, user: { id: 9 }, commit: { id: 'abc' }, pipeline: { id: 100 }, project_id: 1,
        },
        {
          id: 5002, name: 'test', stage: 'test', status: 'failed', duration: 3.1,
          web_url: 'https://example.test/jobs/5002', ref: 'master', tag: false,
          allow_failure: false, user: { id: 9 }, commit: { id: 'abc' }, pipeline: { id: 100 }, project_id: 1,
        },
        {
          id: 5003, name: 'lint', stage: 'test', status: 'skipped', duration: null,
          web_url: 'https://example.test/jobs/5003', ref: 'master', tag: false,
          allow_failure: true, user: { id: 9 }, commit: { id: 'abc' }, pipeline: { id: 100 }, project_id: 1,
        },
      ]);
    }

    // Pipeline 200: no jobs at all.
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/200/jobs') {
      return sendLastPage([]);
    }

    // Pipeline 999: unknown pipeline id — GitLab's own 404 shape.
    if (req.method === 'GET' && p === '/api/v4/projects/1/pipelines/999/jobs') {
      return send(404, { message: '404 Not found' });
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
  // A real policy.cjs ROLES value — ../context.cjs's resolveContext()
  // validates MCP_GITLAB_ROLE against that enum.
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');

  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = '1';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  const tool = loadTool('pipeline-jobs.cjs');

  async function callOk(label, args) {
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

  async function callRefused(label, args) {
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

  // ---- schema sanity: name/description/inputSchema match the established shape ----
  assertTrue('tool-name', tool.name === 'pipeline_jobs', 'unexpected tool name: ' + tool.name);
  assertTrue('tool-required', Array.isArray(tool.inputSchema.required) && tool.inputSchema.required.indexOf('pipelineId') !== -1, 'pipelineId is not required');
  assertTrue('tool-no-additional-props', tool.inputSchema.additionalProperties === false, 'inputSchema must refuse unknown properties');

  // ---- mixed job statuses: full list, exact field set per job -------------
  const mixedRes = await callOk('pipeline_jobs-mixed', { pipelineId: 100 });
  if (mixedRes) {
    const parsed = JSON.parse(mixedRes.content[0].text);
    assertTrue('mixed-count', Array.isArray(parsed.jobs) && parsed.jobs.length === 3, 'expected 3 jobs, got: ' + mixedRes.content[0].text);
    const byId = {};
    (parsed.jobs || []).forEach((j) => { byId[j.id] = j; });
    assertTrue('mixed-order', parsed.jobs[0].id === 5001 && parsed.jobs[1].id === 5002 && parsed.jobs[2].id === 5003, 'jobs did not preserve the stub\'s own order: ' + mixedRes.content[0].text);

    const build = byId[5001];
    assertTrue('mixed-build-fields', build && build.name === 'build' && build.stage === 'build' && build.status === 'success' && build.duration === 12.5 && build.webUrl === 'https://example.test/jobs/5001', 'build job field mismatch: ' + JSON.stringify(build));
    const failedJob = byId[5002];
    assertTrue('mixed-failed-status', failedJob && failedJob.status === 'failed', 'the failed job did not come back with status "failed": ' + JSON.stringify(failedJob));

    // Field set asserted rather than assumed: exactly the six documented
    // keys, nothing from the stub's noisier upstream fixture (ref, tag,
    // allow_failure, user, commit, pipeline, project_id) leaks through.
    const expectedKeys = ['id', 'name', 'stage', 'status', 'duration', 'webUrl'].sort();
    (parsed.jobs || []).forEach((j, idx) => {
      const actualKeys = Object.keys(j).sort();
      assertTrue(
        'mixed-field-set-' + idx,
        JSON.stringify(actualKeys) === JSON.stringify(expectedKeys),
        'job ' + idx + ' carries an unexpected field set: ' + JSON.stringify(actualKeys) + ' (expected ' + JSON.stringify(expectedKeys) + ')',
      );
    });
  }

  // ---- no jobs at all: empty array, not an error ---------------------------
  const emptyRes = await callOk('pipeline_jobs-empty', { pipelineId: 200 });
  if (emptyRes) {
    const parsed = JSON.parse(emptyRes.content[0].text);
    assertTrue('empty-jobs-array', Array.isArray(parsed.jobs) && parsed.jobs.length === 0, 'expected an empty jobs array, got: ' + emptyRes.content[0].text);
  }

  // ---- unknown pipeline id: refused, not a thrown exception ----------------
  const unknownRes = await callRefused('pipeline_jobs-unknown-id', { pipelineId: 999 });
  if (unknownRes) {
    assertTrue('unknown-id-message', typeof unknownRes.content[0].text === 'string' && unknownRes.content[0].text.length > 0, 'refusal carried no message');
  }

  // ---- precondition refusals: no network call at all ------------------------
  const beforeBadId = requestLog.length;
  await callRefused('pipeline_jobs-non-integer', { pipelineId: 'not-a-number' });
  await callRefused('pipeline_jobs-zero', { pipelineId: 0 });
  await callRefused('pipeline_jobs-negative', { pipelineId: -5 });
  await callRefused('pipeline_jobs-missing', {});
  assertTrue('bad-id-no-network', requestLog.length === beforeBadId, 'a malformed/missing pipelineId should refuse before any network call, but a request was made');

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-pipeline-jobs.test.sh cases passed (mixed job statuses, empty jobs list, ' +
      'unknown pipeline id refused, malformed/missing pipelineId refused with no network call, ' +
      'exact field set asserted per job)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
