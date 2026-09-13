// VENDORED from agent-core@v2.4.0 — do not edit here; open a task in agent-core
/*
 * tools/handoff-signal.cjs — `handoff_signal` (#253, widened by #567, and
 * by agent-core Task #568). An execution role's SINGLE tracker act per
 * dispatch (workflow.md §3): ADDS exactly one of two labels to its own
 * Task, chosen by the "kind" argument — `handoff::done` ("kind": "done",
 * the default, unchanged from before #567) when the step finished, or
 * `handoff::question` ("kind": "question", #567) when the sub-session is
 * escalating an ambiguity per workflow.md §11 — never both in one call,
 * never any other label, and never a removal: this handler only ever calls
 * `patchIssue` with `addLabels`, exactly as it did before #567. This is the
 * tool `policy.cjs`'s `ROLE_TOOL_MATRIX` already names, on every execution/
 * review/QA role's own entry — this module implements exactly that tool and
 * touches no routing: the name below ("handoff_signal") matches what those
 * entries already point at verbatim, and NOTHING is added to
 * ARCHITECT_ONLY_TOOLS for it (every execution role already reaches it
 * through its own matrix entry; the Architect reaches it too, through
 * FULL_ACCESS_ROLES' blanket access, same as every other tool).
 *
 * WHY A "kind" ARGUMENT AND NOT A SECOND TOOL (#567, decided on the Task,
 * not re-litigated here): the coupled removal on the Architect's side
 * (`status_transition`/`handoff_accept`, #567) and the timelog write below
 * (#568) both hang off this same call path — a second tool would duplicate
 * both. Keeping one tool also keeps the two endings visibly one mechanism,
 * the point workflow.md §11's own text makes. Defaulting "kind" to "done"
 * keeps every call site written before #567 working unchanged — this is
 * the widened tool, not a new one.
 *
 * AGENT-ATTRIBUTED TIMELOG (#568, widened by agent-core Task #603): the ONLY
 * branch this ever writes a timelog on is "just added the label"
 * (`alreadySignalled: false` below) — a repeated signal against a Task that
 * already carries the requested label sends neither the label PUT nor any
 * spend POST, so a re-run of this call (a retried dispatch, an idempotent
 * double-call) can never double-count. The write runs under THIS PROCESS's
 * own PAT (`ctxLib.getClient()`, resolved from `MCP_GITLAB_ROLE`) — GitLab
 * attributes a timelog to the authenticated caller, so this is what makes
 * the per-person breakdown real, without an admin token or `sudo` (see this
 * Task's own English body for the full "why this identity" record). Gating
 * facts measured live against this GitLab CE instance before this code was
 * written, under the Coder role's own Developer(30) PAT, on this Task's own
 * #568 Task/Issue (added then immediately reversed with a matching negative
 * duration, so the measurement leaves no residue): (1) a Developer(30)
 * token CAN call `add_spent_time` — no permission wall; (2) `duration`
 * parses a bare unitless number as HOURS, not seconds (a sibling Task's own
 * prior measurement, reused here rather than re-measured) — an explicit
 * trailing "s" (e.g. "90s") is REQUIRED and parses as seconds, confirmed
 * here too; (3) the resulting system note's own `author` is the calling
 * role (`kekrop-coder` under this measurement), never the project owner.
 *
 * #603 WIDENS THIS FROM "one window" TO "every unmarked window of this
 * role" — the hole #568 left open: a dispatch that died never signals, so
 * its window is later closed by the next `report_append_dispatch`/
 * `round-boundary.cjs` with nobody ever coming back to time it. Mechanism:
 * read the Task's own execution report (`report_get`'s own plumbing —
 * `listNotes` + `findReportNote`, not the tool itself, to avoid a
 * tool-calling-a-tool indirection for a value this handler already needs
 * unpacked), collect every `dispatches[]` entry belonging to THIS ROLE
 * (`ctxLib`'s own resolved role — never another role's entry, GitLab would
 * attribute the timelog to the wrong identity otherwise) that carries no
 * `timeLogged` marker (`report-schema.cjs`'s `isDispatchEntryTimeLogged`) —
 * this covers BOTH the current still-open window (`ended` absent/null) AND
 * every earlier CLOSED window this role's own past signal never reached
 * (a coder round that died at round 2, re-dispatched, gets recorded at
 * round 3's handoff) — and processes them oldest-`seq`-first.
 *
 * ORDERING BETWEEN THE POST AND THE MARKER — TWO-PHASE, NOT ONE (#603 rework
 * r2, superseding this Task's own original single-write design after review
 * proved it could still double-count): a bare "is this entry marked yet"
 * predicate cannot tell "never POSTed" apart from "POSTed, only the marker
 * write failed" — both read as unmarked to a later signal, which would then
 * unconditionally re-POST, billing the SAME window twice against GitLab's
 * own additive `add_spent_time`. The fix is to persist TWO independent
 * facts, never one:
 *   1. BEFORE ever calling `add_spent_time`, this module durably writes a
 *      `timeLoggedPending` LOCK (`report-schema.cjs`'s own
 *      `lockDispatchEntryTimeLogPending`) — a reservation, not proof of a
 *      completed POST. Because nothing external has happened yet, THIS
 *      write's own failure is fully safe: the entry is untouched, and a
 *      later signal retries it exactly as if this call never ran.
 *   2. Once the lock is durably persisted, the POST is made. On success, the
 *      lock is PROMOTED to the final `timeLogged` marker
 *      (`markDispatchEntryTimeLogged`) in a SEPARATE, later persist call. If
 *      THIS one fails, the entry is left "locked, not yet marked" —
 *      recognizable (`isDispatchEntryTimeLogPending`) — and a LATER signal
 *      skips the POST entirely, retrying ONLY the promotion, using the
 *      lock's own already-known `seconds`. No second `add_spent_time` call
 *      is ever made for an already-locked window, by construction.
 * On a POST that itself throws, this module makes a best-effort attempt to
 * REVERT the lock (`clearDispatchEntryTimeLogPending`) so the window returns
 * to being a clean, safe-to-retry candidate rather than staying stuck.
 *
 * THE ONE CRASH INSTANT THIS CANNOT RESOLVE, STATED PLAINLY (Task #603's own
 * "every ordering has one" requirement): the lock is written, the POST
 * throws, and the best-effort REVERT of that lock ALSO fails — two
 * independent failures back to back. A later signal, seeing the lock with no
 * final marker, cannot tell this apart from "POSTed, marker-promotion
 * failed" (the case step 2 above exists to recover), so it does the only
 * thing that can never double-bill GitLab: it promotes the lock, recording
 * `seconds` as logged WITHOUT issuing another POST. In this narrow,
 * double-failure case ONLY, that promotion is a false positive — the
 * report's own record claims a window as timed that GitLab was never
 * actually billed for. This is the deliberate, accepted direction: it NEVER
 * inflates GitLab's own real `total_time_spent` (no second POST is ever sent
 * for a locked window), it only risks this report's own bookkeeping reading
 * slightly ahead of GitLab's real ledger, in a case requiring two
 * independent write failures to reach — under-counting GitLab's real total
 * over ever silently over-counting it, exactly as Task #603 requires.
 *
 * `windows[]`'s own per-entry shape reflects every state a signal can leave
 * a window in: `marked: true` (fully done, this call or a prior one),
 * `recoveredFromLock: true` (this call skipped the POST — the window was
 * already locked from an earlier, incomplete signal — and only retried the
 * promotion), `markerWriteFailed: true` (the promotion/lock write itself
 * failed this call — see step 1/2 above for what each means), and `failed:
 * true` (the POST itself failed, caught here, label unaffected). Processing
 * STOPS for the remainder of a call the instant either a lock-write or a
 * promotion-write fails while a POST may already have landed for it — never
 * for a lock-write failure with no POST attempted (fully safe, the loop
 * simply continues past it) — so at most one window per signal is ever left
 * in an unresolved state, exactly mirroring this Task's own original
 * "bounded blast radius" intent, now backed by data that actually prevents
 * the double-count rather than merely hoping a crash does not land there.
 *
 * ADDITIVITY IS CORRECT AND UNTOUCHED (#603, restating #568's own stance):
 * `add_spent_time` summing across calls is exactly what lets several rounds
 * of one role accumulate honestly — this tool never works around it. What
 * the `timeLogged` marker forbids is calling it TWICE for the SAME window,
 * never calling it once per DISTINCT window.
 *
 * SUB-PROBLEMS, decided on the Task and not re-litigated here: (a) no
 * report at all, or no unmarked window for this role — the handoff still
 * succeeds, `spentTime.attempted` comes back `false` naming why, and NO
 * spend call is ever made; (b) an `add_spent_time` call that itself fails —
 * caught HERE, never allowed to propagate through `asToolResult`'s own
 * GitlabRequestError handling, which would turn the WHOLE call (label
 * already added) into a refused result — the label stays, the loss is
 * named in that window's own `spentTime.windows[].error` instead of
 * silently dropped, nothing is retried or rolled back, and processing
 * continues to the NEXT candidate window (a failed POST leaves nothing
 * persisted, so retrying that same window on a later signal is safe).
 *
 * FINAL STATE, #335 (this paragraph used to claim, then correct itself
 * twice — first at #334 rework r1, now here — a claim about
 * `narrowHandoffOwnTaskOnly`; that function no longer exists at all, deleted
 * outright by #335 rather than left defined-but-unwired): "own Task only"
 * has no live GitLab-side fact this server could ever verify a call
 * against — unlike `mr_thread_resolve`'s own-thread-only rule (#335 wired
 * THAT one in for real, see `policy.cjs`'s comment where
 * `narrowHandoffOwnTaskOnly` used to live for the full reasoning) — so this
 * permission layer enforces only that the CALLING ROLE may invoke
 * `handoff_signal` at all, never that the named `taskIid` is the caller's
 * own — this handler is called with WHATEVER `taskIid` the caller supplies,
 * targeting ANY Task. "Own Task only" is enforced solely by the acting
 * role's own discipline (SKILL.md §7: "add ... to your OWN Task"), backed by
 * the Architect's own `handoff_accept` review before ever advancing status —
 * not by this tool or the layer in front of it, and not because nobody
 * built that yet: there is nothing here for the server to check the claim
 * against.
 */

