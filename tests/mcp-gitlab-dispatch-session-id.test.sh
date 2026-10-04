#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-DISP-5 - agent_id stays required while session_id is not (scenario 4)
#   REP-DISP-6 - session_id is derived by the server, a caller value ignored, null plus a marker when unavailable
# ---------------------------------------------------------------------------
# Oracle for the MCP server's own server-derived dispatch `session_id`
# (agent-core Task #613): `tooling/mcp-gitlab/tools/lib/session-id.cjs`'s
# `deriveSessionId()`, and its consequences on `tools/lib/report-schema.cjs`'s
# `validateDispatchEntry`/`buildDispatchEntry` and `tools/lib/round-
# boundary.cjs`'s shared `DISPATCH_DECLARATION_SCHEMA` (spliced into
# `status_transition`/`handoff_accept`) plus `report-append-dispatch.cjs`'s
# own transport-layer `inputSchema`. Deliberately at the repository ROOT,
# outside every vendored layer (core/, tooling/, stack/*) — nothing here is
# added to .claude/instructions.yml and the drift manifest does not grow.
# Runs against the WORKING TREE copy of tooling/mcp-gitlab/, never a
# vendored one.
#
# WHY TWO SEPARATE `node` PROCESSES, EACH WITH AN EXPLICITLY CONTROLLED
# ENVIRONMENT, RATHER THAN ONE IN-PROCESS RUN (TOOL-HOOKRT-6; this
# Task's own dispatch note 2 — "invoke the handler/validation code as a
# subprocess with a controlled environment, table-driven"): `deriveSessionId()`
# reads `process.env.CLAUDE_CODE_SESSION_ID` once, exactly the way the real
# MCP server process does — proving the "env var present" case and the "env
# var genuinely absent" case side by side in one Node process would mean
# mutating `process.env` mid-run, never actually exercising the module the
# way a real, freshly-started server process does. Each invocation below
# instead runs a fresh `node` child with its OWN explicit environment (this
# shell's own env, with `CLAUDE_CODE_SESSION_ID` either set to a fixed
# fixture UUID or genuinely deleted via `env -u`, never merely blanked to
# empty — a shell-level trap this repository has already documented
# elsewhere for a different env var, tests/mcp-gitlab-project-config.test.sh)
# and reads back that child's own printed result — never a mock, never a
# stand-in for the actual source file.
#
# THIS FILE NEVER CALLS THE MCP TRANSPORT (server.cjs) OR ANY OF ITS
# tools/*.cjs FILES END-TO-END. It requires the exact library/tool modules
# under test directly, the same "invoke the handler/validation code…
# directly" discipline this Task's own dispatch note 2 names, and the same
# reason tests/*-guard.test.sh already uses it: a change to these modules is
# proven by running THEM, not by trusting a live MCP server process that
# would still be running the OLD, pre-change code (`require()`-caching,
# TOOL-HOOKRT-6) even after this file lands.
#
# Picked up by the shared mcp-gitlab-test CI job's own
# `for t in tests/mcp-gitlab-*.test.sh` loop (.gitlab-ci.yml) — this file's
# own name matches that glob, so it runs on the next MR pipeline with NO
# `.gitlab-ci.yml` edit and no new entry in
# scripts/registry/ci-job-facts.json: that shared job's own script text is unchanged
# (still the same fixed for-loop), so `scripts/check-ci-params-drift.cjs`
# has nothing new to compare against (`.claude/skills/coder/
# project_patterns.md`'s own "Wiring a new test file into CI" convention —
# the glob is the general rule for a file shaped exactly like this one;
# only a NON-`mcp-gitlab-*`-named file ever needs its own explicit job).
#
# Scenarios (per this Task's own "Done when" 2/3/4/5/6):
#   1. `CLAUDE_CODE_SESSION_ID` present, non-empty, in the child's own
#      process environment: `deriveSessionId()` returns that exact value,
#      with a `null` warning.
#   2. `validateDispatchEntry` no longer requires "session_id" at all: an
#      otherwise-valid entry omitting it passes, and a harness-shaped
#      "session_01..." literal on the same entry passes too — accepted, not
#      merely tolerated (never refused for it either way).
#   3. `buildDispatchEntry` ignores whatever "session_id" the caller
#      supplied — proven twice in the SAME environment: an entry with no
#      "session_id" at all, and a second entry carrying a harness-shaped
#      "session_01..." literal (the exact #612-measured shape), BOTH persist
#      the identical env-derived UUID, never the caller's own literal.
#   4. The two transport-layer schemas that both splice in this shared
#      dispatch-entry shape — `report_append_dispatch`'s own
#      `inputSchema.entry`, and `round-boundary.cjs`'s
#      `DISPATCH_DECLARATION_SCHEMA` (status_transition/handoff_accept) —
#      both drop "session_id" from their own "required" array while keeping
#      it as an accepted property, and both keep "agent_id" required: static
#      checks against the exported schema objects themselves, no environment
#      dependency.
#   5. `CLAUDE_CODE_SESSION_ID` genuinely UNSET (deleted from the child's own
#      environment, never merely blanked): `deriveSessionId()` returns
#      `sessionId: null` plus a non-empty, named warning naming the variable
#      — never an invented value, never a refusal.
#   6. In that SAME unset-environment case: `buildDispatchEntry` persists
#      "session_id": null (never invents one), and `validateDispatchEntry`
#      still succeeds — the append itself is never refused over an
#      unavailable identifier.
#
# Usage: sh tests/mcp-gitlab-dispatch-session-id.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (tagged by which of the two child environments it ran under) and
# exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file started
# running, before anything else — see tests/lib/mark-ran.sh for what this
# writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
LIB_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools/lib"
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -f "$LIB_DIR/session-id.cjs" ] || { echo "ERROR: session-id.cjs not found at $LIB_DIR" >&2; exit 1; }
[ -f "$LIB_DIR/report-schema.cjs" ] || { echo "ERROR: report-schema.cjs not found at $LIB_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-dispatch-session-id-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell performs NO expansion on this Node source
# (the python-c-backtick hint's "a python -c inside double quotes eats backtick
# syntax" trap, sidestepped the same way every sibling mcp-gitlab-*.test.sh
# runner already is).
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const path = require('path');

const repoRoot = process.env.REPO_ROOT;
const mode = process.env.SESSION_ID_MODE; // 'present' | 'absent'
const libDir = path.join(repoRoot, 'tooling', 'mcp-gitlab', 'tools', 'lib');
const toolsDir = path.join(repoRoot, 'tooling', 'mcp-gitlab', 'tools');

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}
function assertEq(label, actual, expected) {
  if (actual !== expected) fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}

