#!/usr/bin/env node
// VENDORED from agent-core@v2.0.17 — do not edit here; open a task in agent-core
// apply-legacy-scalar-token-split.cjs — fills an ALREADY-FINALIZED
// kekrop-task-report/1 report's LEGACY SCALAR-ONLY `dispatches[]` entries
// (agent-core Task #550's own `isLegacyScalarOnly` shape: a real, already-
// MEASURED `tokens` grand total, with the five-way input/output/cache
// breakdown beneath it null/absent) by SPLITTING that KNOWN total
// proportionally, using the SAME (role, kind) average ratios `tooling/
// apply-token-split-averages.cjs` computes — never by inventing a whole
// number the way a plain average would.
//
// WHY THIS IS A SEPARATE SCRIPT, NOT A MODE OF apply-token-split-
// averages.cjs (agent-core Task #552's own explicit instruction: "the 37
// legacy scalar-only entries get a different, strictly better branch — keep
// it separate code"). A legacy-scalar entry is not the same epistemic
// state as a fully-unmeasured one, and conflating them into one code path
// would throw away a real measurement:
//   - A fully-unmeasured entry (apply-token-split-averages.cjs's own
//     target) has NOTHING real on it at all — every one of the six fields
//     is null. Filling it wholesale with the group's raw average VALUES is
//     the least-bad available answer, but every one of the six numbers
//     written is entirely synthetic.
//   - A legacy-scalar entry (THIS script's own target) already carries a
//     REAL, MEASURED `tokens` total — Task #546's own investigation
//     confirmed all 37 of these are the scalar total `report_finalize`'s
//     OWN live capture wrote at close time, on data written before this
//     project's write paths ever enforced an all-or-nothing five-way split
//     (`tools/lib/token-split-completeness.cjs`'s own `isLegacyScalarOnly`
//     header has the full provenance). Overwriting that total with a
//     wholesale average would DISCARD a real number in favour of a
//     synthetic one it does not even need — the total is already known.
// This script therefore never touches `tokens` at all for a target entry:
// it keeps the entry's own already-stored total EXACTLY, and only
// estimates how that already-correct total is SHAPED across the five
// underlying fields, by the (role, kind) group's own average RATIOS (never
// its raw values) — real data survives, only the breakdown is estimated.
//
// WHY THIS IS AUTHORIZED AT ALL (agent-core Task #552, Issue #537's own
// closing pass — see `tooling/apply-token-split-averages.cjs`'s own header,
// "THE UNLOCK IS BOUNDED, TWICE NOW, NEVER A STANDING PERMISSION", for the
// full decision text this script shares). Task #550 measured this
// population precisely (37 entries: 23 on `kekrop-lab/kekrop-framework/
// back/core`, 14 on `kekrop-lab/dashboards/dashboard` — Task #546's own
// record, `docs/sibling-projects-token-split-repair-run.md` §6) and named
// the gap this script closes: no existing tool could record ANYTHING for a
// report whose unmeasured entries are ALL legacy-scalar-shaped, because
// `isEntryUnmeasured`'s own "all six fields null" test never matches an
// entry that already has a non-null `tokens`. This script is the FIRST tool
// that reaches these 37 entries at all — not `apply-measured-token-
// splits.cjs`'s own `--mark-unresolved` (needs `isEntryUnmeasured` true, it
// never is here), not `apply-token-split-averages.cjs` (its own
// `isFullyUnmeasured` target check is the identical "all six null" test,
// for the identical reason: overwriting a KNOWN total with a synthetic one
// is never this project's answer to "we don't have the breakdown").
//
// THE GO-FORWARD RULE THIS SCRIPT NEVER TOUCHES. Exactly as `apply-token-
// split-averages.cjs`'s own header states: this is a bounded, one-time
// backfill of an ALREADY-CLOSED historical population. `report_finalize`'s
// own live write paths have enforced all-or-nothing token-split presence
// since well before this population existed (`isLegacyScalarOnly`'s own
// header: "this shape is IMPOSSIBLE to produce through any write path this
// project ships today") — no new legacy-scalar entry can be created going
// forward, so this script has no standing population to grow into.
//
// METHOD.
//   1. For each `--target <iid>` (required, repeatable — this script never
//      sweeps a project on its own, the same discipline every sibling
//      script in this family uses): read the report (must be finalized,
//      `draft === false`) and find every `dispatches[]` entry
//      `tools/lib/token-split-completeness.cjs`'s own `isLegacyScalarOnly`
//      names.
//   2. Build the SAME (role, kind) measured corpus and group averages
//      `apply-token-split-averages.cjs` builds — `tools/lib/token-split-
//      average-corpus.cjs`'s own `scanProjectForCorpus`/
//      `computeGroupAverages`, reused verbatim (never a second corpus scan
//      or a second arithmetic implementation) — so the two scripts can
//      never disagree about what "the average (role, kind) split on this
//      project" means. The identical `MIN_SAMPLE_SIZE` floor (5) applies:
//      a (role, kind) group below it gets no ratio split either, named and
//      skipped exactly like a plain-average target would be.
//   3. For each legacy-scalar entry whose (role, kind) has a usable
//      average: `tools/lib/token-split-average-corpus.cjs`'s own
//      `splitKnownTotalByRatios(total, avg.values)` divides the entry's
//      OWN ALREADY-STORED `tokens` total across `input`/`output`/
//      `cache_read`/`cache_write`, proportionally to the group's average
//      ratios, using the largest-remainder method so the four written
//      fields sum to EXACTLY the known total (never approximated,
//      never off by a rounding unit). `cache_write_1h` is estimated
//      separately, as the group's own `cache_write_1h`/`cache_write` ratio
//      applied to the just-computed `cache_write` share, clamped to it.
//      `tokens` itself is NEVER changed — the write only ever fills the
//      five previously-null fields.
//   4. Every entry this run actually fills is folded into ONE
//      `corrections[]` entry per report, carrying the
//      `LEGACY-SCALAR RATIO SPLIT, NOT A MEASUREMENT` marker (a DIFFERENT,
//      distinct string from `apply-token-split-averages.cjs`'s own
//      `COMPUTED AVERAGE, NOT A MEASUREMENT` — see `tools/lib/token-split-
//      average-corpus.cjs`'s own header, "TWO MARKERS, NEVER ONE, NEVER
//      CONFLATED", for why the distinction is load-bearing) naming the
//      known total preserved exactly, the sample size the ratios came
//      from, and the resulting per-field split.
//
// WHY THIS IS IDENTIFIABLE AS AN ESTIMATE, THE SAME CONDITION Task #552's
// own brief states for the plain-average script: the marker text above is
// exactly what `tooling/report-completeness-oracle.cjs` greps for
// (`entry-legacy-scalar-averaged`, never folded into plain `entry-
// complete`) — a future maintainer asking "which of these numbers were
// real" gets an answer from the classification itself, not only from
// reading a corrections[] reason string by hand.
//
// REUSE, NEVER A SECOND IMPLEMENTATION. Credential resolution
// (architect.pat, falling back to agent.pat, never coder.pat) and the
// GitLab client are `gitlab.cjs`'s own `createClient()`. Report discovery
// (`listNotes` + `findReportNote`) and the persisted document shape
// (`persistReport`, the ONE chokepoint every report write goes through,
// agent-core Task #486) are the exact same `tools/lib/` functions every
// sibling script in this family already uses. The corpus scan, the
// per-(role,kind) averaging, the MIN_SAMPLE_SIZE floor and the
// proportional-split arithmetic are ALL `tools/lib/token-split-average-
// corpus.cjs`'s own exported functions — this script's entire job is
// selecting the LEGACY-SCALAR target entries and writing the distinct
// marker, nothing more.
//
// ENDPOINTS REACHED — never a literal URL built in THIS file; every one
// goes through `tools/lib/token-split-average-corpus.cjs`'s own
// `scanProjectForCorpus` and `report-persist.cjs`'s own `persistReport`,
// which in turn call `gitlab.cjs`'s/`notes.cjs`'s already-built REST calls:
// `GET /projects/:id/issues` (`issue_type=task&state=all`, paginated, the
// full-project corpus scan), `GET /projects/:id/issues/:iid/notes`
// (paginated, locates each target report note), `PUT /projects/:id/issues/
// :iid/notes/:noteId` (`persistReport`'s own `updateNote`), `GET /projects/
// :id/issues/:iid/notes/:noteId` (the SAME call's own post-write verify
// read) — the identical four endpoints `apply-token-split-averages.cjs`
// reaches through the SAME shared corpus module, never a second copy.
//
// DRY-RUN IS THE DEFAULT — the identical discipline every sibling script in
// this family uses. Neither mode writes anything without an explicit
// `--write`; a dry run still performs every read and every computation
// needed to validate the result. `--write` persists one report at a time
// and HARD-STOPS on the first write-verify failure.
//
// CREDENTIALS — architect.pat, falling back to agent.pat, NO WIDER (same
// reasoning as every sibling script's own header). Token never accepted as
// a CLI argument, never printed, never written to --log/--out.
//
// Node built-ins plus this repository's own tooling/mcp-gitlab/ library
// modules only — no npm dependency, no shell-out, no second GitLab client.
//
// Usage:
//   node tooling/apply-legacy-scalar-token-split.cjs --host <base-url> \
//     --project <path-or-id> --target <iid> [--target <iid> ...] \
//     [--write] [--out <path>] [--log <path>] [--secrets-dir <path>]
//
// Flags:
//   --host <base-url>      REQUIRED. GitLab base URL, e.g. http://localhost:8929.
//   --project <path-or-id> REQUIRED. The project to read/write reports on.
//   --target <iid>         REQUIRED, repeatable. One Task iid this run is
//                           authorized to split a legacy-scalar total on —
//                           taken from Task #550's own named 37-entry
//                           population (Task #546's own record), never
//                           guessed. A target whose report carries no
//                           legacy-scalar entry any more is skipped and
//                           named, never forced.
//   --write                 Explicit write-pass flag. Absent: dry-run.
//   --out <path>            Where the machine-readable per-task plan/result
//                           is written (JSON). Default: a FRESH directory
//                           OUTSIDE the repository working tree
//                           (`fs.mkdtempSync(path.join(os.tmpdir(),
//                           'apply-legacy-scalar-token-split-'))`, the same
//                           idiom every sibling script in this family uses,
//                           per core/field-notes.md §13).
//   --log <path>            Durable per-write record, flushed BEFORE each
//                           live write is attempted. Default: the SAME
//                           fresh scratch directory --out defaults into.
//   --secrets-dir <path>    TEST-ONLY escape hatch, passed straight through
//                           to gitlab.cjs's own createClient().
//
// Classified architect-only, Task #552 (the identical classification every
// write-capable report-repair tool in this family carries — see `docs/
// decisions/tooling-execution-contexts.md`): this is a WRITE-capable
// report-repair tool and must run only from the Architect's own
// interactive, main-checkout session, never from a dispatched sub-session's
// isolated worktree.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const { createClient, GitlabTokenError } = require(path.join(__dirname, 'mcp-gitlab', 'gitlab.cjs'));
const { nowIso } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-schema.cjs'));
const { validateFinalizedReport } = require(path.join(
  __dirname,
  'mcp-gitlab',
  'tools',
  'lib',
  'report-schema-store.cjs',
));
const { persistReport } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-persist.cjs'));
const { isLegacyScalarOnly } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'token-split-completeness.cjs'));
const {
  LEGACY_SCALAR_RATIO_MARKER,
  groupKey,
  computeGroupAverages,
  splitKnownTotalByRatios,
  scanProjectForCorpus,
} = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'token-split-average-corpus.cjs'));

