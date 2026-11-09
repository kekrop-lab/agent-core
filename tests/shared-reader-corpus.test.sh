#!/bin/sh
# Report facts checked here (docs/report/*.md):
#   REP-TIME-13 - a finalizeUpperBound, closeDelayed or autoClosed window is never billed, by every billing reader
# ---------------------------------------------------------------------------
# tests/shared-reader-corpus.test.sh - Task #875: ONE corpus of tricky inputs
# per embedded data shape, run through EVERY reader of that shape, asserting
# the readers agree (same parsed value, or all refuse).
#
# WHY: a shared data shape was taught to one reader and not to its siblings
# four times in one milestone (CRLF in the park-note fence reader, CRLF in the
# Task-description fence parsers, report extractor vs park extractor, billing
# reader vs mining reader of the dispatch-window markers). A per-reader test
# cannot catch that; a corpus run through all siblings can. Adding ONE case to
# a corpus below exercises every reader listed for that shape - the runner
# loops readers x cases, and a coverage check fails when a reader did not run
# a case it should have.
#
# READERS FOUND BY SEARCH (grep of tooling/ and scripts/ for the fence tags,
# the fence regexes and the window markers), per shape:
#
#   1. kekrop-task-report/1 fenced JSON in a Task note
#        report-schema.cjs  extractReport            (the one fence scan)
#        report-schema.cjs  findReportNote           (notes list; used by report_get,
#                                                     handoff-signal, item-close, round-boundary,
#                                                     the report_* tools)
#        milestone-reconcile-outcome.cjs          extractOutcomeFacts   (via findReportNote)
#        milestone-reconcile-adoption-outcome.cjs extractAdoptionFacts  (via findReportNote)
#      (every other report reader in tooling/mcp-gitlab/tools/ goes through
#      findReportNote/extractReport and has no scan of its own.)
#
#   2. kekrop-task-park/1 fenced JSON in a Task note
#        park-schema.cjs    extractPark              (used by comment_update, rework-cap)
#        park-schema.cjs    findParkFence            (used by report-schema extractReport)
#        hooks/parked-tasks.cjs extractPark          (the hook's own copy of the scan)
#
#   3. kekrop-depends-on/1 fence in a Task description
#        policy.cjs         parseDependsOn
#        policy.cjs         parseDescription           (dependsOn part)
#        policy.cjs         parseDescriptionLegacyTolerant (dependsOn part, format "new")
#        facts-field.cjs    private depends-on fence regex (locateBlock), observed through
#                           parseFacts: a facts block that does not DIRECTLY follow a
#                           recognised depends-on block is refused as a field.
#
#   4. kekrop-facts/1 fence in a Task description
#        facts-field.cjs    parseFacts
#        facts-field.cjs    stripFacts
#        policy.cjs         parseDescription           (facts part; needs a depends-on block)
#        policy.cjs         parseDescriptionLegacyTolerant (facts part)
#      (doc-first-gate.cjs and work-item-update.cjs call parseFacts and have no scan.)
#
#   5. dispatch-window markers (autoClosed, finalizeUpperBound, closeDelayed,
#      clockStepBackMs) - two questions, each answered by several readers:
#      "may the window be MEASURED" (is its span a real measurement):
#        report-schema.cjs  isGuessedBoundEntry
#        window-usability.cjs isUsableWindow
#        report-mining.cjs  mineReviewQaRounds         (drops a guessed-bound window)
#        report-schema.cjs  validateFinalizedCompleteness (hasLiveDispatchFor)
#        close-time-backfill.cjs backfillUntrackedDispatchWindows (guessedBound skip)
#      "may the window be BILLED" (at its wall-clock span):
#        window-usability.cjs lateCloseReason
#        handoff-signal.cjs recordSpentTime (through the handler, in-process fake client)
#        close-time-backfill.cjs backfillUntrackedDispatchWindows (billed or skipped)
#
# This test changes no production code. Lives at the repository ROOT outside
# every vendored layer; picked up by the core CI test group
# (scripts/ci-test-groups/core.list). Runs against the WORKING TREE copies.
# Needs only node: no token, no network (the GitLab client is an in-process fake).
#
# Usage: sh tests/shared-reader-corpus.test.sh
# Exit: 0 and a single OK line on a clean run; non-zero with FAIL lines otherwise.
# ---------------------------------------------------------------------------

. "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/mark-ran.sh"
export CASE_GUARD="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)/lib/case-guard.cjs"
set -eu

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
REPO_ROOT="$(CDPATH= cd -- "$SCRIPT_DIR/.." && pwd)"

[ -d "$REPO_ROOT/tooling/mcp-gitlab" ] || { echo "ERROR: tooling/mcp-gitlab not found under $REPO_ROOT" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "ERROR: node not found on PATH" >&2; exit 1; }

WORK_DIR="$(mktemp -d 2>/dev/null || echo /tmp/shared-reader-corpus-test.$$)"
[ -d "$WORK_DIR" ] || mkdir -p "$WORK_DIR"
trap 'rm -rf "$WORK_DIR"' EXIT

RUNNER="$WORK_DIR/run.cjs"

cat > "$RUNNER" <<'NODE_EOF'
'use strict';
const caseGuard = require(process.env.CASE_GUARD);

