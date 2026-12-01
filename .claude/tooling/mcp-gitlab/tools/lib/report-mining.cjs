// VENDORED from agent-core@v2.42.1 — do not edit here; open a task in agent-core
/*
 * tools/lib/report-mining.cjs — `report_finalize`'s own in-process mining of
 * the GitLab-side fields (`route`/`timing`/`review`/`qa`/`pipelines`/`code`),
 * Task #477. Withdraws the former "`report_finalize`
 * validates the mined fields ... it does not repair or coerce what it is
 * given" principle for exactly these six fields (it held while
 * the mining lived outside the tool; "outside" turned out to mean the
 * agent's own memory, which made the principle the cause of the very
 * defect it was meant to prevent).
 *
 * EVERY INPUT ALREADY FLOWS THROUGH THIS SERVER'S OWN, EXISTING PLUMBING —
 * no new credential path, no shell-out, no second channel (Task #477's own
 * Scope line):
 *   - `mineRoute`/`mineTiming` read the SAME `resource_label_events` feed
 *     `tools/label-events.cjs` exposes (`restPaginated` against
 *     `/issues/:iid/resource_label_events` — the identical endpoint, the
 *     identical pagination-safe helper `gitlab.cjs` already owns).
 *   - `mineReportFields` also reads the Task's own REST issue resource
 *     (`GET /issues/:iid` — the SAME endpoint `tools/item-unblock.cjs`'s
 *     `fetchIssueState()` and `tools/work-items.cjs`'s own
 *     `checkInternalDependsOnState()` already read `state` off) for its
 *     `state`/`closed_at`, to resolve `timing.closed` (Task #478 — see this
 *     file's own "WHAT THIS MODULE DELIBERATELY DOES NOT MINE" section,
 *     below, for why that field was left out of #477's own scope and how
 *     #478 fills it in).
 *   - `mineReviewQaRounds` reads the SAME MR discussions feed
 *     `tools/mr-thread-list.cjs`/`tools/mr-discussions.cjs` read
 *     (`restPaginated` against `/merge_requests/:iid/discussions`), and
 *     classifies each thread with `tooling/mine-severity.cjs`'s own
 *     `classify()` — required directly, never a second copy of its TAG_RE,
 *     never a subprocess (that file's own header records why `main()` is
 *     guarded behind `require.main === module` for exactly this reuse).
 *   - `minePipelines` reads the SAME `/pipelines` list
 *     `tools/pipeline-list.cjs` reads (filtered by `ref`), then reads each
 *     pipeline's own duration the SAME way `tools/pipeline-get.cjs` does
 *     (`GET /pipelines/:id` — the list endpoint carries no `duration` field,
 *     only the single-resource one does).
 *   - `mineCode` reads a `{commits, diffs}` shape it does not care the
 *     provenance of — `tools/branch-compare.cjs`'s own `/repository/
 *     compare` endpoint for the mr-less path, or (Task #526, MR-backed path
 *     only) `GET /merge_requests/:iid/diffs` + `GET /merge_requests/:iid/
 *     commits` combined, see below. Neither call reuses `branch-compare.
 *     cjs`'s own handler: that tool's own header records that dropping
 *     `diffs[].diff` (the raw unified-diff text) was a deliberate, scoped-out
 *     choice for ITS OWN Task (#257) — "mining that text is Out of scope for
 *     THIS Task" — not a claim that the text is unavailable; this module
 *     keeps the one extra field that tool discards, to mechanically count
 *     added/removed lines (see `countDiffLines` below). Task #487: when an
 *     MR exists, the diff was mined against the MR's OWN `diff_refs.
 *     base_sha`/`head_sha` — immutable commit SHAs already recorded on the
 *     MR — never the Task's branch name, which the merge gate deletes on an
 *     ordinary merge; Task #526 replaced THAT `/repository/compare` call
 *     with the two MR-scoped endpoints above, for the reason below. Task
 *     #524: each `diffs[]` entry also carries its own `collapsed`/
 *     `too_large` booleans, GitLab's real per-file signal for "this entry
 *     is genuine but its body was omitted server-side" — measured directly
 *     against the range that reproduced the defect this module used to
 *     have (see `diffBodyOmitted`/`mineCode` below), never assumed from
 *     what the endpoint "should" send. Task #526: `/repository/compare`
 *     turned out to omit that same body for a large fraction of real diffs
 *     (359/405 measured on this project alone, per #525's own re-scan) —
 *     `diffBodyOmitted` correctly NAMED that gap, but could never close it,
 *     because the endpoint itself withholds the content; the MR-backed path
 *     below no longer calls it at all. See the call site inside
 *     `mineReportFields` below for the full decision record.
 *
 * PURE MINING FUNCTIONS TAKE ALREADY-FETCHED, RAW GITLAB-SHAPED DATA — never
 * a client, never `await` — so a table-driven oracle
 * (`tests/mcp-gitlab-report-mining.test.sh`) can feed them fixture JSON
 * directly, without a fake HTTP server. `mineReportFields` is the one async
 * function here, a thin orchestrator that fetches via the given `client`/
 * `restPaginated` (both accepted as plain parameters, never required
 * afresh inside this function) and calls the pure functions above — that
 * same oracle exercises it too, but only with a hand-built FAKE `client`/
 * `restPaginated` (never a real HTTP server, never a live GitLab call): the
 * diff_refs-based `code` mining and its refuse-on-unreadable-diff path below
 * (Task #487) are exactly the kind of control-flow a fixture-fed pure
 * function cannot prove on its own, since it lives in the fetching itself,
 * not in what is done with the result.
 *
 * WHAT THIS MODULE DELIBERATELY DOES NOT MINE, AND WHY — every one of these
 * is a schema-optional sub-field (`tools/lib/report-schema.cjs`'s own
 * validators treat every mined sub-key as optional; only an explicit `null`
 * is refused, never an absent key), so omitting it is a valid, honest
 * report, never a guessed one:
 *   - `code.tests_added` — no portable definition of "test method" exists
 *     for a shell/CommonJS project whose own test files (`tests/*.test.sh`)
 *     are single hand-rolled scripts, not suites of discrete methods.
 *     Inventing a heuristic here would be exactly the guessed fact
 *     `AGENTS.md` Part 1 §3 forbids. Since Task #702 a project that DOES
 *     have a rule declares it in its config (`testsAdded`, see
 *     `tools/lib/close-config.cjs`) and `report_finalize` hands `mineReportFields`
 *     the resulting counter as `opts.deriveTestsAdded` — the rule is the
 *     project's, never this module's; with none declared the field stays
 *     unmined here exactly as before.
 *   - `review.rounds[].rejected` / `qa.rounds[].bugs` / `qa.rounds[].red_tests`
 *     — nowhere in the report schema, or this repository's
 *     own history is there a mechanical definition of what makes a thread
 *     "rejected", or what distinguishes a QA "bug" from a plain thread, or
 *     what a "red test" is at the GitLab-data level. `round`/`threads`/
 *     `by_severity` ARE mechanically defined (severity thread-tag
 *     conventions) and
 *     are mined; these three are not, and are left absent.
 *   - `review.cap`/`qa.cap` — this project's rework-cap policy constant is
 *     not a GitLab-side fact this server can read from the tracker. Since
 *     Task #702 it is the `reworkCap` key of the project's own config file
 *     (default 3), applied by `report-finalize.cjs` via
 *     `tools/lib/close-config.cjs` — see that file's own comment on the
 *     merge.
 *
 * `timing.closed` AND A STILL-OPEN STATUS SEGMENT ARE NOW BOTH MINED —
 * Task #478, withdrawing the two bullets that used to stand here (see git
 * history on this file for their original text). At the moment
 * `report_finalize` runs, the Task is USUALLY still open (the close procedure
 * finalizes the report one step before `item_close` actually closes the
 * Task) — there is genuinely no "closed" fact
 * to READ yet in that ordinary case. Leaving the field absent forever
 * because of that was the wrong trade: `mineReportFields` below now reads
 * the Task item's own REST `state`/`closed_at` (`GET /projects/:id/
 * issues/:iid`) and resolves ONE closing instant — the item's own
 * `closed_at` when it is ALREADY closed at this moment (report_finalize
 * running after item_close — a repair/correction context, or any consumer
 * whose own close procedure orders the two steps the other way), otherwise
 * this call's own clock, `new Date().toISOString()`. The two differ only by
 * the few seconds between `report_finalize` and `item_close` — an
 * accuracy trade explicitly accepted over leaving the field permanently
 * unknowable (the `closed` field on this
 * project's own pre-#478 reports was likewise filled in by hand). The IDENTICAL
 * instant also closes the Task's own CURRENTLY ACTIVE status segment
 * (`mineTiming`'s own `closedAt` parameter, below) — the same "not yet
 * knowable" reasoning applied to both fields for the same underlying cause,
 * so #478 mines both together rather than leaving one still guessed-absent
 * beside the other. `mineTiming` stays callable with no second argument at
 * all (every existing caller/oracle keeps working unchanged): omit
 * `closedAt` and both fields stay exactly as absent as they were before
 * this Task.
 */

