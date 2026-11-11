// VENDORED from agent-core@v2.24.3 — do not edit here; open a task in agent-core
/*
 * tools/time-tracking-correct.cjs — `time_tracking_correct` (agent-core Task
 * #675, child of Issue #671, Ask item 2). The write counterpart of
 * time_tracking_get: corrects a Task's billed time in exactly one of two
 * ways per call —
 *   - `deleteTimelogId`: delete ONE specific timelog entry by its numeric id
 *     (the `id` time_tracking_get lists), or
 *   - `adjustSeconds`: add a SIGNED amount of time (positive or negative,
 *     non-zero) as a new entry, with an optional `summary`.
 *
 * WHICH API, AND WHY — measured live (full record in
 * tools/lib/time-tracking.cjs's own header): REST has no delete-timelog
 * endpoint, so delete is GraphQL `timelogDelete`; GraphQL `timelogCreate`
 * refuses a negative amount, so a signed adjustment is REST `POST
 * .../add_spent_time` with an explicit "<N>s" duration (REST stores a
 * negative value as a negative entry, and refuses one that would take the
 * total below zero).
 *
 * EVERY WRITE IS VERIFIED BY READ-BACK, NEVER BY THE WRITE'S OWN STATUS. The
 * handler reads the Task's time tracking once BEFORE and once AFTER, and
 * compares the two (tools/lib/time-tracking.cjs verifyDelete/verifyAdjust):
 * a delete must make the entry vanish and move the total/count by exactly
 * that entry; an adjust must add exactly one new entry carrying exactly the
 * sent seconds (and summary) and move the total by exactly that amount. A
 * disagreement is a GitlabVerificationError — a normal refused result
 * carrying both totals — and is NEVER reported as success. Success returns
 * {before, after} totals (seconds + entry count) plus the entry that was
 * removed/added. (A concurrent third-party billing between the two reads
 * would surface as a mismatch too; the refusal names both states so the
 * caller can tell.)
 *
 * NO WRITE ON A BAD PRECONDITION: a delete id that is not one of THIS Task's
 * own entries is refused before any write (GraphQL would happily delete an
 * entry of any other Task the id belongs to — an id typo must not do that),
 * and a negative adjustment larger than the current total is refused up front
 * with the numbers, instead of discovering GitLab's 400.
 *
 * ARCHITECT-ONLY, same authority as time_tracking_get: registered in
 * policy.cjs's ARCHITECT_ONLY_TOOLS, absent from READ_TOOLS and from every
 * other role's ROLE_TOOL_MATRIX entry.
 *
 * RESTART TRAP (adoption/v2.0.3.md): a freshly vendored MCP tool is not
 * visible to an already-running server until the top-level session restarts.
 */

'use strict';

const ctxLib = require('../context.cjs');
const {
  TIMELOG_DELETE_MUTATION,
  TIMELOG_GID_PREFIX,
  fetchTimeTracking,
  verifyDelete,
  verifyAdjust,
  totals,
} = require('./lib/time-tracking.cjs');