const assert = require('assert');
const path = require('path');

const root = process.env.REPO_ROOT;
const mcp = path.join(root, 'tooling', 'mcp-gitlab');
const toolsDir = path.join(mcp, 'tools');
const libDir = path.join(toolsDir, 'lib');

const reportSchema = require(path.join(libDir, 'report-schema.cjs'));
const parkSchema = require(path.join(libDir, 'park-schema.cjs'));
const hook = require(path.join(root, 'tooling', 'hooks', 'parked-tasks.cjs'));
const outcome = require(path.join(root, 'tooling', 'milestone-reconcile-outcome.cjs'));
const adoption = require(path.join(root, 'tooling', 'milestone-reconcile-adoption-outcome.cjs'));
const policy = require(path.join(mcp, 'policy.cjs'));
const factsField = require(path.join(libDir, 'facts-field.cjs'));
const windowUsability = require(path.join(libDir, 'window-usability.cjs'));
const mining = require(path.join(libDir, 'report-mining.cjs'));
const { backfillUntrackedDispatchWindows } = require(path.join(libDir, 'close-time-backfill.cjs'));
const ctxLib = require(path.join(mcp, 'context.cjs'));
const wi = require(path.join(mcp, 'work-items.cjs'));
const handoffSignal = require(path.join(toolsDir, 'handoff-signal.cjs'));

const failures = [];
const fail = (msg) => failures.push('FAIL ' + msg);

const crlf = (s) => s.replace(/\n/g, '\r\n');
const quote = (s) => s.split('\n').map((l) => '> ' + l).join('\n');
const indent = (s, n) => s.split('\n').map((l) => ' '.repeat(n) + l).join('\n');

// ---------------------------------------------------------------------------
// Runner. A shape is { name, cases: [{name, input}], readers: [{name, applies?, run}], keys }.
// Each reader maps an input to a flat view object; for every key in `keys`
// all readers that emit the key must agree. A reader that throws is a view
// {threw: message} so a crash is named like any other disagreement.
// ---------------------------------------------------------------------------
const coverage = {};

async function runShape(shape) {
  const ran = new Map(shape.readers.map((r) => [r.name, []]));
  for (const c of shape.cases) {
    const views = [];
    for (const r of shape.readers) {
      if (r.applies && !r.applies(c.input)) continue;
      let view;
      try {
        view = await r.run(c.input);
      } catch (e) {
        view = { threw: String(e && e.message ? e.message : e) };
      }
      ran.get(r.name).push(c.name);
      views.push({ reader: r.name, view });
    }
    // Anchor: agreement alone passes when every reader breaks the same way (most readers of a shape wrap one
    // scan), so a case with an anchor also pins the answer itself.
    const anchor = (shape.anchors || {})[c.name];
    if (anchor) {
      for (const [key, want] of Object.entries(anchor)) {
        for (const v of views) {
          if (!Object.prototype.hasOwnProperty.call(v.view, key) && v.view.threw === undefined) continue;
          const got = v.view.threw !== undefined ? { threw: v.view.threw } : v.view[key];
          try {
            assert.deepStrictEqual(got, want);
          } catch (_e) {
            fail(`[${shape.name} / ${c.name}] reader "${v.reader}" returned ${JSON.stringify(got)} for ${key}, expected ${JSON.stringify(want)}`);
          }
        }
      }
    }
    for (const key of shape.keys) {
      const emitting = views.filter((v) => Object.prototype.hasOwnProperty.call(v.view, key) || v.view.threw !== undefined);
      if (emitting.length === 0) continue;
      const ref = emitting[0];
      for (const other of emitting.slice(1)) {
        const a = ref.view.threw !== undefined ? { threw: ref.view.threw } : ref.view[key];
        const b = other.view.threw !== undefined ? { threw: other.view.threw } : other.view[key];
        try {
          assert.deepStrictEqual(b, a);
        } catch (_e) {
          fail(
            `[${shape.name} / ${c.name}] reader "${other.reader}" disagrees with "${ref.reader}" on ${key}: ` +
              `${JSON.stringify(b)} vs ${JSON.stringify(a)}\n  all readers: ${JSON.stringify(views.map((v) => [v.reader, v.view]))}`,
          );
        }
      }
    }
  }
  for (const name of Object.keys(shape.anchors || {})) {
    if (!shape.cases.some((c) => c.name === name)) fail(`[${shape.name}] anchor names unknown case "${name}"`);
  }
  // Coverage: every reader must have run every case it applies to - a reader
  // silently skipped by a typo in `applies` would make the corpus vacuous.
  for (const r of shape.readers) {
    const expected = shape.cases.filter((c) => !r.applies || r.applies(c.input)).map((c) => c.name);
    const got = ran.get(r.name);
    if (expected.length !== got.length) fail(`[${shape.name}] reader "${r.name}" ran ${got.length} of ${expected.length} applicable cases`);
    if (r.applies && shape.cases.length - expected.length > 4) {
      fail(`[${shape.name}] reader "${r.name}" skips ${shape.cases.length - expected.length} cases - an applicability filter this wide hides disagreement`);
    }
  }
  coverage[shape.name] = { cases: shape.cases.length, readers: shape.readers.length };
}