'use strict';

const { classify } = require('../../../mine-severity.cjs');
const { GitlabRequestError } = require('../../gitlab.cjs');
const { isGuessedBoundEntry } = require('./report-schema.cjs');
const { readMrChangedDiffsDetailed } = require('./mr-support.cjs');
const { readCompareChangedPaths, ChangedPathsError } = require('./repo-tree.cjs');

const STATUS_PREFIX = 'status::';
const AWAITING_ANSWER = 'awaiting-answer';
const MR_PIPELINE_SOURCE = 'merge_request_event';

// ---------------------------------------------------------------------------
// route / timing — mined from the raw resource_label_events feed
// (`tools/label-events.cjs`'s own endpoint: GET .../resource_label_events).
// `events` here is that RAW GitLab shape: [{action, label: {name}, created_at}].
// ---------------------------------------------------------------------------

function isStatusEvent(e) {
  return !!(e && e.action && e.label && typeof e.label.name === 'string' && e.label.name.startsWith(STATUS_PREFIX));
}

function statusName(e) {
  return e.label.name.slice(STATUS_PREFIX.length);
}

function sortedByTime(events) {
  return [...events].sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
}

/**
 * The sequence of status:: names the Task was moved INTO, in chronological
 * order, repeats included (a rework loop visiting "impl"/"review" twice
 * shows up as two entries each) — every `action: "add"` event on a
 * `status::*` label. `null` when the feed carries no status:: event at all
 * (nothing to report, never an empty array standing in for "unknown").
 */
function mineRoute(events) {
  const list = Array.isArray(events) ? events : [];
  const adds = sortedByTime(list).filter((e) => isStatusEvent(e) && e.action === 'add');
  if (adds.length === 0) return null;
  return adds.map(statusName);
}