const { deriveSessionId } = require(path.join(libDir, 'session-id.cjs'));
const { validateDispatchEntry, buildDispatchEntry } = require(path.join(libDir, 'report-schema.cjs'));

const HARNESS_SHAPED_SESSION_ID = 'session_01TWXnE6dPxp94PNcyh4Pegt'; // #612's own measured shape

if (mode === 'present') {
  const FIXTURE_UUID = '0acc57e9-dda3-42c1-a5fa-939deb541be5';
  assertEq('fixture-env-var-actually-set', process.env.CLAUDE_CODE_SESSION_ID, FIXTURE_UUID);

  // ---- Case 1
  const derived = deriveSessionId();
  assertEq('derive-present-session-id', derived.sessionId, FIXTURE_UUID);
  assertEq('derive-present-warning-null', derived.warning, null);

  // ---- Case 2
  const noSessionEntry = { role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'agent-x' };
  const noSessionResult = validateDispatchEntry(noSessionEntry);
  assertTrue('validate-no-session-id-ok', noSessionResult.ok === true, JSON.stringify(noSessionResult));

  const harnessEntry = Object.assign({}, noSessionEntry, { session_id: HARNESS_SHAPED_SESSION_ID });
  const harnessResult = validateDispatchEntry(harnessEntry);
  assertTrue('validate-harness-session-id-ok', harnessResult.ok === true, JSON.stringify(harnessResult));

  // ---- Case 3
  const builtNoSession = buildDispatchEntry(1, noSessionEntry);
  assertEq('build-no-session-id-derives-env-value', builtNoSession.session_id, FIXTURE_UUID);

  const builtHarness = buildDispatchEntry(2, harnessEntry);
  assertEq('build-harness-session-id-ignored-derives-env-value', builtHarness.session_id, FIXTURE_UUID);
  assertTrue(
    'build-harness-session-id-not-the-callers-literal',
    builtHarness.session_id !== HARNESS_SHAPED_SESSION_ID,
    JSON.stringify(builtHarness),
  );
  // Every OTHER field still round-trips untouched — proves buildDispatchEntry
  // did not silently drop or mangle anything else while ignoring session_id.
  assertEq('build-harness-agent-id-untouched', builtHarness.agent_id, 'agent-x');
  assertEq('build-harness-role-untouched', builtHarness.role, 'coder');

  // ---- Case 4 (no environment dependency — checked here too since this
  // mode already sets up the require()s; a static object read, not a second
  // env-var scenario)
  const roundBoundary = require(path.join(libDir, 'round-boundary.cjs'));
  assertTrue(
    'round-boundary-schema-session-id-not-required',
    !roundBoundary.DISPATCH_DECLARATION_SCHEMA.required.includes('session_id'),
    JSON.stringify(roundBoundary.DISPATCH_DECLARATION_SCHEMA.required),
  );
  assertTrue(
    'round-boundary-schema-session-id-still-accepted',
    Object.prototype.hasOwnProperty.call(roundBoundary.DISPATCH_DECLARATION_SCHEMA.properties, 'session_id'),
    JSON.stringify(Object.keys(roundBoundary.DISPATCH_DECLARATION_SCHEMA.properties)),
  );
  assertTrue(
    'round-boundary-schema-agent-id-still-required',
    roundBoundary.DISPATCH_DECLARATION_SCHEMA.required.includes('agent_id'),
    JSON.stringify(roundBoundary.DISPATCH_DECLARATION_SCHEMA.required),
  );

  const reportAppendDispatch = require(path.join(toolsDir, 'report-append-dispatch.cjs'));
  const entrySchema = reportAppendDispatch.inputSchema.properties.entry;
  assertTrue(
    'append-dispatch-schema-session-id-not-required',
    !entrySchema.required.includes('session_id'),
    JSON.stringify(entrySchema.required),
  );
  assertTrue(
    'append-dispatch-schema-session-id-still-accepted',
    Object.prototype.hasOwnProperty.call(entrySchema.properties, 'session_id'),
    JSON.stringify(Object.keys(entrySchema.properties)),
  );
  assertTrue(
    'append-dispatch-schema-agent-id-still-required',
    entrySchema.required.includes('agent_id'),
    JSON.stringify(entrySchema.required),
  );
} else if (mode === 'absent') {
  assertEq('fixture-env-var-actually-unset', process.env.CLAUDE_CODE_SESSION_ID, undefined);

  // ---- Case 5
  const derived = deriveSessionId();
  assertEq('derive-absent-session-id-null', derived.sessionId, null);
  assertTrue(
    'derive-absent-warning-named',
    typeof derived.warning === 'string' && derived.warning.length > 0 && derived.warning.includes('CLAUDE_CODE_SESSION_ID'),
    JSON.stringify(derived),
  );

  // ---- Case 6
  const entry = { role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' }, agent_id: 'agent-x' };
  const built = buildDispatchEntry(1, entry);
  assertEq('build-session-id-null-when-env-absent', built.session_id, null);

  const validated = validateDispatchEntry(entry);
  assertTrue('validate-still-ok-when-env-absent', validated.ok === true, JSON.stringify(validated));

  // A caller-supplied harness-shaped value is STILL ignored even when the
  // environment itself has nothing to derive — the persisted value is null,
  // never a fallback to what the caller typed.
  const harnessEntry = Object.assign({}, entry, { session_id: HARNESS_SHAPED_SESSION_ID });
  const builtHarness = buildDispatchEntry(2, harnessEntry);
  assertEq('build-harness-session-id-still-null-when-env-absent', builtHarness.session_id, null);
} else {
  throw new Error('unrecognized SESSION_ID_MODE: ' + JSON.stringify(mode));
}

if (failCount > 0) {
  for (const f of failures) console.log(f);
  console.log('FAIL: ' + failCount + ' case(s) failed in mode=' + mode);
  process.exitCode = 1;
} else {
  console.log('OK-MODE: mode=' + mode + ' — all cases passed');
}
NODE_EOF

PRESENT_STATUS=0
CLAUDE_CODE_SESSION_ID="0acc57e9-dda3-42c1-a5fa-939deb541be5" REPO_ROOT="$REPO_ROOT" SESSION_ID_MODE=present \
  node "$RUNNER" > "$WORK_DIR/present.out" 2>&1 || PRESENT_STATUS=$?
cat "$WORK_DIR/present.out"

# `env -u` genuinely DELETES the variable from the child's own environment —
# never merely sets it to an empty string, which `deriveSessionId()`'s own
# ".trim().length > 0" check would treat identically to unset anyway, but a
# genuinely deleted variable is the more honest reproduction of the real
# "this process never had it" case (tests/mcp-gitlab-project-config.test.sh
# already establishes `env -u` as this repository's own precedent for this
# exact shape of case).
ABSENT_STATUS=0
env -u CLAUDE_CODE_SESSION_ID REPO_ROOT="$REPO_ROOT" SESSION_ID_MODE=absent \
  node "$RUNNER" > "$WORK_DIR/absent.out" 2>&1 || ABSENT_STATUS=$?
cat "$WORK_DIR/absent.out"

if [ "$PRESENT_STATUS" -ne 0 ] || [ "$ABSENT_STATUS" -ne 0 ]; then
  echo "ERROR: $(( ( PRESENT_STATUS != 0 ? 1 : 0 ) + ( ABSENT_STATUS != 0 ? 1 : 0 ) )) mode(s) failed (present=$PRESENT_STATUS, absent=$ABSENT_STATUS)" >&2
  exit 1
fi

echo "OK: dispatch session_id is server-derived, never caller input (deriveSessionId + buildDispatchEntry + validateDispatchEntry + the two transport-layer schemas), covering both an available and a genuinely unavailable CLAUDE_CODE_SESSION_ID"