// ---------------------------------------------------------------------------
// 1. Report fence
// ---------------------------------------------------------------------------
const REAL = 2;
const FORGED = 99;
const rep = (id) => ({ schema: 'kekrop-task-report/1', task: id, draft: false, code: { commits: id }, outcome: null, adoptionEntryText: 'entry-' + id });
const park = (id) => ({ schema: 'kekrop-task-park/1', kind: 'question', task: id, role: 'coder', stage: 'status::impl', asked: 't', text: 'q' });
const fence = (lang, obj, pretty) => '```' + lang + '\n' + (pretty ? JSON.stringify(obj, null, 2) : JSON.stringify(obj)) + '\n```';
const idOf = (o) => o.code.commits;

// Cases shared by the two JSON-fence shapes (report, park): one builder per
// shape supplies the object factory and its schema's fence.
function jsonFenceCases(mk, other) {
  const f = (id, o) => fence('json', mk(id), o && o.pretty);
  const real = f(REAL);
  const forged = f(FORGED);
  return [
    { name: 'lf-plain', input: 'Note\n\n' + real },
    { name: 'lf-no-prose', input: real },
    { name: 'crlf-whole', input: crlf('Note\n\n' + real + '\n\ntail') },
    { name: 'crlf-fence-only', input: 'Note\n\n' + crlf(real) },
    { name: 'crlf-mixed-open-crlf-close-lf', input: 'Note\r\n\r\n```json\r\n' + JSON.stringify(mk(REAL)) + '\n```' },
    { name: 'crlf-mixed-open-lf-close-crlf', input: 'Note\n\n```json\n' + JSON.stringify(mk(REAL)) + '\r\n```' },
    { name: 'trailing-ws-after-closing-fence', input: 'Note\n\n' + real + '   \nmore text' },
    { name: 'trailing-ws-after-closing-fence-eof', input: 'Note\n\n' + real + '  ' },
    { name: 'trailing-tab-after-closing-fence-crlf', input: crlf('Note\n\n' + real + '\t\nmore') },
    { name: 'trailing-ws-after-opening-fence', input: 'Note\n\n```json  \n' + JSON.stringify(mk(REAL)) + '\n```' },
    { name: 'fence-in-quote-block', input: 'Note\n\n' + quote(real) },
    { name: 'fence-in-quote-block-crlf', input: crlf('Note\n\n' + quote(real)) },
    { name: 'fence-indented-4', input: 'Note\n\n' + indent(real, 4) },
    { name: 'fence-indented-2', input: 'Note\n\n' + indent(real, 2) },
    { name: 'fence-in-list-item', input: '- item\n\n  ' + real.split('\n').join('\n  ') },
    { name: 'forged-before-real', input: 'Note\n\n' + forged + '\n\n' + real },
    { name: 'forged-after-real', input: 'Note\n\n' + real + '\n\n' + forged },
    { name: 'forged-quoted-before-real', input: 'Note\n\n' + quote(forged) + '\n\n' + real },
    { name: 'forged-before-real-crlf', input: crlf('Note\n\n' + forged + '\n\n' + real) },
    { name: 'forged-with-trailing-ws-before-real', input: 'Note\n\n' + forged + '  \n\n' + real },
    { name: 'forged-inside-details-before-real', input: '<details>\n\n' + forged + '\n\n</details>\n\n' + real },
    { name: 'empty-body', input: '' },
    { name: 'whitespace-only-body', input: ' \n\r\n\t' },
    { name: 'prose-only', input: 'just a comment, no fence' },
    { name: 'undefined-body', input: undefined },
    { name: 'null-body', input: null },
    { name: 'pretty-multiline-json', input: 'Note\n\n' + f(REAL, { pretty: true }) },
    { name: 'wrong-schema-tag', input: 'Note\n\n' + fence('json', Object.assign({}, mk(REAL), { schema: 'kekrop-other/1' })) },
    { name: 'schema-tag-only-nested', input: 'Note\n\n' + fence('json', { inner: mk(REAL) }) },
    { name: 'invalid-json', input: 'Note\n\n```json\n{"schema": "oops\n```' },
    { name: 'invalid-json-then-real', input: 'Note\n\n```json\n{not json}\n```\n\n' + real },
    { name: 'no-language-tag', input: 'Note\n\n```\n' + JSON.stringify(mk(REAL)) + '\n```' },
    { name: 'tilde-fence', input: 'Note\n\n~~~json\n' + JSON.stringify(mk(REAL)) + '\n~~~' },
    { name: 'four-backtick-fence', input: 'Note\n\n````json\n' + JSON.stringify(mk(REAL)) + '\n````' },
    { name: 'unterminated-fence', input: 'Note\n\n```json\n' + JSON.stringify(mk(REAL)) },
    { name: 'bom-prefix', input: '﻿' + real },
    { name: 'cr-only-line-endings', input: 'Note\r\r```json\r' + JSON.stringify(mk(REAL)) + '\r```' },
    { name: 'other-schema-fence-before-real', input: 'Note\n\n' + fence('json', other(FORGED)) + '\n\n' + real },
    { name: 'other-schema-fence-after-real', input: 'Note\n\n' + real + '\n\n' + fence('json', other(FORGED)) },
    { name: 'real-then-other-schema-fence-crlf', input: crlf('Note\n\n' + real + '\n\n' + fence('json', other(FORGED))) },
  ];
}

