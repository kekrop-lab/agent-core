#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/tools/project-settings-get.cjs (#353) AND its
# write counterpart tooling/mcp-gitlab/tools/project-settings-set.cjs (#627,
# extended into this SAME file rather than a new one — a new
# tests/mcp-gitlab-*.test.sh file would still be picked up by the shared glob
# below, but a new non-glob file would need its own CI job and
# ci-job-facts entry for no benefit here): the release-checklist re-check
# (the release plan's merge-gate-settings step) had nothing to read the LIVE values of the
# platform-enforced merge-gate legs with, and once #353 closed the read side
# there was still no way to CORRECT a live value that disagreed with
# project_params.md — no tool in the mcp__mcp-gitlab-* family wrote a
# project's own settings, glab is blocked by the fence (#248/#259), and
# scripts/contract-check.cjs validates the SHAPE of the restProject
# response, never the VALUES of these particular fields. Same shape and
# spirit as tests/mcp-gitlab-pipeline-jobs.test.sh: deliberately at the
# repository ROOT, outside every vendored layer (core/, tooling/, stack/*) —
# nothing here is added to .claude/instructions.yml and the drift manifest
# does not grow. Runs against the WORKING TREE copy of both
# project-settings-get.cjs and project-settings-set.cjs, never a vendored
# one.
#
# Self-contained: NO real network call and NO real GitLab token — the whole
# test drives a stub HTTP server this file starts itself, on loopback
# (127.0.0.1, ephemeral port), using Node's stdlib `http` module, and a
# throwaway PAT file written into a scratch directory (the exact recipe
# tests/mcp-gitlab-client.test.sh already established). The tool module is
# `require()`d and its `handler(args)` invoked directly — never through the
# JSON-RPC transport (server.cjs's own oracle already covers that layer);
# the schema-level refusal case below instead calls
# tooling/mcp-gitlab/schema-validate.cjs's own validateToolArgs() directly,
# the same central check server.cjs's handleToolsCall consults before any
# handler ever runs (#304) — a more direct proof than merely inspecting the
# schema's own additionalProperties flag.
#
# Picked up by the shared tests-core CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this Task adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Cases (#353's own scope item 6 — "the returned shape, the refusal on an
# unexpected argument, and that it mutates nothing"):
#   - project_settings_get against a realistic, noisy GET /projects/:id
#     fixture: exactly the six documented camelCase keys come back
#     (mergeMethod/squashOption/removeSourceBranchAfterMerge/
#     onlyAllowMergeIfPipelineSucceeds/onlyAllowMergeIfAllDiscussionsAreResolved/
#     defaultBranch), with the right values, and nothing else off the noisier
#     upstream fixture (id, path_with_namespace, name, visibility, ...) leaks
#     through.
#   - an unexpected argument (schema level, via schema-validate.cjs's own
#     validateToolArgs, never reaching the handler or the network) is
#     refused, and a call with an empty object (the tool's own real shape)
#     is accepted.
#   - only ONE request is ever made against the stub, and it is a GET — no
#     mutation of any kind, asserted rather than assumed.
#   - an unreachable/erroring project (a 404, mirroring every other tool in
#     this family's unknown-id case) is refused as a normal isError:true
#     tool result, never an uncaught exception.
#
# Cases for project_settings_set (#627's own scope: "the schema/vocabulary
# refusals, a real write's before->after shape, and that a disagreeing
# read-back is refused rather than reported as success"):
#   - schema-level refusal on an unexpected argument, and a schema carrying
#     no required properties at all (every one of the five fields is
#     individually optional; "at least one" is enforced by the handler).
#   - handler-level refusal, with NO network call at all: an empty args
#     object (nothing named to change), an out-of-vocabulary enum value, and
#     a non-boolean value for a boolean field.
#   - a real write against a mutable project-1 fixture: exactly GET, PUT, GET
#     are made, in that order; the returned "before"/"after" carry exactly
#     the five settable fields (never defaultBranch); "before" shows the
#     pre-write values, "after" shows the post-write read-back, a field never
#     named in the call stays untouched in both, and "changed" names exactly
#     the requested fields.
#   - an unreachable project (404 on the before-read) is refused before the
#     write is ever attempted — no PUT reaches the stub at all.
#   - a STICKY project-3 fixture whose PUT handler returns a normal 200 but
#     never actually mutates the stored state: the after-write read-back
#     disagrees with what was requested, and the tool refuses (isError:true,
#     naming the field and carrying the before/requested/after values)
#     rather than trusting the write request's own successful status code.
#
# Usage: sh tests/mcp-gitlab-project-settings.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-ADM-3 — project_settings_get reads exactly the six fields, no arguments
#   MCP-ADM-4 — project_settings_set writes only named fields and verifies by read-back
#   MCP-SAFE-4 — the write is verified by reading state before and after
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
MCP_GITLAB_DIR="$REPO_ROOT/tooling/mcp-gitlab"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-project-settings-test.$$)"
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
const mcpGitlabDir = process.env.MCP_GITLAB_DIR;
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

