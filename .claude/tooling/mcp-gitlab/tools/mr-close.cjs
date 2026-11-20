// VENDORED from agent-core@v2.35.1 — do not edit here; open a task in agent-core
/*
 * tools/mr-close.cjs — the "mr_close" tool (#415, the single Task of
 * #406). The Architect owns the MR lifecycle, but until this tool existed
 * the server exposed no terminal operation other than mr_merge: mr_update
 * changes title/description only, item_close covers Task/Issue, not an MR.
 * An MR that must NOT be merged — superseded, abandoned, opened by mistake
 * — had no exit through the server, and field-notes.md §6 plus the
 * gitlab-fence hook correctly deny the `glab` fallback. This module is
 * that missing exit, mirroring item-close.cjs's own refusal discipline.
 *
 * TWO DISTINCT REFUSAL MESSAGES, NOT ONE GENERIC "NOT OPEN" (this Task's
 * own spec): an MR already merged and an MR already closed are different
 * facts about the world, and a caller deciding what to do next needs to
 * know which one it is looking at — collapsing them into one message would
 * throw that information away for no reason.
 *
 * CLOSE IN ONE REQUEST — no read-then-write window for the MUTATION
 * itself: the state read (GET) that decides which refusal message applies
 * is a leg check, exactly like mr-merge.cjs's own leg checks read the MR
 * first before deciding whether to act at all; once every leg has passed,
 * the actual state change is a single PUT with `state_event: 'close'}`,
 * the same GitLab-native field milestone-close.cjs/item-close.cjs already
 * use for their own single-PUT close.
 *
 * SOURCE-BRANCH REMOVAL AND LOCAL GIT CLEANUP ARE REPORTED, NEVER
 * PERFORMED — exactly the discipline mr-merge.cjs's own header states for
 * the identical concern. Unlike a merge, GitLab's own close action never
 * deletes the source branch regardless of project settings — there is no
 * force_remove_source_branch/remove_source_branch flag on a close response
 * to read at all — so this tool's own success result names the branch it
 * did NOT delete directly, rather than surfacing a GitLab-reported flag
 * that a close response simply does not carry.
 *
 * REOPENING A CLOSED MR IS DELIBERATELY OUT OF SCOPE (#406: "no measured
 * need") — this module implements close only, never a reopen path.
 *
 * ARCHITECT-ONLY (workflow.md §6: marking an MR ready and merging it is the
 * Architect's own action; closing one it must never merge is the same
 * authority over the same object). Routed into policy.cjs's
 * ARCHITECT_ONLY_TOOLS in the SAME commit that adds this module.
 *
 * Connection facts (host/projectId/role/secretsDir) come from the session's
 * own environment, via ../context.cjs — never a "tools/call" argument
 * (#258, session identity). This tool's inputSchema carries no such
 * property; a stray one in a caller's arguments object is simply unread.
 */

'use strict';

const ctxLib = require('../context.cjs');

function refusal(rule, reason, extra) {
  const payload = Object.assign({ rule, reason }, extra || {});
  return { isError: true, content: [{ type: 'text', text: `ERROR: mr_close refused (${rule}): ${reason}\n${JSON.stringify(payload)}` }] };
}

module.exports = {
  name: 'mr_close',
  description:
    'Closes a merge request in one request — no read-then-write window for the mutation itself. Refuses if the ' +
    'MR is not currently open, naming which state it is actually in — already merged, or already closed, as two ' +
    'distinct messages, never one generic "not open". Source-branch removal and local git cleanup are reported, ' +
    "never performed: GitLab's own close action never removes the source branch (unlike a merge), so the success " +
    'result names the branch it did NOT delete. Reopening a closed MR is out of scope — no tool in this family ' +
    'does that.',
  inputSchema: {
    type: 'object',
    properties: {
      mrIid: { type: 'integer', description: 'The merge request iid to close.' },
    },
    required: ['mrIid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.mrIid) || a.mrIid <= 0) {
      return refusal('args', '"mrIid" must be a positive integer.');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const mrPath = ctxLib.projectPath(projectId, `/merge_requests/${a.mrIid}`);

      let current;
      try {
        current = await client.rest({ method: 'GET', path: mrPath });
      } catch (err) {
        return refusal('mr-state', `could not fetch MR !${a.mrIid}: ${err.message}`);
      }
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — this read is the SAME GET .../merge_requests/:iid
      // endpoint violationsForRestMergeRequest already checks (state,
      // source_branch), no new field.
      const mr = current.json;

      // ---- leg: MR must still be open — two DISTINCT refusal messages,
      // never one generic "not open" (this Task's own spec).
      if (mr.state === 'merged') {
        return refusal('mr-state', `MR !${a.mrIid} is already merged — nothing to close.`);
      }
      if (mr.state === 'closed') {
        return refusal('mr-state', `MR !${a.mrIid} is already closed — nothing to close.`);
      }
      if (mr.state !== 'opened') {
        // Belt-and-braces: any other GitLab-reported state (e.g. "locked")
        // is neither of the two named cases above and is refused too,
        // rather than silently falling through to a close attempt.
        return refusal('mr-state', `MR !${a.mrIid} is not open (state: "${mr.state}") — nothing to close.`);
      }

      // ---- the coupled action: ONE PUT, state_event: 'close'. No second
      // request and no separate branch/label mutation.
      let res;
      try {
        res = await client.rest({ method: 'PUT', path: mrPath, body: { state_event: 'close' } });
      } catch (err) {
        return refusal('close', `GitLab rejected closing MR !${a.mrIid}: ${err.message}`);
      }

      const closed = res.json || {};
      if (closed.state !== 'closed') {
        return refusal(
          'close',
          `GitLab still reports MR !${a.mrIid} as "${closed.state}", not "closed", after the close request — refusing to report success.`,
        );
      }

      return {
        isError: false,
        content: [
          {
            type: 'text',
            text:
              `OK: mr_close closed !${a.mrIid} (state: ${closed.state}). Source branch ` +
              `"${closed.source_branch}" was NOT deleted by this call — GitLab's own close action never removes ` +
              'the source branch, unlike a merge — and local git cleanup was NOT performed either; check before ' +
              'assuming either way.',
          },
        ],
      };
    });
  },
};
