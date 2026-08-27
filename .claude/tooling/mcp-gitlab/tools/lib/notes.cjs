// VENDORED from agent-core@v2.0.2 — do not edit here; open a task in agent-core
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
 * `listNotes` fetches a single page (`per_page=100`, oldest first). A Task
 * accumulating more than 100 notes before its report closes is not handled
 * by this Task's own scope (#254's Scope names three report operations, two
 * park operations and two free-prose comment operations — pagination across
 * that volume is a genuine limitation, flagged here rather than silently
 * assumed away, and left for a follow-up if it is ever hit in practice).
 */

'use strict';

function listNotes(client, projectId, taskIid) {
  return client
    .rest({
      method: 'GET',
      path: `/projects/${projectId}/issues/${taskIid}/notes`,
      query: { per_page: 100, sort: 'asc', order_by: 'created_at' },
    })
    .then((res) => (Array.isArray(res.json) ? res.json : []));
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