/**
 * Builds the closed (start+end both known) status segments from the raw
 * event feed: pairs each `status::X` `add` with the NEXT `remove` of that
 * same label name (a rework loop's second `status::impl` visit pairs with
 * ITS OWN later removal, never the first visit's). A segment with no
 * matching `remove` yet (the Task's currently active status) is returned
 * with `end: null` — its caller decides what, if anything, to do with an
 * open segment; this function never guesses one shut.
 */
function buildStatusSegments(events) {
  const list = Array.isArray(events) ? events : [];
  const sorted = sortedByTime(list).filter(isStatusEvent);
  const segments = [];
  for (const e of sorted) {
    const name = statusName(e);
    if (e.action === 'add') {
      segments.push({ name, start: e.created_at, end: null });
    } else if (e.action === 'remove') {
      // Pairs with the OLDEST still-open segment of the same name (FIFO) —
      // events are walked in chronological order, so the oldest open
      // segment is always the one this `remove` actually closes; a rework
      // loop's later `add` of the same name opens its own, separate
      // segment that this `remove` cannot reach yet.
      const seg = segments.find((s) => s.name === name && s.end === null);
      if (seg) seg.end = e.created_at;
    }
  }
  return segments;
}

function elapsedSeconds(startIso, endIso) {
  return Math.round((new Date(endIso).getTime() - new Date(startIso).getTime()) / 1000);
}

/**
 * `{created, stage_seconds, awaiting_answer}`, plus `closed` when `closedAt`
 * is given (Task #478). `created` is the earliest event's own timestamp
 * (every item's initial label set, including its entry status::, is written
 * in one atomic create call, so the earliest label event IS the item's own
 * creation instant). `null` when `events` is empty (nothing to mine at all).
 *
 * `closedAt` (optional, Task #478) is an ALREADY-RESOLVED ISO timestamp the
 * caller (`mineReportFields` below) computed — this function stays pure and
 * never reads a clock itself. When given: `timing.closed` is set to it, AND
 * any segment still open at mining time (`seg.end === null` — ordinarily the
 * Task's own currently-active status, occasionally a still-open
 * `awaiting-answer` park) is treated as ending at `closedAt` for
 * `stage_seconds`/`awaiting_answer.seconds` purposes — the identical instant
 * closing both, per this file's own header. Omitted (`undefined`/`null`,
 * the default): every existing caller's behavior is UNCHANGED — `closed` is
 * left absent and a still-open segment contributes nothing, never a guessed
 * elapsed-so-far figure.
 */
function mineTiming(events, closedAt) {
  const list = Array.isArray(events) ? events : [];
  if (list.length === 0) return null;
  const sorted = sortedByTime(list);
  const created = sorted[0].created_at;

  const segments = buildStatusSegments(list);
  const resolvedEnd = (seg) => (seg.end === null ? closedAt || null : seg.end);

  const stageSeconds = {};
  for (const seg of segments) {
    const end = resolvedEnd(seg);
    if (end === null) continue; // still-open segment, no closedAt supplied — never guessed
    stageSeconds[seg.name] = (stageSeconds[seg.name] || 0) + elapsedSeconds(seg.start, end);
  }

  const aaSegments = segments.filter((s) => s.name === AWAITING_ANSWER);
  const parks = aaSegments.length;
  const seconds = aaSegments.reduce((sum, s) => {
    const end = resolvedEnd(s);
    return end === null ? sum : sum + elapsedSeconds(s.start, end);
  }, 0);

  // Key order matches the schema's own TIMING_KEYS sequence
  // (created/closed/stage_seconds/awaiting_answer, tools/lib/report-schema.cjs)
  // rather than appending `closed` last — cosmetic for a JSON consumer, but
  // it keeps a table-driven oracle's own JSON.stringify-based comparison
  // stable regardless of insertion order.
  const result = { created };
  if (closedAt) result.closed = closedAt;
  result.stage_seconds = stageSeconds;
  result.awaiting_answer = { parks, seconds };
  return result;
}

// ---------------------------------------------------------------------------
// review / qa rounds — mined from the raw MR discussions feed
// (GET .../merge_requests/:iid/discussions, the same endpoint
// tools/mr-thread-list.cjs and tools/mr-discussions.cjs both read) bucketed
// against this report's own already-recorded `dispatches[]` windows.
// ---------------------------------------------------------------------------

