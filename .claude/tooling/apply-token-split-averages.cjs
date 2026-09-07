#!/usr/bin/env node
// VENDORED from agent-core@v2.0.15 — do not edit here; open a task in agent-core
// apply-token-split-averages.cjs — fills an ALREADY-FINALIZED
// kekrop-task-report/1 report's `dispatches[]` entries that carry NO
// measured token split (all six token fields null) with a COMPUTED AVERAGE,
// per role, mined from the SAME project's own reports that DO carry one.
//
// WHY THIS EXISTS, AND WHY IT IS NOT THE ORDINARY ANSWER (agent-core Task
// #508, Issue #480's residual). This project's own default rule — set by
// Issue #480's earlier decision №23 — is the OPPOSITE of what this script
// does: "restore from the local transcript where it survives; the rest gets
// an honest `tokensUnavailable` reason, never an average", because a
// written average is indistinguishable, in the field itself, from a real
// measurement. Task #508 carries a FRESH, explicit user decision reversing
// that rule for exactly 70 already-decided reports across three projects —
// the Architect objected on the identical "indistinguishable from a
// measurement" ground and the user reaffirmed anyway. This script exists
// ONLY to execute that reversed decision, never to make it a general
// answer: nothing here is wired into `report_finalize`, any role's routine
// duties, or any other script in this family, and it refuses to run at all
// without an explicit `--target` list naming exactly which reports the
// decision covers (never "every unmeasured report this project has").
//
// THE ONE CONDITION THE DECISION WAS TAKEN UNDER (non-negotiable, per Task
// #508's own text): every value this script writes carries a
// `corrections[]` entry whose `reason` states, in its own words, that the
// value is a COMPUTED AVERAGE, NOT A MEASUREMENT, together with the exact
// method and the sample size it was derived from. The `dispatches[]` field
// itself reads exactly like a real measurement once written — the
// correction history is the ONLY place a later reader can tell these apart
// from the ordinary case.
//
// METHOD. For the SAME project (`--project`), scan every closed Task's
// FINALIZED report (draft === false) and collect every `dispatches[]` entry
// whose all six token-split fields (`input`/`output`/`cache_read`/
// `cache_write`/`cache_write_1h`/`tokens`) are already present and
// non-null — the "measured corpus". Group that corpus BY ROLE — never
// blended across roles, since a Reviewer pass and a Coder pass are not the
// same size (Task #508's own instruction) — and compute, per role, the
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
// A role with a ZERO-SIZE measured corpus on this project has no average to
// compute — this script never invents a placeholder or borrows another
// role's number, and never falls back to a different project's own corpus
// either (Task #508: "do not source anything from the dashboard" — sourcing
// from a DIFFERENT project's corpus would be the identical category error,
// averaging over data this project's own history never produced). Every
// `dispatches[]` entry whose role has no corpus is left untouched and
// reported by name (Task iid + seq + role), never silently skipped.
//
// CORPUS SCOPE IS THIS PROJECT ONLY, DELIBERATELY (Task #508's own written
// instruction covers three projects with three very different report
// volumes — agent-core, dnd-helper, kekrop-framework — precisely because a
// blended, cross-project average would mix each project's own distinct
// codebase/review shape into the others'; the corpus for a project's own
// unmeasured entries is that SAME project's own measured history, nothing
// wider.
//
// REUSE, NEVER A SECOND IMPLEMENTATION. Credential resolution
// (architect.pat, falling back to agent.pat, never coder.pat) and the
// GitLab client are `gitlab.cjs`'s own `createClient()`/`restPaginated` —
// the SAME client the MCP server itself uses. Report discovery
// (`listNotes` + `findReportNote`) and the persisted document shape
// (`persistReport`, the ONE chokepoint every report write goes through,
// agent-core Task #486) are the exact same `tools/lib/` functions
// `report_correct_mined_fields`/`remine-report-fields.cjs` already use —
// this script only adds the ONE thing none of those already do: correcting
// the six FLAT token-split fields on an entry, with a `corrections[]`
// record, on an ALREADY-FINALIZED report (`report_patch_dispatch` refuses
// outright once `draft === false`, and `report_correct_dispatch_entry`
// only ever touches `role`/`kind`/`model`, never the token split — see
// `tools/lib/report-schema.cjs`'s own `DISPATCH_ENTRY_CORRECTION_FIELDS`).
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
//                           a FRESH `tooling/inventory-report-gaps.cjs
//                           --group` run's own close-gate iid list, never
//                           guessed. A target whose report does not
//                           actually match "dispatches[] non-empty, every
//                           entry all-null" any more is skipped and named,
//                           never forced.
//   --write                 Explicit write-pass flag. Absent: dry-run.
//   --out <path>            Where the machine-readable per-task plan/result
//                           is written (JSON). Default (Task #532): a FRESH
//                           directory OUTSIDE the repository working tree
//                           (`fs.mkdtempSync(path.join(os.tmpdir(),
//                           'apply-token-split-averages-'))`, the same idiom
//                           tooling/backfill-dispatch-tokens.cjs and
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
// Classified agent-facing, Task #508 — Issue #480's residual, the second
// batch of the user's decisions of 2026-09-04. Same architect.pat/agent.pat
// resolution as report-schema-normalize.cjs/remine-report-fields.cjs; not
// wired into any CI job or role's routine duties.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const { createClient, restPaginated, GitlabTokenError } = require(path.join(__dirname, 'mcp-gitlab', 'gitlab.cjs'));
const { listNotes } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'notes.cjs'));
const {
  findReportNote,
  TOKEN_FIELDS,
  nowIso,
} = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-schema.cjs'));
const { validateFinalizedReport } = require(path.join(
  __dirname,
  'mcp-gitlab',
  'tools',
  'lib',
  'report-schema-store.cjs',
));
const { persistReport } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-persist.cjs'));