const DEFAULT_OUT_FILE = 'apply-legacy-scalar-token-split.out.json';
const DEFAULT_LOG_FILE = 'apply-legacy-scalar-token-split.log.json';

// See apply-token-split-averages.cjs's own identical helper for why this is
// a fresh, memoized, OUTSIDE-the-working-tree directory (Task #529/#532,
// core/field-notes.md §13).
let scratchDirCache = null;
function scratchDir() {
  if (!scratchDirCache) {
    scratchDirCache = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-legacy-scalar-token-split-'));
  }
  return scratchDirCache;
}

// ---------------------------------------------------------------------
// Credentials — architect.pat, falling back to agent.pat, NO WIDER.
// ---------------------------------------------------------------------

function resolveClient(host, secretsDir) {
  for (const role of ['architect', 'agent']) {
    try {
      return createClient({ host, role, secretsDir });
    } catch (e) {
      if (!(e instanceof GitlabTokenError)) throw e;
    }
  }
  throw new Error(
    'no GitLab PAT file found for role "architect" or "agent" — this script deliberately never falls back to ' +
      'coder.pat or any other role',
  );
}

// ---------------------------------------------------------------------
// Pure helpers — no network, exported for testing.
// ---------------------------------------------------------------------

/** Whether report.dispatches carries AT LEAST ONE legacy-scalar-only entry — the target shape. */
function reportHasLegacyScalarTarget(report) {
  const dispatches = Array.isArray(report && report.dispatches) ? report.dispatches : [];
  return dispatches.some(isLegacyScalarOnly);
}

