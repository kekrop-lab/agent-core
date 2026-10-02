#!/usr/bin/env node
// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
// apply-token-split-averages.cjs — fills an ALREADY-FINALIZED
// kekrop-task-report/1 report's `dispatches[]` entries that carry NO
// measured token split (all six token fields null) with a COMPUTED AVERAGE,
// per (role, kind), mined from the SAME project's own reports that DO carry
// one.
//
// WHY THIS EXISTS, AND WHY IT IS NOT THE ORDINARY ANSWER (agent-core Task
// #508, Issue #480's residual; RE-AUTHORIZED, bounded to a second named
// pass, by agent-core Task #552, Issue #537's own closing pass — see "THE
// UNLOCK IS BOUNDED, TWICE NOW, NEVER A STANDING PERMISSION" below). This
// project's own default rule — set by Issue #480's earlier decision №23,
// restated and held firm as the GO-FORWARD rule by Task #552's own maintainer
// decision — is the OPPOSITE of what this script does: "restore from the
// local transcript where it survives; the rest gets an honest
// `tokensUnavailable` reason, never an average", because a written average
// is indistinguishable, in the field itself, from a real measurement. Task
// #508 carried a FRESH, explicit user decision reversing that rule for
// exactly 70 already-decided reports across three projects — the Architect
// objected on the identical "indistinguishable from a measurement" ground
// and the user reaffirmed anyway. Task #552 carries a SECOND, independently
// stated reversal, quoted verbatim on its own Task description, in two
// parts where the second bounds the first: "if it cannot be recovered,
// write average values ... firm and will not change" — immediately followed
// by "averaging is only for our repo's own backfill ... once counting is
// fixed [it] will no longer be needed, and if it genuinely cannot be
// recorded, it will be null, not an average, but only after all the fixes."
// This script exists ONLY to execute these two reversed, EXPLICITLY BOUNDED
// decisions, never to make averaging a general answer: nothing here is
// wired into `report_finalize`, any role's routine duties, or any other
// script in this family, and it refuses to run at all without an explicit
// `--target` list naming exactly which reports a decision covers (never
// "every unmeasured report this project has").
//
// THE UNLOCK IS BOUNDED, TWICE NOW, NEVER A STANDING PERMISSION. Task #508
// bounded itself to 70 named reports across three projects. Task #552 does
// NOT widen that scope to "any project, any time a maintainer says so" —
// it bounds itself, by name, to its OWN three named backfill populations
// (Issue #537's own closing inventory): the 44 unrecoverable entries across
// `kekrop-lab/kekrop-framework/back/core` and `kekrop-lab/dashboards/
// dashboard` (Task #546's own record), the 26 unrecoverable entries on
// `kekrop-lab/agent-core/instructions` itself (Task #545's own record), and
// — via this file's own sibling `tooling/apply-legacy-scalar-token-
// split.cjs`, a DIFFERENT script for a DIFFERENT, strictly better shape,
// never this file's own `--target` list — the 37 legacy scalar-only
// entries Task #550 named. A THIRD population, discovered after either
// pass, is NOT automatically in scope: it needs its own named decision, the
// same way Task #552 needed one rather than simply reusing Task #508's.
// This file's own `--target` refusal (see below) is what makes that bound
// mechanically real, not merely stated in prose: an iid not already
// decided for by name is not a valid `--target` value for either pass.
//
// THE GO-FORWARD RULE THIS SCRIPT NEVER TOUCHES (restated here because an
// earlier version of this header, and of `apply-measured-token-
// splits.cjs`'s and `tooling/restore-missing-dispatches.cjs`'s own headers,
// stated the OLD "no averages, ever" rule as though it still held without
// qualification — Task #552's own instruction: correct every shipped header
// that still cites that as unqualified, while keeping the real rule
// prominent). Once the counting fixes Task #552 itself depends on land
// (#548/#550/#551/#554), a genuinely unresolvable dispatch on ANY project
// STILL records `null` together with its `tools/lib/token-split-
// reason.cjs` reason, exactly as it does today — never an average. This
// script is not wired into `report_finalize`, is not run by any role's
// routine duties, and this Task does not retire a single value out of that
// reason vocabulary. Averaging is the backfill's own one-time answer for a
// FIXED, ALREADY-CLOSED historical population; it is never the live path's
// answer for a dispatch that fails to measure ITSELF from now on.
//
// METHOD. For the SAME project (`--project`), scan every closed Task's
// FINALIZED report (draft === false) and collect every `dispatches[]` entry
// whose all six token-split fields (`input`/`output`/`cache_read`/
// `cache_write`/`cache_write_1h`/`tokens`) are already present and
// non-null — the "measured corpus". Group that corpus BY (ROLE, KIND) —
// never blended across roles (a Reviewer pass and a Coder pass are not the
// same size, Task #508's own instruction), and, since Task #552, never
// blended across "initial" and "rework" either (an initial round and its
// own immediately-following rework round can differ by an order of
// magnitude or more on this project's own measured history — see
// `tools/lib/token-split-average-corpus.cjs`'s own header, "WHY A GROUP IS
// (project, role, kind)", for the full defence of this change from Task
// #508's own role-only grouping). Per (role, kind) group, compute the
// arithmetic mean of each of the five STORED fields (`input`, `output`,
// `cache_read`, `cache_write`, `cache_write_1h`), rounded to the nearest
// integer. `tokens` is never averaged directly: it is RECOMPUTED as
// `input + output + cache_read + cache_write` from the just-rounded
// components, so the written entry still satisfies the same
// tokens-equals-sum invariant a real measurement does
// (`report-schema.cjs`'s own `validateTokenSplit`, not itself enforced by
// `persistReport`'s shape-only check, but honoured here anyway rather than
// writing a value nothing would ever catch as wrong). `cache_write_1h` is
// clamped to `cache_write` for the identical reason (the same invariant
// `validateTokenSplit` holds every LIVE write to).
//
// A (role, kind) GROUP WITH FEWER THAN `MIN_SAMPLE_SIZE` (5) MEASURED
// ENTRIES GETS NO AVERAGE AT ALL — see `tools/lib/token-split-average-
// corpus.cjs`'s own header, "WHY A MINIMUM SAMPLE SIZE EXISTS, AND WHY IT
// IS 5", for the full defence (Task #552's own explicit instruction: "make
// the small-sample case behave deliberately rather than incidentally"). A
// group below the floor is reported by name, with its own actual `n`, in
// EXACTLY the same "skipped" shape a zero-size group already used — never
// silently degraded to a lower-confidence number nobody asked for, and
// never distinguishable from a genuine zero-corpus skip only by reading the
// reason string closely: both are "this run wrote nothing for this seq",
// named why.
//
// A role/kind combination with a ZERO-SIZE measured corpus has no average
// to compute — this script never invents a placeholder or borrows another
// role's or kind's number, and never falls back to a different project's
// own corpus either (Task #508: "do not source anything from the
// dashboard" — sourcing from a DIFFERENT project's corpus would be the
// identical category error, averaging over data this project's own history
// never produced). Every `dispatches[]` entry whose (role, kind) has no
// corpus, or a too-small one, is left untouched and reported by name (Task
// iid + seq + role + kind), never silently skipped.
//
// REUSE, NEVER A SECOND IMPLEMENTATION. Credential resolution
// (architect.pat, falling back to agent.pat, never coder.pat) and the
// GitLab client are `gitlab.cjs`'s own `createClient()`/`restPaginated` —
// the SAME client the MCP server itself uses. Report discovery
// (`listNotes` + `findReportNote`) and the persisted document shape
// (`persistReport`, the ONE chokepoint every report write goes through,
// agent-core Task #486) are the exact same `tools/lib/` functions
// `report_correct_mined_fields`/`remine-report-fields.cjs` already use.
// The corpus-building, per-(role,kind) averaging, minimum-sample-size gate
// and the two computed-fill markers are `tools/lib/token-split-average-
// corpus.cjs`'s own exported functions (agent-core Task #552 extraction) —
// this script's own sibling, `tooling/apply-legacy-scalar-token-split.cjs`,
// shares the identical corpus/average logic from that ONE module, so the
// two scripts can never compute two different answers for "the average
// (role, kind) split on this project" — this file only adds the ONE thing
// that module deliberately does not do: filling a FULLY unmeasured entry
// wholesale with the plain average.
//
// ENDPOINTS REACHED — never a literal URL built in THIS file any more since
// the Task #552 extraction above; every one goes through `tools/lib/token-
// split-average-corpus.cjs`'s own `scanProjectForCorpus` and `report-
// persist.cjs`'s own `persistReport`, which in turn call `gitlab.cjs`'s/
// `notes.cjs`'s already-built REST calls: `GET /projects/:id/issues`
// (`issue_type=task&state=all`, paginated, the full-project corpus scan),
// `GET /projects/:id/issues/:iid/notes` (paginated, locates each report
// note), `PUT /projects/:id/issues/:iid/notes/:noteId` (`persistReport`'s
// own `updateNote`), `GET /projects/:id/issues/:iid/notes/:noteId` (the
// SAME call's own post-write verify read).
//
// DRY-RUN IS THE DEFAULT — the identical discipline every sibling script in
// this family uses (`report-schema-normalize.cjs`, `remine-report-
// fields.cjs`). Neither mode writes anything without an explicit `--write`;
// a dry run still performs every read needed to compute and validate the
// averages. `--write` persists one report at a time and HARD-STOPS on the
// first write-verify failure, exactly like `remine-report-fields.cjs`.
//
// CREDENTIALS — architect.pat, falling back to agent.pat, NO WIDER (same
// reasoning as `remine-report-fields.cjs`'s own header: a Coder identity
// does not hold edit rights on a report note authored under the Architect
// identity, and this family deliberately never tries every role's
// credential in turn). Token never accepted as a CLI argument, never
// printed, never written to --log/--out.
//
// Node built-ins plus this repository's own tooling/mcp-gitlab/ library
// modules only — no npm dependency, no shell-out, no second GitLab client.
//
// Usage:
//   node tooling/apply-token-split-averages.cjs --host <base-url> \
//     --project <path-or-id> --target <iid> [--target <iid> ...] \
//     [--write] [--out <path>] [--log <path>]
//
// Flags:
//   --host <base-url>      REQUIRED. GitLab base URL, e.g. http://localhost:8929.
//   --project <path-or-id> REQUIRED. The project to read/write reports on.
//   --target <iid>         REQUIRED, repeatable. One Task iid this run is
//                           authorized to fill an average into — taken from
//                           one of this file's own named, bounded backfill
//                           decisions (see "THE UNLOCK IS BOUNDED, TWICE
//                           NOW" above), never guessed. A target whose
//                           report does not actually match "dispatches[]
//                           non-empty, every entry all-null" any more is
//                           skipped and named, never forced.
//   --write                 Explicit write-pass flag. Absent: dry-run.
//   --out <path>            Where the machine-readable per-task plan/result
//                           is written (JSON). Default (Task #532): a FRESH
//                           directory OUTSIDE the repository working tree
//                           (`fs.mkdtempSync(path.join(os.tmpdir(),
//                           'apply-token-split-averages-'))`, the same
//                           idiom tooling/backfill-dispatch-tokens.cjs and
//                           tooling/detect-timing-closed-drop.cjs already
//                           use), holding apply-token-split-averages.out.json
//                           — never a plain repo-root-relative filename any
//                           more, per core/field-notes.md §13 (Task #529).
//                           Pass --out explicitly to write anywhere else,
//                           repo tree included, if that is genuinely wanted.
//   --log <path>            Durable per-write record, flushed BEFORE each
//                           live write is attempted. Default (Task #532):
//                           the SAME fresh scratch directory --out defaults
//                           into (see just above), holding
//                           apply-token-split-averages.log.json — never a
//                           plain repo-root-relative filename any more.
//   --secrets-dir <path>    TEST-ONLY escape hatch, passed straight through
//                           to gitlab.cjs's own createClient().
//
// Classified architect-only, Task #547 -- narrowed from agent-facing (Task
// #508 — Issue #480's residual, the second batch of the user's decisions of
// 2026-09-04): this is a WRITE-capable report-repair tool and must run only
// from the Architect's own interactive, main-checkout session, never from a
// dispatched sub-session's isolated worktree. Same architect.pat/agent.pat
// resolution as report-schema-normalize.cjs/remine-report-fields.cjs; not
// wired into any CI job or role's routine duties.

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
const {
  TOKEN_FIELDS,
  groupKey,
  syntheticSeqSet,
  addReportToCorpus,
  buildCorpusFromReports,
  computeGroupAverages,
  scanProjectForCorpus,
} = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'token-split-average-corpus.cjs'));