const DEFAULT_OUT_FILE = 'apply-token-split-averages.out.json';
const DEFAULT_LOG_FILE = 'apply-token-split-averages.log.json';
const STORED_FIELDS = ['input', 'output', 'cache_read', 'cache_write', 'cache_write_1h'];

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
// Pure helpers — no network, exported for testing.
// ---------------------------------------------------------------------

/** Whether a dispatches[] entry carries a fully-measured (all six present, non-null) token split. */
function isFullyMeasured(entry) {
  return TOKEN_FIELDS.every((f) => entry && entry[f] !== null && entry[f] !== undefined && typeof entry[f] === 'number');
}

/** Whether a dispatches[] entry carries NO measurement at all (all six null/absent). */
function isFullyUnmeasured(entry) {
  return TOKEN_FIELDS.every((f) => !entry || entry[f] === null || entry[f] === undefined);
}

/** Whether report.dispatches is non-empty and EVERY entry is fully unmeasured — the target shape. */
function reportIsAllUnmeasuredTarget(report) {
  const dispatches = Array.isArray(report && report.dispatches) ? report.dispatches : [];
  return dispatches.length > 0 && dispatches.every(isFullyUnmeasured);
}

/**
 * Given a corpus (Map role -> array of {input, output, cache_read,
 * cache_write, cache_write_1h}), computes, per role, the rounded mean of
 * each stored field plus a recomputed `tokens` and a clamped
 * `cache_write_1h` — see this file's own header, "METHOD". Returns a Map
 * role -> {n, values: {input, output, cache_read, cache_write,
 * cache_write_1h, tokens}}.
 */
function computeRoleAverages(corpusByRole) {
  const out = new Map();
  for (const [role, entries] of corpusByRole.entries()) {
    if (!entries || entries.length === 0) continue;
    const n = entries.length;
    const mean = {};
    for (const f of STORED_FIELDS) {
      const sum = entries.reduce((acc, e) => acc + e[f], 0);
      mean[f] = Math.round(sum / n);
    }
    if (mean.cache_write_1h > mean.cache_write) mean.cache_write_1h = mean.cache_write;
    mean.tokens = mean.input + mean.output + mean.cache_read + mean.cache_write;
    out.set(role, { n, values: mean });
  }
  return out;
}

