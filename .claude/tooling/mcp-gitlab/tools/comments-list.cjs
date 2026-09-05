// VENDORED from agent-core@v2.0.14 — do not edit here; open a task in agent-core
/*
 * tools/comments-list.cjs — `comments_list`: reads a Task's conversation —
 * every comment EXCEPT the report comment, which `report_get` owns
 * exclusively ("reads are separate tools ... neither returns the other's
 * content", #254's own Task text). A park question/answer comment IS part
 * of this conversation — there is no dedicated park-reading tool in this
 * Task's own Scope, and `core/workflow.md` itself calls the park comment
 * part of "the comment channel" a Task's ordinary conversation. A read
 * tool, not yet added to `policy.cjs`'s `READ_TOOLS` — see this Task's own
 * dispatch summary for why that entry was left for the Architect to add
 * rather than invented here.
 *
 * `maxPages` (#355's sweep): optional pass-through to `listNotes`'s own
 * `maxPages` (`tools/lib/notes.cjs`) — closes the dead end this tool's own
 * guard-exhaustion refusal used to be (naming "maxPages" while this tool's
 * `inputSchema` exposed no such property), the same `pipeline_list`/
 * `work_item_list` pattern. Full pagination stays the default.
 */

'use strict';

const { listNotes } = require('./lib/notes.cjs');
const { extractReport } = require('./lib/report-schema.cjs');
const { okResult, errorResult, withClient } = require('./lib/handler-utils.cjs');

module.exports = {
  name: 'comments_list',
  description: "Returns a Task's conversation (every comment except the report comment), oldest first.",
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      maxPages: {
        type: 'integer',
        description:
          'Safety-bound page count for the underlying pagination walk. This tool still paginates to the ' +
          'complete matching set by default; raise this explicitly only if a genuinely large read exhausts ' +
          'the default page-guard bound and its refusal names this parameter.',
      },
    },
    required: ['taskIid'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, maxPages } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    const notes = await listNotes(client, ctx.projectId, taskIid, maxPages);
    const comments = notes
      .filter((n) => !extractReport(n.body))
      .map((n) => ({
        id: n.id,
        author: n.author && n.author.username,
        createdAt: n.created_at,
        body: n.body,
      }));
    return okResult({ comments });
  }),
};
