// VENDORED from agent-core@v2.11.0 — do not edit here; open a task in agent-core
/*
 * tools/park-answer.cjs — `park_answer`: posts the `kekrop-task-park/1`
 * answer comment (#254, `core/workflow.md`'s "comment channel" section).
 * Either the user's own words, or the Architect recording them from chat on
 * the user's behalf with `recordedFromChat: true` — so a reader can always
 * tell the two apart. Architect-only — see report-open.cjs's header for the
 * permission-matrix reasoning this shares with every other tool in this
 * family.
 *
 * ALSO ADDS `handoff::answered` (#341, core/workflow.md §11's scope item 2)
 * — the tool-side half of the label pair modelled on `handoff::done`. THIS
 * IS NOT THE SAME COUPLING `handoff-accept.cjs`/`status-transition.cjs` use
 * (rework r1, #341 — an earlier revision of this comment claimed it was,
 * which was wrong and is corrected here). Those two achieve atomicity with
 * ONE REST PUT (`add_labels`+`remove_labels` in a single request body, no
 * window in which only one half has landed). Here `createNote` (POST
 * `/notes`, below) and `wi.patchIssue` (PUT `/issues/:iid`) are TWO
 * SEPARATE, SEQUENTIAL HTTP CALLS with no rollback between them — GitLab's
 * REST API has no endpoint that posts a note and patches labels in one
 * request, so a genuinely atomic version of this tool does not exist to
 * write.
 *
 * FAILURE WINDOW: if `createNote` succeeds and the following `patchIssue`
 * then fails (network blip, transient 5xx, a bad label name), the Task is
 * left with the answer comment posted but `handoff::answered` NOT set — the
 * caller sees this immediately, though: `withClient` (lib/handler-utils.cjs)
 * turns the thrown error into an `isError: true` tool result, so the failure
 * is never silent at the call site itself. It is a defect ONLY if that
 * result is ignored and nobody revisits the Task.
 *   RECOVERY: NOT `label_add` — checked, not assumed, and re-verified against
 *   the actual functions after #345 landed (rework r2, #341): `label_add`/
 *   `label_remove` (tools/lib/user-label-guard.cjs's `structuralFamilyOf`)
 *   and `work_item_update`/`work_item_create`'s own "labels" input ALL
 *   structurally refuse the entire `handoff::` family on purpose — but this
 *   is a fact ABOUT #345, not a timeless property of this tool family. Before
 *   #345, `work_item_update`/`work_item_create` never imported
 *   `structuralFamilyOf` at all; their own hand-typed check covered only
 *   `kind::`/`status::`/`issue::`/`repo::`/`blocked`, so
 *   `work_item_update({iid, labels: ['handoff::answered']})` would have gone
 *   straight through as an ordinary user label (found by the Reviewer of this
 *   very MR, rework r1, while checking an earlier version of this claim that
 *   asserted the refusal without having checked it — then closed by #345,
 *   which made every one of the four label-writing tools consult ONE shared
 *   `structuralFamilyOf`). That guard's own header names
 *   `handoff_signal`/`handoff_accept` as the family's dedicated operations —
 *   neither one touches `handoff::answered` at all. This tool's own
 *   `patchIssue` call is therefore, as of #345, the ONLY path in this whole
 *   MCP family that can set `handoff::answered` — so today there is NO
 *   in-family tool to recover with if it fails after the note has already
 *   posted. The only real recovery is outside this tool family: a
 *   human/Architect sets the label directly in the tracker's own web UI
 *   (its label picker has no such guard), or an escape-hatch API call.
 *   NEVER re-call `park_answer` to "recover": `createNote` already
 *   succeeded and is not idempotent, so a retry through this tool would
 *   post a second, duplicate answer comment. (This gap — no dedicated
 *   "just set handoff::answered" tool — is a real capability hole, flagged
 *   as a Follow-up rather than closed here: building one is outside this
 *   Task's own scope, which is documenting the existing failure honestly,
 *   not adding new tool surface.)
 *   DETECTION on the `recordedFromChat: true` path specifically: the
 *   `parked-tasks.cjs` SessionStart hook ordinarily leans on "the parked
 *   Task's newest comment is from a non-agent author" to catch a forgotten
 *   label even without this tool's help — but that check is worthless here,
 *   because a chat-transcribed answer's note is authored by the Architect's
 *   own agent identity, never the user's. The hook therefore also looks for
 *   its OWN schema: a Task's newest comment parses as a `kekrop-task-park/1`
 *   answer (any author) while `handoff::answered` is absent — that pattern
 *   is this failure's actual signature, independent of who posted the note.
 *
 * A quick-action line (`/label ~"handoff::answered"`) folded into the note
 * body was considered and rejected — a decision, not a proven impossibility
 * (rework r2, #341: an earlier version of this comment overclaimed the
 * opposite, calling it a "deterministic, code-level contradiction... not
 * something that needed a live round trip to rule out", which the Reviewer
 * correctly read as stronger than the code actually supports). `notes.cjs`'s
 * `createNote` does pass `verify` to `gitlab.cjs`'s `performVerification`,
 * but that function is NOT byte-exact by default: `createNote` supplies no
 * `transform` for its check, so the comparison falls back to
 * `predictStoredValue`, which already tolerates two known GitLab-side
 * rewrites (CR stripped, all trailing newlines stripped) — and
 * `performVerification` documents a genuine per-check `transform` escape
 * hatch for a field whose server-side rewrite differs from that default —
 * used today by `release-create.cjs`, which passes its own `transform:
 * stripCR` because a Release description was established empirically
 * (Task #282) to receive NEITHER note-body transformation (byte-for-byte,
 * trailing newlines included), unlike a Milestone title (trailing newlines
 * stripped, CR preserved) or a note body (both stripped). A `transform`
 * that additionally predicted GitLab's quick-action stripping is therefore
 * not ruled out by this module's own code the way the earlier wording
 * claimed.
 * What IS still true, and is why this route is rejected here rather than
 * built: GitLab's exact quick-action stripping behaviour (whether it removes
 * only the command line, a trailing blank line with it, or behaves
 * differently depending on where in the body the line sits or what other
 * quick actions share the note) was never exercised live against this
 * tracker — doing so would require either applying an unrelated real label
 * as a side effect, or the not-yet-provisioned `handoff::answered` label,
 * whose creation is deliberately the Architect's own step (`labels.cjs`'s
 * `labels_ensure`), not this tool's to pre-empt by accident. Writing a
 * `transform` to predict an unobserved server behaviour would be exactly the
 * kind of unverified code-level claim this rework round exists to stop
 * making. Two sequential calls, honestly described as non-atomic, stays the
 * answer here — a pragmatic choice given the cost of finding out, not a
 * closed door.
 *
 * Additive-only and idempotent on the label side, the same as
 * `handoff-signal.cjs`'s own `add_labels`: re-answering a Task that already
 * carries the label sends a harmless duplicate `add_labels`, never an error.
 * No Task/Issue type check is added here — `park_ask.cjs`, this tool's own
 * sibling, has never asserted one either, and `taskIid`'s own name is
 * already the contract (only a Task ever carries `status::awaiting-answer`
 * to begin with, workflow.md §3).
 */

