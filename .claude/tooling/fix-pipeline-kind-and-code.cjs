#!/usr/bin/env node
// VENDORED from agent-core@v2.0.16 — do not edit here; open a task in agent-core
// fix-pipeline-kind-and-code.cjs — re-mines `pipelines[]` (correcting an
// out-of-enum `kind`, or filling a null `seconds`) and/or `code`
// (correcting a null `files_changed`, and every other code.* field) back
// into an ALREADY-FINALIZED kekrop-task-report/1 report, for an explicitly
// named list of Task iids (agent-core Task #508, Issue #480's residual,
// parts 2 and 3).
//
// TWO SEPARATE PROBLEMS, ONE SCRIPT, BECAUSE THEY SHARE ONE FIX PATH.
//
//   Part 2 — `pipelines[].kind` observed OUT OF ENUM (`default-branch`,
//   `dashboard`, `tag`, `pages-rebuild` — every value the shipped schema's
//   `enum: ["branch", "mr"]` refuses). The user's decision: set each by
//   what the pipeline ACTUALLY was, checked against the live pipelines API
//   — `mr` for a genuine merge-request pipeline, `branch` for a branch or
//   tag pipeline — never a blanket `mr` (which the user's own FIRST
//   instruction asked for, and the Architect narrowed: writing `mr` on a
//   tag pipeline is a recorded falsehood, and decision №10 already settled
//   this exact shape once, "master" -> "branch"). `report-mining.cjs`'s own
//   `minePipelines()` already computes this correctly
//   (`kind: p.source === 'merge_request_event' ? 'mr' : 'branch'`) — the
//   SAME function `report_finalize` itself calls; this script's only job is
//   re-running it against an already-written report and persisting the
//   correction.
//
//   Part 3 — `code.files_changed: null` blocking a write of
//   `pipelines[].seconds` (kekrop-framework #243): `persistReport`
//   validates the WHOLE document, so nothing can be written into a report
//   while ANY field is out of shape — the seconds fix cannot land alone.
//   Zero-filling `files_changed` is forbidden (the exact defect agent-core
//   Task #487 fixed, and Task #495 shipped the "commits/files_changed never
//   zero-filled" rule) — but #487 also changed the mining path to read the
//   diff from the MR's own `diff_refs` (immutable commit SHAs), which
//   survive the source branch's deletion, so the value is normally
//   genuinely recoverable now. This script mines `code` the SAME way
//   (`report-mining.cjs`'s own `mineReportFields`, which #487 already
//   fixed) rather than a second implementation, and refuses outright — RUN
//   RESULT names it `code-diff-unreadable`, nothing is written — the moment
//   the live source genuinely returns nothing, exactly per this Task's own
//   "if the source is genuinely empty, STOP and report" instruction. No
//   zero, no report deletion, ever, on that path.
//
// WHICH FIELD(S) GET RE-MINED, PER TASK — auto-detected from the report's
// own CURRENT state, never asked for on the command line:
//   - pipelines: re-mine when the CURRENT value is null, OR is an array
//     carrying at least one entry whose "seconds" is explicitly null, OR at
//     least one entry whose "kind" is not one of ["branch", "mr"].
//   - code: re-mine when the CURRENT value is null, OR carries an explicit
//     null "files_changed".
// A field matching neither condition is left completely untouched.
//
// REUSE, NEVER A SECOND IMPLEMENTATION. Mining is
// `tools/lib/report-mining.cjs`'s own `mineReportFields` orchestrator —
// the EXACT function `report_finalize.cjs`'s handler calls, unchanged,
// fed with data read through the SAME `gitlab.cjs` client/`restPaginated`
// helper the server itself uses. `mineReportFields` also happens to
// recompute route/timing/review/qa in the same call (it has no
// field-selective mode) — this script simply never puts those into the
// `fields` object it hands to `applyMinedFieldsCorrection`, so nothing
// outside `pipelines`/`code` is ever corrected, whatever
// `mineReportFields` itself returned. Persisting
// (`applyMinedFieldsCorrection` + `persistReport`) is the identical pair
// `report_correct_mined_fields.cjs`'s own handler calls — this script IS
// that call, driven from a standalone script instead of an MCP session
// (the same posture `remine-report-fields.cjs` already established for the
// sibling route/timing/pipelines[].seconds gap classes; this script is the
// widened detection that family did not yet cover — see this file's own
// "WHICH FIELD(S)" section above for exactly how it differs).
//
// INDIRECT GITLAB-API REACH (`.claude/project_params.md`'s `script-api-facts`
// block, Task #439/#506) — this file's own text carries NONE of the literal
// REST paths below itself; every one of them is constructed inside a
// required sibling module, two hops away at most, never re-derived here:
//   - reaches GET /projects/:id/issues/:iid/notes and PUT/GET
//     /projects/:id/issues/:iid/notes/:noteId indirectly, via
//     mcp-gitlab/tools/lib/notes.cjs and mcp-gitlab/tools/lib/report-persist.cjs
//     -> mcp-gitlab/gitlab.cjs
//   - reaches GET /projects/:id/issues/:iid/resource_label_events, GET
//     /projects/:id/issues/:iid, GET /projects/:id/merge_requests/:iid/discussions,
//     GET /projects/:id/pipelines, GET /projects/:id/pipelines/:id, GET
//     /projects/:id/merge_requests/:iid/diffs, GET
//     /projects/:id/merge_requests/:iid/commits (agent-core Task #526: the
//     MR-backed `code` path, superseding the former `GET
//     /projects/:id/merge_requests/:iid` diff_refs read + `GET
//     /projects/:id/repository/compare` call), GET
//     /projects/:id/repository/compare (still reached, mr-less fallback
//     only) and GET /projects/:id indirectly, via
//     mcp-gitlab/tools/lib/report-mining.cjs's own mineReportFields
//     orchestrator -> mcp-gitlab/gitlab.cjs
//
// DRY-RUN IS THE DEFAULT — identical discipline to every sibling script in
// this family. `--write` persists one task at a time and HARD-STOPS on the
// first write-verify failure.
//
// CREDENTIALS — architect.pat, falling back to agent.pat, NO WIDER — same
// reasoning as remine-report-fields.cjs's own header (Task #491's reverted
// coder.pat-first widening is never repeated here).
//
// Node built-ins plus this repository's own tooling/mcp-gitlab/ library
// modules only — no npm dependency, no shell-out, no second GitLab client.
//
// Usage:
//   node tooling/fix-pipeline-kind-and-code.cjs --host <base-url> \
//     --project <path-or-id> --task <iid> [--task <iid> ...] \
//     [--write] [--out <path>] [--log <path>]
//
// Flags:
//   --host <base-url>     REQUIRED. GitLab base URL, e.g. http://localhost:8929.
//   --project <path-or-id> REQUIRED. The project to read/write reports on.
//   --task <iid>          REQUIRED, repeatable. One Task iid to inspect —
//                          from a fresh tooling/inventory-report-gaps.cjs run.
//   --write                Explicit write-pass flag. Absent: dry-run.
//   --out <path>           Where the machine-readable per-task plan/result
//                          is written (JSON). Default (Task #533): a FRESH
//                          directory OUTSIDE the repository working tree
//                          (`fs.mkdtempSync(path.join(os.tmpdir(),
//                          'fix-pipeline-kind-and-code-'))`, the same idiom
//                          tooling/backfill-dispatch-tokens.cjs and
//                          tooling/detect-timing-closed-drop.cjs (#531)
//                          already use), holding
//                          fix-pipeline-kind-and-code.out.json — never a
//                          plain repo-root-relative filename any more, per
//                          core/field-notes.md §13 (Task #529). Pass --out
//                          explicitly to write anywhere else, repo tree
//                          included, if that is genuinely wanted.
//   --log <path>           Durable per-write record, flushed BEFORE each
//                          live write is attempted. Default (Task #533):
//                          the SAME fresh scratch directory --out defaults
//                          into (see just above), holding
//                          fix-pipeline-kind-and-code.log.json — never a
//                          plain repo-root-relative filename any more.
//   --secrets-dir <path>   TEST-ONLY escape hatch, passed straight through
//                          to gitlab.cjs's own createClient().
//
// Classified architect-only, Task #547 -- narrowed from agent-facing (Task
// #508 — Issue #480's residual): this is a WRITE-capable report-repair tool
// and must run only from the Architect's own interactive, main-checkout
// session, never from a dispatched sub-session's isolated worktree. Same
// architect.pat/agent.pat resolution as remine-report-fields.cjs; not wired
// into any CI job or role's routine duties.

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const { createClient, restPaginated, GitlabTokenError } = require(path.join(__dirname, 'mcp-gitlab', 'gitlab.cjs'));
const { listNotes } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'notes.cjs'));
const {
  findReportNote,
  applyMinedFieldsCorrection,
} = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-schema.cjs'));
const { mineReportFields } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-mining.cjs'));
const { validateFinalizedReport } = require(path.join(
  __dirname,
  'mcp-gitlab',
  'tools',
  'lib',
  'report-schema-store.cjs',
));
const { persistReport } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-persist.cjs'));