/**
 * Builds the corrected dispatches[] array for `report` plus the
 * `corrections[]` reason text, filling every fully-unmeasured entry whose
 * role has an average in `roleAverages`. Returns
 * {dispatches, changedFields, filledSeqs, skipped} — `changedFields` is the
 * `{fieldPath: {from, to}}` map for the single corrections[] entry this
 * report gets; `skipped` names any entry whose role had no corpus.
 */
function buildCorrectedDispatches(report, roleAverages, generatedAt) {
  const dispatches = Array.isArray(report.dispatches) ? report.dispatches : [];
  const changedFields = {};
  const filledSeqs = [];
  const skipped = [];
  const reasonParts = [];

  const patched = dispatches.map((entry) => {
    if (!isFullyUnmeasured(entry)) return entry;
    const avg = roleAverages.get(entry.role);
    if (!avg) {
      skipped.push({ seq: entry.seq, role: entry.role, reason: `no measured corpus for role "${entry.role}" on this project` });
      return entry;
    }
    const updated = Object.assign({}, entry);
    for (const f of TOKEN_FIELDS) {
      changedFields[`dispatches[${entry.seq}].${f}`] = { from: entry[f] === undefined ? null : entry[f], to: avg.values[f] };
      updated[f] = avg.values[f];
    }
    filledSeqs.push(entry.seq);
    reasonParts.push(
      `seq ${entry.seq} (role="${entry.role}"): COMPUTED AVERAGE, NOT A MEASUREMENT — mean (rounded) of ${avg.n} ` +
        `measured "${entry.role}" dispatches[] entries on this project as of ${generatedAt}; tokens recomputed as ` +
        'input+output+cache_read+cache_write from the averaged components, cache_write_1h clamped to <= cache_write.',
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
    'Task #508 (Issue #480 residual, user decision 2026-09-04, reversing decision №23 for this named batch): ' +
    reasonParts.join(' ');
  const entryRecord = { at: nowIso(), reason, fields: changedFields };
  out.corrections = (Array.isArray(report.corrections) ? report.corrections : []).concat([entryRecord]);
  return { report: out, entry: entryRecord };
}

// A synthetic average, once written, is INDISTINGUISHABLE from a real
// measurement in the dispatches[] field itself (this file's own header,
// "THE ONE CONDITION" — the exact property Issue #480's decision №23 warned
// against). Left unguarded, a SECOND run of this same corpus scan (e.g. a
// later Task fixing a different gap class first, which turns a
// schema-invalid report schema-valid and pulls it into THIS scan for the
// first time) would silently fold an earlier synthetic average back into
// the "measured" corpus as though it were real data — self-referential
// contamination, discovered empirically while building this script (Task
// #508's own run report names the two affected kekrop-framework reports).
// The arithmetic mean is provably invariant under adding copies of itself
// (mean(X plus k copies of mean(X)) === mean(X)), so a contaminated corpus
// does not actually change the WRITTEN VALUE — but it does inflate the
// STATED sample size this script's own corrections[] reason records, which
// is exactly the provenance fact Task #508 was told to get right. This
// function reads a report's OWN corrections[] history and returns the set
// of dispatches[] seqs THIS SCRIPT (or an identically-marked run) already
// filled with a computed average, so scanProject() below can exclude them
// from the corpus outright rather than merely getting lucky on the
// arithmetic a second time.
const SYNTHETIC_AVERAGE_MARKER = 'COMPUTED AVERAGE, NOT A MEASUREMENT';
const DISPATCH_FIELD_PATH_RE = /^dispatches\[(\d+)\]\./;

function syntheticSeqSet(report) {
  const seqs = new Set();
  const corrections = Array.isArray(report.corrections) ? report.corrections : [];
  for (const c of corrections) {
    if (typeof c.reason !== 'string' || !c.reason.includes(SYNTHETIC_AVERAGE_MARKER)) continue;
    for (const fieldPath of Object.keys(c.fields || {})) {
      const m = DISPATCH_FIELD_PATH_RE.exec(fieldPath);
      if (m) seqs.add(Number(m[1]));
    }
  }
  return seqs;
}

/**
 * Folds ONE report's dispatches[] into `corpusByRole` (mutated in place) —
 * the pure core of the corpus build, isolated from every network call so it
 * can be driven directly by a fixture in a test, never only indirectly
 * through `scanProject`'s own live GET calls. Applies the synthetic-average
 * exclusion (`syntheticSeqSet`) BEFORE the fully-measured check, exactly as
 * `scanProject` below relies on — the ordering is what makes a previously
 * written average invisible to a later corpus scan, never merely documented
 * as invisible.
 */
function addReportToCorpus(corpusByRole, report) {
  const dispatches = Array.isArray(report.dispatches) ? report.dispatches : [];
  const synthetic = syntheticSeqSet(report);
  for (const entry of dispatches) {
    if (synthetic.has(entry.seq)) continue; // a computed average, never real corpus data
    if (!isFullyMeasured(entry)) continue;
    if (!corpusByRole.has(entry.role)) corpusByRole.set(entry.role, []);
    corpusByRole.get(entry.role).push({
      input: entry.input,
      output: entry.output,
      cache_read: entry.cache_read,
      cache_write: entry.cache_write,
      cache_write_1h: entry.cache_write_1h,
    });
  }
}

/**
 * Builds the FULL corpus (Map role -> array of stored-field objects) from a
 * plain array of already-fetched report objects — no network, no client,
 * exported so a test can feed it a fixture directly. `scanProject` below is
 * the only live caller, and it feeds this the exact same shape (a report's
 * own `.report` object) it would get from `findReportNote`.
 */
function buildCorpusFromReports(reports) {
  const corpusByRole = new Map();
  for (const report of reports) addReportToCorpus(corpusByRole, report);
  return corpusByRole;
}

// ---------------------------------------------------------------------
// Project scan — builds the measured corpus AND locates every finalized
// report on this project, so the corpus never needs a second full sweep.
// ---------------------------------------------------------------------

async function scanProject(client, projectId) {
  const tasks = await restPaginated(client, `/projects/${projectId}/issues`, { issue_type: 'task', state: 'all' });
  const reportsByIid = new Map(); // iid -> {note, report}
  const errors = [];

  for (const t of tasks) {
    let notes;
    try {
      notes = await listNotes(client, projectId, t.iid);
    } catch (e) {
      errors.push(`task #${t.iid}: could not list notes: ${e.message}`);
      continue;
    }
    const found = findReportNote(notes);
    if (!found || found.report.draft !== false) continue;
    reportsByIid.set(t.iid, found);
  }

  const corpusByRole = buildCorpusFromReports(Array.from(reportsByIid.values()).map((f) => f.report));

  return { reportsByIid, corpusByRole, errors, tasksScanned: tasks.length };
}

// ---------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------

const USAGE_START_MARKER = '// ' + 'Usage:';
const USAGE_END_MARKER = 'Classified ' + 'agent-facing';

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
  const { reportsByIid, corpusByRole, errors, tasksScanned } = await scanProject(client, args.project);
  for (const e of errors) process.stderr.write(`WARN: ${e}\n`);

  const generatedAt = nowIso();
  const roleAverages = computeRoleAverages(corpusByRole);

  process.stdout.write(`Scanned ${tasksScanned} tasks; measured corpus per role:\n`);
  for (const [role, avg] of roleAverages.entries()) {
    process.stdout.write(`  role="${role}": n=${avg.n} values=${JSON.stringify(avg.values)}\n`);
  }
  for (const role of corpusByRole.keys()) {
    if (!roleAverages.has(role)) process.stdout.write(`  role="${role}": corpus present but empty after filtering — no average\n`);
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
    if (!reportIsAllUnmeasuredTarget(found.report)) {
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
      roleAverages,
      generatedAt,
    );

    if (filledSeqs.length === 0) {
      results.push({ iid, ok: true, nothingToDo: true, skipped, reason: 'no entry could be filled — every role on this report has no measured corpus' });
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
        roleAverages: Object.fromEntries(Array.from(roleAverages.entries()).map(([r, v]) => [r, v])),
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
    reportIsAllUnmeasuredTarget,
    computeRoleAverages,
    buildCorrectedDispatches,
    applyTokenSplitAverageCorrection,
    syntheticSeqSet,
    addReportToCorpus,
    buildCorpusFromReports,
  };
}