const DEFAULT_OUT_FILE = 'apply-token-split-averages.out.json';
const DEFAULT_LOG_FILE = 'apply-token-split-averages.log.json';

// The default --out/--log location — a FRESH directory OUTSIDE the
// repository working tree, never a plain repo-root-relative filename (Task
// #532, core/field-notes.md §13, Task #529). Same os.tmpdir()+
// fs.mkdtempSync idiom tooling/backfill-dispatch-tokens.cjs and
// tooling/detect-timing-closed-drop.cjs already use. --out and --log share
// ONE scratch directory when both are left to default, so the two files
// this run's own scratch output produces still sit next to each other, the
// way they did at the repo root under the old default. Lazily created —
// only when the caller actually left at least one of the two flags unset —
// and memoized so a run needing both defaults gets the SAME directory for
// both, never two different ones from two separate mkdtempSync calls.
let scratchDirCache = null;
function scratchDir() {
  if (!scratchDirCache) {
    scratchDirCache = fs.mkdtempSync(path.join(os.tmpdir(), 'apply-token-split-averages-'));
  }
  return scratchDirCache;
}

// ---------------------------------------------------------------------
// Credentials — architect.pat, falling back to agent.pat, NO WIDER. See
// this file's own header.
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
// Pure helpers — no network, exported for testing. Corpus/average
// arithmetic itself lives in tools/lib/token-split-average-corpus.cjs
// (agent-core Task #552 extraction) and is re-exported below unchanged, so
// existing callers/tests importing it FROM this file keep working; only
// the entry-fill logic below is specific to THIS script.
// ---------------------------------------------------------------------

