// VENDORED from agent-core@v2.5.0 — do not edit here; open a task in agent-core
/*
 * tools/work-item-update.cjs — `work_item_update` (#252). Same validations
 * as work_item_create for whatever it actually changes; the
 * structurally-owned fields (repo::*, blocked) are not accepted as INPUT at
 * all, and neither is status — that is its own operation, out of this
 * Task's own scope ("Status transitions, blocking, handoff — the next
 * Task"). Every argument beyond "iid" is optional; an absent one is left
 * untouched.
 *
 * #369: "blocked" is never caller input here either, but it IS a derived
 * OUTPUT of this call whenever the update carries "dependsOn" — the same
 * status the create/unblock call sites already compute, via the SAME pure
 * policy.deriveBlocked(), never a second hand-rolled copy of "what counts as
 * open" (see the handler's own comment at the call site for the three
 * mirrored outcomes and why the external/opaque case is deliberately left
 * untouched rather than set to derived.blocked directly). Before this Task,
 * `work_item_update` was the one caller-facing way to edit "dependsOn" post
 * creation with no recomputation at all — a dependency added or dropped
 * after the fact left "blocked" silently stale until someone noticed and
 * called `item_block`/`item_unblock` by hand.
 *
 * #324's audit — the `follow-up` asymmetry, decided (not a hole): this tool
 * happily lets a caller add a `milestoneId` to an item that already carries
 * `follow-up`, even though `work_item_create` (see that file's own header)
 * refuses to create one with a milestone at all. (`dependsOn` is NOT part of
 * this asymmetry any more: as of #332, `work_item_create` validates a
 * follow-up's `dependsOn` exactly like on any other item it creates —
 * accepted when known, never refused outright — the same way this tool
 * already did; see that file's own header for why the old blanket refusal
 * there was wrong.) Observed live in this run: the Architect assigned a
 * milestone and dependencies to #327/#328 (both `follow-up`) immediately
 * after they were created. This is DELIBERATE, not a gap this Task closes,
 * for a semantic reason, not merely
 * a convenience: §7's four follow-up constraints ("no milestone", "never an
 * inferred dependency") describe what the `follow-up` LABEL certifies about
 * the item's ORIGIN — an unplanned, mid-run addition that nobody had yet
 * agreed to schedule at the moment it was created — never a standing
 * constraint on the item's whole remaining lifetime. There is no removal
 * path for `follow-up` at all (`tools/lib/user-label-guard.cjs`'s own
 * header: "a PROVENANCE marker ... no removal path"), precisely because it
 * is meant to answer "how did this get created?" forever, not "is this
 * still unscheduled?" right now. Once the Architect actually triages a
 * follow-up — the ordinary planning step every other Task goes through —
 * assigning it a milestone and real dependencies is that triage working as
 * intended, not a violation of the marker's own meaning; re-enforcing the
 * four constraints here would instead make `follow-up` mean "permanently
 * unplannable", which §7 never says. `work_item_update`'s refusal to accept
 * `status`/`repo`/`blocked` (immediately above) is a DIFFERENT class of
 * rule — those are structurally OWNED fields, never a caller's to set at
 * all, on any item — and stays exactly as it is; this paragraph is about
 * `milestoneId`/`dependsOn`, which remain ordinary, mutable Task fields for
 * every item, `follow-up` included.
 *
 * STRUCTURAL-LABEL REFUSAL IS SHARED, NOT OWNED HERE (#345): this tool used
 * to carry its OWN "structuralAttempt" check on the "labels" array —
 * kind::/status::/issue::/blocked only, never kept in sync with
 * label_add/label_remove's own (already complete) list. The gap: a caller
 * could call `work_item_update({iid, labels: ['handoff::done']})` — or
 * `review::approved`, or `qa::passed` — and it went through as an ordinary
 * user label, defeating the merge-gate legs those two families carry
 * (workflow.md §6) and the single-request coupling `handoff_accept` exists
 * for (§3). Found by the Reviewer of MR !376 (#341) while checking an
 * unrelated claim. LATENT, NOT LIVE, at the time this was found:
 * `work_item_update` is Architect-only — see tools/lib/user-label-guard.cjs's
 * own header for the ROLE_TOOL_MATRIX/ARCHITECT_ONLY_TOOLS proof — but the
 * fix belongs at this layer regardless, per that same file's reasoning.
 * Fixed by consulting `structuralFamilyOf` (tools/lib/user-label-guard.cjs)
 * — the SAME function `label_add`/`label_remove`/`work_item_create` consult
 * — instead of a second, independent list. ONE side effect, not a separate
 * decision: "follow-up" is now refused here too (it never was before,
 * because the old list never named it either) — consistent with
 * work_item_create's own header, which already documented follow-up as
 * having no legitimate path onto an item except at creation; this tool
 * simply never enforced that until the two lists collapsed into one.
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const { structuralFamilyOf } = require('./lib/user-label-guard.cjs');

module.exports = {
  name: 'work_item_update',
  description:
    'Updates a Task or Issue: title, kind::, description (all four description fields together, or none), ' +
    'milestone, parent (Task only — an Issue takes no parent), and extra user labels — every field optional, ' +
    'an absent one left untouched. repo::*, blocked and status are not accepted as input (structurally owned, ' +
    'or their own separate operation). Optional "estimateSeconds" (#570) sets GitLab\'s own time_estimate via ' +
    'a SECOND, best-effort request made AFTER every other requested change already succeeded (time_estimate ' +
    'is not a PUT field) — 0 clears it, a positive value sets it; a failure of that second request never ' +
    'fails this call or undoes the other changes: the returned object carries an "estimate" field — ' +
    '{ok:true, seconds, human} on success, {ok:false, requestedSeconds, error} when the estimate did not ' +
    'land. Returns the same parsed structure work_item_get returns, with that one addition.',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The work item to update.' },
      title: { type: 'string' },
      kind: { type: 'string', description: 'One of the portable kind:: values (chore/feature/bug).' },
      dependsOn: {
        type: 'array',
        description: 'Required together with summary/summaryLanguage/english when a description update is given. Each entry: {"link": <iid or external ref>, "kind": "task"|"issue"|"external"}.',
        items: {
          type: 'object',
          properties: {
            // Same TYPE-only bound as work-item-create.cjs's own dependsOn
            // items schema — see that file's comment for the reasoning and
            // for the #304 gap this closes.
            link: { type: ['string', 'integer'] },
            kind: { type: 'string' },
          },
          required: ['link', 'kind'],
          additionalProperties: false,
        },
      },
      summary: { type: 'string' },
      summaryLanguage: { type: 'string' },
      english: { type: 'string' },
      parent: { type: ['integer', 'null'], description: 'Optional new parent Issue iid (Task only), or null to clear it.' },
      milestoneId: { type: 'integer', description: 'Optional numeric milestone id (not iid) — must exist and be open.' },
      estimateSeconds: {
        type: 'integer',
        description:
          'Optional non-negative integer number of seconds — sets GitLab\'s own time_estimate via a second, ' +
          'best-effort request made after every other requested change (never a PUT field). 0 clears the ' +
          'estimate (via reset_time_estimate); a positive value sets it. Omit entirely to leave it untouched. ' +
          'A failure of this second request never fails the whole call — see the tool\'s own description for ' +
          'the returned "estimate" field shape on success vs. failure.',
      },
      labels: {
        type: 'array',
        description:
          'Optional extra user labels to ADD. Never a repo::/status::/issue::/kind::/handoff::/review::/qa:: name, ' +
          '"blocked" or "follow-up" — those are structurally owned, or (follow-up) settable only at creation.',
        items: { type: 'string' },
      },
    },
    required: ['iid'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    if (!Number.isInteger(a.iid) || a.iid <= 0) {
      return ctxLib.refusedResult('work_item_update requires a positive integer "iid"');
    }

    // Structurally-owned fields (repo::*, blocked) and status are not
    // editable through this tool at all (#252's own Scope line) — refused
    // explicitly here rather than silently ignored, since this schema's own
    // "additionalProperties: false" is descriptive for an MCP client only
    // and is never enforced by this handler itself.
    const disallowed = ['status', 'repo', 'repoLabel', 'blocked'].filter((k) => Object.prototype.hasOwnProperty.call(a, k));
    if (disallowed.length > 0) {
      return ctxLib.refusedResult(
        `work_item_update does not accept ${disallowed.map((k) => `"${k}"`).join(', ')} — structurally owned, ` +
          'or (status) its own separate operation, out of this tool\'s scope',
      );
    }

    const descriptionPartsGiven = [a.summary, a.summaryLanguage, a.english, a.dependsOn].some(
      (v) => v !== undefined,
    );
    let renderCheck = null;
    if (descriptionPartsGiven) {
      if (a.summary === undefined || a.summaryLanguage === undefined || a.english === undefined || a.dependsOn === undefined) {
        return ctxLib.refusedResult(
          'a description update requires ALL of summary, summaryLanguage, english and dependsOn together — never a partial set',
        );
      }
      const dependsOnCheck = policy.validateDependsOnList(a.dependsOn);
      if (!dependsOnCheck.ok) return ctxLib.refusedResult(dependsOnCheck.reason, dependsOnCheck);
      renderCheck = policy.renderDescription({
        summary: a.summary,
        summaryLanguage: a.summaryLanguage,
        english: a.english,
        dependsOn: a.dependsOn,
      });
      if (!renderCheck.ok) return ctxLib.refusedResult(renderCheck.reason, renderCheck);
    }

    // #570: bounded up front like every other input — the GitLab call it
    // drives runs LAST, after every other requested change (see the call
    // site below for why, and for the partial-failure result shape).
    let estimateCheck = null;
    if (a.estimateSeconds !== undefined && a.estimateSeconds !== null) {
      estimateCheck = policy.validateEstimateSeconds(a.estimateSeconds);
      if (!estimateCheck.ok) return ctxLib.refusedResult(estimateCheck.reason, estimateCheck);
    }

    let kindCheck = null;
    if (a.kind !== undefined) {
      kindCheck = policy.validateKind(a.kind);
      if (!kindCheck.ok) return ctxLib.refusedResult(kindCheck.reason, kindCheck);
    }

    // Structural-family membership is decided by ONE source (#345) —
    // `structuralFamilyOf`, tools/lib/user-label-guard.cjs — the SAME
    // function label_add/label_remove/work_item_create consult, never a
    // second, independently-maintained list. "repo::" is checked first and
    // separately so its refusal keeps this tool's own specific wording.
    // Unlike work_item_create, there is no exception for "follow-up" here:
    // this tool has no legitimate path to attach that provenance marker to
    // an item after creation (tools/lib/user-label-guard.cjs's own header).
    const extraLabels = Array.isArray(a.labels) ? a.labels : [];
    const repoAttempt = extraLabels.find((l) => structuralFamilyOf(l) === 'repo::');
    if (repoAttempt) {
      return ctxLib.refusedResult(`"${repoAttempt}" is a repo::* label — structurally owned, never an accepted input`);
    }
    const structuralAttempt = extraLabels.find((l) => {
      const family = structuralFamilyOf(l);
      return family && family !== 'repo::';
    });
    if (structuralAttempt) {
      return ctxLib.refusedResult(
        `"${structuralAttempt}" belongs to a structural label family — use the dedicated operation or field for it ` +
          'instead of "labels" (kind:: -> the "kind" field; status::/issue:: -> status_transition; blocked -> ' +
          'item_block/item_unblock; handoff:: -> handoff_signal/handoff_accept; review::/qa:: -> mr_label_verify; ' +
          'follow-up -> settable only at creation, via work_item_create)',
      );
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId } = ctxLib.getClient();
      const fullPath = await wi.fetchProjectFullPath(client, projectId);

      const existing = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      if (!existing) return ctxLib.refusedResult(`work item #${a.iid} does not exist on this project`);
      const itemType = existing.workItemType && existing.workItemType.name;

      if (itemType === 'Issue' && a.parent !== undefined && a.parent !== null) {
        return ctxLib.refusedResult('an Issue takes no parent');
      }

      let parentGid;
      let parentGidGiven = false;
      if (a.parent === null) {
        parentGid = null;
        parentGidGiven = true;
      } else if (a.parent !== undefined) {
        const parentNode = await wi.fetchWorkItemNodeByIid(client, fullPath, a.parent);
        if (!parentNode) return ctxLib.refusedResult(`parent #${a.parent} does not exist on this project`);
        const parentType = parentNode.workItemType && parentNode.workItemType.name;
        if (parentType !== 'Issue') {
          return ctxLib.refusedResult(`a Task's parent may only be an Issue — #${a.parent} is a "${parentType}"`);
        }
        parentGid = parentNode.id;
        parentGidGiven = true;
      }

      if (a.milestoneId !== undefined) {
        const milestoneCheck = await wi.resolveOpenMilestone(client, projectId, a.milestoneId);
        if (!milestoneCheck.ok) return ctxLib.refusedResult(milestoneCheck.reason, milestoneCheck);
      }

      // #369: when the update carries "dependsOn", recompute "blocked" in
      // this SAME call — one round of GitLab lookups (existence AND state,
      // wi.checkInternalDependsOnState — the same combined check
      // work_item_create uses, #324) feeding the SAME pure
      // policy.deriveBlocked() every other call site already uses. Never a
      // second, hand-rolled copy of "what counts as open".
      let blockedDirective = null; // 'add' | 'remove' | null (leave untouched)
      if (renderCheck) {
        const { unresolved, closedInternalIids } = await wi.checkInternalDependsOnState(client, projectId, a.dependsOn);
        if (unresolved.length > 0) {
          return ctxLib.refusedResult('one or more internal depends-on entries do not resolve to an existing item', {
            unresolved,
          });
        }
        // Mirror item_unblock's own three outcomes exactly — never "set the
        // label to derived.blocked" directly, since that would also cover
        // (and get wrong) the external/opaque case:
        //   1. at least one open internal dependency -> label must be present;
        //   2. none open internally, but an external/opaque reference is
        //      present -> leave the label alone. The server never resolves
        //      the opaque half in either direction (workflow.md §3): clearing
        //      it is a human prerogative, and putting it back on the next
        //      unrelated update would silently undo that hand-clear;
        //   3. neither -> label must be absent (dependsOn: [] lands here too).
        const derived = policy.deriveBlocked(a.dependsOn, closedInternalIids);
        if (derived.openInternal.length > 0) {
          blockedDirective = 'add';
        } else if (derived.external.length === 0) {
          blockedDirective = 'remove';
        }
      }

      const { labelTitles } = wi.parseWidgets(existing);

      const addLabels = extraLabels.slice();
      const removeLabels = [];
      if (kindCheck) {
        const oldKind = labelTitles.find((l) => wi.KIND_LABEL_RE.test(l));
        if (oldKind && oldKind !== `kind::${a.kind}`) removeLabels.push(oldKind);
        addLabels.push(`kind::${a.kind}`);
      }
      if (blockedDirective === 'add' && !labelTitles.includes(policy.BLOCKED_LABEL)) {
        addLabels.push(policy.BLOCKED_LABEL);
      } else if (blockedDirective === 'remove' && labelTitles.includes(policy.BLOCKED_LABEL)) {
        removeLabels.push(policy.BLOCKED_LABEL);
      }

      if (
        a.title !== undefined ||
        renderCheck ||
        addLabels.length > 0 ||
        removeLabels.length > 0 ||
        a.milestoneId !== undefined
      ) {
        await wi.patchIssue(client, projectId, a.iid, {
          title: a.title,
          description: renderCheck ? renderCheck.text : undefined,
          addLabels,
          removeLabels,
          milestoneId: a.milestoneId,
        });
      }

      if (parentGidGiven) {
        const parentResult = await wi.setWorkItemParent(client, { gid: existing.id, parentGid });
        if (!parentResult.ok) return ctxLib.refusedResult(parentResult.reason, parentResult);
      }

      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      const shaped = wi.shapeWorkItem(node);

      // #570: the estimate write is a SECOND, physically separate request
      // (time_estimate is not a PUT field — see work-items.cjs's own header
      // for why), made LAST, after every other requested change above already
      // ran — the SAME order work-item-create.cjs uses (its own primary
      // mutation first, estimate second), kept consistent across both tools
      // rather than picked independently per file. A failure here is
      // deliberately NOT a refusal of this whole call: every other change
      // already succeeded by this point, and there is nothing to roll back
      // even if there were (this Task's own partial-failure policy) — the
      // caller gets the item's real, already-applied state either way, plus
      // an honest "estimate" field recording which of the two outcomes
      // happened.
      if (estimateCheck) {
        try {
          const estimateJson = await wi.setTimeEstimate(client, projectId, a.iid, a.estimateSeconds);
          shaped.estimate = {
            ok: true,
            seconds: estimateJson && estimateJson.time_estimate,
            human: estimateJson && estimateJson.human_time_estimate,
          };
        } catch (e) {
          shaped.estimate = {
            ok: false,
            requestedSeconds: a.estimateSeconds,
            error: e instanceof Error ? e.message : String(e),
          };
        }
      }

      return ctxLib.textResult(shaped);
    });
  },
};