const reportNote = (body) => [{ id: 1, body }];
const noReport = { id: null };

const reportShape = {
  name: 'report fence (kekrop-task-report/1)',
  keys: ['id'],
  anchors: {
    'lf-plain': { id: REAL },
    'crlf-whole': { id: REAL },
    'crlf-fence-only': { id: REAL },
    'trailing-ws-after-closing-fence': { id: REAL },
    'fence-in-quote-block': { id: null },
    // the report scan keeps the FIRST report fence
    'forged-before-real': { id: FORGED },
    'forged-after-real': { id: REAL },
    'empty-body': { id: null },
    'undefined-body': { id: null },
    'wrong-schema-tag': { id: null },
  },
  cases: jsonFenceCases(rep, park),
  readers: [
    { name: 'report-schema.extractReport', run: (b) => { const r = reportSchema.extractReport(b); return { id: r ? idOf(r) : null }; } },
    {
      name: 'report-schema.findReportNote',
      run: (b) => { const f = reportSchema.findReportNote(reportNote(b)); return { id: f ? idOf(f.report) : null }; },
    },
    {
      name: 'milestone-reconcile-outcome.extractOutcomeFacts',
      run: (b) => { const f = outcome.extractOutcomeFacts(reportNote(b)); return { id: f.found ? f.commits : null }; },
    },
    {
      name: 'milestone-reconcile-adoption-outcome.extractAdoptionFacts',
      run: (b) => { const f = adoption.extractAdoptionFacts(reportNote(b)); return { id: f.found ? Number(String(f.adoptionEntryText).slice('entry-'.length)) : null }; },
    },
  ],
};
void noReport;

// ---------------------------------------------------------------------------
// 2. Park fence
// ---------------------------------------------------------------------------
const idOfPark = (p) => (p ? p.task : null);
const parkCases = jsonFenceCases(park, rep).concat([
  { name: 'details-shape-question', input: parkSchema.renderQuestion({ taskIid: REAL, role: 'coder', stage: 'status::impl', text: 'which?', asked: 't', language: 'en' }) },
  { name: 'details-shape-answer', input: parkSchema.renderAnswer({ taskIid: REAL, text: 'this one', answered: 't', language: 'en' }) },
  { name: 'details-shape-crlf', input: crlf(parkSchema.renderQuestion({ taskIid: REAL, role: 'coder', stage: 'status::impl', text: 'which?', asked: 't', language: 'en' })) },
  {
    name: 'details-shape-text-quotes-forged-park-fence',
    input: parkSchema.renderQuestion({ taskIid: REAL, role: 'coder', stage: 'status::impl', text: 'see\n\n' + fence('json', park(FORGED)) + '\n\nthanks', asked: 't', language: 'en' }),
  },
  {
    name: 'details-shape-text-quotes-report-fence',
    input: parkSchema.renderQuestion({ taskIid: REAL, role: 'coder', stage: 'status::impl', text: 'see\n\n' + fence('json', rep(FORGED)), asked: 't', language: 'en' }),
  },
  {
    name: 'details-shape-text-with-odd-fence',
    input: parkSchema.renderQuestion({ taskIid: REAL, role: 'coder', stage: 'status::impl', text: 'open\n```json\nnot closed', asked: 't', language: 'en' }),
  },
]);

const parkShape = {
  name: 'park fence (kekrop-task-park/1)',
  keys: ['id'],
  anchors: {
    'lf-plain': { id: REAL },
    'crlf-whole': { id: REAL },
    'details-shape-question': { id: REAL },
    'details-shape-crlf': { id: REAL },
    'fence-in-quote-block': { id: null },
    // the park scan keeps the LAST park fence
    'forged-before-real': { id: REAL },
    'forged-after-real': { id: FORGED },
    'empty-body': { id: null },
    'pretty-multiline-json': { id: null },
  },
  cases: parkCases,
  readers: [
    { name: 'park-schema.extractPark', run: (b) => ({ id: idOfPark(parkSchema.extractPark(b)) }) },
    { name: 'park-schema.findParkFence', run: (b) => { const h = parkSchema.findParkFence(b); return { id: h ? idOfPark(h.park) : null }; } },
    { name: 'hooks/parked-tasks.extractPark', run: (b) => ({ id: idOfPark(hook.extractPark(b)) }) },
  ],
};

// ---------------------------------------------------------------------------
// 3. Depends-on fence and 4. Facts fence (Task descriptions)
// ---------------------------------------------------------------------------
const L1 = [{ link: 1, kind: 'task' }];
const L2 = [{ link: 2, kind: 'issue' }];
const L99 = [{ link: 99, kind: 'task' }];
const dep = (list) => '```kekrop-depends-on/1\n' + JSON.stringify(list) + '\n```';
const facts = (list) => '```kekrop-facts/1\n' + JSON.stringify(list) + '\n```';
const STRAY = '\n\nstray prose between the blocks\n\n';
// A valid terminal facts block appended after the text under test: it makes
// facts-field's private depends-on regex observable (a recognised depends-on
// block with prose before the facts block means "facts block is not the field").
const PROBE = STRAY + facts(['PROBE-1']);