/**
 * One round per LIVE `dispatches[]` entry of the given `role`, in the order
 * they were dispatched — the report contract's "one round per dispatch
 * window, never a total", and its own carve-out: a window that is a
 * GUESSED bound (`tools/lib/report-schema.cjs`'s own `isGuessedBoundEntry`
 * — the current `finalizeUpperBound: true` shape, or the legacy
 * `autoClosed: true` + `ended === started` shape predating it) produces no
 * `review.rounds`/`qa.rounds` element at all. Agent-core Task #558 rework
 * r1 (Reviewer-caught): this filter now calls that ONE shared predicate
 * rather than re-deriving the check inline — the original fix keyed
 * exclusion off `finalizeUpperBound` alone, which silently STOPPED
 * excluding the legacy shape, reinterpreting an already-finalized report's
 * stored history. A round `autoCloseOpenWindowsForNewRound` closed because
 * the NEXT round opened is a REAL dispatch that genuinely ran (its own
 * `ended` is a real measurement: the next round's own start), and
 * undercounting it here would be exactly the "mining badly" the
 * maintainer's own yardstick warns against — `isGuessedBoundEntry` returns
 * `false` for that shape, so it is never excluded; only a genuinely guessed
 * window is. A thread is bucketed into
 * whichever round's `[started, ended]` window contains its FIRST note's own
 * `created_at` (mine-severity.cjs's own convention: the first note is the
 * one carrying the severity tag). A thread whose first note falls outside
 * every window of this role (e.g. one created during a DIFFERENT role's
 * window) is simply not counted here — it belongs to that other role's own
 * bucketing pass instead, if any.
 *
 * Returns `null` when this role was never dispatched at all (or every
 * dispatch of it was auto-closed) — "this role's whole section does not
 * apply to this Task", a different fact from "it was dispatched and found
 * zero threads" (`rounds: []`), which report_finalize's own schema treats
 * as informative fields already do (`report.qa: null` on a project that
 * never dispatches QA at all — see this project's own already-recorded
 * reports).
 *
 * `role` also selects the returned round SHAPE, matching
 * `tools/lib/report-schema.cjs`'s own two different allowed-key lists for
 * `review.rounds[]` (`round`/`threads`/`rejected`/`by_severity`) vs.
 * `qa.rounds[]` (`round`/`bugs`/`red_tests`/`rejected`/`by_severity` —
 * NO `threads` key at all): a `role === 'qa'` round omits `threads` from
 * what it returns, even though it is computed identically internally, so a
 * qa mining result is never refused for carrying a key that schema does not
 * recognize on that side.
 */
function mineReviewQaRounds(discussions, dispatches, role) {
  const roleDispatches = (Array.isArray(dispatches) ? dispatches : []).filter(
    (d) => d && d.role === role && d.started && d.ended && !isGuessedBoundEntry(d),
  );
  if (roleDispatches.length === 0) return null;

  const windows = roleDispatches.map((d, idx) => ({
    round: idx + 1,
    startMs: new Date(d.started).getTime(),
    endMs: new Date(d.ended).getTime(),
    threads: 0,
    by_severity: { blocker: 0, critical: 0, major: 0, minor: 0 },
  }));

  const list = Array.isArray(discussions) ? discussions : [];
  for (const discussion of list) {
    const notes = Array.isArray(discussion && discussion.notes) ? discussion.notes : [];
    const first = notes[0];
    if (!first || !first.created_at) continue;
    const t = new Date(first.created_at).getTime();
    const window = windows.find((w) => t >= w.startMs && t <= w.endMs);
    if (!window) continue;
    window.threads += 1;
    const bucket = classify(first.body);
    if (bucket !== 'none') window.by_severity[bucket] += 1;
  }

  return windows.map(({ round, threads, by_severity }) =>
    role === 'qa' ? { round, by_severity } : { round, threads, by_severity },
  );
}

// ---------------------------------------------------------------------------
// pipelines — mined from the raw /pipelines list (filtered by ref) plus a
// per-id duration read, the same two endpoints tools/pipeline-list.cjs and
// tools/pipeline-get.cjs each read.
// ---------------------------------------------------------------------------

/**
 * `listEntries` is the raw array `GET /projects/:id/pipelines?ref=...`
 * returns (each carries `id`/`source`/...). `detailById` is a `Map`/plain
 * object keyed by pipeline id to that pipeline's OWN single-resource GET
 * response (carries `duration`, absent from the list endpoint). `kind` is
 * GitLab's own `source` field translated to this schema's closed
 * `branch`/`mr` enum: `source === "merge_request_event"` is the one value
 * GitLab uses for a pipeline that ran for a merge request; every other
 * source (`push`, `web`, `schedule`, `api`, ...) ran for a branch/ref
 * directly. `seconds` is omitted per-entry (never written as 0) when the
 * pipeline's own `duration` is not a number yet (e.g. still running).
 */
function minePipelines(listEntries, detailById) {
  const list = Array.isArray(listEntries) ? listEntries : [];
  const out = list.map((p) => {
    const detail = (detailById && (detailById.get ? detailById.get(p.id) : detailById[p.id])) || {};
    const entry = {
      id: p.id,
      kind: p.source === MR_PIPELINE_SOURCE ? 'mr' : 'branch',
      status: detail.status || p.status,
    };
    if (typeof detail.duration === 'number') entry.seconds = detail.duration;
    return entry;
  });
  out.sort((a, b) => a.id - b.id);
  return out;
}

// ---------------------------------------------------------------------------
// code — mined from the raw /repository/compare response (the same endpoint
// tools/branch-compare.cjs reads, kept here WITH diffs[].diff so line counts
// are reachable — see this file's own header).
// ---------------------------------------------------------------------------

/**
 * Counts added/removed lines in one unified-diff patch body, the standard
 * `diff --stat` convention: a line starting with a single `+` (never the
 * `+++ b/...` file header) counts as added, a line starting with a single
 * `-` (never the `--- a/...` file header) counts as removed. `diffText`
 * absent/empty (e.g. a binary file, or a rename with no content change)
 * contributes `{added: 0, removed: 0}`. Callers that need to tell THAT
 * genuine case apart from GitLab omitting the body of a large diff must
 * check the diff entry's own `collapsed`/`too_large` flags themselves
 * (`mineCode` below) — this function has no visibility into them, it only
 * ever sees the text it is handed.
 */
function countDiffLines(diffText) {
  if (typeof diffText !== 'string' || diffText === '') return { added: 0, removed: 0 };
  let added = 0;
  let removed = 0;
  for (const line of diffText.split('\n')) {
    if (line.startsWith('+++') || line.startsWith('---')) continue;
    if (line.startsWith('+')) added += 1;
    else if (line.startsWith('-')) removed += 1;
  }
  return { added, removed };
}

