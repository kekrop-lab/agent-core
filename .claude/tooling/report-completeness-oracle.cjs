#!/usr/bin/env node
// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tooling/report-completeness-oracle.cjs — Task #543, Issue #537's own
 * Definition-of-Done instrument. Answers, for every FINALIZED
 * `kekrop-task-report/1` report in a project or a group: complete, or not,
 * and in exactly which field — per `dispatches[]` ENTRY, never aggregated
 * into a per-report verdict the way the two mechanisms Issue #537 found
 * both did.
 *
 * WHY THIS EXISTS (Issue #537's own measured headline). The existing
 * `tooling/inventory-report-gaps.cjs` reported `CLOSE_GATE
 * dispatches[].tokens: token-split-unmeasured count=3` on this project,
 * while a direct walk of all 428 finalized reports found 78 with at least
 * one unmeasured dispatch entry (63 fully unmeasured + 15 mixed) — a
 * 26-fold under-report. Two mechanical causes: (1) the gate this
 * inventory reuses, `validateTokenSplitPresence`
 * (`tools/lib/report-schema.cjs`), is a PER-REPORT check — its own
 * `list.every((d) => TOKEN_FIELDS.every((f) => d[f] === null || d[f] ===
 * undefined))` collapses an entire `dispatches[]` array to one boolean, so
 * ONE measured entry silences every other null entry on the same report,
 * silently; (2) `findReportNote` (and every reader built on it) returns
 * only the FIRST report-shaped note it finds on a Task — a Task carrying a
 * second, shadowed note (Task #278/#510) is invisible to it. This script
 * is the independent instrument that does neither.
 *
 * INDEPENDENCE FROM THE GATE (CRITICAL, per this Task's own instruction).
 * This file never imports or calls `validateTokenSplitPresence`, and never
 * reimplements its per-report `every` shortcut anywhere below — every
 * completeness verdict here is computed per ENTRY
 * (`classifyDispatchEntry`), and a report-level verdict
 * (`classifyDispatchesForReport`) is a plain tally over those per-entry
 * results, never a boolean collapse of the array. Whether this script's own
 * counts agree with the existing gate/inventory's own numbers is a RESULT
 * to report (see the reconciliation figures this Task's own dispatch
 * demanded), never an assumption either tool's logic is built on.
 *
 * SEES SHADOWED NOTES. `enumerateReportNotes` lists and classifies EVERY
 * note on a Task via `extractReport` (`tools/lib/report-schema.cjs` — the
 * same function `findReportNote` itself calls, never a second, hand-rolled
 * detector), not merely the first or newest match — the identical
 * "enumerate everything, never pick one" discipline
 * `tooling/measure-shadowed-report-notes.cjs` (Task #510) already
 * established and is reused here rather than re-derived: a Task carrying
 * more than one FINALIZED report-shaped note is named (`shadowed`,
 * `finalizedCount`), and every finalized note found is classified in its
 * own right rather than one being silently preferred.
 *
 * CLASSES DISTINGUISHED (Task #543's own "at minimum" list, WIDENED by Task
 * #552, Issue #537's closing pass — see "PROVENANCE: TELLING A REAL
 * MEASUREMENT FROM A COMPUTED FILL" below):
 *   dispatch-entry level  — entry-complete (a REAL measurement); entry-
 *                           averaged (all six fields present, but Task
 *                           #552's own `apply-token-split-averages.cjs`
 *                           wrote them as a COMPUTED AVERAGE, never a
 *                           measurement); entry-legacy-scalar-averaged (all
 *                           six fields present, but `apply-legacy-scalar-
 *                           token-split.cjs` derived the five-way breakdown
 *                           from average RATIOS applied to an already-
 *                           measured `tokens` total); entry-unmeasured-
 *                           with-reason (report.tokensUnavailable is a
 *                           non-empty string); entry-unmeasured-no-reason;
 *                           entry-legacy-scalar-no-split (only the legacy
 *                           scalar "tokens" total is present, no five-way
 *                           split, and NOT YET ratio-split by Task #552's
 *                           own tool); entry-partial-other (any other
 *                           incomplete shape — a genuine schema violation
 *                           this script still names rather than silently
 *                           absorbing).
 *
 * PROVENANCE: TELLING A REAL MEASUREMENT FROM A COMPUTED FILL (Task #552's
 * own condition for the backfill decision staying reversible: "a future
 * maintainer must be able to ask which of these numbers were real and get
 * an answer"). Task #508's own earlier computed-average pass produced 106
 * such records that read as plain `entry-complete` in this file's own
 * classification, exactly as indistinguishable from a measurement as they
 * are in the raw `dispatches[]` field itself — the gap this widening
 * closes. An entry whose OWN seq appears in `tools/lib/token-split-average-
 * corpus.cjs`'s own `seqSetForMarker(report, AVERAGE_MARKER)` or
 * `seqSetForMarker(report, LEGACY_SCALAR_RATIO_MARKER)` is classified
 * `entry-averaged`/`entry-legacy-scalar-averaged` respectively, NEVER
 * folded into `entry-complete` — reusing the SAME marker-detection function
 * both backfill scripts already use to keep a computed fill out of their
 * own corpus, never a second, independently-typed detector that could
 * drift from what those scripts actually write.
 *   report level          — report-clean / report-fully-unmeasured /
 *                           report-mixed (dispatches[] non-empty);
 *                           report-zero-dispatches-real-diff (dispatches[]
 *                           empty but code.commits > 0 — evidenced, never
 *                           guessed, the same narrow-pattern discipline
 *                           inventory-report-gaps.cjs's own
 *                           detectImplausibility uses; STILL an
 *                           unexplained gap); report-zero-dispatches-
 *                           real-diff-explained (Task #544 rework r1 — the
 *                           identical dispatches-empty-but-real-diff shape,
 *                           EXCEPT the report also carries a well-formed
 *                           dispatchesUnavailable — investigated and
 *                           confirmed permanently unrecoverable, never
 *                           counted as an open gap again); report-zero-
 *                           dispatches-legitimate (a decision-only Task,
 *                           correct as-is).
 *   mined-field level     — timing-null; timing-missing-subkey (timing is
 *                           an object but missing one of created/closed/
 *                           stage_seconds/awaiting_answer); route-null;
 *                           pipelines-null; code-null.
 *
 * SELF-TEST FIRST (this Task's own required proof, `contract-check.cjs`'s
 * discipline). `--self-test-only` runs SELF_TEST_CASES — one seeded
 * fixture per class above, offline, no network — and refuses (exit 1,
 * naming every mismatch) before this script is ever trusted against a real
 * project. Every one of the pure functions below is exercised this way;
 * `node tooling/report-completeness-oracle.cjs --self-test-only` is the
 * command that proves it.
 *
 * CREDENTIALS. `architect.pat`, falling back (when unset) to `agent.pat`,
 * NO WIDER — the identical resolution and identical reasoning as
 * `tooling/measure-shadowed-report-notes.cjs`/`tooling/remine-report-
 * fields.cjs` (Task #491's coder.pat-first widening was tried on this
 * exact script family and reverted as a defect, `field-notes.md` §6: "a
 * permission floor is an escalation, never grounds to borrow a stronger
 * identity"). Built directly on `tooling/mcp-gitlab/gitlab.cjs`'s own
 * `createClient()`/`restPaginated` — the SAME client the MCP server itself
 * uses — never a hand-rolled HTTP client. The token is never accepted as a
 * CLI argument, never printed, never written to `--out`.
 *
 * READ-ONLY, UNCONDITIONALLY. No PUT/POST/PATCH/DELETE call exists in this
 * file's own source — there is no code path here that could mutate a
 * project, a Task, a label, or a note.
 *
 * GROUP MODE (`--group <path>`) follows `tooling/inventory-report-
 * gaps.cjs`'s own shape: every project under the named group, including
 * subgroups (`GET /groups/:path/projects?include_subgroups=true`,
 * paginated), excluding a project whose `path_with_namespace` matches
 * `deletion_scheduled` (GitLab's own naming convention for a project
 * already staged for deletion) — never a hardcoded project list.
 *
 * Usage:
 *   node tooling/report-completeness-oracle.cjs --self-test-only
 *
 *   node tooling/report-completeness-oracle.cjs --host <base-url> \
 *     --project <path-or-id> [--out <path>] [--task <iid> ...] \
 *     [--secrets-dir <path>]
 *
 *   node tooling/report-completeness-oracle.cjs --host <base-url> \
 *     --group <path> [--out <path>] [--secrets-dir <path>]
 *
 *   --self-test-only       Run only the offline, network-free seeded-
 *                           fixture proof and exit — no --host/--project/
 *                           --group needed or accepted alongside it.
 *   --host <base-url>      GitLab base URL, e.g. http://localhost:8929
 *                           (no trailing /api). Required for a live run.
 *   --project <path-or-id> Single-project mode. Mutually exclusive with
 *                           --group.
 *   --group <path>         Group mode (see GROUP MODE above). Mutually
 *                           exclusive with --project.
 *   --task <iid>           Repeatable, single-project mode only. Restrict
 *                           the sweep to these Task iids.
 *   --out <path>           Where the machine-readable JSON result is
 *                           written. Default: a FRESH directory OUTSIDE
 *                           the repository working tree
 *                           (fs.mkdtempSync(path.join(os.tmpdir(),
 *                           'report-completeness-oracle-')), the same
 *                           os.tmpdir()+mkdtempSync idiom
 *                           measure-shadowed-report-notes.cjs already uses
 *                           — never a plain repo-root-relative filename,
 *                           per core/field-notes.md §13).
 *   --secrets-dir <path>   TEST-ONLY escape hatch, passed straight through
 *                           to gitlab.cjs's own createClient().
 *   -h, --help             Print this usage block and exit 2.
 *
 * Exit codes: 0 clean (self-test passed, or a live run with no per-Task/
 * per-project read failure); 1 a self-test mismatch, OR a live run whose
 * own `errors` array is non-empty; 2 usage error.
 *
 * Classified agent-facing, Task #543 — a read-only measurement tool this
 * Task's own dispatch runs directly from an agent session, and the
 * Definition-of-Done instrument every sibling repair Task under Issue #537
 * measures itself against afterward. Not wired into any CI job — occasional,
 * decision-gated tooling exactly like inventory-report-gaps.cjs/measure-
 * shadowed-report-notes.cjs. See docs/decisions/tooling-execution-contexts.md.
 *
 * CROSS-PROJECT SAFETY — RECORDED SAFE (agent-core Task #601, Issue #595,
 * auditing the SAME bare-Task-iid cross-project join agent-core Task #600
 * fixed in `tools/lib/token-split-resolve.cjs`: a Task iid is unique only
 * WITHIN one GitLab project, and this machine's local `~/.claude/projects`
 * routinely holds transcripts for several projects whose numbering
 * overlaps). This script never touches a local Claude Code transcript,
 * journal, or `~/.claude/projects` at all — every verdict here is computed
 * from GitLab's own report notes, read via `--project`/`--group`, a
 * GitLab-side identifier the operator supplies and this script's own client
 * (`createClient()`) is pinned to for the whole run. There is no local join
 * on a bare Task iid anywhere in this file for a second project's own
 * numbering to collide with.
 */

'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');

const { createClient, restPaginated, GitlabTokenError } = require(path.join(__dirname, 'mcp-gitlab', 'gitlab.cjs'));
const { listNotes } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'notes.cjs'));
const { extractReport } = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'report-schema.cjs'));
const { isKnownTokenSplitUnmeasurableReason } = require(path.join(
  __dirname,
  'mcp-gitlab',
  'tools',
  'lib',
  'token-split-reason.cjs',
));
// Task #552: the SAME marker-detection function both backfill scripts
// (apply-token-split-averages.cjs, apply-legacy-scalar-token-split.cjs)
// already use to keep a computed fill out of their own corpus — reused
// here, never re-typed, so this file's own provenance classification can
// never drift from what those scripts actually write. See this file's own
// header, "PROVENANCE: TELLING A REAL MEASUREMENT FROM A COMPUTED FILL".
const {
  AVERAGE_MARKER,
  LEGACY_SCALAR_RATIO_MARKER,
  seqSetForMarker,
} = require(path.join(__dirname, 'mcp-gitlab', 'tools', 'lib', 'token-split-average-corpus.cjs'));

const DEFAULT_OUT_FILE = 'report-completeness-oracle.json';
const DELETION_SCHEDULED_RE = /deletion_scheduled/i;

// The six flat token-split fields a dispatches[] entry may carry (mirrors
// tools/lib/report-schema.cjs's own TOKEN_FIELDS constant by NAME only —
// this is a plain, independently-typed list, never an import of that
// module's constant or any of its validation functions; see this file's
// own header, "INDEPENDENCE FROM THE GATE").
const TOKEN_FIELDS = ['input', 'output', 'cache_read', 'cache_write', 'cache_write_1h', 'tokens'];
const TIMING_KEYS = ['created', 'closed', 'stage_seconds', 'awaiting_answer'];
const NULLABLE_MINED_FIELDS = ['route', 'pipelines', 'code'];

/**
 * The default `--out` location — a FRESH directory outside the repository
 * working tree, never a plain repo-root-relative filename. See this file's
 * own header, "--out" (core/field-notes.md §13). Only ever called when the
 * caller did NOT pass --out explicitly.
 */
function defaultOutPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'report-completeness-oracle-'));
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
// PURE CLASSIFICATION — network-free, exhaustively self-tested below.
// Nothing in this section reads a file or makes a network call.
// ---------------------------------------------------------------------

