// VENDORED from agent-core@v2.48.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/work-continuity.cjs — the reads and the one decision shared by the tools that keep a parent
 * Issue from hanging without an open Task: `item_close` (explicit `parentOutcome` on the last open child's close),
 * `status_transition` (no `issue::planned` without an open child Task) and `work_item_update` (no re-parenting of
 * the last open child out of a planned Issue). Owns only the hierarchy reads and `parentOutcome` validation; the
 * parent's own close gates stay in item-close.cjs, where the close path lives. Never auto-discovered as a tool.
 */

'use strict';

const wi = require('../../work-items.cjs');

const MAX_SUPERSEDED_BY = 20;

const PARENT_OUTCOME_SCHEMA = {
  type: ['string', 'object'],
  // supersededBy: one iid or an array of iids. The array's entry type, its 1-20 length and its distinctness are all
  // checked by parseParentOutcome (one refusal naming the problem): this schema dialect has no maxItems/uniqueItems,
  // and an "items" declaration would only restate the entry check at a cost in the size-budgeted tools/list payload.
  properties: { next: { type: 'integer' }, supersededBy: { type: ['integer', 'array'] } },
  additionalProperties: false,
  description:
    'Task arm. Required when the Task is its parent\'s last open child: "close", {"next": <open Task of the same ' +
    'parent>} or {"supersededBy": <open Issue iid or array of 1-20 distinct iids>}. Optional if other children are open ' +
    '("close" and supersededBy refused); refused without a parent.',
};

/** The open children of a raw work-item node, as `{iid, title}` with a numeric iid. */
function openChildrenOf(node) {
  const { children } = wi.parseWidgets(node);
  return (children || [])
    .filter((c) => c.state === wi.GRAPHQL_STATE_OPEN)
    .map((c) => ({ iid: Number(c.iid), title: c.title }));
}

/**
 * Shape-checks a `parentOutcome` value: absent, the string "close", or an object `{next: <positive integer>}` or
 * `{supersededBy: <positive integer or array of 1-20 distinct positive integers>}` (that one key only; an integer is a
 * one-element array). Returns `{ok:true, mode:'none'|'close'|'next'|'superseded', next?, supersededBy?}` (`supersededBy`
 * always an array) or `{ok:false, reason}`.
 */
function parseParentOutcome(value) {
  if (value === undefined) return { ok: true, mode: 'none' };
  if (value === 'close') return { ok: true, mode: 'close' };
  if (value && typeof value === 'object' && !Array.isArray(value) && Number.isInteger(value.next) && value.next > 0 && value.supersededBy === undefined) {
    return { ok: true, mode: 'next', next: value.next };
  }
  if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 1 && Array.isArray(value.supersededBy)) {
    const list = value.supersededBy;
    let problem = null;
    if (list.length === 0) problem = 'the array is empty';
    else if (list.length > MAX_SUPERSEDED_BY) problem = `the array has ${list.length} entries`;
    else if (list.some((n) => !Number.isInteger(n) || n <= 0)) problem = 'an entry is not a positive integer';
    else if (new Set(list).size !== list.length) problem = 'the array holds a duplicate';
    if (problem) {
      return {
        ok: false,
        reason:
          `"parentOutcome" {"supersededBy": [...]} must be an array of 1 to ${MAX_SUPERSEDED_BY} distinct positive integers (iids of open Issues) — ${problem}; ` +
          `got ${JSON.stringify(value)} — nothing was written`,
      };
    }
    return { ok: true, mode: 'superseded', supersededBy: list.slice() };
  }
  if (
    value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 1 &&
    Number.isInteger(value.supersededBy) && value.supersededBy > 0
  ) {
    return { ok: true, mode: 'superseded', supersededBy: [value.supersededBy] };
  }
  return {
    ok: false,
    reason:
      `"parentOutcome" must be "close", {"next": <iid of an open Task of the same parent>} or ` +
      `{"supersededBy": <iid of an open Issue, or an array of 1 to ${MAX_SUPERSEDED_BY} distinct iids>} — got ${JSON.stringify(value)}` +
      // The sentence belongs to the supersededBy refusals only (a shape naming supersededBy, valid or not).
      (value && typeof value === 'object' && !Array.isArray(value) && 'supersededBy' in value ? ' — nothing was written' : ''),
  };
}

/**
 * Checks that `nextIid` is an open Task, a child of `parentIid` and not the Task being closed. Reads the item itself
 * (a hierarchy child list cannot tell a nonexistent iid from one under another parent). Returns `{ok:true}` or
 * `{ok:false, reason}` naming what is wrong.
 */
async function validateNextTask(client, fullPath, { taskIid, parentIid, nextIid }) {
  const hint = 'pass an open Task of the same parent as "next" (work_item_create with "parent" files one)';
  if (nextIid === taskIid) {
    return { ok: false, reason: `parentOutcome.next #${nextIid} is the Task being closed itself — ${hint}` };
  }
  const nextNode = await wi.fetchWorkItemNodeByIid(client, fullPath, nextIid);
  if (!nextNode) return { ok: false, reason: `parentOutcome.next #${nextIid} does not exist on this project — ${hint}` };
  const type = nextNode.workItemType && nextNode.workItemType.name;
  if (type !== 'Task') {
    return { ok: false, reason: `parentOutcome.next #${nextIid} is a "${type}", not a Task — ${hint}` };
  }
  if (nextNode.state !== wi.GRAPHQL_STATE_OPEN) {
    return { ok: false, reason: `parentOutcome.next #${nextIid} is already "${nextNode.state}", not open — ${hint}` };
  }
  const { parent } = wi.parseWidgets(nextNode);
  if (!parent || Number(parent.iid) !== parentIid) {
    return {
      ok: false,
      reason: `parentOutcome.next #${nextIid} is not a child of parent #${parentIid} (its parent is ${parent ? `#${parent.iid}` : 'none'}) — ${hint}`,
    };
  }
  return { ok: true };
}

module.exports = { PARENT_OUTCOME_SCHEMA, openChildrenOf, parseParentOutcome, validateNextTask };