/**
 * True when GitLab itself declined to send this diff entry's own body —
 * Task #524, measured directly against the range that reproduced it
 * (`e59707f939de2d80880a444c1f7f511bb811667e ..
 * 950817371f9a1b0c7f4a8164d19da4eb3461babd`, agent-core project 3, GitLab
 * CE 19.2.0): a `GET /repository/compare` `diffs[]` entry carries its own
 * per-file `collapsed`/`too_large` booleans (NOT merely an empty `diff`
 * string — the file header's own prior claim that this endpoint "reports no
 * overflow/truncation flag of its own" was true only of the TOP-LEVEL
 * response, which carries `compare_timeout`/`compare_same_ref` and nothing
 * about any one file; each `diffs[]` element carries this signal of its
 * own, missed until now). Measured: the omitted 704-line
 * `scripts/check-merge-gate-legs.cjs` entry came back `collapsed: true,
 * too_large: false, diff: ""`; both genuinely-unchanged entries (a rename
 * with no content, a binary file — the two cases `countDiffLines`'s own doc
 * comment already named) come back `collapsed: false, too_large: false`.
 * Either flag alone is treated as omission — GitLab does not document which
 * one it sets for which size trigger, and treating only one as significant
 * would silently re-open the exact blind spot this function exists to
 * close.
 */
function diffBodyOmitted(d) {
  return !!(d && (d.collapsed === true || d.too_large === true));
}

/**
 * `{commits, files_changed, loc_added, loc_removed, modules,
 * loc_unmeasured_reason}` — never `tests_added` (see this file's own
 * header). `compareJson` is any `{commits: [...], diffs: [...]}` shape —
 * either the raw `GET /repository/compare` response body directly (the
 * mr-less path), or one assembled from `GET /merge_requests/:iid/diffs` +
 * `GET /merge_requests/:iid/commits` (Task #526, the MR-backed path — see
 * `mineReportFields` below): this function only ever reads `commits.length`
 * and `diffs[]`'s own per-entry shape, identical either way, and does not
 * care which endpoint(s) produced them. `modules` is the sorted, deduplicated
 * set of each changed file's own top-level path segment
 * (`"tooling/x.cjs"` contributes `"tooling"`; a root-level file with no `/`
 * contributes nothing — it belongs to no subdirectory "module"). Always
 * returns a shaped object, `commits: 0` and all-empty when the two refs
 * compare equal — a real, mineable fact (`report_finalize`'s own `outcome`
 * argument, a Task can ship a decision instead of a
 * diff, is validated against exactly this `code.commits === 0` case),
 * never omitted the way `review`/`qa` are when a whole role was never
 * dispatched.
 *
 * Task #1168 — two optional inputs for a source that served only part of the range: `completePaths` (the tree-diff
 * entries of the whole range) and `overflowSource` (the endpoint that served the entries in `diffs`). When
 * `completePaths` holds paths no served entry covers, `files_changed`/`modules` come from it, `loc_*` still count only the
 * served entries, and `loc_unmeasured_reason` names how many paths had no diff served; when every path is served nothing is
 * flagged, however many entries there are.
 *
 * `loc_unmeasured_reason` (Task #524) — `null` when every diff entry's body
 * was actually readable (the ordinary case, and the ONLY case before this
 * Task). Non-null names every path whose entry came back
 * `diffBodyOmitted()` — GitLab collapsed/too-large'd it server-side, the
 * entry itself is real (it still counts toward `files_changed`/`modules`)
 * but its `diff` text is empty or unreadable, so its lines are EXCLUDED
 * from `loc_added`/`loc_removed` rather than silently contributing the `0`
 * `countDiffLines("")` would otherwise produce — the exact under-count that
 * read as a small, genuine change on #523's own report and is
 * indistinguishable from one by number alone. This is the "record as
 * unmeasured with a named reason" shape (`report_finalize`'s own
 * `assertedFields`/`tokensUnavailable` precedent for an honestly-unknown
 * mined value), chosen over "recover the count another way": GitLab's own
 * per-commit `stats` (`GET /repository/commits/:sha`) does report real
 * additions/deletions, but summing it across `compareJson.commits` would
 * double-count the moment that list contains a merge commit alongside the
 * commit(s) it merged (measured on this exact range: the merge commit
 * `950817...` and the one real commit it merged both report the identical
 * `{additions: 826, deletions: 1}` — summing them would double the true
 * figure) — a second, silent miscount substituted for the first is not a
 * fix `AGENTS.md` Part 1 §3 would accept.
 */
