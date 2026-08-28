#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/tools/project-settings-get.cjs (#353): the
# release-checklist re-check (core/workflow.md §12 step 2) had nothing to
# read the LIVE values of the platform-enforced merge-gate legs with — no
# tool in the mcp__mcp-gitlab-* family returned a project's own settings,
# glab is blocked by the fence (#248/#259), and scripts/contract-check.cjs
# validates the SHAPE of the restProject response, never the VALUES of these
# particular fields. Same shape and spirit as
# tests/mcp-gitlab-pipeline-jobs.test.sh: deliberately at the repository
# ROOT, outside every vendored layer (core/, tooling/, stack/*) — nothing
# here is added to .claude/instructions.yml and the drift manifest does not
# grow. Runs against the WORKING TREE copy of project-settings-get.cjs, never
# a vendored one.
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
# Picked up by the shared mcp-gitlab-test CI job (#250) via its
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
# Usage: sh tests/mcp-gitlab-project-settings.test.sh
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
MCP_GITLAB_DIR="$REPO_ROOT/tooling/mcp-gitlab"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-project-settings-test.$$)"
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

    if (req.method === 'GET' && p === '/api/v4/projects/1') {
      return send(200, GOOD_PROJECT);
    }
    // Project 2 (a distinct MCP_GITLAB_PROJECT_ID used by the unreachable-
    // project case below): GitLab's own 404 shape.
    if (req.method === 'GET' && p === '/api/v4/projects/2') {
      return send(404, { message: '404 Project Not Found' });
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

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  process.stdout.write(
    'OK: all mcp-gitlab-project-settings.test.sh cases passed (exact field set/values off a noisy fixture, ' +
      'schema-level refusal on an unexpected argument with no network call, exactly one GET request made, ' +
      'unreachable project refused not thrown)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" MCP_GITLAB_DIR="$MCP_GITLAB_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