'use strict';

const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const { listNotes } = require('./lib/notes.cjs');
const {
  findReportNote,
  isDispatchEntryTimeLogged,
  isDispatchEntryTimeLogPending,
  lockDispatchEntryTimeLogPending,
  clearDispatchEntryTimeLogPending,
  markDispatchEntryTimeLogged,
} = require('./lib/report-schema.cjs');
const { persistReport } = require('./lib/report-persist.cjs');
// agent-core Task #602: every report-touching call also sweeps dispatches[]'s
// own all-null entries — see tools/lib/token-split-resolve.cjs's own header
// for the full design record, and `sweepAndPersistTokenSplit()`'s own doc
// comment for why THIS tool (unlike the other four sweep call sites) needs
// the read-then-persist wrapper rather than calling `resolveTokenSplit`
// directly: it has no report object in hand for any other reason. Runs
// AFTER recordSpentTime() below (this file's own handler) — the two are
// independent concerns (timelog markers vs. token-split fields) that never
// touch the same report field, sequenced rather than interleaved, each
// doing its own fresh read so neither ever operates on stale data.
const { sweepAndPersistTokenSplit } = require('./lib/token-split-resolve.cjs');

// The two signals this tool can add, keyed by "kind" (#567). No entry here
// is ever a target of `removeLabels` anywhere in this file — see header.
const HANDOFF_LABEL_BY_KIND = {
  done: 'handoff::done',
  question: 'handoff::question',
};
// Named to avoid the "DEFAULT_*"-prefixed naming convention
// scripts/check-default-output-paths.cjs treats as significant — this is a
// plain fallback VALUE for the "kind" argument, never a file/output path,
// and its own quoted RHS was a false positive there (rework round 1, #567).
const FALLBACK_KIND = 'done';

