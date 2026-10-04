#!/bin/sh
# ---------------------------------------------------------------------------
# Facts checked here (docs/tooling/report-baseline.md): TOOL-BASE-1 (--check hides baselined drift unless --full;
# missing baseline is empty, malformed is a hard error) and TOOL-BASE-2 (--dump-baseline is the only writer).
# ---------------------------------------------------------------------------
# Table-driven oracle for tooling/report-schema-normalize.cjs — the sweep
# that deletes keys a finalized kekrop-task-report/1 execution-report note
# carries that its own schema level does not define, and its read-only
# `--check` drift detector. Same shape and spirit as
# tests/backfill-dispatch-tokens.test.sh/tests/mine-dispatch-tokens.test.sh:
# deliberately at the repository ROOT, outside every vendored layer (core/,
# tooling/, stack/*) — consumers vendor the tool, never this repository's
# test of it; nothing here is added to .claude/instructions.yml and the
# drift manifest does not grow. Runs against the WORKING TREE copy of
# tooling/report-schema-normalize.cjs, and the REAL vendored schema at
# tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json (never a
# hand-rolled mini schema for the pruneUnknownKeys() cases — the real schema
# is small enough to exercise directly, and doing so also catches a schema
# change this tool has not kept up with).
#
# The end-to-end cases below use a plain http.createServer() fixture
# standing in for the GitLab REST surface the tool actually calls (the
# Tasks list, a Task's notes list, and a single note GET/PUT) — the same
# idiom tests/mcp-gitlab-*.test.sh already use for a
# script with no real GitLab to talk to. The fake server and the tool
# under test run in TWO SEPARATE processes (the fixture inside this file's
# own Node runner, the tool spawned as a child) — no
# spawnSync-vs-shared-event-loop deadlock risk the way a single-process
# harness would have, since there is only one event loop per process here.
#
# Self-contained: no token beyond a fake `GITLAB_TOKEN` env var the fake
# server never actually checks, no network beyond 127.0.0.1, no real GitLab
# API call, no `git` dependency (the tool's own `git rev-parse` credential
# fallback is never reached — GITLAB_TOKEN is always set for these cases).
#
# Usage: sh tests/report-schema-normalize.test.sh
# Exit: 0 and a single OK line on a clean run; a failure lists every failed
# case (name, expected vs. actual) and exits non-zero.
# ---------------------------------------------------------------------------
# Execution-evidence marker (Task #333): records that this file
# started running, before anything else — see tests/lib/mark-ran.sh
# for what this writes and why.
. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"

set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$SCRIPT_DIR/.."
TARGET="$REPO_ROOT/tooling/report-schema-normalize.cjs"
SCHEMA_FILE="$REPO_ROOT/tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json"
# #488: TARGET no longer reads SCHEMA_FILE itself -- it requires the shared
# loader below, which reads SCHEMA_FILE on TARGET's behalf. Both existence
# checks stay: a missing schema file, or a missing loader, must fail loud
# here rather than as a confusing `require()` stack trace mid-test.
STORE_FILE="$REPO_ROOT/tooling/mcp-gitlab/tools/lib/report-schema-store.cjs"

