#!/bin/sh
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

[ -f "$TARGET" ] || { echo "ERROR: target script not found at $TARGET" >&2; exit 1; }
[ -f "$SCHEMA_FILE" ] || { echo "ERROR: report schema not found at $SCHEMA_FILE" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/report-schema-normalize-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

# Written via a single-quoted heredoc so the shell performs NO expansion at
# all on the Node source below (field-notes.md §3's "a python -c inside
# double quotes lets the shell eat backtick syntax" trap). TARGET_PATH/
# SCHEMA_PATH are handed in via environment variables instead.
cat > "$RUNNER" <<'NODE_EOF'
'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const TARGET = process.env.TARGET_PATH;
const SCHEMA_FILE = process.env.SCHEMA_PATH;
const WORK_DIR = process.env.WORK_DIR;

const mod = require(TARGET);
const {
  pruneUnknownKeys, loadSchema, deepEqual, hostOf, normalizeLF, extractJsonFence, classifyReportNote,
  driftTokensFor, loadBaseline, repairModelField, repairKindField, repairDispatches,
  parseEntriesArg, clearDispatchEntries,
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
  const schema = loadSchema(SCHEMA_FILE);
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
  checkEq('repairModelField: an unrecognized string is left alone and reported, never forced into a bucket', repairModelField('anthropic-latest'), { changed: false, unrecognized: true });
  checkEq('repairModelField: an already-{family,id}-shaped model is untouched (nothing to decode)', repairModelField({ family: 'sonnet', id: 'sonnet-5' }), { changed: false });
  checkEq('repairModelField: an already-null model is untouched -- a DIFFERENT, unrelated anomaly, out of scope', repairModelField(null), { changed: false });

  checkEq('repairKindField: a retired rework synonym decodes to "rework"', repairKindField('qa-rework'), { changed: true, value: 'rework' });
  checkEq('repairKindField: every retired rework synonym decodes the same way', ['recheck', 'followup', 'verify-fix', 'reverify'].map(repairKindField), [
    { changed: true, value: 'rework' },
    { changed: true, value: 'rework' },
    { changed: true, value: 'rework' },
    { changed: true, value: 'rework' },
  ]);
  checkEq('repairKindField: "resume" does not map losslessly -- left alone and reported, never guessed', repairKindField('resume'), { changed: false, unrecognized: true });
  checkEq('repairKindField: \"fix\" does not map losslessly either (kind::bug Tasks first dispatch is routinely literally fix-the-bug, unlike the other five) -- left alone and reported, never guessed', repairKindField('fix'), { changed: false, unrecognized: true });
  checkEq('repairKindField: \"verify\" does not map losslessly either (canonical verb for QAs whole job, not merely a check-it-again word, unlike recheck/reverify/verify-fix/qa-rework) -- left alone and reported, never guessed', repairKindField('verify'), { changed: false, unrecognized: true });
  checkEq('repairKindField: an already-valid "initial" is untouched', repairKindField('initial'), { changed: false });
  checkEq('repairKindField: an already-valid "rework" is untouched', repairKindField('rework'), { changed: false });

  {
    const dispatches = [
      { seq: 1, role: 'coder', kind: 'initial', model: 'sonnet' },
      { seq: 2, role: 'coder', kind: 'qa-rework', model: 'default' },
      { seq: 3, role: 'reviewer', kind: 'resume', model: { family: 'sonnet', id: 'sonnet-5' } },
      { seq: 4, role: 'qa', kind: 'rework', model: 'weird-unknown-family' },
      { seq: 5, role: 'qa', kind: 'verify', model: { family: 'opus', id: 'opus-1' } },
    ];
    const result = repairDispatches(dispatches);
    checkEq(
      'repairDispatches: decodes model/kind independently per entry, leaves the rest byte-identical',
      result.dispatches,
      [
        { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null } },
        { seq: 2, role: 'coder', kind: 'rework', model: { family: null, id: null } },
        { seq: 3, role: 'reviewer', kind: 'resume', model: { family: 'sonnet', id: 'sonnet-5' } },
        { seq: 4, role: 'qa', kind: 'rework', model: 'weird-unknown-family' },
        { seq: 5, role: 'qa', kind: 'verify', model: { family: 'opus', id: 'opus-1' } },
      ],
    );
    checkEq(
      'repairDispatches: records exactly the changes made, by path',
      result.changes.map((c) => c.path).sort(),
      ['dispatches[0].model', 'dispatches[1].kind', 'dispatches[1].model'].sort(),
    );
    checkEq(
      'repairDispatches: records exactly the unrepaired items, by path -- "verify" reported alongside "resume", never guessed (MR !499 review round 2)',
      result.unrepaired.map((u) => u.path).sort(),
      ['dispatches[2].kind', 'dispatches[3].model', 'dispatches[4].kind'].sort(),
    );
    checkOk(
      'repairDispatches: an untouched entry is the SAME reference, never copied for no reason',
      result.dispatches[2] === dispatches[2] && result.dispatches[3] === dispatches[3] && result.dispatches[4] === dispatches[4],
    );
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
      checkOk('e2e --repair (dry run): reports would-repair counts', /TASK 50: would repair=3/.test(result.stdout), result.stdout);
      checkOk('e2e --repair (dry run): reports the one unrepaired item (resume)', /UNREPAIRED task #50: dispatches\[2\]\.kind = "resume"/.test(result.stdout), result.stdout);
      checkOk('e2e --repair (dry run): stated in the summary line', /DRY RUN: nothing was written to GitLab/.test(result.stdout), result.stdout);

      const stored = fake.state.notesByTask.get(50)[0].body;
      checkOk('e2e --repair (dry run): the note body is untouched', stored.includes('"model": "sonnet"') && stored.includes('"model": "inherit"'), stored);

      const log = JSON.parse(fs.readFileSync(repairLog, 'utf8'));
      checkEq('e2e --repair (dry run): the log already records the proposed changes (the safety net)', log.length, 3);
      checkOk(
        'e2e --repair (dry run): log entries carry from/to, never a guessed id',
        log.some((e) => e.path === 'dispatches[0].model' && e.from === 'sonnet' && JSON.stringify(e.to) === JSON.stringify({ family: 'sonnet', id: null }))
          && log.some((e) => e.path === 'dispatches[1].model' && e.from === 'inherit' && JSON.stringify(e.to) === JSON.stringify({ family: null, id: null }))
          && log.some((e) => e.path === 'dispatches[1].kind' && e.from === 'qa-rework' && e.to === 'rework'),
        JSON.stringify(log),
      );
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
        'e2e --repair --write: model decoded, kind left alone (resume does not map losslessly)',
        decoded.dispatches,
        [
          { seq: 1, role: 'coder', kind: 'initial', model: { family: 'sonnet', id: null } },
          { seq: 2, role: 'coder', kind: 'resume', model: { family: 'sonnet', id: null } },
        ],
      );

      const log = JSON.parse(fs.readFileSync(repairLog, 'utf8'));
      checkEq('e2e --repair --write: the log records exactly the two model decodes', log.length, 2);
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

TARGET_PATH="$TARGET" SCHEMA_PATH="$SCHEMA_FILE" WORK_DIR="$WORK_DIR" node "$RUNNER" &&
  echo "OK: report-schema-normalize.cjs: all cases passed"
