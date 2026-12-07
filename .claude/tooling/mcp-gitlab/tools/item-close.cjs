// VENDORED from agent-core@v2.50.0 — do not edit here; open a task in agent-core
/*
 * tools/item-close.cjs — `item_close` (#270). This exists nowhere until
 * now: #253 explicitly deferred close/reopen out of its own scope, #252
 * never picked it up, and status_transition.cjs's own handler refuses a
 * close attempt by design ("Out of scope, DELIBERATELY" — its own header
 * comment). This module is that deferred operation.
 *
 * SINGLE-REQUEST COUPLING IS THE WHOLE POINT (same doctrine as
 * status-transition.cjs and handoff-accept.cjs, not re-argued here):
 * workflow.md §3's terminal step — "at close, the item's current status::*
 * is removed and no new one is added" — is applied TOGETHER with the
 * GitLab state change (state_event: close) in ONE PUT, via
 * work-items.cjs's own `patchIssue` (which already builds add_labels/
 * remove_labels/state_event into a single request body). Two sequential
 * calls reaching the same end state — one PUT removing the label, a second
 * closing the item — would leave a window where the Task carries a stale
 * status label on an already-closed item, or is closed with the label still
 * on; this tool never does that.
 *
 * TASK AND ISSUE, TWO DELIBERATELY DISTINCT ARMS (#270 rework r1, an
 * Architect scope extension — the former close procedure's "Parent-Issue Closure
 * Sweep": "the Architect adds issue::resolved ... closes the parent, and
 * names that closure explicitly"). This tool originally refused an Issue
 * outright; the dispatch that added that refusal explicitly said Task's
 * own terminal step (workflow.md §3) has no procedure written down for
 * Issue — that reasoning was sound at the time, and the former close procedure's own
 * closure-sweep text is the procedure this rework implements. The two arms
 * are NOT the same operation wearing two names:
 *   - Task: workflow.md §3's terminal step is REMOVAL-based — the current
 *     status::* label is removed, no new one is added (TASK_GRAPH's
 *     `removalTerminal: true`, `to: null`).
 *   - Issue: the former close procedure's own text is ADDITION-based — issue::resolved
 *     is added, and (per policy.cjs's ISSUE_GRAPH `removalTerminal: false`)
 *     it is REACHED and KEPT, not the item's terminal-and-then-empty state
 *     Task ends up in. Any prior issue::* classifier label (backlog/
 *     planned) is removed as part of the SAME coupled PUT — this is a
 *     normal in-graph edge (validated via `validateStatusTransition('issue',
 *     {from, to: 'issue::resolved'})`, never the `to: null` branch, which
 *     ISSUE_GRAPH refuses outright), not Task's removal-only terminal step.
 * Collapsing these into one code path that treats "close" as one shape
 * would silently misrepresent one of the two — kept as two branches below,
 * each with its own patchIssue call, on purpose.
 *
 * Reuses policy.cjs's validateStatusTransition('task', {from, to: null})
 * and validateStatusTransition('issue', {from, to: 'issue::resolved'})
 * UNCHANGED — the exact same graph-driven checks status_transition's own
 * handler already validates every OTHER transition against; this tool only
 * supplies the two specific `to` values (`null` for Task, `'issue::resolved'`
 * for Issue) neither of which that handler itself accepts (it refuses a
 * close attempt by design). No policy.cjs edit to either graph was needed
 * for this reuse — only ARCHITECT_ONLY_TOOLS's own comment, updated in the
 * same commit as this rework, to say the extension out loud.
 *
 * ARCHITECT-ONLY (workflow.md §3: "changes any status::*" — closing a Task
 * or an Issue is this same authority, and closing an item at all is not the
 * single `handoff::done` carve-out every execution role otherwise has).
 * Routed into policy.cjs's ARCHITECT_ONLY_TOOLS in the SAME commit that
 * adds this module.
 *
 * HANDOFF::DONE SWEEP, TASK ARM ONLY (#302 gap 2). Before this fix,
 * item_close removed only `status::*` on the Task arm, leaving `handoff::done`
 * stranded on an already-closed Task with no tool able to remove it
 * afterward: `label_remove` refuses the structural family outright, and
 * `handoff_accept` requires a live `status::*` target to advance TO, which a
 * closed item no longer offers — workflow.md §3's own "never left in an
 * inconsistent state" then has no legal way back. The fix is the SAME
 * single-request coupling this module already applies to status::*: if the
 * Task carries `handoff::done` at all, it is added to the SAME `remove_labels`
 * the terminal step already sends, never a second call.
 *   - Task arm: sweeps `handoff::done` — an execution role's ONLY tracker
 *     mutation is adding this exact label to its own Task (workflow.md §3),
 *     so it is the one item type this label can actually be found on.
 *   - Issue arm: NOT swept, deliberately, not by oversight. `handoff::done`
 *     is structurally Task-only — `handoff-signal.cjs`/`handoff-accept.cjs`
 *     both refuse outright the moment their target is not a Task ("an Issue
 *     carries no handoff::done" — handoff-accept.cjs's own header). There is
 *     no code path by which an Issue could ever legitimately carry this
 *     label, so sweeping it here would be dead code masquerading as
 *     defense-in-depth over a state the rest of this tool family already
 *     makes unreachable — exactly the "do not widen the tool family beyond
 *     these two gaps" instruction #302 gives.
 *
 * PROMOTED FROM RECOVERY TO DOCUMENTED TERMINAL ACCEPTANCE (agent-core Task
 * #559). The sweep above is not merely stranded-label recovery any more: it
 * IS the terminal acceptance of the Task's last handoff — ordinarily the
 * Reviewer's approving `handoff::done` at `status::review`. Two alternatives
 * (a `status::review -> status::review` self-loop; an uncoupled removal
 * added to `handoff-accept.cjs`) were named and rejected, and
 * this coupling needs no exception in
 * `tooling/check-status-transitions.cjs` (a status REMOVE with nothing added
 * already counts as the coupled mechanic honoured, per that script's own
 * header). Pinned by `tests/mcp-gitlab-item-close-handoff-terminal.test.sh`
 * so a future refactor of this arm knows the property is load-bearing, not
 * defensive.
 *
 * PARENT-ISSUE CLOSURE SWEEP, TASK ARM ONLY (#468). Before this fix,
 * closing a Task never checked whether it was its parent Issue's last open
 * child — the former close procedure's own "Parent-Issue Closure Sweep" was procedure
 * text the Architect had to remember to run BY HAND after every Task
 * close, and it was missed (twice, in the same run) before this fix
 * existed. The DETECTION this tool now performs mechanically:
 *   - no parent: nothing to check, and the result carries no `parent` key
 *     at all — the former close procedure's own words, "means this step does nothing —
 *     silently", the ordinary outcome for most Task closes.
 *   - parent still has other open children: left untouched, `parent.closed:
 *     false`, naming what is still open (so the caller never has to guess
 *     why nothing happened).
 *   - the Task was the last open child: SINCE #1048 the parent is no longer
 *     closed unasked. The caller must pass `parentOutcome` — "close" (the
 *     parent closes through `closeIssueCoupled` below, the EXACT SAME coupled
 *     classifier transition the Issue arm implements, with its gates evaluated
 *     BEFORE the Task is written), {next: <iid>} (an open Task of the same
 *     parent; the parent stays open) or {supersededBy: <issueIid or array of 1-20
 *     issueIids>} (#1053, array form #1054: the parent's work moved to one or more other open Issues; the parent
 *     closes with one "superseded by #A, #B" comment and a relates-to link to each, without the delivery
 *     gates, which the successors' own closes run). Absent, the call is refused before any
 *     write. `planParentOutcome` / `applyParentOutcome` own the two halves.
 *   - a genuine GitLab-side failure closing the parent AFTER the Task's own
 *     close succeeded (rework r1): reported as `parent.closed: false` with a
 *     `reason` — never propagated into `isError:true` for the whole call.
 * Children are read via `parseWidgets`' hierarchy widget (the same one
 * `work_item_children` already uses), NEVER REST `issues/<iid>/links` —
 * that REST endpoint returns only RELATED links, never hierarchy children.
 *
 * DEPENDENT `blocked` CLEARING, BOTH ARMS (#689). `blocked` is derived from
 * `depends-on` (`policy.deriveBlocked`); creation and `work_item_update`
 * already keep it in step, and this tool is the third place: closing an item
 * clears `blocked` on every open dependent that this close fully unblocks,
 * in the same call, so no separate Architect sweep exists any more.
 *   - HOW DEPENDENTS ARE FOUND: by the LABEL, not by a link graph. Only an
 *     item that still carries `blocked` can need clearing, so the tool lists
 *     the open items labelled `blocked` (one paginated REST read, a small set
 *     by construction) and keeps those whose own `depends-on` names the
 *     closed iid as a bare internal entry. This is deliberately NOT a
 *     RELATED-link walk: `work_item_create`/`work_item_update` mirror
 *     depends-on into `relates_to` links, but an item filed before that
 *     mirror existed, or whose link was removed by hand, has no link to walk
 *     and would be silently missed; the label read has no such blind spot.
 *   - LIMIT: an item whose depends-on does not parse mechanically (legacy
 *     prose) is not examined — never guessed at. An item that is NOT labelled
 *     `blocked` is never touched (nothing to clear; adding the label is the
 *     create/update tools' job, never this one's).
 *   - A dependent is cleared only when every bare-iid dependency is now
 *     closed (this one included) AND it names NO opaque reference: an opaque
 *     reference's `blocked` is the Architect's hand-clear via `item_unblock`'s
 *     explicit-intent arguments, by design. Such an item is reported under
 *     `dependents.kept`, never changed.
 *   - NEVER FAILS THE CLOSE: it runs after the close PUT already succeeded,
 *     so a read or write failure here is reported in the result
 *     (`dependents.error` / `dependents.failed`), never as `isError`.
 *
 * DECISION — silent vs. explicit parent closure (#468's own "decide, don't
 * default" line): EXPLICIT (#1048 made the INPUT explicit too: the parent
 * closes only on the caller's `parentOutcome`). `parent` is reported in the Task's own
 * `item_close` result whenever a parent exists and was checked (both the
 * "left open" and the "closed" outcomes), never folded silently into the
 * Task's own `closed: true`. Closing an Issue is an event, not a side
 * effect of closing one of its Tasks, and this Task exists precisely
 * because an ABSENT parent closure went unnoticed for an hour — a run
 * report must be able to state a closure that DID happen at least as
 * plainly as it would have flagged one that did not. The absent-parent
 * case above stays silent for the opposite reason: it is the ordinary
 * outcome for most Task closes, and reporting "checked, no parent" on
 * every single one would be exactly the noise nobody reads, the same trap
 * the former close procedure already names for that case specifically.
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const { listNotes, createNote } = require('./lib/notes.cjs');
const { findReportNote, validateFinalizedCompleteness } = require('./lib/report-schema.cjs');
const { validateReportForPersist } = require('./lib/report-persist.cjs');
const closeConfig = require('./lib/close-config.cjs');
const requirementsLayer = require('./lib/requirements-layer.cjs');
const closeGuard = require('./lib/requirements-close-guard.cjs');
const uiStaleGuard = require('./lib/ui-stale-guard.cjs');
const continuity = require('./lib/work-continuity.cjs');

const HANDOFF_LABEL = 'handoff::done';

/**
 * The Issue arm's own coupled classifier transition (the former close procedure's
 * Parent-Issue Closure Sweep): ONE PUT, add issue::resolved, remove the
 * prior issue::* classifier (if it is not issue::resolved itself already),
 * and close — in a single request. Defined exactly once and shared by the
 * direct Issue arm below and the Task arm's own Parent-Issue Closure Sweep
 * (#468), rather than reimplemented for the sweep.
 */