function isNonEmptyString(v) {
  return typeof v === 'string' && v.trim().length > 0;
}

/**
 * Classifies ONE dispatches[] entry's own token-split completeness — the
 * per-ENTRY granularity `validateTokenSplitPresence`'s per-REPORT `every`
 * never offers. Never consults any OTHER entry on the same report; the
 * only report-level facts it needs are `tokensUnavailable` and this one
 * entry's own `provenance` (`'averaged'` | `'legacy-scalar-averaged'` |
 * `undefined` for an ordinary/real entry) — both passed in by the caller,
 * `classifyDispatchesForReport` below, which derives `provenance` from the
 * report's own `corrections[]` via `seqSetForMarker` (Task #552; see this
 * file's own header, "PROVENANCE").
 */
function classifyDispatchEntry(entry, tokensUnavailable, provenance) {
  const e = entry && typeof entry === 'object' ? entry : {};
  const present = TOKEN_FIELDS.filter((f) => e[f] !== null && e[f] !== undefined);
  if (present.length === TOKEN_FIELDS.length) {
    if (provenance === 'averaged') {
      return { cls: 'entry-averaged', detail: 'all six token fields present, but written as a COMPUTED AVERAGE, never a measurement (Task #552)' };
    }
    if (provenance === 'legacy-scalar-averaged') {
      return {
        cls: 'entry-legacy-scalar-averaged',
        detail: 'all six token fields present, but the five-way breakdown was derived from average ratios applied to an already-measured tokens total (Task #552)',
      };
    }
    return { cls: 'entry-complete', detail: 'all six token fields present' };
  }
  if (present.length === 0) {
    if (isNonEmptyString(tokensUnavailable)) {
      return {
        cls: 'entry-unmeasured-with-reason',
        detail: `all six token fields null/absent; report.tokensUnavailable=${JSON.stringify(tokensUnavailable)}`,
      };
    }
    return {
      cls: 'entry-unmeasured-no-reason',
      detail: 'all six token fields null/absent and no tokensUnavailable reason recorded on the report',
    };
  }
  if (present.length === 1 && present[0] === 'tokens') {
    return {
      cls: 'entry-legacy-scalar-no-split',
      detail: 'only the legacy scalar "tokens" total is present; no five-way input/output/cache split',
    };
  }
  return {
    cls: 'entry-partial-other',
    detail: `partial token split, present field(s): ${JSON.stringify(present)}`,
  };
}

