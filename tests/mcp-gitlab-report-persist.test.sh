#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-SCHEMA-3 - every report write is validated before it is rendered or stored
# ---------------------------------------------------------------------------
# Oracle for REP-SCHEMA-3 (docs/report/schema.md): every report write is
# validated against the base schema before it is rendered or stored, through
# ONE chokepoint, `persistReport` in tooling/mcp-gitlab/tools/lib/
# report-persist.cjs.
#
# Cases:
#   1. A schema-conforming draft is rendered and written: a create (no note
#      id) POSTs, an update (note id) PUTs, and the result is {ok: true}.
#   2. A non-conforming document (a bare-string dispatch model, an unknown
#      top-level key) is refused with a named rule and NOTHING reaches the
#      client — no POST, no PUT, no GET.
#   3. A finalized document missing a key the finalized profile requires is
#      refused the same way, nothing written (the same document is accepted
#      while it is still a draft).
#   4. Structural: each of the eight report write tools (report_open,
#      report_append_dispatch, report_patch_dispatch, report_finalize,
#      report_correct_mined_fields, report_correct_authored_text,
#      report_correct_dispatch_entry, report_correct_branch) reaches the note
#      store only through persistReport — its source calls persistReport and
#      never calls createNote/updateNote itself.
#
# Deliberately at the repository ROOT, outside every vendored layer; picked up
# by the shared tests-core CI job's tests/mcp-gitlab-*.test.sh glob.
# Self-contained: an in-process fake client, no network, no token.
#
# Usage: sh tests/mcp-gitlab-report-persist.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case and exits non-zero.
# ---------------------------------------------------------------------------
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TOOLS_DIR="$REPO_ROOT/tooling/mcp-gitlab/tools"

[ -d "$TOOLS_DIR" ] || { echo "ERROR: tools directory not found at $TOOLS_DIR" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/mcp-gitlab-report-persist-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Single-quoted heredoc: the shell expands nothing in the Node source below.
cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const fs = require('fs');
const path = require('path');

const toolsDir = process.env.TOOLS_DIR;
const { persistReport } = require(path.join(toolsDir, 'lib', 'report-persist.cjs'));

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

// A fake client that records every request and answers the way GitLab does
// for a note write: POST -> the created note, GET -> the stored body, PUT ->
// the updated note.
function makeClient() {
  const calls = [];
  let stored = '';
  return {
    calls,
    async rest(opts) {
      calls.push(opts.method);
      if (opts.method === 'POST') {
        stored = opts.body.body;
        return { statusCode: 201, json: { id: 77, body: stored }, text: '' };
      }
      if (opts.method === 'PUT') {
        stored = opts.body.body;
        const json = { id: 77, body: stored };
        if (opts.verify && opts.verify.refetch) calls.push('GET');
        return { statusCode: 200, json, text: '' };
      }
      return { statusCode: 200, json: { id: 77, body: stored }, text: '' };
    },
  };
}

function draft() {
  return {
    schema: 'kekrop-task-report/1',
    task: 5,
    issue: null,
    branch: 'task/5-x',
    mr: null,
    route: null,
    timing: null,
    dispatches: [],
    review: null,
    qa: null,
    pipelines: null,
    code: null,
    draft: true,
  };
}

(async () => {
  // Case 1: a conforming draft is written, create vs update by note id.
  {
    const client = makeClient();
    const created = await persistReport(client, 1, 5, null, draft());
    assertTrue('conforming-create-ok', created.ok === true, JSON.stringify(created));
    assertEq('conforming-create-posts-once', client.calls.filter((m) => m === 'POST').length, 1);
    const client2 = makeClient();
    const updated = await persistReport(client2, 1, 5, 77, draft());
    assertTrue('conforming-update-ok', updated.ok === true, JSON.stringify(updated));
    assertEq('conforming-update-puts-once', client2.calls.filter((m) => m === 'PUT').length, 1);
    assertEq('conforming-update-never-posts', client2.calls.filter((m) => m === 'POST').length, 0);
  }

  // Case 2: a non-conforming document is refused and nothing is written.
  {
    const legacyModel = draft();
    legacyModel.dispatches = [{ seq: 1, role: 'coder', kind: 'initial', model: 'sonnet' }];
    const stray = draft();
    stray.notInTheSchema = true;
    for (const [label, doc] of [['bare-string-model', legacyModel], ['unknown-top-level-key', stray]]) {
      for (const noteId of [null, 77]) {
        const client = makeClient();
        const res = await persistReport(client, 1, 5, noteId, doc);
        assertTrue('refused-' + label + '-' + (noteId ? 'update' : 'create'), res.ok === false && typeof res.rule === 'string' && res.rule.length > 0, JSON.stringify(res));
        assertEq('refused-' + label + '-' + (noteId ? 'update' : 'create') + '-no-request-reached-client', client.calls.length, 0);
      }
    }
  }

  // Case 3: a finalized document lacking a required field is refused too.
  {
    // The same document without a "qa" key passes while it is a draft: only
    // the finalized profile requires every mined key to be present.
    const missingQaDraft = draft();
    delete missingQaDraft.qa;
    const draftClient = makeClient();
    const draftRes = await persistReport(draftClient, 1, 5, 77, missingQaDraft);
    assertTrue('draft-without-qa-key-accepted', draftRes.ok === true, JSON.stringify(draftRes));
    const finalized = draft();
    finalized.draft = false;
    delete finalized.qa;
    const client = makeClient();
    const res = await persistReport(client, 1, 5, 77, finalized);
    assertTrue('finalized-profile-refused', res.ok === false, JSON.stringify(res));
    assertEq('finalized-profile-refused-nothing-written', client.calls.length, 0);
  }

  // Case 4: the eight write tools reach the note store only via persistReport.
  for (const file of [
    'report-open.cjs',
    'report-append-dispatch.cjs',
    'report-patch-dispatch.cjs',
    'report-finalize.cjs',
    'report-correct-mined-fields.cjs',
    'report-correct-authored-text.cjs',
    'report-correct-dispatch-entry.cjs',
    'report-correct-branch.cjs',
  ]) {
    const src = fs.readFileSync(path.join(toolsDir, file), 'utf8');
    // Strip comments so prose naming createNote cannot mask a real call.
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assertTrue('chokepoint-' + file + '-calls-persistReport', /\bpersistReport\(/.test(code), 'no persistReport( call in ' + file);
    assertTrue('chokepoint-' + file + '-no-direct-createNote', !/\bcreateNote\(/.test(code), file + ' calls createNote( directly');
    assertTrue('chokepoint-' + file + '-no-direct-updateNote', !/\bupdateNote\(/.test(code), file + ' calls updateNote( directly');
  }

  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stdout.write('FAIL: ' + failCount + ' case(s) failed\n');
    process.exit(1);
  }
  caseGuard.reached();
  process.stdout.write('OK: report-persist chokepoint: all cases passed\n');
})().catch((err) => {
  process.stderr.write('UNEXPECTED ERROR: ' + (err && err.stack ? err.stack : err) + '\n');
  process.exit(1);
});
NODE_EOF

TOOLS_DIR="$TOOLS_DIR" node "$RUNNER"