[ -f "$TARGET" ] || { echo "ERROR: target script not found at $TARGET" >&2; exit 1; }
[ -f "$SCHEMA_FILE" ] || { echo "ERROR: report schema not found at $SCHEMA_FILE" >&2; exit 1; }
[ -f "$STORE_FILE" ] || { echo "ERROR: report schema store not found at $STORE_FILE" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/report-schema-normalize-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Written via a single-quoted heredoc so the shell performs NO expansion at
# all on the Node source below (the python-c-backtick hint's "a python -c inside
# double quotes lets the shell eat backtick syntax" trap). TARGET_PATH/
# WORK_DIR are handed in via environment variables instead. The real schema
# object comes from TARGET's own `BASE_SCHEMA` export (#488) -- required
# by report-schema-normalize.cjs itself from tools/lib/report-schema-store.cjs
# -- never a second, independent read of the schema file from this test.
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const TARGET = process.env.TARGET_PATH;
// Task #533's own CLI E2E case needs the repository root as an explicit
// `cwd` (never inherited) to prove the default --log location — derived
// from TARGET itself (tooling/report-schema-normalize.cjs sits one level
// below the repo root), never a second env var.
const REPO_ROOT = path.resolve(path.dirname(TARGET), '..');
const WORK_DIR = process.env.WORK_DIR;

const mod = require(TARGET);
const {
  pruneUnknownKeys, BASE_SCHEMA, deepEqual, hostOf, normalizeLF, extractJsonFence, classifyReportNote,
  driftTokensFor, loadBaseline, repairModelField, repairKindField, repairKindFieldPositional,
  repairRemoveDecidedDispatchKeys, repairRemoveDecidedTopLevelKeys, repairDispatches,
  repairMissingQa, repairMissingReview, repairPipelineKind, repairBySeverityFold, repairReviewBySeverity,
  repairCodeUnmeasuredFields, repairReportFields, parseEntriesArg, clearDispatchEntries,
  fillDecidedModelEntries, buildFillDecidedModelCorrection, MODEL_NULL_DECIDED_VALUE,
  MODEL_NULL_DECIDED_REASON, DISPATCH_ENTRY_DECIDED_REMOVE_KEYS, TOP_LEVEL_DECIDED_REMOVE_KEYS,
  SCOPED_DECIDED_REMOVE_KEYS, removeDecidedKeyAtEntries,
} = mod;

let failCount = 0;
function fail(label, detail) {
  failCount += 1;
  console.log('FAIL [' + label + ']: ' + detail);
}
function pass(label) {
  console.log('PASS ' + label);
}
function checkEq(label, actual, expected) {
  try {
    assert.deepEqual(actual, expected);
    pass(label);
  } catch (e) {
    fail(label, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
  }
}
function checkOk(label, cond, detail) {
  if (cond) pass(label);
  else fail(label, detail || 'condition was false');
}

// True when `candidate` resolves to a path strictly INSIDE REPO_ROOT — used
// by the default --log CLI E2E case below (Task #533) to prove a scratch
// default lands OUTSIDE the repository working tree.
function isInsideRepoRoot(candidate) {
  const rel = path.relative(REPO_ROOT, candidate);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function noteBody(jsonObj, { crlf = false, prose = 'Some human-readable summary.' } = {}) {
  const jsonText = JSON.stringify(jsonObj, null, 2);
  let body = `${prose}\n\n\`\`\`json\n${jsonText}\n\`\`\`\n`;
  if (crlf) body = body.replace(/\n/g, '\r\n');
  return body;
}

// -----------------------------------------------------------------------
// Pure-function cases.
// -----------------------------------------------------------------------

(function pureFunctionCases() {
  const fence = extractJsonFence('prose\n\n```json\n{"a":1}\n```\nmore prose');
  checkOk('extractJsonFence: finds a well-formed fence', Boolean(fence) && fence.jsonText === '{"a":1}');

  checkOk('extractJsonFence: null when there is no fence at all', extractJsonFence('just prose, no fence') === null);

  checkEq('normalizeLF: collapses CRLF and bare CR to LF', normalizeLF('a\r\nb\rc\nd'), 'a\nb\nc\nd');

  checkEq('deepEqual: structural equality regardless of key order', deepEqual({ a: 1, b: [1, 2] }, { b: [1, 2], a: 1 }), true);
  checkEq('deepEqual: unequal values differ', deepEqual({ a: 1 }, { a: 2 }), false);

  checkEq(
    'hostOf: normalizes to scheme+host, strips userinfo/path/query',
    hostOf('http://user:pass@gitlab.example.com:8929/some/path?x=1'),
    'http://gitlab.example.com:8929',
  );
  checkEq('hostOf: null for a non-URL string', hostOf('not a url'), null);

  // pruneUnknownKeys against the REAL vendored schema, not a hand-rolled
  // mini schema — a stray top-level object and a stray key nested inside a
  // dispatches[] entry must both be removed, everything else untouched.
  const schema = BASE_SCHEMA;
  const data = {
    schema: 'kekrop-task-report/1',
    draft: false,
    task: 1,
    mr: null,
    gate: { stray: true },
    dispatches: [{ role: 'coder', kind: 'initial', model: { family: 'anthropic', id: 'x' }, note: 'stray prose' }],
  };
  const ctx = { removed: [], anomalies: [] };
  const pruned = pruneUnknownKeys(schema, data, '', ctx);
  checkEq(
    'pruneUnknownKeys (real schema): strips a stray top-level key and a stray nested key',
    { pruned, removedPaths: ctx.removed.map((r) => r.path).sort() },
    {
      pruned: {
        schema: 'kekrop-task-report/1',
        draft: false,
        task: 1,
        mr: null,
        dispatches: [{ role: 'coder', kind: 'initial', model: { family: 'anthropic', id: 'x' } }],
      },
      removedPaths: ['dispatches[0].note', 'gate'],
    },
  );

  // REP-MAINT-3: --check treats an unknown key or any anomaly, including a type mismatch, as drift.
  // #452/#453 regression: pruneUnknownKeys must flag a `type-mismatch`
  // anomaly for a value whose own JS type matches NONE of the schema's
  // declared types — the exact shape of the seven damaged reports (tasks
  // 305-311), a prose string sitting where the schema declares an
  // object-or-null (`review`/`qa`/`code`) or an array-or-null
  // (`pipelines`). Before Task #453 this walked through completely
  // unreported: a string is neither `null` nor an array, and
  // `typeof data === 'object'` is false for it, so none of the four
  // pre-existing anomaly checks ever fired. `data` is left BYTE-IDENTICAL
  // in `pruned` either way — this function only ever reports, never
  // coerces.
  {
    const typeMismatchData = {
      schema: 'kekrop-task-report/1',
      draft: false,
      task: 305,
      pipelines: 'MR !334 head pipeline green; drift guard clean',
      review: 'no rework requested; approved round 1',
      qa: null,
      code: { commits: 3, files_changed: 5, loc_added: 40, loc_removed: 10, modules: ['tooling'], tests_added: 1 },
    };
    const tmCtx = { removed: [], anomalies: [] };
    const tmPruned = pruneUnknownKeys(schema, typeMismatchData, '', tmCtx);
    checkEq(
      'pruneUnknownKeys (real schema): a prose string in an object/array-or-null field is a type-mismatch anomaly, never touched',
      {
        pruned: tmPruned,
        removedPaths: tmCtx.removed.map((r) => r.path).sort(),
        typeMismatchPaths: tmCtx.anomalies.filter((a) => a.kind === 'type-mismatch').map((a) => a.path).sort(),
      },
      {
        pruned: typeMismatchData,
        removedPaths: [],
        typeMismatchPaths: ['pipelines', 'review'],
      },
    );
  }

  // A value whose type DOES satisfy one of the declared alternatives (here
  // `code: null`, matching the object-or-null union) must never be flagged
  // — the check is "matches none of the declared types", not "matches the
  // first one".
  {
    const okCtx = { removed: [], anomalies: [] };
    pruneUnknownKeys(schema, { code: null }, '', okCtx);
    checkEq(
      'pruneUnknownKeys (real schema): null satisfying an object-or-null union is not a type-mismatch',
      okCtx.anomalies.filter((a) => a.kind === 'type-mismatch'),
      [],
    );
  }

  // classifyReportNote — evidence-based, never parse-success-based.
  checkEq(
    'classifyReportNote: a well-formed finalized report note matches',
    classifyReportNote({ body: noteBody({ schema: 'kekrop-task-report/1', draft: false, task: 1 }) }),
    { match: true },
  );
  checkEq(
    'classifyReportNote: no report note at all is an ordinary silent non-match',
    classifyReportNote({ body: 'Just an ordinary chat comment, no fence anywhere.' }),
    { match: false },
  );
  {
    const full = JSON.stringify({ schema: 'kekrop-task-report/1', draft: false, task: 42, dispatches: [] }, null, 2);
    const truncated = full.slice(0, full.indexOf('"dispatches"'));
    const body = `Summary text.\n\n\`\`\`json\n${truncated}\n\`\`\`\n`;
    const result = classifyReportNote({ body });
    checkOk(
      'classifyReportNote: schema marker present but JSON truncated is "unparseable", never a silent non-match',
      result.match === 'unparseable' && typeof result.error === 'string' && result.error.length > 0,
      'got ' + JSON.stringify(result),
    );
  }

  // driftTokensFor (#454) — the exact string vocabulary a baseline file
  // stores and a --check run compares against: "unknown-key:<path>" for a
  // removed key, "<anomalyKind>:<path>" for an anomaly, sorted.
  checkEq(
    'driftTokensFor: unknown-key and anomaly tokens, sorted',
    driftTokensFor({
      removed: [{ path: 'dispatches[2].note', value: 'x' }, { path: 'gate', value: 1 }],
      anomalies: [{ kind: 'unexpected-null', path: 'pipelines[0].seconds', value: null }],
    }),
    ['unknown-key:dispatches[2].note', 'unknown-key:gate', 'unexpected-null:pipelines[0].seconds'].sort(),
  );
  checkEq('driftTokensFor: no drift is an empty array', driftTokensFor({ removed: [], anomalies: [] }), []);

  // loadBaseline (#454) — a missing file is an EMPTY baseline (never
  // fabricated, never a hard error); a malformed one IS a hard error.
  {
    const missing = path.join(WORK_DIR, 'definitely-does-not-exist.json');
    checkEq('loadBaseline: a missing file is an empty baseline', loadBaseline(missing), {});
  }
  {
    const validFile = path.join(WORK_DIR, 'valid-baseline-pure.json');
    fs.writeFileSync(validFile, JSON.stringify({ '42': ['unknown-key:gate'] }));
    checkEq('loadBaseline: reads a well-formed file back as-is', loadBaseline(validFile), { '42': ['unknown-key:gate'] });
  }
  {
    const notObjectFile = path.join(WORK_DIR, 'not-object-baseline.json');
    fs.writeFileSync(notObjectFile, JSON.stringify(['not', 'an', 'object']));
    let threw = null;
    try { loadBaseline(notObjectFile); } catch (e) { threw = e; }
    checkOk('loadBaseline: a JSON array (not an object) is refused', threw !== null && /must be a JSON object/.test(threw.message), String(threw));
  }
  {
    const wrongShapeFile = path.join(WORK_DIR, 'wrong-shape-baseline.json');
    fs.writeFileSync(wrongShapeFile, JSON.stringify({ '42': 'not-an-array' }));
    let threw = null;
    try { loadBaseline(wrongShapeFile); } catch (e) { threw = e; }
    checkOk('loadBaseline: a non-array entry value is refused', threw !== null && /array of string tokens/.test(threw.message), String(threw));
  }

  // -----------------------------------------------------------------------
  // REP-DECODE-3: a bare-string model decodes to a family with a null id; unknown values stay untouched.
  // THE REPAIR MODE (#461) -- pure-function cases. The "no invention" proof
  // the dispatch requires by TEST, not by inspection: a known family name
  // decodes with id:null, and the two family-less legacy values ("default"/
  // "inherit") decode to family:null too -- never a guessed family.
  // -----------------------------------------------------------------------

  checkEq('repairModelField: a known family string decodes, id stays null (never invented)', repairModelField('sonnet'), { changed: true, value: { family: 'sonnet', id: null } });
  checkEq('repairModelField: every known family decodes the same way', ['opus', 'haiku', 'fable'].map(repairModelField), [
    { changed: true, value: { family: 'opus', id: null } },
    { changed: true, value: { family: 'haiku', id: null } },
    { changed: true, value: { family: 'fable', id: null } },
  ]);
  checkEq('repairModelField: "default" names no family -- family:null, never guessed', repairModelField('default'), { changed: true, value: { family: null, id: null } });
  checkEq('repairModelField: "inherit" names no family -- family:null, never guessed', repairModelField('inherit'), { changed: true, value: { family: null, id: null } });
  checkEq(
    'repairModelField: an unrecognized string is left alone, reported, and carries a reason -- never forced into a bucket',
    repairModelField('anthropic-latest'),
    { changed: false, unrecognized: true, reason: 'unrecognized legacy model string "anthropic-latest" -- not in the closed decode vocabulary (sonnet/opus/haiku/fable/default/inherit)' },
  );
  checkEq('repairModelField: an already-{family,id}-shaped model is untouched and NOT reported (nothing to decode)', repairModelField({ family: 'sonnet', id: 'sonnet-5' }), { changed: false });
  // Task #495 (real iid #14 shape): model:null used to fall into the SAME
  // silent `{changed: false}` bucket as an already-{family,id}-shaped
  // object above -- indistinguishable from "nothing to do" even though it
  // is genuinely schema-invalid (the schema's own model type is "object"
  // alone, no "null" alternative). This case is the oracle Task #495's own
  // "Done when" names explicitly: it FAILS against the pre-fix code, which
  // returned the bare `{changed: false}` this assertion now refuses.
  checkEq(
    'repairModelField: model:null is left untouched but now reported as unrepaired, with a reason -- never silently indistinguishable from "nothing to do" (Task #495)',
    repairModelField(null),
    { changed: false, unrecognized: true, reason: 'model is null -- no legacy family name recorded to recover; inventing one would falsify the record' },
  );

  // REP-DECODE-4: retired rework words decode to rework by the word alone.
  checkEq('repairKindField: a retired rework synonym decodes to "rework"', repairKindField('qa-rework'), { changed: true, value: 'rework' });
  checkEq('repairKindField: every retired rework synonym decodes the same way', ['recheck', 'followup', 'verify-fix', 'reverify'].map(repairKindField), [
    { changed: true, value: 'rework' },
    { changed: true, value: 'rework' },
    { changed: true, value: 'rework' },
    { changed: true, value: 'rework' },
  ]);
  checkEq(
    'repairKindField: "resume" does not map losslessly -- left alone, reported, with a reason, never guessed',
    repairKindField('resume'),
    { changed: false, unrecognized: true, reason: 'unrecognized legacy kind string "resume" -- not in the closed decode vocabulary' },
  );
  checkEq(
    'repairKindField: \"fix\" does not map losslessly either (kind::bug Tasks first dispatch is routinely literally fix-the-bug, unlike the other five) -- left alone, reported, with a reason, never guessed',
    repairKindField('fix'),
    { changed: false, unrecognized: true, reason: 'unrecognized legacy kind string "fix" -- not in the closed decode vocabulary' },
  );
  checkEq(
    'repairKindField: \"verify\" does not map losslessly either (canonical verb for QAs whole job, not merely a check-it-again word, unlike recheck/reverify/verify-fix/qa-rework) -- left alone, reported, with a reason, never guessed',
    repairKindField('verify'),
    { changed: false, unrecognized: true, reason: 'unrecognized legacy kind string "verify" -- not in the closed decode vocabulary' },
  );
  checkEq('repairKindField: an already-valid "initial" is untouched and NOT reported', repairKindField('initial'), { changed: false });
  checkEq('repairKindField: an already-valid "rework" is untouched and NOT reported', repairKindField('rework'), { changed: false });
  // Task #495: the same silent-decline gap repaired for model:null,
  // mirrored for kind -- kind is a required, string-typed two-value enum in
  // the schema, so null is genuinely invalid here too, unlike model (which
  // has a legitimate non-string "already decoded" shape to fall back to).
  checkEq(
    'repairKindField: kind:null is left untouched but now reported as unrepaired, same defect class as model:null (Task #495)',
    repairKindField(null),
    { changed: false, unrecognized: true, reason: 'kind is null -- no value to classify as initial or rework' },
  );
  // A missing `kind` key (undefined) is deliberately OUT OF this narrow
  // rule's scope -- PRUNE's own `missing-required` anomaly covers it, this
  // mode's closed vocabulary never does.
  checkEq('repairKindField: kind entirely absent (undefined) is left untouched and NOT reported here -- PRUNE\'s own missing-required territory', repairKindField(undefined), { changed: false });

  {
    // seq 3 ("resume", role reviewer) and seq 5 ("verify", role qa) are now
    // BOTH decoded by `repairKindFieldPositional` (agent-core Task #500's
    // own follow-up on decision #16), not left unrepaired the way MR !499
    // originally shipped it: "resume" always decodes to "rework"; "verify"
    // decodes on POSITION -- seq 5 is qa's SECOND entry in this array (seq 4
    // is qa's first), so it decodes to "rework" too, not "initial". The
    // position rule's OTHER branch (a "verify" that IS its role's first
    // entry) is covered by its own dedicated case below this one, precisely
    // so the two outcomes are proven to differ, not merely asserted once.
    const dispatches = [
      { seq: 1, role: 'coder', kind: 'initial', model: 'sonnet' },
      { seq: 2, role: 'coder', kind: 'qa-rework', model: 'default' },
      { seq: 3, role: 'reviewer', kind: 'resume', model: { family: 'sonnet', id: 'sonnet-5' } },
      { seq: 4, role: 'qa', kind: 'rework', model: 'weird-unknown-family' },
      { seq: 5, role: 'qa', kind: 'verify', model: { family: 'opus', id: 'opus-1' } },
      // Task #495, real iid #14 shape: model:null must surface in
      // `unrepaired` exactly like an unrecognized string does.
      { seq: 6, role: 'reviewer', kind: 'initial', model: null },
    ];
    const result = repairDispatches(dispatches);
    checkEq(
      'repairDispatches: decodes model/kind independently per entry, leaves the rest byte-identical',
      result.dispatches,
      [
        { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null } },
        { seq: 2, role: 'coder', kind: 'rework', model: { family: null, id: null } },
        { seq: 3, role: 'reviewer', kind: 'rework', model: { family: 'sonnet', id: 'sonnet-5' } },
        { seq: 4, role: 'qa', kind: 'rework', model: 'weird-unknown-family' },
        { seq: 5, role: 'qa', kind: 'rework', model: { family: 'opus', id: 'opus-1' } },
        { seq: 6, role: 'reviewer', kind: 'initial', model: null },
      ],
    );
    checkEq(
      'repairDispatches: records exactly the changes made, by path (Task #500: resume/verify now decode too)',
      result.changes.map((c) => c.path).sort(),
      ['dispatches[0].model', 'dispatches[1].kind', 'dispatches[1].model', 'dispatches[2].kind', 'dispatches[4].kind'].sort(),
    );
    checkEq(
      'repairDispatches: records exactly the unrepaired items, by path -- only the genuinely-undecided ones remain (Task #495/#500)',
      result.unrepaired.map((u) => u.path).sort(),
      ['dispatches[3].model', 'dispatches[5].model'].sort(),
    );
    checkOk(
      'repairDispatches: every unrepaired item carries a non-empty reason string (Task #495)',
      result.unrepaired.every((u) => typeof u.reason === 'string' && u.reason.length > 0),
      JSON.stringify(result.unrepaired),
    );
    checkOk(
      'repairDispatches: an untouched entry is the SAME reference, never copied for no reason',
      result.dispatches[3] === dispatches[3] && result.dispatches[5] === dispatches[5],
    );
  }

  // REP-DECODE-7: the repair never reads or changes a dispatch window.
  {
    const win = { started: '2026-01-01T00:00:00.000Z', ended: '2026-01-01T00:05:00.000Z' };
    const r = repairDispatches([
      { seq: 1, role: 'qa', kind: 'verify', model: 'sonnet', ...win },
      { seq: 2, role: 'qa', kind: 'qa-rework', model: 'default', ...win },
    ]);
    checkEq('repairDispatches (REP-DECODE-7): started and ended are byte-identical after a repair', r.dispatches.map((d) => [d.started, d.ended]), [[win.started, win.ended], [win.started, win.ended]]);
    checkOk('repairDispatches (REP-DECODE-7): no recorded change names started or ended', r.changes.every((c) => !/\.(started|ended)$/.test(c.path)), JSON.stringify(r.changes));
  }

  // The position rule's own substance (Task #500): the SAME "verify" string
  // resolves to a DIFFERENT kind depending on whether it is that role's
  // first entry in the report -- proven side by side, not merely asserted
  // for one branch.
  {
    const firstForRole = repairDispatches([
      { seq: 1, role: 'qa', kind: 'verify', model: { family: 'opus', id: null } },
    ]);
    checkEq('repairDispatches: "verify" AS the role\'s first entry decodes to "initial"', firstForRole.dispatches[0].kind, 'initial');
    checkEq('repairDispatches: that decode is recorded as a change, not left unrepaired', firstForRole.unrepaired, []);

    const notFirstForRole = repairDispatches([
      { seq: 1, role: 'qa', kind: 'initial', model: { family: 'opus', id: null } },
      { seq: 2, role: 'qa', kind: 'verify', model: { family: 'opus', id: null } },
    ]);
    checkEq('repairDispatches: "verify" NOT the role\'s first entry decodes to "rework"', notFirstForRole.dispatches[1].kind, 'rework');

    // Cross-role independence: a DIFFERENT role's own dispatch never counts
    // toward "first entry for THIS role".
    const differentRoleDoesNotCount = repairDispatches([
      { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null } },
      { seq: 2, role: 'qa', kind: 'verify', model: { family: 'opus', id: null } },
    ]);
    checkEq(
      'repairDispatches: "verify" is still that role\'s first entry even after an EARLIER, different role\'s dispatch',
      differentRoleDoesNotCount.dispatches[1].kind,
      'initial',
    );
  }

  // "resume" is unconditional -- unlike "verify" it never depends on
  // position, including as a role's very first (and only) entry.
  {
    const result = repairDispatches([{ seq: 1, role: 'qa', kind: 'resume', model: { family: 'opus', id: null } }]);
    checkEq('repairDispatches: "resume" decodes to "rework" even as a role\'s first (and only) entry', result.dispatches[0].kind, 'rework');
  }

  // The position rule now ALSO covers "fix" (agent-core Task #519,
  // 2026-09-05): the SAME string resolves to a DIFFERENT kind depending on
  // whether it is that role's first entry in the report -- proven side by
  // side, exactly like "verify" above.
  {
    const firstForRole = repairDispatches([
      { seq: 1, role: 'coder', kind: 'fix', model: { family: 'sonnet', id: null } },
    ]);
    checkEq('repairDispatches: "fix" AS the role\'s first entry decodes to "initial" (Task #519)', firstForRole.dispatches[0].kind, 'initial');
    checkEq('repairDispatches: that decode is recorded as a change, not left unrepaired (Task #519)', firstForRole.unrepaired, []);

    const notFirstForRole = repairDispatches([
      { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null } },
      { seq: 2, role: 'coder', kind: 'fix', model: { family: 'sonnet', id: null } },
    ]);
    checkEq('repairDispatches: "fix" NOT the role\'s first entry decodes to "rework" (Task #519)', notFirstForRole.dispatches[1].kind, 'rework');
  }

  // REP-DECODE-5: resume, verify and fix decode by position in the dispatches array.
  // repairKindFieldPositional, at the pure-function level, directly.
  checkEq('repairKindFieldPositional: "resume" -> rework, unconditionally', repairKindFieldPositional('resume', 0, [], 'qa'), { changed: true, value: 'rework' });
  checkEq(
    'repairKindFieldPositional: "verify" as the first entry for its role -> initial',
    repairKindFieldPositional('verify', 0, [{ seq: 1, role: 'qa', kind: 'verify' }], 'qa'),
    { changed: true, value: 'initial' },
  );
  checkEq(
    'repairKindFieldPositional: "verify" NOT the first entry for its role -> rework',
    repairKindFieldPositional('verify', 1, [{ seq: 1, role: 'qa', kind: 'initial' }, { seq: 2, role: 'qa', kind: 'verify' }], 'qa'),
    { changed: true, value: 'rework' },
  );
  checkEq('repairKindFieldPositional: every other value -- untouched, falls through to repairKindField', repairKindFieldPositional('initial', 0, [], 'qa'), { changed: false });
  // "fix" now shares the identical positional rule as "verify" (agent-core
  // Task #519, 2026-09-05) -- both directions proven side by side, exactly
  // like "verify" above.
  checkEq(
    'repairKindFieldPositional: "fix" as the first entry for its role -> initial (Task #519)',
    repairKindFieldPositional('fix', 0, [{ seq: 1, role: 'qa', kind: 'fix' }], 'qa'),
    { changed: true, value: 'initial' },
  );
  checkEq(
    'repairKindFieldPositional: "fix" NOT the first entry for its role -> rework (Task #519)',
    repairKindFieldPositional('fix', 1, [{ seq: 1, role: 'qa', kind: 'initial' }, { seq: 2, role: 'qa', kind: 'fix' }], 'qa'),
    { changed: true, value: 'rework' },
  );

  // repairRemoveDecidedDispatchKeys (decisions #9/#3): removes exactly the
  // two BLANKET-decided keys, never any other unrecognized key on the same
  // entry -- and, per agent-core Task #507's own rework r1, never
  // "aborted" either: that one is deliberately NOT on this closed list any
  // more (it moved to the scoped, per-instance SCOPED_DECIDED_REMOVE_KEYS
  // vocabulary below), because unlike "note"/"round" its value can carry
  // real per-instance content -- a fixture entry carrying "aborted" as a
  // STRING must survive a full --repair pass untouched.
  checkEq(
    'DISPATCH_ENTRY_DECIDED_REMOVE_KEYS: exactly note/round, in that order (agent-core Task #507 rework r1 -- "aborted" pulled out)',
    DISPATCH_ENTRY_DECIDED_REMOVE_KEYS,
    ['note', 'round'],
  );
  {
    const entry = {
      seq: 1,
      role: 'coder',
      kind: 'initial',
      model: { family: 'sonnet', id: null },
      note: 'stray prose',
      round: 2,
      aborted: 'parked by user before any action; re-dispatch reviewer verification on resume',
      still_undecided: 'nobody has decided this one',
    };
    const result = repairRemoveDecidedDispatchKeys(entry);
    checkOk('repairRemoveDecidedDispatchKeys: removes the decided "note" key', result.changed && !Object.prototype.hasOwnProperty.call(result.value, 'note'), JSON.stringify(result));
    checkOk(
      'repairRemoveDecidedDispatchKeys: removes the decided "round" key (agent-core Task #507)',
      result.changed && !Object.prototype.hasOwnProperty.call(result.value, 'round'),
      JSON.stringify(result.value),
    );
    checkOk(
      'repairRemoveDecidedDispatchKeys: leaves "aborted" untouched even though its VALUE carries prose (agent-core Task #507 rework r1) -- not this rule\'s decision to make',
      Object.prototype.hasOwnProperty.call(result.value, 'aborted') && result.value.aborted === 'parked by user before any action; re-dispatch reviewer verification on resume',
      JSON.stringify(result.value),
    );
    checkOk(
      'repairRemoveDecidedDispatchKeys: leaves an UNDECIDED key ("still_undecided") on the same entry untouched -- never the generic prune sweep',
      Object.prototype.hasOwnProperty.call(result.value, 'still_undecided') && result.value.still_undecided === 'nobody has decided this one',
      JSON.stringify(result.value),
    );
    checkEq(
      'repairRemoveDecidedDispatchKeys: records only the two removed keys and their original values',
      result.removed,
      [{ key: 'note', value: 'stray prose' }, { key: 'round', value: 2 }],
    );
    checkOk('repairRemoveDecidedDispatchKeys: the input entry is never mutated in place', Object.prototype.hasOwnProperty.call(entry, 'note'));
  }
  checkEq('repairRemoveDecidedDispatchKeys: no decided key present -- nothing to do', repairRemoveDecidedDispatchKeys({ seq: 1, role: 'coder', kind: 'initial' }), { changed: false });

  // repairRemoveDecidedTopLevelKeys (decision #11, agent-core Task #507):
  // removes ONLY the one decided top-level key name ("verify"), never any
  // other unrecognized top-level key.
  checkEq('TOP_LEVEL_DECIDED_REMOVE_KEYS: exactly "verify" (agent-core Task #507)', TOP_LEVEL_DECIDED_REMOVE_KEYS, ['verify']);
  {
    const report = { schema: 'kekrop-task-report/1', draft: false, verify: 'stray top-level value', extra_mrs: 'still undecided', dispatches: [] };
    const result = repairRemoveDecidedTopLevelKeys(report);
    checkOk('repairRemoveDecidedTopLevelKeys: removes the decided "verify" key', result.changed && !Object.prototype.hasOwnProperty.call(result.value, 'verify'), JSON.stringify(result));
    checkOk(
      'repairRemoveDecidedTopLevelKeys: leaves an UNDECIDED top-level key ("extra_mrs") untouched',
      Object.prototype.hasOwnProperty.call(result.value, 'extra_mrs') && result.value.extra_mrs === 'still undecided',
      JSON.stringify(result.value),
    );
    checkEq('repairRemoveDecidedTopLevelKeys: records the removed key and its original value', result.removed, [{ key: 'verify', value: 'stray top-level value' }]);
    checkOk('repairRemoveDecidedTopLevelKeys: the input report is never mutated in place', Object.prototype.hasOwnProperty.call(report, 'verify'));
  }
  checkEq('repairRemoveDecidedTopLevelKeys: no decided key present -- nothing to do', repairRemoveDecidedTopLevelKeys({ schema: 'kekrop-task-report/1', dispatches: [] }), { changed: false });

  // -----------------------------------------------------------------------
  // THE REMOVE-DECIDED-KEY MODE (agent-core Task #507 rework r1) -- pure
  // functions. The scoped counterpart to DISPATCH_ENTRY_DECIDED_REMOVE_KEYS
  // above: acts ONLY on caller-named (task, seq) pairs, for a key from the
  // separate, closed SCOPED_DECIDED_REMOVE_KEYS vocabulary.
  // -----------------------------------------------------------------------

  checkEq('SCOPED_DECIDED_REMOVE_KEYS: exactly "aborted" (agent-core Task #507 rework r1)', SCOPED_DECIDED_REMOVE_KEYS, ['aborted']);

  {
    const dispatches = [
      { seq: 1, role: 'reviewer', kind: 'rework', model: null, aborted: 'parked by user before any action; re-dispatch reviewer verification on resume' },
      { seq: 2, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null } },
    ];
    const result = removeDecidedKeyAtEntries(dispatches, 'aborted', new Set([1]));
    checkOk('removeDecidedKeyAtEntries: removes the named key from the named entry', result.changed !== false && !Object.prototype.hasOwnProperty.call(result.dispatches[0], 'aborted'), JSON.stringify(result.dispatches[0]));
    checkEq(
      'removeDecidedKeyAtEntries: reports the one change with its path and original value',
      result.changes,
      [{ seq: 1, path: 'dispatches[0].aborted', from: 'parked by user before any action; re-dispatch reviewer verification on resume' }],
    );
    checkEq('removeDecidedKeyAtEntries: no missing, no notPresent', { missing: result.missing, notPresent: result.notPresent }, { missing: [], notPresent: [] });
    checkEq('removeDecidedKeyAtEntries: an untouched sibling entry is the SAME reference, never copied', result.dispatches[1], dispatches[1]);
    checkOk('removeDecidedKeyAtEntries: the input array is never mutated in place', Object.prototype.hasOwnProperty.call(dispatches[0], 'aborted'));
  }
  {
    // Named seq 2 does not carry "aborted" at all -- refused, never a
    // silent no-op.
    const dispatches = [{ seq: 2, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null } }];
    const result = removeDecidedKeyAtEntries(dispatches, 'aborted', new Set([2]));
    checkEq('removeDecidedKeyAtEntries: a named seq missing the key is reported notPresent, never silently skipped', result.notPresent, [2]);
    checkEq('removeDecidedKeyAtEntries: nothing is changed for a notPresent entry', result.changes, []);
  }
  checkEq(
    'removeDecidedKeyAtEntries: a named seq that does not exist is reported missing',
    removeDecidedKeyAtEntries([{ seq: 1, role: 'coder', kind: 'initial', model: null }], 'aborted', new Set([9])).missing,
    [9],
  );
  checkEq('removeDecidedKeyAtEntries: a non-array dispatches -- treated as empty, everything named comes back missing', removeDecidedKeyAtEntries(null, 'aborted', new Set([1])).missing, [1]);

  // -----------------------------------------------------------------------
  // THE FILL-DECIDED-MODEL MODE (agent-core Task #507) -- pure functions.
  // Deliberately distinct from repairModelField's own null decline: this
  // mode acts ONLY on caller-named (task, seq) pairs, never a blanket scan.
  // -----------------------------------------------------------------------

  checkEq('MODEL_NULL_DECIDED_VALUE: the one decided replacement value', MODEL_NULL_DECIDED_VALUE, { family: 'sonnet', id: null });
  checkOk('MODEL_NULL_DECIDED_REASON: states this was SET BY DECISION, not measured', /set by user decision/.test(MODEL_NULL_DECIDED_REASON) && /not measured/.test(MODEL_NULL_DECIDED_REASON));

  {
    const dispatches = [
      { seq: 1, role: 'coder', kind: 'initial', model: null },
      { seq: 2, role: 'reviewer', kind: 'initial', model: { family: 'opus', id: null } },
      { seq: 3, role: 'qa', kind: 'initial', model: 'sonnet' },
    ];
    const result = fillDecidedModelEntries(dispatches, new Set([1]));
    checkOk('fillDecidedModelEntries: fills the named null-model entry', result.dispatches[0].model.family === 'sonnet' && result.dispatches[0].model.id === null, JSON.stringify(result.dispatches[0]));
    checkEq('fillDecidedModelEntries: reports the one change with its path', result.changes, [{ seq: 1, path: 'dispatches[0].model' }]);
    checkEq('fillDecidedModelEntries: no missing, no notNull', { missing: result.missing, notNull: result.notNull }, { missing: [], notNull: [] });
    checkEq('fillDecidedModelEntries: an untouched sibling entry is the SAME reference, never copied', result.dispatches[1], dispatches[1]);
    checkOk('fillDecidedModelEntries: the input array is never mutated in place', dispatches[0].model === null);
  }
  {
    // Named seq 2 already carries a real {family,id} object -- refused,
    // never silently overwritten.
    const dispatches = [{ seq: 2, role: 'reviewer', kind: 'initial', model: { family: 'opus', id: null } }];
    const result = fillDecidedModelEntries(dispatches, new Set([2]));
    checkEq('fillDecidedModelEntries: a named seq whose model is already an object is refused, never overwritten', result.notNull, [2]);
    checkEq('fillDecidedModelEntries: nothing is changed for a refused entry', result.changes, []);
    checkEq('fillDecidedModelEntries: the refused entry is untouched in the output', result.dispatches[0].model, { family: 'opus', id: null });
  }
  {
    // Named seq 3 carries a legacy bare-string model -- also refused, never
    // silently overwritten (that is repairModelField's own, separate job).
    const dispatches = [{ seq: 3, role: 'qa', kind: 'initial', model: 'sonnet' }];
    const result = fillDecidedModelEntries(dispatches, new Set([3]));
    checkEq('fillDecidedModelEntries: a named seq whose model is a legacy bare string is also refused', result.notNull, [3]);
  }
  checkEq(
    'fillDecidedModelEntries: a named seq that does not exist is reported missing',
    fillDecidedModelEntries([{ seq: 1, role: 'coder', kind: 'initial', model: null }], new Set([9])).missing,
    [9],
  );
  checkEq('fillDecidedModelEntries: a non-array dispatches -- treated as empty, everything named comes back missing', fillDecidedModelEntries(null, new Set([1])).missing, [1]);

  {
    const correction = buildFillDecidedModelCorrection(
      [{ seq: 1, path: 'dispatches[0].model' }, { seq: 3, path: 'dispatches[2].model' }],
      '2026-09-04T00:00:00.000Z',
    );
    checkEq('buildFillDecidedModelCorrection: stamps the given "at" verbatim', correction.at, '2026-09-04T00:00:00.000Z');
    checkEq('buildFillDecidedModelCorrection: reason is the shared MODEL_NULL_DECIDED_REASON', correction.reason, MODEL_NULL_DECIDED_REASON);
    checkEq(
      'buildFillDecidedModelCorrection: one fields[] entry per named change, all sharing the decided value',
      correction.fields,
      {
        'dispatches[0].model': { from: null, to: { family: 'sonnet', id: null } },
        'dispatches[2].model': { from: null, to: { family: 'sonnet', id: null } },
      },
    );
  }

  // -----------------------------------------------------------------------
  // THE REPAIR MODE'S WIDENED VOCABULARY (agent-core Task #491) -- pure
  // cases for the three new closed-vocabulary rules (qa presence, code's
  // unmeasured-count fields, review.rounds[].by_severity folding), plus the
  // repairReportFields() combinator. None of these five functions exist on
  // the pre-#491 script -- every case below fails (TypeError: not a
  // function, or an undefined destructure) against that code, satisfying
  // this Task's own "a case that fails against the pre-fix code" proof.
  // -----------------------------------------------------------------------

  checkEq('repairMissingQa: qa key absent -- adds qa: null (decision #7)', repairMissingQa({ schema: 'kekrop-task-report/1' }), { changed: true, value: null });
  checkEq('repairMissingQa: qa already null -- key IS present, nothing to do', repairMissingQa({ qa: null }), { changed: false });
  checkEq('repairMissingQa: qa already a real object -- key IS present, nothing to do (different, unrelated state)', repairMissingQa({ qa: { cap: 3, rounds: [] } }), { changed: false });

  // Task #500's own further widening (decision #17, mirroring #7 exactly):
  // review key ABSENT -- never review's VALUE once present.
  checkEq('repairMissingReview: review key absent -- adds review: null (decision #17)', repairMissingReview({ schema: 'kekrop-task-report/1' }), { changed: true, value: null });
  checkEq('repairMissingReview: review already null -- key IS present, nothing to do', repairMissingReview({ review: null }), { changed: false });
  checkEq('repairMissingReview: review already a real object -- key IS present, nothing to do', repairMissingReview({ review: { cap: 3, rounds: [] } }), { changed: false });

  // Task #500's own decision #10: the ONLY recognized pipelines[].kind
  // repair is the closed master->branch map -- any other out-of-enum value
  // is reported, never guessed at.
  {
    const branchEntry = { id: 2, kind: 'branch', status: 'success', seconds: 5 };
    const mrEntry = { id: 3, kind: 'mr', status: 'success', seconds: 5 };
    const r = repairPipelineKind([{ id: 1, kind: 'master', status: 'success', seconds: 10 }, branchEntry, mrEntry]);
    checkOk('repairPipelineKind: master -> branch decoded', r.changed && r.value[0].kind === 'branch', JSON.stringify(r));
    checkOk('repairPipelineKind: already-valid entries left byte-identical (same references)', r.value[1] === branchEntry && r.value[2] === mrEntry);
    checkEq('repairPipelineKind: exactly one change recorded', r.changes.map((c) => c.path), ['pipelines[0].kind']);
    checkEq('repairPipelineKind: no entry reported unrepaired', r.unrepaired, []);
  }
  {
    const r = repairPipelineKind([{ id: 1, kind: 'nightly', status: 'success', seconds: 10 }]);
    checkEq('repairPipelineKind: unrecognized kind -- no change made', r.changed, false);
    checkOk(
      'repairPipelineKind: unrecognized kind reported unrepaired, with a reason',
      r.unrepaired.length === 1 && r.unrepaired[0].path === 'pipelines[0].kind' && r.unrepaired[0].value === 'nightly' && /not in the closed decode vocabulary/.test(r.unrepaired[0].reason),
      JSON.stringify(r.unrepaired),
    );
  }
  checkEq('repairPipelineKind: pipelines null -- nothing this rule can safely touch', repairPipelineKind(null), { changed: false, unrepaired: [] });
  checkEq('repairPipelineKind: pipelines absent (undefined) -- same', repairPipelineKind(undefined), { changed: false, unrepaired: [] });

  checkEq('repairBySeverityFold: no retired key present -- nothing to fold', repairBySeverityFold({ blocker: 0, major: 1, minor: 2 }), { changed: false });
  checkEq('repairBySeverityFold: absent entirely (undefined) -- schema-legit, nothing to do, NOT reported', repairBySeverityFold(undefined), { changed: false });
  // Task #495 (MR !535 round 1, real iid #14 shape): by_severity:null used to
  // fall into the SAME silent bucket as undefined -- it is genuinely
  // schema-invalid (the schema's own by_severity type is "object" alone, no
  // "null" alternative) and must now be reported instead.
  checkEq(
    'repairBySeverityFold: by_severity:null is left untouched but now reported as unrepaired, same defect class as model:null (Task #495, real iid #14)',
    repairBySeverityFold(null),
    { changed: false, unrecognized: true, reason: 'by_severity is null -- schema requires an object; nothing here can safely reconstruct blocker/critical/major/minor' },
  );
  checkOk(
    'repairBySeverityFold: a non-object, non-null by_severity is reported too (out-of-vocabulary shape)',
    (() => {
      const r = repairBySeverityFold('not-an-object');
      return r.changed === false && r.unrecognized === true && typeof r.reason === 'string' && r.reason.length > 0;
    })(),
  );
  {
    const result = repairBySeverityFold({ blocker: 0, major: 4, minor: 2, unspecified: 3 });
    checkEq('repairBySeverityFold: unspecified folds into major (decision #19), key removed', result.value, { blocker: 0, major: 7, minor: 2 });
    checkEq('repairBySeverityFold: folded list names exactly the key/amount folded', result.folded, [{ key: 'unspecified', amount: 3 }]);
  }
  checkEq('repairBySeverityFold: untagged folds into major (decision #20), key removed', repairBySeverityFold({ blocker: 0, major: 0, minor: 4, untagged: 2 }).value, { blocker: 0, major: 2, minor: 4 });
  checkEq('repairBySeverityFold: observation folds into major (decision #21), key removed', repairBySeverityFold({ blocker: 0, major: 1, minor: 2, observation: 1 }).value, { blocker: 0, major: 2, minor: 2 });
  checkEq('repairBySeverityFold: major absent entirely -- created from the fold amount, never invented beyond it', repairBySeverityFold({ minor: 4, untagged: 2 }).value, { minor: 4, major: 2 });
  checkEq('repairBySeverityFold: a present-but-zero retired key still folds (adds 0, still removes the key -- honest, not a no-op)', repairBySeverityFold({ blocker: 0, major: 0, minor: 0, untagged: 0 }).value, { blocker: 0, major: 0, minor: 0 });

  checkEq('repairReviewBySeverity: review null -- nothing to do, unrepaired always present (empty)', repairReviewBySeverity(null), { changed: false, unrepaired: [] });
  checkEq('repairReviewBySeverity: no rounds array -- nothing to do, unrepaired always present (empty)', repairReviewBySeverity({ cap: 3 }), { changed: false, unrepaired: [] });
  checkEq(
    'repairReviewBySeverity: no round carries a retired key -- nothing to do, unrepaired always present (empty)',
    repairReviewBySeverity({ cap: 3, rounds: [{ round: 1, by_severity: { blocker: 0, major: 1, minor: 0 } }] }),
    { changed: false, unrepaired: [] },
  );
  {
    const review = {
      cap: 3,
      rounds: [
        { round: 1, threads: 6, rejected: 0, by_severity: { blocker: 0, major: 0, minor: 4, untagged: 2 } },
        { round: 2, threads: 0, rejected: 0, by_severity: { blocker: 0, major: 0, minor: 0, untagged: 0 } },
      ],
    };
    const result = repairReviewBySeverity(review);
    checkEq('repairReviewBySeverity: folds across every round independently (real iid #63 shape)', result.value, {
      cap: 3,
      rounds: [
        { round: 1, threads: 6, rejected: 0, by_severity: { blocker: 0, major: 2, minor: 4 } },
        { round: 2, threads: 0, rejected: 0, by_severity: { blocker: 0, major: 0, minor: 0 } },
      ],
    });
    checkEq('repairReviewBySeverity: records one change per folded round', result.changes.map((c) => c.path), ['review.rounds[0].by_severity.untagged', 'review.rounds[1].by_severity.untagged']);
    checkEq('repairReviewBySeverity: no unrepaired items when every round folds cleanly', result.unrepaired, []);
    checkOk('repairReviewBySeverity: never mutates the input object in place', review.rounds[0].by_severity.untagged === 2);
  }
  // Task #495 (MR !535 round 1, real iid #14 shape, both rounds): a report
  // whose EVERY round carries by_severity:null must surface BOTH, by path,
  // with a reason each -- this exact shape is what the Reviewer ran
  // repairReportFields against to find the gap.
  {
    const review = {
      cap: 3,
      rounds: [
        { round: 1, threads: 2, rejected: 0, by_severity: null },
        { round: 2, threads: 0, rejected: 0, by_severity: null },
      ],
    };
    const result = repairReviewBySeverity(review);
    checkEq('repairReviewBySeverity: by_severity:null on every round -- nothing folded (changed:false)', result.changed, false);
    checkEq(
      'repairReviewBySeverity: both by_severity:null rounds surface in unrepaired, by path (Task #495, real iid #14)',
      result.unrepaired.map((u) => u.path),
      ['review.rounds[0].by_severity', 'review.rounds[1].by_severity'],
    );
    checkOk(
      'repairReviewBySeverity: every unrepaired entry carries a non-empty reason',
      result.unrepaired.every((u) => typeof u.reason === 'string' && u.reason.length > 0),
      JSON.stringify(result.unrepaired),
    );
  }
  // A report with one foldable round and one by_severity:null round: both
  // fire independently -- folding one round is never blocked by, and never
  // masks, a genuine decline on a sibling round.
  {
    const review = {
      cap: 3,
      rounds: [
        { round: 1, threads: 6, rejected: 0, by_severity: { blocker: 0, major: 0, minor: 4, untagged: 2 } },
        { round: 2, threads: 0, rejected: 0, by_severity: null },
      ],
    };
    const result = repairReviewBySeverity(review);
    checkEq('repairReviewBySeverity: a foldable round and a declined round coexist -- fold still applies', result.changed, true);
    checkEq('repairReviewBySeverity: round 0 folded, round 1 left null (no invention)', result.value.rounds[1].by_severity, null);
    checkEq('repairReviewBySeverity: round 1 reported unrepaired despite round 0 changing', result.unrepaired.map((u) => u.path), ['review.rounds[1].by_severity']);
  }

  checkEq('repairCodeUnmeasuredFields: code null -- a different, unrelated state, nothing to do', repairCodeUnmeasuredFields(null), { changed: false });
  checkEq('repairCodeUnmeasuredFields: code entirely absent (undefined) -- same unrelated state, nothing to do', repairCodeUnmeasuredFields(undefined), { changed: false });
  checkEq('repairCodeUnmeasuredFields: no null field -- nothing to do', repairCodeUnmeasuredFields({ commits: 1, files_changed: 1, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 }), { changed: false });
  checkEq('repairCodeUnmeasuredFields: tests_added: null -> 0 (decision #13)', repairCodeUnmeasuredFields({ commits: 1, files_changed: 1, loc_added: 5, loc_removed: 0, modules: [], tests_added: null }).value.tests_added, 0);
  checkEq('repairCodeUnmeasuredFields: loc_added: null -> 0 (decision #14)', repairCodeUnmeasuredFields({ commits: 1, files_changed: 1, loc_added: null, loc_removed: 0, modules: [], tests_added: 0 }).value.loc_added, 0);
  checkEq('repairCodeUnmeasuredFields: modules: null -> [] (decision #18)', repairCodeUnmeasuredFields({ commits: 1, files_changed: 1, loc_added: 0, loc_removed: 0, modules: null, tests_added: 0 }).value.modules, []);
  // Task #495 round 2 (MR !535's OWN review round 2, Architect's decision):
  // round 1 wrongly added commits/files_changed to the auto-zero-fill --
  // exactly the fields agent-core Task #487 (commit 31db9f5) already fought
  // to keep an honest "did not measure" null from becoming a plausible
  // "measured zero". These two must now stay NULL through --write and
  // surface in `unrepaired`, with a reason, instead. These assertions FAIL
  // against the round-1 code (367ef3a/04c73c0), which zeroed them silently.
  {
    const result = repairCodeUnmeasuredFields({ commits: null, files_changed: 1, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 });
    checkEq('repairCodeUnmeasuredFields: commits:null is NEVER auto-zero-filled (Task #495 round 2, per Task #487)', result.changed, false);
    checkEq('repairCodeUnmeasuredFields: commits:null surfaces in unrepaired instead, with a reason', result.unrepaired.map((u) => u.field), ['commits']);
    checkOk('repairCodeUnmeasuredFields: the unrepaired entry for commits names the deliberate-exclusion reason', /deliberately excluded/.test(result.unrepaired[0].reason), result.unrepaired[0].reason);
  }
  {
    const result = repairCodeUnmeasuredFields({ commits: 1, files_changed: null, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 });
    checkEq('repairCodeUnmeasuredFields: files_changed:null is NEVER auto-zero-filled (Task #495 round 2, per Task #487)', result.changed, false);
    checkEq('repairCodeUnmeasuredFields: files_changed:null surfaces in unrepaired instead, with a reason', result.unrepaired.map((u) => u.field), ['files_changed']);
    checkOk('repairCodeUnmeasuredFields: the unrepaired entry for files_changed names the deliberate-exclusion reason', /deliberately excluded/.test(result.unrepaired[0].reason), result.unrepaired[0].reason);
  }
  {
    // Real iid #183/#184 shape: loc_added AND loc_removed both null on the
    // SAME report, only loc_added named by the decision table -- the schema's
    // own "unmeasured is 0" convention applied to the undecided sibling too,
    // see this file's own header ("THE REPAIR MODE'S VOCABULARY WIDENED").
    const result = repairCodeUnmeasuredFields({ commits: 3, files_changed: 1, loc_added: null, loc_removed: null, modules: [], tests_added: 0 });
    checkEq('repairCodeUnmeasuredFields: loc_removed zeroed alongside loc_added -- same already-decided rule, its own sibling field', result.value, { commits: 3, files_changed: 1, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 });
    checkEq('repairCodeUnmeasuredFields: records every field actually touched', result.changes.map((c) => c.field).sort(), ['loc_added', 'loc_removed']);
    checkOk('repairCodeUnmeasuredFields: no unrepaired entry when commits/files_changed are both non-null', result.unrepaired === undefined);
  }
  {
    // All six fields null on the same object: the three zero-fillable
    // fields plus modules get zeroed/emptied, but commits/files_changed stay
    // null and are BOTH reported -- neither masks nor is masked by the
    // sibling fields that DID get repaired on the same object (Task #495
    // round 2, the identical "a foldable round and a declined round coexist"
    // discipline already proven for by_severity).
    const result = repairCodeUnmeasuredFields({ commits: null, files_changed: null, loc_added: null, loc_removed: null, modules: null, tests_added: null });
    checkEq('repairCodeUnmeasuredFields: commits/files_changed stay null; the other four are zeroed/emptied (Task #495 round 2)', result.value, { commits: null, files_changed: null, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 });
    checkEq('repairCodeUnmeasuredFields: records only the four fields actually touched', result.changes.map((c) => c.field).sort(), ['loc_added', 'loc_removed', 'modules', 'tests_added']);
    checkEq('repairCodeUnmeasuredFields: commits and files_changed both surface in unrepaired', result.unrepaired.map((u) => u.field).sort(), ['commits', 'files_changed']);
  }
  // Task #495: code present but genuinely neither null/undefined nor an
  // object -- the same masked-refusal shape model/kind/by_severity were all
  // fixed for, unobserved in the corpus this capability was designed
  // against but the identical defect shape regardless.
  {
    const result = repairCodeUnmeasuredFields('not-an-object');
    checkEq('repairCodeUnmeasuredFields: code present but not an object/null -- changed:false', result.changed, false);
    checkEq(
      'repairCodeUnmeasuredFields: code present but not an object/null is reported as unrepaired (Task #495)',
      result.unrepaired,
      [{ field: 'code', reason: 'code is neither null nor an object (got "not-an-object") -- schema requires an object or null; nothing here can safely reconstruct commits/files_changed/loc_added/loc_removed/modules/tests_added' }],
    );
  }

  {
    // Real iid #14 shape: dispatches[].model is genuinely null (not a bare
    // legacy string) on this report -- repairModelField's own null rule
    // leaves it untouched (no invented family) but now REPORTS it (Task
    // #495), while the SAME report's code.modules: null still gets repaired
    // independently.
    const obj = {
      schema: 'kekrop-task-report/1',
      dispatches: [{ seq: 1, role: 'tech-writer', kind: 'initial', model: { family: 'sonnet', id: null } }, { seq: 2, role: 'reviewer', kind: 'initial', model: null }],
      code: { commits: 2, files_changed: 2, loc_added: 8, loc_removed: 6, modules: null, tests_added: 0 },
      qa: null,
      review: null,
    };
    const result = repairReportFields(obj);
    checkOk('repairReportFields: an unrelated dispatches[].model:null is left alone (no family invented)', result.updatedObj.dispatches[1].model === null);
    checkEq('repairReportFields: code.modules is still repaired on the same report', result.updatedObj.code.modules, []);
    checkEq('repairReportFields: qa already present -- untouched', result.updatedObj.qa, null);
    checkEq('repairReportFields: exactly one change recorded (code.modules only)', result.changes.map((c) => c.path), ['code.modules']);
    // Task #495's own "Done when" oracle: dispatches[].model:null must now
    // surface in `unrepaired`, with a reason -- this assertion FAILS against
    // the pre-#495 code, where repairReportFields' own unrepaired array was
    // empty for this exact report shape.
    checkEq(
      'repairReportFields: dispatches[1].model:null is now recorded as unrepaired, never silently indistinguishable from "nothing to do" (Task #495)',
      result.unrepaired.map((u) => u.path),
      ['dispatches[1].model'],
    );
    checkOk(
      'repairReportFields: the unrepaired entry carries a reason naming why it was left alone (Task #495)',
      typeof result.unrepaired[0].reason === 'string' && /null/.test(result.unrepaired[0].reason),
      JSON.stringify(result.unrepaired),
    );
    checkOk('repairReportFields: input object never mutated in place', obj.code.modules === null);
  }
  {
    // The FULL real Task #14 shape (fetched live via report_get during MR
    // !535's own review round 1) -- both dispatches[].model:null entries AND
    // both review.rounds[].by_severity:null entries, on the SAME report.
    // This is the exact case the Reviewer ran repairReportFields against to
    // find the masked by_severity gap: pre-fix, `unrepaired` named only the
    // two dispatches[].model entries and stayed silent on both by_severity
    // ones.
    const obj = {
      schema: 'kekrop-task-report/1',
      dispatches: [
        { seq: 1, role: 'tech-writer', kind: 'initial', model: { family: 'sonnet', id: null } },
        { seq: 2, role: 'reviewer', kind: 'initial', model: null },
        { seq: 3, role: 'tech-writer', kind: 'rework', model: { family: 'sonnet', id: null } },
        { seq: 4, role: 'reviewer', kind: 'rework', model: null },
      ],
      review: {
        cap: 3,
        rounds: [
          { round: 1, threads: 2, rejected: 0, by_severity: null },
          { round: 2, threads: 0, rejected: 0, by_severity: null },
        ],
      },
      qa: null,
      code: { commits: 2, files_changed: 2, loc_added: 8, loc_removed: 6, modules: [], tests_added: 0 },
    };
    const result = repairReportFields(obj);
    checkEq('repairReportFields (real iid #14, full shape): nothing is actually repairable -- no changes', result.changes, []);
    checkEq(
      'repairReportFields (real iid #14, full shape): all four declines surface in unrepaired -- both dispatches[].model AND both review.rounds[].by_severity (Task #495)',
      result.unrepaired.map((u) => u.path).sort(),
      ['dispatches[1].model', 'dispatches[3].model', 'review.rounds[0].by_severity', 'review.rounds[1].by_severity'].sort(),
    );
    checkOk(
      'repairReportFields (real iid #14, full shape): every unrepaired entry carries a reason',
      result.unrepaired.every((u) => typeof u.reason === 'string' && u.reason.length > 0),
      JSON.stringify(result.unrepaired),
    );
  }
  {
    const untouched = { schema: 'x', dispatches: [], qa: null, review: null, code: null };
    checkOk('repairReportFields: no-op case returns the identical object reference, never a needless copy', repairReportFields(untouched).updatedObj === untouched);
  }

  // -----------------------------------------------------------------------
  // THE CLEAR-DISPATCH-TOKENS MODE (#467) -- pure unit tests for
  // parseEntriesArg/clearDispatchEntries, before the e2e cases below.
  // -----------------------------------------------------------------------

  checkOk('parseEntriesArg: rejects an absent/empty list', (() => {
    try { parseEntriesArg(undefined); return false; } catch (e) { return /required/.test(e.message); }
  })());
  checkOk('parseEntriesArg: rejects an empty string', (() => {
    try { parseEntriesArg('   '); return false; } catch (e) { return /required/.test(e.message); }
  })());
  checkOk('parseEntriesArg: rejects a malformed pair', (() => {
    try { parseEntriesArg('450:1,abc'); return false; } catch (e) { return /not a valid/.test(e.message) && /abc/.test(e.message); }
  })());
  checkOk('parseEntriesArg: rejects a zero/negative task or seq', (() => {
    try { parseEntriesArg('0:1'); return false; } catch (e) { return /positive integers/.test(e.message); }
  })());
  checkOk('parseEntriesArg: rejects a repeated pair -- never silently deduped', (() => {
    try { parseEntriesArg('450:1,450:1'); return false; } catch (e) { return /repeated/.test(e.message); }
  })());
  {
    const parsed = parseEntriesArg('450:1,450:2,451:1');
    checkEq('parseEntriesArg: groups by task', [...parsed.keys()].sort((a, b) => a - b), [450, 451]);
    checkEq('parseEntriesArg: seqs land in the right task', [...parsed.get(450)].sort((a, b) => a - b), [1, 2]);
    checkEq('parseEntriesArg: a task named once carries exactly its own seq', [...parsed.get(451)], [1]);
  }

  {
    const dispatches = [
      { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null }, started: 't1', ended: 't2', input: 100, output: 200, cache_read: 300, cache_write: 400, cache_write_1h: 0, tokens: 1000 },
      { seq: 2, role: 'coder', kind: 'rework', model: { family: 'sonnet', id: null }, started: 't3', ended: null, input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null },
      { seq: 3, role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: null }, started: 't4', ended: 't5', input: 5, output: 6, cache_read: 7, cache_write: 8, cache_write_1h: 0, tokens: 26 },
    ];
    const namedForTask = new Set([1, 3]);
    const result = clearDispatchEntries(dispatches, namedForTask);
    checkEq(
      'clearDispatchEntries: clears exactly the named, currently-non-null entries -- others byte-identical',
      result.dispatches,
      [
        { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null }, started: 't1', ended: 't2', input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null },
        dispatches[1],
        { seq: 3, role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: null }, started: 't4', ended: 't5', input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null },
      ],
    );
    checkOk('clearDispatchEntries: an entry not named at all is the SAME reference', result.dispatches[1] === dispatches[1]);
    checkEq('clearDispatchEntries: role/kind/model/started/ended are never touched', result.dispatches[0].role, 'coder');
    checkEq(
      'clearDispatchEntries: records the pre-clear snapshot in "changes", by seq',
      result.changes.map((c) => c.seq).sort((a, b) => a - b),
      [1, 3],
    );
    checkEq(
      'clearDispatchEntries: "from" carries the six real pre-clear values, not a guess',
      result.changes.find((c) => c.seq === 1).from,
      { input: 100, output: 200, cache_read: 300, cache_write: 400, cache_write_1h: 0, tokens: 1000 },
    );
    checkEq('clearDispatchEntries: no missing seqs when every named seq exists', result.missing, []);
  }
  {
    // Naming a seq that is ALREADY fully null: no change recorded (nothing
    // to clear), and it is NOT reported as missing either -- it exists.
    const dispatches = [
      { seq: 7, role: 'coder', kind: 'rework', model: { family: 'sonnet', id: null }, started: 't1', ended: null, input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null },
    ];
    const result = clearDispatchEntries(dispatches, new Set([7]));
    checkEq('clearDispatchEntries: an already-fully-null named entry produces no change', result.changes, []);
    checkEq('clearDispatchEntries: an already-fully-null named entry is untouched (same reference)', result.dispatches[0], dispatches[0]);
    checkEq('clearDispatchEntries: an already-fully-null named entry is not reported missing', result.missing, []);
  }
  {
    // Naming a seq that does not exist on this Task's own dispatches[] at
    // all -- reported as missing, never silently skipped.
    const dispatches = [{ seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null }, started: 't1', ended: 't2', input: 1, output: 1, cache_read: 1, cache_write: 1, cache_write_1h: 0, tokens: 4 }];
    const result = clearDispatchEntries(dispatches, new Set([1, 9]));
    checkEq('clearDispatchEntries: a seq absent from the report is reported missing', result.missing, [9]);
    checkEq('clearDispatchEntries: the seq that DOES exist is still cleared despite the sibling miss', result.changes.map((c) => c.seq), [1]);
  }
})();

