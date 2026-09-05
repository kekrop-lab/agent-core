#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for tooling/mcp-gitlab/tools/lib/report-schema-store.cjs's own
# loadSchemaFile() — specifically the `<!-- VENDORED from agent-core@vX.Y.Z
# ... -->` HTML-comment strip it must apply before JSON.parse (agent-core
# Task #488, rework round 1).
#
# WHY THIS EXISTS. `bootstrap.sh`'s header_for() stamps that exact comment
# onto every `.json` file it vendors (its own default case — no `.json`
# branch of its own), so a real consumer's copy of either shipped report
# schema, under `.claude/tooling/mcp-gitlab/schemas/`, is NOT parseable JSON
# as-is. report-schema-store.cjs is the ONE place either schema file is ever
# read from disk (this repository's own MCP server AND, since #488,
# tooling/report-schema-normalize.cjs both consume the schema object it
# vends, never their own private disk read) — so a missing strip there means
# EVERY real consumer's require() of this module throws at load time, before
# a single tool call or CLI argument is ever parsed. This repository's own
# `tooling/` copy carries no such header (it's the vendoring SOURCE, not a
# vendored copy), which is why that failure mode is invisible when running
# straight out of this checkout — the exact gap the Task #488 Reviewer round
# caught.
#
# Proves BOTH directions, against the REAL shipped schema content (never a
# hand-rolled mini schema): a fixture tree whose two schema files carry the
# vendored header line (the real-consumer shape) loads cleanly, and a
# fixture tree whose files do not (this repository's own working-tree shape)
# still loads cleanly too — the strip is a no-op, never a corruption, when
# there is nothing to strip.
#
# Self-contained: no token, no network, no GitLab API call. Two SCRATCH
# copies of report-schema-store.cjs + schema-validate.cjs + both schema
# files are built under WORK_DIR, laid out with the SAME relative shape
# report-schema-store.cjs's own `path.join(__dirname, '..', '..', ...)`
# calls expect (tools/lib/report-schema-store.cjs, ../../schema-validate.cjs,
# ../../schemas/*.json) — the module itself is never edited by this test,
# only the schema files it reads are varied.
#
# Picked up by the shared mcp-gitlab-test CI job via its
# tests/mcp-gitlab-*.test.sh glob — this file adds no CI job of its own and
# edits neither .gitlab-ci.yml nor .claude/project_params.md.
#
# Usage: sh tests/mcp-gitlab-report-schema-store.test.sh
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
MCP_DIR="$REPO_ROOT/tooling/mcp-gitlab"
STORE_SRC="$MCP_DIR/tools/lib/report-schema-store.cjs"
VALIDATE_SRC="$MCP_DIR/schema-validate.cjs"
BASE_SCHEMA_SRC="$MCP_DIR/schemas/kekrop-task-report-1.schema.json"
FINALIZED_SCHEMA_SRC="$MCP_DIR/schemas/kekrop-task-report-1-finalized.schema.json"