/**
 * Builds the corrected dispatches[] array for `report` plus the
 * `corrections[]` reason text, splitting every legacy-scalar-only entry
 * whose OWN (role, kind) has a usable average in `groupAverages` (a
 * `computeGroupAverages().averages` Map). Returns
 * {dispatches, changedFields, filledSeqs, skipped, reasonParts} — the exact
 * same shape `apply-token-split-averages.cjs`'s own `buildCorrectedDispatches`
 * returns, so the two scripts' CLI result/log shapes stay comparable.
 */
function buildLegacyScalarSplit(report, groupAverages, generatedAt, smallSamples) {
  const dispatches = Array.isArray(report.dispatches) ? report.dispatches : [];
  const changedFields = {};
  const filledSeqs = [];
  const skipped = [];
  const reasonParts = [];
  const small = smallSamples || new Map();

  const patched = dispatches.map((entry) => {
    if (!isLegacyScalarOnly(entry)) return entry;
    const key = groupKey(entry.role, entry.kind);
    const avg = groupAverages.get(key);
    if (!avg) {
      const smallInfo = small.get(key);
      if (smallInfo) {
        skipped.push({
          seq: entry.seq,
          role: entry.role,
          kind: entry.kind,
          reason: `sample too small for role="${entry.role}" kind="${entry.kind}" on this project: n=${smallInfo.n} < MIN_SAMPLE_SIZE — ratio split deliberately withheld, not written`,
        });
      } else {
        skipped.push({
          seq: entry.seq,
          role: entry.role,
          kind: entry.kind,
          reason: `no measured corpus for role="${entry.role}" kind="${entry.kind}" on this project`,
        });
      }
      return entry;
    }
    const total = entry.tokens;
    const split = splitKnownTotalByRatios(total, avg.values);
    if (!split) {
      skipped.push({
        seq: entry.seq,
        role: entry.role,
        kind: entry.kind,
        reason: `role="${entry.role}" kind="${entry.kind}" average has a zero-sum ratio base — no ratio to split by`,
      });
      return entry;
    }
    const updated = Object.assign({}, entry, split); // tokens itself is untouched — see this file's own header
    for (const f of Object.keys(split)) {
      changedFields[`dispatches[${entry.seq}].${f}`] = { from: entry[f] === undefined ? null : entry[f], to: split[f] };
    }
    filledSeqs.push(entry.seq);
    reasonParts.push(
      `seq ${entry.seq} (role="${entry.role}", kind="${entry.kind}"): ${LEGACY_SCALAR_RATIO_MARKER} — known total ` +
        `${total} preserved exactly; breakdown estimated from the average ratios of ${avg.n} measured ` +
        `"${entry.role}"/"${entry.kind}" dispatches[] entries on this project as of ${generatedAt}: ` +
        `input=${split.input}, output=${split.output}, cache_read=${split.cache_read}, cache_write=${split.cache_write}, ` +
        `cache_write_1h=${split.cache_write_1h} (largest-remainder rounding; tokens invariant preserved exactly).`,
    );
    return updated;
  });

  return { dispatches: patched, changedFields, filledSeqs, skipped, reasonParts };
}

