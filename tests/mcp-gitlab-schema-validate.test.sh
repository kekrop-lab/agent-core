#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/schema-validate.cjs — the central argument
# validator Task #304 adds to close, at the ROOT, the class of gap where
# `server.cjs` never checked a "tools/call" request's `arguments` against the
# target tool's own `inputSchema` before invoking its handler. That gap made
# every schema's own `additionalProperties: false` documentation, not
# enforcement — four concrete instances named in #304's own Task text, one of
# them (`policy.cjs`'s `validateDependsOnEntry`) not merely dropping the
# stray key but writing it, raw, straight into the tracker
# (`serializeDependsOn`). Same shape and spirit as
# tests/mcp-gitlab-server.test.sh and tests/mcp-gitlab-policy.test.sh:
# deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — nothing here is added to .claude/instructions.yml and
# the drift manifest does not grow. Runs against the WORKING TREE copy of
# tooling/mcp-gitlab/schema-validate.cjs and server.cjs, not a vendored one.
# Self-contained: no token, no network, no GitLab API call — every rejection
# case below is refused BEFORE a handler (and therefore before any GitLab
# client) is ever reached, which is the whole point of running the check
# first (server.cjs's own header).
#
# Picked up by the shared mcp-gitlab-test CI job (#250) via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Cases (proving the validator CATCHES each keyword it supports, not merely
# that it passes valid input — #304's own "mutation-test at least three"):
#   1. assertSchemaSupported (startup self-check):
#      1a. every currently-registered tools/*.cjs schema is accepted as-is —
#          the working proof that this repository's own shipped dialect
#          stays inside what this module enforces.
#      1b. one refusal per unsupported construct this dialect deliberately
#          does NOT cover (oneOf, pattern, maximum, a tuple-form "items",
#          maxLength, an unknown "type" name, a non-array "required") — each
#          names the fake tool AND the exact construct. Immediately
#          alongside it (#486): the constructs the dialect WAS extended to
#          cover for the shipped report schemas — const/minimum/minLength/a
#          schema-shaped "additionalProperties"/allOf/a local "$ref" — are
#          proven both loadable (assertSchemaSupported, with a hand-built
#          refResolver) and actually enforced at runtime (validateValue),
#          each keyword's own violation caught by field path.
#      1c. a real `server.cjs` subprocess, pointed (via
#          MCP_GITLAB_TOOLS_DIR) at a scratch tools/ directory carrying one
#          otherwise-valid module whose own inputSchema uses "pattern" —
#          non-zero exit, EMPTY stdout, one stderr line naming the tool and
#          the construct — the exact "missing or invalid configuration"
#          contract tests/mcp-gitlab-server.test.sh already pins for a
#          malformed module, extended here for a malformed SCHEMA.
#   2. validateToolArgs / validateValue (runtime check), called directly
#      against a small hand-built fake tool schema exercising every keyword
#      this dialect supports: type mismatch, missing required (top-level and
#      nested), an unknown key at the top level AND nested one level down,
#      a ['type','null'] union accepting both members and rejecting a third
#      type, an array "items" type mismatch (with an index in the reported
#      path), an "enum" violation and an accepted member, and one fully
#      valid call reaching `{ok: true}`. Every rejection message is checked
#      to actually NAME the offending field (#304's "the error message is
#      part of the product").
#   3. Through the REAL spawned server, with the REAL production schemas —
#      the four concrete instances #304's own Task text names, each proven
#      closed end to end: mr_create's "description" (composeMrDescription),
#      mr_thread_create's "position" (buildPosition), report_append_dispatch's
#      "entry.model" (policy.cjs's validateModel — the schema reconciliation
#      this Task's own fix required), and work_item_create's "dependsOn[0]"
#      (policy.cjs's validateDependsOnEntry — the worst of the four, since
#      serializeDependsOn used to persist the stray key straight into the
#      tracker). Each is refused by the CENTRAL check alone — no GitLab
#      client is ever constructed, proven by there being no stub HTTP server
#      or PAT file anywhere in this test at all. A final health-tool call
#      proves a genuinely valid request still reaches its handler with the
#      check turned on.
#
# Usage: sh tests/mcp-gitlab-schema-validate.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
#
# Docs facts checked here (docs/mcp):
#   MCP-VAL-1 — every tools/call is validated against the inputSchema
#   MCP-VAL-4 — a schema outside the dialect refuses to load
#   MCP-VAL-6 — schema failure is a transport error
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
SERVER="$MCP_DIR/server.cjs"