/**
 * Tallies `classifyDispatchEntry` over one report's own `dispatches[]` and
 * derives the report-level class from the tally alone — a plain count,
 * never the `every`-collapse shortcut this file's own header names as
 * off-limits. `report-zero-dispatches-real-diff` is evidenced the same
 * narrow way `inventory-report-gaps.cjs`'s own `detectImplausibility`
 * requires: `code.commits > 0` is a genuine, measured fact a report with
 * zero dispatches[] entries should not carry (nobody dispatched, yet code
 * shipped), never a guess from an absent/null `code`.
 */
function classifyDispatchesForReport(report) {
  const dispatches = Array.isArray(report.dispatches) ? report.dispatches : [];
  // Task #552: derive each entry's own provenance ONCE per report, from the
  // SAME marker-detection function both backfill scripts already use —
  // never a second, independently-typed detector.
  const averagedSeqs = seqSetForMarker(report, AVERAGE_MARKER);
  const legacyAveragedSeqs = seqSetForMarker(report, LEGACY_SCALAR_RATIO_MARKER);
  const provenanceFor = (seq) => {
    if (averagedSeqs.has(seq)) return 'averaged';
    if (legacyAveragedSeqs.has(seq)) return 'legacy-scalar-averaged';
    return undefined;
  };
  const entryClasses = dispatches.map((d) => classifyDispatchEntry(d, report.tokensUnavailable, provenanceFor(d && d.seq)));
  const measured = entryClasses.filter((c) => c.cls === 'entry-complete').length;
  const averaged = entryClasses.filter((c) => c.cls === 'entry-averaged' || c.cls === 'entry-legacy-scalar-averaged').length;
  // "covered" = every entry that carries a full six-field split, REAL or
  // COMPUTED — the fact `report-clean-with-averages` below needs, kept
  // distinct from `measured` (REAL only) so `report-clean` never widens to
  // include a synthetic fill (Task #552).
  const covered = measured + averaged;

  let reportCls;
  if (dispatches.length === 0) {
    const hasRealDiff =
      report.code && typeof report.code === 'object' && typeof report.code.commits === 'number' && report.code.commits > 0;
    if (!hasRealDiff) {
      reportCls = 'report-zero-dispatches-legitimate';
    } else {
      // Task #544 rework r1: a well-formed dispatchesUnavailable (object,
      // reason drawn from token-split-reason.cjs's own closed set) means
      // this exact shape was already investigated and confirmed
      // permanently unrecoverable — never re-counted as an open gap. A
      // MALFORMED one (wrong shape, unknown reason) does NOT downgrade the
      // class: it is left as the ordinary unexplained gap, never silently
      // trusted, the same "a caller can lie about why, never lie SILENTLY"
      // discipline validateTokenSplitPresence's own tokensUnavailable
      // escape already applies.
      const du = report.dispatchesUnavailable;
      const explained =
        du && typeof du === 'object' && !Array.isArray(du) && isKnownTokenSplitUnmeasurableReason(du.reason);
      reportCls = explained ? 'report-zero-dispatches-real-diff-explained' : 'report-zero-dispatches-real-diff';
    }
  } else if (measured === dispatches.length) {
    reportCls = 'report-clean';
  } else if (covered === dispatches.length) {
    // Task #552: every entry carries a full six-field split, but at least
    // one of them is a COMPUTED fill (average or legacy-scalar ratio
    // split), never a real measurement — kept OUT of plain `report-clean`
    // so that class never widens to mean anything other than "every entry
    // here is a real measurement". See this file's own header,
    // "PROVENANCE".
    reportCls = 'report-clean-with-averages';
  } else if (covered === 0) {
    reportCls = 'report-fully-unmeasured';
  } else {
    reportCls = 'report-mixed';
  }

  return {
    entryClasses,
    measured,
    averaged,
    covered,
    unmeasured: dispatches.length - measured,
    dispatchCount: dispatches.length,
    reportCls,
  };
}

