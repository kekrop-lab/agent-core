#!/bin/sh
# ---------------------------------------------------------------------------
# Oracle for Task #868: a kekrop-* JSON fence in a note body with CRLF line
# endings (a note edited in the GitLab UI on Windows) must be read exactly like
# its LF twin. Covers both copies of the park reader (tooling/mcp-gitlab/tools/
# lib/park-schema.cjs extractPark/findParkFence and tooling/hooks/parked-tasks.cjs
# extractPark), in the new <details> shape and the old bare-fence shape, and the
# report reader (report-schema.cjs extractReport).
#
# Lives at the repository ROOT outside every vendored layer, runs against the
# WORKING TREE copies, picked up by the core CI test group
# (scripts/ci-test-groups/core.list). Needs node on PATH.
#
# Docs facts this file checks, named by ID:
#   MCPT-26 (park note shapes read by the park tools)
#   TOOL-HOOKS-18 (the parked-tasks hook classifies by the same park reading)
#
# Usage: sh tests/park-fence-crlf.test.sh
# Exit: 0 and a single OK line on a clean run; non-zero with FAIL lines otherwise.
# ---------------------------------------------------------------------------

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
set -eu

REPO_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)"
export REPO_ROOT

node - <<'NODE'
'use strict';
const assert = require('assert');
const path = require('path');
const root = process.env.REPO_ROOT;
const park = require(path.join(root, 'tooling/mcp-gitlab/tools/lib/park-schema.cjs'));
const hook = require(path.join(root, 'tooling/hooks/parked-tasks.cjs'));
const report = require(path.join(root, 'tooling/mcp-gitlab/tools/lib/report-schema.cjs'));

const toCrlf = (s) => s.replace(/\n/g, '\r\n');
const failures = [];
function check(name, fn) {
  try { fn(); } catch (e) { failures.push(`FAIL [${name}]: ${e.message}`); }
}

const q = { schema: 'kekrop-task-park/1', kind: 'question', task: 7, role: 'coder', stage: 'status::impl', asked: 't', text: 'which?' };
const shapes = {
  'new shape question': park.renderQuestion({ taskIid: 7, role: 'coder', stage: 'status::impl', text: 'which?', asked: 't', language: 'en' }),
  'new shape answer': park.renderAnswer({ taskIid: 7, text: 'this one', answered: 't', language: 'en' }),
  'old shape question': 'Parked — question from coder.\n\n```json\n' + JSON.stringify(q) + '\n```',
};

for (const [name, lf] of Object.entries(shapes)) {
  const crlf = toCrlf(lf);
  const want = park.extractPark(lf);
  check(`${name}: LF sanity`, () => assert.ok(want && want.schema === 'kekrop-task-park/1'));
  check(`${name}: park-schema CRLF == LF`, () => assert.deepStrictEqual(park.extractPark(crlf), want));
  check(`${name}: findParkFence CRLF finds it`, () => assert.ok(park.findParkFence(crlf)));
  check(`${name}: hook CRLF == LF`, () => assert.deepStrictEqual(hook.extractPark(crlf), hook.extractPark(lf)));
  check(`${name}: hook CRLF non-null`, () => assert.ok(hook.extractPark(crlf)));
}

const rep = { schema: 'kekrop-task-report/1', task: 7 };
const repLf = 'Report\n\n```json\n' + JSON.stringify(rep) + '\n```';
check('report: LF sanity', () => assert.deepStrictEqual(report.extractReport(repLf), rep));
check('report: CRLF == LF', () => assert.deepStrictEqual(report.extractReport(toCrlf(repLf)), rep));

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('OK: park-fence-crlf (park-schema, hook and report readers accept CRLF fences)');
NODE
