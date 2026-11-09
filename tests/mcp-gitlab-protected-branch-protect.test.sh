#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/tools/protected-branch-protect.cjs (Task
# #647, child of Issue #644 — "the ONE create in the protected-ref family").
# Same shape and spirit as tests/mcp-gitlab-project-settings.test.sh:
# deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — nothing here is added to .claude/instructions.yml and
# the drift manifest does not grow. Runs against the WORKING TREE copies of
# protected-branch-protect.cjs, its shared tools/lib/protected-branch-shape.cjs
# (also extracted from protected-branches-list.cjs by this SAME Task), and
# protected-branches-list.cjs itself (proving the shared extraction did not
# change that tool's own behaviour) — never a vendored copy.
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
# edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Cases (#647's own "Done when" text, verbatim):
#   - create on no rule: a name with no existing rule -> exactly one GET
#     (the precheck list) then one POST, reporting {created:true, before:
#     null, after: <the created rule>}; the POST body carries the exact
#     name/push_access_level/merge_access_level/allow_force_push requested.
#   - idempotent no-op on an identical rule: a rule that already matches
#     (same push/merge level, same allowForcePush, plain role-level grants)
#     -> success, isError:false, NO POST is ever sent, "unchanged":true,
#     before and after both the SAME already-existing rule.
#   - refusal on a differing rule, one case each for push, merge and
#     force-push differing, plus a rule whose access level names a specific
#     user/group rather than a plain role level (always "differs", even
#     when its numeric access_level happens to equal the requested one) —
#     each refused, no POST ever sent, the refusal names the offending
#     field(s) and carries both the current and requested rule.
#   - refusal of an invalid access level (pushAccessLevel and mergeAccessLevel
#     each tried out-of-vocabulary) — refused with no network call at all
#     (not even the precheck GET).
#   - default allowForcePush is false in the POST body when omitted from the
#     call, and an explicit allowForcePush:true reaches the wire verbatim.
#   - non-Architect role refused: proven here directly against the handler
#     via a bad MCP_GITLAB_ROLE is out of this file's own scope (that is
#     policy.cjs's job, exercised by tests/mcp-gitlab-permissions.test.sh's
#     own dedicated routing case for this tool) — not duplicated here.
#   - schema-level refusal on an unexpected argument, and a missing required
#     field, via schema-validate.cjs's own validateToolArgs(), the same
#     direct proof tests/mcp-gitlab-project-settings.test.sh's own cases use.
#   - the shared tools/lib/protected-branch-shape.cjs extraction did not
#     change protected-branches-list.cjs's own behaviour: its own populated-
#     list case still reshapes push/merge access levels and allow_force_push
#     correctly off the SAME fixture this file's own precheck cases already
#     share.
#
# Usage: sh tests/mcp-gitlab-protected-branch-protect.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-REL-10 — protected_branch_protect creates, reports unchanged, refuses a different rule
#   MCP-REL-11 — only the three plain role levels, force-push defaults off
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

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-protected-branch-protect-test.$$)"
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

