// VENDORED from agent-core@v2.2.0 — do not edit here; open a task in agent-core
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
 * AGENT-ATTRIBUTED TIMELOG (#568): the ONLY branch this ever writes a
 * timelog on is "just added the label" (`alreadySignalled: false` below) —
 * a repeated signal against a Task that already carries the requested
 * label sends neither the label PUT nor the spend POST, so a re-run of
 * this call (a retried dispatch, an idempotent double-call) can never
 * double-count. The write runs under THIS PROCESS's own PAT (`ctxLib.
 * getClient()`, resolved from `MCP_GITLAB_ROLE`) — GitLab attributes a
 * timelog to the authenticated caller, so this is what makes the
 * per-person breakdown real, without an admin token or `sudo` (see this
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
 * Mechanism: read the Task's own execution report (`report_get`'s own
 * plumbing — `listNotes` + `findReportNote`, not the tool itself, to avoid
 * a tool-calling-a-tool indirection for a value this handler already needs
 * unpacked), find THIS ROLE's own still-open `dispatches[]` window (`role`
 * matches `ctxLib`'s own resolved role, `ended` is absent/null), take its
 * `started`, and POST the delta against THIS SERVER's own clock. More than
 * one open window for the same role (should not happen — `report_append_
 * dispatch`/`round-boundary.cjs` auto-close the previous one before a new
 * one opens) picks the highest `seq`, defensively, rather than refusing.
 *
 * SUB-PROBLEMS, decided on the Task and not re-litigated here: (a) no
 * report at all, or no open window for this role — the handoff still
 * succeeds, `spentTime.attempted` comes back `false` naming why, and NO
 * spend call is ever made; (b) a `add_spent_time` call that itself fails —
 * caught HERE, never allowed to propagate through `asToolResult`'s own
 * GitlabRequestError handling, which would turn the WHOLE call (label
 * already added) into a refused result — the label stays, the loss is
 * named in `spentTime.error` instead of silently dropped, and nothing is
 * retried or rolled back.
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
const { findReportNote } = require('./lib/report-schema.cjs');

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
 * #568: attempts to write ONE `add_spent_time` timelog entry, attributed to
 * `role` (this process's own PAT), covering this role's own still-open
 * `dispatches[]` window on Task `taskIid` — see this file's own header for
 * the full design record. NEVER THROWS: every failure mode (no report, no
 * open window, an unparseable `started`, or the GitLab write itself
 * failing) is caught and reported back as a plain object, so a metric this
 * role could not measure never turns an otherwise-successful handoff
 * signal into a refused call.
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

  const dispatches = Array.isArray(found.report.dispatches) ? found.report.dispatches : [];
  const openForRole = dispatches.filter((d) => d && d.role === role && (d.ended === null || d.ended === undefined));
  if (openForRole.length === 0) {
    return { attempted: false, reason: `no open dispatches[] window for role "${role}" on Task #${taskIid}` };
  }
  // Defensive, not the expected shape: report-append-dispatch.cjs/
  // round-boundary.cjs auto-close any OTHER open window before opening a
  // new one, so exactly one match is the ordinary case. Pick the most
  // recently opened one if more than one somehow survives.
  const entry = openForRole.reduce((newest, candidate) => (candidate.seq > newest.seq ? candidate : newest));

  const startedMs = Date.parse(entry.started);
  if (Number.isNaN(startedMs)) {
    return {
      attempted: false,
      reason: `dispatches[seq=${entry.seq}] "started" (${JSON.stringify(entry.started)}) is not a parseable timestamp`,
    };
  }
  // Whole seconds, floored at 1 — GitLab's own duration parser reads a bare
  // unitless number as HOURS, never seconds (measured by a sibling Task;
  // this file's own header records the re-confirmation), so the "s" suffix
  // below is never optional.
  const seconds = Math.max(1, Math.round((Date.now() - startedMs) / 1000));
  const summary = `${role} ${entry.kind} round (dispatches[seq=${entry.seq}]), Task #${taskIid}`;

  try {
    const res = await client.rest({
      method: 'POST',
      path: `/projects/${projectId}/issues/${taskIid}/add_spent_time`,
      body: { duration: `${seconds}s`, summary },
    });
    return {
      attempted: true,
      seconds,
      seq: entry.seq,
      totalTimeSpent: res.json && res.json.total_time_spent,
    };
  } catch (e) {
    // Sub-problem (b), this file's own header: the label already landed —
    // never roll it back, never retry, just make the loss visible.
    return { attempted: true, seconds, seq: entry.seq, failed: true, error: e.message };
  }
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
    'branch where the label is genuinely just added, this call ALSO writes one add_spent_time timelog, ' +
    "attributed to THIS PROCESS's own PAT (never an admin token), covering this role's own still-open " +
    "dispatches[] window on the Task — the result's own \"spentTime\" names whether that write was attempted, " +
    'and, if attempted, whether it succeeded; a Task with no report or no open window for this role is never ' +
    'refused over it, and a write that itself fails never rolls back the label already added.',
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
      return ctxLib.textResult({ iid: a.taskIid, kind, label, alreadySignalled: false, spentTime });
    });
  },
};