[ -f "$MCP_DIR/schema-validate.cjs" ] || { echo "ERROR: schema-validate.cjs not found at $MCP_DIR/schema-validate.cjs" >&2; exit 1; }
[ -f "$SERVER" ] || { echo "ERROR: server script not found at $SERVER" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-schema-validate-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# agent-core Task #578: MCP_GITLAB_PROJECT_CONFIG is now mandatory for the
# REAL server.cjs subprocess §1c below drives. This file is not about
# project-config behaviour at all, so a single minimal, valid fixture is
# exported here, once (§1a/1b are pure in-process schema-validate.cjs logic
# and never spawn a server at all, so they are unaffected either way).
PROJECT_CONFIG_FIXTURE="$WORK_DIR/project-config.json"
cat > "$PROJECT_CONFIG_FIXTURE" <<'EOF'
{
  "schema": "kekrop-mcp-gitlab-config/1",
  "host": "http://example.invalid",
  "projectPath": "group/project",
  "projectId": 1,
  "defaultBranch": "main",
  "labels": { "repo": "repo::example" },
  "roles": {},
  "naming": {}
}
EOF
MCP_GITLAB_PROJECT_CONFIG="$PROJECT_CONFIG_FIXTURE"
export MCP_GITLAB_PROJECT_CONFIG

FAIL_COUNT=0
FAILURES=""

# assert_eq <label> <expected> <actual>
assert_eq() {
  A_LABEL="$1"
  A_EXPECT="$2"
  A_ACTUAL="$3"
  if [ "$A_ACTUAL" = "$A_EXPECT" ]; then return 0; fi
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$A_LABEL]: expected [$A_EXPECT], got [$A_ACTUAL]"
}

# assert_contains <label> <needle> <haystack>
assert_contains() {
  B_LABEL="$1"
  B_NEEDLE="$2"
  B_HAYSTACK="$3"
  case "$B_HAYSTACK" in
    *"$B_NEEDLE"*) return 0 ;;
  esac
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [$B_LABEL]:
  expected haystack to contain: $B_NEEDLE
  actual haystack: $B_HAYSTACK"
}

# =====================================================================
# 1a/1b/2 — direct, in-process: assertSchemaSupported + validateToolArgs.
# =====================================================================

RUNNER="$WORK_DIR/run.cjs"
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const fs = require('fs');
const path = require('path');

const mcpDir = process.env.MCP_DIR;
const { assertSchemaSupported, validateToolArgs } = require(path.join(mcpDir, 'schema-validate.cjs'));

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

// ---- 1a: every currently-registered tool schema is accepted as-is -------
const toolsDir = path.join(mcpDir, 'tools');
const toolFiles = fs.readdirSync(toolsDir).filter((f) => f.endsWith('.cjs')).sort();
for (const f of toolFiles) {
  // eslint-disable-next-line global-require -- deliberate sweep of the real registry
  const mod = require(path.join(toolsDir, f));
  try {
    assertSchemaSupported(mod.inputSchema, mod.name);
  } catch (err) {
    fail('self-check-shipped-schema-' + mod.name, 'unexpectedly refused: ' + err.message);
  }
}
assertTrue('self-check-shipped-schema-sweep-nonempty', toolFiles.length > 10, 'expected the real tools/ registry to have more than 10 modules, got ' + toolFiles.length);

