#!/usr/bin/env node
// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * measure-shadowed-report-notes.cjs — Task #510, Stage 1 (measure only,
 * never fix, never clean up). `findReportNote` (tools/lib/report-schema.cjs)
 * walks a Task's notes newest-first and returns the FIRST one whose body
 * parses as a `kekrop-task-report/1` fence — it never checks whether a
 * SECOND note on the same Task also matches. Task #278 (found during #509's
 * deletion run) carried exactly that: a finalized report plus an orphaned
 * draft left by an interrupted `report_open` — the draft was invisible to
 * every reader (the inventory tool, `report_get`, the close gate, the
 * dashboard) until the finalized note was physically deleted and the next
 * listing exposed it. Nobody knows how many more of these exist across the
 * group; this script answers exactly that, and nothing else.
 *
 * WHAT THIS MEASURES. For every Task in every project this run reaches, it
 * lists ALL notes and calls `extractReport()` (tools/lib/report-schema.cjs
 * — the SAME function `findReportNote` itself calls, never a second,
 * hand-rolled schema detector) on every one of them, not merely the first
 * or newest hit. A Task carrying MORE THAN ONE note for which
 * `extractReport()` returns non-null is a "shadowed" Task: its own report
 * history is genuinely ambiguous to any reader that (like every current
 * reader) only ever looks at one note. Each shadowed Task is reported with
 * every matching note's id, its own `draft` field (true/false, or `null` if
 * the parsed object carries no boolean `draft` at all — never guessed), and
 * the note's `created_at`.
 *
 * IMPACT CLASSIFICATION, PER SHADOWED TASK — grounded in what the ORDINARY
 * `tooling/inventory-report-gaps.cjs` sweep can and cannot already see,
 * never a new invented category. That tool's own `classifyTaskNotes` only
 * ever treats a note as a candidate when its raw body matches BOTH the
 * schema marker AND a literal `"draft":false` — i.e. it already only counts
 * FINALIZED notes. Three shapes are distinguished here:
 *   - `all-notes-are-drafts` (0 finalized among the matches): the ordinary
 *     inventory's own candidate filter finds NOTHING on this Task at all —
 *     a CLOSED Task in this shape reads as `closed-task-no-report` (a
 *     legitimate state by this project's own decision №1) even though a
 *     real, report-shaped note exists; an OPEN Task in this shape is simply
 *     never counted. This is the one shape that can flip an existing
 *     verdict — see "CROSS-CHECK" below.
 *   - `exactly-one-finalized-note` (1 finalized among the matches): the
 *     ordinary inventory already finds and classifies this Task correctly
 *     from that one note — its own existing gap-class count for this Task
 *     is UNCHANGED. The extra note(s) are orphaned drafts: real defects
 *     (Task #278's own case), but invisible ones, never a count change.
 *   - `multiple-finalized-notes` (2+ finalized among the matches): already
 *     its own visible `discovery-error` (ambiguous) class in the ordinary
 *     inventory today — not a new blind spot, reported here only for a
 *     complete accounting of every shadowed Task this run found.
 *
 * CROSS-CHECK — "would an existing count change?" (this Task's own Part 4).
 * Only the `all-notes-are-drafts` shape can ever change a verdict the
 * ordinary inventory already produced, and only for a CLOSED Task in that
 * shape (its own `closed-task-no-report` bucket would need to become
 * whatever a genuine orphaned-draft class is called — a Stage 2 decision,
 * never made here). This script counts and names exactly those Tasks
 * (`crossCheck.closedAllDraftsCount`/`iids`) without ever writing to, or
 * re-deriving, the ordinary inventory's own JSON output.
 *
 * REUSE, NEVER A SECOND IMPLEMENTATION. `extractReport` is imported
 * unchanged from `tools/lib/report-schema.cjs` — the identical function
 * `findReportNote` itself calls — so "a note this script counts as
 * report-shaped" and "a note `findReportNote` would actually consider" are
 * PROVABLY the same test, never two definitions that could quietly drift
 * apart. `listNotes` (tools/lib/notes.cjs) is the same paginated note
 * reader every report tool already uses.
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
 * READ-ONLY, UNCONDITIONALLY, WITH NO WRITE PATH AT ALL — not merely
 * "guarded off by a missing flag" the way a sibling repair script's
 * `--write` is. This file makes no `POST`/`PUT`/`PATCH`/`DELETE` call
 * anywhere in its own source; there is no code path here that could ever
 * mutate a project, a Task, a label, or a note. Stage 2 of Task #510 (fix
 * `findReportNote`, and/or clean up an orphaned draft) is an explicit,
 * separate, user-gated decision this script does not make and cannot
 * perform.
 *
 * GROUP MODE (`--group <path>`) enumerates every project under that group,
 * including subgroups (`GET /groups/:path/projects?include_subgroups=true`,
 * paginated via `restPaginated`), excluding any project whose own
 * `path_with_namespace` matches `deletion_scheduled` (GitLab's own naming
 * convention for a project already staged for deletion) — the identical
 * discovery and exclusion rule `inventory-report-gaps.cjs`'s own group mode
 * uses, never a hardcoded project list.
 *
 * Usage:
 *   node tooling/measure-shadowed-report-notes.cjs --host <base-url> --group <path> \
 *     [--out <path>]
 *
 *   node tooling/measure-shadowed-report-notes.cjs --host <base-url> --project <path-or-id> \
 *     [--out <path>] [--task <iid> ...]
 *
 *   --host <base-url>       REQUIRED. GitLab base URL, e.g.
 *                            http://localhost:8929 (no trailing /api).
 *   --group <path>          Group mode. The GitLab group's full path, e.g.
 *                            kekrop-lab — every project under it and its
 *                            subgroups is swept. Mutually exclusive with
 *                            --project.
 *   --project <path-or-id>  Single-project mode. Mutually exclusive with
 *                            --group.
 *   --task <iid>            Repeatable, single-project mode only. Restrict
 *                            the sweep to these Task iids.
 *   --out <path>            Where the machine-readable JSON result is
 *                            written. Default (Task #532): a FRESH directory
 *                            OUTSIDE the repository working tree
 *                            (`fs.mkdtempSync(path.join(os.tmpdir(),
 *                            'measure-shadowed-report-notes-'))`, the same
 *                            os.tmpdir()+mkdtempSync idiom
 *                            tooling/backfill-dispatch-tokens.cjs and
 *                            tooling/detect-timing-closed-drop.cjs already
 *                            use), holding shadowed-report-notes.json —
 *                            never a plain repo-root-relative filename any
 *                            more, per core/field-notes.md §13 (Task #529).
 *                            Pass --out explicitly to write anywhere else,
 *                            repo tree included, if that is genuinely
 *                            wanted.
 *   --secrets-dir <path>    TEST-ONLY escape hatch, passed straight through
 *                            to gitlab.cjs's own createClient() (stays
 *                            fallback-free once given). Omitted in ordinary
 *                            use.
 *   -h, --help               Print this usage block and exit 2.
 *
 * Exit codes: 0 clean (including a run that finds zero shadowed Tasks —
 * that is itself a genuine, reportable measurement, never treated as
 * "nothing happened"); 1 a per-Task or per-project read failed (recorded in
 * this run's own `errors` array; every OTHER Task/project this run reaches
 * is still fully processed); 2 usage error.
 *
 * Classified agent-facing, Task #510 — a read-only measurement tool this
 * Task's own dispatch runs directly from an agent session, kept afterward
 * (per this Task's own instruction) for Stage 2's own re-use rather than
 * discarded as a one-off. Not wired into any CI job — occasional,
 * decision-gated tooling exactly like inventory-report-gaps.cjs. See
 * docs/decisions/tooling-execution-contexts.md.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const { createClient, restPaginated, GitlabTokenError } = require(path.join(__dirname, 'mcp-gitlab', 'gitlab.cjs'));
const { listNotes } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'notes.cjs'));
const { extractReport } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-schema.cjs'));

const DEFAULT_OUT_FILE = 'shadowed-report-notes.json';
const DELETION_SCHEDULED_RE = /deletion_scheduled/i;

/**
 * The default `--out` location — a FRESH directory outside the repository
 * working tree, never a plain repo-root-relative filename. See this file's
 * own header, "--out", for why (`core/field-notes.md` §13, Task #529, Task
 * #532). Uses the same `os.tmpdir()` + `fs.mkdtempSync` idiom
 * `tooling/backfill-dispatch-tokens.cjs`/`tooling/detect-timing-closed-
 * drop.cjs` already use. Only ever called when the caller did NOT pass
 * --out explicitly.
 */
function defaultOutPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'measure-shadowed-report-notes-'));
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
// Project/Task discovery.
// ---------------------------------------------------------------------