/**
 * `timing-null` (the field is absent-as-null entirely) vs.
 * `timing-missing-subkey` (an object, but missing one of the four keys
 * `report_finalize`'s own mining is documented to write) vs. no gap at all
 * (`cls: null`) — never conflated, since a report predating Task #478's
 * unconditional mining legitimately has the first shape while a report
 * finalized afterward with a genuinely incomplete mine has the second.
 */
function classifyTiming(timing) {
  if (timing === null || timing === undefined) {
    return { cls: 'timing-null', missing: null };
  }
  if (typeof timing !== 'object' || Array.isArray(timing)) {
    // Schema forbids this shape outright; never invent a second class for
    // it here — report it under the same "nothing mined" bucket.
    return { cls: 'timing-null', missing: null };
  }
  const missing = TIMING_KEYS.filter((k) => !(k in timing));
  if (missing.length > 0) {
    return { cls: 'timing-missing-subkey', missing };
  }
  return { cls: null, missing: [] };
}

/** `route`/`pipelines`/`code` — present-but-null is a gap this schema
 * itself allows structurally, and is exactly the "mining produced nothing"
 * fact Issue #537 asks to be counted rather than dissolved into
 * "schema-valid, therefore covered". */
function classifyNullMinedField(name, value) {
  if (value === null || value === undefined) return { cls: `${name}-null` };
  return { cls: null };
}

/**
 * Enumerates EVERY report-shaped note on a Task via `extractReport` — never
 * `findReportNote` itself, which throws on more than one match rather than
 * handing every one back (#514's own DUPLICATE REFUSAL is the right
 * behaviour for a live write path; it is the wrong behaviour for a script
 * whose entire purpose is seeing every shadowed note). The missing-`draft`
 * normalization mirrors `findReportNote`'s own documented rule (#514): a
 * report fence with no `"draft"` key at all is normalized to `draft: false`
 * (finalized), since `report_open` has always written that key and its
 * absence can only mean a pre-existing note written before the field
 * existed.
 */
function enumerateReportNotes(notes) {
  const list = Array.isArray(notes) ? notes : [];
  const matches = [];
  for (const n of list) {
    const report = extractReport(n.body);
    if (!report) continue;
    const draft = typeof report.draft === 'boolean' ? report.draft : false;
    matches.push({ noteId: n.id, createdAt: n.created_at, draft, report });
  }
  matches.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
  const finalized = matches.filter((m) => m.draft === false);
  return { allMatches: matches, finalized };
}

/**
 * The whole per-Task pipeline, pure (no network): enumerate notes ->
 * classify every FINALIZED report found -> report the shadow fact. Kept
 * separate from `measureTask` (the network-fetching wrapper right below)
 * so the entire pipeline is exercisable offline by SELF_TEST_CASES, not
 * merely its smallest building blocks.
 */
function measureTaskFromNotes(taskIid, taskState, notes) {
  const { allMatches, finalized } = enumerateReportNotes(notes);
  // "Shadowed" means MORE THAN ONE report-shaped note exists on this Task —
  // never merely "the one note that exists happens to be a draft". A Task
  // with exactly one open (draft, not-yet-finalized) note and nothing else
  // is the ordinary in-progress case, not shadowing: `allMatches.length >
  // finalized.length` was tried first and reproduced as a false positive
  // empirically, live, on this project's own open Tasks #539/#542/#543
  // (each: one open draft note, finalizedCount 0, matchCount 1 — flagged
  // shadowed by that first formulation, which is wrong: there is nothing
  // ambiguous about a single note).
  const shadowed = allMatches.length > 1;

  const reports = finalized.map(({ noteId, report }) => {
    const dispatchResult = classifyDispatchesForReport(report);
    const timingResult = classifyTiming(report.timing);
    const nullFieldResults = NULLABLE_MINED_FIELDS.map((f) => Object.assign({ field: f }, classifyNullMinedField(f, report[f]))).filter(
      (r) => r.cls,
    );
    return { noteId, dispatchResult, timingResult, nullFieldResults };
  });

  return {
    iid: taskIid,
    state: taskState,
    noteCount: notes.length,
    matchCount: allMatches.length,
    finalizedCount: finalized.length,
    shadowed,
    reports,
  };
}

async function measureTask({ client, project, task }) {
  const notes = await listNotes(client, encodeURIComponent(project), task.iid);
  return measureTaskFromNotes(task.iid, task.state, notes);
}

/**
 * Rolls up every Task result for one project into the per-project summary
 * — including `fullyUnmeasuredReports`/`mixedReports`/`incompletePopulation`,
 * the exact three figures this Task's own "Done when" reconciliation
 * targets (63/15/78 on this project, per Issue #537's own direct walk).
 */