async function closeIssueCoupled(client, projectId, iid, currentStatus) {
  // MCP-WI-19: an open Issue already at issue::resolved has nothing to add or remove — the graph has
  // no resolved -> resolved edge, so validation is skipped for it and only the close is sent.
  const alreadyResolved = currentStatus === 'issue::resolved';
  if (!alreadyResolved) {
    const check = policy.validateStatusTransition('issue', { from: currentStatus, to: 'issue::resolved' });
    if (!check.ok) return { ok: false, check };
  }

  await wi.patchIssue(client, projectId, iid, {
    addLabels: alreadyResolved ? [] : ['issue::resolved'],
    removeLabels: currentStatus && !alreadyResolved ? [currentStatus] : [],
    stateEvent: 'close',
  });
  return { ok: true };
}

/**
 * The Issue's whole close gate, shared by the direct Issue arm and a Task's `parentOutcome: "close"`: the requirement
 * check (MCP-WI-22 to MCP-WI-28) and, once that passed with the layer on and an explicit `[]` field, the empty-field
 * guard (MCP-WI-38, MCP-WI-39). `children` are the Issue's hierarchy children, any state. Returns the refusal
 * (`{ok:false, reason, ...}`) or `{ok:true, requirementsRejectedNoteId?}`; reads only, so a refusal writes nothing.
 */
