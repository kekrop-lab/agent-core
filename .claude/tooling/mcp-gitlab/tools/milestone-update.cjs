// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/milestone-update.cjs — `milestone_update` (#593). Edits an EXISTING
 * milestone's "title" and/or "description" — the missing repair path found
 * live when a milestone description needed refining mid-cycle (the SemVer
 * rationale `project_params.md` §9 requires living in the milestone
 * description) and no tool could touch it once the milestone already
 * existed: `milestone_create` only ever sets it at creation time, and
 * `milestone_rename` (this Task's own predecessor, see below) wrote `title`
 * only.
 *
 * AT LEAST ONE OF `title`/`description` IS REQUIRED — the same
 * "nothing to update" refusal `release_update.cjs`/`mr_update.cjs` already
 * use for their own optional-field pairs, rather than silently sending an
 * empty PUT.
 *
 * STATE AND ASSIGNMENTS ARE NEVER TOUCHED, BY CONSTRUCTION — the PUT body
 * this module sends carries only `title`/`description`, never `state_event`
 * (that stays `milestone_close`'s own exclusive act) and never any
 * item-assignment field (GitLab's milestone endpoint has none: which
 * issues/Tasks carry a milestone is written from the ITEM side, never from
 * here). A milestone may therefore be updated regardless of whether it is
 * currently open or closed — deliberately, mirroring `milestone_rename`'s
 * own precedent of never checking `state` at all, since editing a shipped
 * milestone's own description (e.g. to fix or extend the recorded
 * SemVer/scope rationale after the cut) is exactly the kind of edit this
 * tool exists for and a closed milestone is the more likely target, not the
 * less.
 *
 * `milestone_rename` REMOVED IN THE SAME CHANGE, NOT KEPT ALONGSIDE — #593's
 * own open point, settled here: a thin `milestone_rename` wrapper next to a
 * strictly more capable `milestone_update` would duplicate a capability with
 * no distinguishing reason, and this repository treats an unexplained
 * duplicate the same as an unexplained gap. The consequence is carried in
 * full: `policy.cjs`'s `ARCHITECT_ONLY_TOOLS` swaps the name (same class,
 * same authority — no policy change), `docs/mcp-gitlab.md`'s milestone list
 * is updated, and this is the recorded adoption note the change carries
 * forward. the release plan's milestone-reconciled step's own "(or rename the pre-created
 * best-guess one, preserving its assignments)" needs NO wording change: it
 * never named a tool, only the operation — renaming a milestone (giving it a
 * new `title`) remains exactly as true through `milestone_update`'s own
 * `title` field.
 */

'use strict';

const ctxLib = require('../context.cjs');

module.exports = {
  name: 'milestone_update',
  description:
    'Updates an EXISTING milestone\'s "title" and/or "description" — at least one required. Never touches ' +
    '"state" (open/closed stays exactly as it was — that is milestone_close\'s own separate act) or which ' +
    'items carry this milestone (GitLab\'s milestone endpoint has no such field; assignment is written from ' +
    'the item side). Works regardless of whether the milestone is currently open or closed.',
  inputSchema: {
    type: 'object',
    properties: {
      milestoneId: { type: 'integer', description: 'Numeric milestone id.' },
      title: { type: 'string', description: 'New title. Optional — omit to leave unchanged. At least one of "title"/"description" is required.' },
      description: {
        type: 'string',
        description: 'New description. Optional — omit to leave unchanged. At least one of "title"/"description" is required.',
      },
    },
    required: ['milestoneId'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.milestoneId) || a.milestoneId <= 0) {
      return ctxLib.refusedResult('milestone_update requires a positive integer "milestoneId"');
    }
    const wantsTitle = typeof a.title === 'string' && a.title.trim() !== '';
    const wantsDescription = typeof a.description === 'string' && a.description.trim() !== '';
    if (!wantsTitle && !wantsDescription) {
      return ctxLib.refusedResult('milestone_update requires at least one of "title"/"description" — nothing to update');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const milestonePath = ctxLib.projectPath(projectId, `/milestones/${a.milestoneId}`);

      const body = {};
      if (wantsTitle) body.title = a.title;
      if (wantsDescription) body.description = a.description;

      // Post-write verify (#282, gitlab.cjs's own verify mechanic) —
      // multi-field shape (release-update.cjs's own precedent) so a combined
      // title+description update verifies both fields off the ONE re-fetch.
      // Neither check carries an explicit "transform": "title" reuses the
      // same empirically-confirmed default (trailing-newline-only stripping)
      // milestone_create/milestone_rename already relied on for this exact
      // field; "description" has no live evidence of its own either way, so
      // it falls back to the identical default note-body prediction rather
      // than guessing a Release-description-shaped exemption with nothing to
      // back it.
      const checks = [];
      if (wantsTitle) checks.push({ field: 'title', expected: a.title, extract: (json) => json.title });
      if (wantsDescription) checks.push({ field: 'description', expected: a.description, extract: (json) => json.description });

      const res = await client.rest({
        method: 'PUT',
        path: milestonePath,
        body,
        verify: { refetch: { method: 'GET', path: milestonePath }, checks },
      });
      const m = res.json || {};
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #294.
      return ctxLib.textResult({ id: m.id, iid: m.iid, title: m.title, description: m.description, state: m.state });
    });
  },
};