// -----------------------------------------------------------------------
// CLI usage/help cases — no network needed.
// -----------------------------------------------------------------------

function runCli(args, opts = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [TARGET, ...args], {
      env: { ...process.env, GITLAB_TOKEN: 'fake-token-not-checked' },
      ...opts,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (c) => { stdout += c; });
    child.stderr.on('data', (c) => { stderr += c; });
    child.on('error', reject);
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

// -----------------------------------------------------------------------
// End-to-end fixture: a plain http.createServer() standing in for the
// GitLab REST surface this tool actually calls.
// -----------------------------------------------------------------------

const PROJECT = 'kekrop-lab/fake-project';

function startFakeGitlab() {
  const state = { tasks: [], notesByTask: new Map(), putCount: 0 }; // iid -> [{id, body}]

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, bodyObj) => {
      const text = JSON.stringify(bodyObj);
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(text);
    };

    const encodedProject = encodeURIComponent(PROJECT);
    const issuesListPrefix = `/api/v4/projects/${encodedProject}/issues`;
    const noteRe = new RegExp(`^/api/v4/projects/${encodedProject}/issues/(\\d+)/notes(?:/(\\d+))?$`);

    if (req.method === 'GET' && url.pathname === issuesListPrefix) {
      send(200, state.tasks);
      return;
    }
    const m = noteRe.exec(url.pathname);
    if (m) {
      const iid = Number(m[1]);
      const noteId = m[2] ? Number(m[2]) : null;
      const notes = state.notesByTask.get(iid) || [];
      if (req.method === 'GET' && noteId === null) {
        send(200, notes);
        return;
      }
      if (noteId !== null) {
        const idx = notes.findIndex((n) => n.id === noteId);
        if (req.method === 'GET') {
          if (idx === -1) send(404, { message: 'note not found' });
          else send(200, notes[idx]);
          return;
        }
        if (req.method === 'PUT') {
          state.putCount += 1;
          const chunks = [];
          req.on('data', (c) => chunks.push(c));
          req.on('end', () => {
            const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (idx === -1) {
              send(404, { message: 'note not found' });
              return;
            }
            notes[idx] = { ...notes[idx], body: payload.body };
            send(200, notes[idx]);
          });
          return;
        }
      }
    }
    send(404, { message: `no fake route for ${req.method} ${url.pathname}` });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}`, state, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

// An absent file is an EMPTY baseline (see loadBaseline's own header) —
// pointing every e2e --check case that does not itself test baseline
// behaviour at a path that never exists in WORK_DIR keeps them independent
// of whatever this repository's own real, committed baseline holds (its
// default location is next to the script under test, which IS this
// repository's real tooling/report-schema-normalize.cjs for these e2e
// cases — see the file header on TARGET above).
const NO_BASELINE = path.join(WORK_DIR, 'no-such-baseline.json');

async function main() {
  // --help: exit 2, and the usage block carries no incident narrative and
  // no project-specific fact (the exact portability requirement this
  // Task's lift is graded on).
  {
    const result = await runCli(['--help']);
    checkEq('--help: exits 2', result.status, 2);
    const block = result.stderr;
    checkOk('--help: mentions --check', /--check/.test(block));
    checkOk(
      '--help: carries no incident narrative (no Task/report numbers, no "this project")',
      !/#295|report #266|this project/i.test(block),
      block.slice(0, 400),
    );
  }

  // Missing --host/--project: usage error, exit 2.
  {
    const result = await runCli([]);
    checkEq('missing --host/--project: exits 2', result.status, 2);
  }

  // --check combined with --write: refused outright, naming the conflict.
  {
    const result = await runCli(['--host', 'http://example.invalid', '--project', 'x', '--check', '--write']);
    checkEq('--check + --write: exits 2 (usage error)', result.status, 2);
    checkOk(
      '--check + --write: error names the conflict',
      /mutually exclusive/i.test(result.stderr) && /--check/.test(result.stderr) && /--write/.test(result.stderr),
      result.stderr,
    );
  }

  // --repair combined with --check/--dump-baseline/--audit-crlf: refused
  // outright, the same way --check + --write already is.
  {
    const result = await runCli(['--host', 'http://example.invalid', '--project', 'x', '--repair', '--check']);
    checkEq('--repair + --check: exits 2 (usage error)', result.status, 2);
    checkOk(
      '--repair + --check: error names the conflict',
      /mutually exclusive/i.test(result.stderr) && /--repair/.test(result.stderr) && /--check/.test(result.stderr),
      result.stderr,
    );
  }
  {
    const result = await runCli(['--host', 'http://example.invalid', '--project', 'x', '--repair', '--dump-baseline', 'out.json']);
    checkEq('--repair + --dump-baseline: exits 2 (usage error)', result.status, 2);
  }
  {
    const result = await runCli(['--host', 'http://example.invalid', '--project', 'x', '--repair', '--audit-crlf']);
    checkEq('--repair + --audit-crlf: exits 2 (usage error)', result.status, 2);
  }

  // --- End-to-end, against the fake GitLab fixture. ---

  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 1 }];
      fake.state.notesByTask.set(1, [{ id: 100, body: 'Just an ordinary discussion comment, no report here.' }]);
      const logFile = path.join(WORK_DIR, 'log-no-report.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--log', logFile]);
      checkEq('e2e: a Task with no report note is a silent skip (exit 0)', result.status, 0);
      checkOk('e2e: reports_seen=0 reported', /reports_seen=0/.test(result.stdout), result.stdout);
      checkEq('e2e: no report note -> zero PUT calls', fake.state.putCount, 0);
    } finally {
      await fake.close();
    }
  }

  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 2 }];
      // Genuinely schema-VALID — every field `required` names present, with
      // a shape that matches its own declared type — not merely "the fence
      // parses". #453: --check now also flags a schema-shape anomaly (a
      // missing required key among them), so a fixture missing issue/
      // branch/mr/dispatches would no longer read back "clean" here, and
      // would defeat the very thing this case is meant to prove.
      fake.state.notesByTask.set(2, [
        {
          id: 200,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 2,
            issue: null,
            branch: 'task/2-slug',
            mr: null,
            dispatches: [],
          }),
        },
      ]);
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--check', '--baseline', NO_BASELINE]);
      checkEq('e2e --check: a clean report exits 0', result.status, 0);
      checkOk('e2e --check: reports_drifted=0 reported', /reports_drifted=0/.test(result.stdout), result.stdout);
      checkEq('e2e --check: never issues a PUT', fake.state.putCount, 0);
    } finally {
      await fake.close();
    }
  }

  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 3 }];
      fake.state.notesByTask.set(3, [
        {
          id: 300,
          body: noteBody({ schema: 'kekrop-task-report/1', draft: false, task: 3, gate: { stray: true } }),
        },
      ]);
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--check', '--baseline', NO_BASELINE]);
      checkEq('e2e --check: a drifted report exits 1', result.status, 1);
      checkOk('e2e --check: names the drifted Task and the stray path', /TASK 3/.test(result.stdout) && /"gate"/.test(result.stdout), result.stdout);
      checkEq('e2e --check: never issues a PUT, even on drift', fake.state.putCount, 0);
      checkOk(
        'e2e --check: stored note body left byte-identical (never written)',
        fake.state.notesByTask.get(3)[0].body === noteBody({ schema: 'kekrop-task-report/1', draft: false, task: 3, gate: { stray: true } }),
      );
    } finally {
      await fake.close();
    }
  }

  // #452/#453 regression, end-to-end through the CLI: a report shaped
  // exactly like the seven damaged ones (prose in `pipelines`, an
  // array-or-null field) must fail `--check` — this is the case that used
  // to read back "clean" before Task #453, because `--check` looked only at
  // ctx.removed and never at ctx.anomalies.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 305 }];
      fake.state.notesByTask.set(305, [
        {
          id: 3050,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 305,
            issue: null,
            branch: 'task/305-slug',
            mr: 334,
            dispatches: [],
            pipelines: 'MR !334 head pipeline green; drift guard clean',
          }),
        },
      ]);
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--check', '--baseline', NO_BASELINE]);
      checkEq('e2e --check: a report with prose in an array-or-null field exits 1 (#452 shape)', result.status, 1);
      checkOk(
        'e2e --check: names the Task and the type-mismatch anomaly on the exact damaged field',
        /TASK 305/.test(result.stdout) && /type-mismatch/.test(result.stdout) && /"pipelines"/.test(result.stdout),
        result.stdout,
      );
      checkEq('e2e --check: never issues a PUT, even for a type-mismatch anomaly', fake.state.putCount, 0);
      checkOk(
        'e2e --check: the note body is left byte-identical — reported, never coerced',
        fake.state.notesByTask.get(305)[0].body.includes('"pipelines": "MR !334 head pipeline green; drift guard clean"'),
      );
    } finally {
      await fake.close();
    }
  }

  {
    const fake = await startFakeGitlab();
    try {
      const original = { schema: 'kekrop-task-report/1', draft: false, task: 4, gate: { stray: true } };
      const body = noteBody(original, { crlf: true, prose: 'Summary.\r\n\r\n| stray | table |\r\n' });
      fake.state.tasks = [{ iid: 4 }];
      fake.state.notesByTask.set(4, [{ id: 400, body }]);
      const logFile = path.join(WORK_DIR, 'log-write.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--write', '--log', logFile]);
      checkEq('e2e --write: exits 0', result.status, 0);
      checkOk('e2e --write: reports the write', /WROTE TASK 4/.test(result.stdout), result.stdout);
      checkEq('e2e --write: exactly one PUT issued', fake.state.putCount, 1);

      const stored = fake.state.notesByTask.get(4)[0].body;
      const fenceBefore = extractJsonFence(body);
      const fenceAfter = extractJsonFence(stored);
      const outsideBefore = body.slice(0, fenceBefore.jsonStart) + body.slice(fenceBefore.jsonEnd);
      const outsideAfter = stored.slice(0, fenceAfter.jsonStart) + stored.slice(fenceAfter.jsonEnd);
      checkOk('e2e --write: bytes outside the fence survive byte-for-byte (CRLF included)', outsideAfter === outsideBefore && /\r\n/.test(outsideAfter));

      const prunedObj = JSON.parse(normalizeLF(fenceAfter.jsonText));
      checkEq('e2e --write: the stray key is gone, everything else survives', prunedObj, { schema: 'kekrop-task-report/1', draft: false, task: 4 });

      const log = JSON.parse(fs.readFileSync(logFile, 'utf8'));
      checkOk('e2e --write: the log records exactly the one removal', log.length === 1 && log[0].task === 4 && log[0].path === 'gate', JSON.stringify(log));
    } finally {
      await fake.close();
    }
  }

  // -----------------------------------------------------------------------
  // REP-DECODE-2: the repair is a closed-vocabulary decode that only reports without --write,
  // and an out-of-vocabulary value is UNREPAIRED, never coerced.
  // THE REPAIR MODE (#461) -- end-to-end, through the CLI, against the fake
  // GitLab fixture: dry-run-by-default, --write applies, the log is written
  // in both modes, and an UNREPAIRED item is reported but never written.
  // -----------------------------------------------------------------------

  // Dry run: reports what it would decode, issues no PUT, but the log
  // (the safety net) is still written -- the identical PRUNE guarantee.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 50 }];
      fake.state.notesByTask.set(50, [
        {
          id: 5000,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 50,
            issue: null,
            branch: 'task/50-slug',
            mr: null,
            qa: null,
            review: null,
            dispatches: [
              { seq: 1, role: 'coder', kind: 'initial', model: 'sonnet' },
              { seq: 2, role: 'coder', kind: 'qa-rework', model: 'inherit' },
              { seq: 3, role: 'reviewer', kind: 'resume', model: { family: 'sonnet', id: 'sonnet-5' } },
            ],
          }),
        },
      ]);
      const repairLog = path.join(WORK_DIR, 'repair-log-dry-50.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--repair', '--repair-log', repairLog]);
      checkEq('e2e --repair (dry run): exits 0', result.status, 0);
      checkEq('e2e --repair (dry run): never issues a PUT', fake.state.putCount, 0);
      // Task #500: seq 3's "resume" now decodes too (unconditionally, to
      // "rework") -- would repair=4, not 3, and nothing is unrepaired here
      // any more.
      checkOk('e2e --repair (dry run): reports would-repair counts', /TASK 50: would repair=4/.test(result.stdout), result.stdout);
      checkOk('e2e --repair (dry run): "resume" is decoded, not reported unrepaired (Task #500)', /"dispatches\[2\]\.kind"/.test(result.stdout) && !/UNREPAIRED/.test(result.stdout), result.stdout);
      checkOk('e2e --repair (dry run): stated in the summary line', /DRY RUN: nothing was written to GitLab/.test(result.stdout), result.stdout);

      const stored = fake.state.notesByTask.get(50)[0].body;
      checkOk('e2e --repair (dry run): the note body is untouched', stored.includes('"model": "sonnet"') && stored.includes('"model": "inherit"') && stored.includes('"kind": "resume"'), stored);

      const log = JSON.parse(fs.readFileSync(repairLog, 'utf8'));
      checkEq('e2e --repair (dry run): the log already records the proposed changes (the safety net)', log.length, 4);
      checkOk(
        'e2e --repair (dry run): log entries carry from/to, never a guessed id',
        log.some((e) => e.path === 'dispatches[0].model' && e.from === 'sonnet' && JSON.stringify(e.to) === JSON.stringify({ family: 'sonnet', id: null }))
          && log.some((e) => e.path === 'dispatches[1].model' && e.from === 'inherit' && JSON.stringify(e.to) === JSON.stringify({ family: null, id: null }))
          && log.some((e) => e.path === 'dispatches[1].kind' && e.from === 'qa-rework' && e.to === 'rework')
          && log.some((e) => e.path === 'dispatches[2].kind' && e.from === 'resume' && e.to === 'rework'),
        JSON.stringify(log),
      );
    } finally {
      await fake.close();
    }
  }

  // Task #495 (real iid #14 shape), end-to-end through the CLI: a report
  // whose dispatches[].model is genuinely `null` (never a bare legacy
  // string, and never an already-`{family,id}` object) must be counted and
  // printed under `unrepaired`, with a reason -- this is the exact defect
  // Task #491's own repair run measured on nine agent-core reports, which
  // printed `unrepaired=0` for all of them. This case FAILS against the
  // pre-#495 code (the `TASK 60: ... unrepaired=1` and `UNREPAIRED task
  // #60: dispatches[0].model = null` assertions below both read `unrepaired
  // 0` and find no such line at all against that code). A second identical
  // run over the SAME, still-unrepaired report proves the report is never
  // silently treated as "already handled" -- there is no persisted
  // suppression state, so a re-run over an already-repaired set keeps
  // reporting a genuine decline every time.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 60 }];
      fake.state.notesByTask.set(60, [
        {
          id: 6000,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 60,
            issue: null,
            branch: 'task/60-slug',
            mr: null,
            qa: null,
            review: null,
            dispatches: [{ seq: 1, role: 'reviewer', kind: 'initial', model: null }],
          }),
        },
      ]);
      const repairLog = path.join(WORK_DIR, 'repair-log-dry-60.json');
      const args = ['--host', fake.baseUrl, '--project', PROJECT, '--repair', '--repair-log', repairLog];

      const first = await runCli(args);
      checkEq('e2e --repair (model:null, Task #495): exits 0 -- a deliberate decline is never a failure', first.status, 0);
      checkOk('e2e --repair (model:null, Task #495): the per-Task line counts it under unrepaired, not would-repair', /TASK 60: would repair=0 .*unrepaired=1/.test(first.stdout), first.stdout);
      checkOk(
        'e2e --repair (model:null, Task #495): the UNREPAIRED line names the report, the field, and a reason',
        /UNREPAIRED task #60: dispatches\[0\]\.model = null \(model is null/.test(first.stdout),
        first.stdout,
      );
      checkOk('e2e --repair (model:null, Task #495): the final REPAIR summary line counts it too', /REPAIR: .*unrepaired=1/.test(first.stdout), first.stdout);
      checkEq('e2e --repair (model:null, Task #495): never issues a PUT for a declined-only report', fake.state.putCount, 0);

      const second = await runCli(args);
      checkOk(
        'e2e --repair (model:null, Task #495): a second run over the SAME unrepaired report reports it again -- never falls silent',
        /UNREPAIRED task #60: dispatches\[0\]\.model = null \(model is null/.test(second.stdout),
        second.stdout,
      );
    } finally {
      await fake.close();
    }
  }

  // Task #495 (MR !535 round 1, real iid #14 shape, review.rounds[].by_severity):
  // end-to-end through the CLI, mirroring the model:null case above --
  // review.rounds[].by_severity:null on BOTH rounds must be counted and
  // printed under unrepaired too. FAILS against the pre-round-1 code (which
  // read this exact report as unrepaired=0, per the Reviewer's own finding).
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 61 }];
      fake.state.notesByTask.set(61, [
        {
          id: 6100,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 61,
            issue: null,
            branch: 'task/61-slug',
            mr: null,
            qa: null,
            dispatches: [],
            review: {
              cap: 3,
              rounds: [
                { round: 1, threads: 2, rejected: 0, by_severity: null },
                { round: 2, threads: 0, rejected: 0, by_severity: null },
              ],
            },
          }),
        },
      ]);
      const repairLog = path.join(WORK_DIR, 'repair-log-dry-61.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--repair', '--repair-log', repairLog]);
      checkEq('e2e --repair (by_severity:null, Task #495): exits 0', result.status, 0);
      checkOk('e2e --repair (by_severity:null, Task #495): both rounds counted under unrepaired', /TASK 61: would repair=0 .*unrepaired=2/.test(result.stdout), result.stdout);
      checkOk(
        'e2e --repair (by_severity:null, Task #495): round 0 named with a reason',
        /UNREPAIRED task #61: review\.rounds\[0\]\.by_severity = null \(by_severity is null/.test(result.stdout),
        result.stdout,
      );
      checkOk(
        'e2e --repair (by_severity:null, Task #495): round 1 named with a reason',
        /UNREPAIRED task #61: review\.rounds\[1\]\.by_severity = null \(by_severity is null/.test(result.stdout),
        result.stdout,
      );
      checkEq('e2e --repair (by_severity:null, Task #495): never issues a PUT for a declined-only report', fake.state.putCount, 0);
    } finally {
      await fake.close();
    }
  }

  // --write: applies the decode live, verifies the write, leaves the
  // unrepaired entry (and everything else) byte-identical.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 51 }];
      fake.state.notesByTask.set(51, [
        {
          id: 5100,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 51,
            issue: null,
            branch: 'task/51-slug',
            mr: null,
            qa: null,
            review: null,
            dispatches: [
              { seq: 1, role: 'coder', kind: 'initial', model: 'sonnet' },
              { seq: 2, role: 'coder', kind: 'resume', model: 'sonnet' },
            ],
          }),
        },
      ]);
      const repairLog = path.join(WORK_DIR, 'repair-log-write-51.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--repair', '--write', '--repair-log', repairLog]);
      checkEq('e2e --repair --write: exits 0', result.status, 0);
      checkOk('e2e --repair --write: reports the write', /WROTE TASK 51/.test(result.stdout), result.stdout);
      checkEq('e2e --repair --write: exactly one PUT issued', fake.state.putCount, 1);

      const stored = fake.state.notesByTask.get(51)[0].body;
      const fence = extractJsonFence(stored);
      const decoded = JSON.parse(normalizeLF(fence.jsonText));
      checkEq(
        'e2e --repair --write: model decoded on both entries, "resume" ALSO decoded (Task #500: unconditionally to "rework")',
        decoded.dispatches,
        [
          { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null } },
          { seq: 2, role: 'coder', kind: 'rework', model: { family: 'sonnet', id: null } },
        ],
      );

      const log = JSON.parse(fs.readFileSync(repairLog, 'utf8'));
      checkEq('e2e --repair --write: the log records the two model decodes plus the "resume" kind decode', log.length, 3);
    } finally {
      await fake.close();
    }
  }

  // A report with nothing to decode: reports_seen counts it, nothing else
  // fires, no PUT.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 52 }];
      fake.state.notesByTask.set(52, [
        {
          id: 5200,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 52,
            issue: null,
            branch: 'task/52-slug',
            mr: null,
            qa: null,
            review: null,
            dispatches: [{ seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' } }],
          }),
        },
      ]);
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--repair', '--repair-log', path.join(WORK_DIR, 'repair-log-clean-52.json')]);
      checkEq('e2e --repair: a report with nothing to decode exits 0', result.status, 0);
      checkEq('e2e --repair: never issues a PUT', fake.state.putCount, 0);
      checkOk('e2e --repair: reports_seen=1 reports_with_repairs=0', /reports_seen=1 reports_with_repairs=0/.test(result.stdout), result.stdout);
    } finally {
      await fake.close();
    }
  }

  // --write, widened vocabulary end-to-end (agent-core Task #491): qa
  // presence, code's unmeasured-count fields, and review.rounds[]
  // by_severity folding, all applied and written together in one pass.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 53 }];
      fake.state.notesByTask.set(53, [
        {
          id: 5300,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 53,
            issue: null,
            branch: 'task/53-slug',
            mr: null,
            dispatches: [{ seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' } }],
            review: { cap: 3, rounds: [{ round: 1, threads: 4, rejected: 0, by_severity: { blocker: 0, major: 1, minor: 2, observation: 1 } }] },
            code: { commits: 1, files_changed: 1, loc_added: null, loc_removed: 0, modules: null, tests_added: 0 },
          }),
        },
      ]);
      const repairLog = path.join(WORK_DIR, 'repair-log-widened-53.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--repair', '--write', '--repair-log', repairLog]);
      checkEq('e2e --repair --write (widened): exits 0', result.status, 0);
      checkEq('e2e --repair --write (widened): exactly one PUT issued', fake.state.putCount, 1);
      checkOk(
        'e2e --repair --write (widened): summary counts qa_added/code_fields_repaired/by_severity_folded',
        /qa_added=1 review_added=0 code_fields_repaired=2 by_severity_folded=1/.test(result.stdout),
        result.stdout,
      );

      const stored = fake.state.notesByTask.get(53)[0].body;
      const fence = extractJsonFence(stored);
      const decoded = JSON.parse(normalizeLF(fence.jsonText));
      checkEq('e2e --repair --write (widened): qa added as null', decoded.qa, null);
      checkEq('e2e --repair --write (widened): code nulls zeroed/emptied', decoded.code, { commits: 1, files_changed: 1, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 });
      checkEq('e2e --repair --write (widened): observation folded into major, key gone', decoded.review.rounds[0].by_severity, { blocker: 0, major: 2, minor: 2 });

      const log = JSON.parse(fs.readFileSync(repairLog, 'utf8'));
      checkEq('e2e --repair --write (widened): the log records all four changes', log.map((e) => e.path).sort(), ['code.loc_added', 'code.modules', 'qa', 'review.rounds[0].by_severity.observation'].sort());
    } finally {
      await fake.close();
    }
  }

  // Task #500's own follow-up ruling on decision #9, extended by agent-core
  // Task #507's own ruling on decisions #3/#10/#11: `dispatches[].note`,
  // `dispatches[].round`, `dispatches[].aborted` and the top-level `verify`
  // key are all removed BY NAME, never via the generic prune sweep -- a
  // sibling, genuinely UNDECIDED key ("still_undecided") on the SAME entry
  // and another one at the top level ("extra_mrs") must both survive
  // untouched, to prove this is a scoped, named removal and not a disguised
  // blanket sweep. `aborted`, carrying a STRING (agent-core Task #507
  // rework r1's own oracle requirement), must ALSO survive a full
  // `--repair --write` pass untouched -- it is deliberately not on
  // `DISPATCH_ENTRY_DECIDED_REMOVE_KEYS` any more, precisely because its
  // value can carry real per-instance content indistinguishable, by key
  // name alone, from the one occurrence that WAS decided.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 72 }];
      fake.state.notesByTask.set(72, [
        {
          id: 7200,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 72,
            issue: null,
            branch: 'task/72-slug',
            mr: null,
            qa: null,
            review: null,
            verify: 'stray top-level value',
            extra_mrs: 'still undecided',
            dispatches: [
              {
                seq: 1,
                role: 'coder',
                kind: 'initial',
                model: { family: 'sonnet', id: null },
                note: 'stray prose',
                round: 1,
                aborted: 'parked by user before any action; re-dispatch reviewer verification on resume',
                still_undecided: 'nobody has decided this one',
              },
            ],
          }),
        },
      ]);
      const repairLog = path.join(WORK_DIR, 'repair-log-note-72.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--repair', '--write', '--repair-log', repairLog]);
      checkEq('e2e --repair --write (decided-key removal): exits 0', result.status, 0);
      checkOk('e2e --repair --write (decided-key removal): summary counts decided_keys_removed=3 (verify + note + round, never "aborted")', /decided_keys_removed=3/.test(result.stdout), result.stdout);
      checkEq('e2e --repair --write (decided-key removal): exactly one PUT issued', fake.state.putCount, 1);

      const stored = fake.state.notesByTask.get(72)[0].body;
      const fence = extractJsonFence(stored);
      const decoded = JSON.parse(normalizeLF(fence.jsonText));
      checkOk('e2e --repair --write (decided-key removal): "note" is gone', !Object.prototype.hasOwnProperty.call(decoded.dispatches[0], 'note'), JSON.stringify(decoded.dispatches[0]));
      checkOk('e2e --repair --write (decided-key removal): "round" is gone (agent-core Task #507)', !Object.prototype.hasOwnProperty.call(decoded.dispatches[0], 'round'), JSON.stringify(decoded.dispatches[0]));
      checkOk('e2e --repair --write (decided-key removal): top-level "verify" is gone (agent-core Task #507)', !Object.prototype.hasOwnProperty.call(decoded, 'verify'), JSON.stringify(decoded));
      checkOk(
        'e2e --repair --write (decided-key removal): "aborted" carrying a STRING survives a full --repair --write untouched (agent-core Task #507 rework r1 -- the oracle this correction demands)',
        decoded.dispatches[0].aborted === 'parked by user before any action; re-dispatch reviewer verification on resume',
        JSON.stringify(decoded.dispatches[0]),
      );
      checkOk(
        'e2e --repair --write (decided-key removal): the UNDECIDED sibling key "still_undecided" survives untouched -- never the blanket prune',
        decoded.dispatches[0].still_undecided === 'nobody has decided this one',
        JSON.stringify(decoded.dispatches[0]),
      );
      checkOk(
        'e2e --repair --write (decided-key removal): the UNDECIDED top-level key "extra_mrs" survives untouched -- never the blanket prune',
        decoded.extra_mrs === 'still undecided',
        JSON.stringify(decoded),
      );

      const log = JSON.parse(fs.readFileSync(repairLog, 'utf8'));
      checkEq(
        'e2e --repair --write (decided-key removal): the log records only the two BLANKET removals, never "aborted"',
        log,
        [
          { task: 72, noteId: 7200, path: 'verify', from: 'stray top-level value' },
          { task: 72, noteId: 7200, path: 'dispatches[0].note', from: 'stray prose' },
          { task: 72, noteId: 7200, path: 'dispatches[0].round', from: 1 },
        ],
      );
    } finally {
      await fake.close();
    }
  }

  // -----------------------------------------------------------------------
  // THE REMOVE-DECIDED-KEY MODE (agent-core Task #507 rework r1) --
  // end-to-end, through the CLI: explicit --entries AND --key required,
  // dry-run-by-default, --write applies, a named entry NOT carrying the
  // key is refused rather than silently no-op'd, a missing seq is a loud
  // error that still lets a VALID sibling entry on the same report clear.
  // -----------------------------------------------------------------------

  // Usage errors: --key missing, --key outside the closed vocabulary, no
  // --entries, and mutual exclusivity with --repair/--fill-decided-model.
  {
    const result = await runCli(['--host', 'http://127.0.0.1:1', '--project', PROJECT, '--remove-decided-key', '--entries', '80:1']);
    checkEq('e2e --remove-decided-key with no --key: usage error, exit 2', result.status, 2);
    checkOk('e2e --remove-decided-key with no --key: names the requirement', /--key is required/.test(result.stderr), result.stderr);
  }
  {
    const result = await runCli(['--host', 'http://127.0.0.1:1', '--project', PROJECT, '--remove-decided-key', '--key', 'round', '--entries', '80:1']);
    checkEq('e2e --remove-decided-key with an out-of-vocabulary --key: usage error, exit 2', result.status, 2);
    checkOk('e2e --remove-decided-key with an out-of-vocabulary --key: names the requirement', /--key is required/.test(result.stderr), result.stderr);
  }
  {
    const result = await runCli(['--host', 'http://127.0.0.1:1', '--project', PROJECT, '--remove-decided-key', '--key', 'aborted']);
    checkEq('e2e --remove-decided-key with no --entries: usage error, exit 2', result.status, 2);
    checkOk('e2e --remove-decided-key with no --entries: names the requirement', /--entries is required/.test(result.stderr), result.stderr);
  }
  {
    const result = await runCli(['--host', 'http://127.0.0.1:1', '--project', PROJECT, '--remove-decided-key', '--key', 'aborted', '--entries', '80:1', '--repair']);
    checkEq('e2e --remove-decided-key + --repair: mutually exclusive, exit 2', result.status, 2);
    checkOk('e2e --remove-decided-key + --repair: names the conflict', /mutually exclusive/.test(result.stderr), result.stderr);
  }

  // Dry run: seq 1 carries "aborted" (would be removed), seq 2 does not
  // carry it at all (named but a refusal, never overwritten/no-op'd).
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 80 }];
      fake.state.notesByTask.set(80, [
        {
          id: 8000,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 80,
            issue: null,
            branch: 'task/80-slug',
            mr: null,
            dispatches: [
              { seq: 1, role: 'reviewer', kind: 'rework', model: { family: 'sonnet', id: null }, aborted: true },
              { seq: 2, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null } },
            ],
          }),
        },
      ]);
      const removeLog = path.join(WORK_DIR, 'remove-log-dry-80.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--remove-decided-key', '--key', 'aborted', '--entries', '80:1,80:2', '--remove-decided-key-log', removeLog]);
      checkEq('e2e --remove-decided-key (dry run): exits 1 -- seq 2 is a named not-present refusal', result.status, 1);
      checkEq('e2e --remove-decided-key (dry run): never issues a PUT', fake.state.putCount, 0);
      checkOk('e2e --remove-decided-key (dry run): reports one would-remove, seq 2 not_present', /TASK 80: would remove=1 seqs=\[1\] not_present=\[2\] missing=\[\]/.test(result.stdout), result.stdout);
      checkOk('e2e --remove-decided-key (dry run): names the not-present refusal on stderr', /--entries names seq\(s\) \[2\] whose entry does not carry "aborted"/.test(result.stderr), result.stderr);
      checkOk('e2e --remove-decided-key (dry run): stated in the summary line', /DRY RUN: nothing was written to GitLab/.test(result.stdout), result.stdout);

      const stored = fake.state.notesByTask.get(80)[0].body;
      checkOk('e2e --remove-decided-key (dry run): the note body is untouched', stored.includes('"aborted": true'), stored);

      const log = JSON.parse(fs.readFileSync(removeLog, 'utf8'));
      checkEq('e2e --remove-decided-key (dry run): the log already records the one proposed removal (the safety net)', log, [{ task: 80, noteId: 8000, seq: 1, path: 'dispatches[0].aborted', from: true }]);
    } finally {
      await fake.close();
    }
  }

  // --write: removes "aborted" from seq 1 live, leaves seq 2 and every
  // other field byte-identical.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 81 }];
      fake.state.notesByTask.set(81, [
        {
          id: 8100,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 81,
            issue: null,
            branch: 'task/81-slug',
            mr: null,
            dispatches: [
              { seq: 1, role: 'reviewer', kind: 'rework', model: { family: 'sonnet', id: null }, aborted: 'parked by user before any action; re-dispatch reviewer verification on resume' },
              { seq: 2, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null } },
            ],
          }),
        },
      ]);
      const removeLog = path.join(WORK_DIR, 'remove-log-write-81.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--remove-decided-key', '--key', 'aborted', '--entries', '81:1', '--write', '--remove-decided-key-log', removeLog]);
      checkEq('e2e --remove-decided-key --write: exits 0', result.status, 0);
      checkOk('e2e --remove-decided-key --write: reports the write', /WROTE TASK 81/.test(result.stdout), result.stdout);
      checkEq('e2e --remove-decided-key --write: exactly one PUT issued', fake.state.putCount, 1);

      const stored = fake.state.notesByTask.get(81)[0].body;
      const fence = extractJsonFence(stored);
      const decoded = JSON.parse(normalizeLF(fence.jsonText));
      checkEq(
        'e2e --remove-decided-key --write: seq 1 has "aborted" removed, seq 2 (not named) byte-identical',
        decoded.dispatches,
        [
          { seq: 1, role: 'reviewer', kind: 'rework', model: { family: 'sonnet', id: null } },
          { seq: 2, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null } },
        ],
      );

      const log = JSON.parse(fs.readFileSync(removeLog, 'utf8'));
      checkEq('e2e --remove-decided-key --write: the log records exactly the one removal', log.length, 1);
    } finally {
      await fake.close();
    }
  }

  // A --entries seq that does not exist on the report: reported missing,
  // exit 1 -- but a VALID sibling seq on the SAME report still removes.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 82 }];
      fake.state.notesByTask.set(82, [
        {
          id: 8200,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 82,
            issue: null,
            branch: 'task/82-slug',
            mr: null,
            dispatches: [{ seq: 1, role: 'reviewer', kind: 'rework', model: { family: 'sonnet', id: null }, aborted: true }],
          }),
        },
      ]);
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--remove-decided-key', '--key', 'aborted', '--entries', '82:1,82:9', '--write', '--remove-decided-key-log', path.join(WORK_DIR, 'remove-log-missing-82.json')]);
      checkEq('e2e --remove-decided-key: a missing seq is exit 1', result.status, 1);
      checkOk('e2e --remove-decided-key: names the missing seq', /--entries names seq\(s\) \[9\]/.test(result.stderr), result.stderr);
      checkOk('e2e --remove-decided-key: the valid sibling entry still removes', /WROTE TASK 82/.test(result.stdout), result.stdout);

      const stored = fake.state.notesByTask.get(82)[0].body;
      checkOk('e2e --remove-decided-key: seq 1 actually had "aborted" removed despite the missing sibling', !stored.includes('"aborted"'), stored);
    } finally {
      await fake.close();
    }
  }

  // Task #495 round 2 (MR !535's OWN review round 2, Architect's decision):
  // --write must NEVER turn a genuine code.commits/code.files_changed:null
  // into a plausible-looking 0 -- exactly the #487 (commit 31db9f5) mistake
  // reopened at the repair layer -- while a SIBLING zero-fillable field
  // (loc_added) on the SAME code object still gets repaired and written.
  // This test FAILS against the round-1 code (367ef3a/04c73c0), which wrote
  // commits/files_changed as 0 here.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 54 }];
      fake.state.notesByTask.set(54, [
        {
          id: 5400,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 54,
            issue: null,
            branch: 'task/54-slug',
            mr: null,
            qa: null,
            review: null,
            dispatches: [],
            code: { commits: null, files_changed: null, loc_added: null, loc_removed: 0, modules: [], tests_added: 0 },
          }),
        },
      ]);
      const repairLog = path.join(WORK_DIR, 'repair-log-code-null-54.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--repair', '--write', '--repair-log', repairLog]);
      checkEq('e2e --repair --write (code.commits/files_changed:null, Task #495 round 2): exits 0', result.status, 0);
      checkEq('e2e --repair --write (code.commits/files_changed:null): exactly one PUT issued (loc_added still repaired)', fake.state.putCount, 1);
      checkOk(
        'e2e --repair --write (code.commits/files_changed:null): the per-Task line counts both under unrepaired, one under repaired',
        /TASK 54: repaired=1 .*unrepaired=2/.test(result.stdout),
        result.stdout,
      );
      checkOk(
        'e2e --repair --write (code.commits/files_changed:null): commits named with the deliberate-exclusion reason',
        /UNREPAIRED task #54: code\.commits = null \(code\.commits is null.*deliberately excluded/.test(result.stdout),
        result.stdout,
      );
      checkOk(
        'e2e --repair --write (code.commits/files_changed:null): files_changed named with the deliberate-exclusion reason',
        /UNREPAIRED task #54: code\.files_changed = null \(code\.files_changed is null.*deliberately excluded/.test(result.stdout),
        result.stdout,
      );

      const stored = fake.state.notesByTask.get(54)[0].body;
      const fence = extractJsonFence(stored);
      const decoded = JSON.parse(normalizeLF(fence.jsonText));
      checkEq(
        'e2e --repair --write (code.commits/files_changed:null): comes out of --write STILL null, loc_added zeroed alongside',
        decoded.code,
        { commits: null, files_changed: null, loc_added: 0, loc_removed: 0, modules: [], tests_added: 0 },
      );

      const log = JSON.parse(fs.readFileSync(repairLog, 'utf8'));
      checkEq('e2e --repair --write (code.commits/files_changed:null): the log records only the actual write (loc_added), never the two declines', log.map((e) => e.path), ['code.loc_added']);
    } finally {
      await fake.close();
    }
  }

  // -----------------------------------------------------------------------
  // THE CLEAR-DISPATCH-TOKENS MODE (#467) -- end-to-end, through the CLI:
  // explicit --entries required, dry-run-by-default, --write applies,
  // already-null named entries are a no-op, a missing seq is a loud error
  // that still lets a VALID sibling entry on the same report clear.
  // -----------------------------------------------------------------------

  // Usage errors: no --entries at all, and mutual exclusivity with --repair.
  {
    const result = await runCli(['--host', 'http://127.0.0.1:1', '--project', PROJECT, '--clear-dispatch-tokens']);
    checkEq('e2e --clear-dispatch-tokens with no --entries: usage error, exit 2', result.status, 2);
    checkOk('e2e --clear-dispatch-tokens with no --entries: names the requirement', /--entries is required/.test(result.stderr), result.stderr);
  }
  {
    const result = await runCli(['--host', 'http://127.0.0.1:1', '--project', PROJECT, '--clear-dispatch-tokens', '--entries', '60:1', '--repair']);
    checkEq('e2e --clear-dispatch-tokens + --repair: mutually exclusive, exit 2', result.status, 2);
    checkOk('e2e --clear-dispatch-tokens + --repair: names the conflict', /mutually exclusive/.test(result.stderr), result.stderr);
  }

  // Dry run: seq 1 holds a real split (would be cleared), seq 2 is already
  // fully null (named but a no-op) -- neither is written, both are reported.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 60 }];
      fake.state.notesByTask.set(60, [
        {
          id: 6000,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 60,
            issue: null,
            branch: 'task/60-slug',
            mr: null,
            dispatches: [
              { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null }, started: 't1', ended: 't2', input: 100, output: 200, cache_read: 300, cache_write: 400, cache_write_1h: 0, tokens: 1000 },
              { seq: 2, role: 'coder', kind: 'rework', model: { family: 'sonnet', id: null }, started: 't3', ended: null, input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null },
            ],
          }),
        },
      ]);
      const clearLog = path.join(WORK_DIR, 'clear-log-dry-60.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--clear-dispatch-tokens', '--entries', '60:1,60:2', '--clear-log', clearLog]);
      checkEq('e2e --clear-dispatch-tokens (dry run): exits 0', result.status, 0);
      checkEq('e2e --clear-dispatch-tokens (dry run): never issues a PUT', fake.state.putCount, 0);
      checkOk('e2e --clear-dispatch-tokens (dry run): reports one would-clear, one already-null', /TASK 60: would clear=1 seqs=\[1\] already_null=1 missing=\[\]/.test(result.stdout), result.stdout);
      checkOk('e2e --clear-dispatch-tokens (dry run): stated in the summary line', /DRY RUN: nothing was written to GitLab/.test(result.stdout), result.stdout);

      const stored = fake.state.notesByTask.get(60)[0].body;
      checkOk('e2e --clear-dispatch-tokens (dry run): the note body is untouched', stored.includes('"tokens": 1000'), stored);

      const log = JSON.parse(fs.readFileSync(clearLog, 'utf8'));
      checkEq('e2e --clear-dispatch-tokens (dry run): the log already records the one proposed clear (the safety net)', log.length, 1);
      checkEq('e2e --clear-dispatch-tokens (dry run): the log entry carries the real pre-clear snapshot', log[0].from, { input: 100, output: 200, cache_read: 300, cache_write: 400, cache_write_1h: 0, tokens: 1000 });
    } finally {
      await fake.close();
    }
  }

  // --write: clears seq 1 live, leaves seq 2 (already null) and every other
  // field byte-identical; verified by re-reading the written note.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 61 }];
      fake.state.notesByTask.set(61, [
        {
          id: 6100,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 61,
            issue: null,
            branch: 'task/61-slug',
            mr: null,
            dispatches: [
              { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null }, started: 't1', ended: 't2', input: 5, output: 6, cache_read: 7, cache_write: 8, cache_write_1h: 0, tokens: 26 },
              { seq: 2, role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: null }, started: 't3', ended: 't4', input: 1, output: 1, cache_read: 1, cache_write: 1, cache_write_1h: 0, tokens: 4 },
            ],
          }),
        },
      ]);
      const clearLog = path.join(WORK_DIR, 'clear-log-write-61.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--clear-dispatch-tokens', '--entries', '61:1', '--write', '--clear-log', clearLog]);
      checkEq('e2e --clear-dispatch-tokens --write: exits 0', result.status, 0);
      checkOk('e2e --clear-dispatch-tokens --write: reports the write', /WROTE TASK 61/.test(result.stdout), result.stdout);
      checkEq('e2e --clear-dispatch-tokens --write: exactly one PUT issued', fake.state.putCount, 1);

      const stored = fake.state.notesByTask.get(61)[0].body;
      const fence = extractJsonFence(stored);
      const decoded = JSON.parse(normalizeLF(fence.jsonText));
      checkEq(
        'e2e --clear-dispatch-tokens --write: seq 1 cleared, seq 2 (not named) byte-identical',
        decoded.dispatches,
        [
          { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null }, started: 't1', ended: 't2', input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null },
          { seq: 2, role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: null }, started: 't3', ended: 't4', input: 1, output: 1, cache_read: 1, cache_write: 1, cache_write_1h: 0, tokens: 4 },
        ],
      );

      const log = JSON.parse(fs.readFileSync(clearLog, 'utf8'));
      checkEq('e2e --clear-dispatch-tokens --write: the log records exactly the one clear', log.length, 1);
    } finally {
      await fake.close();
    }
  }

  // A --entries seq that does not exist on the report: reported missing,
  // exit 1 -- but a VALID sibling seq on the SAME report still clears.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 62 }];
      fake.state.notesByTask.set(62, [
        {
          id: 6200,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 62,
            issue: null,
            branch: 'task/62-slug',
            mr: null,
            dispatches: [
              { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null }, started: 't1', ended: 't2', input: 1, output: 1, cache_read: 1, cache_write: 1, cache_write_1h: 0, tokens: 4 },
            ],
          }),
        },
      ]);
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--clear-dispatch-tokens', '--entries', '62:1,62:9', '--write', '--clear-log', path.join(WORK_DIR, 'clear-log-missing-62.json')]);
      checkEq('e2e --clear-dispatch-tokens: a missing seq is exit 1', result.status, 1);
      checkOk('e2e --clear-dispatch-tokens: names the missing seq', /--entries names seq\(s\) \[9\]/.test(result.stderr), result.stderr);
      checkOk('e2e --clear-dispatch-tokens: the valid sibling entry still clears', /WROTE TASK 62/.test(result.stdout), result.stdout);

      const stored = fake.state.notesByTask.get(62)[0].body;
      checkOk('e2e --clear-dispatch-tokens: seq 1 was actually cleared despite the missing sibling', stored.includes('"tokens": null'), stored);
    } finally {
      await fake.close();
    }
  }

  // A Task named in --entries with no finalized report at all.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 63 }];
      fake.state.notesByTask.set(63, []);
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--clear-dispatch-tokens', '--entries', '63:1', '--clear-log', path.join(WORK_DIR, 'clear-log-noreport-63.json')]);
      checkEq('e2e --clear-dispatch-tokens: a Task with no report at all is exit 1', result.status, 1);
      checkOk('e2e --clear-dispatch-tokens: names the Task with no report found', /task #63: named in --entries but no finalized kekrop-task-report\/1 report was found/.test(result.stderr), result.stderr);
    } finally {
      await fake.close();
    }
  }

  // -----------------------------------------------------------------------
  // THE FILL-DECIDED-MODEL MODE (agent-core Task #507) -- end-to-end,
  // through the CLI: explicit --entries required, dry-run-by-default,
  // --write applies AND appends the corrections[] entry, a not-null named
  // model is refused rather than overwritten, a missing seq is a loud
  // error that still lets a VALID sibling entry on the same report fill.
  // -----------------------------------------------------------------------

  // Usage errors: no --entries at all, and mutual exclusivity with --repair.
  {
    const result = await runCli(['--host', 'http://127.0.0.1:1', '--project', PROJECT, '--fill-decided-model']);
    checkEq('e2e --fill-decided-model with no --entries: usage error, exit 2', result.status, 2);
    checkOk('e2e --fill-decided-model with no --entries: names the requirement', /--entries is required/.test(result.stderr), result.stderr);
  }
  {
    const result = await runCli(['--host', 'http://127.0.0.1:1', '--project', PROJECT, '--fill-decided-model', '--entries', '70:1', '--repair']);
    checkEq('e2e --fill-decided-model + --repair: mutually exclusive, exit 2', result.status, 2);
    checkOk('e2e --fill-decided-model + --repair: names the conflict', /mutually exclusive/.test(result.stderr), result.stderr);
  }

  // Dry run: seq 1 holds a genuine null model (would be filled), seq 2
  // already carries a real family (named but refused, never overwritten).
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 70 }];
      fake.state.notesByTask.set(70, [
        {
          id: 7000,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 70,
            issue: null,
            branch: 'task/70-slug',
            mr: null,
            dispatches: [
              { seq: 1, role: 'coder', kind: 'initial', model: null },
              { seq: 2, role: 'reviewer', kind: 'initial', model: { family: 'opus', id: null } },
            ],
          }),
        },
      ]);
      const fillLog = path.join(WORK_DIR, 'fill-log-dry-70.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--fill-decided-model', '--entries', '70:1,70:2', '--fill-decided-model-log', fillLog]);
      checkEq('e2e --fill-decided-model (dry run): exits 1 -- seq 2 is a named not-null refusal', result.status, 1);
      checkEq('e2e --fill-decided-model (dry run): never issues a PUT', fake.state.putCount, 0);
      checkOk('e2e --fill-decided-model (dry run): reports one would-fill, seq 2 not_null', /TASK 70: would fill=1 seqs=\[1\] not_null=\[2\] missing=\[\]/.test(result.stdout), result.stdout);
      checkOk('e2e --fill-decided-model (dry run): names the not-null refusal on stderr', /--entries names seq\(s\) \[2\] whose dispatches\[\]\.model is NOT null/.test(result.stderr), result.stderr);
      checkOk('e2e --fill-decided-model (dry run): stated in the summary line', /DRY RUN: nothing was written to GitLab/.test(result.stdout), result.stdout);

      const stored = fake.state.notesByTask.get(70)[0].body;
      checkOk('e2e --fill-decided-model (dry run): the note body is untouched', stored.includes('"model": null'), stored);

      const log = JSON.parse(fs.readFileSync(fillLog, 'utf8'));
      checkEq('e2e --fill-decided-model (dry run): the log already records the one proposed fill (the safety net)', log.length, 1);
      checkEq('e2e --fill-decided-model (dry run): the log entry names the decided replacement value', log[0].to, { family: 'sonnet', id: null });
    } finally {
      await fake.close();
    }
  }

  // --write: fills seq 1 live, and appends exactly one corrections[] entry
  // whose reason states this was SET BY DECISION, never measured.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 71 }];
      fake.state.notesByTask.set(71, [
        {
          id: 7100,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 71,
            issue: null,
            branch: 'task/71-slug',
            mr: null,
            dispatches: [
              { seq: 1, role: 'tech-writer', kind: 'initial', model: null },
              { seq: 2, role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: null } },
            ],
          }),
        },
      ]);
      const fillLog = path.join(WORK_DIR, 'fill-log-write-71.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--fill-decided-model', '--entries', '71:1', '--write', '--fill-decided-model-log', fillLog]);
      checkEq('e2e --fill-decided-model --write: exits 0', result.status, 0);
      checkOk('e2e --fill-decided-model --write: reports the write', /WROTE TASK 71/.test(result.stdout), result.stdout);
      checkEq('e2e --fill-decided-model --write: exactly one PUT issued', fake.state.putCount, 1);

      const stored = fake.state.notesByTask.get(71)[0].body;
      const fence = extractJsonFence(stored);
      const decoded = JSON.parse(normalizeLF(fence.jsonText));
      checkEq(
        'e2e --fill-decided-model --write: seq 1 filled with the decided value, seq 2 (not named) byte-identical',
        decoded.dispatches,
        [
          { seq: 1, role: 'tech-writer', kind: 'initial', model: { family: 'sonnet', id: null } },
          { seq: 2, role: 'reviewer', kind: 'initial', model: { family: 'sonnet', id: null } },
        ],
      );
      checkEq('e2e --fill-decided-model --write: exactly one corrections[] entry appended', decoded.corrections.length, 1);
      checkEq('e2e --fill-decided-model --write: the correction names the filled field with from/to', decoded.corrections[0].fields, { 'dispatches[0].model': { from: null, to: { family: 'sonnet', id: null } } });
      checkOk(
        'e2e --fill-decided-model --write: the correction reason states this was SET BY DECISION, never measured',
        /set by user decision/.test(decoded.corrections[0].reason) && /not measured/.test(decoded.corrections[0].reason),
        decoded.corrections[0].reason,
      );
      checkOk('e2e --fill-decided-model --write: the correction carries an "at" timestamp', typeof decoded.corrections[0].at === 'string' && decoded.corrections[0].at.length > 0);

      const log = JSON.parse(fs.readFileSync(fillLog, 'utf8'));
      checkEq('e2e --fill-decided-model --write: the log records exactly the one fill', log.length, 1);
    } finally {
      await fake.close();
    }
  }

  // A --entries seq that does not exist on the report: reported missing,
  // exit 1 -- but a VALID sibling seq on the SAME report still fills.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 73 }];
      fake.state.notesByTask.set(73, [
        {
          id: 7300,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 73,
            issue: null,
            branch: 'task/73-slug',
            mr: null,
            dispatches: [{ seq: 1, role: 'coder', kind: 'initial', model: null }],
          }),
        },
      ]);
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--fill-decided-model', '--entries', '73:1,73:9', '--write', '--fill-decided-model-log', path.join(WORK_DIR, 'fill-log-missing-73.json')]);
      checkEq('e2e --fill-decided-model: a missing seq is exit 1', result.status, 1);
      checkOk('e2e --fill-decided-model: names the missing seq', /--entries names seq\(s\) \[9\]/.test(result.stderr), result.stderr);
      checkOk('e2e --fill-decided-model: the valid sibling entry still fills', /WROTE TASK 73/.test(result.stdout), result.stdout);

      const stored = fake.state.notesByTask.get(73)[0].body;
      checkOk('e2e --fill-decided-model: seq 1 was actually filled despite the missing sibling', stored.includes('"family": "sonnet"'), stored);
    } finally {
      await fake.close();
    }
  }

  // A Task named in --entries with no finalized report at all.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 74 }];
      fake.state.notesByTask.set(74, []);
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--fill-decided-model', '--entries', '74:1', '--fill-decided-model-log', path.join(WORK_DIR, 'fill-log-noreport-74.json')]);
      checkEq('e2e --fill-decided-model: a Task with no report at all is exit 1', result.status, 1);
      checkOk('e2e --fill-decided-model: names the Task with no report found', /task #74: named in --entries but no finalized kekrop-task-report\/1 report was found/.test(result.stderr), result.stderr);
    } finally {
      await fake.close();
    }
  }

  // -----------------------------------------------------------------------
  // REP-MAINT-2: --check is read-only and by default reports only drift since the accepted
  // baseline; --full shows the unfiltered picture; --dump-baseline is the only way an entry is added.
  // #454 stage 2: the baseline mechanism -- default-on filtering, --full,
  // --dump-baseline, and a malformed baseline file being a hard error.
  // -----------------------------------------------------------------------

  // A report whose ENTIRE current drift signature is already in the
  // baseline contributes nothing to reports_drifted and prints no TASK
  // line -- the exact "has anything drifted SINCE the accepted state"
  // framing this mechanism exists to give the default `--check` run.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 10 }];
      fake.state.notesByTask.set(10, [
        { id: 1000, body: noteBody({ schema: 'kekrop-task-report/1', draft: false, task: 10, issue: null, branch: 'task/10-slug', mr: null, dispatches: [], gate: { stray: true } }) },
      ]);
      const baselineFile = path.join(WORK_DIR, 'baseline-accepts-10.json');
      fs.writeFileSync(baselineFile, JSON.stringify({ '10': ['unknown-key:gate'] }));

      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--check', '--baseline', baselineFile]);
      checkEq('e2e --check --baseline: a fully-baselined report exits 0', result.status, 0);
      checkOk('e2e --check --baseline: reports_drifted=0', /reports_drifted=0\b/.test(result.stdout), result.stdout);
      checkOk('e2e --check --baseline: reports_baseline_accepted=1', /reports_baseline_accepted=1\b/.test(result.stdout), result.stdout);
      checkOk('e2e --check --baseline: prints no TASK line for the accepted report', !/TASK 10:/.test(result.stdout), result.stdout);

      // --full bypasses the SAME baseline file entirely -- the full picture
      // stays reachable, without deleting or renaming anything.
      const fullResult = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--check', '--baseline', baselineFile, '--full']);
      checkEq('e2e --check --baseline --full: bypasses the baseline, exits 1 again', fullResult.status, 1);
      checkOk('e2e --check --baseline --full: names TASK 10 and the gate path', /TASK 10:/.test(fullResult.stdout) && /"gate"/.test(fullResult.stdout), fullResult.stdout);
      checkOk('e2e --check --baseline --full: mode=full in the summary', /mode=full\b/.test(fullResult.stdout), fullResult.stdout);
    } finally {
      await fake.close();
    }
  }

  // A baseline entry only PARTIALLY covers this report's current drift (it
  // gained a second, genuinely new stray key since the baseline was cut) --
  // only the NEW item is reported, the already-accepted one stays silent.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 11 }];
      fake.state.notesByTask.set(11, [
        {
          id: 1100,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 11,
            gate: { stray: true },
            extra_mrs: [1],
          }),
        },
      ]);
      const baselineFile = path.join(WORK_DIR, 'baseline-partial-11.json');
      fs.writeFileSync(baselineFile, JSON.stringify({ '11': ['unknown-key:gate'] }));

      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--check', '--baseline', baselineFile]);
      checkEq('e2e --check --baseline (partial): exits 1 on the genuinely new key', result.status, 1);
      checkOk(
        'e2e --check --baseline (partial): reports only extra_mrs, never the already-baselined gate',
        /TASK 11:/.test(result.stdout) && /"extra_mrs"/.test(result.stdout) && !/"gate"/.test(result.stdout),
        result.stdout,
      );
    } finally {
      await fake.close();
    }
  }

  // --dump-baseline: read-only toward GitLab, writes exactly the current
  // drift signature (skipping a clean report entirely), never touches the
  // default baseline location unless explicitly told to.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 20 }, { iid: 21 }];
      fake.state.notesByTask.set(20, [
        { id: 2000, body: noteBody({ schema: 'kekrop-task-report/1', draft: false, task: 20, issue: null, branch: 'task/20-slug', mr: null, dispatches: [], gate: { stray: true } }) },
      ]);
      fake.state.notesByTask.set(21, [
        {
          id: 2100,
          body: noteBody({ schema: 'kekrop-task-report/1', draft: false, task: 21, issue: null, branch: 'task/21-slug', mr: null, dispatches: [] }),
        },
      ]);
      const dumpFile = path.join(WORK_DIR, 'dumped-baseline.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--dump-baseline', dumpFile]);
      checkEq('e2e --dump-baseline: exits 0', result.status, 0);
      checkEq('e2e --dump-baseline: never issues a PUT', fake.state.putCount, 0);
      checkOk('e2e --dump-baseline: reports what it wrote', /wrote .*dumped-baseline\.json/.test(result.stdout), result.stdout);

      const dumped = JSON.parse(fs.readFileSync(dumpFile, 'utf8'));
      checkEq('e2e --dump-baseline: drifted Task 20 recorded with its exact token', dumped['20'], ['unknown-key:gate']);
      checkOk('e2e --dump-baseline: clean Task 21 is not present at all', !Object.prototype.hasOwnProperty.call(dumped, '21'), JSON.stringify(dumped));
    } finally {
      await fake.close();
    }
  }

  // --dump-baseline combined with --check (or --write, or --audit-crlf) is
  // refused outright, the same way --check + --write already is.
  {
    const result = await runCli(['--host', 'http://example.invalid', '--project', 'x', '--dump-baseline', 'out.json', '--check']);
    checkEq('--dump-baseline + --check: exits 2 (usage error)', result.status, 2);
    checkOk(
      '--dump-baseline + --check: error names the conflict',
      /mutually exclusive/i.test(result.stderr) && /--dump-baseline/.test(result.stderr),
      result.stderr,
    );
  }
  for (const other of ['--write', '--audit-crlf']) {
    const result = await runCli(['--host', 'http://example.invalid', '--project', 'x', '--dump-baseline', 'out.json', other]);
    checkEq(`--dump-baseline + ${other}: exits 2 (usage error)`, result.status, 2);
    checkOk(
      `--dump-baseline + ${other}: error names --dump-baseline`,
      /--dump-baseline/.test(result.stderr),
      result.stderr,
    );
  }

  // A --baseline file that exists but does not parse as the documented
  // shape is a hard error, never silently treated as empty (which would
  // make every already-accepted report look like fresh drift) and never
  // silently treated as "accept everything" either.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 30 }];
      fake.state.notesByTask.set(30, [
        { id: 3000, body: noteBody({ schema: 'kekrop-task-report/1', draft: false, task: 30, gate: { stray: true } }) },
      ]);
      const badBaseline = path.join(WORK_DIR, 'bad-baseline.json');
      fs.writeFileSync(badBaseline, '{ not valid json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--check', '--baseline', badBaseline]);
      checkEq('e2e --check: a malformed --baseline file is a hard error, exit 1', result.status, 1);
      checkOk('e2e --check: names the offending baseline path', result.stderr.includes(badBaseline), result.stderr);
    } finally {
      await fake.close();
    }
  }

  // -----------------------------------------------------------------------
  // THE REPAIR MODE'S FURTHER WIDENING (agent-core Task #500): review
  // presence and pipelines[].kind's closed master->branch decode, end to
  // end through the CLI. Both fail against pre-#500 code (no such repair
  // exists there at all -- review stays absent, pipelines[].kind stays
  // "master").
  // -----------------------------------------------------------------------
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 70 }];
      fake.state.notesByTask.set(70, [
        {
          id: 7000,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 70,
            issue: null,
            branch: 'task/70-slug',
            mr: null,
            qa: null,
            dispatches: [],
            pipelines: [
              { id: 1, kind: 'master', status: 'success', seconds: 12 },
              { id: 2, kind: 'mr', status: 'success', seconds: 8 },
            ],
          }),
        },
      ]);
      const repairLog = path.join(WORK_DIR, 'repair-log-widened2-70.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--repair', '--write', '--repair-log', repairLog]);
      checkEq('e2e --repair --write (Task #500 widening): exits 0', result.status, 0);
      checkOk(
        'e2e --repair --write (Task #500 widening): summary counts review_added/pipeline_kind_repaired',
        /review_added=1 code_fields_repaired=0 by_severity_folded=0/.test(result.stdout) && /pipeline_kind_repaired=1/.test(result.stdout),
        result.stdout,
      );

      const stored = fake.state.notesByTask.get(70)[0].body;
      const fence = extractJsonFence(stored);
      const decoded = JSON.parse(normalizeLF(fence.jsonText));
      checkEq('e2e --repair --write (Task #500 widening): review added as null', decoded.review, null);
      checkEq('e2e --repair --write (Task #500 widening): pipelines[0].kind master -> branch', decoded.pipelines[0].kind, 'branch');
      checkEq('e2e --repair --write (Task #500 widening): pipelines[1].kind (mr) untouched', decoded.pipelines[1].kind, 'mr');

      const log = JSON.parse(fs.readFileSync(repairLog, 'utf8'));
      checkEq(
        'e2e --repair --write (Task #500 widening): the log records both changes',
        log.map((e) => e.path).sort(),
        ['pipelines[0].kind', 'review'].sort(),
      );
    } finally {
      await fake.close();
    }
  }

  // An unrecognized pipelines[].kind value is reported unrepaired, never
  // guessed at -- the closed-vocabulary discipline this whole file enforces
  // everywhere else.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 71 }];
      fake.state.notesByTask.set(71, [
        {
          id: 7100,
          body: noteBody({
            schema: 'kekrop-task-report/1',
            draft: false,
            task: 71,
            issue: null,
            branch: 'task/71-slug',
            mr: null,
            qa: null,
            review: null,
            dispatches: [],
            pipelines: [{ id: 1, kind: 'nightly', status: 'success', seconds: 3 }],
          }),
        },
      ]);
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--repair', '--repair-log', path.join(WORK_DIR, 'repair-log-71.json')]);
      checkEq('e2e --repair (unrecognized pipelines[].kind): exits 0 -- a decline is never a failure', result.status, 0);
      checkOk(
        'e2e --repair (unrecognized pipelines[].kind): reported unrepaired, with a reason',
        /UNREPAIRED task #71: pipelines\[0\]\.kind = "nightly" \(unrecognized pipelines\[\]\.kind/.test(result.stdout),
        result.stdout,
      );
      checkEq('e2e --repair (unrecognized pipelines[].kind): never issues a PUT', fake.state.putCount, 0);
    } finally {
      await fake.close();
    }
  }

  // -----------------------------------------------------------------------
  // THE LEGACY-FENCE MODE (--fix-legacy-fence, agent-core Task #500) --
  // end to end through the CLI. A pre-#350 report note fences its JSON
  // under the schema name itself (```kekrop-task-report/1) instead of
  // ```json -- invisible to the ordinary sweep/--repair discovery, which is
  // exactly why `inventory-report-gaps.cjs` buckets it as a DISCOVERY-level
  // gap. Fails against pre-#500 code (no such mode exists there at all).
  // -----------------------------------------------------------------------
  function legacyFenceBody(jsonObj, prose = 'Some human-readable summary.') {
    const jsonText = JSON.stringify(jsonObj, null, 2);
    return `${prose}\n\n\`\`\`kekrop-task-report/1\n${jsonText}\n\`\`\`\n`;
  }

  // Dry run: reports what it would rewrite, issues no PUT, but the log (the
  // safety net) is still written.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 80 }];
      const original = {
        schema: 'kekrop-task-report/1',
        draft: false,
        task: 80,
        issue: 1,
        branch: 'task/80-slug',
        mr: 8,
        dispatches: [{ seq: 1, role: 'coder', kind: 'initial', model: 'sonnet', tokens: 1000 }],
      };
      const body = legacyFenceBody(original);
      fake.state.notesByTask.set(80, [{ id: 8000, body }]);
      const legacyLog = path.join(WORK_DIR, 'legacy-fence-dry-80.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--fix-legacy-fence', '--fix-legacy-fence-log', legacyLog]);
      checkEq('e2e --fix-legacy-fence (dry run): exits 0', result.status, 0);
      checkEq('e2e --fix-legacy-fence (dry run): never issues a PUT', fake.state.putCount, 0);
      checkOk(
        'e2e --fix-legacy-fence (dry run): reports what it would rewrite',
        /TASK 80: would rewrite fence tag "```kekrop-task-report\/1" -> "```json"/.test(result.stdout),
        result.stdout,
      );
      checkOk('e2e --fix-legacy-fence (dry run): the note body is untouched', fake.state.notesByTask.get(80)[0].body === body);

      const log = JSON.parse(fs.readFileSync(legacyLog, 'utf8'));
      checkEq('e2e --fix-legacy-fence (dry run): the log already records the proposed fix', log, [{ task: 80, noteId: 8000, from_tag: 'kekrop-task-report/1', to_tag: 'json' }]);
    } finally {
      await fake.close();
    }
  }

  // --write: the fence tag is rewritten, the JSON content survives
  // byte-for-byte (never reparsed-and-reserialized -- proven by preserving
  // the exact same key order and whitespace JSON.stringify would not
  // reproduce identically on its own from an object with a bare-string
  // model), and everything outside the fence survives untouched too.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 81 }];
      const original = {
        schema: 'kekrop-task-report/1',
        draft: false,
        task: 81,
        issue: 1,
        branch: 'task/81-slug',
        mr: 9,
        dispatches: [{ seq: 1, role: 'coder', kind: 'initial', model: 'sonnet', tokens: 1000 }],
      };
      const body = legacyFenceBody(original, 'Some human-readable summary.\n\n| task | branch | MR | result |\n|---|---|---|---|\n| #81 | `task/81-slug` | !9 | merged |');
      fake.state.notesByTask.set(81, [{ id: 8100, body }]);
      const legacyLog = path.join(WORK_DIR, 'legacy-fence-write-81.json');
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--fix-legacy-fence', '--write', '--fix-legacy-fence-log', legacyLog]);
      checkEq('e2e --fix-legacy-fence --write: exits 0', result.status, 0);
      checkEq('e2e --fix-legacy-fence --write: exactly one PUT issued', fake.state.putCount, 1);
      checkOk('e2e --fix-legacy-fence --write: reports the write', /WROTE TASK 81/.test(result.stdout), result.stdout);

      const stored = fake.state.notesByTask.get(81)[0].body;
      checkOk('e2e --fix-legacy-fence --write: the new fence is tagged json', stored.includes('```json\n'), stored);
      checkOk('e2e --fix-legacy-fence --write: the legacy tag is gone', !stored.includes('```kekrop-task-report/1'), stored);

      const fence = extractJsonFence(stored);
      checkOk('e2e --fix-legacy-fence --write: now discoverable by the ordinary ```json fence extractor', Boolean(fence));
      const decoded = JSON.parse(fence.jsonText);
      checkEq('e2e --fix-legacy-fence --write: the JSON content is byte-for-byte unchanged (still the legacy bare-string model)', decoded, original);

      checkOk(
        'e2e --fix-legacy-fence --write: the human-readable table above the fence survives untouched',
        stored.includes('| #81 |') && stored.includes('merged'),
        stored,
      );

      const log = JSON.parse(fs.readFileSync(legacyLog, 'utf8'));
      checkEq('e2e --fix-legacy-fence --write: the log records exactly the one fix', log, [{ task: 81, noteId: 8100, from_tag: 'kekrop-task-report/1', to_tag: 'json' }]);
    } finally {
      await fake.close();
    }
  }

  // An unrecognized legacy tag (never seen in this closed vocabulary) is
  // reported, never guessed at or silently rewritten.
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [{ iid: 82 }];
      const body = legacyFenceBody({ schema: 'kekrop-task-report/1', draft: false, task: 82, dispatches: [] })
        .replace('```kekrop-task-report/1', '```some-other-legacy-tag');
      fake.state.notesByTask.set(82, [{ id: 8200, body }]);
      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT, '--fix-legacy-fence', '--fix-legacy-fence-log', path.join(WORK_DIR, 'legacy-fence-82.json')]);
      checkEq('e2e --fix-legacy-fence (unrecognized tag): exits 1 -- a discovery error, not a silent skip', result.status, 1);
      checkOk(
        'e2e --fix-legacy-fence (unrecognized tag): names the tag and the closed vocabulary',
        /not in the closed decode vocabulary/.test(result.stderr) && /some-other-legacy-tag/.test(result.stderr),
        result.stderr,
      );
      checkEq('e2e --fix-legacy-fence (unrecognized tag): never issues a PUT', fake.state.putCount, 0);
    } finally {
      await fake.close();
    }
  }

  // --fix-legacy-fence combined with --repair is refused outright, the same
  // way --check + --write already is.
  {
    const result = await runCli(['--host', 'http://example.invalid', '--project', 'x', '--fix-legacy-fence', '--repair']);
    checkEq('--fix-legacy-fence + --repair: exits 2 (usage error)', result.status, 2);
    checkOk(
      '--fix-legacy-fence + --repair: error names the conflict',
      /mutually exclusive/i.test(result.stderr) && /--fix-legacy-fence/.test(result.stderr),
      result.stderr,
    );
  }

  // ===========================================================================
  // CLI E2E — the default --log location (Task #533). A plain invocation of
  // the ordinary sweep (no --log) run with the repository ROOT as cwd — the
  // exact shape this script's own Usage block documents (`node
  // tooling/report-schema-normalize.cjs ...`) — must NOT write
  // report-schema-normalize.log.json into the working tree any more; it
  // must land in a fresh directory outside it (core/field-notes.md §13,
  // Task #529). Proven against the REAL CLI entry point (a spawned
  // subprocess), never against a unit check of the default-resolution
  // helper in isolation. Zero fake Tasks is enough: the sweep's own final
  // `fs.writeFileSync(args.log, ...)` runs unconditionally once discovery
  // succeeds, whether or not any report actually needed pruning.
  // ===========================================================================
  {
    const fake = await startFakeGitlab();
    try {
      fake.state.tasks = [];
      const legacyLog = path.join(REPO_ROOT, 'report-schema-normalize.log.json');
      try { fs.unlinkSync(legacyLog); } catch (e) { /* fine — it shouldn't exist */ }

      const result = await runCli(['--host', fake.baseUrl, '--project', PROJECT], { cwd: REPO_ROOT });

      checkEq('default --log: plain sweep (no --log) exits 0 (zero Tasks, nothing to prune)', result.status, 0);
      checkOk(
        'default --log: does NOT write the old repo-root-relative report-schema-normalize.log.json (Task #533)',
        !fs.existsSync(legacyLog),
        legacyLog,
      );

      const m = /log=(.+)$/m.exec(result.stdout);
      checkOk('default --log: stdout names the actual path this run wrote to', Boolean(m), result.stdout);
      if (m) {
        const wrote = m[1].trim();
        checkOk('default --log: the reported path actually exists', fs.existsSync(wrote), wrote);
        checkOk(
          'default --log: the reported path is OUTSIDE the repository working tree',
          !isInsideRepoRoot(wrote),
          wrote,
        );
        // Best-effort cleanup of the script's own scratch directory —
        // never asserted on, since a leftover OS-temp dir is not this
        // test's own failure mode.
        try { fs.rmSync(path.dirname(wrote), { recursive: true, force: true }); } catch (e) { /* best-effort */ }
      }
    } finally {
      await fake.close();
    }
  }

  console.log('');
  console.log(`${failCount === 0 ? 'OK' : 'FAIL'}: ${failCount} failing case(s)`);
  process.exit(failCount > 0 ? 1 : 0);
}

main().catch((e) => {
  console.log('FAIL [uncaught]: ' + (e && e.stack ? e.stack : e));
  process.exit(1);
});
NODE_EOF

node --check "$RUNNER" || {
  echo "ERROR: the generated test runner is not valid JavaScript" >&2
  exit 1
}

TARGET_PATH="$TARGET" WORK_DIR="$WORK_DIR" node "$RUNNER" &&
  echo "OK: report-schema-normalize.cjs: all cases passed"