function aggregateProject(taskResults) {
  const entryCounts = {};
  const reportCounts = {};
  const timingCounts = {};
  const nullFieldCounts = {};
  let shadowedTasks = 0;
  let multipleFinalizedNotes = 0;
  let tasksWithFinalizedReport = 0;
  let fullyUnmeasuredReports = 0;
  let mixedReports = 0;
  const fullyUnmeasuredIids = [];
  const mixedIids = [];

  for (const t of taskResults) {
    if (t.shadowed) shadowedTasks += 1;
    if (t.finalizedCount > 1) multipleFinalizedNotes += 1;
    for (const r of t.reports) {
      tasksWithFinalizedReport += 1;
      for (const ec of r.dispatchResult.entryClasses) {
        entryCounts[ec.cls] = (entryCounts[ec.cls] || 0) + 1;
      }
      reportCounts[r.dispatchResult.reportCls] = (reportCounts[r.dispatchResult.reportCls] || 0) + 1;
      if (r.dispatchResult.reportCls === 'report-fully-unmeasured') {
        fullyUnmeasuredReports += 1;
        fullyUnmeasuredIids.push(t.iid);
      }
      if (r.dispatchResult.reportCls === 'report-mixed') {
        mixedReports += 1;
        mixedIids.push(t.iid);
      }
      if (r.timingResult.cls) timingCounts[r.timingResult.cls] = (timingCounts[r.timingResult.cls] || 0) + 1;
      for (const nf of r.nullFieldResults) nullFieldCounts[nf.cls] = (nullFieldCounts[nf.cls] || 0) + 1;
    }
  }

  return {
    tasksSeen: taskResults.length,
    tasksWithFinalizedReport,
    shadowedTasks,
    multipleFinalizedNotes,
    entryCounts,
    reportCounts,
    timingCounts,
    nullFieldCounts,
    fullyUnmeasuredReports,
    mixedReports,
    incompletePopulation: fullyUnmeasuredReports + mixedReports,
    fullyUnmeasuredIids: fullyUnmeasuredIids.sort((a, b) => a - b),
    mixedIids: mixedIids.sort((a, b) => a - b),
  };
}

/** Merges an array of per-project summaries (`aggregateProject`'s own
 * return shape) into one group-wide total — plain sums of counters, plain
 * merges of the four count maps by key. Never re-derives anything from raw
 * task data; every input here is already a computed summary. */
function mergeProjectSummaries(summaries) {
  const merged = {
    tasksSeen: 0,
    tasksWithFinalizedReport: 0,
    shadowedTasks: 0,
    multipleFinalizedNotes: 0,
    entryCounts: {},
    reportCounts: {},
    timingCounts: {},
    nullFieldCounts: {},
    fullyUnmeasuredReports: 0,
    mixedReports: 0,
    incompletePopulation: 0,
  };
  const mergeMap = (dst, src) => {
    for (const [k, v] of Object.entries(src)) dst[k] = (dst[k] || 0) + v;
  };
  for (const s of summaries) {
    merged.tasksSeen += s.tasksSeen;
    merged.tasksWithFinalizedReport += s.tasksWithFinalizedReport;
    merged.shadowedTasks += s.shadowedTasks;
    merged.multipleFinalizedNotes += s.multipleFinalizedNotes;
    merged.fullyUnmeasuredReports += s.fullyUnmeasuredReports;
    merged.mixedReports += s.mixedReports;
    merged.incompletePopulation += s.incompletePopulation;
    mergeMap(merged.entryCounts, s.entryCounts);
    mergeMap(merged.reportCounts, s.reportCounts);
    mergeMap(merged.timingCounts, s.timingCounts);
    mergeMap(merged.nullFieldCounts, s.nullFieldCounts);
  }
  return merged;
}

// ---------------------------------------------------------------------
// GitLab discovery.
// ---------------------------------------------------------------------

async function discoverGroupProjects(client, groupPath) {
  const encoded = encodeURIComponent(groupPath);
  const all = await restPaginated(client, `/groups/${encoded}/projects`, { include_subgroups: true });
  return all
    .filter((p) => typeof p.path_with_namespace === 'string' && !DELETION_SCHEDULED_RE.test(p.path_with_namespace))
    .map((p) => p.path_with_namespace);
}

async function listTasks(client, project) {
  return restPaginated(client, `/projects/${encodeURIComponent(project)}/issues`, { issue_type: 'task', state: 'all' });
}

async function measureProject({ client, project, taskFilter }) {
  const tasks = await listTasks(client, project);
  const filtered = taskFilter && taskFilter.length ? tasks.filter((t) => taskFilter.includes(t.iid)) : tasks;
  const results = [];
  const errors = [];
  for (const t of filtered) {
    try {
      results.push(await measureTask({ client, project, task: t }));
    } catch (e) {
      errors.push(`task #${t.iid}: ${e.message}`);
    }
  }
  const summary = aggregateProject(results);
  return { project, tasks: results, summary, errors };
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
      case '--self-test-only':
        args.selfTestOnly = true;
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

function printProjectReport(result) {
  const s = result.summary;
  process.stdout.write(
    `PROJECT ${result.project}: tasks_seen=${s.tasksSeen} tasks_with_finalized_report=${s.tasksWithFinalizedReport} ` +
      `shadowed_tasks=${s.shadowedTasks} multiple_finalized_notes=${s.multipleFinalizedNotes}\n`,
  );
  for (const [k, v] of Object.entries(s.entryCounts)) {
    process.stdout.write(`ENTRY_CLASS project=${result.project} class=${k} count=${v}\n`);
  }
  for (const [k, v] of Object.entries(s.reportCounts)) {
    process.stdout.write(`REPORT_CLASS project=${result.project} class=${k} count=${v}\n`);
  }
  for (const [k, v] of Object.entries(s.timingCounts)) {
    process.stdout.write(`TIMING_CLASS project=${result.project} class=${k} count=${v}\n`);
  }
  for (const [k, v] of Object.entries(s.nullFieldCounts)) {
    process.stdout.write(`NULL_FIELD_CLASS project=${result.project} class=${k} count=${v}\n`);
  }
  process.stdout.write(
    `RECONCILE project=${result.project} fully_unmeasured=${s.fullyUnmeasuredReports} mixed=${s.mixedReports} ` +
      `incomplete_population=${s.incompletePopulation}\n`,
  );
}

async function runSingleProjectMode(args, client, outPath) {
  const result = await measureProject({ client, project: args.project, taskFilter: args.tasks });
  printProjectReport(result);
  const output = { project: args.project, generatedAt: new Date().toISOString(), ...result };
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');
  process.stdout.write(`WROTE: ${outPath}\n`);
  for (const e of result.errors) process.stderr.write(`NOTE: ${e}\n`);
  if (result.errors.length > 0) process.exit(1);
}

async function runGroupMode(args, client, outPath) {
  const projects = await discoverGroupProjects(client, args.group);
  const perProject = [];
  const errors = [];
  for (const project of projects) {
    let result;
    try {
      result = await measureProject({ client, project, taskFilter: undefined });
    } catch (e) {
      errors.push(`project ${project}: ${e.message}`);
      perProject.push({ project, error: e.message });
      continue;
    }
    for (const e of result.errors) errors.push(`project ${project}: ${e}`);
    perProject.push(result);
    printProjectReport(result);
  }
  const groupTotals = mergeProjectSummaries(perProject.filter((p) => p.summary).map((p) => p.summary));
  process.stdout.write(
    `GROUP_TOTAL tasks_seen=${groupTotals.tasksSeen} tasks_with_finalized_report=${groupTotals.tasksWithFinalizedReport} ` +
      `fully_unmeasured=${groupTotals.fullyUnmeasuredReports} mixed=${groupTotals.mixedReports} ` +
      `incomplete_population=${groupTotals.incompletePopulation}\n`,
  );
  const output = { group: args.group, generatedAt: new Date().toISOString(), projectsDiscovered: projects.length, perProject, groupTotals, errors };
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2) + '\n', 'utf8');
  process.stdout.write(`WROTE: ${outPath}\n`);
  for (const e of errors) process.stderr.write(`NOTE: ${e}\n`);
  if (errors.length > 0) process.exit(1);
}