/** Whether a dispatches[] entry carries a fully-measured (all six present, non-null) token split. */
function isFullyMeasured(entry) {
  return TOKEN_FIELDS.every((f) => entry && entry[f] !== null && entry[f] !== undefined && typeof entry[f] === 'number');
}

/** Whether a dispatches[] entry carries NO measurement at all (all six null/absent). */
function isFullyUnmeasured(entry) {
  return TOKEN_FIELDS.every((f) => !entry || entry[f] === null || entry[f] === undefined);
}

/**
 * Whether report.dispatches is non-empty and AT LEAST ONE entry is fully
 * unmeasured — the target shape. WIDENED by Task #552 from the original
 * Task #508 rule (dispatches non-empty and EVERY entry unmeasured): Task
 * #552's own two named backfill populations are dominated by MIXED reports
 * — an otherwise fully-measured report carrying one or two entries Task
 * #545/#546 already marked `dispatch-interrupted-unreadable` (`docs/
 * residual-token-split-repair-run.md`, `docs/sibling-projects-token-split-
 * repair-run.md`) — never a report where NOTHING at all was ever measured.
 * Requiring the WHOLE report to be unmeasured, as Task #508's own narrower
 * population happened to allow, would silently skip almost every report
 * this Task actually needs to touch. `buildCorrectedDispatches` below
 * already operates per-entry regardless — this function only gates which
 * `--target` iids are even worth attempting.
 */