async function checkIssueCloseGates(client, projectId, { iid, shaped, children, noteId }) {
  const gate = await requirementsLayer.checkClose(client, projectId, ctxLib.getProjectConfig().defaultBranch, {
    iid,
    requirements: shaped.requirements,
    requirementsError: shaped.requirementsError,
  });
  if (!gate.ok) return gate;
  if (!gate.layerActive || !Array.isArray(shaped.requirements) || shaped.requirements.length !== 0) return { ok: true };
  const guard = await closeGuard.checkEmptyFieldGuard(client, projectId, {
    iid,
    childIids: (children || []).map((c) => Number(c.iid)),
    noteId,
  });
  if (!guard.ok) return guard;
  return guard.guarded ? { ok: true, requirementsRejectedNoteId: guard.requirementsRejectedNoteId } : { ok: true };
}

/**
 * Clears `blocked` on every open dependent of the just-closed item `closedIid`
 * that the close fully unblocks (#689) — see this module's own header for how
 * dependents are found, the opaque-reference guard, and the limit. Never
 * throws: the close itself already succeeded when this runs.
 * Returns `{ cleared: [iid], kept: [{iid, reason}], failed: [{iid, error}] }`
 * or `{ error }` when the candidate list itself could not be read.
 */
async function clearUnblockedDependents(client, projectId, closedIid) {
  let candidates;
  try {
    candidates = await wi.listIssues(client, projectId, { state: 'opened', labels: [policy.BLOCKED_LABEL] });
  } catch (e) {
    return { error: `could not list open "${policy.BLOCKED_LABEL}" items: ${e.message}` };
  }
  const cleared = [];
  const kept = [];
  const failed = [];
  const namesClosed = (e) => e && e.kind !== 'external' && String(e.link) === String(closedIid);
  for (const item of candidates) {
    if (!item || item.iid === closedIid) continue;
    const parts = typeof item.description === 'string' ? policy.parseDescription(item.description) : null;
    if (!parts || !parts.ok) continue; // legacy/unparseable depends-on: never guessed at
    const dependsOn = parts.dependsOn;
    if (!dependsOn.some(namesClosed)) continue;
    try {
      // eslint-disable-next-line no-await-in-loop -- a small list per dependent, deliberately serial
      const { unresolved, closedInternalIids } = await wi.checkInternalDependsOnState(
        client,
        projectId,
        dependsOn.filter((e) => !namesClosed(e)),
      );
      const derived = policy.deriveBlocked(dependsOn, [closedIid, ...closedInternalIids]);
      if (derived.external.length > 0) {
        kept.push({ iid: item.iid, reason: 'names an opaque reference — its blocked label is cleared by hand (item_unblock)' });
        continue;
      }
      // An internal entry that no longer resolves counts as still open, never closed.
      if (derived.openInternal.length > 0 || unresolved.length > 0) {
        kept.push({
          iid: item.iid,
          reason: `still has open internal dependency(ies): ${derived.openInternal.map((e) => e.link).join(', ')}`,
        });
        continue;
      }
      // eslint-disable-next-line no-await-in-loop
      await wi.patchIssue(client, projectId, item.iid, { removeLabels: [policy.BLOCKED_LABEL] });
      cleared.push(item.iid);
    } catch (e) {
      failed.push({ iid: item.iid, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return { cleared, kept, failed };
}

/**
 * `parentOutcome` `{supersededBy: [B1, B2, ...]}`, read-only: every successor must be an open Issue of this project
 * other than the parent, and, where the requirements layer is configured, every ID the parent's field lists must sit
 * in at least one successor's field (coverage by the union; an empty or absent parent field passes). One refusal names
 * every failing successor. The parent's delivery gates deliberately do not run: the parent hands its requirements to
 * its successors, whose own closes run them. Returns `{ok:true}` or `{ok:false, reason}`.
 */
async function checkSuccessors(client, projectId, fullPath, { parentIid, parentNode, successorIids }) {
  const hint = `pass the iids of other open Issues of this project as "supersededBy" (one iid or an array of 1 to 20), or use "close" / {"next": <iid>}`;
  const nodes = new Map();
  const problems = [];
  for (const iid of successorIids) {
    if (iid === parentIid) {
      problems.push(`#${iid} is the parent Issue itself`);
      continue;
    }
    // eslint-disable-next-line no-await-in-loop
    const node = await wi.fetchWorkItemNodeByIid(client, fullPath, iid);
    if (!node) {
      problems.push(`#${iid} does not exist on this project`);
      continue;
    }
    const type = node.workItemType && node.workItemType.name;
    const labels = wi.parseWidgets(node).labelTitles;
    if (type !== 'Issue' || !labels.some((l) => wi.ISSUE_STATUS_LABEL_RE.test(l))) {
      problems.push(`#${iid} is a "${type}" without an issue::* label, not an Issue`);
      continue;
    }
    if (node.state !== wi.GRAPHQL_STATE_OPEN) {
      problems.push(`#${iid} is already "${node.state}", not open`);
      continue;
    }
    nodes.set(iid, node);
  }
  if (problems.length > 0) {
    return { ok: false, reason: `parentOutcome.supersededBy refused: ${problems.join('; ')} — ${hint}` };
  }

  const parentShape = wi.shapeWorkItem(parentNode);
  const parentIds = Array.isArray(parentShape.requirements) ? parentShape.requirements : [];
  if (parentIds.length === 0 && !parentShape.requirementsError) return { ok: true };
  // Only now is the layer read: with no IDs to hand over there is nothing to compare, with or without the layer.
  const ref = ctxLib.getProjectConfig().defaultBranch;
  let state;
  try {
    state = await requirementsLayer.loadState(client, projectId, ref);
  } catch (e) {
    return {
      ok: false,
      reason:
        `Issue #${parentIid} cannot be superseded: the requirements-layer state at ${ref} could not be read (${e && e.message ? e.message : e}) — ` +
        'refusing rather than reading "could not tell" as "layer absent"',
    };
  }
  if (!state.layerActive) return { ok: true };
  if (parentShape.requirementsError) {
    return {
      ok: false,
      reason:
        `Issue #${parentIid} cannot be superseded: its requirement field is unreadable (${parentShape.requirementsError}); ` +
        'fix it with work_item_update (requirements) first',
    };
  }
  // Fail closed per successor: any unreadable field refuses, every such successor named.
  const covered = new Set();
  const unreadable = [];
  for (const iid of successorIids) {
    const shape = wi.shapeWorkItem(nodes.get(iid));
    if (shape.requirementsError) {
      unreadable.push(`#${iid}: its requirement field is unreadable (${shape.requirementsError})`);
      continue;
    }
    for (const id of Array.isArray(shape.requirements) ? shape.requirements : []) covered.add(id);
  }
  if (unreadable.length > 0) {
    return {
      ok: false,
      reason: `parentOutcome.supersededBy refused: ${unreadable.join('; ')}; fix it with work_item_update (requirements) first`,
    };
  }
  const missing = parentIds.filter((id) => !covered.has(id));
  if (missing.length > 0) {
    const names = successorIids.map((i) => `#${i}`).join(', ');
    return {
      ok: false,
      reason:
        `no successor (${names}) carries requirement(s) ${missing.map((m) => JSON.stringify(m)).join(', ')} of Issue #${parentIid} in its requirement field; ` +
        `add ${missing.length === 1 ? 'it' : 'them'} to any of ${names} with work_item_update (requirements), then retry`,
    };
  }
  return { ok: true };
}

/**
 * Task arm, BEFORE any write: validates the caller's `parentOutcome` against the parent Issue as it stands and,
 * for "close", runs every gate the parent's own close has (requirement check, classifier move) so a parent close
 * that would be refused refuses the Task close too and nothing is written (the explicit-outcome rule replaced the
 * former silent sweep, which closed the parent unasked and reported a refused parent close only after the Task
 * was already closed). Returns `{ok:true, plan}` for `applyParentOutcome`, or `{ok:false, reason, detail?}`.
 * A parent that cannot be read at all is a refusal too: the decision cannot be checked, so nothing is written.
 */
async function planParentOutcome(client, projectId, fullPath, taskIid, parentIid, parentOutcome, noteId) {
  const outcome = continuity.parseParentOutcome(parentOutcome);
  if (!outcome.ok) return { ok: false, reason: outcome.reason };

  const parentNode = await wi.fetchWorkItemNodeByIid(client, fullPath, parentIid);
  if (!parentNode) {
    return {
      ok: false,
      reason: `parent #${parentIid} of Task #${taskIid} does not exist or could not be read — nothing was written; retry the close`,
    };
  }
  const { labelTitles } = wi.parseWidgets(parentNode);
  const parentStatus = labelTitles.find((l) => wi.ISSUE_STATUS_LABEL_RE.test(l)) || null;
  const parentOpen = parentNode.state === wi.GRAPHQL_STATE_OPEN;
  const otherOpen = continuity.openChildrenOf(parentNode).filter((c) => c.iid !== taskIid);
  const isLast = otherOpen.length === 0;
  const bothOptions =
    `pass parentOutcome "close" to close parent Issue #${parentIid} too, {"next": <iid>} naming an open Task of ` +
    `#${parentIid} that carries the work on (work_item_create with "parent": ${parentIid} files one), or ` +
    `{"supersededBy": <issueIid or array of issueIids>} when the work of #${parentIid} moved to other open Issues`;

  if (outcome.mode === 'none') {
    if (isLast && parentOpen) {
      return {
        ok: false,
        reason: `Task #${taskIid} is the last open child of Issue #${parentIid}; closing it needs an explicit decision about the parent — ${bothOptions}`,
      };
    }
    return { ok: true, plan: { mode: 'none', parentIid, parentOpen, openChildren: otherOpen } };
  }

  if (outcome.mode === 'next') {
    const nextCheck = await continuity.validateNextTask(client, fullPath, { taskIid, parentIid, nextIid: outcome.next });
    if (!nextCheck.ok) return { ok: false, reason: nextCheck.reason };
    return { ok: true, plan: { mode: 'next', parentIid, next: outcome.next } };
  }

  if (outcome.mode === 'superseded') {
    // Same placement as "close" (last open child of an open parent), so the same two refusals come first.
    const nothing = ' — nothing was written';
    if (!isLast) {
      return {
        ok: false,
        reason:
          `parentOutcome {"supersededBy"} is refused: Issue #${parentIid} still has other open children ` +
          `(${otherOpen.map((c) => `#${c.iid}`).join(', ')}); close those first, or omit parentOutcome to leave the parent open${nothing}`,
      };
    }
    if (!parentOpen) {
      return {
        ok: false,
        reason: `parentOutcome {"supersededBy"} is refused: Issue #${parentIid} is already "${parentNode.state}", not open — omit parentOutcome${nothing}`,
      };
    }
    const successor = await checkSuccessors(client, projectId, fullPath, { parentIid, parentNode, successorIids: outcome.supersededBy });
    if (!successor.ok) return { ok: false, reason: `${successor.reason}${nothing}` };
    // The parent's classifier move must be legal, as for "close", so the parent close cannot fail after the Task's own.
    if (parentStatus !== 'issue::resolved') {
      const check = policy.validateStatusTransition('issue', { from: parentStatus, to: 'issue::resolved' });
      if (!check.ok) {
        return { ok: false, reason: `Issue #${parentIid} cannot be closed: ${check.reason}${nothing}`, detail: check };
      }
    }
    return { ok: true, plan: { mode: 'superseded', parentIid, parentStatus, supersededBy: outcome.supersededBy } };
  }

  // mode 'close'
  if (!isLast) {
    return {
      ok: false,
      reason:
        `parentOutcome "close" is refused: Issue #${parentIid} still has other open children ` +
        `(${otherOpen.map((c) => `#${c.iid}`).join(', ')}); close those first, or omit parentOutcome to leave the parent open`,
    };
  }
  if (!parentOpen) {
    return { ok: false, reason: `parentOutcome "close" is refused: Issue #${parentIid} is already "${parentNode.state}", not open — omit parentOutcome` };
  }
  // The parent's own close gates, evaluated BEFORE the Task is written: the requirement check (MCP-WI-27) and the
  // graph legality of its classifier move. A refusal here refuses the Task close too, so nothing is ever left
  // half done, and it names the way out that needs no parent close.
  const alternative =
    `file the next Task (work_item_create with "parent": ${parentIid}) and pass it as parentOutcome {"next": <iid>}, ` +
    `or, when the work of #${parentIid} moved to one or more other open Issues, pass parentOutcome {"supersededBy": <issueIid or array of issueIids>} (it does not run these delivery gates)`;
  const shapedParent = wi.shapeWorkItem(parentNode);
  const gate = await checkIssueCloseGates(client, projectId, {
    iid: parentIid,
    shaped: shapedParent,
    children: wi.parseWidgets(parentNode).children,
    noteId,
  });
  // The requirement gates' reasons already open with this very phrase while the status-transition reason does not,
  // so the prefix is added only where it is missing (a doubled "cannot be closed: Issue #N cannot be closed:" otherwise).
  const closePrefix = `Issue #${parentIid} cannot be closed`;
  const withPrefix = (reason) => (String(reason).startsWith(closePrefix) ? reason : `${closePrefix}: ${reason}`);
  if (!gate.ok) {
    return { ok: false, reason: `${withPrefix(gate.reason)} — alternative: ${alternative}`, detail: gate };
  }
  if (parentStatus !== 'issue::resolved') {
    const check = policy.validateStatusTransition('issue', { from: parentStatus, to: 'issue::resolved' });
    if (!check.ok) {
      return { ok: false, reason: `${withPrefix(check.reason)} — alternative: ${alternative}`, detail: check };
    }
  }
  return { ok: true, plan: { mode: 'close', parentIid, parentStatus, requirementsRejectedNoteId: gate.requirementsRejectedNoteId } };
}

/**
 * Task arm, AFTER the Task's own close has been written: carries out the plan `planParentOutcome` made and
 * reports the parent's outcome. NEVER throws (the Task's close already succeeded): a write failure on the parent is
 * reported as `{closed:false, reason}` beside the Task's own `closed: true`, as it always was.
 */
async function applyParentOutcome(client, projectId, plan) {
  const { parentIid } = plan;
  if (plan.mode === 'next') {
    return { iid: parentIid, closed: false, outcome: 'next', next: plan.next };
  }
  if (plan.mode === 'none') {
    if (!plan.parentOpen) return { iid: parentIid, closed: false, reason: `parent #${parentIid} is already closed` };
    return { iid: parentIid, closed: false, openChildren: plan.openChildren };
  }
  let closeRes;
  try {
    closeRes = await closeIssueCoupled(client, projectId, parentIid, plan.parentStatus);
  } catch (e) {
    return { iid: parentIid, closed: false, reason: `parent #${parentIid} close failed: ${e.message}` };
  }
  if (!closeRes.ok) return { iid: parentIid, closed: false, reason: closeRes.check.reason };
  if (plan.mode === 'superseded') {
    // The mark is written after the close it explains; a failed mark is reported, never undone or thrown.
    const successors = plan.supersededBy;
    const superseded = { iid: parentIid, closed: true, outcome: 'superseded', supersededBy: successors, from: plan.parentStatus, to: 'issue::resolved' };
    try {
      await createNote(client, projectId, parentIid, `superseded by ${successors.map((b) => `#${b}`).join(', ')}`);
      superseded.comment = true;
    } catch (e) {
      superseded.comment = false;
      superseded.commentError = e instanceof Error ? e.message : String(e);
    }
    // One link per successor, each reported on its own: one failed write never hides another's success.
    superseded.links = [];
    for (const b of successors) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await wi.createRelatesToLinksForIids(client, projectId, parentIid, [b]);
        superseded.links.push({ iid: b, link: true });
      } catch (e) {
        // A link between the two that already exists makes the POST fail although the mark is in place: that counts as
        // present (link: true). Any other failure, or a failed read of the existing links, is reported as a failed link.
        let present = false;
        try {
          // eslint-disable-next-line no-await-in-loop
          present = (await wi.fetchIssueLinks(client, projectId, parentIid)).some((l) => l.sameProject && l.targetIid === b);
        } catch (readErr) {
          present = false;
        }
        superseded.links.push(present ? { iid: b, link: true } : { iid: b, link: false, linkError: e instanceof Error ? e.message : String(e) });
      }
    }
    return superseded;
  }
  const closed = { iid: parentIid, closed: true, outcome: 'close', from: plan.parentStatus, to: 'issue::resolved' };
  if (plan.requirementsRejectedNoteId !== undefined) closed.requirementsRejectedNoteId = plan.requirementsRejectedNoteId;
  return closed;
}

/**
 * The Task-arm close gate (agent-core Task #486, pinned decision 7):
 * "Closing a Task refuses when the Task carries no report at all, when its
 * report is still draft: true, or when that report does not pass the
 * finalized profile — each refusal naming the field path or the missing
 * step, and the fix (report_open + report_finalize with an "outcome" is the
 * documented path for a Task that shipped a decision instead of a diff)."
 * THIS IS THE ONE PLACE `report-schema.cjs`'s `validateFinalizedCompleteness`
 * (review/qa-null-only-when-undispatched, mr-null-only-when-outcome-present,
 * the token-split presence rule) ACTUALLY RUNS — see `report-persist.cjs`'s
 * own header for why those hand-coded rules are deliberately a CLOSE-time
 * gate, never a write-time one: `report_correct_mined_fields`'s own
 * "outcome" correction target exists precisely to fix an interim
 * "mr: null, no outcome yet" report AFTER it was finalized but BEFORE the
 * Task is closed, and a write-time refusal would foreclose that workflow
 * before it could ever begin. Combines `report-persist.cjs`'s own
 * `validateReportForPersist` (the shape half every write already runs) with
 * `validateFinalizedCompleteness` (the completeness half) rather than a
 * second, parallel copy of either. Returns `null` when the gate passes, or a
 * refusal string naming exactly what is missing.
 *
 * NEVER applies to the Issue arm — an Issue carries no
 * `kekrop-task-report/1` comment at all (this tool family's report_* tools
 * are all Task-scoped), so there is nothing here for that arm to check.
 */
async function checkTaskReportGate(client, projectId, taskIid) {
  // Task #702: returns `{refusal, branch}` — `refusal` the string described above (null when the gate passes),
  // `branch` the branch the finalized report records (the cleanup script's argument, named in the result's
  // next step), null when there is none or the gate refused.
  const notes = await listNotes(client, projectId, taskIid);
  // #514: findReportNote now THROWS when a Task carries more than one
  // report-shaped note, rather than silently picking one. Every other
  // caller in this tool family reaches that refusal automatically via
  // tools/lib/handler-utils.cjs's `withClient`; this module does not use
  // that wrapper (see this function's own header), so it catches the error
  // itself and folds it into this function's own "return a refusal string"
  // contract instead of letting it escape as an uncaught exception.
  let found;
  try {
    found = findReportNote(notes);
  } catch (e) {
    return { refusal: e && typeof e.message === 'string' ? e.message : String(e), branch: null };
  }
  if (!found) {
    return { refusal: (
      `task-has-no-report: Task #${taskIid} carries no kekrop-task-report/1 report — a Task cannot be closed ` +
      'without one; call report_open then report_finalize first (report_finalize with an "outcome" argument is the ' +
      'documented path for a Task that shipped a decision instead of a diff)'
    ), branch: null };
  }
  if (found.report.draft !== false) {
    return { refusal: (
      `task-report-still-draft: Task #${taskIid}'s report is still a draft (draft=true) — finalize it first ` +
      '(report_finalize) before closing the Task'
    ), branch: null };
  }
  const shapeCheck = validateReportForPersist(found.report);
  if (!shapeCheck.ok) {
    return { refusal: `task-report-invalid: Task #${taskIid}'s report does not pass the finalized profile — ${shapeCheck.rule}: ${shapeCheck.reason}`, branch: null };
  }
  const completenessCheck = validateFinalizedCompleteness(found.report);
  if (!completenessCheck.ok) {
    return { refusal: `task-report-incomplete: Task #${taskIid}'s report is not yet complete — ${completenessCheck.rule}: ${completenessCheck.reason}`, branch: null };
  }
  // #848: the agent_id of every recorded dispatch, for the cleanup script's --agents.
  const agentIds = (Array.isArray(found.report.dispatches) ? found.report.dispatches : [])
    .map((d) => (d && typeof d.agent_id === 'string' ? d.agent_id : ''))
    .filter((id) => id !== '');
  return { refusal: null, branch: typeof found.report.branch === 'string' && found.report.branch !== '' ? found.report.branch : null, agentIds };
}

module.exports = {
  name: 'item_close',
  description:
    'Closes a Task or an Issue in ONE request. A Task\'s current status::* label is removed (with ' +
    'handoff::done, if present) and none is added; an Issue\'s issue::* classifier is removed and ' +
    'issue::resolved is added and kept (an open Issue already at issue::resolved closes with no label write). Refused when the item is not open, or when closing is illegal from its ' +
    'current status (e.g. the park state). Task arm: also refused, before any mutation, when the Task carries ' +
    'no kekrop-task-report/1 report, the report is still a draft, or it fails the finalized completeness ' +
    'profile (the missing step or field path is named). A Task that is its parent Issue\'s last open child ' +
    'needs "parentOutcome": "close" (parent gates run before any write), {"next": iid} or {"supersededBy": open Issue iid or iid array}; the parent never ' +
    'closes unasked, and the result names its outcome (no parent: no "parent" key). ' +
    'With stack/ui a kind::design Task is also refused while a DEBT element is named by no other open Task\'s uiElements, and a Task while an element it names is still DEBT. ' +
    'With the requirements layer an Issue with a kind::requirements child and an empty requirement field needs requirementsRejectedNoteId (the owner\'s rejection comment). ' +
    'With the requirements layer an Issue is also refused (the parent sweep keeps it open) when its requirement ' +
    'field is absent, unknown, not this repository\'s, or not named by an "implements:" line on the default branch, or (package in this repository) has a stale implements pin there. ' +
    'Both arms clear "blocked" on every open dependent this close fully unblocks (every bare-iid dependency ' +
    'closed and no opaque reference; those stay for item_unblock), reported under "dependents" ' +
    '{cleared, kept, failed} or {error}, never as a failure of the close. "blocked" is not recomputed for a ' +
    'dependency reopened, or closed, outside this tool: fix such a skew with item_block / item_unblock. A ' +
    'closed Task\'s result carries "nextSteps": the local branch cleanup and any steps the project declares.',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The Task or Issue to close.' },
      parentOutcome: continuity.PARENT_OUTCOME_SCHEMA,
      requirementsRejectedNoteId: {
        type: 'integer',
        description: 'Comment id on this Issue recording the owner\'s rejection.',
      },
    },
    required: ['iid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};
    if (!Number.isInteger(a.iid) || a.iid <= 0) {
      return ctxLib.refusedResult('item_close requires a positive integer "iid"');
    }
    if (a.requirementsRejectedNoteId !== undefined && (!Number.isInteger(a.requirementsRejectedNoteId) || a.requirementsRejectedNoteId <= 0)) {
      return ctxLib.refusedResult('"requirementsRejectedNoteId" must be a positive integer comment id');
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);
      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      if (!node) return ctxLib.refusedResult(`work item #${a.iid} does not exist on this project`);

      const typeName = node.workItemType && node.workItemType.name;
      if (typeName !== 'Task' && typeName !== 'Issue') {
        return ctxLib.refusedResult(`#${a.iid} is a "${typeName}", not a Task or an Issue — item_close does not handle this item type`);
      }

      if (node.state !== wi.GRAPHQL_STATE_OPEN) {
        // node.state is GraphQL's own WorkItemState enum ("OPEN"/"CLOSED"),
        // never REST's "opened"/"closed" (#286) — compare against the
        // GraphQL constant, not a REST-shaped literal.
        return ctxLib.refusedResult(`#${a.iid} is already "${node.state}", not opened — nothing to close`);
      }

      const { labelTitles, parent } = wi.parseWidgets(node);

      if (typeName === 'Task') {
        // ---- Task arm: removal-based terminal step (workflow.md §3).
        const currentStatus = labelTitles.find((l) => wi.STATUS_LABEL_RE.test(l)) || null;

        const check = policy.validateStatusTransition('task', { from: currentStatus, to: null });
        if (!check.ok) return ctxLib.refusedResult(check.reason, check);

        // #486: the report gate — refuses BEFORE any mutation when the Task
        // carries no report, a still-draft one, or one that fails the
        // finalized completeness profile. See checkTaskReportGate's own
        // header for the full decision record.
        const reportGate = await checkTaskReportGate(client, projectId, a.iid);
        if (reportGate.refusal) return ctxLib.refusedResult(reportGate.refusal);

        // MCP-WI-32 / MCP-WI-33: with stack/ui selected, a design Task needs every debt element named by another
        // open Task, and a Task naming elements needs them cleared. Read from the default branch on the server
        // BEFORE any mutation, so a refusal changes nothing; no flag skips it. Without stack/ui: one file read.
        const shapedTask = wi.shapeWorkItem(node);
        const uiGate = await uiStaleGuard.checkClose(client, projectId, ctxLib.getProjectConfig().defaultBranch, {
          iid: a.iid,
          labels: labelTitles,
          uiElements: shapedTask.uiElements,
          uiElementsError: shapedTask.uiElementsError,
        });
        if (!uiGate.ok) return ctxLib.refusedResult(uiGate.reason, uiGate);

        // REP-CLOSE-12 / REP-CLOSE-13: the parent outcome is validated, and for "close" the parent's own gates are
        // evaluated, BEFORE the first write — see planParentOutcome. parent.iid comes off the raw GraphQL node (a
        // string), cast once here so every iid in the returned `parent` shape is a number.
        let parentPlan = null;
        if (parent) {
          const planned = await planParentOutcome(client, projectId, fullPath, a.iid, Number(parent.iid), a.parentOutcome, a.requirementsRejectedNoteId);
          if (!planned.ok) return ctxLib.refusedResult(planned.reason, planned.detail);
          parentPlan = planned.plan;
        } else if (a.parentOutcome !== undefined) {
          return ctxLib.refusedResult(
            `Task #${a.iid} has no parent Issue, so "parentOutcome" has nothing to decide — omit it` +
            // Only the supersededBy refusals state it: the facts give the "close" refusals no such sentence.
            (a.parentOutcome && typeof a.parentOutcome === 'object' && 'supersededBy' in a.parentOutcome ? ' — nothing was written' : ''),
          );
        }

        // A rejection note id has a meaning only for an Issue close; ignoring it silently would hide a mistaken call.
        if (a.requirementsRejectedNoteId !== undefined && !(parentPlan && parentPlan.mode === 'close')) {
          return ctxLib.refusedResult(
            `"requirementsRejectedNoteId" applies to an Issue close only; Task #${a.iid} does not close its parent Issue (parentOutcome "close") — omit it`,
          );
        }

        // #302 gap 2: sweep handoff::done in the SAME coupled PUT, if the
        // Task still carries it — see this module's own header for why the
        // Issue arm below never does this.
        const removeLabels = [];
        if (currentStatus) removeLabels.push(currentStatus);
        if (labelTitles.includes(HANDOFF_LABEL)) removeLabels.push(HANDOFF_LABEL);

        // ---- the coupled action: ONE PUT, remove the status label (and
        // handoff::done, if present) AND close.
        await wi.patchIssue(client, projectId, a.iid, {
          removeLabels,
          stateEvent: 'close',
        });

        const result = { iid: a.iid, itemType: 'Task', from: currentStatus, closed: true };

        // #468: Parent-Issue Closure Sweep, detection half — see this
        // module's own header for the three outcomes and why the parent
        // closure is reported explicitly rather than silently. `parent`
        // was already read off the node fetched above, before this close —
        // a Task's parent does not change as a side effect of closing it.
        if (parentPlan) {
          result.parent = await applyParentOutcome(client, projectId, parentPlan);
          if (result.parent.closed) {
            result.parent.dependents = await clearUnblockedDependents(client, projectId, result.parent.iid);
          }
        }
        result.dependents = await clearUnblockedDependents(client, projectId, a.iid);

        // Task #702: the order of the close lives in the results — what comes after this call is named here, so
        // no document has to be read first: the cleanup script (with the branch to pass) when the Task had a
        // branch, then any step the project declares under closeSteps.afterClose.
        result.nextSteps = closeConfig.nextStepsAfterClose(reportGate.branch, closeConfig.readCloseConfig(), reportGate.agentIds);

        return ctxLib.textResult(result);
      }

      // ---- Issue arm: addition-based terminal step (the former close procedure's
      // "Parent-Issue Closure Sweep") — issue::resolved is added and kept,
      // never removed, unlike Task's removal-only close above.
      const currentStatus = labelTitles.find((l) => wi.ISSUE_STATUS_LABEL_RE.test(l)) || null;

      // MCP-WI-22 to MCP-WI-27: with the requirements layer configured, the Issue's requirement field is checked
      // against the default branch on the server BEFORE any mutation, so a refusal changes nothing (no label, no
      // state, no dependent) and has no flag that skips it. Without the layer this is a no-op read of one file.
      const shaped = wi.shapeWorkItem(node);
      // MCP-WI-38 / MCP-WI-39: the same evaluation then runs the empty-field guard, still before any write.
      const requirementsGate = await checkIssueCloseGates(client, projectId, {
        iid: a.iid,
        shaped,
        children: wi.parseWidgets(node).children,
        noteId: a.requirementsRejectedNoteId,
      });
      if (!requirementsGate.ok) return ctxLib.refusedResult(requirementsGate.reason, requirementsGate);

      const closeRes = await closeIssueCoupled(client, projectId, a.iid, currentStatus);
      if (!closeRes.ok) return ctxLib.refusedResult(closeRes.check.reason, closeRes.check);

      const dependents = await clearUnblockedDependents(client, projectId, a.iid);
      const issueResult = { iid: a.iid, itemType: 'Issue', from: currentStatus, to: 'issue::resolved', closed: true, dependents };
      if (requirementsGate.requirementsRejectedNoteId !== undefined) issueResult.requirementsRejectedNoteId = requirementsGate.requirementsRejectedNoteId;
      return ctxLib.textResult(issueResult);
    });
  },
};