// ---------------------------------------------------------------------
// SELF-TEST — offline, no network. One seeded fixture per class this file's
// own header names, proving the checker actually NAMES the defect rather
// than reporting "all clean" unproven. See this file's own header,
// "SELF-TEST FIRST".
// ---------------------------------------------------------------------

function buildNoteBody(reportObj) {
  return '```json\n' + JSON.stringify(reportObj) + '\n```';
}

const SELF_TEST_CASES = [
  // --- dispatch-entry level ---
  {
    name: 'classifyDispatchEntry: complete split -> entry-complete',
    actual: () =>
      classifyDispatchEntry({ input: 1, output: 2, cache_read: 3, cache_write: 4, cache_write_1h: 1, tokens: 10 }, null).cls,
    expected: 'entry-complete',
  },
  {
    name: 'classifyDispatchEntry: all-null, no reason -> entry-unmeasured-no-reason',
    actual: () =>
      classifyDispatchEntry({ input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null }, null)
        .cls,
    expected: 'entry-unmeasured-no-reason',
  },
  {
    name: 'classifyDispatchEntry: all-null, reason recorded -> entry-unmeasured-with-reason',
    actual: () =>
      classifyDispatchEntry(
        { input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null },
        'transcript rotated away',
      ).cls,
    expected: 'entry-unmeasured-with-reason',
  },
  {
    name: 'classifyDispatchEntry: legacy scalar tokens only -> entry-legacy-scalar-no-split',
    actual: () =>
      classifyDispatchEntry({ input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: 500 }, null)
        .cls,
    expected: 'entry-legacy-scalar-no-split',
  },
  {
    name: 'classifyDispatchEntry: genuinely partial split -> entry-partial-other',
    actual: () =>
      classifyDispatchEntry({ input: 5, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null }, null)
        .cls,
    expected: 'entry-partial-other',
  },
  // --- Task #552: provenance ("was this a real measurement or a computed
  // fill?") — entry-averaged / entry-legacy-scalar-averaged must NEVER be
  // indistinguishable from entry-complete, the Task #508 gap this closes.
  {
    name: 'classifyDispatchEntry: complete split + provenance="averaged" -> entry-averaged, never entry-complete',
    actual: () =>
      classifyDispatchEntry({ input: 1, output: 2, cache_read: 3, cache_write: 4, cache_write_1h: 1, tokens: 10 }, null, 'averaged').cls,
    expected: 'entry-averaged',
  },
  {
    name: 'classifyDispatchEntry: complete split + provenance="legacy-scalar-averaged" -> entry-legacy-scalar-averaged',
    actual: () =>
      classifyDispatchEntry({ input: 1, output: 2, cache_read: 3, cache_write: 4, cache_write_1h: 1, tokens: 10 }, null, 'legacy-scalar-averaged')
        .cls,
    expected: 'entry-legacy-scalar-averaged',
  },
  {
    name: 'classifyDispatchEntry: complete split + no provenance -> plain entry-complete (unaffected default)',
    actual: () =>
      classifyDispatchEntry({ input: 1, output: 2, cache_read: 3, cache_write: 4, cache_write_1h: 1, tokens: 10 }, null, undefined).cls,
    expected: 'entry-complete',
  },
  // --- report level ---
  {
    name: 'classifyDispatchesForReport: all entries complete -> report-clean',
    actual: () =>
      classifyDispatchesForReport({
        dispatches: [{ input: 1, output: 1, cache_read: 1, cache_write: 1, cache_write_1h: 0, tokens: 4 }],
      }).reportCls,
    expected: 'report-clean',
  },
  {
    // Task #552: a report whose ONLY entry is a computed average (a real
    // report_finalize-shaped corrections[] marker) must NEVER read as
    // plain report-clean — the exact Task #508 gap (106 such reports read
    // as fully measured with nothing distinguishing them).
    name: 'classifyDispatchesForReport: single entry, fully covered by a COMPUTED AVERAGE -> report-clean-with-averages, never report-clean',
    actual: () =>
      classifyDispatchesForReport({
        dispatches: [{ seq: 1, input: 100, output: 200, cache_read: 300, cache_write: 400, cache_write_1h: 100, tokens: 1000 }],
        corrections: [
          {
            at: 'x',
            reason: 'seq 1 (role="coder", kind="initial"): COMPUTED AVERAGE, NOT A MEASUREMENT -- mean of 5 measured entries...',
            fields: { 'dispatches[1].input': { from: null, to: 100 } },
          },
        ],
      }).reportCls,
    expected: 'report-clean-with-averages',
  },
  {
    name: 'classifyDispatchesForReport: one real + one legacy-scalar-ratio-split entry -> report-clean-with-averages',
    actual: () =>
      classifyDispatchesForReport({
        dispatches: [
          { seq: 1, input: 1, output: 1, cache_read: 1, cache_write: 1, cache_write_1h: 0, tokens: 4 },
          { seq: 2, input: 50, output: 50, cache_read: 50, cache_write: 50, cache_write_1h: 0, tokens: 200 },
        ],
        corrections: [
          {
            at: 'x',
            reason: 'seq 2 (role="coder", kind="initial"): LEGACY-SCALAR RATIO SPLIT, NOT A MEASUREMENT -- known total 200 preserved exactly...',
            fields: { 'dispatches[2].input': { from: null, to: 50 } },
          },
        ],
      }).reportCls,
    expected: 'report-clean-with-averages',
  },
  {
    name: 'classifyDispatchesForReport: one COMPUTED AVERAGE + one still-genuinely-unmeasured entry -> report-mixed (never report-clean-with-averages)',
    actual: () =>
      classifyDispatchesForReport({
        dispatches: [
          { seq: 1, input: 100, output: 200, cache_read: 300, cache_write: 400, cache_write_1h: 100, tokens: 1000 },
          { seq: 2, input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null },
        ],
        corrections: [
          {
            at: 'x',
            reason: 'seq 1 (role="coder", kind="initial"): COMPUTED AVERAGE, NOT A MEASUREMENT -- mean of 5 measured entries...',
            fields: { 'dispatches[1].input': { from: null, to: 100 } },
          },
        ],
      }).reportCls,
    expected: 'report-mixed',
  },
  {
    name: 'classifyDispatchesForReport: every entry unmeasured -> report-fully-unmeasured',
    actual: () =>
      classifyDispatchesForReport({
        dispatches: [
          { input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null },
          { input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null },
        ],
      }).reportCls,
    expected: 'report-fully-unmeasured',
  },
  {
    name: 'classifyDispatchesForReport: one measured, one not -> report-mixed',
    actual: () =>
      classifyDispatchesForReport({
        dispatches: [
          { input: 1, output: 1, cache_read: 1, cache_write: 1, cache_write_1h: 0, tokens: 3 },
          { input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null },
        ],
      }).reportCls,
    expected: 'report-mixed',
  },
  {
    name: 'classifyDispatchesForReport: zero dispatches, real diff -> report-zero-dispatches-real-diff',
    actual: () => classifyDispatchesForReport({ dispatches: [], code: { commits: 3 } }).reportCls,
    expected: 'report-zero-dispatches-real-diff',
  },
  {
    name: 'classifyDispatchesForReport: zero dispatches, real diff, well-formed dispatchesUnavailable -> report-zero-dispatches-real-diff-explained',
    actual: () =>
      classifyDispatchesForReport({
        dispatches: [],
        code: { commits: 3 },
        dispatchesUnavailable: { reason: 'dispatch-interrupted-unreadable' },
      }).reportCls,
    expected: 'report-zero-dispatches-real-diff-explained',
  },
  {
    name: 'classifyDispatchesForReport: zero dispatches, real diff, MALFORMED dispatchesUnavailable -> still report-zero-dispatches-real-diff',
    actual: () =>
      classifyDispatchesForReport({
        dispatches: [],
        code: { commits: 3 },
        dispatchesUnavailable: { reason: 'not-a-real-reason' },
      }).reportCls,
    expected: 'report-zero-dispatches-real-diff',
  },
  {
    // Task #544's own fourth closed-set value (a transcript that survives
    // but was never attributed to this Task) reads as "explained" the same
    // way the other three do — this class never special-cases individual
    // reason strings, it only ever asks isKnownTokenSplitUnmeasurableReason.
    name: 'classifyDispatchesForReport: zero dispatches, real diff, well-formed dispatchesUnavailable (attribution-unresolvable) -> report-zero-dispatches-real-diff-explained',
    actual: () =>
      classifyDispatchesForReport({
        dispatches: [],
        code: { commits: 3 },
        dispatchesUnavailable: { reason: 'attribution-unresolvable' },
      }).reportCls,
    expected: 'report-zero-dispatches-real-diff-explained',
  },
  {
    name: 'classifyDispatchesForReport: zero dispatches, no diff -> report-zero-dispatches-legitimate',
    actual: () => classifyDispatchesForReport({ dispatches: [], code: { commits: 0 } }).reportCls,
    expected: 'report-zero-dispatches-legitimate',
  },
  // --- timing ---
  {
    name: 'classifyTiming: null -> timing-null',
    actual: () => classifyTiming(null).cls,
    expected: 'timing-null',
  },
  {
    name: 'classifyTiming: object missing "closed" -> timing-missing-subkey',
    actual: () => classifyTiming({ created: '2026-01-01T00:00:00Z' }).cls,
    expected: 'timing-missing-subkey',
  },
  {
    name: 'classifyTiming: every sub-key present -> no gap (cls null)',
    actual: () =>
      classifyTiming({ created: 'x', closed: 'y', stage_seconds: {}, awaiting_answer: { parks: 0, seconds: 0 } }).cls,
    expected: null,
  },
  // --- mined-field null checks ---
  { name: 'classifyNullMinedField: route null -> route-null', actual: () => classifyNullMinedField('route', null).cls, expected: 'route-null' },
  { name: 'classifyNullMinedField: pipelines null -> pipelines-null', actual: () => classifyNullMinedField('pipelines', null).cls, expected: 'pipelines-null' },
  { name: 'classifyNullMinedField: code null -> code-null', actual: () => classifyNullMinedField('code', null).cls, expected: 'code-null' },
  { name: 'classifyNullMinedField: real value -> no gap (cls null)', actual: () => classifyNullMinedField('code', { commits: 1 }).cls, expected: null },
  // --- shadowed-note enumeration ---
  {
    name: 'enumerateReportNotes: two finalized + one draft -> finalized.length === 2, allMatches.length === 3',
    actual: () => {
      const notes = [
        { id: 1, created_at: '2026-01-01T00:00:00Z', body: buildNoteBody({ schema: 'kekrop-task-report/1', draft: false, dispatches: [] }) },
        { id: 2, created_at: '2026-01-02T00:00:00Z', body: buildNoteBody({ schema: 'kekrop-task-report/1', draft: true, dispatches: [] }) },
        { id: 3, created_at: '2026-01-03T00:00:00Z', body: buildNoteBody({ schema: 'kekrop-task-report/1', draft: false, dispatches: [] }) },
      ];
      const { allMatches, finalized } = enumerateReportNotes(notes);
      return `${allMatches.length},${finalized.length}`;
    },
    expected: '3,2',
  },
  {
    name: 'measureTaskFromNotes: a Task with two finalized notes is reported shadowed',
    actual: () => {
      const notes = [
        { id: 1, created_at: '2026-01-01T00:00:00Z', body: buildNoteBody({ schema: 'kekrop-task-report/1', draft: false, dispatches: [] }) },
        { id: 2, created_at: '2026-01-02T00:00:00Z', body: buildNoteBody({ schema: 'kekrop-task-report/1', draft: false, dispatches: [] }) },
      ];
      return measureTaskFromNotes(999, 'closed', notes).shadowed;
    },
    expected: true,
  },
  {
    name: 'measureTaskFromNotes: exactly one finalized note is NOT reported shadowed',
    actual: () => {
      const notes = [{ id: 1, created_at: '2026-01-01T00:00:00Z', body: buildNoteBody({ schema: 'kekrop-task-report/1', draft: false, dispatches: [] }) }];
      return measureTaskFromNotes(1000, 'closed', notes).shadowed;
    },
    expected: false,
  },
  {
    // Regression case for a real defect found live on this project's own
    // open Tasks #539/#542/#543 (see measureTaskFromNotes's own header
    // comment): a Task with exactly ONE note, itself still a draft, is the
    // ordinary in-progress shape — not shadowing.
    name: 'measureTaskFromNotes: exactly one OPEN DRAFT note (zero finalized) is NOT reported shadowed',
    actual: () => {
      const notes = [{ id: 1, created_at: '2026-01-01T00:00:00Z', body: buildNoteBody({ schema: 'kekrop-task-report/1', draft: true, dispatches: [] }) }];
      return measureTaskFromNotes(1001, 'opened', notes).shadowed;
    },
    expected: false,
  },
  // --- aggregation (the reconciliation figure itself) ---
  {
    name: 'aggregateProject: two fully-unmeasured reports + one mixed -> incompletePopulation === 3',
    actual: () => {
      const allNull = { input: null, output: null, cache_read: null, cache_write: null, cache_write_1h: null, tokens: null };
      const measured = { input: 1, output: 1, cache_read: 1, cache_write: 1, cache_write_1h: 0, tokens: 3 };
      const taskResults = [
        measureTaskFromNotes(1, 'closed', [{ id: 1, created_at: 'a', body: buildNoteBody({ schema: 'kekrop-task-report/1', draft: false, dispatches: [allNull] }) }]),
        measureTaskFromNotes(2, 'closed', [{ id: 2, created_at: 'a', body: buildNoteBody({ schema: 'kekrop-task-report/1', draft: false, dispatches: [allNull, allNull] }) }]),
        measureTaskFromNotes(3, 'closed', [{ id: 3, created_at: 'a', body: buildNoteBody({ schema: 'kekrop-task-report/1', draft: false, dispatches: [allNull, measured] }) }]),
        measureTaskFromNotes(4, 'closed', [{ id: 4, created_at: 'a', body: buildNoteBody({ schema: 'kekrop-task-report/1', draft: false, dispatches: [measured] }) }]),
      ];
      const s = aggregateProject(taskResults);
      return `${s.fullyUnmeasuredReports},${s.mixedReports},${s.incompletePopulation}`;
    },
    expected: '2,1,3',
  },
];

