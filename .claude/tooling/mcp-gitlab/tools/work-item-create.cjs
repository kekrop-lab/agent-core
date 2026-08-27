// VENDORED from agent-core@v2.0.2 — do not edit here; open a task in agent-core
/*
 * tools/work-item-create.cjs — `work_item_create` (#252). Nothing gets
 * created half-formed: every required field is required at the INPUT layer
 * — type, kind::, the entry status of that type's own graph (never an
 * arbitrary node), depends-on (array, possibly empty, never omitted), and
 * the description's two required parts (English body + the
 * communication-language summary). `repo::*` is set by THIS tool from the
 * server's own config (MCP_GITLAB_REPO_LABEL, context.cjs) and is refused
 * as a caller-supplied label; a Task's parent may only be an Issue; a
 * milestone must exist and be open. See work-items.cjs for the shared
 * GraphQL/REST plumbing this handler drives.
 *
 * `follow-up` (#269): this is the ONE place a caller may legitimately ask
 * for that label at all (`tools/lib/user-label-guard.cjs` refuses it
 * everywhere else — label_add/label_remove included — because it is a
 * PROVENANCE marker, not a user label; see that file's header for the full
 * reasoning). Requesting it here enforces THREE of workflow.md §7's own
 * follow-up invariants, all of them mechanically checkable from this call's
 * own arguments: no milestone at all; depends-on: none (never an inferred
 * dependency); and — added in #269 rework round 1, after a review finding
 * that the first pass silently omitted it while explicitly disclaiming its
 * sibling below — the origin invariant: "Its origin — the Task or MR
 * discussion it came out of — is named in its description as a plain `#N`
 * reference, never a closing keyword" (workflow.md §7, the sentence right
 * after the four constraint bullets). This is checked here as a NECESSARY
 * but not sufficient condition, exactly like the other two: `a.english`
 * must contain at least one line with a bare `#<digits>` reference that is
 * not itself part of a closing-keyword hit (reusing
 * `tools/lib/closing-keywords.cjs`'s own HIT_RE, derived from
 * closing-keyword-guard.sh's KEYWORD_RE/REF_RE, rather than a second copy
 * of that pattern). It cannot prove the reference actually names the
 * correct originating Task/MR — no tool call can, short of re-reading the
 * caller's mind — only that SOME plain `#N` reference is present and that
 * it is not wrapped in "Closes #N"/"Fixes #N"/etc.
 *
 * A fourth invariant (status::backlog, never status::ready) needs no
 * separate check here — it already holds for EVERY Task/Issue this tool
 * creates, follow-up or not, because `status::backlog`/`issue::backlog` is
 * the only entry state either graph declares (policy.cjs's
 * TASK_GRAPH/ISSUE_GRAPH, checked above by `statusCheck`). A fifth
 * invariant ("created by the run that found the loose end", §7's "Who
 * creates one") names WHO is calling, not a fact this tool can read from
 * its own arguments — it is not enforced here, and this comment says so
 * rather than silently claiming a coverage this tool does not have.
 *
 * A sixth invariant — §7's "four constraints" bullet "no invented label"
 * (a `module::*`, or a `kind::*` the project does not already carry, stays
 * the user's call exactly as §2/§3 already say; a follow-up that would need
 * one is described in prose instead) — was omitted from this header
 * entirely until #269 rework round 2 named the gap. It splits into two
 * halves that land in DIFFERENT buckets, not one:
 *   - The `kind::*` half needs no separate check here, the same way the
 *     fourth invariant above does not: `kind` is a closed vocabulary
 *     (`policy.validateKind`, checked above by `kindCheck`), and a literal
 *     `kind::*` string passed through `labels` is already refused by
 *     `structuralAttempt`/`wi.KIND_LABEL_RE` — this tool structurally
 *     cannot invent a new `kind::*`, follow-up or not.
 *   - The `module::*` half is UNCHECKABLE here, the same class as the
 *     fifth invariant above, and for the same shape of reason: whether a
 *     `module::*` name passed through `labels` already exists in the
 *     project, or is being invented for the first time, is project state
 *     this call's own arguments do not carry (policy.cjs's own comment:
 *     "a consumer's module::* labels are still free-form here" — no closed
 *     vocabulary the way `kind` has one), and confirming existence would
 *     need an extra label-listing round trip this handler does not
 *     otherwise make. Even that round trip would not be enough on its own:
 *     GitLab's REST `add_labels` (work-items.cjs's `patchIssue`)
 *     auto-creates a label that does not yet exist, so an existence check
 *     could tell "new" from "pre-existing" but still could not tell
 *     "invented without the user's agreement" from "a brand-new module
 *     label the user just approved in this exchange" — that authorization
 *     fact lives in the conversation between the Architect and the user
 *     (`manifesto.md` §1's default analysis-and-plan mode, workflow.md
 *     §2/§3's creation authority), never in a `work_item_create` call's own
 *     arguments.
 *
 *     There is a second, independent reason this tool must not harden that
 *     into a check even if it could: whether `module::*` is legitimate AT
 *     ALL is itself a per-consumer policy fact, not a portable one — THIS
 *     project bans it outright (`.claude/workflow_overrides.md` §2: "none
 *     exist, and none may be invented"; `.claude/module-lifecycle_overrides.md`
 *     §0: "no modules here"), while mcp-gitlab itself ships as generic,
 *     portable `tooling/` to other consumers (see
 *     `tools/lib/closing-keywords.cjs`'s own header for that vendoring
 *     shape) whose own `module-lifecycle_overrides.md` may legitimately use
 *     `module::*` routinely. A single hard-coded rule here would be wrong
 *     for one side or the other. This invariant therefore belongs one
 *     layer up — the project's own `workflow_overrides.md`/
 *     `module-lifecycle_overrides.md` plus the Architect's own creation
 *     judgment against them — and stays enforced there, by not calling this
 *     tool with an uninvented label in the first place, exactly as §7's own
 *     text already says ("stays the user's call").
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const { FOLLOW_UP_LABEL } = require('./lib/user-label-guard.cjs');
const { buildHitRegex } = require('./lib/closing-keywords.cjs');

// A bare "#<digits>" reference — workflow.md §7's "plain `#N` reference".
// Deliberately NARROWER than closing-keyword-guard.sh's own REF_RE (which
// also allows an "owner/repo#N" cross-project prefix): a follow-up's origin
// is always a Task/MR in THIS project (§7 talks about "the Task or MR
// discussion it came out of"), so a reference carrying an owner/repo prefix
// is deliberately EXCLUDED from counting as this invariant's "#N" — such a
// reference names an item in a DIFFERENT project's tracker, which is not
// "the Task or MR discussion" this follow-up came out of, however plainly
// it is written.
//
// #269 (rework round 2) enforced that exclusion with a negative lookbehind
// inspecting only the SINGLE character immediately before "#". That over-
// refused: a genuinely bare, in-project reference following a period or a
// hyphen ("ref.#123", "pre-work-#123") was rejected too, because the one
// character it checked ('.' or '-') is also a character REF_RE's own path
// charset allows — the lookbehind could not tell "the tail of a path
// segment" from "an unrelated word ending in punctuation, followed by a
// reference" (#271, follow-up of #269).
//
// Fixed here by matching the actual disqualifying SHAPE instead of a single
// preceding character: a cross-project reference is a slash-joined path
// segment — REF_RE's own `[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+` — sitting
// directly against the "#". So the lookbehind now asks "does the run of
// path characters immediately before '#' contain a '/' anywhere in it?"
// rather than "is the single character right before '#' a path character?".
// JS lookbehind is variable-length (unlike POSIX ERE), so this is a single
// expression: `[A-Za-z0-9_.-]*\/[A-Za-z0-9_.-]*` immediately before "#",
// negated. A run with no slash in it — "ref.", "pre-work-", or nothing at
// all (start of line, after a space/bracket) — never matches that inner
// pattern, so the lookbehind holds and "#N" counts as bare. A run
// containing one or more slashes — "owner/repo", "group/sub/project", or
// the tail of a full URL — always contains a substring of that shape ending
// right at "#", so the lookbehind's negation fails and the reference is
// excluded, exactly as before. The path charset itself is UNCHANGED from
// #269 — still exactly REF_RE's own `[A-Za-z0-9_.-]`, so this stays aligned
// with closing-keyword-guard.sh's own idea of what a path segment looks
// like; only the SHAPE being tested (a run containing a slash, not a single
// character) changed.
//
// What this does NOT catch (stated honestly, not implied away): a
// same-namespace short form ("myproject#123", no slash at all) is not
// excluded by this pattern, because REF_RE itself does not treat that shape
// as a cross-project reference either — GitLab's own cross-reference syntax
// aside, staying inside REF_RE's charset/shape is the deliberate alignment
// decision here, not an oversight. A slash separated from "#" by intervening
// non-path characters (e.g. a stray space right before "#" — "owner/repo
// #123") is likewise not excluded, because the run of path characters
// immediately adjacent to "#" no longer contains a slash once that
// character sits in between, so the lookbehind's negation holds and the
// reference counts as bare; GitLab's own cross-project syntax does not
// recognize a path segment separated from "#" by whitespace as a
// namespace/project token either, so excluding it would refuse strictly
// more than REF_RE's own shape does. (A stray space earlier in the run
// instead — e.g. "owner /repo#123", where the slash still sits directly
// against the path text touching "#" — does NOT hit this case: the
// lookbehind still finds a contiguous slash-bearing run ending at "#" and
// the reference is excluded, exactly like the ordinary "owner/repo#123"
// case above.) See the BARE_REF_RE oracle cases in
// tests/mcp-gitlab-work-items.test.sh for the pinned accept/refuse
// behaviour in both directions.
//
// Also stated honestly: the charset is ASCII-only ("/" plus
// `[A-Za-z0-9_.-]`), the same as closing-keyword-guard.sh's own REF_RE
// (deliberate alignment, not an oversight — see the file header). A Unicode
// slash look-alike standing in for the real separator — fullwidth solidus
// "／" (U+FF0F), fraction slash "⁄" (U+2044), or a backslash "\" — is not in
// that charset either, so "owner／repo#123" is NOT excluded by this
// pattern: it counts as bare, same as "owner⁄repo#123" and
// "owner\repo#123". This is not treated as a practical hole: GitLab's own
// cross-project reference syntax does not recognize any of those characters
// as a path separator either, so refusing them here would again refuse
// strictly more than REF_RE's own shape does.
const BARE_REF_RE = /(?<![A-Za-z0-9_.-]*\/[A-Za-z0-9_.-]*)#[0-9]+/;

/**
 * True when `text` contains at least one line with a bare `#N` reference
 * that is not itself part of a closing-keyword hit (e.g. "Fixes #123" does
 * NOT count — workflow.md §7 requires the reference "never a closing
 * keyword"; "See #123" or "Follow-up of #123" does). Per-line, like
 * closing-keywords.cjs's own findHit — a hit and a plain reference sharing
 * one line would be indistinguishable from a hit alone under a whole-text
 * check, which is a conservative acceptable-refusal that keeps this
 * matching the shape of the other two follow-up invariants above: cheap,
 * necessary-but-not-sufficient, never a claim of full comprehension of the
 * text.
 */
