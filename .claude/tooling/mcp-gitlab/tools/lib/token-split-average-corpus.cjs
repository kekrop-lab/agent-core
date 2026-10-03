// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/token-split-average-corpus.cjs — the ONE shared definition of
 * "the measured token-split corpus a computed-average fill draws from" for
 * this project's token-split backfill family (agent-core Task #552, Issue
 * #537's own closing pass). Extracted out of `tooling/apply-token-split-
 * averages.cjs` (its original and, until this Task, only home, agent-core
 * Task #508) the same way `tools/lib/window-usability.cjs` (Task #545) and
 * `tools/lib/token-split-completeness.cjs` (Task #549/#550) were each
 * already extracted out of their own first caller — so the TWO scripts this
 * Task ships (the widened `apply-token-split-averages.cjs`, and the new
 * `tooling/apply-legacy-scalar-token-split.cjs`) can never drift apart on
 * what "the corpus" or "an average" means, the identical reason those two
 * earlier extractions exist.
 *
 * WHY A GROUP IS (project, role, kind), NOT (project, role) THE WAY TASK
 * #508's OWN FIRST VERSION OF THIS FILE DID IT (Task #552's own explicit
 * instruction: "do not inherit whatever the #508 pass happened to do").
 * `dispatches[].kind` ("initial" vs "rework") is not incidental variation —
 * an initial dispatch routinely does the first full read-and-implement pass
 * over a Task, while a rework dispatch answers one or two named review
 * threads; on this project's own measured history (`docs/residual-token-
 * split-repair-run.md`) an initial coder round and its own immediately-
 * following rework round can differ by an order of magnitude or more.
 * Blending the two into one "coder" mean, as the #508 pass did, produces a
 * number that is not a plausible measurement of EITHER shape — too small to
 * be a believable initial round, too large to be a believable rework one.
 * Grouping by (role, kind) as well as project keeps the average inside the
 * distribution it actually claims to summarize. CORPUS SCOPE STAYS
 * PROJECT-ONLY (Task #508's own defended reason, unchanged by this Task):
 * a blended, cross-project average would mix each project's own distinct
 * codebase/review shape into the others'; the corpus for a project's own
 * unmeasured entries is that SAME project's own measured history, nothing
 * wider. (The caller decides project scope by which reports it feeds into
 * `buildCorpusFromReports`/`scanProjectForCorpus` below — this module never
 * reaches across a project boundary on its own.)
 *
 * WHY A MINIMUM SAMPLE SIZE EXISTS, AND WHY IT IS 5 (Task #552's own
 * explicit instruction: "say what happens when the sample is too small to
 * carry a mean ... make the small-sample case behave deliberately rather
 * than incidentally"). Before this Task, `computeRoleAverages` (this
 * module's own `computeGroupAverages` today) had no floor at all: a
 * (role, kind) cell with exactly ONE measured entry produced a mean
 * identical to that one entry, recorded with the SAME "n=1" honesty the
 * `corrections[]` reason always carries, but with no BEHAVIOURAL
 * consequence attached to that honesty — the number was written either way,
 * "n=1" or "n=200", and only a reader who goes and greps the reason string
 * would ever notice the difference. `MIN_SAMPLE_SIZE = 5` below makes the
 * distinction load-bearing: a cell below the floor is treated exactly like
 * an EMPTY cell (see `computeGroupAverages`) — no average is written for it
 * at all, named and reported instead, never silently degraded to a
 * lower-confidence number nobody asked for. 5 is chosen, not merely picked:
 * a sample of 1-4 lets a single atypical dispatch (a Task that needed an
 * unusually long investigation, or a trivial one-line rework) swing the
 * mean by its own entire value with nothing to counterbalance it, which is
 * a worse epistemic position than the honest `dispatch-interrupted-
 * unreadable`/legacy-scalar-total-only state this backfill is meant to
 * improve on. A materially higher floor (e.g. 20) was considered and
 * rejected: several roles this project's own dispatch history uses
 * genuinely rarely (`runner`, `tech-writer`) would then NEVER clear it, on
 * ANY project, forever — defeating the backfill for exactly the population
 * that most needs it, a decision this module has no standing to make for
 * every (project, role, kind) cell at once. 5 is the smallest floor that
 * still rules out a single-entry or two-entry sample dominating its own
 * mean, without foreclosing an entire role's own average outright.
 *
 * TWO MARKERS, NEVER ONE, NEVER CONFLATED. `AVERAGE_MARKER` (Task #508's
 * own original text, unchanged) names a PLAIN computed-average fill — every
 * one of the entry's own six fields came from the group mean, nothing about
 * the entry was already known. `LEGACY_SCALAR_RATIO_MARKER` (new, Task
 * #552) names a DIFFERENT, STRICTLY BETTER shape:
 * `tooling/apply-legacy-scalar-token-split.cjs`'s own case, where the
 * entry's `tokens` grand total is a REAL MEASUREMENT already sitting in
 * `dispatches[]` (Task #550's own `isLegacyScalarOnly` shape) and only the
 * five-way BREAKDOWN beneath it is estimated, by the group's own average
 * RATIOS rather than its raw values — the known total survives exactly,
 * only its shape is estimated. Keeping these as two distinct, greppable
 * strings (not one shared "synthetic" marker with a sub-field) is what lets
 * `tooling/report-completeness-oracle.cjs` tell them apart in its own
 * classification (`entry-averaged` vs `entry-legacy-scalar-averaged`,
 * neither ever folded into plain `entry-complete`) — the condition Task
 * #552's own brief states is what keeps this whole decision reversible: "a
 * future maintainer must be able to ask which of these numbers were real
 * and get an answer." `syntheticSeqSet` below still answers the narrower
 * "was ANY kind of computed fill applied to this seq" question for the ONE
 * place that needs only that coarser fact — building the corpus itself
 * (neither an average nor a ratio-split may ever re-enter the corpus that
 * produced it, the Task #508 rework-r1 contamination fix, generalized here
 * to cover both markers instead of only the first).
 *
 * REUSE, NEVER A SECOND IMPLEMENTATION. `TOKEN_FIELDS`/`isCompleteSplit`
 * come from `tools/lib/token-split-completeness.cjs` — the same canonical
 * source `report-schema.cjs` itself uses, never re-declared here.
 * `scanProjectForCorpus` below is built on the SAME `gitlab.cjs`/
 * `notes.cjs`/`report-schema.cjs` primitives every sibling script in this
 * family already uses (`listNotes` + `findReportNote`, `restPaginated`) —
 * no second GitLab client, no hand-rolled pagination.
 */

'use strict';

const { TOKEN_FIELDS, isCompleteSplit } = require('./token-split-completeness.cjs');
const { restPaginated } = require('../../gitlab.cjs');
const { listNotes } = require('./notes.cjs');
const { findReportNote } = require('./report-schema.cjs');

// The five fields an average is actually computed over -- `tokens` is never
// averaged directly, it is always RECOMPUTED as the sum of the four
// additive components (see computeGroupAverages below), the identical rule
// Task #508's own original script established and this extraction keeps
// unchanged.
const STORED_FIELDS = ['input', 'output', 'cache_read', 'cache_write', 'cache_write_1h'];

// The four fields that actually SUM to `tokens` -- `cache_write_1h` is a
// sub-count of `cache_write` (how much of it was a 1-hour-TTL cache write),
// never a fifth addend; see splitKnownTotalByRatios's own header below for
// why it is estimated separately rather than included in the proportional
// split.
const ADDITIVE_FIELDS = ['input', 'output', 'cache_read', 'cache_write'];

// See this file's own header, "WHY A MINIMUM SAMPLE SIZE EXISTS, AND WHY IT
// IS 5" -- a deliberate floor, not a tuned constant to be adjusted for
// convenience. Changing it is a repeat of the same decision this header
// documents, not a one-line tweak.
const MIN_SAMPLE_SIZE = 5;

// The two distinct, greppable corrections[] markers -- see this file's own
// header, "TWO MARKERS, NEVER ONE, NEVER CONFLATED".
const AVERAGE_MARKER = 'COMPUTED AVERAGE, NOT A MEASUREMENT';
const LEGACY_SCALAR_RATIO_MARKER = 'LEGACY-SCALAR RATIO SPLIT, NOT A MEASUREMENT';

const DISPATCH_FIELD_PATH_RE = /^dispatches\[(\d+)\]\./;

/** Composite (role, kind) group key -- NUL-separated, so a role or kind
 * name that happens to contain the literal string used elsewhere as a
 * separator (e.g. a hyphen or colon) can never collide with another group. */
function groupKey(role, kind) {
  return `${role} ${kind}`;
}

function parseGroupKey(key) {
  const idx = key.indexOf(' ');
  return { role: key.slice(0, idx), kind: key.slice(idx + 1) };
}

/**
 * Every dispatches[] seq on `report` that a `corrections[]` entry's own
 * `reason` marks with the literal `marker` string -- the general form
 * `syntheticSeqSet` below specializes for "either marker at all".
 */
function seqSetForMarker(report, marker) {
  const seqs = new Set();
  const corrections = Array.isArray(report && report.corrections) ? report.corrections : [];
  for (const c of corrections) {
    if (typeof c.reason !== 'string' || !c.reason.includes(marker)) continue;
    for (const fieldPath of Object.keys(c.fields || {})) {
      const m = DISPATCH_FIELD_PATH_RE.exec(fieldPath);
      if (m) seqs.add(Number(m[1]));
    }
  }
  return seqs;
}

/**
 * Every dispatches[] seq on `report` carrying EITHER computed-fill marker
 * (plain average OR legacy-scalar ratio-split) -- used ONLY to keep a
 * computed fill out of the corpus that produces further computed fills (the
 * Task #508 rework-r1 contamination fix). A caller that needs to tell the
 * two shapes apart (the oracle) uses `seqSetForMarker` directly with the
 * specific marker it wants, never this function.
 */
function syntheticSeqSet(report) {
  const avg = seqSetForMarker(report, AVERAGE_MARKER);
  const ratio = seqSetForMarker(report, LEGACY_SCALAR_RATIO_MARKER);
  const out = new Set(avg);
  for (const s of ratio) out.add(s);
  return out;
}

/**
 * Folds ONE report's dispatches[] into `corpusByGroup` (mutated in place),
 * keyed by `groupKey(role, kind)` -- see this file's own header, "WHY A
 * GROUP IS (project, role, kind)". Excludes any seq `syntheticSeqSet` names
 * (a prior computed fill, of either marker) BEFORE the completeness check,
 * exactly as Task #508's own rework-r1 fix relied on.
 */
function addReportToCorpus(corpusByGroup, report) {
  const dispatches = Array.isArray(report && report.dispatches) ? report.dispatches : [];
  const synthetic = syntheticSeqSet(report);
  for (const entry of dispatches) {
    if (!entry || synthetic.has(entry.seq)) continue;
    if (!isCompleteSplit(entry)) continue;
    const key = groupKey(entry.role, entry.kind);
    if (!corpusByGroup.has(key)) corpusByGroup.set(key, []);
    corpusByGroup.get(key).push({
      input: entry.input,
      output: entry.output,
      cache_read: entry.cache_read,
      cache_write: entry.cache_write,
      cache_write_1h: entry.cache_write_1h,
    });
  }
}

/** Builds the FULL corpus (Map groupKey -> array of stored-field objects)
 * from a plain array of already-fetched report objects -- no network, no
 * client, exported so a test can feed it a fixture directly. */
function buildCorpusFromReports(reports) {
  const corpusByGroup = new Map();
  for (const report of reports) addReportToCorpus(corpusByGroup, report);
  return corpusByGroup;
}

/**
 * Computes, per (role, kind) group, the rounded mean of each STORED_FIELDS
 * value, a recomputed `tokens`, and a clamped `cache_write_1h` -- see this
 * file's own header, "METHOD" in the callers' own docs for the arithmetic
 * itself; this function's own job is applying `MIN_SAMPLE_SIZE` as a hard,
 * binary gate. Returns `{averages, smallSamples}`:
 *   - `averages`: Map groupKey -> {role, kind, n, values} for every group
 *     whose own `n >= MIN_SAMPLE_SIZE`.
 *   - `smallSamples`: Map groupKey -> {role, kind, n} for every NON-EMPTY
 *     group whose own `n < MIN_SAMPLE_SIZE` -- named and returned rather
 *     than silently dropped, so a caller can report EXACTLY why that group
 *     got no average (too small, not merely "none found").
 * A group with ZERO entries never appears in either map -- there is
 * nothing to name as "small" about a sample that does not exist at all.
 */
function computeGroupAverages(corpusByGroup) {
  const averages = new Map();
  const smallSamples = new Map();
  for (const [key, entries] of corpusByGroup.entries()) {
    const { role, kind } = parseGroupKey(key);
    const n = Array.isArray(entries) ? entries.length : 0;
    if (n === 0) continue;
    if (n < MIN_SAMPLE_SIZE) {
      smallSamples.set(key, { role, kind, n });
      continue;
    }
    const mean = {};
    for (const f of STORED_FIELDS) {
      const sum = entries.reduce((acc, e) => acc + e[f], 0);
      mean[f] = Math.round(sum / n);
    }
    if (mean.cache_write_1h > mean.cache_write) mean.cache_write_1h = mean.cache_write;
    mean.tokens = mean.input + mean.output + mean.cache_read + mean.cache_write;
    averages.set(key, { role, kind, n, values: mean });
  }
  return { averages, smallSamples };
}

/**
 * Splits a KNOWN, already-measured `total` (a legacy-scalar entry's own
 * real `tokens` value) across the four ADDITIVE_FIELDS, proportionally to
 * `avgValues`'s own ratios (a `computeGroupAverages` result's `.values`) --
 * `tooling/apply-legacy-scalar-token-split.cjs`'s own core arithmetic,
 * extracted here because it is a fact about "the averaged corpus", not
 * about that script's own CLI. The KNOWN total is preserved EXACTLY
 * (never approximated): each field's raw proportional share is floored,
 * then the leftover integer remainder (total minus the sum of the floors,
 * always a small non-negative integer strictly less than the number of
 * fields) is distributed one unit at a time to the fields with the
 * LARGEST fractional remainder first (the standard "largest remainder"
 * apportionment method) -- so `input+output+cache_read+cache_write` always
 * equals `total` exactly, never off by a rounding unit the way naive
 * per-field rounding could leave it.
 *
 * `cache_write_1h` is NOT part of that proportional split (it is a
 * sub-count of `cache_write`, never a fifth addend to `total` -- see
 * ADDITIVE_FIELDS's own header) -- it is estimated separately, as the SAME
 * ratio `avgValues.cache_write_1h / avgValues.cache_write` applied to the
 * just-computed `cache_write` share, rounded and clamped to that share
 * (never allowed to exceed it, the identical invariant a live measurement
 * already satisfies).
 *
 * Returns `null` when `avgValues`'s own four additive fields sum to zero
 * (a degenerate corpus with nothing to derive a ratio from) -- the caller
 * treats that exactly like "no average available", never like a
 * zero-token guess.
 */
function splitKnownTotalByRatios(total, avgValues) {
  const sum = ADDITIVE_FIELDS.reduce((acc, f) => acc + avgValues[f], 0);
  if (!(sum > 0)) return null;

  const raw = ADDITIVE_FIELDS.map((f) => (total * avgValues[f]) / sum);
  const floors = raw.map(Math.floor);
  const flooredTotal = floors.reduce((a, b) => a + b, 0);
  const remainder = total - flooredTotal;

  const order = ADDITIVE_FIELDS.map((f, i) => ({ i, frac: raw[i] - floors[i] })).sort((a, b) => b.frac - a.frac);
  const shares = floors.slice();
  for (let k = 0; k < remainder; k++) {
    shares[order[k % order.length].i] += 1;
  }

  const out = {};
  ADDITIVE_FIELDS.forEach((f, i) => {
    out[f] = shares[i];
  });

  let cw1h = 0;
  if (avgValues.cache_write > 0 && out.cache_write > 0) {
    cw1h = Math.round(out.cache_write * (avgValues.cache_write_1h / avgValues.cache_write));
  }
  if (cw1h > out.cache_write) cw1h = out.cache_write;
  out.cache_write_1h = cw1h;

  return out;
}

/**
 * Scans a project for every closed Task's FINALIZED report AND builds the
 * measured corpus from them in the same pass -- the network-touching half
 * `apply-token-split-averages.cjs`/`apply-legacy-scalar-token-split.cjs`
 * both need, extracted here so neither re-derives its own copy. Never
 * reaches beyond the ONE project it is given (see this file's own header,
 * "CORPUS SCOPE STAYS PROJECT-ONLY").
 */
async function scanProjectForCorpus(client, projectId) {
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

  const corpusByGroup = buildCorpusFromReports(Array.from(reportsByIid.values()).map((f) => f.report));

  return { reportsByIid, corpusByGroup, errors, tasksScanned: tasks.length };
}

module.exports = {
  TOKEN_FIELDS,
  STORED_FIELDS,
  ADDITIVE_FIELDS,
  MIN_SAMPLE_SIZE,
  AVERAGE_MARKER,
  LEGACY_SCALAR_RATIO_MARKER,
  groupKey,
  parseGroupKey,
  seqSetForMarker,
  syntheticSeqSet,
  addReportToCorpus,
  buildCorpusFromReports,
  computeGroupAverages,
  splitKnownTotalByRatios,
  scanProjectForCorpus,
};