function mineCode(compareJson) {
  const commits = Array.isArray(compareJson && compareJson.commits) ? compareJson.commits : [];
  const diffs = Array.isArray(compareJson && compareJson.diffs) ? compareJson.diffs : [];
  // Task #1168: `completePaths` (tree-diff entries, no bodies) is the complete changed-path set when the caller has one,
  // `diffs` then being only the entries GitLab served with a body; `overflowSource` names the endpoint that served them.
  // Only when completePaths holds paths no served entry covers is the served list short: files_changed/modules then come
  // from completePaths and a reason is written. When every path is served, the served list is the truth (a rename is one
  // entry there, two in the tree diff) and nothing is flagged.
  const completePaths = Array.isArray(compareJson && compareJson.completePaths) ? compareJson.completePaths : null;
  const overflowSource = (compareJson && compareJson.overflowSource) || null;
  const unserved = completePaths ? unservedPaths(completePaths, diffs) : [];
  const pathEntries = unserved.length > 0 ? completePaths : diffs;

  let locAdded = 0;
  let locRemoved = 0;
  const modules = new Set();
  const omittedPaths = [];
  for (const d of diffs) {
    if (diffBodyOmitted(d)) {
      omittedPaths.push((d && (d.new_path || d.old_path)) || '(path unknown)');
    } else {
      const stats = countDiffLines(d && d.diff);
      locAdded += stats.added;
      locRemoved += stats.removed;
    }
  }
  for (const d of pathEntries) {
    for (const p of [d && d.new_path, d && d.old_path]) {
      if (typeof p === 'string' && p.includes('/')) modules.add(p.split('/')[0]);
    }
  }

  const reasons = [];
  if (unserved.length > 0) {
    reasons.push(
      `the diff overflowed GitLab's limits: ${overflowSource || 'the diff endpoint'} served ${diffs.length} entr${
        diffs.length === 1 ? 'y' : 'ies'
      } of ${completePaths.length} changed paths, so ${unserved.length} path${unserved.length === 1 ? ' had' : 's had'} no diff served. ` +
        'loc_added/loc_removed count only the served entries and undercount the real change by an unknown amount; ' +
        'files_changed/modules come from the complete tree comparison and are unaffected.',
    );
  }
  if (omittedPaths.length > 0) {
    reasons.push(
      `GitLab's own GET /repository/compare marked ${omittedPaths.length} diff entr${
        omittedPaths.length === 1 ? 'y' : 'ies'
      } collapsed/too_large (empty diff body sent, real content omitted server-side — never a genuinely ` +
        `empty change): ${omittedPaths.join(', ')}. loc_added/loc_removed exclude these files entirely and ` +
        'undercount the real change by an unknown amount; commits/files_changed/modules are unaffected.',
    );
  }

  return {
    commits: commits.length,
    files_changed: pathEntries.length,
    loc_added: locAdded,
    loc_removed: locRemoved,
    modules: Array.from(modules).sort(),
    loc_unmeasured_reason: reasons.length === 0 ? null : reasons.join(' '),
  };
}

/**
 * The entries of `completePaths` (tree-diff entries) none of whose paths appears in a served diff entry (old or new
 * path), i.e. the changed paths GitLab sent no diff for. Task #1168.
 */
function unservedPaths(completePaths, servedDiffs) {
  const served = new Set();
  for (const d of servedDiffs) {
    for (const p of [d && d.new_path, d && d.old_path]) if (typeof p === 'string' && p !== '') served.add(p);
  }
  return completePaths.filter((d) => !served.has(d && d.new_path) && !served.has(d && d.old_path));
}

// ---------------------------------------------------------------------------
// Orchestrator — the one function here that talks to GitLab. `client` is any
// object exposing `rest()` in the shape `gitlab.cjs`'s `createClient()`
// returns; `restPaginated` is `gitlab.cjs`'s own paginated-list helper,
// injected by the caller (report-finalize.cjs) rather than required here a
// second time, so a test double can supply its own.
// ---------------------------------------------------------------------------

/**
 * Fetches every raw input this module's pure functions need and returns the
 * six mined top-level fields, in the exact `fields` shape
 * `report_finalize`'s own `validateMinedFields` accepts:
 * `{route, timing, review, qa, pipelines, code}`. `opts.taskIid` is
 * required; `opts.branch`/`opts.mr`/`opts.dispatches` come from the report
 * already being finalized (never a second caller-supplied argument).
 */
