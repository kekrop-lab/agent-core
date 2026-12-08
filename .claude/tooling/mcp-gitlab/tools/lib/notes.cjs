// VENDORED from agent-core@v2.51.0 — do not edit here; open a task in agent-core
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
 * (once created, a Task is addressable via REST
 * projects/:id/issues/<iid> for everything else; iids share the issue
 * sequence) — so every function here targets `/projects/:id/issues/:iid/notes`.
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

const { restPaginated, stripCR, GitlabRequestError, GitlabVerificationError } = require('../../gitlab.cjs');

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

/*
 * postNote — POST a note and report what GitLab answered, WITHOUT assuming
 * a note exists afterwards. `createNote` below used to hand `rest()` a
 * `verify.refetch` whose path interpolated `writeJson.id` unconditionally; a
 * create response carrying no `id` (nothing was created — see
 * comment-post.cjs's header for what was and was not measured) therefore
 * died on `GET .../notes/undefined` AFTER the POST had already succeeded.
 *
 * So the POST is sent with no `verify`, and the read-back is done here, only
 * when the response actually names a note. That read-back is the same check
 * gitlab.cjs's performVerification makes for a note body (CR stripped,
 * trailing newlines stripped, nothing looser), restated rather than shared
 * because performVerification is not exported; a mismatch throws the same
 * GitlabVerificationError.
 *
 * Returns {noteCreated: true, note} or {noteCreated: false, statusCode,
 * responseBody} — `responseBody` is the response text exactly as received
 * (`res.text`), never a re-serialization of the parsed JSON.
 */
async function postNote(client, projectId, taskIid, body) {
  return postNoteAt(client, `/projects/${projectId}/issues/${taskIid}/notes`, body);
}

// The same post-and-verify for any notes collection (an issue's, a merge request's): `notesPath` is the collection URL
// path without a trailing slash. Shared so a merge-request note tool never restates the no-id and read-back rules.
async function postNoteAt(client, notesPath, body) {
  const res = await client.rest({
    method: 'POST',
    path: notesPath,
    body: { body },
  });
  const created = res.json;
  const noteId = created && typeof created === 'object' ? created.id : undefined;
  if (!Number.isInteger(noteId)) {
    return { noteCreated: false, statusCode: res.statusCode, responseBody: res.text === undefined ? '' : res.text };
  }
  const refetched = await client.rest({
    method: 'GET',
    path: `${notesPath}/${noteId}`,
  });
  const expected = stripCR(body).replace(/\n+$/, '');
  const actualRaw = refetched.json && refetched.json.body;
  const actual = stripCR(typeof actualRaw === 'string' ? actualRaw : '');
  if (actual !== expected) {
    throw new GitlabVerificationError(
      'post-write verification failed: the stored note body does not match what was sent, after accounting ' +
        'for exactly the note-body rule (CR stripped, trailing newlines stripped) and nothing else',
      { expected, actual },
    );
  }
  return { noteCreated: true, note: created };
}

// Every caller other than comment_post still expects a note back or an error,
// never a "created nothing" answer: a create response with no note id is an
// error here, named precisely instead of surfacing as a read-back of
// `notes/undefined`.
async function createNote(client, projectId, taskIid, body) {
  const out = await postNote(client, projectId, taskIid, body);
  if (!out.noteCreated) {
    throw new GitlabRequestError(
      `GitLab REST POST /projects/${projectId}/issues/${taskIid}/notes answered HTTP ${out.statusCode} with no note id, ` +
        `so no note was created or could be verified; response body: ${out.responseBody}`,
    );
  }
  return out.note;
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

module.exports = { listNotes, postNote, postNoteAt, createNote, updateNote };
