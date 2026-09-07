#!/usr/bin/env node
// VENDORED from agent-core@v2.0.16 — do not edit here; open a task in agent-core
/*
 * detect-timing-closed-drop.cjs — Task #531 (Issue raised by the Reviewer
 * during #528's own audit, outside that MR's diff): #528 scoped
 * `CARRY_FORWARD_MERGE_KEYS` (`tools/lib/report-schema.cjs`) to `code`
 * alone, on purpose — its own decision record states plainly that
 * `route`/`timing`/`review`/`qa`/`pipelines` stay on the plain whole-value
 * replace because each is "always re-mined and supplied as one complete
 * object ... never as a partial one this module is expected to fill in, so
 * there is no known gap for them to close the way `code.tests_added` had
 * one". The Reviewer's own question for THIS Task: is that actually true
 * for `timing.closed` specifically, given `timing.closed` CAN legitimately
 * be absent (Task #478's own schema comment: "absent on an older report
 * that predates it and was never corrected")?
 *
 * ANSWER, ESTABLISHED BY READING (not asserted, not run against live data
 * to reach it — see this Task's own dispatch report for the full trace):
 * UNREACHABLE through every currently-shipped caller. Both mining
 * orchestrators that can ever produce a `timing` value —
 * `report-mining.cjs`'s own `mineReportFields` (the live `report_finalize`
 * path) and `remine-report-fields.cjs`'s own `mineTimingFor` — resolve
 * `closedAt` identically (Task #478): the item's real `closed_at` when
 * already closed, otherwise THIS CALL'S OWN CLOCK. `closedAt` is therefore
 * NEVER falsy, so `mineTiming`'s own `if (closedAt) result.closed =
 * closedAt;` NEVER omits `closed` from anything either of these two
 * orchestrators produces — there is no live path where a re-mine of
 * `timing` can itself hand back an object missing `closed`.
 * `remine-report-fields.cjs`'s own re-mine gate
 * (`report.timing === null || report.timing === undefined`) only ever
 * fires when the CURRENT stored `timing` is entirely absent to begin with
 * — nothing there for a fresh mine to lose. `fix-pipeline-kind-and-code.cjs`
 * never puts `timing` into the `fields` object it hands to
 * `applyMinedFieldsCorrection` at all (its own header states this
 * explicitly) — it cannot touch `timing`, let alone drop `closed` from it.
 *
 * The one THEORETICAL way to reproduce the sequence the Reviewer described
 * is a HAND-AUTHORED `report_correct_mined_fields` call whose own
 * `fields.timing` argument was composed by a caller directly rather than
 * handed back by `mineTiming`/`mineTimingFor` — the base schema does not
 * require `closed` inside `timing` (by design, for the pre-#478 case), and
 * `validateMinedFieldsCorrection` checks shape only, never a previous-value
 * cross-check. No script in this family does that, and hand-typing a
 * mined-field value instead of re-mining it is already a misuse of the
 * whole family's own "REUSE, NEVER A SECOND IMPLEMENTATION" contract for
 * every field it can correct, not a gap specific to `timing`. No behaviour
 * change follows from this — see Task #531's own instruction: "Unreachable,
 * with the evidence" is a fully legitimate outcome, and manufacturing a fix
 * for a path that cannot happen is exactly what was asked NOT to do.
 *
 * WHAT THIS SCRIPT ACTUALLY DOES — sizing, not fixing (Task #531's own
 * "either way" instruction: size what is already stored, regardless of the
 * reachability verdict above). Read-only, unconditionally: sweeps every
 * Task's ALREADY-FINALIZED report on one project and flags any whose
 * `corrections[]` carries an entry that corrected `timing`, where that
 * entry's own `from` value HAD a `closed` key, while the report's CURRENT
 * `timing` (its final state, after every correction) carries none — the
 * exact stored shape Task #531 asked to size. A report whose current
 * `timing` already has `closed` is never flagged, however it got there
 * (see `findTimingClosedRegressions`'s own header for why a later,
 * legitimately different value must never read as a regression).
 *
 * REUSE, NEVER A SECOND IMPLEMENTATION. `listNotes` (tools/lib/notes.cjs)
 * and `findReportNote` (tools/lib/report-schema.cjs) are the SAME pair
 * every sibling script in this family (`remine-report-fields.cjs`,
 * `fix-pipeline-kind-and-code.cjs`, `measure-shadowed-report-notes.cjs`)
 * already uses to locate a Task's own report note — never a second,
 * hand-rolled note scanner.
 *
 * CREDENTIALS — architect.pat, falling back (when unset) to agent.pat, NO
 * WIDER. Identical resolution and identical reasoning to
 * remine-report-fields.cjs's own declared entry: Task #491's coder.pat-first
 * widening was tried once, on this exact script family, and reverted as a
 * defect (field-notes.md §6, "a permission floor is an escalation, not
 * grounds to borrow a stronger identity") — this script deliberately never
 * repeats it. Built directly on `tooling/mcp-gitlab/gitlab.cjs`'s own
 * `createClient()`/`restPaginated` — the SAME client the MCP server itself
 * uses — never a hand-rolled HTTP client. The token is never accepted as a
 * CLI argument, never printed, never written to `--out`; `gitlab.cjs`'s own
 * client sends it only as a `PRIVATE-TOKEN` request header.
 *
 * READ-ONLY, UNCONDITIONALLY, WITH NO WRITE PATH AT ALL — the identical
 * posture `measure-shadowed-report-notes.cjs` already documents for itself:
 * this file makes no POST/PUT/PATCH/DELETE call anywhere in its own
 * source. Any repair this run's own findings might warrant is this Task's
 * own explicit instruction: the Architect's call, run under the
 * Architect's own credential, never this script's.
 *
 * Usage:
 *   node tooling/detect-timing-closed-drop.cjs --host <base-url> --project <path-or-id> \
 *     [--task <iid> ...] [--out <path>]
 *
 *   --host <base-url>       REQUIRED. GitLab base URL, e.g.
 *                            http://localhost:8929 (no trailing /api).
 *   --project <path-or-id>  REQUIRED. The project to sweep.
 *   --task <iid>            Repeatable. Restrict the sweep to these Task
 *                            iids. Omitted: every Task on the project is
 *                            swept (issue_type=task&state=all) — this is a
 *                            SIZING pass, unlike remine-report-fields.cjs's
 *                            own deliberately-never-sweeps posture, because
 *                            there is nothing here for an unnamed Task to
 *                            accidentally lose: this script writes nothing,
 *                            ever.
 *   --out <path>            Where the machine-readable JSON result is
 *                            written. Default: a FRESH directory outside
 *                            the repository working tree
 *                            (`fs.mkdtempSync(path.join(os.tmpdir(),
 *                            'detect-timing-closed-drop-'))`, the same
 *                            os.tmpdir()+mkdtempSync idiom
 *                            tooling/backfill-dispatch-tokens.cjs already
 *                            uses) — see "SCRATCH OUTPUT LOCATION" below for
 *                            why this default deliberately does NOT match
 *                            remine-report-fields.cjs's/measure-shadowed-
 *                            report-notes.cjs's own repo-root-relative
 *                            default. Pass --out explicitly to write
 *                            anywhere else, repo tree included, if that is
 *                            genuinely wanted.
 *   --secrets-dir <path>    TEST-ONLY escape hatch, passed straight through
 *                            to gitlab.cjs's own createClient() (stays
 *                            fallback-free once given). Omitted in ordinary
 *                            use.
 *   -h, --help               Print this usage block and exit 2.
 *
 * Exit codes: 0 clean (including a run that finds zero regressions — that
 * is itself a genuine, reportable measurement); 1 a per-Task read failed
 * (recorded in this run's own `errors` array; every OTHER Task this run
 * reaches is still fully processed) OR at least one regression was found
 * (a non-zero exit makes a clean sweep the only way to exit 0, so a caller
 * scripting this cannot miss a hit); 2 usage error.
 *
 * SCRATCH OUTPUT LOCATION (Task #531 rework, `core/field-notes.md` §13 —
 * "Ad-hoc verification & scratch output", added by Task #529 in this SAME
 * release). This run's own `--out` dump is exactly the shape that section
 * describes: a one-off diagnostic run's own result, not a committed test's
 * fixture and not durable project state — it is meant to be read once by
 * whoever ran it, its finding transcribed into a `docs/group-*-run.md`
 * decision record if one is warranted, and then discarded. §13's own
 * remedy applies directly: "Use a mktemp -d (or platform equivalent) or the
 * session's own scratchpad directory" — this script defaults to the
 * former. Two older siblings in this exact family
 * (remine-report-fields.cjs, measure-shadowed-report-notes.cjs) still
 * default straight into the repo root, from BEFORE #529 shipped this rule;
 * one of them already produced the measured proof of why that default is a
 * footgun, not merely a theoretical risk: `tooling/fix-pipeline-kind-and-
 * code.task508.out.json`, a Task #508 run's own `--out` dump, is sitting in
 * this tree TODAY as a genuinely tracked, committed file — nobody's
 * `.gitignore` covered it, so an ordinary `git add` swept it in verbatim.
 * This script is written AFTER #529 shipped and follows the CURRENT rule
 * rather than repeating that now-known-bad default; fixing the two older
 * siblings' own defaults is a separate, wider Follow-up, not this Task's
 * own scope.
 *
 * Classified agent-facing, Task #531 — this bucket, not `human-only`/
 * `ci-only`/`hybrid`/`vendoring-engine` (`docs/decisions/tooling-execution-
 * contexts.md`'s own five-way split), because: (1) it resolves
 * architect.pat, falling back to agent.pat, with NO manually-exported-token
 * requirement — the exact "local slash-command path" credential shape that
 * document's own closing section names as "a reliable, already-real signal
 * that a script expects to be run from an interactive/dispatched agent
 * session", ruling out `human-only` (contrast `provision-tracker.sh`/
 * `backfill-dispatch-tokens.cjs`, which carry no such self-resolving
 * fallback by design); (2) no `.gitlab-ci.yml` job references this script
 * at all, ruling out both `ci-only` (no CI path whatsoever) and `hybrid`
 * (which needs a genuine CI path ALONGSIDE the agent one — this script has
 * only the agent one); (3) it is invoked directly by the Architect from
 * within an agent session, on this Task's own explicit instruction ("I
 * will run it and report the numbers back to you") — precisely the
 * defining fact for this bucket ("a role runs it directly, in a session"),
 * and the identical posture its direct siblings remine-report-fields.cjs/
 * fix-pipeline-kind-and-code.cjs/measure-shadowed-report-notes.cjs already
 * carry, all three also `agent-facing`, none wired into any CI job. Kept
 * afterward for any future re-run rather than discarded as a one-off. See
 * docs/decisions/tooling-execution-contexts.md.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const { createClient, restPaginated, GitlabTokenError } = require(path.join(__dirname, 'mcp-gitlab', 'gitlab.cjs'));
const { listNotes } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'notes.cjs'));
const { findReportNote } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-schema.cjs'));

const DEFAULT_OUT_FILE = 'detect-timing-closed-drop.out.json';

/**
 * The default `--out` location — a FRESH directory outside the repository
 * working tree, never a plain repo-root-relative filename. See this file's
 * own header, "SCRATCH OUTPUT LOCATION", for why (`core/field-notes.md`
 * §13, Task #529, and the measured `tooling/fix-pipeline-kind-and-
 * code.task508.out.json` proof of the footgun this avoids). Uses the same
 * `os.tmpdir()` + `fs.mkdtempSync` idiom
 * `tooling/backfill-dispatch-tokens.cjs` already uses elsewhere in this
 * tree — never a bash `mktemp -d` shell-out, since this is a pure-Node
 * script. Only ever called when the caller did NOT pass --out explicitly.
 */
function defaultOutPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'detect-timing-closed-drop-'));
  return path.join(dir, DEFAULT_OUT_FILE);
}

function usage() {
  const src = fs.readFileSync(__filename, 'utf8');
  const start = src.indexOf(' * Usage:');
  const end = src.indexOf(' * Exit codes:', start);
  const block = src
    .slice(start, end)
    .split('\n')
    .map((line) => line.replace(/^ \* ?/, ''))
    .join('\n')
    .replace(/\s+$/, '');
  process.stderr.write(block + '\n');
  process.exit(2);
}

// ---------------------------------------------------------------------
// Credentials — architect.pat, falling back to agent.pat, NO WIDER. See
// this file's own header, "CREDENTIALS".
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
      'coder.pat or any other role (Task #491: that widening was tried and reverted as a defect)',
  );
}

// ---------------------------------------------------------------------
// Pure detector — the ONLY logic this script has to prove; see this file's
// own header, "WHAT THIS SCRIPT ACTUALLY DOES", for the exact shape it
// looks for.
// ---------------------------------------------------------------------

function hasOwnKey(value, key) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.prototype.hasOwnProperty.call(value, key);
}

/**
 * Given ONE already-parsed `kekrop-task-report/1` report object, returns
 * every `corrections[]` entry that corrected `timing` and whose own `from`
 * value carried a `closed` key, PROVIDED the report's CURRENT `timing` (its
 * final state, after every correction this report has ever recorded) has
 * no `closed` key at all. Returns `[]` — never flags anything — the moment
 * the current `timing` DOES carry `closed`, however it got there: a later
 * correction that legitimately supplied a DIFFERENT `closed` value (a
 * genuinely revised timestamp, never "the same value restored") reads as
 * fully healthy, exactly as it must — this function's whole point is
 * finding a value that is GONE now, never one that merely changed. Never
 * mutates its input.
 */