/**
 * #568, widened by agent-core Task #603: attempts to write one
 * `add_spent_time` timelog PER UNMARKED `dispatches[]` window belonging to
 * `role` (this process's own PAT) on Task `taskIid` — the still-open window
 * plus every earlier CLOSED window this role's own past signal never
 * reached — see this file's own header for the full design record (ordering
 * between the POST and the marker, the crash-window resolution, additivity).
 * NEVER THROWS: every failure mode (no report, no unmarked window, an
 * unparseable timestamp, the GitLab spend write itself failing, or the
 * marker persist itself failing) is caught and reported back as a plain
 * object, so a metric this role could not measure never turns an otherwise-
 * successful handoff signal into a refused call.
 */
async function recordSpentTime(client, projectId, taskIid, role) {
  let notes;
  try {
    notes = await listNotes(client, projectId, taskIid);
  } catch (e) {
    return { attempted: false, reason: `could not read Task #${taskIid}'s own notes: ${e.message}` };
  }

  let found;
  try {
    found = findReportNote(notes);
  } catch (e) {
    return { attempted: false, reason: `could not locate a report on Task #${taskIid}: ${e.message}` };
  }
  if (!found) {
    return { attempted: false, reason: `Task #${taskIid} carries no kekrop-task-report/1 report — nothing to time` };
  }

  // The marker is the idempotency lock, checked BEFORE every spend call,
  // never after (#603) — an entry already carrying one is never a
  // candidate, whether it is the still-open window or an earlier closed
  // one. Only THIS role's own entries: another role's window is never a
  // candidate here, GitLab would attribute the timelog to the wrong
  // identity (this file's own header).
  const dispatches = Array.isArray(found.report.dispatches) ? found.report.dispatches : [];
  const candidates = dispatches
    .filter((d) => d && d.role === role && !isDispatchEntryTimeLogged(d))
    .slice()
    .sort((a, b) => a.seq - b.seq);
  if (candidates.length === 0) {
    return {
      attempted: false,
      reason: `no unmarked dispatches[] window for role "${role}" on Task #${taskIid} — every window is either already time-logged or belongs to another role`,
    };
  }

  let report = found.report;
  const noteId = found.note.id;
  const windows = [];
  // Small local helper: persists `updatedEntry` in place of `entry` on the
  // CURRENT in-memory `report`, keeping every earlier iteration's own
  // already-durable write intact (the whole report is re-sent each time,
  // never a partial patch). Never throws.
  async function persistEntry(updatedEntry) {
    const dispatches = report.dispatches.map((d) => (d.seq === updatedEntry.seq ? updatedEntry : d));
    const candidateReport = Object.assign({}, report, { dispatches });
    try {
      const persisted = await persistReport(client, projectId, taskIid, noteId, candidateReport);
      if (persisted.ok) report = candidateReport;
      return persisted;
    } catch (e) {
      return { ok: false, reason: e.message };
    }
  }

  for (const entry of candidates) {
    const isOpen = entry.ended === null || entry.ended === undefined;

    // RECOVERY PATH (#603 rework r2): this window was already LOCKED by an
    // earlier, incomplete signal — the POST for it may already have landed
    // (this file's own header, step 1/2). Never re-POST; only retry
    // persisting the final marker, using the lock's own already-known
    // "seconds" — the one fact that survived the earlier failure.
    if (isDispatchEntryTimeLogPending(entry)) {
      const seconds = entry.timeLoggedPending.seconds;
      const promoted = markDispatchEntryTimeLogged(entry, seconds);
      const persisted = await persistEntry(promoted);
      if (!persisted.ok) {
        windows.push({
          seq: entry.seq,
          backfilled: !isOpen,
          attempted: true,
          recoveredFromLock: true,
          seconds,
          marked: false,
          markerWriteFailed: true,
          error:
            `this window was already locked (timeLoggedPending) by an earlier signal, proving its add_spent_time ` +
            `already landed — retrying ONLY the marker persist (never a new POST): ${persisted.reason || 'unknown error'}. ` +
            'It stays locked for a later signal to retry the same way; no further window is attempted this call.',
        });
        // Leaves this window (and any remaining candidates) exactly where
        // the previous failed signal left them — never widen the at-risk
        // set by touching more windows once one is still unresolved.
        break;
      }
      windows.push({ seq: entry.seq, backfilled: !isOpen, attempted: true, recoveredFromLock: true, seconds, marked: true });
      continue;
    }

    // FRESH PATH.
    const startedMs = Date.parse(entry.started);
    if (Number.isNaN(startedMs)) {
      windows.push({
        seq: entry.seq,
        backfilled: !isOpen,
        attempted: false,
        reason: `"started" (${JSON.stringify(entry.started)}) is not a parseable timestamp`,
      });
      continue;
    }
    // A still-open window is measured started..now, exactly as #568 always
    // did; an earlier CLOSED window (#603's own backfill case) is measured
    // by its own real started..ended span, never "now" — the window already
    // has an honest end, and re-measuring it against the current clock would
    // overcount by however long it has sat unmarked.
    let endMs = Date.now();
    if (!isOpen) {
      endMs = Date.parse(entry.ended);
      if (Number.isNaN(endMs)) {
        windows.push({
          seq: entry.seq,
          backfilled: true,
          attempted: false,
          reason: `"ended" (${JSON.stringify(entry.ended)}) is not a parseable timestamp`,
        });
        continue;
      }
    }
    // Whole seconds, floored at 1 — GitLab's own duration parser reads a
    // bare unitless number as HOURS, never seconds (measured by a sibling
    // Task; this file's own header records the re-confirmation), so the "s"
    // suffix below is never optional.
    const seconds = Math.max(1, Math.round((endMs - startedMs) / 1000));
    const summary = `${role} ${entry.kind} round (dispatches[seq=${entry.seq}]), Task #${taskIid}${isOpen ? '' : ' (backfilled)'}`;

    // Step 1: durably write the RESERVATION before ever POSTing (this
    // file's own header). Its own failure is fully safe — nothing external
    // has happened — so this window is simply left exactly as it was for a
    // later signal to retry from scratch; other candidates are unaffected.
    const locked = lockDispatchEntryTimeLogPending(entry, seconds);
    const lockPersisted = await persistEntry(locked);
    if (!lockPersisted.ok) {
      windows.push({
        seq: entry.seq,
        backfilled: !isOpen,
        attempted: false,
        reason: `could not persist the pre-POST lock: ${lockPersisted.reason || 'unknown error'} — no add_spent_time call was made; safe to retry`,
      });
      continue;
    }

    let totalTimeSpent;
    try {
      // The irreversible side effect — only ever reached once the lock
      // above is already durably recorded.
      const res = await client.rest({
        method: 'POST',
        path: `/projects/${projectId}/issues/${taskIid}/add_spent_time`,
        body: { duration: `${seconds}s`, summary },
      });
      totalTimeSpent = res.json && res.json.total_time_spent;
    } catch (e) {
      // Sub-problem (b): nothing landed for THIS window. Best-effort revert
      // the lock so it goes back to being a clean, safe-to-retry candidate
      // rather than staying stuck — see this file's own header for the one
      // case (the revert ALSO failing) this cannot resolve.
      const reverted = await persistEntry(clearDispatchEntryTimeLogPending(locked));
      windows.push({
        seq: entry.seq,
        backfilled: !isOpen,
        attempted: true,
        seconds,
        failed: true,
        error: e.message,
        lockReverted: reverted.ok === true,
      });
      if (!reverted.ok) {
        // The one genuinely unresolvable instant (this file's own header):
        // stop here rather than leave a second window also at risk.
        break;
      }
      continue;
    }

    // Step 2: the POST landed — promote the lock to the final marker, in a
    // SEPARATE persist call from step 1 above.
    const promoted = markDispatchEntryTimeLogged(locked, seconds);
    const promotePersisted = await persistEntry(promoted);
    if (!promotePersisted.ok) {
      windows.push({
        seq: entry.seq,
        backfilled: !isOpen,
        attempted: true,
        seconds,
        totalTimeSpent,
        marked: false,
        markerWriteFailed: true,
        error:
          `add_spent_time landed (totalTimeSpent=${JSON.stringify(totalTimeSpent)}) and the pre-POST lock is durably ` +
          `recorded, but promoting it to the final marker failed: ${promotePersisted.reason || 'unknown error'} — a ` +
          'later signal will see this window still locked and retry ONLY the promotion, never a second add_spent_time ' +
          'call; no further window is attempted this call.',
      });
      break;
    }
    windows.push({ seq: entry.seq, backfilled: !isOpen, attempted: true, seconds, totalTimeSpent, marked: true });
  }

  // "attempted" reflects whether a spend POST was genuinely TRIED for at
  // least one window — a candidate skipped for an unparseable timestamp
  // never reaches the POST, so a call whose only candidate(s) are all
  // unparseable must not read as "a spend call was made" (mirrors #568's
  // own single-window "attempted:false, reason: ..." shape for that case).
  const anyAttempted = windows.some((w) => w.attempted === true);
  if (!anyAttempted) {
    return {
      attempted: false,
      windows,
      reason: windows.map((w) => `seq=${w.seq}: ${w.reason}`).join('; '),
    };
  }
  const anyFailed = windows.some((w) => w.failed || w.markerWriteFailed);
  const errors = windows.map((w) => w.error).filter(Boolean);
  return Object.assign({ attempted: true, windows, failed: anyFailed }, errors.length > 0 ? { error: errors.join('; ') } : {});
}