const depTexts = [
  { name: 'lf-plain', input: 'Body\n\n' + dep(L1.concat(L2)) },
  { name: 'lf-empty-list', input: 'Body\n\n' + dep([]) },
  { name: 'crlf-whole', input: crlf('Body\n\n' + dep(L1.concat(L2))) },
  { name: 'crlf-fence-only', input: 'Body\n\n' + crlf(dep(L1) ) },
  { name: 'crlf-mixed-open-crlf-close-lf', input: 'Body\r\n\r\n```kekrop-depends-on/1\r\n[{"link":1,"kind":"task"}]\n```' },
  { name: 'crlf-mixed-open-lf-close-crlf', input: 'Body\n\n```kekrop-depends-on/1\n[{"link":1,"kind":"task"}]\r\n```' },
  { name: 'trailing-ws-after-closing-fence', input: 'Body\n\n' + dep(L1) + '   ' },
  { name: 'trailing-ws-after-opening-fence', input: 'Body\n\n```kekrop-depends-on/1  \n[{"link":1,"kind":"task"}]\n```' },
  { name: 'fence-in-quote-block', input: 'Body\n\n' + quote(dep(L1)) },
  { name: 'fence-in-quote-block-crlf', input: crlf('Body\n\n' + quote(dep(L1))) },
  { name: 'fence-indented-4', input: 'Body\n\n' + indent(dep(L1), 4) },
  { name: 'forged-before-real', input: 'Body\n\n' + dep(L99) + '\n\n' + dep(L1) },
  { name: 'forged-after-real', input: 'Body\n\n' + dep(L1) + '\n\n' + dep(L99) },
  { name: 'forged-quoted-before-real', input: 'Body\n\n' + quote(dep(L99)) + '\n\n' + dep(L1) },
  { name: 'forged-before-real-crlf', input: crlf('Body\n\n' + dep(L99) + '\n\n' + dep(L1)) },
  { name: 'invalid-json-body', input: 'Body\n\n```kekrop-depends-on/1\n{nope\n```' },
  { name: 'invalid-json-body-crlf', input: crlf('Body\n\n```kekrop-depends-on/1\n{nope\n```') },
  { name: 'valid-json-invalid-list', input: 'Body\n\n```kekrop-depends-on/1\n{"a":1}\n```' },
  { name: 'empty-block-body', input: 'Body\n\n```kekrop-depends-on/1\n\n```' },
  { name: 'no-block', input: 'Body only, no block' },
  { name: 'empty-text', input: '' },
  { name: 'unterminated-fence', input: 'Body\n\n```kekrop-depends-on/1\n[{"link":1,"kind":"task"}]' },
  { name: 'block-only', input: dep(L1) },
  { name: 'language-header-then-block', input: '**RU:** summary\n\n---\n\n**EN:** english\n\n' + dep(L2) },
];

// Two comparable facts per reader: rec = a depends-on block was recognised (valid or not), valid = the
// parsed list, or null when the block is absent or unusable. A reader emits only what it can know: the
// legacy-tolerant reader falls back to the legacy path on an unusable block (no rec), and facts-field only
// sees whether a block is there (no valid).
const viewOfParse = (r) => {
  if (r.ok) return { rec: true, valid: r.value };
  const reason = String(r.reason || '');
  return reason.startsWith('no fenced') ? { rec: false, valid: null } : { rec: true, valid: null };
};

const dependsShape = {
  name: 'depends-on fence (kekrop-depends-on/1)',
  keys: ['rec', 'valid'],
  anchors: {
    'lf-plain': { rec: true, valid: L1.concat(L2) },
    'crlf-whole': { rec: true, valid: L1.concat(L2) },
    'crlf-fence-only': { rec: true, valid: L1 },
    'no-block': { rec: false, valid: null },
    'invalid-json-body': { rec: true, valid: null },
  },
  cases: depTexts.map((c) => ({ name: c.name, input: c.input + PROBE })),
  readers: [
    { name: 'policy.parseDependsOn', run: (t) => viewOfParse(policy.parseDependsOn(t)) },
    {
      name: 'policy.parseDescription',
      run: (t) => {
        const r = policy.parseDescription(t);
        if (r.ok) return { rec: true, valid: r.dependsOn };
        // parseDescription refuses on the depends-on part first, then on the facts part.
        if (r.reason === 'depends-on block missing or invalid') return viewOfParse(r.dependsOnResult);
        return { rec: true };
      },
    },
    {
      name: 'policy.parseDescriptionLegacyTolerant',
      run: (t) => {
        const r = policy.parseDescriptionLegacyTolerant(t);
        return { valid: r.dependsOn.format === 'new' ? r.dependsOn.entries : null };
      },
    },
    {
      name: 'facts-field.locateBlock depends-on regex (via parseFacts)',
      run: (t) => {
        const r = factsField.parseFacts(t);
        // value null = the probe facts block was not accepted as the field because a depends-on block
        // (recognised by facts-field's own regex) sits before it with prose in between.
        return { rec: r.ok && r.value === null };
      },
    },
  ],
};