function reportHasAnyUnmeasuredTarget(report) {
  const dispatches = Array.isArray(report && report.dispatches) ? report.dispatches : [];
  return dispatches.length > 0 && dispatches.some(isFullyUnmeasured);
}

/**
 * Builds the corrected dispatches[] array for `report` plus the
 * `corrections[]` reason text, filling every fully-unmeasured entry whose
 * OWN (role, kind) has a computed average in `groupAverages` (a
 * `computeGroupAverages().averages` Map, keyed by `groupKey(role, kind)`).
 * Returns {dispatches, changedFields, filledSeqs, skipped} —
 * `changedFields` is the `{fieldPath: {from, to}}` map for the single
 * corrections[] entry this report gets; `skipped` names any entry whose
 * (role, kind) had no corpus at all OR a corpus below MIN_SAMPLE_SIZE (the
 * latter named via `smallSamples`, so the two reasons are never
 * indistinguishable in the report).
 */
function buildCorrectedDispatches(report, groupAverages, generatedAt, smallSamples) {
  const dispatches = Array.isArray(report.dispatches) ? report.dispatches : [];
  const changedFields = {};
  const filledSeqs = [];
  const skipped = [];
  const reasonParts = [];
  const small = smallSamples || new Map();

  const patched = dispatches.map((entry) => {
    if (!isFullyUnmeasured(entry)) return entry;
    const key = groupKey(entry.role, entry.kind);
    const avg = groupAverages.get(key);
    if (!avg) {
      const smallInfo = small.get(key);
      if (smallInfo) {
        skipped.push({
          seq: entry.seq,
          role: entry.role,
          kind: entry.kind,
          reason: `sample too small for role="${entry.role}" kind="${entry.kind}" on this project: n=${smallInfo.n} < MIN_SAMPLE_SIZE — average deliberately withheld, not written`,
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
    const updated = Object.assign({}, entry);
    for (const f of TOKEN_FIELDS) {
      changedFields[`dispatches[${entry.seq}].${f}`] = { from: entry[f] === undefined ? null : entry[f], to: avg.values[f] };
      updated[f] = avg.values[f];
    }
    filledSeqs.push(entry.seq);
    reasonParts.push(
      `seq ${entry.seq} (role="${entry.role}", kind="${entry.kind}"): COMPUTED AVERAGE, NOT A MEASUREMENT — mean ` +
        `(rounded) of ${avg.n} measured "${entry.role}"/"${entry.kind}" dispatches[] entries on this project as of ` +
        `${generatedAt}; tokens recomputed as input+output+cache_read+cache_write from the averaged components, ` +
        'cache_write_1h clamped to <= cache_write.',
    );
    return updated;
  });

  return { dispatches: patched, changedFields, filledSeqs, skipped, reasonParts };
}

/**
 * Applies an already-built `{dispatches, changedFields}` correction onto
 * `report`, appending ONE `corrections[]` entry — the SAME shape
 * `applyMinedFieldsCorrection`/`applyDispatchEntryCorrection` already use
 * ({at, reason, fields}), reused rather than re-derived.
 */
function applyTokenSplitAverageCorrection(report, dispatches, changedFields, reasonParts) {
  const out = Object.assign({}, report, { dispatches });
  const reason =
    'Explicit, batch-scoped user override authorizing a computed-average fill (this project\'s ordinary default ' +
    'is to record dispatchesUnavailable rather than an average — this script exists only to execute that named ' +
    'override, never as a general rule): ' +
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
  // No `out`/`log` default here any more (Task #532) — an explicit --out/
  // --log stays exactly what the caller typed; an OMITTED one is resolved
  // to the shared scratch directory in main(), never eagerly here, so
  // parseArgs itself never touches the filesystem.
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

  // Resolve --out/--log defaults now (Task #532) — only ever into the
  // shared scratch directory, only for whichever of the two the caller did
  // NOT pass explicitly. See scratchDir()'s own header above.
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
      `  role="${small.role}" kind="${small.kind}": sample too small — n=${small.n} < MIN_SAMPLE_SIZE — no average\n`,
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
    if (!reportHasAnyUnmeasuredTarget(found.report)) {
      results.push({
        iid,
        ok: true,
        nothingToDo: true,
        reason:
          "Task #" +
          iid +
          "'s report no longer matches the target shape (dispatches[] non-empty, every entry all-null) — " +
          'left untouched rather than forced; this is a disagreement with the inventory this run was given, worth reporting',
      });
      continue;
    }

    const { dispatches, changedFields, filledSeqs, skipped, reasonParts } = buildCorrectedDispatches(
      found.report,
      groupAverages,
      generatedAt,
      smallSamples,
    );

    if (filledSeqs.length === 0) {
      results.push({ iid, ok: true, nothingToDo: true, skipped, reason: 'no entry could be filled — every (role, kind) on this report has no usable corpus' });
      continue;
    }

    const { report: corrected, entry } = applyTokenSplitAverageCorrection(found.report, dispatches, changedFields, reasonParts);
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
    process.stdout.write(`TASK ${iid}: WROTE averages for seq(s) ${JSON.stringify(filledSeqs)}\n`);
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
    isFullyMeasured,
    isFullyUnmeasured,
    reportHasAnyUnmeasuredTarget,
    buildCorrectedDispatches,
    applyTokenSplitAverageCorrection,
    // Re-exported from tools/lib/token-split-average-corpus.cjs (agent-core
    // Task #552 extraction) so an existing caller/test importing these
    // names FROM THIS FILE keeps working unchanged.
    groupKey,
    syntheticSeqSet,
    addReportToCorpus,
    buildCorpusFromReports,
    computeGroupAverages,
  };
}
