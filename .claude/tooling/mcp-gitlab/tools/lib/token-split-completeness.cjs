// VENDORED from agent-core@v2.10.0 — do not edit here; open a task in agent-core
/*
 * tools/lib/token-split-completeness.cjs — the ONE shared definition of
 * whether a `dispatches[]` entry already carries a COMPLETE, measured
 * six-field token split (agent-core Task #549, extracted the same way
 * `tools/lib/window-usability.cjs` (Task #545) already extracted the
 * shared "usable window" predicate out of the same two callers) — and,
 * since agent-core Task #550, whether it carries the LEGACY SCALAR-ONLY
 * shape instead: a third state neither "complete" nor "unmeasured" ever
 * named.
 *
 * WHY THIS EXTRACTION HAPPENED. `tooling/backfill-dispatch-tokens.cjs`
 * defined this exact check as its own private `isCompleteSplit()` (Task
 * #466, "A COMPLETE six-field split is PROTECTED") and never overwrites a
 * matching entry, unconditionally. `tooling/apply-measured-token-
 * splits.cjs` (Task #542) never had this predicate at all — it treated
 * every `dispatches[]` entry as an equally valid rewrite target, so it
 * silently overwrote an already-complete entry whenever a fresh mining pass
 * disagreed with what was stored (Task #549, reviewer-found on Task #545's
 * own run). The two scripts' PREDICATE — "is this entry already complete" —
 * must never drift apart the way `isUsableWindow` once could have; only one
 * of them (this file's own caller in `apply-measured-token-splits.cjs`) is
 * additionally allowed to act on a complete entry anyway, under its own
 * explicit `--allow-overwrite` flag and a computed conservation check
 * (`applyMeasuredSplitCorrection`'s own header there) — that POLICY
 * difference is deliberate and documented at each caller, never here; this
 * module answers only the mechanical yes/no question both callers must
 * agree on.
 *
 * "Complete": all six token-split fields (`input`, `output`, `cache_read`,
 * `cache_write`, `cache_write_1h`, `tokens` — `TOKEN_FIELDS` below) are
 * present and non-null. Per `report-schema.cjs`'s own write-time validation
 * (`validateTokenSplit`), a `dispatches[]` entry WRITTEN THROUGH THIS
 * PROJECT'S OWN CURRENT WRITE PATHS is always either fully complete or
 * fully null across these six fields — never partially populated — so for
 * such an entry "not complete" and "unmeasured" are the same fact. That
 * guarantee is write-time only, though: it says nothing about an entry that
 * reached its `dispatches[]` array some OTHER way (see `isLegacyScalarOnly`
 * below).
 *
 * `TOKEN_FIELDS` IS DECLARED HERE, CANONICALLY — `report-schema.cjs`
 * IMPORTS IT FROM THIS FILE, NEVER THE OTHER WAY ROUND (agent-core Task
 * #550 rework r1, reviewer-found). Round 1 of this same Task first tried
 * the opposite direction (this file importing `TOKEN_FIELDS` FROM
 * `report-schema.cjs`, the shape it originally had before Task #550 ever
 * touched it) and, to dodge the `require()` cycle that direction would
 * create once `report-schema.cjs` also needed `isLegacyScalarOnly` from
 * here, gave this file its OWN duplicate literal instead — reproducing, in
 * the same diff whose own point is "name this state once, in one place",
 * the exact "two independent definitions of one entity, nothing keeps them
 * agreeing" defect this project had already caught twice the same day
 * (`tools/lib/window-usability.cjs`, Task #545; `isCompleteSplit` itself,
 * Task #549). The fix is structural, not a regression test bolted onto the
 * duplicate: this module was ALREADY a true LEAF with zero `require()`s of
 * its own (nothing here needs anything from `report-schema.cjs` except the
 * name list itself) — so it is the one that can safely be the canonical
 * source, and `report-schema.cjs` imports `{ TOKEN_FIELDS,
 * isLegacyScalarOnly }` from here instead of declaring its own copy. The
 * dependency now runs in exactly one direction, so no cycle can ever arise
 * and no second copy exists to drift.
 */

'use strict';

const TOKEN_FIELDS = ['input', 'output', 'cache_read', 'cache_write', 'cache_write_1h', 'tokens'];
const RAW_TOKEN_FIELDS = TOKEN_FIELDS.filter((f) => f !== 'tokens');

/** True when `entry`'s own six token-split fields are ALL present and non-null. */
function isCompleteSplit(entry) {
  return TOKEN_FIELDS.every((f) => entry && entry[f] !== null && entry[f] !== undefined);
}

/**
 * True when `entry` carries the LEGACY SCALAR-ONLY shape (agent-core Task
 * #550, Issue #537): a non-null `tokens` grand total with every one of the
 * five-way split fields (`input`/`output`/`cache_read`/`cache_write`/
 * `cache_write_1h`) null or absent. This shape is IMPOSSIBLE to produce
 * through any write path this project ships today — `report-schema.cjs`'s
 * own `validateTokenSplit` refuses a partial split outright
 * (`token-split-partial`) at `report_append_dispatch`/`report_patch_
 * dispatch` time, and `tokens` alone is exactly one field short of "all
 * six" — but it is real on data written before that validation existed:
 * 37 entries across two sibling projects on this same GitLab instance
 * (`kekrop-lab/kekrop-framework/back/core` Tasks #165/#186/#187/#188,
 * `kekrop-lab/dashboards/dashboard` Tasks #2/#3/#4/#6/#7 — Task #546's own
 * measured population), every one of them permanently unrecoverable: the
 * carrying Task closed before its own project's earliest surviving local
 * session transcript, so no five-way breakdown can ever be mined for it
 * from this machine's own data (Task #546, `docs/sibling-projects-
 * token-split-repair-run.md` §6).
 *
 * Before this predicate existed, NEITHER of the two checks that matter saw
 * this shape for what it is: `validateTokenSplitPresence`'s own
 * "all six fields null" test reads a non-null `tokens` as "measured" (so
 * the close gate passed it silently), while `apply-measured-token-
 * splits.cjs`'s own `isEntryUnmeasured` used the identical test (so
 * `--mark-unresolved` could never annotate it as anything). A state that
 * is simultaneously "good enough to ship" and "impossible to explain" is
 * exactly the gap this predicate closes — see `report-schema.cjs`'s own
 * `validateTokenSplitPresence` for the close gate's now-explicit DECISION
 * about what to do with it (never accept it silently; require the SAME
 * `tokensUnavailable` reason a fully-unmeasured entry already needs).
 */
function isLegacyScalarOnly(entry) {
  const e = entry && typeof entry === 'object' ? entry : {};
  return e.tokens !== null && e.tokens !== undefined && RAW_TOKEN_FIELDS.every((f) => e[f] === null || e[f] === undefined);
}

module.exports = { TOKEN_FIELDS, isCompleteSplit, isLegacyScalarOnly };