async function discoverGroupProjects(client, groupPath) {
  const encoded = encodeURIComponent(groupPath);
  const all = await restPaginated(client, `/groups/${encoded}/projects`, { include_subgroups: true });
  return all
    .filter((p) => typeof p.path_with_namespace === 'string' && !DELETION_SCHEDULED_RE.test(p.path_with_namespace))
    .map((p) => p.path_with_namespace);
}

async function listTasks(client, project) {
  const encoded = encodeURIComponent(project);
  return restPaginated(client, `/projects/${encoded}/issues`, { issue_type: 'task', state: 'all' });
}

// ---------------------------------------------------------------------
// Per-Task classification — see this file's own header, "IMPACT
// CLASSIFICATION".
// ---------------------------------------------------------------------

function classifyShadowImpact(finalizedCount) {
  if (finalizedCount === 0) {
    return {
      impact: 'all-notes-are-drafts',
      detail:
        'the ordinary inventory finds NO finalized candidate on this Task at all (its own filter requires a ' +
        'literal "draft":false) — a CLOSED Task in this shape is currently mis-bucketed as closed-task-no-report ' +
        'even though a report-shaped note genuinely exists, and findReportNote itself would silently hand back a ' +
        'DRAFT as if it were the report',
    };
  }
  if (finalizedCount === 1) {
    return {
      impact: 'exactly-one-finalized-note',
      detail:
        'the ordinary inventory already finds and classifies this Task correctly from its one finalized note; ' +
        'the extra note(s) are orphaned drafts — real defects, but invisible ones — and do NOT change this ' +
        "Task's existing gap-class count",
    };
  }
  return {
    impact: 'multiple-finalized-notes',
    detail:
      'already visible to the ordinary inventory as its own discovery-error (ambiguous) class — not a new blind ' +
      'spot, reported here only for a complete accounting of every shadowed Task this run found',
  };
}

