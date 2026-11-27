// VENDORED from agent-core@v2.39.2 — do not edit here; open a task in agent-core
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
 * mirrored outcomes). #689 RULE for the external/opaque half: the label is
 * ADDED when an open bare-iid dependency exists OR when the new "dependsOn"
 * names an opaque reference the item's PRIOR depends-on did not (a new
 * opaque reference always counts as open, as at creation); REMOVED when
 * neither remains; and for an UNCHANGED opaque reference it is left
 * untouched, never removed and never re-added, so the Architect's hand-clear
 * (workflow.md §3) survives an unrelated update. Before this Task,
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
 * CONTENT CHECKS ON A CHANGED DESCRIPTION (#688): a call carrying the four
 * description parts is held to work_item_create's summary-language rule and,
 * for a Task, its completion-condition rule — both owned by
 * tools/lib/work-item-checks.cjs (its header has the rules). The language
 * rule runs before any lookup; the completion-condition rule needs the
 * item's type, so it runs right after the item is fetched. Milestone
 * presence is a creation rule only: updating an existing item never
 * demands one. A call that changes no description is unaffected.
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
 *
 * RELATED-link sync + parent pre-check (agent-core Task #646, child of Issue
 * #643): the measured incident was a `dependsOn` rewrite that left the item's
 * old RELATED link behind, after which GitLab refused the very next parent
 * assignment with a raw "cannot assign a linked work item as a parent".
 *   1. Whenever this call carries "dependsOn" (`renderCheck` below), a sync
 *      plan is computed UP FRONT, before any GitLab write: every NEW internal
 *      entry missing a same-project `relates_to` link gets one created (this
 *      also self-heals an item whose earlier links were never created), and
 *      every entry present in the OLD internal list but absent from the new
 *      one has its matching link removed. A stray/manual link, a
 *      non-`relates_to` link, or a cross-project link is never touched
 *      either way — `work-items.cjs`'s own `internalDependsOnIids`/
 *      `fetchIssueLinks`/`createRelatesToLinksForIids`/`deleteIssueLink`,
 *      never a second copy of that plumbing (the #645 Reviewer's own note:
 *      `computeLinkDependsOnDivergence` alone only reports flat iid lists —
 *      deleting a link needs its own `issueLinkId`, read from the SAME
 *      `fetchIssueLinks` call this sync already makes). The item's OWN
 *      existing depends-on text must be mechanically parseable for this to
 *      run at all — a `legacy-prose` item refuses the sync outright rather
 *      than guess which links to touch (the same conservative doctrine
 *      `work_item_link_remove` already applies).
 *   2. The order of writes below matters, and is deliberate: the primary
 *      mutation (title/description/labels/milestone, one PUT) runs FIRST —
 *      still the one write every other input in this tool already goes
 *      through — then the link sync, THEN any parent (re)assignment. The
 *      link-sync step running before the parent step is what lets the
 *      #643 incident's own one-call re-plan actually succeed: dropping a
 *      dependency AND assigning that same item as parent, in ONE call, only
 *      works if the stale link is already gone by the time GitLab's own
 *      hierarchy mutation runs.
 *   3. The parent pre-check itself (Task only, "parent" given and genuinely
 *      non-null) runs BEFORE any write in this call, reasoning about the
 *      state this call is ABOUT to reach rather than merely the state it
 *      started from: refuses when the proposed parent is still named in the
 *      EFFECTIVE depends-on (the new list, when one is given in this same
 *      call; the item's current one otherwise — refusing outright if that
 *      current one cannot be parsed, same conservative doctrine as the link
 *      sync itself), and refuses when a same-project `relates_to` link to
 *      the parent would still SURVIVE this call (i.e. is not part of this
 *      same call's own removal plan) — naming, in that second case, whether
 *      the fix is dropping the matching `dependsOn` entry (the link mirrors
 *      one) or calling `work_item_link_remove` directly (a stray link, no
 *      depends-on entry ever named it).
 * A partial link-sync failure is never silent, and never fails the whole
 * call either (this family's honest-partial-result doctrine — see the
 * "estimate" field a few paragraphs below for the same shape): the returned
 * object carries a "linkSync": {added, removed, failed} field whenever a
 * sync ran, naming exactly which links landed and which did not.
 *
 * REWORK ROUND 1 (Reviewer, MR !692, Critical): the pre-check in point 3
 * above only catches the two cases THIS tool can itself detect — it does
 * NOT, and cannot, cover every reason GitLab's own hierarchy mutation might
 * still refuse (a cyclic hierarchy, a closed item, any other GitLab-side
 * hierarchy rule). When `setWorkItemParent` itself fails for one of THOSE
 * reasons, the primary write and the link sync above it have ALREADY landed
 * for real — the refusal at that point carries "linkSync" (the same shape
 * as the success path, or null when no sync ran at all) and
 * "primaryUpdateApplied" (whether the title/description/labels/milestone
 * PUT above actually ran) alongside GitLab's own reason, so a caller reading
 * a bare `isError:true` is never left assuming nothing happened.
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const { structuralFamilyOf } = require('./lib/user-label-guard.cjs');
const checks = require('./lib/work-item-checks.cjs');
const languageConfig = require('./lib/language-config.cjs');
const factsField = require('./lib/facts-field.cjs');
const factsLayer = require('./lib/facts-layer.cjs');
const uiElementsField = require('./lib/ui-elements-field.cjs');
const uiStaleGuard = require('./lib/ui-stale-guard.cjs');
const requirementsField = require('./lib/requirements-field.cjs');
const requirementsLayer = require('./lib/requirements-layer.cjs');
const continuity = require('./lib/work-continuity.cjs');

module.exports = {
  name: 'work_item_update',
  description:
    'Updates a Task or Issue: title, kind::, description (summary, summaryLanguage, english and dependsOn ' +
    'together, or none), milestone, parent (Task only; an Issue takes none), extra user labels and ' +
    'estimateSeconds. Every field is optional and an absent one is left untouched. repo::*, blocked and status ' +
    'are not accepted as input (status moves through status_transition). A changed description is held to the ' +
    'same content checks as work_item_create: "summaryLanguage" must match a non-English project ' +
    'communication_language (a Cyrillic summary for Russian), and a Task English body must carry its ' +
    'completion-condition section. ' +
    'When "dependsOn" is part of the call, same-project relates_to links are synced to it (created for every ' +
    'internal entry missing one, so it also self-heals; removed for dropped ones; stray or cross-project links are never touched) and "blocked" is ' +
    're-derived: added for an open bare-iid dependency or a newly named opaque reference, removed when neither ' +
    'remains, left alone for an unchanged opaque reference. The result carries "linkSync" {added, removed, ' +
    'failed}. A non-null "parent" is refused up front, before any write, when the proposed parent is still in ' +
    'the effective dependsOn or linked by a relates_to link that would survive the call; the refusal names ' +
    'the fix. A "parent" change taking the last open Task out of an issue::planned Issue is refused. "estimateSeconds" (0 clears) is applied by a second, best-effort request after every other ' +
    'change: the result\'s "estimate" is {ok:true, seconds, human} or {ok:false, requestedSeconds, error}, and ' +
    'a failure there never undoes the rest. "facts" (Tasks only) replaces the Facts field and is ' +
    'checked against the fact corpus when the docs layer is on; omitted, the field is kept. Returns the work_item_get structure plus those additions.',
  inputSchema: {
    type: 'object',
    properties: {
      iid: { type: 'integer', description: 'The work item to update.' },
      title: { type: 'string' },
      kind: { type: 'string', description: policy.kindParamDescription() },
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
      facts: factsField.INPUT_SCHEMA,
      uiElements: uiElementsField.INPUT_SCHEMA,
      requirements: requirementsField.INPUT_SCHEMA,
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

    // The Facts field (MCP-WI-17): shape-checked up front; the Task-only rule and the corpus check need the item and
    // the client, so they run inside the handler below, before any write.
    if (a.facts !== undefined && a.facts !== null) {
      const factsShape = factsField.validateFactsList(a.facts);
      if (!factsShape.ok) return ctxLib.refusedResult(factsShape.reason, factsShape);
    }

    // The UI-elements field (MCP-WI-29): shape-checked up front; the Task-only rule and the palette check run in the
    // handler below, before any write.
    if (a.uiElements !== undefined && a.uiElements !== null) {
      const uiShape = uiElementsField.validateUiElementsList(a.uiElements);
      if (!uiShape.ok) return ctxLib.refusedResult(uiShape.reason, uiShape);
    }

    // The requirement field (MCP-WI-20), the Issue-side twin: shape-checked here, the Issue-only rule and the
    // known-requirement check run in the handler below, before any write.
    if (a.requirements !== undefined && a.requirements !== null) {
      const requirementsShape = requirementsField.validateRequirementsList(a.requirements);
      if (!requirementsShape.ok) return ctxLib.refusedResult(requirementsShape.reason, requirementsShape);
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
      // #688: a changed description is held to the same summary-language
      // rule work_item_create applies (tools/lib/work-item-checks.cjs). The
      // completion-condition rule needs the item's type, so it runs below,
      // right after the item is fetched.
      const languageCheck = checks.checkSummaryLanguage(
        { summary: a.summary, summaryLanguage: a.summaryLanguage },
        languageConfig.resolveCommunicationLanguage(),
      );
      if (!languageCheck.ok) return ctxLib.refusedResult(languageCheck.reason, languageCheck);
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

      // #688: a Task's changed description must still carry its completion
      // condition (an Issue is never checked) — see work_item_create.
      if (renderCheck) {
        const conditionCheck = checks.checkCompletionCondition({
          itemType,
          english: a.english,
          headings: checks.resolveSettings(ctxLib.getProjectConfig()).completionHeadings,
        });
        if (!conditionCheck.ok) return ctxLib.refusedResult(conditionCheck.reason, conditionCheck);
      }

      if (itemType === 'Issue' && a.parent !== undefined && a.parent !== null) {
        return ctxLib.refusedResult('an Issue takes no parent');
      }

      // Facts field: Tasks only, then every ID against the default branch's corpus when the docs layer is active
      // (MCP-WI-18) — at any status, so an edit after status::ready is validated too. A call that leaves the field
      // untouched (facts omitted) is not validated and makes no corpus read.
      const factsGiven = a.facts !== undefined && a.facts !== null;
      if (factsGiven && itemType !== 'Task') {
        return ctxLib.refusedResult('an Issue never carries a Facts field (rule facts-field): "facts" is accepted on a Task only', {
          rule: factsField.RULE,
        });
      }
      const factsWrite = await factsLayer.checkWrite(
        client,
        projectId,
        ctxLib.getProjectConfig().defaultBranch,
        a.facts,
        `work_item_update #${a.iid}`,
      );
      if (!factsWrite.ok) return ctxLib.refusedResult(factsWrite.reason, factsWrite);

      // UI-elements field: Tasks only, then every ID against the default branch's palette when stack/ui is selected
      // (MCP-WI-30); an omitted field is not validated and makes no read.
      const uiGiven = a.uiElements !== undefined && a.uiElements !== null;
      if (uiGiven && itemType !== 'Task') {
        return ctxLib.refusedResult('an Issue never carries a UI-elements field (rule ui-elements-field): "uiElements" is accepted on a Task only', {
          rule: uiElementsField.RULE,
        });
      }
      const uiWrite = await uiStaleGuard.checkWrite(
        client,
        projectId,
        ctxLib.getProjectConfig().defaultBranch,
        a.uiElements,
        `work_item_update #${a.iid}`,
      );
      if (!uiWrite.ok) return ctxLib.refusedResult(uiWrite.reason, uiWrite);

      // Requirement field: Issues only (MCP-WI-20), then every ID against the requirements known at the default
      // branch when the requirements layer is configured (MCP-WI-21); an omitted field is not validated.
      const requirementsGiven = a.requirements !== undefined && a.requirements !== null;
      if (requirementsGiven && itemType !== 'Issue') {
        return ctxLib.refusedResult(
          'a Task never carries a requirement field (rule requirements-field): "requirements" is accepted on an Issue only',
          { rule: requirementsField.RULE },
        );
      }
      const requirementsWrite = await requirementsLayer.checkWrite(
        client,
        projectId,
        ctxLib.getProjectConfig().defaultBranch,
        a.requirements,
        `work_item_update #${a.iid}`,
      );
      if (!requirementsWrite.ok) return ctxLib.refusedResult(requirementsWrite.reason, requirementsWrite);

      // The description text to write. A rendered description (all four parts given) carries the Facts block (a
      // Task) or the requirement block (an Issue) over from the stored one unless the field is given, so a
      // description update never silently drops it; the field alone swaps just the block in the stored text.
      const storedText = wi.parseWidgets(existing).description;
      let descriptionText;
      if (renderCheck) {
        let carriedRequirements;
        if (requirementsGiven) {
          carriedRequirements = a.requirements;
        } else {
          const storedRequirements = requirementsField.parseRequirements(typeof storedText === 'string' ? storedText : '');
          if (!storedRequirements.ok) {
            return ctxLib.refusedResult(
              `#${a.iid}'s stored requirement block is unreadable (${storedRequirements.reason}) — pass "requirements" in this call to replace it rather than lose it silently`,
              storedRequirements,
            );
          }
          carriedRequirements = storedRequirements.value === null ? undefined : storedRequirements.value;
        }
        let carriedFacts;
        if (factsGiven) {
          carriedFacts = a.facts;
        } else {
          const stored = factsField.parseFacts(typeof storedText === 'string' ? storedText : '');
          if (!stored.ok) {
            return ctxLib.refusedResult(
              `#${a.iid}'s stored Facts block is unreadable (${stored.reason}) — pass "facts" in this call to replace it rather than lose it silently`,
              stored,
            );
          }
          carriedFacts = stored.value === null ? undefined : stored.value;
        }
        let carriedUi;
        if (uiGiven) {
          carriedUi = a.uiElements;
        } else {
          const storedUi = uiElementsField.parseUiElements(typeof storedText === 'string' ? storedText : '');
          if (!storedUi.ok) {
            return ctxLib.refusedResult(
              `#${a.iid}'s stored UI-elements block is unreadable (${storedUi.reason}) — pass "uiElements" in this call to replace it rather than lose it silently`,
              storedUi,
            );
          }
          carriedUi = storedUi.value === null ? undefined : storedUi.value;
        }
        const finalRender = policy.renderDescription({
          summary: a.summary,
          summaryLanguage: a.summaryLanguage,
          english: a.english,
          dependsOn: a.dependsOn,
          facts: carriedFacts,
          requirements: carriedRequirements,
          uiElements: carriedUi,
        });
        if (!finalRender.ok) return ctxLib.refusedResult(finalRender.reason, finalRender);
        descriptionText = finalRender.text;
      } else if (factsGiven || uiGiven) {
        // Each given field swaps just its own block in the stored text; the two blocks never disturb each other.
        let swapped = { ok: true, text: typeof storedText === 'string' ? storedText : '' };
        if (factsGiven) swapped = factsField.withFacts(swapped.text, a.facts);
        if (swapped.ok && uiGiven) swapped = uiElementsField.withUiElements(swapped.text, a.uiElements);
        if (!swapped.ok) return ctxLib.refusedResult(swapped.reason, swapped);
        descriptionText = swapped.text;
      } else if (requirementsGiven) {
        const swapped = requirementsField.withRequirements(typeof storedText === 'string' ? storedText : '', a.requirements);
        if (!swapped.ok) return ctxLib.refusedResult(swapped.reason, swapped);
        descriptionText = swapped.text;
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

      // MCP-WI-36: moving the last open Task out of an issue::planned Issue would leave that Issue planned with no
      // open Task, so the move is refused here, before any write. Only a real change of parent counts: re-assigning
      // the current parent takes nothing out of it.
      if (parentGidGiven && itemType === 'Task' && existing.state === wi.GRAPHQL_STATE_OPEN) {
        const currentParent = wi.parseWidgets(existing).parent;
        if (currentParent && Number(currentParent.iid) !== a.parent) {
          const oldParentIid = Number(currentParent.iid);
          const oldParentNode = await wi.fetchWorkItemNodeByIid(client, fullPath, oldParentIid);
          if (oldParentNode && oldParentNode.state === wi.GRAPHQL_STATE_OPEN) {
            const oldStatus = wi.parseWidgets(oldParentNode).labelTitles.find((l) => wi.ISSUE_STATUS_LABEL_RE.test(l));
            const othersOpen = continuity.openChildrenOf(oldParentNode).filter((c) => c.iid !== a.iid);
            if (oldStatus === 'issue::planned' && othersOpen.length === 0) {
              return ctxLib.refusedResult(
                `Task #${a.iid} is the last open child of Issue #${oldParentIid}, which is at issue::planned; moving it ` +
                  `to ${a.parent === null ? 'no parent' : `#${a.parent}`} would leave #${oldParentIid} planned with no open ` +
                  `Task — file the replacement Task under #${oldParentIid} first (work_item_create with "parent": ${oldParentIid}), ` +
                  'then retry',
                { rule: 'planned-needs-open-task', issue: oldParentIid },
              );
            }
          }
        }
      }

      if (a.milestoneId !== undefined) {
        const milestoneCheck = await wi.resolveOpenMilestone(client, projectId, a.milestoneId);
        if (!milestoneCheck.ok) return ctxLib.refusedResult(milestoneCheck.reason, milestoneCheck);
      }

      // #646: the item's OWN existing depends-on, parsed the same way
      // work_item_get already does — needed both by the RELATED-link sync
      // plan below and by the parent pre-check further down.
      const existingShaped = wi.shapeWorkItem(existing);
      const oldInternal = wi.internalDependsOnIids(existingShaped.dependsOn);

      // #646: whenever this call carries "dependsOn" (renderCheck), refuse
      // up front — before any write — if the item's OWN existing depends-on
      // text cannot be mechanically parsed: never guess which links to add
      // or remove (the same conservative doctrine work_item_link_remove
      // already applies to its own depends-on guard).
      if (renderCheck && !oldInternal.computable) {
        return ctxLib.refusedResult(
          `#${a.iid}'s own existing depends-on text exists but cannot be mechanically parsed — refusing to sync ` +
            'RELATED links rather than guessing which to add or remove',
        );
      }

      // #646: current RELATED links — fetched once, reused by both the sync
      // plan and the parent pre-check below. Needed whenever a dependsOn
      // sync is about to run, or a real (non-null) parent is being assigned
      // (the pre-check's own "linked by a relates_to link" leg).
      const needsLinks = Boolean(renderCheck) || (parentGidGiven && parentGid !== null);
      const currentLinks = needsLinks ? await wi.fetchIssueLinks(client, projectId, a.iid) : [];
      const sameProjectRelates = currentLinks.filter((l) => l.sameProject && l.linkType === wi.RELATES_TO_LINK_TYPE);

      // #646: the sync plan itself — computed up front, no write yet. "add"
      // covers EVERY new internal entry missing a link (self-heals one an
      // earlier create/update never linked, not only entries newly added by
      // THIS call); "remove" covers only an entry present in the OLD
      // internal list and absent from the new one that currently HAS a
      // same-project relates_to link. A link whose target is in neither list
      // (a stray/manual link) is never a candidate for either side.
      let linkSyncPlan = null;
      if (renderCheck) {
        const newInternal = wi.internalDependsOnIids({ format: 'new', entries: a.dependsOn });
        const linkedIids = sameProjectRelates.map((l) => l.targetIid);
        const toAdd = newInternal.iids.filter((iid) => !linkedIids.includes(iid));
        const toRemove = sameProjectRelates.filter(
          (l) => oldInternal.iids.includes(l.targetIid) && !newInternal.iids.includes(l.targetIid),
        );
        linkSyncPlan = { newInternal, toAdd, toRemove };
      }

      // #646: parent pre-check (Task only, "parent" given and genuinely
      // non-null) — before ANY GitLab write in this call. Reasons about the
      // EFFECTIVE state this call is about to reach: the new "dependsOn"
      // when one is given in this SAME call (linkSyncPlan.newInternal), the
      // item's current one otherwise (oldInternal — already refused above if
      // unparseable and a dependsOn sync was requested; when no dependsOn is
      // given at all here, an unparseable existing depends-on means this
      // check cannot honestly run either, so it refuses rather than guess).
      if (parentGidGiven && parentGid !== null) {
        const parentIid = a.parent;
        let effectiveInternalIids;
        if (linkSyncPlan) {
          effectiveInternalIids = linkSyncPlan.newInternal.iids;
        } else if (oldInternal.computable) {
          effectiveInternalIids = oldInternal.iids;
        } else {
          return ctxLib.refusedResult(
            `#${a.iid}'s own existing depends-on text exists but cannot be mechanically parsed — refusing to ` +
              `assign parent #${parentIid} without being able to verify it is not still named as a dependency ` +
              '(pass "dependsOn" in this same call, even unchanged, to let this check run against a parseable list)',
          );
        }
        if (effectiveInternalIids.includes(parentIid)) {
          return ctxLib.refusedResult(
            `#${parentIid} cannot be assigned as parent — it is still named in #${a.iid}'s own "dependsOn" (a ` +
              'child cannot depend on its own parent Issue); drop it from "dependsOn" first (in this same call, ' +
              'or a prior one)',
          );
        }
        const parentLink = sameProjectRelates.find((l) => l.targetIid === parentIid);
        if (parentLink) {
          const willBeRemoved = Boolean(linkSyncPlan) && linkSyncPlan.toRemove.some((l) => l.targetIid === parentIid);
          if (!willBeRemoved) {
            const mirrorsDependsOn = oldInternal.computable && oldInternal.iids.includes(parentIid);
            return ctxLib.refusedResult(
              `#${parentIid} cannot be assigned as parent — #${a.iid} is linked to it by a relates_to link ` +
                `(issue_link_id ${parentLink.issueLinkId}) that would survive this call; ` +
                (mirrorsDependsOn
                  ? 'drop the matching entry from "dependsOn" in this same call so the sync removes the link first'
                  : 'it is a stray link, not a depends-on mirror — remove it first via work_item_link_remove'),
              { link: parentLink },
            );
          }
        }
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
        //      present -> NEVER remove (clearing it is a human prerogative,
        //      workflow.md §3). Add it only when this call INTRODUCES an
        //      opaque reference the item did not name before (#689: same as
        //      creation — a new opaque reference always counts as open);
        //      an unchanged reference leaves the label alone, since putting
        //      it back on the next unrelated update would silently undo a
        //      hand-clear;
        //   3. neither -> label must be absent (dependsOn: [] lands here too).
        const derived = policy.deriveBlocked(a.dependsOn, closedInternalIids);
        const oldExternal = new Set(
          (existingShaped.dependsOn && Array.isArray(existingShaped.dependsOn.entries) ? existingShaped.dependsOn.entries : [])
            .filter((e) => e && e.kind === 'external')
            .map((e) => String(e.link)),
        );
        const newOpaque = derived.external.some((e) => !oldExternal.has(String(e.link)));
        if (derived.openInternal.length > 0 || newOpaque) {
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

      // #646 rework r1 (Reviewer, MR !692, Critical): tracked explicitly so
      // a LATER refusal (the parent-assignment failure below) can report
      // honestly whether this primary write already landed against GitLab —
      // never inferred after the fact from the same condition a second time.
      let primaryWriteApplied = false;
      if (
        a.title !== undefined ||
        descriptionText !== undefined ||
        addLabels.length > 0 ||
        removeLabels.length > 0 ||
        a.milestoneId !== undefined
      ) {
        await wi.patchIssue(client, projectId, a.iid, {
          title: a.title,
          description: descriptionText,
          addLabels,
          removeLabels,
          milestoneId: a.milestoneId,
        });
        primaryWriteApplied = true;
      }

      // #646: RELATED-link sync — AFTER the primary title/description/
      // labels/milestone write above, and BEFORE any parent (re)assignment
      // below. This ordering is what lets the #643 incident's own one-call
      // re-plan (drop a dependency AND assign that same item as parent, in
      // ONE call) actually succeed: the stale link is already gone by the
      // time GitLab's own hierarchy mutation runs. A partial failure here is
      // never silent and never fails the whole call (this family's
      // honest-partial-result doctrine, mirroring "estimate" below) — every
      // add/remove is attempted independently and reported by name.
      let linkSync = null;
      if (linkSyncPlan) {
        const added = [];
        const removed = [];
        const failed = [];
        for (const targetIid of linkSyncPlan.toAdd) {
          try {
            // eslint-disable-next-line no-await-in-loop -- one small list per call, deliberately serial
            await wi.createRelatesToLinksForIids(client, projectId, a.iid, [targetIid]);
            added.push(targetIid);
          } catch (e) {
            failed.push({ action: 'add', targetIid, error: e instanceof Error ? e.message : String(e) });
          }
        }
        for (const link of linkSyncPlan.toRemove) {
          try {
            // eslint-disable-next-line no-await-in-loop -- one small list per call, deliberately serial
            await wi.deleteIssueLink(client, projectId, a.iid, link.issueLinkId);
            removed.push(link.targetIid);
          } catch (e) {
            failed.push({
              action: 'remove',
              targetIid: link.targetIid,
              issueLinkId: link.issueLinkId,
              error: e instanceof Error ? e.message : String(e),
            });
          }
        }
        linkSync = { added, removed, failed };
      }

      if (parentGidGiven) {
        const parentResult = await wi.setWorkItemParent(client, { gid: existing.id, parentGid });
        if (!parentResult.ok) {
          // #646 rework r1 (Reviewer, MR !692, Critical): the up-front
          // pre-check above only covers the two cases THIS tool can itself
          // detect ("still in dependsOn", "still linked") — GitLab can still
          // refuse setWorkItemParent's own hierarchy mutation for other
          // reasons (a cyclic hierarchy, a closed item, any other
          // GitLab-side hierarchy rule) the pre-check never claimed to
          // cover. By the time that refusal reaches here, the primary write
          // above and the RELATED-link sync below it (if either ran) have
          // ALREADY landed for real against GitLab — never rolled back
          // (this family's own doctrine: a half-applied write is honest, a
          // faked rollback is not). A bare refusal here would silently
          // discard that fact. Mirrors the SAME honest-partial-result shape
          // "estimate" already uses a few lines below: the refusal payload
          // carries "linkSync" (null when no sync ran at all) and
          // "primaryUpdateApplied" alongside GitLab's own reason, so the
          // caller is never left thinking nothing happened.
          return ctxLib.refusedResult(
            parentResult.reason,
            Object.assign({}, parentResult, { linkSync, primaryUpdateApplied: primaryWriteApplied }),
          );
        }
      }

      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, a.iid);
      const shaped = wi.shapeWorkItem(node);
      if (linkSync) shaped.linkSync = linkSync;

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
