// VENDORED from agent-core@v2.54.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/requirements-close-guard.cjs — the empty-requirement-field guard of `item_close` on an Issue
 * (MCP-WI-38, MCP-WI-39; Task #1049). Where the requirements layer is configured, an Issue whose requirement
 * field is `[]` and that has at least one `kind::requirements` child Task (open or closed) closes only when the
 * caller names, as `requirementsRejectedNoteId`, an existing comment on that Issue — the record of the owner's
 * rejection. The guard is evaluated BEFORE any write, on a direct Issue close and for a Task's
 * `parentOutcome: "close"` alike, and lifts nothing else: the requirement check (`requirements-layer.cjs`
 * `checkClose`) runs first and is never skipped by the note id (MCP-WI-27).
 *
 * Called only after `checkClose` passed with the layer active and an explicit `[]` field, so this module never
 * decides whether the layer is configured: an absent field is refused by `checkClose` (MCP-WI-23) and a
 * non-empty one is not guarded. Read-only; every failed read fails CLOSED (never "no children", never "note found").
 */

'use strict';

const wi = require('../../work-items.cjs');
const { listNotes } = require('./notes.cjs');
const { RULE, refuse } = require('./requirements-field.cjs');

const REQUIREMENTS_KIND_LABEL = 'kind::requirements';

/** The iids of `childIids` that carry `kind::requirements`, open or closed. Throws on a failed read. */
async function requirementsChildrenOf(client, projectId, childIids) {
  if (childIids.length === 0) return [];
  const wanted = new Set(childIids.map(Number));
  const labelled = await wi.listIssues(client, projectId, { state: 'all', labels: [REQUIREMENTS_KIND_LABEL] });
  return labelled.map((i) => Number(i.iid)).filter((iid) => wanted.has(iid)).sort((a, b) => a - b);
}

/**
 * @param {{iid:number, childIids:number[], noteId?:number}} p `childIids`: every hierarchy child of the Issue, any state.
 * Resolves `{ok:true, rule, guarded:false}` (no `kind::requirements` child), `{ok:true, rule, guarded:true,
 * requirementsRejectedNoteId}` (a comment on the Issue was named), or a refusal that writes nothing.
 */
async function checkEmptyFieldGuard(client, projectId, { iid, childIids, noteId }) {
  const what = `Issue #${iid} cannot be closed`;
  let children;
  try {
    children = await requirementsChildrenOf(client, projectId, childIids);
  } catch (err) {
    return refuse(`${what}: the kind::requirements children could not be read (${err && err.message ? err.message : err}) — refusing rather than reading "could not tell" as "none"`, {
      iid,
      case: 'requirements-children-unreadable',
    });
  }
  if (children.length === 0) return { ok: true, rule: RULE, guarded: false };

  if (noteId !== undefined) {
    let notes;
    try {
      notes = await listNotes(client, projectId, iid);
    } catch (err) {
      return refuse(`${what}: the comments of the Issue could not be read to verify requirementsRejectedNoteId (${err && err.message ? err.message : err}) — nothing was written`, {
        iid,
        case: 'rejected-note-unreadable',
      });
    }
    // A system note (a label or state change) is no comment, so it can never be the owner's recorded rejection.
    if (notes.some((n) => n && n.id === noteId && !n.system)) {
      return { ok: true, rule: RULE, guarded: true, requirementsRejectedNoteId: noteId };
    }
    return refuse(
      `${what}: requirementsRejectedNoteId ${noteId} names no comment on Issue #${iid}; pass the id of the comment on this Issue that records the owner's rejection`,
      { iid, case: 'rejected-note-not-on-issue', requirementsRejectedNoteId: noteId },
    );
  }

  return refuse(
    `${what}: its requirement field is empty ([]) and it has kind::requirements child Task(s) ${children.map((c) => `#${c}`).join(', ')}; ` +
      'either list the requirement IDs the Issue delivers with work_item_update (requirements), or, when the owner rejected the feature, ' +
      'record the rejection as a comment on this Issue quoting the owner and pass its id as requirementsRejectedNoteId. Nothing was written',
    { iid, case: 'empty-field-requirements-children', children },
  );
}

module.exports = { checkEmptyFieldGuard, REQUIREMENTS_KIND_LABEL };
