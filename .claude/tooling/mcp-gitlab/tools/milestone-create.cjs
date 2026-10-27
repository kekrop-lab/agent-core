// VENDORED from agent-core@v2.17.0 — do not edit here; open a task in agent-core
/*
 * tools/milestone-create.cjs — creates a project milestone (#257's own
 * Scope line).
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'milestone_create',
  description: 'Creates a milestone with the given title (and optional description/due/start dates).',
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: 'Milestone title, e.g. "v2.1.0".' },
      description: { type: 'string' },
      dueDate: { type: 'string', description: 'YYYY-MM-DD, optional.' },
      startDate: { type: 'string', description: 'YYYY-MM-DD, optional.' },
    },
    required: ['title'],
    additionalProperties: false,
  },
  async handler(args) {
    const title = args && args.title;
    if (typeof title !== 'string' || title.trim() === '') {
      return ctxLib.refusedResult('milestone_create requires a non-empty "title"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const body = { title };
      if (typeof args.description === 'string') body.description = args.description;
      if (typeof args.dueDate === 'string' && args.dueDate.trim() !== '') body.due_date = args.dueDate;
      if (typeof args.startDate === 'string' && args.startDate.trim() !== '') body.start_date = args.startDate;

      // Post-write verify (#282, gitlab.cjs's own verify mechanic). The
      // milestone's id is only known once creation returns, so the re-fetch
      // path is a function of the write's own response. A Milestone title
      // was established empirically (against a live instance) to strip
      // trailing newlines only — CR is left untouched server-side, which
      // never matters here since this client already strips CR from the
      // outgoing body before it reaches the wire — so the default
      // note-body prediction (gitlab.cjs's predictStoredValue) is correct
      // as-is and no custom `transform` is needed.
      const res = await client.rest({
        method: 'POST',
        path: ctxLib.projectPath(projectId, '/milestones'),
        body,
        verify: {
          field: 'title',
          expected: title,
          refetch: {
            method: 'GET',
            path: (writeJson) => ctxLib.projectPath(projectId, `/milestones/${writeJson.id}`),
            extract: (json) => json.title,
          },
        },
      });
      const m = res.json || {};
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #294.
      return ctxLib.textResult({ id: m.id, iid: m.iid, title: m.title, state: m.state });
    });
  },
};