const DEFAULT_OUT_FILE = 'fix-pipeline-kind-and-code.out.json';
const DEFAULT_LOG_FILE = 'fix-pipeline-kind-and-code.log.json';

// The default --out/--log location — a FRESH directory OUTSIDE the
// repository working tree, never a plain repo-root-relative filename (Task
// #533, core/field-notes.md §13, Task #529). Same os.tmpdir()+
// fs.mkdtempSync idiom tooling/backfill-dispatch-tokens.cjs and
// tooling/detect-timing-closed-drop.cjs use. --out and --log share ONE
// scratch directory when both are left to default, so the two files this
// run's own scratch output produces still sit next to each other, the way
// they did at the repo root under the old default. Lazily created — only
// when the caller actually left at least one of the two flags unset — and
// memoized so a run needing both defaults gets the SAME directory for
// both, never two different ones from two separate mkdtempSync calls.
// Mirrors tooling/apply-token-split-averages.cjs's own scratchDir() (#532).
let scratchDirCache = null;
function scratchDir() {
  if (!scratchDirCache) {
    scratchDirCache = fs.mkdtempSync(path.join(os.tmpdir(), 'fix-pipeline-kind-and-code-'));
  }
  return scratchDirCache;
}
const CORRECTION_REASON =
  "Re-mined from GitLab (report_finalize's own mining path — the live pipelines API for " +
  "pipelines[].kind/seconds, the MR's own diff_refs for code.files_changed) via " +
  'tooling/fix-pipeline-kind-and-code.cjs, repairing a stored value the mining path used to under-report.';