const factsTexts = (() => {
  const D = dep(L1);
  const withDep = (tail) => 'Body\n\n' + D + tail;
  return [
    { name: 'lf-terminal', input: withDep('\n\n' + facts(['A-1', 'B-2'])) },
    { name: 'lf-terminal-empty-list', input: withDep('\n\n' + facts([])) },
    { name: 'lf-terminal-directly-after-dep', input: withDep('\n' + facts(['A-1'])) },
    { name: 'crlf-whole', input: crlf(withDep('\n\n' + facts(['A-1']))) },
    { name: 'crlf-facts-only', input: withDep('\n\n') + crlf(facts(['A-1'])) },
    { name: 'crlf-mixed-open-crlf-close-lf', input: withDep('\n\n') + '```kekrop-facts/1\r\n["A-1"]\n```' },
    { name: 'crlf-mixed-open-lf-close-crlf', input: withDep('\n\n') + '```kekrop-facts/1\n["A-1"]\r\n```' },
    { name: 'trailing-ws-after-closing-fence', input: withDep('\n\n' + facts(['A-1']) + '   \n\n') },
    { name: 'trailing-ws-after-closing-fence-crlf', input: crlf(withDep('\n\n' + facts(['A-1']) + '  \n')) },
    { name: 'facts-in-quote-block-only', input: withDep('\n\n' + quote(facts(['A-1']))) },
    { name: 'quoted-example-in-body-then-real', input: 'Body\n\n' + quote(facts(['EX-9'])) + '\n\n' + D + '\n\n' + facts(['A-1']) },
    { name: 'forged-in-body-before-real', input: 'Body\n\n' + facts(['EX-9']) + '\n\n' + D + '\n\n' + facts(['A-1']) },
    { name: 'forged-in-body-no-real', input: 'Body\n\n' + facts(['EX-9']) + '\n\nmore prose\n\n' + D },
    { name: 'forged-before-real-crlf', input: crlf('Body\n\n' + facts(['EX-9']) + '\n\n' + D + '\n\n' + facts(['A-1'])) },
    { name: 'text-after-facts-block', input: withDep('\n\n' + facts(['A-1']) + '\n\nafterword') },
    { name: 'prose-between-dep-and-facts', input: withDep(STRAY + facts(['A-1'])) },
    { name: 'prose-between-dep-and-facts-crlf', input: crlf(withDep(STRAY + facts(['A-1']))) },
    { name: 'facts-before-dep', input: 'Body\n\n' + facts(['A-1']) + '\n\n' + D },
    { name: 'facts-indented-4', input: withDep('\n\n' + indent(facts(['A-1']), 4)) },
    { name: 'facts-not-at-line-start', input: withDep('\n\nprose ' + facts(['A-1'])) },
    { name: 'invalid-json', input: withDep('\n\n```kekrop-facts/1\n[nope\n```') },
    { name: 'invalid-json-crlf', input: crlf(withDep('\n\n```kekrop-facts/1\n[nope\n```')) },
    { name: 'non-array', input: withDep('\n\n```kekrop-facts/1\n{"a":1}\n```') },
    { name: 'empty-string-entry', input: withDep('\n\n```kekrop-facts/1\n["A-1",""]\n```') },
    { name: 'empty-block-body', input: withDep('\n\n```kekrop-facts/1\n\n```') },
    { name: 'unterminated-facts-fence', input: withDep('\n\n```kekrop-facts/1\n["A-1"]') },
    { name: 'no-facts-block', input: withDep('') },
    { name: 'legacy-no-dep-terminal-facts', input: 'Body only\n\n' + facts(['A-1']), nodep: true },
    { name: 'legacy-no-dep-terminal-facts-crlf', input: crlf('Body only\n\n' + facts(['A-1'])), nodep: true },
    { name: 'empty-text', input: '', nodep: true },
  ].map((c) => ({ name: c.name, input: c.input, nodep: !!c.nodep }));
})();

// facts readers return {present, value}: present = a facts block was located (valid or not).
const factsView = (res) => {
  if (res.ok) return res.value === null ? { present: false } : { present: true, value: res.value };
  return { present: true, value: 'refused' };
};

const factsShape = {
  name: 'facts fence (kekrop-facts/1)',
  keys: ['present', 'value'],
  anchors: {
    'lf-terminal': { present: true, value: ['A-1', 'B-2'] },
    'crlf-whole': { present: true, value: ['A-1'] },
    'no-facts-block': { present: false },
    'invalid-json': { present: true, value: 'refused' },
    'text-after-facts-block': { present: false },
  },
  cases: factsTexts.map((c) => ({ name: c.name, input: c.input })),
  readers: [
    { name: 'facts-field.parseFacts', run: (t) => factsView(factsField.parseFacts(t)) },
    { name: 'facts-field.stripFacts', run: (t) => ({ present: factsField.stripFacts(t) !== t }) },
    {
      // parseDescription refuses a description with no depends-on block before it looks at facts:
      // by contract it has no answer for those inputs (the legacy-tolerant reader covers them).
      name: 'policy.parseDescription',
      applies: (t) => policy.parseDependsOn(t).ok,
      run: (t) => {
        const r = policy.parseDescription(t);
        if (r.ok) return factsView({ ok: true, value: r.facts });
        return { present: true, value: 'refused' };
      },
    },
    {
      name: 'policy.parseDescriptionLegacyTolerant',
      run: (t) => {
        const r = policy.parseDescriptionLegacyTolerant(t);
        if (r.factsError) return { present: true, value: 'refused' };
        return factsView({ ok: true, value: r.facts });
      },
    },
  ],
};