function findTimingClosedRegressions(report) {
  const currentTiming = report && report.timing;
  if (hasOwnKey(currentTiming, 'closed')) return [];

  const corrections = Array.isArray(report && report.corrections) ? report.corrections : [];
  const hits = [];
  for (const entry of corrections) {
    const timingChange = entry && entry.fields && entry.fields.timing;
    if (!timingChange) continue;
    const from = timingChange.from;
    if (!hasOwnKey(from, 'closed')) continue;
    const to = timingChange.to;
    hits.push({
      at: entry.at,
      reason: entry.reason,
      fromClosed: from.closed,
      droppedByThisCorrection: !hasOwnKey(to, 'closed'),
    });
  }
  return hits;
}

// ---------------------------------------------------------------------
// Sweep — one project, every Task (or the caller's own explicit --task
// list).
// ---------------------------------------------------------------------

async function listTasks(client, project, taskFilter) {
  const tasks = await restPaginated(client, `/projects/${project}/issues`, { issue_type: 'task', state: 'all' });
  return taskFilter && taskFilter.length ? tasks.filter((t) => taskFilter.includes(t.iid)) : tasks;
}

async function sweepProject(client, project, taskFilter) {
  const tasks = await listTasks(client, project, taskFilter);
  const hits = [];
  const errors = [];
  let reportsSeen = 0;

  for (const t of tasks) {
    let notes;
    try {
      notes = await listNotes(client, project, t.iid);
    } catch (e) {
      errors.push(`task #${t.iid}: could not list notes: ${e.message}`);
      continue;
    }

    let found;
    try {
      found = findReportNote(notes);
    } catch (e) {
      errors.push(`task #${t.iid}: ${e.message}`);
      continue;
    }
    if (!found || found.report.draft !== false) continue; // no report, or still a draft — nothing finalized to size

    reportsSeen += 1;
    const regressions = findTimingClosedRegressions(found.report);
    if (regressions.length > 0) {
      hits.push({ taskIid: t.iid, taskState: t.state, noteId: found.note.id, regressions });
    }
  }

  return { tasksSeen: tasks.length, reportsSeen, hits, errors };
}