// ---- 1b: one refusal per unsupported construct, each naming the tool ----
const badCases = [
  { label: 'oneof', schema: { type: 'object', properties: { x: { oneOf: [{ type: 'string' }] } } }, needle: 'oneOf' },
  { label: 'pattern', schema: { type: 'string', pattern: '^a' }, needle: 'pattern' },
  // "minimum"/"minLength"/"const"/"allOf"/"$ref"/a schema-shaped
  // "additionalProperties" moved from badCases to goodCases below (#486 —
  // report-schema.cjs Task, extending the dialect to cover exactly what the
  // shipped report schemas need). "maximum"/"maxLength" were never extended
  // alongside them (no shipped schema needs either) — still genuinely
  // unsupported, replacing "minimum"/the schema-form-additionalProperties
  // case as this section's own proof that the dialect boundary is still a
  // real boundary, not merely "whatever the last change happened to add".
  { label: 'maximum', schema: { type: 'integer', maximum: 10 }, needle: 'maximum' },
  { label: 'tuple-items', schema: { type: 'array', items: [{ type: 'string' }] }, needle: 'tuple-form' },
  { label: 'max-length', schema: { type: 'string', maxLength: 10 }, needle: 'maxLength' },
  { label: 'bad-type-name', schema: { type: 'weird' }, needle: 'type' },
  { label: 'non-array-required', schema: { type: 'object', properties: {}, required: 'x' }, needle: 'required' },
];
for (const c of badCases) {
  const toolName = 'fake_tool_' + c.label;
  try {
    assertSchemaSupported(c.schema, toolName);
    fail('self-check-rejects-' + c.label, 'expected assertSchemaSupported to throw for an unsupported "' + c.label + '" construct, it did not');
  } catch (err) {
    assertTrue('self-check-rejects-' + c.label + '-names-tool', err.message.indexOf(toolName) !== -1, err.message);
    assertTrue('self-check-rejects-' + c.label + '-names-construct', err.message.indexOf(c.needle) !== -1, err.message);
  }
}

// ---- 1b continued (#486): every construct ADDED to the dialect for the
// report schemas — const/minimum/minLength/a schema-shaped
// "additionalProperties"/allOf/$ref — is accepted at self-check time AND
// actually enforced at runtime, proven directly against schema-validate.cjs
// rather than only indirectly through report-schema.cjs/report-schema-store.cjs.
// "composed" mirrors the REAL production pattern
// (kekrop-task-report-1-finalized.schema.json): allOf + a local $ref onto a
// referenced schema, ADDING ONLY a stricter "required" list — never a new
// property the referenced schema does not already know about (adding one
// would collide with the referenced schema's own additionalProperties:
// false, a genuine JSON-Schema allOf/additionalProperties composition trap
// that is deliberately NOT exercised here, since production never does it).
const fakeRefResolver = (ref) => {
  if (ref === 'other.schema.json') return { type: 'object', additionalProperties: false, properties: { x: { type: 'string' } } };
  throw new Error('fakeRefResolver: unknown ref ' + ref);
};
const extendedSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    tag: { const: 'fixed-value' },
    count: { type: 'integer', minimum: 0 },
    name: { type: 'string', minLength: 1 },
    bag: { type: 'object', additionalProperties: { type: 'integer', minimum: 0 } },
    composed: { allOf: [{ $ref: 'other.schema.json' }], required: ['x'] },
  },
};
try {
  assertSchemaSupported(extendedSchema, 'fake_tool_extended_dialect', '', fakeRefResolver);
} catch (err) {
  fail('self-check-accepts-extended-dialect', 'unexpectedly refused: ' + err.message);
}