// ---------------------------------------------------------------------------
// 5. Dispatch-window markers
// ---------------------------------------------------------------------------
const T0 = '2026-09-29T00:00:00.000Z';
const T1 = '2026-09-29T00:20:00.000Z';
function win(role, extra, ended) {
  return Object.assign(
    {
      seq: 1, role, kind: 'initial', model: { family: 'sonnet', id: 'sonnet-5' },
      started: T0, ended: ended === undefined ? T1 : ended,
      input: 1, output: 2, cache_read: 0, cache_write: 0, cache_write_1h: 0, tokens: 3,
    },
    extra || {},
  );
}

// A null marker value is not a case: the report schema refuses it, so no stored window can carry one.
// Each case builds a CLOSED window; `extra` carries the markers, `ended` overrides the close instant.
const windowCases = [
  { name: 'no-marker', extra: {} },
  { name: 'autoClosed-alone', extra: { autoClosed: true } },
  { name: 'autoClosed-false', extra: { autoClosed: false } },
  { name: 'autoClosed-alone-zero-length', extra: { autoClosed: true }, ended: T0 },
  { name: 'zero-length-no-marker', extra: {}, ended: T0 },
  { name: 'finalizeUpperBound-alone', extra: { finalizeUpperBound: true } },
  { name: 'finalizeUpperBound-false', extra: { finalizeUpperBound: false } },
  { name: 'finalizeUpperBound-with-autoClosed (finalize sweep shape)', extra: { autoClosed: true, finalizeUpperBound: true } },
  { name: 'closeDelayed-alone-orchestrator-delay', extra: { closeDelayed: { cause: 'orchestrator-delay', reason: 'late' } } },
  { name: 'closeDelayed-alone-channel-outage', extra: { closeDelayed: { cause: 'channel-outage', reason: 'down' } } },
  { name: 'closeDelayed-alone-other', extra: { closeDelayed: { cause: 'other', reason: 'x' } } },
  { name: 'clockStepBackMs-alone', extra: { clockStepBackMs: 5000 } },
  { name: 'clockStepBackMs-alone-zero-length', extra: { clockStepBackMs: 5000 }, ended: T0 },
  { name: 'clockStepBackMs-zero', extra: { clockStepBackMs: 0 } },
  { name: 'autoClosed-and-closeDelayed', extra: { autoClosed: true, closeDelayed: { cause: 'other', reason: 'x' } } },
  { name: 'every-marker', extra: { autoClosed: true, finalizeUpperBound: true, closeDelayed: { cause: 'other', reason: 'x' }, clockStepBackMs: 1 } },
].map((c) => ({ name: c.name, input: { extra: c.extra, ended: c.ended } }));

// -- fake GitLab for the two billing paths (same shape as tests/mcp-gitlab-time-billing.test.sh)
const PROJECT_ID = 1;
const USERNAMES = { coder: 'kekrop-coder', reviewer: 'kekrop-reviewer', architect: 'kekrop-architect' };
let state;
let iidCounter = 8000;
function newState(dispatches) {
  iidCounter += 1;
  const taskIid = iidCounter;
  state = {
    taskIid,
    labels: new Set(['status::impl']),
    labelEvents: [],
    spendPosts: [],
    note: {
      id: 5000 + taskIid,
      body: reportSchema.renderReportComment({
        schema: 'kekrop-task-report/1', task: taskIid, issue: null, branch: 'task/' + taskIid + '-corpus-fixture',
        mr: null, dispatches, draft: true, adoptionEntryText: null, followUpsText: null,
      }),
    },
    currentRole: 'coder',
  };
}
const fakeClient = {
  async rest(req) {
    const base = '/projects/' + PROJECT_ID + '/issues/' + state.taskIid;
    const lastPage = { 'x-next-page': '' };
    if (req.method === 'GET' && req.path === base + '/notes') return { json: [state.note], headers: lastPage };
    if (req.path === base + '/notes/' + state.note.id) {
      if (req.method === 'PUT') state.note.body = req.body.body;
      return { json: state.note, headers: {} };
    }
    if (req.method === 'GET' && req.path === base + '/resource_label_events') return { json: state.labelEvents, headers: lastPage };
    if (req.method === 'POST' && req.path === base + '/add_spent_time') {
      state.spendPosts.push({ duration: req.body.duration, summary: req.body.summary });
      return { json: { total_time_spent: 1 }, headers: {} };
    }
    throw new Error('fake client: unexpected request ' + req.method + ' ' + req.path);
  },
};
ctxLib.resolveContext = () => ({ host: 'http://stub.invalid', role: state.currentRole, projectId: PROJECT_ID });
ctxLib.getClient = () => ({ client: fakeClient, projectId: PROJECT_ID });
ctxLib.getProjectConfig = () => ({ roles: Object.fromEntries(Object.entries(USERNAMES).map(([r, u]) => [r, { username: u }])) });
wi.fetchProjectFullPath = async () => 'stub/project';
wi.fetchWorkItemNodeByIid = async () => ({ workItemType: { name: 'Task' } });
wi.parseWidgets = () => ({ labelTitles: Array.from(state.labels) });
wi.patchIssue = async (_c, _p, _i, patch) => {
  for (const label of patch.addLabels || []) {
    state.labels.add(label);
    state.labelEvents.push({ action: 'add', label: { name: label }, created_at: '2026-10-01T00:00:00.000Z', user: { username: USERNAMES[state.currentRole] } });
  }
  return {};
};