// One plain role-level rule per fixture name, keyed by "name" — mutable so
// the "create on no rule" case can add one at runtime and later cases (run
// afterward) can find it there. Seeded with a handful of pre-existing rules
// covering every "differs" shape #647's own Oracle asks for.
//
// PLAIN ROLE-LEVEL ENTRIES OMIT "user_id"/"group_id" ENTIRELY (MR !691
// review, Blocker) — this is the REAL GitLab CE shape, measured live
// against this project's own "chore/release-v*" rule via
// protected_branches_list: `{"accessLevel":40,"accessLevelDescription":
// "Maintainers"}`, no userId/groupId key at all. An earlier version of this
// fixture sent an explicit `user_id: null, group_id: null` instead — a
// DIFFERENT shape that made protected-branch-protect.cjs's own
// isPlainRoleLevelMatch pass every stub case here while staying
// unreachable on the real instance (a strict `=== null` never matches
// `undefined`, which is what an omitted key deserializes to). Only the ONE
// entry that IS genuinely user-scoped ("user-scoped" below) still carries a
// real `user_id` — that is the one shape GitLab actually sends the key for.
const RULES = new Map();
RULES.set('already-matching', {
  id: 10,
  name: 'already-matching',
  push_access_levels: [{ id: 101, access_level: 40, access_level_description: 'Maintainers' }],
  merge_access_levels: [{ id: 102, access_level: 40, access_level_description: 'Maintainers' }],
  allow_force_push: false,
});
RULES.set('push-differs', {
  id: 11,
  name: 'push-differs',
  push_access_levels: [{ id: 111, access_level: 30, access_level_description: 'Developers + Maintainers' }],
  merge_access_levels: [{ id: 112, access_level: 40, access_level_description: 'Maintainers' }],
  allow_force_push: false,
});
RULES.set('merge-differs', {
  id: 12,
  name: 'merge-differs',
  push_access_levels: [{ id: 121, access_level: 40, access_level_description: 'Maintainers' }],
  merge_access_levels: [{ id: 122, access_level: 30, access_level_description: 'Developers + Maintainers' }],
  allow_force_push: false,
});
RULES.set('force-push-differs', {
  id: 13,
  name: 'force-push-differs',
  push_access_levels: [{ id: 131, access_level: 40, access_level_description: 'Maintainers' }],
  merge_access_levels: [{ id: 132, access_level: 40, access_level_description: 'Maintainers' }],
  allow_force_push: true,
});
// A user-scoped access level whose numeric access_level happens to equal
// the requested one (40) — must still count as "differs" (#647's own
// Scope line: "a rule whose access levels name specific users/groups
// rather than a plain role level counts as differs — never silently
// equal"). This is the one entry that genuinely carries a "user_id" key —
// the real shape GitLab sends for an actually-scoped grant, never merely a
// null placeholder.
RULES.set('user-scoped', {
  id: 14,
  name: 'user-scoped',
  push_access_levels: [{ id: 141, access_level: 40, access_level_description: 'A specific user', user_id: 999 }],
  merge_access_levels: [{ id: 142, access_level: 40, access_level_description: 'Maintainers' }],
  allow_force_push: false,
});