const extendedGoodCases = [
  { label: 'const-mismatch', value: { tag: 'wrong', count: 1, name: 'n', bag: {}, composed: { x: 'a' } }, needle: 'tag' },
  { label: 'minimum-violation', value: { tag: 'fixed-value', count: -1, name: 'n', bag: {}, composed: { x: 'a' } }, needle: 'count' },
  { label: 'minlength-violation', value: { tag: 'fixed-value', count: 1, name: '', bag: {}, composed: { x: 'a' } }, needle: 'name' },
  {
    label: 'schema-additional-properties-violation',
    value: { tag: 'fixed-value', count: 1, name: 'n', bag: { z: 'not-an-integer' }, composed: { x: 'a' } },
    needle: 'bag.z',
  },
  {
    label: 'allof-ref-type-violation',
    value: { tag: 'fixed-value', count: 1, name: 'n', bag: {}, composed: { x: 42 } },
    needle: 'composed.x',
  },
  {
    label: 'allof-own-required-violation',
    value: { tag: 'fixed-value', count: 1, name: 'n', bag: {}, composed: {} },
    needle: 'composed.x',
  },
];
for (const c of extendedGoodCases) {
  const err = require(path.join(mcpDir, 'schema-validate.cjs')).validateValue(c.value, extendedSchema, '', fakeRefResolver);
  assertTrue('extended-dialect-catches-' + c.label, err !== null && err.path.indexOf(c.needle) !== -1, JSON.stringify(err));
}
const validExtended = { tag: 'fixed-value', count: 0, name: 'n', bag: { z: 3 }, composed: { x: 'a' } };
const validExtendedErr = require(path.join(mcpDir, 'schema-validate.cjs')).validateValue(validExtended, extendedSchema, '', fakeRefResolver);
assertTrue('extended-dialect-accepts-valid-document', validExtendedErr === null, JSON.stringify(validExtendedErr));

// ---- 2: runtime validateToolArgs — one mutation-catching case per keyword
const fakeTool = {
  name: 'fake_runtime_tool',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      kind: { type: 'string', enum: ['initial', 'rework'] },
      entry: {
        type: 'object',
        properties: { a: { type: 'string' }, b: { type: ['number', 'null'] } },
        required: ['a'],
        additionalProperties: false,
      },
      tags: { type: 'array', items: { type: 'string' } },
    },
    required: ['taskIid'],
    additionalProperties: false,
  },
};
assertSchemaSupported(fakeTool.inputSchema, fakeTool.name); // the fixture itself must be a valid schema

function check(label, args, expectOk, detailNeedle) {
  const res = validateToolArgs(fakeTool, args);
  assertTrue(label + '-ok-' + expectOk, res.ok === expectOk, JSON.stringify(res));
  if (!expectOk && detailNeedle) {
    assertTrue(label + '-names-field', res.message.indexOf(detailNeedle) !== -1, res.message);
    assertTrue(label + '-names-tool', res.message.indexOf('fake_runtime_tool') !== -1, res.message);
  }
}

// "type" — a case that only fails when the type check actually runs.
check('runtime-type-mismatch', { taskIid: 'not-a-number' }, false, 'taskIid');
// "required" (top level) — missing entirely.
check('runtime-required-top-level', {}, false, 'taskIid');
// "required" (nested, one level under "properties").
check('runtime-required-nested', { taskIid: 1, entry: {} }, false, 'entry.a');
// "additionalProperties" (top level).
check('runtime-additional-top-level', { taskIid: 1, bogus: true }, false, 'bogus');
// "additionalProperties" (nested, one level under "properties") — the exact
// shape of #304's own report_append_dispatch/work_item_create gaps.
check('runtime-additional-nested', { taskIid: 1, entry: { a: 'x', extra: 1 } }, false, 'entry.extra');
// "type" as a UNION (['number', 'null']) — both members accepted, ...
check('runtime-union-accepts-null', { taskIid: 1, entry: { a: 'x', b: null } }, true);
check('runtime-union-accepts-number', { taskIid: 1, entry: { a: 'x', b: 3.5 } }, true);
// ... and a THIRD type rejected — a case that only fails when the union
// check inspects every member rather than only the first.
check('runtime-union-rejects-other-type', { taskIid: 1, entry: { a: 'x', b: 'nope' } }, false, 'entry.b');
// "items" — one bad element, with its own index reported in the path.
check('runtime-items-type-mismatch', { taskIid: 1, tags: ['a', 2] }, false, 'tags[1]');
// "enum" — a value outside the allowed set, and one inside it.
check('runtime-enum-rejects', { taskIid: 1, kind: 'bogus' }, false, 'kind');
check('runtime-enum-accepts', { taskIid: 1, kind: 'initial' }, true);
// A fully valid call must still reach {ok: true} — this validator narrows,
// it does not merely refuse everything.
check('runtime-fully-valid-call', { taskIid: 1, kind: 'rework', entry: { a: 'x' }, tags: ['x', 'y'] }, true);