module.exports = {
  name: 'time_tracking_correct',
  description:
    "Architect-only. Corrects a Task's billed time, exactly one way per call: \"deleteTimelogId\" deletes one " +
    'specific timelog entry by its numeric id (as listed by time_tracking_get; must belong to this Task), or ' +
    '"adjustSeconds" adds a signed, non-zero amount of seconds (negative subtracts) as a new entry, with an ' +
    'optional "summary". Reads the Task\'s time tracking before and after the write and reports success only when ' +
    'the read-back shows exactly the expected change (entry gone / exactly one new entry with the sent seconds, ' +
    'totals moved by exactly that amount) — otherwise the call is refused with both totals, never reported as ' +
    'success. Delete uses GraphQL timelogDelete; adjust uses REST add_spent_time (GraphQL timelogCreate refuses ' +
    'negative amounts).',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer', minimum: 1, description: 'The Task (or Issue) iid whose billed time to correct.' },
      deleteTimelogId: {
        type: 'integer',
        minimum: 1,
        description: 'Numeric id of the timelog entry to delete (from time_tracking_get). Mutually exclusive with adjustSeconds.',
      },
      adjustSeconds: {
        type: 'integer',
        description: 'Signed, non-zero seconds to add as a new entry (negative subtracts). Mutually exclusive with deleteTimelogId.',
      },
      summary: { type: 'string', description: 'Optional summary stored on the new entry. Only valid with adjustSeconds.' },
    },
    required: ['taskIid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    const has = (k) => Object.prototype.hasOwnProperty.call(a, k) && a[k] !== undefined;

    if (!Number.isInteger(a.taskIid) || a.taskIid < 1) {
      return ctxLib.refusedResult(`time_tracking_correct "taskIid" must be a positive integer, got ${JSON.stringify(a.taskIid)}`);
    }
    if (has('deleteTimelogId') === has('adjustSeconds')) {
      return ctxLib.refusedResult(
        'time_tracking_correct requires exactly one of "deleteTimelogId" (delete one entry) or "adjustSeconds" ' +
          '(add a signed amount) — got ' + (has('deleteTimelogId') ? 'both' : 'neither'),
      );
    }
    if (has('deleteTimelogId')) {
      if (!Number.isInteger(a.deleteTimelogId) || a.deleteTimelogId < 1) {
        return ctxLib.refusedResult(`time_tracking_correct "deleteTimelogId" must be a positive integer, got ${JSON.stringify(a.deleteTimelogId)}`);
      }
      if (has('summary')) {
        return ctxLib.refusedResult('time_tracking_correct "summary" is only valid together with "adjustSeconds"');
      }
    } else {
      if (!Number.isInteger(a.adjustSeconds) || a.adjustSeconds === 0) {
        return ctxLib.refusedResult(`time_tracking_correct "adjustSeconds" must be a non-zero integer, got ${JSON.stringify(a.adjustSeconds)}`);
      }
      if (has('summary') && (typeof a.summary !== 'string' || a.summary.trim() === '')) {
        return ctxLib.refusedResult(`time_tracking_correct "summary" must be a non-empty string when given, got ${JSON.stringify(a.summary)}`);
      }
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const projectFullPath = ctxLib.getProjectConfig().projectPath;
      const read = () => fetchTimeTracking({ client, projectFullPath, taskIid: a.taskIid });

      const before = await read();
      if (before === null) {
        return ctxLib.refusedResult(`GraphQL could not resolve #${a.taskIid} on project "${projectFullPath}" — nothing written.`);
      }

      if (has('deleteTimelogId')) {
        const target = before.timelogs.find((t) => t.id === a.deleteTimelogId);
        if (!target) {
          return ctxLib.refusedResult(
            `timelog ${a.deleteTimelogId} is not one of #${a.taskIid}'s own entries (ids: ` +
              `${JSON.stringify(before.timelogs.map((t) => t.id))}) — nothing deleted.`,
          );
        }
        const res = await client.graphql({
          query: TIMELOG_DELETE_MUTATION,
          variables: { id: `${TIMELOG_GID_PREFIX}${a.deleteTimelogId}` },
        });
        const payload = res && res.data && res.data.timelogDelete;
        if (payload && Array.isArray(payload.errors) && payload.errors.length > 0) {
          return ctxLib.refusedResult(`timelogDelete refused: ${payload.errors.join('; ')}`, { before: totals(before) });
        }
        const after = await read();
        if (after === null) {
          return ctxLib.refusedResult(`the read-back after the delete could not resolve #${a.taskIid} — cannot verify.`, { before: totals(before) });
        }
        verifyDelete(before, after, target);
        return ctxLib.textResult({
          taskIid: a.taskIid,
          action: 'delete',
          removed: target,
          before: totals(before),
          after: totals(after),
        });
      }

      // adjust
      if (a.adjustSeconds < 0 && -a.adjustSeconds > before.totalSpentSeconds) {
        return ctxLib.refusedResult(
          `cannot subtract ${-a.adjustSeconds}s from #${a.taskIid}: only ${before.totalSpentSeconds}s is billed ` +
            '(GitLab refuses a negative total) — nothing written.',
          { before: totals(before) },
        );
      }
      const body = { duration: `${a.adjustSeconds}s` };
      if (has('summary')) body.summary = a.summary;
      await client.rest({
        method: 'POST',
        path: ctxLib.projectPath(projectId, `/issues/${a.taskIid}/add_spent_time`),
        body,
      });
      const after = await read();
      if (after === null) {
        return ctxLib.refusedResult(`the read-back after the adjustment could not resolve #${a.taskIid} — cannot verify.`, { before: totals(before) });
      }
      const added = verifyAdjust(before, after, a.adjustSeconds, has('summary') ? a.summary : undefined);
      return ctxLib.textResult({
        taskIid: a.taskIid,
        action: 'adjust',
        added,
        before: totals(before),
        after: totals(after),
      });
    });
  },
};
