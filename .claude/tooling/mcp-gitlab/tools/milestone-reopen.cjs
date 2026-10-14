// VENDORED from agent-core@v2.15.2 — do not edit here; open a task in agent-core
/*
 * tools/milestone-reopen.cjs — reopens a closed milestone (the inverse of
 * milestone_close, #788). It exists because a closed milestone's title cannot
 * be reused by milestone_create (GitLab rejects the duplicate) and
 * milestone_update never touches state, so no other tool moves a milestone
 * from closed back to active.
 *
 * An already-active milestone is a success that sends no write: the caller
 * asked for "active" and it is, so a PUT would only add noise.
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'milestone_reopen',
  description: 'Reopens a closed milestone (state_event=activate). A milestone that is already active succeeds and is reported as already active, with no write sent.',
  inputSchema: {
    type: 'object',
    properties: {
      milestoneId: { type: 'integer', description: 'Numeric milestone id.' },
    },
    required: ['milestoneId'],
    additionalProperties: false,
  },
  async handler(args) {
    const milestoneId = args && args.milestoneId;
    if (!Number.isInteger(milestoneId) || milestoneId <= 0) {
      return ctxLib.refusedResult('milestone_reopen requires a positive integer "milestoneId"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const path = ctxLib.projectPath(projectId, `/milestones/${milestoneId}`);

      const current = (await client.rest({ method: 'GET', path })).json || {};
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #294.
      if (current.state === 'active') {
        return ctxLib.textResult({
          id: current.id, iid: current.iid, title: current.title, state: current.state, alreadyActive: true,
        });
      }

      const res = await client.rest({ method: 'PUT', path, body: { state_event: 'activate' } });
      const m = res.json || {};
      // New field read here? Same contract-check note as above (#294).
      return ctxLib.textResult({ id: m.id, iid: m.iid, title: m.title, state: m.state, alreadyActive: false });
    });
  },
};