if (failCount > 0) {
  process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write('\nERROR: ' + failCount + ' in-process case(s) failed\n');
  process.exit(1);
}
console.log('OK: in-process schema-validate.cjs cases passed');
NODE_EOF

set +e
IN_PROCESS_OUTPUT="$(MCP_DIR="$MCP_DIR" node "$RUNNER" 2>&1)"
IN_PROCESS_EXIT=$?
set -e
printf '%s\n' "$IN_PROCESS_OUTPUT"
if [ "$IN_PROCESS_EXIT" -ne 0 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [in-process-runner]: exited non-zero (see output printed above)"
fi

# =====================================================================
# 1c — a real server.cjs subprocess started against a scratch tools/
# directory carrying one otherwise-valid module whose inputSchema uses an
# unsupported construct ("pattern"). Mirrors tests/mcp-gitlab-server.test.sh's
# own "invalid module" case, extended for a malformed SCHEMA rather than a
# malformed module shape.
# =====================================================================

BAD_SCHEMA_DIR="$WORK_DIR/bad-schema-tools"
mkdir -p "$BAD_SCHEMA_DIR"
cat > "$BAD_SCHEMA_DIR/bad-schema-tool.cjs" <<'BADSCHEMAEOF'
'use strict';
module.exports = {
  name: 'bad_schema_tool',
  description: 'A tool whose own inputSchema this validator cannot fully enforce.',
  inputSchema: { type: 'object', properties: { x: { type: 'string', pattern: '^a' } } },
  handler() {
    return { isError: false, content: [{ type: 'text', text: 'unreachable — startup must already have failed' }] };
  },
};
BADSCHEMAEOF

BAD_SCHEMA_STDERR_FILE="$WORK_DIR/bad-schema-stderr.log"
set +e
BAD_SCHEMA_STDOUT="$(printf '' | env MCP_GITLAB_TOOLS_DIR="$BAD_SCHEMA_DIR" node "$SERVER" 2>"$BAD_SCHEMA_STDERR_FILE")"
BAD_SCHEMA_EXIT=$?
set -e
BAD_SCHEMA_STDERR="$(cat "$BAD_SCHEMA_STDERR_FILE")"

assert_eq "bad-schema: non-zero exit" "1" "$BAD_SCHEMA_EXIT"
assert_eq "bad-schema: stdout stays empty" "" "$BAD_SCHEMA_STDOUT"
assert_contains "bad-schema: stderr carries ERROR marker" "ERROR:" "$BAD_SCHEMA_STDERR"
assert_contains "bad-schema: stderr names the tool" "bad_schema_tool" "$BAD_SCHEMA_STDERR"
assert_contains "bad-schema: stderr names the construct" "pattern" "$BAD_SCHEMA_STDERR"

# =====================================================================
# 3 — through the REAL spawned server, with the REAL production schemas:
# the four concrete #304 instances, each refused by the central check alone
# (no GitLab client ever constructed — no stub HTTP server, no PAT file
# anywhere in this test), plus one genuinely valid call still reaching its
# handler.
# =====================================================================

PROD_HARNESS="$WORK_DIR/prod-harness.cjs"
cat > "$PROD_HARNESS" <<'PRODEOF'
'use strict';
const { spawnSync } = require('child_process');

const serverPath = process.argv[2];

const requests = [
  // 1: mr_create — "description" carries an unrecognized key (#304 item 1,
  //    composeMrDescription's own silent-drop gap).
  { jsonrpc: '2.0', id: 1, method: 'tools/call', params: {
    name: 'mr_create',
    arguments: {
      sourceBranch: 'task/1-x', targetBranch: 'master', title: 'Draft: t',
      description: { why: 'because', bogus: 1 },
    },
  } },
  // 2: mr_thread_create — "position" carries an unrecognized key (#304 item
  //    2, buildPosition's own silent-drop gap).
  { jsonrpc: '2.0', id: 2, method: 'tools/call', params: {
    name: 'mr_thread_create',
    arguments: { mrIid: 1, body: 'b', position: { newPath: 'a', newLine: 1, bogus: 1 } },
  } },
  // 3: report_append_dispatch — "entry.model" carries an unrecognized key
  //    (#304 item 3, policy.cjs's validateModel gap — the schema
  //    reconciliation this Task's own fix required). No "started"/"ended"
  //    here (#349): neither is part of this tool's inputSchema any more —
  //    this server stamps both itself, from its own clock — so including
  //    either would itself be flagged as an unknown key by this same
  //    generic validator, muddying what this case is actually proving.
  { jsonrpc: '2.0', id: 3, method: 'tools/call', params: {
    name: 'report_append_dispatch',
    arguments: {
      taskIid: 1,
      // agent_id/session_id (agent-core Task #551) are now REQUIRED by this
      // tool's own inputSchema too -- supplied here, valid, so this case's
      // own refusal still isolates entry.model's own unknown-key check
      // rather than being masked behind a "missing agent_id" refusal.
      entry: { role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'x', bogus: 1 }, agent_id: 'a', session_id: 's' },
    },
  } },
  // 4: work_item_create — "dependsOn[0]" carries an unrecognized key (#304
  //    item 4, the WORST of the four: policy.cjs's validateDependsOnEntry
  //    used to accept it silently and serializeDependsOn then persisted it
  //    raw into the tracker).
  { jsonrpc: '2.0', id: 4, method: 'tools/call', params: {
    name: 'work_item_create',
    arguments: {
      type: 'Task', title: 't', kind: 'chore', status: 'status::backlog',
      dependsOn: [{ link: 1, kind: 'task', bogus: 1 }],
      summary: 's', summaryLanguage: 'en', english: 'e',
    },
  } },
  // 6 (agent-core Task #551 rework r1): report_append_dispatch — entry omits
  //    BOTH "agent_id" and "session_id" AND carries the identical
  //    "entry.model.bogus" shape case 3 above proves is caught end to end.
  //    This is the ordering claim itself, proven rather than assumed:
  //    "agent_id"/"session_id" are ALSO listed in this tool's own
  //    inputSchema.entry.required, alongside role/kind/model — and
  //    schema-validate.cjs checks a schema's own "required" array's
  //    presence, key by key, BEFORE it ever descends into "properties" to
  //    check any one field's shape. The refusal below must therefore name
  //    the missing required field, never "entry.model.bogus" — the exact
  //    empirical finding that corrected this file's own sibling claim in
  //    tools/lib/report-schema.cjs's validateDispatchEntry ("REQUIRED AT TWO
  //    LAYERS"). A regression that made the required-array check stop
  //    short, or reordered it behind the property-shape walk, would flip
  //    this case to a false pass (frame.error naming "model.bogus" instead)
  //    — this is a mutation-proof case, not merely a happy-path one.
  { jsonrpc: '2.0', id: 6, method: 'tools/call', params: {
    name: 'report_append_dispatch',
    arguments: {
      taskIid: 1,
      entry: { role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'x', bogus: 1 } },
    },
  } },
  // 7: a genuinely valid call must still reach its handler with the check on.
  { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'health', arguments: { ok: true } } },
];