const buildWindow = (role, input) => win(role, input.extra, input.ended);

const measureShape = {
  name: 'window markers: may the window be MEASURED',
  keys: ['measurable'],
  anchors: {
    'no-marker': { measurable: true },
    'autoClosed-alone': { measurable: true },
    'closeDelayed-alone-other': { measurable: true },
    'finalizeUpperBound-alone': { measurable: false },
    'clockStepBackMs-alone': { measurable: false },
  },
  cases: windowCases,
  readers: [
    { name: 'report-schema.isGuessedBoundEntry', run: (i) => ({ measurable: !reportSchema.isGuessedBoundEntry(buildWindow('coder', i)) }) },
    { name: 'window-usability.isUsableWindow', run: (i) => ({ measurable: windowUsability.isUsableWindow(buildWindow('coder', i)) }) },
    {
      name: 'report-mining.mineReviewQaRounds',
      run: (i) => ({ measurable: mining.mineReviewQaRounds([], [buildWindow('reviewer', i)], 'reviewer') !== null }),
    },
    {
      name: 'report-schema.validateFinalizedCompleteness (hasLiveDispatchFor)',
      run: (i) => {
        // review is null, so the report is refused as "review null" exactly when a LIVE reviewer window exists.
        const r = reportSchema.validateFinalizedCompleteness({
          route: {}, timing: {}, pipelines: {}, code: {}, review: null, qa: {}, mr: null, outcome: 'x',
          dispatches: [buildWindow('reviewer', i)],
        });
        return { measurable: !r.ok && r.rule === 'finalized-review-null' };
      },
    },
    {
      name: 'close-time-backfill (guessedBound skip)',
      run: async (i) => {
        newState([buildWindow('coder', i)]);
        state.currentRole = 'architect';
        const res = await backfillUntrackedDispatchWindows(fakeClient, PROJECT_ID, state.taskIid, JSON.parse(JSON.stringify(reportSchema.findReportNote([state.note]).report)), state.note.id);
        return { measurable: !res.windows.some((w) => w.guessedBound === true) };
      },
    },
  ],
};

const billShape = {
  name: 'window markers: may the window be BILLED',
  keys: ['billed'],
  anchors: {
    'no-marker': { billed: true },
    'autoClosed-alone': { billed: false },
    'closeDelayed-alone-other': { billed: false },
    'finalizeUpperBound-alone': { billed: false },
    'clockStepBackMs-alone': { billed: false },
  },
  cases: windowCases,
  readers: [
    { name: 'window-usability.lateCloseReason', run: (i) => ({ billed: windowUsability.lateCloseReason(buildWindow('coder', i)) === null }) },
    {
      name: 'handoff-signal.recordSpentTime (role signal path)',
      run: async (i) => {
        newState([buildWindow('coder', i)]);
        state.currentRole = 'coder';
        const res = await handoffSignal.handler({ taskIid: state.taskIid, kind: 'done' });
        if (res.isError !== false) throw new Error('handoff_signal refused: ' + JSON.stringify(res));
        return { billed: state.spendPosts.length > 0 };
      },
    },
    {
      name: 'close-time-backfill (Architect close path)',
      run: async (i) => {
        newState([buildWindow('coder', i)]);
        state.currentRole = 'architect';
        await backfillUntrackedDispatchWindows(fakeClient, PROJECT_ID, state.taskIid, JSON.parse(JSON.stringify(reportSchema.findReportNote([state.note]).report)), state.note.id);
        return { billed: state.spendPosts.length > 0 };
      },
    },
  ],
};

(async () => {
  for (const shape of [reportShape, parkShape, dependsShape, factsShape, measureShape, billShape]) {
    await runShape(shape);
  }
  if (failures.length > 0) {
    process.stdout.write(failures.join('\n') + '\n' + failures.length + ' disagreement(s)\n');
    process.exit(1);
  }
  const parts = Object.entries(coverage).map(([n, c]) => `${n}: ${c.readers} readers x ${c.cases} cases`);
  caseGuard.reached();
  process.stdout.write('OK: shared-reader-corpus - every reader of a shape agrees on every corpus case (' + parts.join('; ') + ')\n');
})().catch((e) => {
  process.stdout.write('FAIL [harness]: ' + (e && e.stack ? e.stack : e) + '\n');
  process.exit(1);
});
NODE_EOF

REPO_ROOT="$REPO_ROOT" WORK_DIR="$WORK_DIR" MCP_GITLAB_CLAUDE_PROJECTS_DIR="$WORK_DIR/no-such-claude-projects" node "$RUNNER"