/**
 * Sweeps every Task of one project. Returns
 * `{tasksSeen, tasksWithAnyReportNote, shadowed: [...], errors: [...]}` —
 * never re-fetches anything the caller already has.
 */
async function measureProject({ client, project, taskFilter }) {
  const encoded = encodeURIComponent(project);
  const tasks = await listTasks(client, project);
  const filtered = taskFilter && taskFilter.length ? tasks.filter((t) => taskFilter.includes(t.iid)) : tasks;

  const shadowed = [];
  const errors = [];
  let tasksWithAnyReportNote = 0;

  for (const t of filtered) {
    let notes;
    try {
      notes = await listNotes(client, encoded, t.iid);
    } catch (e) {
      errors.push(`task #${t.iid}: could not list notes: ${e.message}`);
      continue;
    }

    const matches = [];
    for (const n of notes) {
      const report = extractReport(n.body);
      if (!report) continue;
      matches.push({
        noteId: n.id,
        draft: typeof report.draft === 'boolean' ? report.draft : null,
        createdAt: n.created_at,
      });
    }
    if (matches.length === 0) continue;
    tasksWithAnyReportNote += 1;
    if (matches.length <= 1) continue;

    matches.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
    const finalizedCount = matches.filter((m) => m.draft === false).length;
    const { impact, detail } = classifyShadowImpact(finalizedCount);

    shadowed.push({
      project,
      taskIid: t.iid,
      taskState: t.state,
      noteCount: matches.length,
      finalizedCount,
      impact,
      impactDetail: detail,
      notes: matches,
    });
  }

  return { tasksSeen: filtered.length, tasksWithAnyReportNote, shadowed, errors };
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
      case '--group':
        args.group = argv[++i];
        break;
      case '--out':
        args.out = argv[++i];
        break;
      case '--secrets-dir':
        args.secretsDir = argv[++i];
        break;
      case '--task':
        args.tasks.push(Number(argv[++i]));
        break;
      default:
        process.stderr.write(`ERROR: unrecognized argument: ${a}\n`);
        usage();
    }
  }
  return args;
}