// A realistic, NOISY GET /projects/:id fixture — a real GitLab response
// carries dozens of fields (id, name, path_with_namespace, visibility,
// namespace, permissions, statistics, ...) far beyond the six this tool
// documents returning; the field-set assertion below depends on this stub
// being noisy, not a minimal fixture (the same discipline
// tests/mcp-gitlab-pipeline-jobs.test.sh's own mixed-job fixture already
// established).
const GOOD_PROJECT = {
  id: 3,
  name: 'instructions',
  path_with_namespace: 'kekrop-lab/agent-core/instructions',
  visibility: 'private',
  default_branch: 'master',
  merge_method: 'merge',
  squash_option: 'default_off',
  remove_source_branch_after_merge: true,
  only_allow_merge_if_pipeline_succeeds: false,
  only_allow_merge_if_all_discussions_are_resolved: true,
  namespace: { id: 1, path: 'agent-core' },
  permissions: { project_access: null, group_access: null },
  statistics: { commit_count: 1234 },
};

// Mutable per-project settings state for project_settings_set.cjs's own
// cases below (#627) — project 1 starts as a clone of GOOD_PROJECT (same
// values project_settings_get's own cases above already assert against; a
// clone, not the same object, so a later PUT here never retroactively
// changes what those earlier, already-run assertions saw). Project 3 is a
// deliberately STICKY fixture: its PUT handler below returns a normal 200
// but never actually mutates the stored state, simulating a write GitLab
// accepts yet does not apply — exactly the live disagreement
// project_settings_set.cjs's own after-write read-back exists to catch.
const PROJECTS = {
  1: Object.assign({}, GOOD_PROJECT),
  3: Object.assign({}, GOOD_PROJECT),
};

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const p = u.pathname;
    requestLog.push({ method: req.method, path: p });

    const send = (status, payload) => {
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
    };

    const projectMatch = /^\/api\/v4\/projects\/(\d+)$/.exec(p);

    if (req.method === 'GET' && projectMatch) {
      const id = projectMatch[1];
      // Project 2 (a distinct MCP_GITLAB_PROJECT_ID used by the
      // unreachable-project cases below): GitLab's own 404 shape.
      if (id === '2' || !Object.prototype.hasOwnProperty.call(PROJECTS, Number(id))) {
        return send(404, { message: '404 Project Not Found' });
      }
      return send(200, PROJECTS[Number(id)]);
    }

    if (req.method === 'PUT' && projectMatch) {
      const id = Number(projectMatch[1]);
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      } catch (e) {
        return send(400, { message: 'stub: bad JSON body' });
      }
      if (projectMatch[1] === '2' || !Object.prototype.hasOwnProperty.call(PROJECTS, id)) {
        return send(404, { message: '404 Project Not Found' });
      }
      if (id === 3) {
        // STICKY — see the PROJECTS comment above: echo a normal-looking
        // 200 with the requested fields merged into the response body, but
        // never write them into PROJECTS[3] itself.
        return send(200, Object.assign({}, PROJECTS[id], body));
      }
      Object.assign(PROJECTS[id], body);
      return send(200, PROJECTS[id]);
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
  // validates MCP_GITLAB_ROLE against that enum. project_settings_get is
  // Architect-only (#353), so the fixture uses that role throughout.
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');

  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = '1';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  const tool = loadTool('project-settings-get.cjs');
  const schemaValidate = require(path.join(mcpGitlabDir, 'schema-validate.cjs'));

  // ---- schema sanity: name/inputSchema match the established shape --------
  assertTrue('tool-name', tool.name === 'project_settings_get', 'unexpected tool name: ' + tool.name);
  assertTrue('tool-no-additional-props', tool.inputSchema.additionalProperties === false, 'inputSchema must refuse unknown properties');
  assertTrue('tool-no-required-props', Array.isArray(tool.inputSchema.required) && tool.inputSchema.required.length === 0, 'this tool takes no arguments at all');

  // ---- server startup self-check: the schema itself is a construct schema-validate.cjs understands ----
  try {
    schemaValidate.assertSchemaSupported(tool.inputSchema, tool.name, '');
  } catch (e) {
    fail('schema-supported-at-startup', 'assertSchemaSupported threw on a real, registered tool\'s own schema: ' + (e && e.message));
  }

  // ---- schema-level refusal on an unexpected argument (never reaches the handler or the network) ----
  const beforeSchemaChecks = requestLog.length;
  const extraArgResult = schemaValidate.validateToolArgs(tool, { unexpectedField: 'nope' });
  assertTrue('extra-arg-refused', extraArgResult.ok === false, 'expected the schema to refuse an unexpected argument, got: ' + JSON.stringify(extraArgResult));
  assertTrue('extra-arg-message-names-tool', typeof extraArgResult.message === 'string' && extraArgResult.message.indexOf('project_settings_get') !== -1, 'refusal message did not name the tool: ' + JSON.stringify(extraArgResult));
  const emptyArgResult = schemaValidate.validateToolArgs(tool, {});
  assertTrue('empty-arg-accepted', emptyArgResult.ok === true, 'expected an empty object to be accepted, got: ' + JSON.stringify(emptyArgResult));
  assertTrue('schema-checks-no-network', requestLog.length === beforeSchemaChecks, 'a schema-level check should never touch the network, but a request was made');

  // ---- the real read: exact field set, exact values, off a noisy fixture ----
  let goodResult;
  try {
    goodResult = await tool.handler({});
  } catch (e) {
    fail('project-settings-get-good', 'unexpected throw: ' + (e && e.stack));
  }
  if (goodResult) {
    assertTrue('good-not-error', goodResult.isError === false, 'expected isError:false, got: ' + JSON.stringify(goodResult));
    const parsed = JSON.parse(goodResult.content[0].text);
    const expectedKeys = [
      'mergeMethod', 'squashOption', 'removeSourceBranchAfterMerge',
      'onlyAllowMergeIfPipelineSucceeds', 'onlyAllowMergeIfAllDiscussionsAreResolved', 'defaultBranch',
    ].sort();
    const actualKeys = Object.keys(parsed).sort();
    assertTrue(
      'good-field-set',
      JSON.stringify(actualKeys) === JSON.stringify(expectedKeys),
      'unexpected field set: ' + JSON.stringify(actualKeys) + ' (expected ' + JSON.stringify(expectedKeys) + '), full body: ' + goodResult.content[0].text,
    );
    assertTrue('good-merge-method', parsed.mergeMethod === 'merge', 'mergeMethod mismatch: ' + JSON.stringify(parsed.mergeMethod));
    assertTrue('good-squash-option', parsed.squashOption === 'default_off', 'squashOption mismatch: ' + JSON.stringify(parsed.squashOption));
    assertTrue('good-remove-source-branch', parsed.removeSourceBranchAfterMerge === true, 'removeSourceBranchAfterMerge mismatch: ' + JSON.stringify(parsed.removeSourceBranchAfterMerge));
    assertTrue('good-pipeline-succeeds', parsed.onlyAllowMergeIfPipelineSucceeds === false, 'onlyAllowMergeIfPipelineSucceeds mismatch: ' + JSON.stringify(parsed.onlyAllowMergeIfPipelineSucceeds));
    assertTrue('good-discussions-resolved', parsed.onlyAllowMergeIfAllDiscussionsAreResolved === true, 'onlyAllowMergeIfAllDiscussionsAreResolved mismatch: ' + JSON.stringify(parsed.onlyAllowMergeIfAllDiscussionsAreResolved));
    assertTrue('good-default-branch', parsed.defaultBranch === 'master', 'defaultBranch mismatch: ' + JSON.stringify(parsed.defaultBranch));
  }

  // ---- exactly one request made, and it is a GET: no mutation of any kind ----
  assertTrue('exactly-one-request', requestLog.length === beforeSchemaChecks + 1, 'expected exactly one network request for the real read, got: ' + JSON.stringify(requestLog));
  requestLog.slice(beforeSchemaChecks).forEach((r, idx) => {
    assertTrue('request-' + idx + '-is-get', r.method === 'GET', 'expected a GET request, got: ' + JSON.stringify(r));
  });

  // ---- unreachable project (404): refused, not a thrown exception ---------
  process.env.MCP_GITLAB_PROJECT_ID = '2';
  let unreachableResult;
  try {
    unreachableResult = await tool.handler({});
  } catch (e) {
    fail('project-settings-get-unreachable', 'unexpected throw (expected a refused tool result, not an exception): ' + (e && e.stack));
  }
  if (unreachableResult) {
    assertTrue('unreachable-is-error', unreachableResult.isError === true, 'expected isError:true, got: ' + JSON.stringify(unreachableResult));
    assertTrue('unreachable-message', typeof unreachableResult.content[0].text === 'string' && unreachableResult.content[0].text.length > 0, 'refusal carried no message');
  }

  // ===========================================================================
  // project_settings_set.cjs (#627) — the write counterpart
  // ===========================================================================
  const setTool = loadTool('project-settings-set.cjs');

  assertTrue('set-tool-name', setTool.name === 'project_settings_set', 'unexpected tool name: ' + setTool.name);
  assertTrue('set-tool-no-additional-props', setTool.inputSchema.additionalProperties === false, 'inputSchema must refuse unknown properties');
  assertTrue('set-tool-no-required-props', Array.isArray(setTool.inputSchema.required) && setTool.inputSchema.required.length === 0, 'every field is individually optional — "at least one" is a handler-level check, not a schema-required list');

  try {
    schemaValidate.assertSchemaSupported(setTool.inputSchema, setTool.name, '');
  } catch (e) {
    fail('set-schema-supported-at-startup', 'assertSchemaSupported threw on a real, registered tool\'s own schema: ' + (e && e.message));
  }

  // ---- schema-level refusal on an unexpected argument (never reaches the handler or the network) ----
  const beforeSetSchemaChecks = requestLog.length;
  const setExtraArgResult = schemaValidate.validateToolArgs(setTool, { mergeMethod: 'ff', unexpectedField: 'nope' });
  assertTrue('set-extra-arg-refused', setExtraArgResult.ok === false, 'expected the schema to refuse an unexpected argument, got: ' + JSON.stringify(setExtraArgResult));
  assertTrue('set-extra-arg-message-names-tool', typeof setExtraArgResult.message === 'string' && setExtraArgResult.message.indexOf('project_settings_set') !== -1, 'refusal message did not name the tool: ' + JSON.stringify(setExtraArgResult));

  // ---- handler-level refusal on an empty object: nothing named to change, no network call ----
  process.env.MCP_GITLAB_PROJECT_ID = '1';
  const emptyChangeResult = await setTool.handler({});
  assertTrue('set-empty-refused', emptyChangeResult.isError === true, 'expected isError:true for an empty args object, got: ' + JSON.stringify(emptyChangeResult));
  assertTrue('set-empty-no-network', requestLog.length === beforeSetSchemaChecks, 'an empty-args refusal should never touch the network, but a request was made');

  // ---- handler-level refusal on an out-of-vocabulary enum value, no network call ----
  const badEnumResult = await setTool.handler({ mergeMethod: 'squash' });
  assertTrue('set-bad-enum-refused', badEnumResult.isError === true, 'expected isError:true for an out-of-vocabulary mergeMethod, got: ' + JSON.stringify(badEnumResult));
  assertTrue('set-bad-enum-message', badEnumResult.content[0].text.indexOf('mergeMethod') !== -1, 'refusal did not name the offending field: ' + badEnumResult.content[0].text);
  assertTrue('set-bad-enum-no-network', requestLog.length === beforeSetSchemaChecks, 'a bad-enum refusal should never touch the network, but a request was made');

  // ---- handler-level refusal on a non-boolean value for a boolean field, no network call ----
  const badBooleanResult = await setTool.handler({ onlyAllowMergeIfPipelineSucceeds: 'true' });
  assertTrue('set-bad-boolean-refused', badBooleanResult.isError === true, 'expected isError:true for a non-boolean onlyAllowMergeIfPipelineSucceeds, got: ' + JSON.stringify(badBooleanResult));
  assertTrue('set-bad-boolean-message', badBooleanResult.content[0].text.indexOf('onlyAllowMergeIfPipelineSucceeds') !== -1, 'refusal did not name the offending field: ' + badBooleanResult.content[0].text);
  assertTrue('set-bad-boolean-no-network', requestLog.length === beforeSetSchemaChecks, 'a bad-boolean refusal should never touch the network, but a request was made');

  // ---- the real write against project 1: before -> after, exactly the requested fields change ----
  const beforeGoodWrite = requestLog.length;
  let goodWriteResult;
  try {
    goodWriteResult = await setTool.handler({ mergeMethod: 'ff', onlyAllowMergeIfPipelineSucceeds: true });
  } catch (e) {
    fail('project-settings-set-good', 'unexpected throw: ' + (e && e.stack));
  }
  if (goodWriteResult) {
    assertTrue('set-good-not-error', goodWriteResult.isError === false, 'expected isError:false, got: ' + JSON.stringify(goodWriteResult));
    const parsedWrite = JSON.parse(goodWriteResult.content[0].text);
    const expectedSettingsKeys = [
      'mergeMethod', 'squashOption', 'removeSourceBranchAfterMerge',
      'onlyAllowMergeIfPipelineSucceeds', 'onlyAllowMergeIfAllDiscussionsAreResolved',
    ].sort();
    assertTrue('set-good-before-field-set', JSON.stringify(Object.keys(parsedWrite.before).sort()) === JSON.stringify(expectedSettingsKeys), '"before" carries the wrong field set (must NOT include defaultBranch): ' + JSON.stringify(parsedWrite.before));
    assertTrue('set-good-after-field-set', JSON.stringify(Object.keys(parsedWrite.after).sort()) === JSON.stringify(expectedSettingsKeys), '"after" carries the wrong field set (must NOT include defaultBranch): ' + JSON.stringify(parsedWrite.after));
    // "before" reflects the state PRIOR to this write.
    assertTrue('set-good-before-merge-method', parsedWrite.before.mergeMethod === 'merge', 'before.mergeMethod mismatch: ' + JSON.stringify(parsedWrite.before.mergeMethod));
    assertTrue('set-good-before-pipeline-succeeds', parsedWrite.before.onlyAllowMergeIfPipelineSucceeds === false, 'before.onlyAllowMergeIfPipelineSucceeds mismatch: ' + JSON.stringify(parsedWrite.before.onlyAllowMergeIfPipelineSucceeds));
    // "after" reflects what the read-back actually shows post-write.
    assertTrue('set-good-after-merge-method', parsedWrite.after.mergeMethod === 'ff', 'after.mergeMethod mismatch: ' + JSON.stringify(parsedWrite.after.mergeMethod));
    assertTrue('set-good-after-pipeline-succeeds', parsedWrite.after.onlyAllowMergeIfPipelineSucceeds === true, 'after.onlyAllowMergeIfPipelineSucceeds mismatch: ' + JSON.stringify(parsedWrite.after.onlyAllowMergeIfPipelineSucceeds));
    // A field NOT named in this call is left untouched, both server-side and in the reported after-state.
    assertTrue('set-good-after-untouched-field', parsedWrite.after.squashOption === 'default_off', 'a field this call never named must be left untouched: ' + JSON.stringify(parsedWrite.after.squashOption));
    assertTrue('set-good-changed-list', JSON.stringify(parsedWrite.changed.slice().sort()) === JSON.stringify(['mergeMethod', 'onlyAllowMergeIfPipelineSucceeds'].sort()), '"changed" did not name exactly the requested fields: ' + JSON.stringify(parsedWrite.changed));
  }
  // Exactly GET, PUT, GET — the before-read, the write, and the after-read-back.
  const goodWriteRequests = requestLog.slice(beforeGoodWrite);
  assertTrue('set-good-request-count', goodWriteRequests.length === 3, 'expected exactly 3 requests (GET, PUT, GET), got: ' + JSON.stringify(goodWriteRequests));
  assertTrue('set-good-request-shape', JSON.stringify(goodWriteRequests.map((r) => r.method)) === JSON.stringify(['GET', 'PUT', 'GET']), 'expected GET, PUT, GET in order, got: ' + JSON.stringify(goodWriteRequests));

  // ---- unreachable project (404 on the before-read): refused before any write is ever attempted ----
  process.env.MCP_GITLAB_PROJECT_ID = '2';
  const beforeSetUnreachable = requestLog.length;
  let setUnreachableResult;
  try {
    setUnreachableResult = await setTool.handler({ mergeMethod: 'merge' });
  } catch (e) {
    fail('project-settings-set-unreachable', 'unexpected throw (expected a refused tool result, not an exception): ' + (e && e.stack));
  }
  if (setUnreachableResult) {
    assertTrue('set-unreachable-is-error', setUnreachableResult.isError === true, 'expected isError:true, got: ' + JSON.stringify(setUnreachableResult));
  }
  const setUnreachableRequests = requestLog.slice(beforeSetUnreachable);
  assertTrue('set-unreachable-no-put', setUnreachableRequests.every((r) => r.method !== 'PUT'), 'a project unreachable on the before-read must never reach the write at all: ' + JSON.stringify(setUnreachableRequests));

  // ---- post-write verification catches a write GitLab accepted (200) but never actually applied ----
  process.env.MCP_GITLAB_PROJECT_ID = '3';
  const beforeMismatch = requestLog.length;
  let mismatchResult;
  try {
    mismatchResult = await setTool.handler({ onlyAllowMergeIfAllDiscussionsAreResolved: false });
  } catch (e) {
    fail('project-settings-set-mismatch', 'unexpected throw (expected a refused tool result, not an exception): ' + (e && e.stack));
  }
  if (mismatchResult) {
    assertTrue('set-mismatch-is-error', mismatchResult.isError === true, 'a write whose read-back disagrees with what was requested must be refused, not reported as success: ' + JSON.stringify(mismatchResult));
    const mismatchText = mismatchResult.content[0].text;
    assertTrue('set-mismatch-names-field', mismatchText.indexOf('onlyAllowMergeIfAllDiscussionsAreResolved') !== -1, 'refusal did not name the offending field: ' + mismatchText);
    assertTrue('set-mismatch-shows-before', mismatchText.indexOf('before=') !== -1, 'refusal did not carry the before state: ' + mismatchText);
    assertTrue('set-mismatch-shows-requested', mismatchText.indexOf('requested=') !== -1, 'refusal did not carry the requested value: ' + mismatchText);
    assertTrue('set-mismatch-shows-after', mismatchText.indexOf('after=') !== -1, 'refusal did not carry the after state: ' + mismatchText);
  }
  const mismatchRequests = requestLog.slice(beforeMismatch);
  assertTrue('set-mismatch-request-shape', JSON.stringify(mismatchRequests.map((r) => r.method)) === JSON.stringify(['GET', 'PUT', 'GET']), 'expected GET, PUT, GET even on a mismatch (the write IS attempted, the read-back is what catches it), got: ' + JSON.stringify(mismatchRequests));

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-project-settings.test.sh cases passed (project_settings_get: exact field set/values off ' +
      'a noisy fixture, schema-level refusal on an unexpected argument with no network call, exactly one GET ' +
      'request made, unreachable project refused not thrown; project_settings_set: schema/vocabulary refusals ' +
      'with no network call, a real before->after write with exactly the requested fields changed, unreachable ' +
      'project refused before any write, and a write GitLab accepts but never applies caught by the after-write ' +
      'read-back rather than reported as success)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" MCP_GITLAB_DIR="$MCP_GITLAB_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
