// VENDORED from agent-core@v2.0.15 — do not edit here; open a task in agent-core
/*
 * tools/label-events.cjs — the `resource_label_events` feed that becomes
 * `stage_seconds` (#257's own Scope line). Out of scope for THIS tool: the
 * mining itself — the close procedure keeps its own scripts; this tool
 * exposes the raw event feed for exactly one Issue or Task (both live on
 * the same "issues" REST surface) or one merge request,
 * never a mined/aggregated shape.
 *
 * PAGINATION IS MANDATORY (#327): GitLab's REST list endpoints default to
 * 20 rows per page and signal nothing when a response is only the first
 * page — the response is shaped exactly like a complete history, so a
 * caller cannot tell it received part of one. This is not hypothetical: it
 * degraded three execution reports in one milestone (#312, #321, #325),
 * #321 and #325 both truncating at exactly 20 events after a single rework
 * round — an ordinary item, not an outlier. Fetches every page via
 * `gitlab.cjs`'s own `restPaginated` (#327's own shared helper) so a caller
 * always receives the complete feed, never a silently partial one.
 *
 * `maxPages` (#355's sweep): optional pass-through to `restPaginated`'s own
 * `opts.maxPages` — closes the dead end this tool's own guard-exhaustion
 * refusal used to be (naming "maxPages" while this tool's `inputSchema`
 * exposed no such property). Full pagination stays the default.
 */

'use strict';

const ctxLib = require('../context.cjs');
const gitlab = require('../gitlab.cjs');

const ENDPOINT_BY_ITEM_TYPE = { issue: 'issues', merge_request: 'merge_requests' };

module.exports = {
  name: 'label_events',
  description:
    'Reads the raw resource_label_events feed for one Issue/Task (itemType "issue") or one merge ' +
    'request (itemType "merge_request"), by its iid. Paginates to the end internally, so the ' +
    'returned list is always the complete history, never a silently truncated first page. Never ' +
    'mines or aggregates the feed.',
  inputSchema: {
    type: 'object',
    properties: {
      itemType: { type: 'string', enum: ['issue', 'merge_request'], description: 'Defaults to "issue".' },
      iid: { type: 'integer', description: 'The item\'s iid (Issue/Task iid, or MR iid).' },
      maxPages: {
        type: 'integer',
        description:
          'Safety-bound page count for the underlying pagination walk. This tool still paginates to the ' +
          'complete matching set by default; raise this explicitly only if a genuinely large read exhausts ' +
          'the default page-guard bound and its refusal names this parameter.',
      },
    },
    required: ['iid'],
    additionalProperties: false,
  },
  async handler(args) {
    const iid = args && args.iid;
    const itemType = (args && args.itemType) || 'issue';
    if (!Number.isInteger(iid) || iid <= 0) {
      return ctxLib.refusedResult('label_events requires a positive integer "iid"');
    }
    const endpoint = ENDPOINT_BY_ITEM_TYPE[itemType];
    if (!endpoint) {
      return ctxLib.refusedResult(`"${itemType}" is not a recognized itemType`, {
        itemType,
        allowed: Object.keys(ENDPOINT_BY_ITEM_TYPE),
      });
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const opts = {};
      if (args && Number.isInteger(args.maxPages) && args.maxPages > 0) opts.maxPages = args.maxPages;
      const list = await gitlab.restPaginated(
        client,
        ctxLib.projectPath(projectId, `/${endpoint}/${iid}/resource_label_events`),
        undefined,
        opts,
      );
      return ctxLib.textResult({
        itemType,
        iid,
        events: list.map((e) => ({
          id: e.id,
          action: e.action,
          label: e.label && e.label.name,
          createdAt: e.created_at,
          userId: e.user && e.user.id,
        })),
      });
    });
  },
};