function printTaskReport(entry) {
  process.stdout.write(
    `SHADOWED project=${entry.project} task=#${entry.taskIid} state=${entry.taskState} ` +
      `notes=${entry.noteCount} finalized=${entry.finalizedCount} impact=${entry.impact}\n`,
  );
  for (const n of entry.notes) {
    process.stdout.write(`  note id=${n.noteId} draft=${n.draft === null ? 'unknown' : n.draft} created=${n.createdAt}\n`);
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (!args.host || (!args.project && !args.group) || (args.project && args.group)) {
    process.stderr.write('ERROR: --host is required, together with EXACTLY ONE of --project or --group\n');
    usage();
  }
  if (args.tasks.length && args.group) {
    process.stderr.write('ERROR: --task is single-project mode only, not usable together with --group\n');
    usage();
  }

  const outPath = args.out || defaultOutPath();
  const client = resolveClient(args.host, args.secretsDir);

  const projects = args.group ? await discoverGroupProjects(client, args.group) : [args.project];

  const perProject = [];
  const errors = [];
  let totalTasksSeen = 0;
  let totalTasksWithAnyReportNote = 0;
  let totalShadowed = 0;
  const closedAllDraftsIids = []; // {project, taskIid} — the one shape that can flip an existing verdict

  for (const project of projects) {
    let result;
    try {
      result = await measureProject({ client, project, taskFilter: args.tasks });
    } catch (e) {
      errors.push(`project ${project}: could not sweep: ${e.message}`);
      perProject.push({ project, error: e.message });
      continue;
    }
    for (const e of result.errors) errors.push(`project ${project}: ${e}`);

    totalTasksSeen += result.tasksSeen;
    totalTasksWithAnyReportNote += result.tasksWithAnyReportNote;
    totalShadowed += result.shadowed.length;
    for (const entry of result.shadowed) {
      if (entry.impact === 'all-notes-are-drafts' && entry.taskState === 'closed') {
        closedAllDraftsIids.push({ project: entry.project, taskIid: entry.taskIid });
      }
    }

    perProject.push({
      project,
      tasksSeen: result.tasksSeen,
      tasksWithAnyReportNote: result.tasksWithAnyReportNote,
      shadowedCount: result.shadowed.length,
      shadowed: result.shadowed,
    });

    process.stdout.write(
      `PROJECT ${project}: tasks_seen=${result.tasksSeen} tasks_with_report_note=${result.tasksWithAnyReportNote} ` +
        `shadowed=${result.shadowed.length}\n`,
    );
    for (const entry of result.shadowed) printTaskReport(entry);
  }

  process.stdout.write(
    `TABLE total_tasks_seen=${totalTasksSeen} total_tasks_with_report_note=${totalTasksWithAnyReportNote} ` +
      `total_shadowed=${totalShadowed}\n`,
  );
  process.stdout.write(`CROSS_CHECK closed_all_drafts_would_flip_verdict=${closedAllDraftsIids.length}\n`);

  const output = {
    generatedAt: new Date().toISOString(),
    host: args.host,
    group: args.group || null,
    project: args.project || null,
    totals: {
      tasksSeen: totalTasksSeen,
      tasksWithAnyReportNote: totalTasksWithAnyReportNote,
      shadowedTasks: totalShadowed,
    },
    crossCheck: {
      // See this file's own header, "CROSS-CHECK": only a CLOSED Task whose
      // shadowed notes are ALL drafts can ever flip an existing
      // ordinary-inventory verdict (closed-task-no-report -> a real
      // orphaned-draft case).
      closedAllDraftsCount: closedAllDraftsIids.length,
      closedAllDraftsIids,
    },
    perProject,
    errors,
  };

  fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');
  process.stdout.write(`WROTE: ${outPath}\n`);
  for (const e of errors) process.stderr.write(`NOTE: ${e}\n`);
  if (errors.length > 0) process.exit(1);
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write(`ERROR: ${e && e.stack ? e.stack : e}\n`);
    process.exit(1);
  });
} else {
  // Reachable for testing without any network call.
  module.exports = {
    classifyShadowImpact,
  };
}