'use strict';

const { createNote } = require('./lib/notes.cjs');
const { validateAnswerArgs, renderAnswer } = require('./lib/park-schema.cjs');
const { errorResult, okResult, withClient } = require('./lib/handler-utils.cjs');
const wi = require('../work-items.cjs');

const HANDOFF_ANSWERED = 'handoff::answered';

module.exports = {
  name: 'park_answer',
  description:
    'Record a chat answer here BEFORE acting on it in any way — the tracker, not the transcript, is the ' +
    'source of truth. ' +
    'Posts the kekrop-task-park/1 answer comment on a Task, then adds handoff::answered — the direction signal ' +
    'read against status::awaiting-answer, modelled on handoff::done. These are two sequential HTTP calls, not ' +
    'one atomic request: if the label add fails after the note has posted, this call returns isError:true so the ' +
    'failure is never silent, and the Task is left with the answer comment but no handoff::answered. No other ' +
    'tool in this family can set handoff::answered (as of #345, label_add/label_remove/work_item_update/' +
    'work_item_create all consult one shared structural-family guard and refuse the handoff:: family on ' +
    'purpose) — recovery needs a human/Architect action in the tracker itself, never a ' +
    "retry of park_answer (it would duplicate the answer comment, since createNote is not idempotent). Set " +
    'recordedFromChat:true only when the Architect is transcribing the user\'s answer from chat, never for the ' +
    "user's own written comment. Refuses empty text.",
  inputSchema: {
    type: 'object',
    properties: {
      taskIid: { type: 'integer' },
      text: { type: 'string' },
      recordedFromChat: { type: 'boolean' },
    },
    required: ['taskIid', 'text'],
    additionalProperties: false,
  },
  handler: withClient(async (client, ctx, args) => {
    const { taskIid, text, recordedFromChat } = args;
    if (!Number.isInteger(taskIid) || taskIid <= 0) {
      return errorResult('taskIid is required and must be a positive integer');
    }
    const validation = validateAnswerArgs({ text, recordedFromChat });
    if (!validation.ok) return errorResult(`${validation.rule}: ${validation.reason}`);

    const answered = new Date().toISOString();
    const body = renderAnswer({ taskIid, text, answered, recordedFromChat: validation.recordedFromChat });
    const note = await createNote(client, ctx.projectId, taskIid, body);
    await wi.patchIssue(client, ctx.projectId, taskIid, { addLabels: [HANDOFF_ANSWERED] });
    return okResult({ noteId: note.id, answered, handoffAnswered: true });
  }),
};