/**
 * Applies an already-built `{dispatches, changedFields}` correction onto
 * `report`, appending ONE `corrections[]` entry.
 */
function applyLegacyScalarSplitCorrection(report, dispatches, changedFields, reasonParts) {
  const out = Object.assign({}, report, { dispatches });
  const reason =
    'Explicit, batch-scoped user override authorizing a legacy-scalar-total ratio split (this project\'s ordinary ' +
    'default is to leave a legacy-scalar entry\'s breakdown unestimated — this script exists only to execute that ' +
    'named override, never as a general rule): ' +
    reasonParts.join(' ');
  const entryRecord = { at: nowIso(), reason, fields: changedFields };
  out.corrections = (Array.isArray(report.corrections) ? report.corrections : []).concat([entryRecord]);
  return { report: out, entry: entryRecord };
}

// ---------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------

const USAGE_START_MARKER = '// ' + 'Usage:';
const USAGE_END_MARKER = 'Classified ' + 'architect-only';

function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(USAGE_START_MARKER);
  const end = src.indexOf(USAGE_END_MARKER);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^\/\/ ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

function parseArgs(argv) {
  const args = { targets: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    switch (a) {
      case '-h':
      case '--help':
        usage();
        break;
      case '--host':
        args.host = argv[++i];
        break;
      case '--project':
        args.project = argv[++i];
        break;
      case '--target':
        args.targets.push(Number(argv[++i]));
        break;
      case '--write':
        args.write = true;
        break;
      case '--out':
        args.out = argv[++i];
        break;
      case '--log':
        args.log = argv[++i];
        break;
      case '--secrets-dir':
        args.secretsDir = argv[++i];
        break;
      default:
        process.stderr.write(`ERROR: unrecognized argument: ${a}\n`);
        usage();
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.host || !args.project) {
    process.stderr.write('ERROR: --host and --project are both required\n');
    usage();
  }
  if (args.targets.length === 0 || args.targets.some((t) => !Number.isInteger(t) || t <= 0)) {
    process.stderr.write('ERROR: at least one valid --target <iid> is required — this script never sweeps a project on its own\n');
    usage();
  }

  if (!args.out) args.out = path.join(scratchDir(), DEFAULT_OUT_FILE);
  if (!args.log) args.log = path.join(scratchDir(), DEFAULT_LOG_FILE);

  args.project = encodeURIComponent(args.project);

  let client;
  try {
    client = resolveClient(args.host, args.secretsDir);
  } catch (e) {
    process.stderr.write(`ERROR: ${e.message}\n`);
    process.exit(1);
  }

  process.stdout.write(`Scanning project ${args.project} for the measured token-split corpus...\n`);
  const { reportsByIid, corpusByGroup, errors, tasksScanned } = await scanProjectForCorpus(client, args.project);
  for (const e of errors) process.stderr.write(`WARN: ${e}\n`);

  const generatedAt = nowIso();
  const { averages: groupAverages, smallSamples } = computeGroupAverages(corpusByGroup);

  process.stdout.write(`Scanned ${tasksScanned} tasks; measured corpus per (role, kind):\n`);
  for (const avg of groupAverages.values()) {
    process.stdout.write(`  role="${avg.role}" kind="${avg.kind}": n=${avg.n} values=${JSON.stringify(avg.values)}\n`);
  }
  for (const small of smallSamples.values()) {
    process.stdout.write(
      `  role="${small.role}" kind="${small.kind}": sample too small — n=${small.n} < MIN_SAMPLE_SIZE — no ratio split\n`,
    );
  }

  const results = [];
  const logEntries = [];
  let hadError = false;

  for (const iid of args.targets) {
    const found = reportsByIid.get(iid);
    if (!found) {
      results.push({ iid, ok: false, reason: `Task #${iid} carries no finalized kekrop-task-report/1 note (or was not found in this project's scan)` });
      hadError = true;
      continue;
    }
    if (!reportHasLegacyScalarTarget(found.report)) {
      results.push({
        iid,
        ok: true,
        nothingToDo: true,
        reason: `Task #${iid}'s report carries no legacy-scalar-only dispatches[] entry any more — left untouched rather than forced`,
      });
      continue;
    }

    const { dispatches, changedFields, filledSeqs, skipped, reasonParts } = buildLegacyScalarSplit(
      found.report,
      groupAverages,
      generatedAt,
      smallSamples,
    );

    if (filledSeqs.length === 0) {
      results.push({ iid, ok: true, nothingToDo: true, skipped, reason: 'no entry could be split — every (role, kind) on this report has no usable corpus' });
      continue;
    }

    const { report: corrected, entry } = applyLegacyScalarSplitCorrection(found.report, dispatches, changedFields, reasonParts);
    const check = validateFinalizedReport(corrected);
    if (!check.ok) {
      results.push({ iid, ok: false, reason: `corrected report fails the finalized schema: ${check.reason}`, filledSeqs, skipped });
      hadError = true;
      continue;
    }

    if (!args.write) {
      results.push({ iid, ok: true, wrote: false, filledSeqs, skipped, changedFields, reasonPreview: entry.reason });
      continue;
    }

    logEntries.push({ iid, noteId: found.note.id, fields: entry.fields, reason: entry.reason, at: entry.at });
    fs.writeFileSync(args.log, JSON.stringify(logEntries, null, 2), 'utf8');

    const persisted = await persistReport(client, args.project, iid, found.note.id, corrected);
    if (!persisted.ok) {
      results.push({ iid, ok: false, reason: `write refused: ${persisted.rule}: ${persisted.reason}`, filledSeqs, skipped });
      hadError = true;
      process.stderr.write(`ERROR: task #${iid}: write refused: ${persisted.reason}\n`);
      process.stderr.write('HARD STOP: refusing to touch any further Task after a write-time failure.\n');
      break;
    }

    results.push({ iid, ok: true, wrote: true, filledSeqs, skipped, changedFields, noteId: found.note.id });
    process.stdout.write(`TASK ${iid}: WROTE ratio splits for seq(s) ${JSON.stringify(filledSeqs)}\n`);
  }

  fs.writeFileSync(
    args.out,
    JSON.stringify(
      {
        generatedAt,
        tasksScanned,
        groupAverages: Object.fromEntries(Array.from(groupAverages.entries()).map(([k, v]) => [k, v])),
        smallSamples: Object.fromEntries(Array.from(smallSamples.entries()).map(([k, v]) => [k, v])),
        results,
      },
      null,
      2,
    ),
    'utf8',
  );
  process.stdout.write(
    `${args.write ? 'WRITE' : 'DRY-RUN'}: targets=${results.length} errors=${results.filter((r) => !r.ok).length} out=${args.out}\n`,
  );
  if (hadError) process.exit(1);
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    process.exit(1);
  });
} else {
  module.exports = {
    reportHasLegacyScalarTarget,
    buildLegacyScalarSplit,
    applyLegacyScalarSplitCorrection,
  };
}
