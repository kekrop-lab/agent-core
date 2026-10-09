// VENDORED from agent-core@v2.13.0 — do not edit here; open a task in agent-core
/*
 * tools/time-tracking-get.cjs — `time_tracking_get` (agent-core Task #675,
 * child of Issue #671, Ask item 2). Reads one Task's billed time: its
 * time_stats (estimate, total spent) plus EVERY individual timelog entry
 * (numeric id, author username, signed seconds, spent-at, summary, linked
 * note id if any).
 *
 * WHICH API, AND WHY — measured live against this GitLab CE instance, the
 * full record is in tools/lib/time-tracking.cjs's own header: REST has no
 * list-timelogs endpoint (only the totals-only `time_stats`, and the
 * `.../timelogs` / `.../spent_time` paths are HTTP 404), so the entry-by-entry
 * read is GraphQL `Issue.timelogs`, which this tool reads together with the
 * totals in ONE query (tools/lib/time-tracking.cjs's TIME_TRACKING_QUERY,
 * also the text scripts/contract-check.cjs's `graphql-time-tracking` point
 * checks live).
 *
 * READ-ONLY: issues GraphQL queries only (several pages if the Task has more
 * than 100 entries), mutates nothing.
 *
 * ARCHITECT-ONLY (workflow.md §3 — billed time is Task bookkeeping the
 * Architect owns, the same authority as report_finalize's backfill):
 * registered in policy.cjs's ARCHITECT_ONLY_TOOLS, absent from READ_TOOLS and
 * from every other role's ROLE_TOOL_MATRIX entry.
 *
 * RESTART TRAP (adoption/v2.0.3.md): a freshly vendored MCP tool is not
 * visible to an already-running server until the top-level session restarts.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { fetchTimeTracking } = require('./lib/time-tracking.cjs');

module.exports = {
  name: 'time_tracking_get',
  description:
    "Architect-only. Reads a Task's billed time: time_stats (timeEstimateSeconds, totalSpentSeconds) plus every " +
    'individual timelog entry — id (numeric, the value time_tracking_correct takes to delete one), gid, author ' +
    'username, signed seconds (a subtraction is a negative entry), spentAt, summary, noteId. GitLab REST has no ' +
    'list-timelogs endpoint, so this reads GraphQL Issue.timelogs. Read-only.',
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer', minimum: 1, description: 'The Task (or Issue) iid whose billed time to read.' },
    },
    required: ['taskIid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.taskIid) || a.taskIid < 1) {
      return ctxLib.refusedResult(`time_tracking_get "taskIid" must be a positive integer, got ${JSON.stringify(a.taskIid)}`);
    }
    return ctxLib.asToolResult(async () => {
      const { client } = ctxLib.getClient();
      const projectFullPath = ctxLib.getProjectConfig().projectPath;
      const tt = await fetchTimeTracking({ client, projectFullPath, taskIid: a.taskIid });
      if (tt === null) {
        return ctxLib.refusedResult(`GraphQL could not resolve #${a.taskIid} on project "${projectFullPath}".`);
      }
      return ctxLib.textResult({
        taskIid: tt.taskIid,
        timeStats: { timeEstimateSeconds: tt.timeEstimateSeconds, totalSpentSeconds: tt.totalSpentSeconds },
        timelogCount: tt.timelogCount,
        timelogs: tt.timelogs,
      });
    });
  },
};