// ---------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------

function parseArgs(argv) {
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
      case '--out':
        args.out = argv[++i];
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
  if (args.tasks.some((t) => !Number.isInteger(t) || t <= 0)) {
    process.stderr.write('ERROR: every --task value must be a positive integer\n');
    usage();
  }

  const outPath = args.out || defaultOutPath();
  // encodeURIComponent on an already-numeric project id is a harmless
  // no-op — same reasoning remine-report-fields.cjs's own main() states for
  // the identical call, so a "group/sub/name" --project path still works.
  const project = encodeURIComponent(args.project);

  let client;
  try {
    client = resolveClient(args.host, args.secretsDir);
  } catch (e) {
    process.stderr.write(`ERROR: ${e.message}\n`);
    process.exit(1);
  }

  let result;
  try {
    result = await sweepProject(client, project, args.tasks);
  } catch (e) {
    process.stderr.write(`FATAL: ${e && e.stack ? e.stack : e}\n`);
    process.exit(1);
  }

  process.stdout.write(
    `TABLE tasks_seen=${result.tasksSeen} reports_seen=${result.reportsSeen} regressed_tasks=${result.hits.length} ` +
      `errors=${result.errors.length}\n`,
  );
  for (const hit of result.hits) {
    process.stdout.write(`REGRESSION task=#${hit.taskIid} state=${hit.taskState} noteId=${hit.noteId}\n`);
    for (const r of hit.regressions) {
      process.stdout.write(
        `  at=${r.at} fromClosed=${r.fromClosed} droppedByThisCorrection=${r.droppedByThisCorrection} reason=${r.reason}\n`,
      );
    }
  }
  for (const e of result.errors) process.stderr.write(`NOTE: ${e}\n`);

  const output = {
    generatedAt: new Date().toISOString(),
    host: args.host,
    project: args.project,
    tasksSeen: result.tasksSeen,
    reportsSeen: result.reportsSeen,
    regressedTasks: result.hits.length,
    hits: result.hits,
    errors: result.errors,
  };
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');
  process.stdout.write(`WROTE: ${outPath}\n`);

  if (result.errors.length > 0 || result.hits.length > 0) process.exit(1);
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write(`ERROR: ${e && e.stack ? e.stack : e}\n`);
    process.exit(1);
  });
} else {
  // Reachable for testing without any network call — the pure detector is
  // this script's whole logic; the async sweep above is a thin
  // orchestrator with nothing of its own left to prove beyond "calls the
  // right endpoints and feeds the result to the pure function above",
  // exactly the same split report-mining.cjs's own header already draws
  // for mineReportFields vs. its sibling pure functions.
  module.exports = { findTimingClosedRegressions, hasOwnKey };
}