function hasPlainOriginReference(text) {
  const hitRegex = buildHitRegex();
  const lines = String(text === undefined || text === null ? '' : text).split(/\r?\n/);
  return lines.some((line) => BARE_REF_RE.test(line) && !hitRegex.test(line));
}

module.exports = {
  name: 'work_item_create',
  description:
    'Creates a Task or Issue with every required field validated up front: type, kind::, the entry status ' +
    'of that type\'s own graph, depends-on (array, possibly empty — never omitted), and a two-part ' +
    'description (English body + communication-language summary). repo::* is set by the server, never ' +
    'accepted as input. A Task\'s parent may only be an Issue; an Issue takes no parent. A milestone must ' +
    'exist and be open. Returns the same parsed structure work_item_get returns.',
  inputSchema: {
    type: 'object',
    properties: {
      type: { type: 'string', description: 'Work-item type: "Issue" or "Task".' },
      title: { type: 'string' },
      kind: { type: 'string', description: 'One of the portable kind:: values (chore/feature/bug).' },
      status: { type: 'string', description: 'The entry status:: (Task) or issue:: (Issue) label of that type\'s own graph.' },
      dependsOn: {
        type: 'array',
        description: 'Required, possibly empty. Each entry: {"link": <iid or external ref>, "kind": "task"|"issue"|"external"}.',
        items: {
          type: 'object',
          properties: {
            // "link" is a bare positive-integer iid for "task"/"issue", or a
            // non-empty free string for "external" — policy.cjs's own
            // validateDependsOnEntry owns that cross-field correlation
            // (never resolved for "external", per workflow.md §7); this
            // schema only bounds the TYPE space both shapes can occupy.
            link: { type: ['string', 'integer'] },
            kind: { type: 'string' },
          },
          required: ['link', 'kind'],
          // #304: closes the worst of the four gaps the Task named —
          // policy.cjs's validateDependsOnEntry accepted a stray key
          // silently, and serializeDependsOn then wrote it, raw, straight
          // into the tracker description (JSON.stringify(list)). Reconciled
          // here at the schema layer rather than hand-patched into
          // validateDependsOnEntry itself.
          additionalProperties: false,
        },
      },
      summary: { type: 'string', description: 'The communication-language summary (equals "english" when that language is English).' },
      summaryLanguage: { type: 'string', description: 'e.g. "en", "ru".' },
      english: { type: 'string', description: 'The English body.' },
      parent: { type: 'integer', description: 'Optional parent Issue iid (Task only — an Issue takes no parent).' },
      milestoneId: { type: 'integer', description: 'Optional numeric milestone id (not iid) — must exist and be open.' },
      labels: {
        type: 'array',
        description:
          'Optional extra user labels. Never a repo::/status::/issue::/kind:: name — those are structurally owned. ' +
          '"follow-up" is accepted here only (workflow.md §7 provenance marker) and requires no "milestoneId", an ' +
          'empty "dependsOn", and a plain "#N" origin reference (never a closing keyword) somewhere in "english".',
        items: { type: 'string' },
      },
    },
    required: ['type', 'title', 'kind', 'status', 'dependsOn', 'summary', 'summaryLanguage', 'english'],
    additionalProperties: false,
  },
  async handler(args) {
    const a = args || {};

    const typeCheck = policy.validateWorkItemType(a.type);
    if (!typeCheck.ok) return ctxLib.refusedResult(typeCheck.reason, typeCheck);
    const itemType = a.type; // "Issue" | "Task"
    const itemTypeLower = itemType.toLowerCase();

    if (typeof a.title !== 'string' || a.title.trim() === '') {
      return ctxLib.refusedResult('work_item_create requires a non-empty "title"');
    }

    const kindCheck = policy.validateKind(a.kind);
    if (!kindCheck.ok) return ctxLib.refusedResult(kindCheck.reason, kindCheck);

    if (a.status === undefined || a.status === null) {
      return ctxLib.refusedResult('work_item_create requires "status" — the entry state of this type\'s own graph');
    }
    const statusCheck = policy.validateStatusTransition(itemTypeLower, { from: null, to: a.status });
    if (!statusCheck.ok) return ctxLib.refusedResult(statusCheck.reason, statusCheck);

    if (a.dependsOn === undefined) {
      return ctxLib.refusedResult('work_item_create requires "dependsOn" as an array — [] means "none", written explicitly');
    }
    const dependsOnCheck = policy.validateDependsOnList(a.dependsOn);
    if (!dependsOnCheck.ok) return ctxLib.refusedResult(dependsOnCheck.reason, dependsOnCheck);

    const renderCheck = policy.renderDescription({
      summary: a.summary,
      summaryLanguage: a.summaryLanguage,
      english: a.english,
      dependsOn: a.dependsOn,
    });
    if (!renderCheck.ok) return ctxLib.refusedResult(renderCheck.reason, renderCheck);

    if (itemType === 'Issue' && a.parent !== undefined && a.parent !== null) {
      return ctxLib.refusedResult('an Issue takes no parent (workflow.md\'s own hierarchy rule)');
    }

    const extraLabels = Array.isArray(a.labels) ? a.labels : [];
    const repoAttempt = extraLabels.find((l) => wi.REPO_LABEL_RE.test(l));
    if (repoAttempt) {
      return ctxLib.refusedResult(
        `"${repoAttempt}" is a repo::* label — set by the server from its own config, never an accepted input`,
      );
    }
    const structuralAttempt = extraLabels.find(
      (l) => wi.KIND_LABEL_RE.test(l) || wi.STATUS_LABEL_RE.test(l) || wi.ISSUE_STATUS_LABEL_RE.test(l) || l === policy.BLOCKED_LABEL,
    );
    if (structuralAttempt) {
      return ctxLib.refusedResult(
        `"${structuralAttempt}" belongs to a structural label family — use the dedicated "kind"/"status" fields instead of "labels"`,
      );
    }

    // follow-up (#269): a provenance marker, not a user label — see this
    // file's own header and tools/lib/user-label-guard.cjs's for why. Its
    // three mechanically-checkable creation-time invariants (workflow.md
    // §7: "no milestone", "depends-on: none", and the origin "plain `#N`
    // reference, never a closing keyword") are enforced HERE, since this is
    // the only place the label may be requested at all.
    if (extraLabels.includes(FOLLOW_UP_LABEL)) {
      if (a.milestoneId !== undefined && a.milestoneId !== null) {
        return ctxLib.refusedResult(
          `"${FOLLOW_UP_LABEL}" is a provenance marker for an unplanned, mid-run addition (workflow.md §7) — a ` +
            'follow-up is by definition unscheduled, so it cannot also carry a "milestoneId"',
        );
      }
      if (a.dependsOn.length > 0) {
        return ctxLib.refusedResult(
          `"${FOLLOW_UP_LABEL}" requires "dependsOn: []" (workflow.md §7's "depends-on: none" — never an inferred ` +
            'dependency for a follow-up)',
        );
      }
      if (!hasPlainOriginReference(a.english)) {
        return ctxLib.refusedResult(
          `"${FOLLOW_UP_LABEL}" requires its origin — the Task or MR discussion it came out of — named in "english" ` +
            'as a plain "#N" reference, never a closing keyword (workflow.md §7)',
        );
      }
    }

    return ctxLib.asToolResult(async () => {
      const { client, projectId, repoLabel } = ctxLib.getClient();
      if (!repoLabel) {
        return ctxLib.refusedResult(
          'this server has no MCP_GITLAB_REPO_LABEL configured — work_item_create cannot set the required repo::* label',
        );
      }

      const fullPath = await wi.fetchProjectFullPath(client, projectId);

      // Parent (Task only): must resolve to an existing, Issue-typed work item.
      let parentGid = null;
      if (a.parent !== undefined && a.parent !== null) {
        const parentNode = await wi.fetchWorkItemNodeByIid(client, fullPath, a.parent);
        if (!parentNode) {
          return ctxLib.refusedResult(`parent #${a.parent} does not exist on this project`);
        }
        const parentType = parentNode.workItemType && parentNode.workItemType.name;
        if (parentType !== 'Issue') {
          return ctxLib.refusedResult(
            `a Task's parent may only be an Issue — #${a.parent} is a "${parentType}"`,
          );
        }
        parentGid = parentNode.id;
      }

      // Milestone: must exist and be open.
      if (a.milestoneId !== undefined && a.milestoneId !== null) {
        const milestoneCheck = await wi.resolveOpenMilestone(client, projectId, a.milestoneId);
        if (!milestoneCheck.ok) return ctxLib.refusedResult(milestoneCheck.reason, milestoneCheck);
      }

      // Internal depends-on entries must resolve to existing items.
      const unresolved = await wi.findUnresolvedInternalDependsOn(client, projectId, a.dependsOn);
      if (unresolved.length > 0) {
        return ctxLib.refusedResult('one or more internal depends-on entries do not resolve to an existing item', {
          unresolved,
        });
      }

      // Assemble and structurally validate the final label set before creating anything.
      const statusLabel = a.status;
      const kindLabel = `kind::${a.kind}`;
      const finalLabels = [kindLabel, statusLabel, repoLabel].concat(extraLabels);
      const labelSetCheck = policy.validateLabelSet(itemTypeLower, finalLabels);
      if (!labelSetCheck.ok) return ctxLib.refusedResult(labelSetCheck.reason, labelSetCheck);

      const typeIds = await wi.fetchWorkItemTypeIds(client, fullPath);
      const createResult = await wi.createWorkItem(client, {
        fullPath,
        typeId: typeIds[itemType],
        title: a.title,
        parentGid,
      });
      if (!createResult.ok) return ctxLib.refusedResult(createResult.reason, createResult);

      await wi.patchIssue(client, projectId, createResult.iid, {
        description: renderCheck.text,
        addLabels: finalLabels,
        milestoneId: a.milestoneId !== undefined && a.milestoneId !== null ? a.milestoneId : undefined,
      });

      if (a.dependsOn.length > 0) {
        await wi.createRelatesToLinks(client, projectId, createResult.iid, a.dependsOn);
      }

      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, createResult.iid);
      return ctxLib.textResult(wi.shapeWorkItem(node));
    });
  },
};