[ -f "$STORE_SRC" ] || { echo "ERROR: report-schema-store.cjs not found at $STORE_SRC" >&2; exit 1; }
[ -f "$VALIDATE_SRC" ] || { echo "ERROR: schema-validate.cjs not found at $VALIDATE_SRC" >&2; exit 1; }
[ -f "$BASE_SCHEMA_SRC" ] || { echo "ERROR: base report schema not found at $BASE_SCHEMA_SRC" >&2; exit 1; }
[ -f "$FINALIZED_SCHEMA_SRC" ] || { echo "ERROR: finalized report schema not found at $FINALIZED_SCHEMA_SRC" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-schema-store-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

# ---------------------------------------------------------------------------
# Fixture 1: NO vendored header — this repository's own working-tree shape.
# Plain copies, byte for byte.
# ---------------------------------------------------------------------------
NO_HEADER_ROOT="$WORK_DIR/no-header"
mkdir -p "$NO_HEADER_ROOT/tools/lib" "$NO_HEADER_ROOT/schemas"
cp "$STORE_SRC" "$NO_HEADER_ROOT/tools/lib/report-schema-store.cjs"
cp "$VALIDATE_SRC" "$NO_HEADER_ROOT/schema-validate.cjs"
cp "$BASE_SCHEMA_SRC" "$NO_HEADER_ROOT/schemas/kekrop-task-report-1.schema.json"
cp "$FINALIZED_SCHEMA_SRC" "$NO_HEADER_ROOT/schemas/kekrop-task-report-1-finalized.schema.json"

# ---------------------------------------------------------------------------
# Fixture 2: WITH the vendored header — the real-consumer shape, byte for
# byte the same line bootstrap.sh's header_for() default case stamps.
# ---------------------------------------------------------------------------
WITH_HEADER_ROOT="$WORK_DIR/with-header"
mkdir -p "$WITH_HEADER_ROOT/tools/lib" "$WITH_HEADER_ROOT/schemas"
cp "$STORE_SRC" "$WITH_HEADER_ROOT/tools/lib/report-schema-store.cjs"
cp "$VALIDATE_SRC" "$WITH_HEADER_ROOT/schema-validate.cjs"
VENDOR_HEADER='<!-- VENDORED from agent-core@v2.0.15 -- do not edit here; open a task in agent-core -->'
{
  printf '%s\n' "$VENDOR_HEADER"
  cat "$BASE_SCHEMA_SRC"
} > "$WITH_HEADER_ROOT/schemas/kekrop-task-report-1.schema.json"
{
  printf '%s\n' "$VENDOR_HEADER"
  cat "$FINALIZED_SCHEMA_SRC"
} > "$WITH_HEADER_ROOT/schemas/kekrop-task-report-1-finalized.schema.json"

RUNNER="$WORK_DIR/run.cjs"
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const NO_HEADER_STORE = process.env.NO_HEADER_STORE;
const WITH_HEADER_STORE = process.env.WITH_HEADER_STORE;

let failCount = 0;
const failures = [];
function fail(label, detail) {
  failCount += 1;
  failures.push('FAIL [' + label + ']: ' + detail);
}
function assertTrue(label, cond, detail) {
  if (!cond) fail(label, detail || 'assertion failed');
}

function loadAndCheck(label, storePath) {
  let mod;
  try {
    // Fresh require every time -- these are two DIFFERENT files on disk
    // (different paths), so Node's own require() cache never conflates them.
    mod = require(storePath);
  } catch (e) {
    fail(label, 'require() threw: ' + (e && e.stack ? e.stack : e));
    return;
  }
  assertTrue(label + ': BASE_SCHEMA loaded', mod.BASE_SCHEMA && typeof mod.BASE_SCHEMA === 'object');
  assertTrue(
    label + ': BASE_SCHEMA $id is the real report schema id',
    mod.BASE_SCHEMA && mod.BASE_SCHEMA['$id'] === 'kekrop-task-report/1',
    'got $id=' + JSON.stringify(mod.BASE_SCHEMA && mod.BASE_SCHEMA['$id']),
  );
  assertTrue(label + ': FINALIZED_SCHEMA loaded', mod.FINALIZED_SCHEMA && typeof mod.FINALIZED_SCHEMA === 'object');
  assertTrue(
    label + ': FINALIZED_SCHEMA $id is the real finalized-profile id',
    mod.FINALIZED_SCHEMA && mod.FINALIZED_SCHEMA['$id'] === 'kekrop-task-report/1-finalized',
    'got $id=' + JSON.stringify(mod.FINALIZED_SCHEMA && mod.FINALIZED_SCHEMA['$id']),
  );
  // A real value, not just shape, actually validates against the loaded
  // schema -- proves the stripped/parsed object is genuinely USABLE, not
  // merely non-throwing.
  try {
    const ok = mod.validateReportDocument({
      schema: 'kekrop-task-report/1',
      draft: true,
      task: 1,
      issue: null,
      branch: 'task/1-x',
      mr: null,
      dispatches: [],
    });
    assertTrue(label + ': a shape-valid minimal draft report validates', ok.ok === true, JSON.stringify(ok));
  } catch (e) {
    fail(label + ': validateReportDocument threw', e && e.stack ? e.stack : e);
  }
}

// The real regression: a consumer's vendored copy (header present on both
// schema files) must load and validate exactly like the un-vendored source.
loadAndCheck('with-header', WITH_HEADER_STORE);
// The non-regression: this repository's own working-tree shape (no header
// at all) must keep working -- the strip is a no-op when there is nothing
// to strip, never lossy.
loadAndCheck('no-header', NO_HEADER_STORE);

if (failCount > 0) {
  process.stderr.write(failures.join('\n') + '\n');
  process.stderr.write('\nERROR: ' + failCount + ' case(s) failed\n');
  process.exit(1);
}
console.log('OK: report-schema-store.cjs strips the vendored header before JSON.parse (both with and without it present)');
NODE_EOF

node --check "$RUNNER" || {
  echo "ERROR: the generated test runner is not valid JavaScript" >&2
  exit 1
}

NO_HEADER_STORE="$NO_HEADER_ROOT/tools/lib/report-schema-store.cjs" \
  WITH_HEADER_STORE="$WITH_HEADER_ROOT/tools/lib/report-schema-store.cjs" \
  node "$RUNNER" &&
  echo "OK: mcp-gitlab-report-schema-store: all cases passed"