const input = requests.map((r) => JSON.stringify(r)).join('\n') + '\n';
// MCP_GITLAB_ROLE is required as of the per-role permission gate (#334) —
// "architect" is the one role with blanket access to every tool
// (FULL_ACCESS_ROLES), so it exercises none of the permission-narrowing
// this file has nothing to do with; this harness's own concern is schema
// validation, not who may call what.
const env = Object.assign({}, process.env, { MCP_GITLAB_ROLE: 'architect' });
const result = spawnSync(process.execPath, [serverPath], { input, encoding: 'utf8', env });

let failCount = 0;
function check(label, cond, detail) {
  console.log((cond ? 'PASS' : 'FAIL') + ' ' + label + (cond ? '' : ' -- ' + detail));
  if (!cond) failCount += 1;
}

check('subprocess-clean-exit', result.status === 0, 'exit ' + result.status + ', stderr: ' + result.stderr);
check('subprocess-no-stray-stderr', (result.stderr || '').length === 0, result.stderr);

const lines = result.stdout.split('\n').filter((l) => l.trim().length > 0);
const byId = new Map();
for (const line of lines) {
  let frame;
  try {
    frame = JSON.parse(line);
  } catch (e) {
    continue;
  }
  if (frame && Object.prototype.hasOwnProperty.call(frame, 'id')) byId.set(frame.id, frame);
}