async function mineReportFields(client, restPaginated, projectId, opts) {
  const taskIid = opts && opts.taskIid;
  const branch = opts && opts.branch;
  const mrIid = opts && opts.mr;
  const dispatches = (opts && opts.dispatches) || [];
  // Task #702: optional `(diffs) => number` the caller supplies when this project DECLARES a tests_added rule
  // (tools/lib/close-config.cjs); its result lands on `code.tests_added`. Absent => `tests_added` stays unmined,
  // exactly as before (the header's "does not mine" list).
  const deriveTestsAdded = opts && typeof opts.deriveTestsAdded === 'function' ? opts.deriveTestsAdded : null;

  const labelEvents = await restPaginated(client, `/projects/${projectId}/issues/${taskIid}/resource_label_events`);
  const route = mineRoute(labelEvents);

  // Task #478 — resolves the ONE closing instant `mineTiming` needs for
  // `timing.closed` and for closing the Task's own currently-active status
  // segment (see this file's own header): the item's REAL `closed_at` when
  // GitLab already reports it `state === 'closed'`, otherwise this call's
  // own clock. `GET /projects/:id/issues/:iid` is the same REST issue
  // resource `tools/item-unblock.cjs`'s `fetchIssueState()` and
  // `tools/work-items.cjs`'s own `checkInternalDependsOnState()` already
  // read `state` off (`scripts/contract-check.cjs`'s `rest-issue` contract
  // point) — `closed_at` is the one new field this Task reads off that same
  // response.
  const issueRes = await client.rest({ method: 'GET', path: `/projects/${projectId}/issues/${taskIid}` });
  const issue = (issueRes && issueRes.json) || {};
  const closedAt =
    issue.state === 'closed' && typeof issue.closed_at === 'string' && issue.closed_at !== ''
      ? issue.closed_at
      : new Date().toISOString();
  const timing = mineTiming(labelEvents, closedAt);

  let review = null;
  let qa = null;
  if (mrIid) {
    const discussions = await restPaginated(client, `/projects/${projectId}/merge_requests/${mrIid}/discussions`);
    // mineReviewQaRounds returns the bare rounds ARRAY (or null) — the
    // schema's own review/qa shape is {cap, rounds: [...]}, an OBJECT, so
    // it is wrapped here rather than assigned directly.
    const reviewRounds = mineReviewQaRounds(discussions, dispatches, 'reviewer');
    review = reviewRounds === null ? null : { rounds: reviewRounds };
    const qaRounds = mineReviewQaRounds(discussions, dispatches, 'qa');
    qa = qaRounds === null ? null : { rounds: qaRounds };
  }

  // Full pagination (restPaginated's own default `onExhaustion: 'throw'`),
  // consistent with the label-events/discussions reads above: this list is
  // scoped to ONE Task's OWN branch (`ref: branch`), never the whole
  // project's pipeline history (tools/pipeline-list.cjs's own bounded-
  // window default exists for THAT unbounded case, which does not apply
  // here) — silently truncating a single Task's own pipeline record would
  // misrepresent its history exactly as `restPaginated`'s own header warns
  // against; a Task genuinely accumulating enough runs to exhaust the
  // default bound is itself a finding worth the loud throw naming it.
  //
  // Task #517: a Task with no branch at all (`report.branch === null` — a
  // decision-only Task, never dispatched to an execution role, agent-core
  // Task #490's own documented shape) has no ref a pipeline could ever have
  // run against. That is a genuine, computed zero — there WERE no pipelines,
  // because there was never a branch for one to run on — never an
  // unmeasured gap needing the `assertedFields` escape at finalize time.
  // `minePipelines([], ...)` already produces exactly this real empty-list
  // answer for a branch that ran zero pipelines; a branch-less Task reads
  // the identical fact without ever asking GitLab.
  let pipelines = branch ? null : minePipelines([], new Map());
  if (branch) {
    const listEntries = await restPaginated(client, `/projects/${projectId}/pipelines`, { ref: branch });
    const detailById = new Map();
    for (const p of listEntries) {
      const res = await client.rest({ method: 'GET', path: `/projects/${projectId}/pipelines/${p.id}` });
      detailById.set(p.id, res.json || {});
    }
    pipelines = minePipelines(listEntries, detailById);
  }

  // `code` needs something to diff against. Task #487 — this file's own
  // defect, measured on #486's own close: comparing by the Task's BRANCH
  // NAME breaks the moment the merge gate deletes that branch, the ORDINARY
  // case for a Task finalized after its merge, and the resulting 404 used to
  // be read as "there is no diff", writing the exact same all-zero `code`
  // shape a genuinely-empty diff produces — indistinguishable from a real
  // measurement. That is the failure this section closes for the MR-backed
  // path below; the mr-less path still needs a "from"/"to" ref pair, kept
  // exactly as #487 left it (see its own `else` branch further down).
  //
  // Task #526 — the MR-backed path no longer reads `/repository/compare` at
  // all, even against the MR's own immutable `diff_refs` SHAs #487 switched
  // it to. Both #524 (this file's own `diffBodyOmitted`/`loc_unmeasured_
  // reason`, see this file's header) and #525 (`tooling/remine-report-
  // fields.cjs`'s `--remine-code` repair pass, re-measured against 531
  // stored reports across four projects) independently confirmed that
  // `/repository/compare` collapses a real fraction of large diff entries
  // server-side (an empty `diff` body, `collapsed: true`) — a signal #524
  // taught this module to name honestly, but never one `/repository/
  // compare` can be asked to stop sending. `GET /merge_requests/:iid/diffs`
  // (paginated) + `GET /merge_requests/:iid/commits` (paginated, for the
  // commit count `/repository/compare`'s own top-level `commits[]`
  // otherwise supplies) return the SAME diff content WITHOUT collapsing it
  // — verified live on this project's own Task #4 / MR !9 by #525:
  // `/repository/compare` marked `bootstrap.sh` collapsed (empty body),
  // while `/merge_requests/9/diffs` returned its full ~23KB body,
  // `collapsed: false`. Both endpoints are fed to the SAME, unchanged
  // `mineCode` pure function (`mineCode({ commits, diffs })`) either way —
  // it will simply never see a collapsed entry from this source.
  //
  // Task #1168: the MR path does read the merge request resource again, because
  // its `changes_count` ("N+" over the instance diff limits) is the one
  // server-side signal that `/diffs` is truncated. `readMrChangedDiffsDetailed`
  // (mr-support.cjs) reads `/diffs` and, on overflow, the complete changed
  // paths from the base/head trees; `mineCode` then counts `loc_*` over the
  // served entries only and `loc_unmeasured_reason` is non-null whenever tree
  // paths had no diff served. The mr-less compare path has no such signal
  // (GitLab truncates `/repository/compare` on files, lines and bytes without
  // a flag), so its changed paths ALWAYS come from the tree diff of the merge
  // base and the branch head, and the same rule applies.
  //
  // A Task with no MR at all (`mr: null` — the outcome-without-diff case,
  // a Task that ships a decision instead of a diff)
  // has no MR-scoped diffs/commits endpoint to reach for, so it keeps the
  // ORIGINAL branch-name-based `/repository/compare`, against the project's
  // own default branch — `code.commits` is still mined as a real 0 rather
  // than left null, and GitLab's collapse behaviour there is a genuine,
  // currently unavoidable limit for that one path still, honestly named via
  // `loc_unmeasured_reason` when it fires (collapsed entries, or tree paths the
  // compare did not serve).
  //
  // Either path: a 404 is ALWAYS a genuine "the diff could not be read"
  // fact, never "there is no diff" — refused and named, a plain, specific
  // `Error`, rather than silently mined as zero: the exact masquerade
  // #486's own completeness guard exists to catch one layer up, closed here
  // instead of merely detected there. Any OTHER error (a transport failure,
  // a 5xx, a misconfigured token) is a genuine infrastructure problem, not
  // "the diff is unreadable" — it still propagates unchanged.
  //
  // Task #517: the identical "no branch, no ref to compare" reasoning as
  // `pipelines` immediately above applies here too — a branch-less Task has
  // no diff to read, which is a real, computed zero (`mineCode(null)`
  // already shapes a missing/empty compare response into honest zeros),
  // never the `code-diff-unreadable` refusal a REAL but unresolvable ref
  // produces below. This is the fix `item_close`'s own report-completeness
  // gate needed to ever finalize a decision-only Task's report at all.
  let code = branch ? null : mineCode(null);
  // No branch => no diff => the declared rule is evaluated over an empty diff (a real 0 for a pattern rule, the
  // fixed number for a fixed one).
  if (!branch && deriveTestsAdded) code.tests_added = deriveTestsAdded([]);
  if (branch) {
    if (mrIid) {
      let read;
      let commits;
      try {
        // Task #1168: the MR's own changes_count decides whether /diffs is complete; over the instance diff limits the
        // reader returns the complete path set from the trees next to the truncated served entries (no second copy of
        // the detection or the walk).
        const mrRes = await client.rest({ method: 'GET', path: `/projects/${projectId}/merge_requests/${mrIid}` });
        read = await readMrChangedDiffsDetailed({ client, projectId, mr: mrRes.json || {}, mrIid });
        commits = await restPaginated(client, `/projects/${projectId}/merge_requests/${mrIid}/commits`);
      } catch (e) {
        // Only a 404 (the MR genuinely could not be found) is "the diff is
        // unreadable"; any OTHER status is a genuine infrastructure problem
        // and still propagates unchanged, exactly as the file header states.
        if (e instanceof GitlabRequestError && e.statusCode === 404) {
          throw new Error(
            `code-diff-unreadable: GET /merge_requests/${mrIid}/diffs or /commits for Task #${taskIid} failed ` +
              '(404, not found) — refused rather than recorded as a zero diff',
          );
        }
        // The reader's ChangedPathsError means the changed-file list could not be confirmed complete: refused and named,
        // never mined as a smaller number. Token, verification and context errors propagate unchanged.
        if (e instanceof ChangedPathsError) {
          throw new Error(`code-diff-unreadable: the changed files of MR !${mrIid} for Task #${taskIid} could not be read completely: ${e.message}`);
        }
        throw e;
      }
      const completePaths = read.fromTrees === true ? read.diffs : null;
      code = mineCode({ commits, diffs: read.served, completePaths, overflowSource: `GET /merge_requests/${mrIid}/diffs` });
      if (deriveTestsAdded) {
        const unserved = completePaths ? unservedPaths(completePaths, read.served).length : 0;
        const tests = deriveTestsAdded(read.served, { incomplete: unserved > 0, servedCount: read.served.length, totalCount: completePaths ? completePaths.length : read.served.length });
        // undefined = the rule cannot be derived over an incomplete diff; the caller supplies the number.
        if (tests !== undefined) code.tests_added = tests;
      }
    } else {
      const projectRes = await client.rest({ method: 'GET', path: `/projects/${projectId}` });
      const fromRef = projectRes.json && projectRes.json.default_branch;
      if (fromRef) {
        try {
          const cmpRes = await client.rest({
            method: 'GET',
            path: `/projects/${projectId}/repository/compare`,
            query: { from: fromRef, to: branch },
          });
          const cmpDiffs = (cmpRes.json && cmpRes.json.diffs) || [];
          // Task #1168: compare has no truncation signal, so the complete paths always come from the trees; the compare
          // supplies the commits and the entries that carry a body.
          const complete = (await readCompareChangedPaths(client, projectId, fromRef, branch)).diffs;
          code = mineCode({ commits: cmpRes.json && cmpRes.json.commits, diffs: cmpDiffs, completePaths: complete, overflowSource: 'GET /repository/compare' });
          if (deriveTestsAdded) {
            const unserved = unservedPaths(complete, cmpDiffs).length;
            const tests = deriveTestsAdded(cmpDiffs, { incomplete: unserved > 0, servedCount: cmpDiffs.length, totalCount: complete.length });
            if (tests !== undefined) code.tests_added = tests;
          }
        } catch (e) {
          // Same 404-only distinction as the MR path above.
          if (e instanceof GitlabRequestError && e.statusCode === 404) {
            throw new Error(
              `code-diff-unreadable: GET /repository/compare?from=${fromRef}&to=${branch} for Task #${taskIid} ` +
                'failed (404, not found) — refused rather than recorded as a zero diff',
            );
          }
          if (e instanceof ChangedPathsError) {
            throw new Error(`code-diff-unreadable: the changed files of ${fromRef}..${branch} for Task #${taskIid} could not be read completely: ${e.message}`);
          }
          throw e;
        }
      }
    }
  }

  return { route, timing, review, qa, pipelines, code };
}

module.exports = {
  mineRoute,
  mineTiming,
  mineReviewQaRounds,
  minePipelines,
  countDiffLines,
  diffBodyOmitted,
  mineCode,
  mineReportFields,
};