const VALID_PIPELINE_KINDS = ['branch', 'mr'];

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
// Per-field detection — see this file's own header, "WHICH FIELD(S)".
// ---------------------------------------------------------------------

function pipelinesNeedsRemining(pipelines) {
  if (pipelines === null || pipelines === undefined) return true;
  if (!Array.isArray(pipelines)) return false; // already schema-invalid in a way this script does not touch
  return pipelines.some((p) => {
    if (!p) return false;
    if (Object.prototype.hasOwnProperty.call(p, 'seconds') && p.seconds === null) return true;
    if (Object.prototype.hasOwnProperty.call(p, 'kind') && !VALID_PIPELINE_KINDS.includes(p.kind)) return true;
    return false;
  });
}

function codeNeedsRemining(code) {
  if (code === null || code === undefined) return true;
  if (typeof code !== 'object') return false; // already schema-invalid in a way this script does not touch
  return Object.prototype.hasOwnProperty.call(code, 'files_changed') && code.files_changed === null;
}

// ---------------------------------------------------------------------
// One task — mine whatever it needs, validate, and (only with --write)
// persist through the exact same applyMinedFieldsCorrection + persistReport
// pair report_correct_mined_fields.cjs's own handler calls.
// ---------------------------------------------------------------------

async function processTask(client, projectId, iid, write, logEntries, logPath) {
  const notes = await listNotes(client, projectId, iid);
  const found = findReportNote(notes);
  if (!found) {
    return { iid, ok: false, reason: `Task #${iid} carries no kekrop-task-report/1 note` };
  }
  const report = found.report;
  if (report.draft !== false) {
    return { iid, ok: false, reason: `Task #${iid}'s report is still a draft (draft=true) — nothing to correct` };
  }

  const needsPipelines = pipelinesNeedsRemining(report.pipelines);
  const needsCode = codeNeedsRemining(report.code);

  if (!needsPipelines && !needsCode) {
    return { iid, ok: true, nothingToDo: true, reason: 'neither pipelines[] nor code.files_changed matches a known gap shape' };
  }

  let mined;
  try {
    mined = await mineReportFields(client, restPaginated, projectId, {
      taskIid: iid,
      branch: report.branch,
      mr: report.mr,
      dispatches: report.dispatches,
    });
  } catch (e) {
    // A named, expected business-condition refusal (report-mining.cjs's own
    // "code-diff-unreadable: ..." Error, or the branch-absent/no-diff-refs
    // shape) — surfaced as-is, never written past, per this Task's own "if
    // the source genuinely returns nothing, STOP and report" instruction.
    return { iid, ok: false, reason: `mining raised: ${e.message}` };
  }

  const fields = {};
  const skipped = [];
  if (needsPipelines) {
    if (mined.pipelines === null) {
      skipped.push({ field: 'pipelines', reason: 'report carries no branch to filter GET /pipelines by, or GitLab returned none' });
    } else {
      fields.pipelines = mined.pipelines;
    }
  }
  if (needsCode) {
    if (mined.code === null) {
      skipped.push({ field: 'code', reason: 'report carries no branch/diff to mine code against' });
    } else {
      fields.code = mined.code;
    }
  }

  if (Object.keys(fields).length === 0) {
    return { iid, ok: true, nothingToDo: true, skipped, reason: 'every candidate field was genuinely unminable' };
  }

  const candidate = Object.assign({}, report, fields);
  const check = validateFinalizedReport(candidate);
  if (!check.ok) {
    return { iid, ok: false, reason: `re-mined value(s) still fail the finalized schema: ${check.reason}`, fields, skipped };
  }

  if (!write) {
    return { iid, ok: true, wrote: false, fields, skipped, valid: true };
  }

  const { report: corrected, entry } = applyMinedFieldsCorrection(report, fields, CORRECTION_REASON);

  logEntries.push({ iid, noteId: found.note.id, fields: entry.fields, reason: entry.reason, at: entry.at });
  fs.writeFileSync(logPath, JSON.stringify(logEntries, null, 2), 'utf8');

  const persisted = await persistReport(client, projectId, iid, found.note.id, corrected);
  if (!persisted.ok) {
    return { iid, ok: false, reason: `write refused: ${persisted.rule}: ${persisted.reason}`, fields, skipped };
  }

  return { iid, ok: true, wrote: true, fields, skipped, valid: true, noteId: found.note.id };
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
  // No `out`/`log` default here any more (Task #533) -- an explicit --out/
  // --log stays exactly what the caller typed; an OMITTED one is resolved
  // to the shared scratch directory in main(), never eagerly here, so
  // parseArgs itself never touches the filesystem (mirrors
  // tooling/apply-token-split-averages.cjs's own parseArgs, #532).
  const args = { tasks: [] };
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
      case '--task':
        args.tasks.push(Number(argv[++i]));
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
  if (args.tasks.length === 0 || args.tasks.some((t) => !Number.isInteger(t) || t <= 0)) {
    process.stderr.write('ERROR: at least one valid --task <iid> is required — this script never sweeps a project\n');
    usage();
  }

  // Resolve --out/--log defaults now (Task #533) — only ever into the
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

  const results = [];
  const logEntries = [];
  let hadError = false;

  for (const iid of args.tasks) {
    let result;
    try {
      result = await processTask(client, args.project, iid, Boolean(args.write), logEntries, args.log);
    } catch (e) {
      result = { iid, ok: false, reason: `raised: ${e && e.stack ? e.stack : String(e)}` };
    }
    results.push(result);

    if (!result.ok) {
      hadError = true;
      process.stderr.write(`ERROR: task #${iid}: ${result.reason}\n`);
      if (args.write) {
        process.stderr.write('HARD STOP: refusing to touch any further Task after a write-time failure.\n');
        break;
      }
      continue;
    }

    if (result.nothingToDo) {
      process.stdout.write(`TASK ${iid}: nothing to re-mine (${result.reason})\n`);
      continue;
    }

    const verb = result.wrote ? 'WROTE' : 'would-correct';
    process.stdout.write(
      `TASK ${iid}: ${verb} fields=${JSON.stringify(Object.keys(result.fields))} ` +
        `skipped=${JSON.stringify((result.skipped || []).map((s) => s.field))} valid=${result.valid}\n`,
    );
    for (const s of result.skipped || []) {
      process.stdout.write(`  TASK ${iid}: field "${s.field}" left untouched — ${s.reason}\n`);
    }
  }

  fs.writeFileSync(args.out, JSON.stringify(results, null, 2), 'utf8');
  process.stdout.write(
    `${args.write ? 'WRITE' : 'DRY-RUN'}: tasks=${results.length} errors=${results.filter((r) => !r.ok).length} ` +
      `out=${args.out}\n`,
  );
  if (hadError) process.exit(1);
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write('FATAL: ' + (e && e.stack ? e.stack : String(e)) + '\n');
    process.exit(1);
  });
} else {
  module.exports = { pipelinesNeedsRemining, codeNeedsRemining };
}