function runSelfTest() {
  let failCount = 0;
  const failures = [];
  for (const c of SELF_TEST_CASES) {
    let got;
    try {
      got = c.actual();
    } catch (e) {
      failCount += 1;
      failures.push(`FAIL [${c.name}]: threw ${e && e.message ? e.message : e}`);
      continue;
    }
    const gotStr = JSON.stringify(got);
    const expectStr = JSON.stringify(c.expected);
    if (gotStr !== expectStr) {
      failCount += 1;
      failures.push(`FAIL [${c.name}]: expected ${expectStr}, got ${gotStr}`);
    }
  }
  if (failCount > 0) {
    process.stderr.write(failures.join('\n') + '\n');
    process.stderr.write(`FAILED: ${failCount}/${SELF_TEST_CASES.length} self-test case(s) did not match.\n`);
    process.exitCode = 1;
    return false;
  }
  process.stdout.write(
    `OK: self-test passed (${SELF_TEST_CASES.length} cases) — every class this file's own header names was seeded ` +
      'against a fixture and the checker named it correctly before this script is run against any live project.\n',
  );
  return true;
}

// ---------------------------------------------------------------------
// main
// ---------------------------------------------------------------------

async function main() {
  const args = parseArgs(process.argv.slice(2));

  if (args.selfTestOnly) {
    if (args.host || args.project || args.group) {
      process.stderr.write('ERROR: --self-test-only takes no --host/--project/--group\n');
      usage();
    }
    const ok = runSelfTest();
    process.exit(ok ? 0 : 1);
    return;
  }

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

  if (args.group) {
    await runGroupMode(args, client, outPath);
  } else {
    await runSingleProjectMode(args, client, outPath);
  }
}

if (require.main === module) {
  main().catch((e) => {
    process.stderr.write(`ERROR: ${e && e.stack ? e.stack : e}\n`);
    process.exit(1);
  });
} else {
  // Reachable for testing without any network call.
  module.exports = {
    classifyDispatchEntry,
    classifyDispatchesForReport,
    classifyTiming,
    classifyNullMinedField,
    enumerateReportNotes,
    measureTaskFromNotes,
    aggregateProject,
    mergeProjectSummaries,
    runSelfTest,
    SELF_TEST_CASES,
  };
}
