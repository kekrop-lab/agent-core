// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
/*
 * tools/mr-thread-create.cjs — the "mr_thread_create" tool (#255, child of
 * the mcp-gitlab server Issue #248). Creates one MR discussion thread,
 * either positioned (inline, anchored to a diff line) or file-level
 * (unpositioned) — docs/gitlab-field-lessons.md documents the shell-era
 * recipe this tool replaces.
 *
 * The known failure this whole family exists to close: `glab api -f
 * "position[...]=..."` does NOT error on a malformed nested position — it
 * silently posts a plain, unpositioned note instead of a real inline
 * DiffNote. This tool avoids the underlying cause entirely (gitlab.cjs sends
 * a real nested JSON body, never a flattened `-f` shell argument), and still
 * closes the loop the field notes insist on: WHEN AN ANCHOR WAS REQUESTED,
 * the created note's `type` is asserted to be `DiffNote` — a plain
 * unpositioned note (`type: null`) fails this call outright, even though the
 * POST itself already succeeded and cannot be undone by this tool. Reporting
 * success for a silently-dropped anchor is exactly the defect this exists to
 * prevent.
 *
 * The `position` object is built from the MR's OWN `diff_refs` (fetched
 * here, GET .../merge_requests/:iid), never guessed — tools/lib/mr-support.cjs's
 * buildPosition().
 *
 * Byte safety (invariants 2-4) is delegated to gitlab.cjs's own `verify`
 * mechanic; this tool adds invariant 1 (refusing a NUL byte) itself.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity). This tool's inputSchema carries no such
 * property; a stray one in a caller's arguments object is simply unread.
 */

'use strict';

const ctxLib = require('../context.cjs');
const { buildPosition } = require('./lib/mr-support.cjs');

const NUL = String.fromCharCode(0);

module.exports = {
  name: 'mr_thread_create',
  description:
    'Creates one MR discussion thread. Give "position" for an inline thread anchored to a diff line (built ' +
    'from the MR\'s own diff_refs); omit it for a file-level (unpositioned) thread. When "position" is given, ' +
    'the created note\'s type MUST come back as DiffNote — a plain unpositioned note (type: null) fails this ' +
    'call, since that means the anchor was silently dropped.',
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request iid to comment on.' },
      body: { type: 'string', description: 'The note text.' },
      position: {
        type: 'object',
        description: 'Give this for an inline (positioned) thread anchored to a diff line; omit for a file-level thread.',
        properties: {
          newPath: { type: 'string', description: 'The file path on the new (head) side of the diff.' },
          newLine: { type: 'integer', description: 'The line number on the new (head) side of the diff.' },
          oldPath: { type: 'string', description: 'Optional — defaults to newPath.' },
          oldLine: { type: 'integer', description: 'Optional — omit for a purely-added line.' },
        },
        required: ['newPath', 'newLine'],
        additionalProperties: false,
      },
    },
    required: ['mrIid', 'body'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    if (!Number.isInteger(a.mrIid) || a.mrIid <= 0) return refusal('"mrIid" must be a positive integer.');
    if (typeof a.body !== 'string' || a.body.trim() === '') return refusal('"body" is required.');
    if (a.body.indexOf(NUL) !== -1) {
      return refusal('body must not contain a NUL byte.');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      const wantsPosition = a.position !== undefined && a.position !== null;
      let position;
      if (wantsPosition) {
        let mrRes;
        try {
          mrRes = await client.rest({ method: 'GET', path: ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}`) });
        } catch (err) {
          return refusal(`could not fetch the MR's diff_refs: ${err.message}`);
        }
        // New field read here (mrRes.json)? scripts/contract-check.cjs's
        // violationsForRest* / violationsForWorkItems* must be re-derived
        // (see that file's own header) — #289 rework r3, line 181.
        const positionResult = buildPosition(mrRes.json.diff_refs, a.position);
        if (!positionResult.ok) return refusal(`(${positionResult.rule}) ${positionResult.reason}`);
        position = positionResult.position;
      }

      const body = wantsPosition ? { body: a.body, position } : { body: a.body };

      const res = await client.rest({
        method: 'POST',
        path: ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}/discussions`),
        body,
        verify: {
          expected: a.body,
          refetch: {
            method: 'GET',
            path: (writeJson) => ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}/discussions/${writeJson.id}`),
            extract: (json) => json.notes && json.notes[0] && json.notes[0].body,
          },
        },
      });

      const createdNote = res.json.notes && res.json.notes[0];
      if (wantsPosition && (!createdNote || createdNote.type !== 'DiffNote')) {
        return refusal(
          `an inline anchor was requested but the created note (discussion ${res.json.id}) came back as ` +
            `type=${createdNote ? JSON.stringify(createdNote.type) : 'undefined'}, not "DiffNote" — the anchor was ` +
            'silently dropped by the server. The note WAS created — resolve or ' +
            'delete it by hand if it is now a stray unpositioned note.',
        );
      }

      return {
        isError: false,
        content: [{ type: 'text', text: `OK: mr_thread_create created discussion ${res.json.id} on !${a.mrIid}${wantsPosition ? ' (DiffNote, positioned)' : ' (file-level)'}.` }],
      };
    });
  },
};

function refusal(reason) {
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_thread_create refused: ${reason}` }] };
}
