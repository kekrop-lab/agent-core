// VENDORED from agent-core@v2.0.17 — do not edit here; open a task in agent-core
/*
 * tools/lib/notes.cjs — the small, shared GitLab-notes primitives every
 * report/park/comment tool in this family (#254) is built on: list, create,
 * update. Never auto-discovered as a tool (see gitlab-context.cjs's header
 * for why a file under tools/lib/ is invisible to server.cjs's scan).
 *
 * Byte-safety and post-write verification are NOT re-implemented here — they
 * live once, in `gitlab.cjs` (#251), and every write below hands it a
 * `verify` block so a mismatched echo throws `GitlabVerificationError`
 * instead of silently landing a corrupted note.
 *
 * A Task is addressable as a GitLab Issue for the notes endpoint
 * (docs/gitlab-field-lessons.md: "Once created, a Task is addressable via REST
 * projects/:id/issues/<iid> for everything else ... iids share the issue
 * sequence") — so every function here targets `/projects/:id/issues/:iid/notes`.
 *
 * `listNotes` paginates to the end via gitlab.cjs's own `restPaginated`
 * (#330; #327's own shared helper) — oldest first. This module used to
 * fetch a single hardcoded `per_page=100` page and silently stop there; a
 * Task with a long enough conversation (report + rework rounds, park
 * question/answer pairs) could push its own report note past that
 * boundary, and every report/park tool built on `listNotes` would then
 * behave as though no report existed at all rather than reporting the
 * truncation. `restPaginated` closes that: it walks every page and throws
 * rather than truncating if its own page-guard bound is ever exhausted.
 *
 * `maxPages` (#355's sweep): optional 4th argument, passed straight through
 * to `restPaginated`'s own `opts.maxPages` — this library's own share of
 * the same dead end `pipeline_list` had: a guard-exhaustion refusal naming
 * "maxPages" with no caller-facing lever to raise it. Wired through to the
 * one caller in this family whose whole job is enumerating a Task's notes
 * for its own caller — `comments_list` (`tools/comments-list.cjs`), the
 * genuine analog of `milestone_list`/`work_item_list`. The other tools
 * built on `listNotes` (`comment_update`, `report_get`, `report_open`,
 * `report_append_dispatch`, `report_correct_mined_fields`,
 * `report_finalize`, `report_patch_dispatch`) use it only to LOCATE one
 * already-known note (the report, or a noteId the caller already supplied)
 * among a Task's own notes — never to hand the caller a list — and several
 * of them carry an explicit "do not widen this tool's own inputSchema"
 * design rule of their own (see e.g. `report-patch-dispatch.cjs`'s header:
 * "a patch operation must not become a general 'edit any part of the
 * report' tool"). Adding an unrelated pagination knob to those schemas
 * would be scope creep against that rule for a residual risk far smaller
 * than the six list-shaped readers #355 was actually filed over — a Task's
 * own comment thread would need to exceed 2000 notes (restPaginated's
 * generic safety bound) before any of them could even reach this dead end.
 * Named as a follow-up rather than silently left, not silently widened.
 */

'use strict';

const { restPaginated } = require('../../gitlab.cjs');

function listNotes(client, projectId, taskIid, maxPages) {
  const opts = {};
  if (Number.isInteger(maxPages) && maxPages > 0) opts.maxPages = maxPages;
  return restPaginated(
    client,
    `/projects/${projectId}/issues/${taskIid}/notes`,
    { sort: 'asc', order_by: 'created_at' },
    opts,
  );
}

function createNote(client, projectId, taskIid, body) {
  return client
    .rest({
      method: 'POST',
      path: `/projects/${projectId}/issues/${taskIid}/notes`,
      body: { body },
      verify: {
        expected: body,
        refetch: {
          method: 'GET',
          path: (writeJson) => `/projects/${projectId}/issues/${taskIid}/notes/${writeJson.id}`,
          extract: (json) => json.body,
        },
      },
    })
    .then((res) => res.json);
}

function updateNote(client, projectId, taskIid, noteId, body) {
  return client
    .rest({
      method: 'PUT',
      path: `/projects/${projectId}/issues/${taskIid}/notes/${noteId}`,
      body: { body },
      verify: {
        expected: body,
        refetch: {
          method: 'GET',
          path: `/projects/${projectId}/issues/${taskIid}/notes/${noteId}`,
          extract: (json) => json.body,
        },
      },
    })
    .then((res) => res.json);
}

module.exports = { listNotes, createNote, updateNote };