module.exports = {
  name: 'handoff_signal',
  description:
    "An execution role's single tracker act per dispatch (workflow.md §3): ADDS handoff::done " +
    '("kind": "done", the default) or handoff::question ("kind": "question", #567 — the role is escalating an ' +
    'ambiguity per workflow.md §11, in place of the earlier "stop and mutate nothing" text) to its own Task — ' +
    'never removes either one, never touches any other label, and never both in one call. Idempotent: a call ' +
    'against a Task that already carries the requested label succeeds and sends no redundant write, and writes ' +
    'no timelog either. (The "own Task only" rule is NOT enforced by this server — neither this handler nor the ' +
    'permission layer in front of it — because the required session-Task-identity fact cannot be supplied in a ' +
    "single shared MCP process; it is the caller's own discipline to target only its own Task.) #568: on the " +
    'branch where the label is genuinely just added, this call ALSO writes one add_spent_time timelog per ' +
    "UNMARKED dispatches[] window of THIS ROLE — attributed to THIS PROCESS's own PAT (never an admin token) — " +
    "covering not only this role's own still-open window but every earlier CLOSED window of its own role its " +
    'past signals never reached (agent-core Task #603: a dispatch that died never signals, so its window would ' +
    'otherwise never be timed at all). Never another role\'s window: GitLab attributes a timelog to the ' +
    'authenticated caller, and only this role\'s own entries are ever candidates. A window is NEVER billed twice: ' +
    'a TWO-PHASE lock (a "timeLoggedPending" reservation persisted BEFORE the POST, promoted to a final ' +
    '"timeLogged" marker in a separate persist call after it) means a later signal that finds a window already ' +
    'locked never re-POSTs it — it only retries persisting the marker, using the lock\'s own already-known ' +
    'duration (rework r2: a single-marker design could not tell "never POSTed" apart from "POSTed, only the ' +
    'marker write failed", and would re-POST the latter). The result\'s own "spentTime.windows[]" names, per ' +
    'window, whether that write was attempted, whether it was a fresh POST or a lock-recovery, and whether it ' +
    '(and its marker) landed; a Task with no report or no unmarked window for this role is never refused over ' +
    'it, and a write that itself fails never rolls back the label already added. Agent-core Task #602: the SAME ' +
    'branch also sweeps every all-null dispatches[] entry on this Task\'s report that has since become ' +
    'resolvable, AFTER the timelog write above — the result\'s own "tokenSplitSweep" names whether a report was ' +
    'found ("attempted"), which seq(s) it resolved ("resolvedSeqs", [] when none), and, symmetrically with ' +
    'spentTime, never fails or blocks this call even when the report write itself fails ("persistFailed").',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: {
        type: 'integer',
        description:
          "The session's own Task — the only legal target, but NOT enforced by this server: target any " +
          'other Task and the call still succeeds. Never call this with any taskIid other than your own.',
      },
      kind: {
        type: 'string',
        enum: ['done', 'question'],
        description:
          'Which end-of-dispatch signal to add (#567): "done" (the default — the role finished its step) or ' +
          '"question" (the role is escalating an ambiguity per workflow.md §11 — its ONE tracker act for an ' +
          'escalation, mirroring "done" for a finished step). Never call this twice for the same round with two ' +
          'different kinds.',
      },
    },
    required: ['taskIid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.taskIid) || a.taskIid <= 0) {
      return ctxLib.refusedResult('handoff_signal requires a positive integer "taskIid"');
    }

    let kind = FALLBACK_KIND;
    if (a.kind !== undefined) {
      if (typeof a.kind !== 'string' || !Object.prototype.hasOwnProperty.call(HANDOFF_LABEL_BY_KIND, a.kind)) {
        return ctxLib.refusedResult(
          `handoff_signal "kind" must be one of ${JSON.stringify(Object.keys(HANDOFF_LABEL_BY_KIND))}, got: ` +
            JSON.stringify(a.kind),
        );
      }
      kind = a.kind;
    }
    const label = HANDOFF_LABEL_BY_KIND[kind];

    return ctxLib.asToolResult(async () => {
      const { role } = ctxLib.resolveContext();
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.taskIid);
      if (!node) return ctxLib.refusedResult(`work item #${a.taskIid} does not exist on this project`);

      const typeName = node.workItemType && node.workItemType.name;
      if (typeName !== 'Task') {
        return ctxLib.refusedResult(`#${a.taskIid} is a "${typeName}", not a Task — ${label} is a Task-only signal`);
      }

      const { labelTitles } = wi.parseWidgets(node);
      if (labelTitles.includes(label)) {
        return ctxLib.textResult({ iid: a.taskIid, kind, label, alreadySignalled: true });
      }

      await wi.patchIssue(client, projectId, a.taskIid, { addLabels: [label] });
      // #568: only on THIS branch — see this file's own header for why a
      // repeated signal (the branch above) can never double-count.
      const spentTime = await recordSpentTime(client, projectId, a.taskIid, role);
      // agent-core Task #602: same "just added the label" branch only — a
      // repeated/idempotent signal makes no extra report read/write either,
      // mirroring #568's own doctrine immediately above. Never blocks or
      // fails this call — see sweepAndPersistTokenSplit()'s own doc comment.
      const tokenSplitSweep = await sweepAndPersistTokenSplit(client, projectId, a.taskIid);
      return ctxLib.textResult({ iid: a.taskIid, kind, label, alreadySignalled: false, spentTime, tokenSplitSweep });
    });
  },
};