function checkRefused(id, label, needles) {
  const frame = byId.get(id);
  check(label + '-is-transport-level-invalid-params', Boolean(frame && frame.error && frame.error.code === -32602), JSON.stringify(frame));
  check(label + '-never-reached-a-handler-result', Boolean(frame && !frame.result), JSON.stringify(frame));
  const msg = (frame && frame.error && frame.error.message) || '';
  for (const needle of needles) {
    check(label + '-message-contains-' + JSON.stringify(needle), msg.indexOf(needle) !== -1, msg);
  }
}

checkRefused(1, 'mr-create-description-unknown-key', ['mr_create', 'description.bogus']);
checkRefused(2, 'mr-thread-create-position-unknown-key', ['mr_thread_create', 'position.bogus']);
checkRefused(3, 'report-append-dispatch-model-unknown-key', ['report_append_dispatch', 'entry.model.bogus']);
checkRefused(4, 'work-item-create-depends-on-entry-unknown-key', ['work_item_create', 'dependsOn[0].bogus']);

// 6 (agent-core Task #551 rework r1): the required-field-presence check wins
// over the nested model.bogus shape check — proving the corrected ordering
// claim, not merely asserting "it refuses somehow".
checkRefused(6, 'report-append-dispatch-missing-agent-id-beats-model-unknown-key', ['report_append_dispatch', 'entry.agent_id']);
{
  const frame6 = byId.get(6);
  const msg6 = (frame6 && frame6.error && frame6.error.message) || '';
  check(
    'report-append-dispatch-missing-agent-id-beats-model-unknown-key-never-names-model-bogus',
    msg6.indexOf('model.bogus') === -1,
    msg6,
  );
}

const healthFrame = byId.get(7);
check('health-still-reaches-handler', Boolean(healthFrame && healthFrame.result && healthFrame.result.isError === false), JSON.stringify(healthFrame));

if (failCount > 0) process.exit(1);
console.log('PROD-HARNESS-ALL-PASS');
PRODEOF

set +e
PROD_OUTPUT="$(node "$PROD_HARNESS" "$SERVER" 2>&1)"
PROD_EXIT=$?
set -e
printf '%s\n' "$PROD_OUTPUT"
if [ "$PROD_EXIT" -ne 0 ]; then
  FAIL_COUNT=$((FAIL_COUNT + 1))
  FAILURES="$FAILURES
FAIL [prod-harness]: exited non-zero (see PASS/FAIL lines printed above)"
fi

if [ "$FAIL_COUNT" -gt 0 ]; then
  printf '%s\n' "$FAILURES"
  echo ""
  echo "ERROR: $FAIL_COUNT case(s) failed" >&2
  exit 1
fi

echo "OK: all mcp-gitlab-schema-validate.test.sh cases passed (self-check sweep + unsupported-construct refusals + startup failure + runtime keyword-by-keyword mutation-catching cases + the four #304 production-schema gaps closed end to end + report_append_dispatch's own required-field-presence-before-property-shape ordering proven directly (agent-core Task #551 rework r1) + a valid call still reaches its handler)"
