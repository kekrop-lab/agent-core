// VENDORED from agent-core@v2.32.0 — do not edit here; open a task in agent-core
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
 * STRUCTURAL-LABEL REFUSAL IS SHARED, NOT OWNED HERE (#345): the
 * "structuralAttempt" check below consults `structuralFamilyOf`
 * (tools/lib/user-label-guard.cjs), the SAME function `label_add`/
 * `label_remove`/`work_item_update` consult — never a second, hand-typed
 * list of family prefixes. That file's own header records the full family
 * table and the reasoning; this file only special-cases "follow-up" out of
 * the generic refusal, because creation is the one place it may legitimately
 * be requested (see the dedicated block below).
 *
 * `follow-up` (#269): this is the ONE place a caller may legitimately ask
 * for that label at all (`tools/lib/user-label-guard.cjs` refuses it
 * everywhere else — label_add/label_remove included — because it is a
 * PROVENANCE marker, not a user label; see that file's header for the full
 * reasoning). Requesting it here enforces TWO of workflow.md §7's own
 * follow-up invariants, both mechanically checkable from this call's own
 * arguments: no milestone at all; and — added in #269 rework round 1, after
 * a review finding that the first pass silently omitted it while explicitly
 * disclaiming its sibling below — the origin invariant: "Its origin — the
 * Task or MR discussion it came out of — is named in its description as a
 * plain `#N` reference, never a closing keyword" (workflow.md §7, the
 * sentence right after the four constraint bullets). This is checked here
 * as a NECESSARY but not sufficient condition, exactly like the milestone
 * check: `a.english` must contain at least one line with a bare `#<digits>`
 * reference that is not itself part of a closing-keyword hit (reusing
 * `tools/lib/closing-keywords.cjs`'s own HIT_RE, derived from
 * closing-keyword-guard.sh's KEYWORD_RE/REF_RE, rather than a second copy
 * of that pattern). It cannot prove the reference actually names the
 * correct originating Task/MR — no tool call can, short of re-reading the
 * caller's mind — only that SOME plain `#N` reference is present and that
 * it is not wrapped in "Closes #N"/"Fixes #N"/etc.
 *
 * `depends-on` (#332, reversing #269's original stance): workflow.md §7's
 * third constraint bans an INFERRED dependency, never the field itself — a
 * dependency the creator has actually observed (a concrete, already-named
 * overlapping resource surface with a specific other item, per §7/§11) must
 * be recordable, or the very obligation §11 places on the Architect to
 * record such an overlap at planning time cannot be honoured for a
 * follow-up. Whether a given `dependsOn` entry is "known" or "guessed" is a
 * fact about the CALLER's own reasoning, never something this call's
 * arguments can prove either way — so this tool no longer refuses a
 * non-empty `dependsOn` on a follow-up outright (dropped here, #332); it is
 * instead validated exactly like on any other item it creates: each internal
 * entry must resolve to an existing Task/Issue (the `checkInternalDependsOnState`
 * lookup below), and `blocked` is derived from it the SAME way (#324) —
 * no follow-up-specific carve-out remains on this field at all. Enforcing
 * "known, not inferred" itself stays where workflow.md §7 puts it: on the
 * creator's own judgment at the moment of creation, never on this tool.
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
 * `follow-up` IS TASK-ONLY (agent-core Task #574, deciding a question §7
 * itself left open): workflow.md §7's loose-end fork routes a mid-run find
 * to one of three shapes — a parented child Task, a `follow-up` Task, or a
 * new Issue — and its own "`follow-up` Task constraints" bullet list is
 * explicitly scoped "(Q2's yes branch only)"; the Issue branch is described
 * only as "a new Issue (`issue::backlog`, under the ordinary Issue creation
 * authority above)", never as carrying this marker. `labels.cjs`'s own
 * `LABEL_METADATA['follow-up']` description ("no milestone, status::backlog
 * ...") is itself written in Task-only vocabulary — there is no
 * "issue::backlog" analogue anywhere in that sentence. Both of §7's own
 * loose-end shapes (the follow-up Task and the new Issue) still name their
 * origin as a plain `#N` reference — that half of provenance is common to
 * both — but only the Task shape is additionally marked `follow-up`; an
 * Issue-shaped loose end is created exactly like any other Issue (kind::,
 * issue::backlog, repo::, the `#N` reference in its own English body) and
 * carries no marker label at all. Enforced below: requesting `follow-up`
 * together with `type: "Issue"` is refused outright, before any of the
 * marker's other two invariants (no milestone; the origin reference) are
 * even checked, since neither of those questions can be reached at all once
 * the item type itself already disqualifies the request.
 *
 * A sixth invariant — §7's "four constraints" bullet "no invented label"
 * (a new user label — a `module::*` where the project uses the opt-in
 * `modules` layer — or a `kind::*` the project does not already carry, stays
 * the user's call, carried by `label_create`'s own description; a follow-up
 * that would need one is described in prose instead) — was omitted from this header
 * entirely until #269 rework round 2 named the gap. It splits into two
 * halves that land in DIFFERENT buckets, not one:
 *   - The `kind::*` half needs no separate check here, the same way the
 *     fourth invariant above does not: `kind` is a closed vocabulary
 *     (`policy.validateKind`, checked above by `kindCheck`), and a literal
 *     `kind::*` string passed through `labels` is already refused by
 *     `structuralAttempt` (`structuralFamilyOf`, tools/lib/user-label-guard.cjs
 *     — #345) — this tool structurally cannot invent a new `kind::*`,
 *     follow-up or not.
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
 *     ALL is itself a per-consumer policy fact, not a portable one —
 *     mcp-gitlab ships as generic, portable `tooling/` to consumers (see
 *     `tools/lib/closing-keywords.cjs`'s own header for that vendoring
 *     shape), some of which use `module::*` routinely. A project with no
 *     modules says so in its own config (`"noModules": true`) and `label_create` refuses a `module::*` name
 *     there. This tool cannot check it: it only ATTACHES labels that
 *     already exist, never creates one, so the refusal at creation is the
 *     one place the declaration bites. Whether a given item should carry a
 *     `module::*` stays the Architect's own judgment, exactly as §7's own
 *     text already says ("stays the user's call").
 *
 * `blocked` (#324, workflow.md §7's "Creation-time consequence"): derived
 * inside this SAME handler, in the SAME write as kind::/status::/repo:: —
 * never a second, follow-up call (§3: "always derived ... never set or
 * left off independently") — and still refused as caller input, exactly
 * like every other structural label (`structuralAttempt` above). See the
 * dedicated comment at its call site below for the mechanics; this
 * paragraph only records the one-line rule this file's header was missing
 * before #324: any `dependsOn` entry of kind `external` -> blocked always
 * (an opaque reference never resolves); any internal (`task`/`issue`)
 * entry whose target is still open at creation time -> blocked; otherwise
 * -> not blocked. `policy.deriveBlocked` is the single source of that
 * arithmetic — this file supplies it the depends-on list and the
 * just-looked-up closed-iid set, nothing more.
 *
 * ---------------------------------------------------------------------
 * Full audit (#324's own Scope item 4): every workflow.md §2/§3/§7 rule
 * that is mechanically checkable from a work_item_create call's own
 * arguments plus the lookups it already makes, landed in exactly one of
 * two buckets below. Nothing in §2/§3/§7 is left unaccounted for.
 *
 * ENFORCED AND TESTED (tests/mcp-gitlab-work-items.test.sh unless noted):
 *   - §2 label vocabulary per item type (Issue: issue::/kind::/repo::;
 *     Task: kind::/status::/repo::), depends-on required — the required-
 *     field cases (Case 1) plus the happy-path label assertions (Case 6).
 *   - §2/§3 status:: / issue:: must be the graph's own entry state, never
 *     an arbitrary node — `statusCheck` (Case 2).
 *   - §2 repo::* is server-set, never caller-supplied — `repoAttempt`
 *     guard plus the downstream "exactly-one-repo" structural rule
 *     (Case 5, Case 11a/11b).
 *   - §2 depends-on's machine-readable form (fixed serialization, comma-
 *     separated tokens, `depends-on: none`) — `policy.validateDependsOnList`
 *     / `renderDescription`, exercised by the happy-path round trip
 *     (Case 6) and the schema-layer stray-key refusal
 *     (tests/mcp-gitlab-schema-validate.test.sh, "dependsOn[0].bogus").
 *   - §3/§7 the `blocked` creation-time consequence itself — #324's own
 *     derivation matrix (see the dedicated test block for the full case
 *     list), the one-request write-shape assertion, and the "blocked"
 *     literal still refused as input (regression case carried forward
 *     from before #324).
 *   - #345: EVERY structural family (kind::/status::/issue::/repo::/
 *     blocked/handoff::/review::/qa::) is refused through "labels" via the
 *     ONE shared `structuralFamilyOf` (Case 5h) — handoff::/review::/qa::
 *     were previously not even checked by this tool's own hand-typed list.
 *   - §7 an unresolved internal depends-on entry refuses creation and
 *     creates nothing — Case 7 (kept green by #324's own refactor: the
 *     combined existence+state lookup still refuses on a 404 exactly as
 *     the old two-lookup form did).
 *   - §7 a non-open milestone / a Task parented to a Task / an Issue given
 *     a parent all refuse ahead of any creation — Case 3, Case 4.
 *   - §7 follow-up's mechanically-checkable constraints (marker accepted
 *     only here; no milestone; the plain `#N` origin reference, never a
 *     closing keyword) — Case 5b, 5d, 5e. `dependsOn: []` is still accepted
 *     unchanged (Case 5c); a non-empty `dependsOn` on a follow-up is no
 *     longer refused (#332) — it is instead exercised by the SAME
 *     internal-resolution / `blocked`-derivation cases every other item
 *     goes through (Case 7, #324's derivation matrix), with two dedicated
 *     follow-up cases added for the open- and closed-dependency shapes
 *     (Case 5f/5g). The `kind::*` half of "no invented label" needs no
 *     separate case, for the same structural reason the sixth invariant
 *     above already gives.
 *   - §2 `kind` is a closed, portable vocabulary (`policy.validateKind`) —
 *     was enforced but UNTESTED at both the policy layer and this tool's
 *     own boundary before #324; closed by #324's own
 *     "create-invalid-kind-refused" case.
 *   - §7 `follow-up` is Task-only (agent-core Task #574) — refused outright
 *     when requested together with `type: "Issue"`, before the marker's own
 *     milestone/origin-reference invariants are even reached — a dedicated
 *     case in tests/mcp-gitlab-work-items.test.sh. An Issue-shaped loose end
 *     (`issue::backlog`, no parent, a plain `#N` origin reference in its own
 *     `english`, no marker label) creates cleanly through the SAME entry-
 *     status/label-set machinery every other Issue already goes through —
 *     proven by a dedicated happy-path case, the closest this test harness
 *     (a local fake GitLab fixture, never the live instance — this tool is
 *     Architect-only, see policy.cjs's `ARCHITECT_ONLY_TOOLS`, so no Coder
 *     dispatch can exercise it against the real project) comes to the
 *     Task's own "proven against the live instance" done-when; the first
 *     Architect-authored Issue-shaped loose end this tool actually creates
 *     is the real proof.
 *   - #688: three content checks, owned by tools/lib/work-item-checks.cjs
 *     (its header has the rules) and tested in tests/mcp-gitlab-work-item-
 *     checks.test.sh plus the exemption cases in tests/mcp-gitlab-work-
 *     items.test.sh: (a) the summary against the project's own
 *     `communication_language` (read at call time via language-config.cjs —
 *     the earlier belief that this vendored module could not read it was
 *     wrong; status_transition already did): language-code match for every
 *     non-English language, plus a script check for the languages that
 *     have a table row (today `ru`); (b) a milestone where the project
 *     declares `workItems.usesMilestones` — `milestoneId` or the explicit
 *     `noMilestone: true`, a follow-up Task exempt; (c) a Task's
 *     completion-condition section ("Done when"/"Oracle" by default). An
 *     Issue is not checked for (c); a follow-up Task is exempt from (b)
 *     only.
 *
 * EXPLICITLY UNENFORCEABLE HERE (named, not silently absent):
 *   - §3/§7 "who is calling" (creation authority is the Architect's
 *     alone; a follow-up's own "who creates one" is the same fact) — not
 *     readable from this call's own arguments; already named above (the
 *     fifth invariant).
 *   - §7 user labels (`module::*` under the `modules` layer) — whether a `module::*` label is pre-existing or
 *     being invented, and whether the project even permits the family at
 *     all, is project-state/project-policy this call cannot read; already
 *     named above (the sixth invariant, module:: half).
 *   - §7 a follow-up's `depends-on` being "known" rather than "inferred"
 *     (#332) — whether the caller actually observed a concrete overlapping
 *     resource surface with the specific item named, or is only guessing at
 *     a plausible order, is a fact about the CALLER's own reasoning at the
 *     moment of creation, not about this call's arguments; already named
 *     above (the third invariant). This tool enforces only what §7 itself
 *     leaves mechanical: the named dependency must resolve to a real item.
 *   - §7 the cross-project tracker boundary — not applicable to this
 *     call at all, in either direction: `work_item_create` has no
 *     cross-project argument and only ever addresses the single project
 *     `context.cjs` resolves the client against, so there is no
 *     cross-project write this handler could make to refuse in the first
 *     place; the boundary is enforced by the absence of the capability,
 *     not by a check.
 *   - §7 "found outside an active Task run" vs. "found inside one" (which
 *     of the two bug-creation channels applies) — a fact about workflow
 *     context, not about this call's own arguments; this tool creates
 *     whatever `kind::bug` Task it is asked to create either way, exactly
 *     like any other Task (§7: "no route is prescribed for a `kind::bug`
 *     Task").
 *   - §3 the label-mutation mechanic ("via MCP tools, never `glab`
 *     command-line flag syntax") binds WHICH TOOL an agent chooses to
 *     call, not anything expressible inside one `work_item_create`
 *     argument set — there is no `glab` code path inside this handler to
 *     refuse.
 *   - §7 follow-up's four constraints holding on `work_item_update` too
 *     (a caller adding a milestone/dependsOn to an existing `follow-up`
 *     item afterward) is a DELIBERATE asymmetry, not a hole — decided and
 *     reasoned in `work-item-update.cjs`'s own header, not repeated here.
 *   - §2 the mandatory-per-project `repo::<...>` backfill on a Task that
 *     predates the marker, and §7's "recorded at the source, collected
 *     later" (a Task's closing report records its own follow-ups) are
 *     both facts about EXISTING items / a DIFFERENT tool's (the former close procedure)
 *     own bookkeeping, not this call's own creation-time behaviour.
 *   - The removal side of `blocked` at Task/Issue close is `item_close`'s own
 *     dependent clearing (#689, tests/mcp-gitlab-item-close-dependents.test.sh),
 *     and a `depends-on` edit re-derives it in `work_item_update` — this tool
 *     only ever derives it at creation.
 *
 * PARENT-IN-DEPENDS-ON PRE-CHECK (agent-core Task #646, child of Issue
 * #643's sibling incident): a Task created with both "parent" and a
 * "dependsOn" naming that SAME parent is refused up front, before the item
 * ever exists, rather than being created and then failing when
 * `createRelatesToLinksForIids` (below) tries to link it to an item GitLab
 * would refuse to also accept as its parent. A synchronous check against the
 * already-validated `dependsOn` array — no GitLab lookup needed, since
 * nothing exists yet to look up — unlike `work_item_update`'s own sibling
 * pre-check (`work-item-update.cjs`'s own header), which also has an
 * EXISTING RELATED link to reason about; a freshly-created item has none.
 *
 * HONEST-PARTIAL LINK CREATION (agent-core Task #646 rework round 1,
 * Architect scope decision folded into the same Task as the parent
 * pre-check above — same link surface, same doctrine): the item already
 * exists by the point this tool creates its `relates_to` links (the create
 * mutation, the description/label PUT, and the milestone all already
 * landed), and is NEVER rolled back to fake atomicity if one of those link
 * POSTs fails — the identical "never fake atomicity" doctrine the
 * "estimate" second-request comment a few paragraphs below already states.
 * Before this rework round, the whole-list `createRelatesToLinks` awaited
 * every entry in one throw-on-first-failure sweep, so a single failing link
 * POST propagated as a bare `isError:true` refusal naming nothing about the
 * work item that had just been created, or which of its sibling links (if
 * any) had already landed — the caller had no way to tell "nothing was
 * created" from "the item exists but one dependency link is missing".
 * Fixed by looping per internal entry, calling
 * `createRelatesToLinksForIids` once per target (the SAME per-entry idiom
 * `work_item_update`'s own RELATED-link sync already uses) rather than the
 * whole-list `createRelatesToLinks`, and reporting the outcome as a
 * "linkSync": {added, failed} field on the result — never a "removed" key,
 * since nothing is ever removed at creation time (unlike
 * `work_item_update`'s own three-key "linkSync" shape).
 */

'use strict';

const policy = require('../policy.cjs');
const ctxLib = require('../context.cjs');
const wi = require('../work-items.cjs');
const { FOLLOW_UP_LABEL, structuralFamilyOf } = require('./lib/user-label-guard.cjs');
const { buildHitRegex } = require('./lib/closing-keywords.cjs');
const checks = require('./lib/work-item-checks.cjs');
const languageConfig = require('./lib/language-config.cjs');
const factsField = require('./lib/facts-field.cjs');
const factsLayer = require('./lib/facts-layer.cjs');
const uiElementsField = require('./lib/ui-elements-field.cjs');
const uiStaleGuard = require('./lib/ui-stale-guard.cjs');
const requirementsField = require('./lib/requirements-field.cjs');
const requirementsLayer = require('./lib/requirements-layer.cjs');
const { createNote } = require('./lib/notes.cjs');
const { validateAskArgs, renderQuestion } = require('./lib/park-schema.cjs');
const assigneeLib = require('./lib/assignee.cjs');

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
    'Creates a Task or Issue, every required field validated up front: type, kind::, the entry status of that ' +
    'type\'s own graph, depends-on (an array, possibly empty, never omitted) and a two-part description ' +
    '(English body + communication-language summary). repo::* is set by the server, never accepted as input. ' +
    'A Task\'s parent may only be an Issue; an Issue takes NO parent at all (there are no Epics), so a loose ' +
    'end filed as an Issue names its origin only as a plain "#N" reference in its own description. A ' +
    'milestone must exist and be open; where the project declares it uses milestones, a create without ' +
    '"milestoneId" is refused unless it passes "noMilestone": true or is a follow-up Task. Where the project ' +
    'communication_language is not English, "summaryLanguage" must match it (a Cyrillic summary for Russian). A ' +
    'Task English body must carry a completion-condition section (a "Done when" or "Oracle" heading by ' +
    'default); an Issue is not checked. A Task given both "parent" and a "dependsOn" naming that same parent ' +
    'is refused before it exists. Every refusal says what to pass instead. ' +
    'The same-project relates_to links for "dependsOn" are created after the item exists and are never ' +
    'rolled back: the result carries "linkSync" {added, failed} whenever any was attempted. Optional ' +
    '"estimateSeconds" (0 clears) is applied by a second, best-effort request after the item exists; ' +
    'its failure never rolls back the item, and the result still carries the new iid plus "estimate" ' +
    '({ok:true, seconds, human} or {ok:false, requestedSeconds, error}). "facts" (Tasks only) names fact IDs ' +
    'and is checked against the fact corpus when the docs layer is on. "park" (Task only) creates it parked ' +
    'with its question posted; a failure after it exists is reported in "park", never rolled back. Returns the work_item_get ' +
    'structure plus those additions.',
  inputSchema: {
    type: 'object',
    properties: {
      type: { type: 'string', description: 'Work-item type: "Issue" or "Task".' },
      title: { type: 'string' },
      kind: { type: 'string', description: policy.kindParamDescription() },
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
      milestoneId: {
        type: 'integer',
        description:
          'Numeric milestone id (not iid) — must exist and be open. Required when the project declares it uses ' +
          'milestones (give this or "noMilestone"), except on a follow-up Task.',
      },
      noMilestone: {
        type: 'boolean',
        description:
          'true = this item deliberately carries no milestone (a backlog item or a pure tracker chore). Only ' +
          'meaningful where the project requires one; never together with "milestoneId".',
      },
      estimateSeconds: {
        type: 'integer',
        description:
          'Optional non-negative integer number of seconds — sets GitLab\'s own time_estimate via a second, ' +
          'best-effort request made after the item already exists (never a PUT field). 0 clears the estimate ' +
          '(via reset_time_estimate); a positive value sets it. Omit entirely to leave no estimate at all — ' +
          'never invent one; there is no honest source to derive it from. A failure of this second request ' +
          'never fails the whole call or rolls back the item — see the tool\'s own description for the ' +
          'returned "estimate" field shape on success vs. failure.',
      },
      facts: factsField.INPUT_SCHEMA,
      uiElements: uiElementsField.INPUT_SCHEMA,
      requirements: requirementsField.INPUT_SCHEMA,
      park: {
        type: 'object',
        description: 'Task only: created parked at status::awaiting-answer, question posted as park_ask does.',
        properties: {
          role: { type: 'string' },
          text: { type: 'string' },
        },
        required: ['role', 'text'],
        additionalProperties: false,
      },
      labels: {
        type: 'array',
        description:
          'Optional extra user labels. Never a repo::/status::/issue::/kind::/handoff::/review::/qa:: name or ' +
          '"blocked" — those are structurally owned. ' +
          '"follow-up" is accepted here only (workflow.md §7 provenance marker) and ONLY together with ' +
          '"type": "Task" — refused outright on an Issue, whose own loose-end shape carries no marker at all ' +
          '(§7 scopes the marker to the Task branch of its loose-end fork). On a Task it requires no ' +
          '"milestoneId" and a plain "#N" origin reference (never a closing keyword) somewhere in "english"; ' +
          '"dependsOn" is validated exactly like on any other item, not required empty.',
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

    // #570: bounded up front, exactly like every other input — but the GitLab
    // call it drives happens LAST, after the item already exists (see the
    // dedicated block at the call site below for why, and for the
    // partial-failure result shape).
    let estimateCheck = null;
    if (a.estimateSeconds !== undefined && a.estimateSeconds !== null) {
      estimateCheck = policy.validateEstimateSeconds(a.estimateSeconds);
      if (!estimateCheck.ok) return ctxLib.refusedResult(estimateCheck.reason, estimateCheck);
    }

    // The Facts field (MCP-WI-17): Tasks only, shape-checked here; the corpus check needs the client, so it runs
    // inside the handler below, before anything is created.
    if (a.facts !== undefined && a.facts !== null) {
      if (itemType !== 'Task') {
        return ctxLib.refusedResult('an Issue never carries a Facts field (rule facts-field): "facts" is accepted on a Task only', {
          rule: factsField.RULE,
        });
      }
      const factsShape = factsField.validateFactsList(a.facts);
      if (!factsShape.ok) return ctxLib.refusedResult(factsShape.reason, factsShape);
    }

    // The requirement field (MCP-WI-20): Issues only, shape-checked here; the known-requirement check needs the
    // client, so it runs inside the handler below, before anything is created.
    if (a.requirements !== undefined && a.requirements !== null) {
      if (itemType !== 'Issue') {
        return ctxLib.refusedResult(
          'a Task never carries a requirement field (rule requirements-field): "requirements" is accepted on an Issue only',
          { rule: requirementsField.RULE },
        );
      }
      const requirementsShape = requirementsField.validateRequirementsList(a.requirements);
      if (!requirementsShape.ok) return ctxLib.refusedResult(requirementsShape.reason, requirementsShape);
    }

    // The UI-elements field (MCP-WI-29): Tasks only, shape-checked here; the palette check needs the client, so it
    // runs inside the handler below, before anything is created.
    if (a.uiElements !== undefined && a.uiElements !== null) {
      if (itemType !== 'Task') {
        return ctxLib.refusedResult('an Issue never carries a UI-elements field (rule ui-elements-field): "uiElements" is accepted on a Task only', {
          rule: uiElementsField.RULE,
        });
      }
      const uiShape = uiElementsField.validateUiElementsList(a.uiElements);
      if (!uiShape.ok) return ctxLib.refusedResult(uiShape.reason, uiShape);
    }

    const renderCheck = policy.renderDescription({
      summary: a.summary,
      summaryLanguage: a.summaryLanguage,
      english: a.english,
      dependsOn: a.dependsOn,
      facts: a.facts,
      requirements: a.requirements,
      uiElements: a.uiElements,
    });
    if (!renderCheck.ok) return ctxLib.refusedResult(renderCheck.reason, renderCheck);

    // #688: the description's content checks (tools/lib/work-item-checks.cjs
    // owns the rules): the summary against this project's own
    // communication_language, and a Task's completion-condition section.
    // Both run before anything is created.
    const settings = checks.resolveSettings(ctxLib.getProjectConfig());
    const languageCheck = checks.checkSummaryLanguage(
      { summary: a.summary, summaryLanguage: a.summaryLanguage },
      languageConfig.resolveCommunicationLanguage(),
    );
    if (!languageCheck.ok) return ctxLib.refusedResult(languageCheck.reason, languageCheck);
    const conditionCheck = checks.checkCompletionCondition({
      itemType,
      english: a.english,
      headings: settings.completionHeadings,
    });
    if (!conditionCheck.ok) return ctxLib.refusedResult(conditionCheck.reason, conditionCheck);

    if (itemType === 'Issue' && a.parent !== undefined && a.parent !== null) {
      return ctxLib.refusedResult('an Issue takes no parent (workflow.md\'s own hierarchy rule)');
    }

    // MCP-WI-37: "park" is Task-only and validated before anything exists, with the SAME validator park_ask runs
    // (an unknown role, an empty text); the stage is the entry status the Task is created at.
    if (a.park !== undefined && a.park !== null) {
      if (itemType !== 'Task') {
        return ctxLib.refusedResult(
          '"park" creates a Task already parked with its question — an Issue has no park state; omit "park" for an Issue',
        );
      }
      const parkShape = validateAskArgs({ role: a.park.role, stage: a.status, text: a.park.text });
      if (!parkShape.ok) return ctxLib.refusedResult(`${parkShape.rule}: ${parkShape.reason}`, parkShape);
    }

    // #646 (child of Issue #643): a Task's own proposed parent must not
    // ALSO be named in its own "dependsOn" — a purely synchronous check,
    // since a.dependsOn is already validated (dependsOnCheck above) and
    // nothing exists yet to look up on GitLab's side.
    if (a.parent !== undefined && a.parent !== null) {
      const parentInternal = wi.internalDependsOnIids({ format: 'new', entries: a.dependsOn });
      if (parentInternal.iids.includes(a.parent)) {
        return ctxLib.refusedResult(
          `#${a.parent} cannot be assigned as parent — it is also named in this item's own "dependsOn" (a child ` +
            'cannot depend on its own parent Issue); drop it from "dependsOn" first',
        );
      }
    }

    // Structural-family membership is decided by ONE source, consulted here
    // exactly like label_add/label_remove already do (#345 — see
    // tools/lib/user-label-guard.cjs's own header for why the two lists this
    // block used to carry, one here and one in work-item-update.cjs, were
    // the actual defect, not merely an omission of three names). "repo::" is
    // checked first and separately so its refusal keeps this tool's own
    // specific wording ("set by the server ..."); "follow-up" is excluded
    // from the generic refusal below because this IS the one place it may
    // legitimately be requested — see the dedicated block further down.
    const extraLabels = Array.isArray(a.labels) ? a.labels : [];
    const repoAttempt = extraLabels.find((l) => structuralFamilyOf(l) === 'repo::');
    if (repoAttempt) {
      return ctxLib.refusedResult(
        `"${repoAttempt}" is a repo::* label — set by the server from its own config, never an accepted input`,
      );
    }
    const structuralAttempt = extraLabels.find((l) => {
      const family = structuralFamilyOf(l);
      return family && family !== 'repo::' && l !== FOLLOW_UP_LABEL;
    });
    if (structuralAttempt) {
      return ctxLib.refusedResult(
        `"${structuralAttempt}" belongs to a structural label family — use the dedicated operation or field for it ` +
          'instead of "labels" (kind:: -> the "kind" field; status::/issue:: -> the "status" field at creation, ' +
          'status_transition afterward; blocked -> derived automatically from "dependsOn"; handoff:: -> ' +
          'handoff_signal/handoff_accept; review::/qa:: -> mr_label_verify)',
      );
    }

    // follow-up (#269): a provenance marker, not a user label — see this
    // file's own header and tools/lib/user-label-guard.cjs's for why. Its
    // two mechanically-checkable creation-time invariants (workflow.md §7:
    // "no milestone", and the origin "plain `#N` reference, never a closing
    // keyword") are enforced HERE, since this is the only place the label
    // may be requested at all. The THIRD invariant, "depends-on records what
    // is actually known, never a guess" (workflow.md §7), is deliberately
    // NOT enforced as "dependsOn must be empty" any more (relaxed here):
    // "known" vs. "inferred" is a judgment call about the CALLER's own
    // evidence, not something this tool can read from its arguments — a
    // non-empty dependsOn on a follow-up is validated exactly like on any
    // other item (below: it must resolve to existing items) and no longer
    // refused outright.
    //
    // Task-only (#574, this file's own header has the full reasoning):
    // checked FIRST, before either of the two invariants below, because
    // neither question ("does it carry a milestone", "does it name its
    // origin") is even reachable once the item type already disqualifies
    // the request — an Issue-shaped loose end never gets this marker at all.
    if (extraLabels.includes(FOLLOW_UP_LABEL)) {
      if (itemType !== 'Task') {
        return ctxLib.refusedResult(
          `"${FOLLOW_UP_LABEL}" only marks a Task (workflow.md §7 scopes its "follow-up Task constraints" to the ` +
            'Task branch of the loose-end fork) — an Issue-shaped loose end is an ordinary Issue at ' +
            '"issue::backlog" with a plain "#N" origin reference in "english", never this marker',
        );
      }
      if (a.milestoneId !== undefined && a.milestoneId !== null) {
        return ctxLib.refusedResult(
          `"${FOLLOW_UP_LABEL}" is a provenance marker for an unplanned, mid-run addition (workflow.md §7) — a ` +
            'follow-up is by definition unscheduled, so it cannot also carry a "milestoneId"',
        );
      }
      if (!hasPlainOriginReference(a.english)) {
        return ctxLib.refusedResult(
          `"${FOLLOW_UP_LABEL}" requires its origin — the Task or MR discussion it came out of — named in "english" ` +
            'as a plain "#N" reference, never a closing keyword (workflow.md §7)',
        );
      }
    }

    // #688: milestone presence where the project declares it uses them. Runs
    // after the follow-up block above so a follow-up's own refusals (which
    // name the marker) win, and the follow-up exemption is read from the same
    // label list.
    const milestonePresence = checks.checkMilestone({
      usesMilestones: settings.usesMilestones,
      milestoneId: a.milestoneId,
      noMilestone: a.noMilestone,
      isFollowUp: extraLabels.includes(FOLLOW_UP_LABEL),
    });
    if (!milestonePresence.ok) return ctxLib.refusedResult(milestonePresence.reason, milestonePresence);

    return ctxLib.asToolResult(async () => {
      const { client, projectId, repoLabel } = ctxLib.getClient();
      if (!repoLabel) {
        return ctxLib.refusedResult(
          'this server has no MCP_GITLAB_REPO_LABEL configured — work_item_create cannot set the required repo::* label',
        );
      }

      // Facts IDs are validated against the default branch's corpus when the docs layer is active (MCP-WI-18),
      // before any parent/milestone lookup and long before the item is created.
      const factsWrite = await factsLayer.checkWrite(
        client,
        projectId,
        ctxLib.getProjectConfig().defaultBranch,
        a.facts,
        'work_item_create',
      );
      if (!factsWrite.ok) return ctxLib.refusedResult(factsWrite.reason, factsWrite);

      // The same for the requirement field (MCP-WI-21): every ID against the requirements known at the default branch.
      const requirementsWrite = await requirementsLayer.checkWrite(
        client,
        projectId,
        ctxLib.getProjectConfig().defaultBranch,
        a.requirements,
        'work_item_create',
      );
      if (!requirementsWrite.ok) return ctxLib.refusedResult(requirementsWrite.reason, requirementsWrite);

      // The UI-elements field (MCP-WI-30): with stack/ui selected, every ID names a palette element at the default branch.
      const uiWrite = await uiStaleGuard.checkWrite(
        client,
        projectId,
        ctxLib.getProjectConfig().defaultBranch,
        a.uiElements,
        'work_item_create',
      );
      if (!uiWrite.ok) return ctxLib.refusedResult(uiWrite.reason, uiWrite);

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

      // Internal depends-on entries must resolve to existing items — and,
      // in the SAME round of lookups (workflow.md §7's "creation-time
      // consequence": blocked is derived in the SAME creation step, never
      // a follow-up call), report which of them are already closed, so
      // `blocked` can be derived below without a second, independent pass
      // over the same iids (#324).
      const { unresolved, closedInternalIids } = await wi.checkInternalDependsOnState(client, projectId, a.dependsOn);
      if (unresolved.length > 0) {
        return ctxLib.refusedResult('one or more internal depends-on entries do not resolve to an existing item', {
          unresolved,
        });
      }

      // `blocked` (#324, workflow.md §3/§7): derived here — never accepted
      // as caller input (the structuralAttempt guard above already refuses
      // that literal string in "labels") — from the SAME depends-on list
      // and the state just looked up above, via policy.cjs's own
      // `deriveBlocked`: the SAME pure function item_unblock's own handler
      // is built on, never a second, hand-rolled copy of "what counts as
      // open". Included in the SAME finalLabels/add_labels write below as
      // kind::/status::/repo:: — never a second, follow-up PUT.
      const derivedBlocked = policy.deriveBlocked(a.dependsOn, closedInternalIids);

      // Assemble and structurally validate the final label set before creating anything.
      const statusLabel = a.status;
      const kindLabel = `kind::${a.kind}`;
      const finalLabels = [kindLabel, statusLabel, repoLabel].concat(extraLabels);
      if (derivedBlocked.blocked) finalLabels.push(policy.BLOCKED_LABEL);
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

      // #646 rework r1 (Architect scope decision on Task #646, same
      // honest-partial-result doctrine as work-item-update.cjs's own
      // "linkSync"): the item ALREADY exists by this point and is NEVER
      // rolled back to fake atomicity (this family's standing doctrine —
      // see the "estimate" comment a few lines below for the identical
      // reasoning). The old `wi.createRelatesToLinks` call here awaited the
      // WHOLE list in one throw-on-first-failure sweep, so a single failing
      // link POST propagated as a bare refusal naming nothing about the
      // work item that had just been created, or which of its sibling links
      // (if any) had already landed. Looping per-entry here instead — the
      // SAME idiom work-item-update.cjs's own link sync already uses,
      // calling `createRelatesToLinksForIids` once per target rather than
      // the whole-list `createRelatesToLinks` — means one failure never
      // hides its siblings' own outcome.
      let linkSync = null;
      if (a.dependsOn.length > 0) {
        const internalIids = wi.internalDependsOnIids({ format: 'new', entries: a.dependsOn }).iids;
        const added = [];
        const failed = [];
        for (const targetIid of internalIids) {
          try {
            // eslint-disable-next-line no-await-in-loop -- one small list per call, deliberately serial
            await wi.createRelatesToLinksForIids(client, projectId, createResult.iid, [targetIid]);
            added.push(targetIid);
          } catch (e) {
            failed.push({ targetIid, error: e instanceof Error ? e.message : String(e) });
          }
        }
        linkSync = { added, failed };
      }

      // MCP-WI-37: a parked create. The item already exists, so a failure of either step is REPORTED with the call
      // that finishes the job and never rolled back (the linkSync doctrine). Order: the move to the park status
      // first, the question second, so a question never sits on a Task that is not parked.
      let parkOutcome = null;
      if (a.park !== undefined && a.park !== null) {
        const stage = a.status;
        const parkIid = createResult.iid;
        const finishMove =
          `status_transition {"iid": ${parkIid}, "to": "${policy.STATUS_PARK_LABEL}"} and then park_ask ` +
          `{"taskIid": ${parkIid}, "role": "${a.park.role}", "stage": "${stage}", "text": <the question>}`;
        let moved = false;
        try {
          const assigneeResult = await assigneeLib.resolveAssigneeIds(
            client,
            projectId,
            assigneeLib.deriveAssigneeRole({ itemType: itemTypeLower, to: policy.STATUS_PARK_LABEL, declCheck: null }),
          );
          await wi.patchIssue(client, projectId, parkIid, {
            addLabels: [policy.STATUS_PARK_LABEL],
            removeLabels: [stage],
            assigneeIds: assigneeResult.assigneeIds,
          });
          moved = true;
          const asked = new Date().toISOString();
          const note = await createNote(
            client,
            projectId,
            parkIid,
            renderQuestion({ taskIid: parkIid, role: a.park.role, stage, text: a.park.text, asked }),
          );
          parkOutcome = { ok: true, parkedFrom: stage, noteId: note.id, asked };
        } catch (e) {
          parkOutcome = {
            ok: false,
            moved,
            error: e instanceof Error ? e.message : String(e),
            written: moved ? `the Task #${parkIid} was created and moved to ${policy.STATUS_PARK_LABEL}` : `the Task #${parkIid} was created at ${stage}`,
            finish: moved ? `park_ask {"taskIid": ${parkIid}, "role": "${a.park.role}", "stage": "${stage}", "text": <the question>}` : finishMove,
          };
        }
      }

      const node = await wi.fetchWorkItemNodeByIid(client, fullPath, createResult.iid);
      const shaped = wi.shapeWorkItem(node);
      if (linkSync) shaped.linkSync = linkSync;
      if (parkOutcome) shaped.park = parkOutcome;

      // #570: the estimate write is a SECOND, physically separate request
      // (time_estimate is not a PUT field — see work-items.cjs's own header
      // for why) made LAST, only once the item above already exists. A
      // failure here is deliberately NOT a refusal of this whole call, and
      // the item is deliberately NEVER rolled back to fake atomicity (this
      // Task's own "Explicitly not done" / partial-failure policy) — the
      // caller gets the item's real iid either way, plus an honest
      // "estimate" field recording which of the two outcomes happened.
      if (estimateCheck) {
        try {
          const estimateJson = await wi.setTimeEstimate(client, projectId, createResult.iid, a.estimateSeconds);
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
