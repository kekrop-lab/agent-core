// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
/*
 * tools/job-play.cjs — `job_play` (#427, child of the #426 audit). Plays
 * (starts) one manual job (`POST projects/:id/jobs/:job_id/play`) — the
 * confirmed gap that actually blocked the v2.0.11 release cut: the
 * `sync-instructions` job (`when: manual`) needed a human/Architect to press
 * "play" and no tool existed to do it. `job_retry` is NOT a substitute and
 * must not be made into one — on a manual job that has never run it returns
 * `HTTP 403 — Job is not retryable`, which is GitLab behaving correctly
 * (retry only ever applies to a job that already ran; play starts one that
 * never has). Architect-only (`policy.cjs`'s `ARCHITECT_ONLY_TOOLS`), same
 * authority as `job_retry`/`job_cancel`/`pipeline_retry`/`pipeline_cancel`
 * right beside it — no execution role's `ROLE_TOOL_MATRIX` entry names it:
 * playing a manual job is a release/pipeline act, not a step any execution
 * role's own work requires.
 *
 * PLAYABLE_JOB_STATUSES below is deliberately narrower than
 * `job-cancel.cjs`'s own `CANCELABLE_JOB_STATUSES` — the two operations
 * apply to disjoint slices of the same status vocabulary
 * (`scripts/contract-check.cjs`'s live-verified job status list, the same
 * source `job-cancel.cjs`'s own header cites, never re-derived from
 * documentation here): `manual` is the ordinary case (a job sitting idle,
 * waiting on a person), and `scheduled` (a delayed job with a future start
 * time) is playable too — GitLab's own "Play a job" endpoint doc is explicit
 * that calling it against a `scheduled` job forces its delayed start to run
 * immediately rather than waiting out its timer, the identical action a
 * person takes from the UI's own "play" button on either kind of job. Every
 * other status (`created`, `waiting_for_resource`, `preparing`, `pending`,
 * `running` — none of these are ever manual/delayed, they are already
 * queued or executing — plus the terminal set `success`, `failed`,
 * `skipped`, `canceled`) is refused, naming the actual status found, before
 * this module ever issues the POST — the same precheck-then-act shape
 * `job-cancel.cjs` already established, chosen deliberately over
 * `job-retry.cjs`'s bare fire-and-catch shape because this Task's own scope
 * asks explicitly for "refuse naming the job's actual status, never
 * retry-or-play by guessing".
 *
 * NOT EXTENDED WITH A RACED-FALL-THROUGH GUARD, UNLIKE `job-cancel.cjs`/
 * `pipeline-cancel.cjs`. Those two modules earned their fall-through check
 * from a LIVE-VERIFIED defect: driving the cancel POST directly against an
 * already-terminal target got back a plain 200/201 with the object
 * UNCHANGED — a genuine silent no-op. No equivalent live probe exists for
 * `play` (this role has no credential able to call an Architect-only tool
 * to produce one, and inventing the shape without a live check would be
 * exactly the "guessing" this file's own header says not to do) — GitLab's
 * documented behaviour for `POST .../jobs/:job_id/play` against a job that
 * is not (or no longer) playable is a `403 Forbidden` response, which
 * `asToolResult` already turns into a normal refused tool result, not a
 * silent success shape this module would need to detect separately. If a
 * future live check finds the same no-op-as-200 defect here, add the guard
 * then, the same way #366 added it to the two cancel tools after finding it
 * live.
 *
 * `job_variables_attributes` — GitLab's `play` endpoint accepts this
 * optional array (job-level CI/CD variable overrides for the run being
 * started) — IS DELIBERATELY NOT EXPOSED here. This Task's own scope is
 * explicit: expose it only once a caller in this repository actually needs
 * it, and record that as a deliberate decision here, not a default. No
 * caller in this repository needs it today — `sync-instructions`, the one
 * confirmed case that motivated this whole tool, is played with no variable
 * overrides at all. An unused input is a surface to get wrong (validation
 * this module would have to own for values it never actually forwards
 * correctly until exercised) for zero present benefit; add it in a later
 * Task, with its own inputSchema/validation, when a real caller names the
 * need.
 */

'use strict';

const ctxLib = require('../context.cjs');

// The two live-verified job statuses (see this file's own header) a job
// actually sits in while waiting to be played: an ordinary manual job, and
// a delayed ("scheduled") job whose own timer play forces to start early.
const PLAYABLE_JOB_STATUSES = ['manual', 'scheduled'];

module.exports = {
  name: 'job_play',
  description:
    'Plays (starts) one manual CI job by id. Refuses, naming the actual status found, if the job is not ' +
    'currently manual/scheduled (already queued, running, or already finished) rather than guessing.',
  inputSchema: {
    type: 'object',
    properties: {
      jobId: { type: 'integer', description: 'Numeric job id to play.' },
    },
    required: ['jobId'],
    additionalProperties: false,
  },
  async handler(args) {
    const jobId = args && args.jobId;
    if (!Number.isInteger(jobId) || jobId <= 0) {
      return ctxLib.refusedResult('job_play requires a positive integer "jobId"');
    }
    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();

      // Precheck — the same single-job GET job-cancel.cjs already uses. A
      // nonexistent jobId (or one outside this project — the server is
      // pinned to one project for its whole lifetime, see context.cjs's own
      // header) 404s here and asToolResult turns that into a refusal,
      // exactly like every other tool in this family.
      const current = await client.rest({
        method: 'GET',
        path: ctxLib.projectPath(projectId, `/jobs/${jobId}`),
      });
      const currentStatus = current.json && current.json.status;
      if (!PLAYABLE_JOB_STATUSES.includes(currentStatus)) {
        return ctxLib.refusedResult(
          `job ${jobId} is not playable in its current state ("${currentStatus}") — play only applies to a manual or scheduled job`,
          { jobId, status: currentStatus },
        );
      }

      const res = await client.rest({
        method: 'POST',
        path: ctxLib.projectPath(projectId, `/jobs/${jobId}/play`),
      });
      const j = res.json || {};
      // New field read here? scripts/contract-check.cjs's violationsForRest* /
      // violationsForWorkItems* must be re-derived (see that file's own
      // header) — #292. (Same field set job-retry.cjs/job-cancel.cjs already
      // read — nothing new here.)
      return ctxLib.textResult({
        id: j.id,
        name: j.name,
        status: j.status,
        webUrl: j.web_url,
      });
    });
  },
};