let lastProtectPostBody = null;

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
    requestLog.push({ method: req.method, path: p, body });

    const send = (status, payload, extraHeaders) => {
      res.writeHead(status, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, extraHeaders));
      res.end(JSON.stringify(payload));
    };
    // restPaginated (protected_branches_list.cjs's own read, reused here)
    // reads GitLab's own X-Next-Page header to decide "last page" — a real
    // single-page response still carries it (empty = no more pages), same
    // fixture discipline tests/mcp-gitlab-misc.test.sh's own protected-refs
    // stub already established.
    const sendLastPage = (payload) => send(200, payload, { 'X-Next-Page': '' });

    if (req.method === 'GET' && p === '/api/v4/projects/1/protected_branches') {
      return sendLastPage(Array.from(RULES.values()));
    }
    if (req.method === 'POST' && p === '/api/v4/projects/1/protected_branches') {
      lastProtectPostBody = body;
      // Realistic POST response shape too (MR !691 review) — no
      // user_id/group_id key at all for a plain role-level grant, the same
      // omission the RULES fixtures above now use.
      const created = {
        id: 999,
        name: body.name,
        push_access_levels: [{ id: 991, access_level: body.push_access_level, access_level_description: 'stub' }],
        merge_access_levels: [{ id: 992, access_level: body.merge_access_level, access_level_description: 'stub' }],
        allow_force_push: body.allow_force_push,
      };
      RULES.set(body.name, created);
      return send(201, created);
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
  // validates MCP_GITLAB_ROLE against that enum. protected_branch_protect
  // is Architect-only, so the fixture uses that role throughout (per-role
  // ROUTING itself is tests/mcp-gitlab-permissions.test.sh's own job, not
  // duplicated here).
  fs.writeFileSync(path.join(secretsDir, 'architect.pat'), 'test-stub-token-1234567890\n', 'utf8');

  process.env.MCP_GITLAB_HOST = 'http://127.0.0.1:' + port;
  process.env.MCP_GITLAB_ROLE = 'architect';
  process.env.MCP_GITLAB_PROJECT_ID = '1';
  process.env.MCP_GITLAB_SECRETS_DIR = secretsDir;

  const tool = loadTool('protected-branch-protect.cjs');
  const schemaValidate = require(path.join(mcpGitlabDir, 'schema-validate.cjs'));

  // ---- schema sanity ------------------------------------------------------
  assertTrue('tool-name', tool.name === 'protected_branch_protect', 'unexpected tool name: ' + tool.name);
  assertTrue('tool-no-additional-props', tool.inputSchema.additionalProperties === false, 'inputSchema must refuse unknown properties');
  assertTrue(
    'tool-required-props',
    JSON.stringify(tool.inputSchema.required.slice().sort()) === JSON.stringify(['mergeAccessLevel', 'name', 'pushAccessLevel'].sort()),
    'unexpected required-property list: ' + JSON.stringify(tool.inputSchema.required),
  );

  try {
    schemaValidate.assertSchemaSupported(tool.inputSchema, tool.name, '');
  } catch (e) {
    fail('schema-supported-at-startup', 'assertSchemaSupported threw on a real, registered tool\'s own schema: ' + (e && e.message));
  }

  // ---- schema-level refusals: unexpected argument, missing required field ----
  const beforeSchemaChecks = requestLog.length;
  const extraArgResult = schemaValidate.validateToolArgs(tool, { name: 'x', pushAccessLevel: 40, mergeAccessLevel: 40, unexpectedField: 'nope' });
  assertTrue('extra-arg-refused', extraArgResult.ok === false, 'expected the schema to refuse an unexpected argument, got: ' + JSON.stringify(extraArgResult));
  const missingRequiredResult = schemaValidate.validateToolArgs(tool, { name: 'x' });
  assertTrue('missing-required-refused', missingRequiredResult.ok === false, 'expected the schema to refuse a call missing pushAccessLevel/mergeAccessLevel, got: ' + JSON.stringify(missingRequiredResult));
  assertTrue('schema-checks-no-network', requestLog.length === beforeSchemaChecks, 'a schema-level check should never touch the network, but a request was made');

  // ---- handler-level refusal: invalid access levels, no network call at all ----
  const beforeBadLevel = requestLog.length;
  const badPushResult = await tool.handler({ name: 'x', pushAccessLevel: 20, mergeAccessLevel: 40 });
  assertTrue('bad-push-level-refused', badPushResult.isError === true, 'expected isError:true for an out-of-vocabulary pushAccessLevel, got: ' + JSON.stringify(badPushResult));
  assertTrue('bad-push-level-message', badPushResult.content[0].text.indexOf('pushAccessLevel') !== -1, 'refusal did not name the offending field: ' + badPushResult.content[0].text);
  const badMergeResult = await tool.handler({ name: 'x', pushAccessLevel: 40, mergeAccessLevel: 20 });
  assertTrue('bad-merge-level-refused', badMergeResult.isError === true, 'expected isError:true for an out-of-vocabulary mergeAccessLevel, got: ' + JSON.stringify(badMergeResult));
  assertTrue('bad-merge-level-message', badMergeResult.content[0].text.indexOf('mergeAccessLevel') !== -1, 'refusal did not name the offending field: ' + badMergeResult.content[0].text);
  assertTrue('bad-level-no-network', requestLog.length === beforeBadLevel, 'an invalid-access-level refusal should never touch the network (not even the precheck GET), but a request was made: ' + JSON.stringify(requestLog.slice(beforeBadLevel)));

  // ---- create on no rule: exactly GET then POST, default allowForcePush:false ----
  const beforeCreate = requestLog.length;
  let createResult;
  try {
    createResult = await tool.handler({ name: 'brand-new-name', pushAccessLevel: 40, mergeAccessLevel: 30 });
  } catch (e) {
    fail('create-good', 'unexpected throw: ' + (e && e.stack));
  }
  if (createResult) {
    assertTrue('create-not-error', createResult.isError === false, 'expected isError:false, got: ' + JSON.stringify(createResult));
    const parsed = JSON.parse(createResult.content[0].text);
    assertTrue('create-flag', parsed.created === true, 'expected created:true: ' + createResult.content[0].text);
    assertTrue('create-before-null', parsed.before === null, 'expected before:null on a genuine create: ' + createResult.content[0].text);
    assertTrue('create-after-name', parsed.after && parsed.after.name === 'brand-new-name', 'after.name mismatch: ' + createResult.content[0].text);
  }
  const createRequests = requestLog.slice(beforeCreate);
  assertTrue('create-request-shape', JSON.stringify(createRequests.map((r) => r.method)) === JSON.stringify(['GET', 'POST']), 'expected exactly GET (precheck) then POST (create), got: ' + JSON.stringify(createRequests.map((r) => r.method)));
  assertTrue(
    'create-post-body',
    lastProtectPostBody
      && lastProtectPostBody.name === 'brand-new-name'
      && lastProtectPostBody.push_access_level === 40
      && lastProtectPostBody.merge_access_level === 30
      && lastProtectPostBody.allow_force_push === false,
    'POST body did not carry the exact requested fields, including a DEFAULTED allow_force_push:false: ' + JSON.stringify(lastProtectPostBody),
  );

  // ---- explicit allowForcePush:true reaches the wire verbatim -------------
  await tool.handler({ name: 'brand-new-name-2', pushAccessLevel: 40, mergeAccessLevel: 40, allowForcePush: true });
  assertTrue('create-explicit-force-push', lastProtectPostBody && lastProtectPostBody.allow_force_push === true, 'an explicit allowForcePush:true did not reach the wire: ' + JSON.stringify(lastProtectPostBody));

  // ---- idempotent no-op on an identical rule: NO POST ever sent -----------
  const beforeNoop = requestLog.length;
  let noopResult;
  try {
    noopResult = await tool.handler({ name: 'already-matching', pushAccessLevel: 40, mergeAccessLevel: 40, allowForcePush: false });
  } catch (e) {
    fail('noop-good', 'unexpected throw: ' + (e && e.stack));
  }
  if (noopResult) {
    assertTrue('noop-not-error', noopResult.isError === false, 'a matching pre-existing rule must succeed, not refuse: ' + JSON.stringify(noopResult));
    const parsed = JSON.parse(noopResult.content[0].text);
    assertTrue('noop-flag', parsed.unchanged === true, 'expected unchanged:true: ' + noopResult.content[0].text);
    assertTrue('noop-created-false', parsed.created === false, 'expected created:false on a no-op: ' + noopResult.content[0].text);
    assertTrue('noop-before-equals-after', JSON.stringify(parsed.before) === JSON.stringify(parsed.after), 'before/after must be the SAME already-existing rule on a no-op: ' + noopResult.content[0].text);
  }
  const noopRequests = requestLog.slice(beforeNoop);
  assertTrue('noop-request-shape', JSON.stringify(noopRequests.map((r) => r.method)) === JSON.stringify(['GET']), 'an idempotent no-op must make exactly the precheck GET and NEVER a POST, got: ' + JSON.stringify(noopRequests.map((r) => r.method)));

  // ---- refusal on a differing rule: push, merge, force-push, user-scoped --
  const diffCases = [
    { label: 'push-differs', args: { name: 'push-differs', pushAccessLevel: 40, mergeAccessLevel: 40, allowForcePush: false }, expectField: 'pushAccessLevel' },
    { label: 'merge-differs', args: { name: 'merge-differs', pushAccessLevel: 40, mergeAccessLevel: 40, allowForcePush: false }, expectField: 'mergeAccessLevel' },
    { label: 'force-push-differs', args: { name: 'force-push-differs', pushAccessLevel: 40, mergeAccessLevel: 40, allowForcePush: false }, expectField: 'allowForcePush' },
    { label: 'user-scoped', args: { name: 'user-scoped', pushAccessLevel: 40, mergeAccessLevel: 40, allowForcePush: false }, expectField: 'pushAccessLevel' },
  ];
  for (const c of diffCases) {
    const beforeDiff = requestLog.length;
    let diffResult;
    try {
      diffResult = await tool.handler(c.args);
    } catch (e) {
      fail('diff-' + c.label, 'unexpected throw: ' + (e && e.stack));
      continue;
    }
    assertTrue('diff-' + c.label + '-refused', diffResult.isError === true, 'a differing existing rule must be refused, got: ' + JSON.stringify(diffResult));
    const text = diffResult.content[0].text;
    assertTrue('diff-' + c.label + '-names-field', text.indexOf(c.expectField) !== -1, 'refusal did not name the differing field "' + c.expectField + '": ' + text);
    assertTrue('diff-' + c.label + '-shows-current', text.indexOf('current=') !== -1, 'refusal did not carry the current rule: ' + text);
    assertTrue('diff-' + c.label + '-shows-requested', text.indexOf('requested=') !== -1, 'refusal did not carry the requested rule: ' + text);
    const diffRequests = requestLog.slice(beforeDiff);
    assertTrue('diff-' + c.label + '-no-post', diffRequests.every((r) => r.method !== 'POST'), 'a differing-rule refusal must never write anything, got: ' + JSON.stringify(diffRequests.map((r) => r.method)));
  }

  // ---- extraction sanity: protected-branches-list.cjs behaves unchanged ---
  const listTool = loadTool('protected-branches-list.cjs');
  const beforeListCheck = requestLog.length;
  const listResult = await listTool.handler({});
  assertTrue('list-tool-not-error', listResult.isError === false, 'expected isError:false, got: ' + JSON.stringify(listResult));
  const listParsed = JSON.parse(listResult.content[0].text);
  const matchingEntry = listParsed.protectedBranches.find((r) => r.name === 'already-matching');
  assertTrue(
    'list-tool-shape-unchanged',
    matchingEntry
      && matchingEntry.pushAccessLevels.length === 1
      && matchingEntry.pushAccessLevels[0].accessLevel === 40
      && matchingEntry.allowForcePush === false,
    'protected_branches_list did not reshape the fixture correctly after the shared-lib extraction: ' + listResult.content[0].text,
  );
  assertTrue('list-tool-request-shape', requestLog.slice(beforeListCheck).length === 1 && requestLog[beforeListCheck].method === 'GET', 'expected exactly one GET for protected_branches_list, got: ' + JSON.stringify(requestLog.slice(beforeListCheck)));

  server.close();

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write('ERROR: ' + failCount + ' failing case(s)\n');
    process.exitCode = 1;
    return;
  }
  caseGuard.reached();
  process.stdout.write(
    'OK: all mcp-gitlab-protected-branch-protect.test.sh cases passed (schema refusals on an unexpected ' +
      'argument and a missing required field with no network call, handler-level refusal on an invalid ' +
      'pushAccessLevel/mergeAccessLevel with no network call at all, create-on-no-rule with exactly GET then ' +
      'POST and a defaulted allow_force_push:false, an explicit allowForcePush:true reaching the wire, an ' +
      'idempotent no-op on an identical rule making no POST at all, refusal on a differing rule for push/' +
      'merge/force-push and a user-scoped access level counted as differing, and the shared ' +
      'tools/lib/protected-branch-shape.cjs extraction leaving protected_branches_list\'s own reshape ' +
      'unchanged)\n',
  );
}

main().catch((e) => {
  process.stderr.write('ERROR: uncaught exception in test runner: ' + ((e && e.stack) || e) + '\n');
  process.exitCode = 1;
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" MCP_GITLAB_DIR="$MCP_GITLAB_DIR" WORK_DIR="$WORK_DIR" node "$RUNNER"
