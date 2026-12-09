// VENDORED from agent-core@v2.53.0 — do not edit here; open a task in agent-core
/*
 * tools/mr-look-accept.cjs — the "mr_look_accept" tool (Task #1265, part of Issue #1263; facts MCP-LOOK-1, MCP-LOOK-2).
 * Records, as one structured note on an open merge request, that the owner looked at its board and agreed: the note
 * names the head sha the tool itself read. The merge gate (tools/lib/look-accepted.cjs) refuses a merge request with a
 * baseline change until a record by the Architect identity exists whose sha is not stale.
 *
 * Architect-only (policy.cjs ARCHITECT_ONLY_TOOLS): the record is worth something only because the Architect posts it
 * after the owner agreed in conversation. The tool checks nothing about the content of the MR and never takes a sha
 * from the caller: a caller-given sha could accept a head nobody looked at.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { renderRecord } = require('./lib/look-accepted.cjs');
const { postNoteAt } = require('./lib/notes.cjs');

const SHA_RE = /^[0-9a-f]{40}$/i;

function refusal(rule, reason) {
  return ctxLib.refusedResult(`mr_look_accept refused (${rule}): ${reason}`, { rule, reason });
}

module.exports = {
  name: 'mr_look_accept',
  description:
    'Architect-only. Records "look accepted" on an open MR as one note naming the head sha this call reads (never a given one), ' +
    'after the owner looked at the board and agreed; the merge gate needs it for a baseline change. Refuses a merged or closed MR.',
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request iid.' },
    },
    required: ['mrIid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.mrIid) || a.mrIid <= 0) return refusal('args', '"mrIid" must be a positive integer.');

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const mrPath = ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}`);

      let mr;
      try {
        mr = (await client.rest({ method: 'GET', path: mrPath })).json;
      } catch (err) {
        return refusal('mr-state', `could not fetch MR !${a.mrIid}: ${err.message}`);
      }
      if (!mr || mr.state !== 'opened') {
        return refusal('mr-state', `MR !${a.mrIid} is not open (state: "${mr && mr.state}") — a look is accepted only for the head of an open MR.`);
      }
      if (typeof mr.sha !== 'string' || !SHA_RE.test(mr.sha)) {
        return refusal('sha', `MR !${a.mrIid} reported no usable head sha (${JSON.stringify(mr.sha)}).`);
      }
      const sha = mr.sha.toLowerCase();

      const body = renderRecord(sha);
      // No `verify` on the POST: a create answer without an id must reach the `note` refusal below, not die on a
      // read-back of notes/undefined (postNoteAt reads the note back only once the answer names one).
      const posted = await postNoteAt(client, `${mrPath}/notes`, body);
      if (!posted.noteCreated) {
        return refusal('note', `GitLab answered the note POST for MR !${a.mrIid} (HTTP ${posted.statusCode}) without a note id, so no record was created.`);
      }
      const noteId = posted.note.id;
      return ctxLib.textResult({ mrIid: a.mrIid, noteId, sha });
    });
  },
};
