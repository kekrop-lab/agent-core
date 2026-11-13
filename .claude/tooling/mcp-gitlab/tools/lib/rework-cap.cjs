// VENDORED from agent-core@v2.31.1 — do not edit here; open a task in agent-core
/*
 * tools/lib/rework-cap.cjs — the "may another rework round be opened?" gate
 * (agent-core Task #703, child of Issue #701). The rule it carries used to be
 * prose the Architect applied by counting rounds from memory ("each loop is
 * capped at 3 rounds; beyond that, park and ask"); the report already stores
 * every dispatch with `role` and `kind`, so the count is read from there.
 *
 * WHERE IT RUNS: `round-boundary.cjs`'s `openRound` (shared by `status_transition`
 * and `handoff_accept` — the two ways a round is opened by a status move) and
 * `report_append_dispatch` (an additional round of the SAME stage). One pure
 * decision (`evaluate`), three callers, no second copy. It is its own step, a
 * sibling of `admissibility.cjs` (which gates a Task's FIRST start): that one
 * looks at the Task, this one at the report.
 *
 * THE CAP VALUE: `close-config.cjs`'s `readCloseConfig()`/`resolveCap()` — the
 * `reworkCap` key of the project's config file that `report_finalize` also
 * writes onto `review.cap`/`qa.cap`. One key, one reader; this module adds none.
 *
 * WHAT COUNTS (the loop key, stated once):
 *   - A COUNTED round is a `dispatches[]` entry with `kind: "rework"` whose
 *     `role` is NOT a verifying role (`reviewer`, `qa`) and which is not
 *     flagged `mergeOnly`. The role being reworked is the implementer; a
 *     Reviewer/QA re-verification entry (also `kind: "rework"` in existing
 *     reports) is the other half of the loop, never a round of its own.
 *   - A counted round belongs to the loop of the verifying role that most
 *     recently precedes it in `dispatches[]` order: `reviewer` -> "review"
 *     (cap = `reworkCap.review`), `qa` -> "qa" (cap = `reworkCap.qa`). With no
 *     verifier before it (a fix after a red MR pipeline, before any review) it
 *     is loop "pipeline", which uses the `review` cap value — the config has
 *     no third key and none is added. A red pipeline that follows a review
 *     round is attributed to the "review" loop; that is deliberate, not
 *     precise: it errs towards parking sooner.
 *   - THE COUNTER KEY IS (loop, implementer role). A counted round belongs to its
 *     loop AND to its own `role`, and the cap is checked against the counted
 *     rounds of THAT role in THAT loop only. Why: a Task can have two
 *     implementers (a Tech-Writer fixing facts, a Coder fixing code) and the
 *     verifier sends each finding back to the role that owns it, so one shared
 *     counter would let one role's rounds spend the other's budget. The cap
 *     VALUE is unchanged and applies to each role independently (still the one
 *     `reworkCap` key); a Task with a single implementer has one role, so it is
 *     counted exactly as before.
 *   - The new entry is refused when its role already holds `cap` counted
 *     rounds in the loop (so rounds 1..cap are allowed, round cap+1 is refused).
 *
 * A PURE MASTER-MERGE ROUND DOES NOT CONSUME THE CAP. In this repository a
 * rework round is often a resumed Coder session that only merges the moved
 * default branch into the Task branch, and `report_append_dispatch` records it
 * as `kind: "rework"` like any other. Such an entry is declared with
 * `mergeOnly: true` (an optional boolean on the dispatch entry/declaration,
 * only legal together with `kind: "rework"`): it is recorded and timed exactly
 * as before but is excluded from the count. The `kind` enum is NOT widened —
 * every consumer that reads `kind` (token-split averages, the normaliser, the
 * mining code) keeps its two-valued world, and a report written before this
 * field existed simply carries none, so nothing in an existing report changes
 * meaning. An already-recorded merge-only round that was written without the
 * flag still counts (a finalized or past entry is never rewritten).
 *
 * THE WAY PAST THE CAP (explicit, recorded, never silent): after the Architect
 * parked the Task (`status_transition` to `status::awaiting-answer` + `park_ask`)
 * and the user answered (`park_answer`), the round may be opened with
 * `overrideCap: {answerNoteId, grantRounds?}` — `answerNoteId` names that
 * answer comment, which must exist on this Task and be a `kekrop-task-park/1`
 * answer. `grantRounds` (default 1) is how many beyond-cap rounds this one
 * answer authorises, counted over every entry that references the same note;
 * once used up, a further round needs a new park and a new answer. The use is
 * recorded on the entry it let through, as `capOverride` ({answerNoteId,
 * grantRounds, loop, role, priorRounds, cap, at}) — `role` is the implementer
 * whose counter was past the cap, `priorRounds` that role's count. An `overrideCap` on a round that
 * is under the cap, or not a counted round at all, is ignored and not recorded.
 *
 * WHAT THIS DOES NOT SEE, STATED PLAINLY: a rework round exists for this gate
 * only if it was recorded. A red MR pipeline the Architect fixes itself, with
 * no dispatch, leaves no entry; a round nobody appends is invisible (the same
 * residual gap `round-boundary.cjs` documents for an additional same-stage
 * round). `core/workflow.md` §6 keeps the one-line rule for the self-fix case.
 */

'use strict';

const closeConfig = require('./close-config.cjs');
const { extractPark } = require('./park-schema.cjs');
const { nowIso } = require('./report-schema.cjs');

/**
 * Roles that verify work; their entries are the loop's other half, never counted rounds.
 * Deliberately the two CORE verifiers only, not derived from the role set: a manifest cannot declare a layer
 * role a verifier, so every layer role is an executor for round counting (its rework entries are counted
 * rounds). Making a layer role a verifier needs a manifest field and a fact first (Task #926, review thread).
 */
const VERIFIER_ROLES = ['reviewer', 'qa'];

/** The shared `overrideCap` input schema, spliced into every tool that opens a round. */
const OVERRIDE_CAP_SCHEMA = {
  type: 'object',
  description:
    'The explicit, recorded way past the rework cap. Only meaningful when this round would ' +
    'be refused for exceeding the cap; ignored otherwise. "answerNoteId" is the id of the Task comment holding ' +
    'the user\'s answer to the park question (park_answer) — it must exist on this Task and be a ' +
    'kekrop-task-park/1 answer, else the call is refused. "grantRounds" (default 1) is how many beyond-cap ' +
    'rounds that one answer authorises in total; a further round needs a new park and a new answer. The use is ' +
    'recorded on the dispatch entry it let through ("capOverride").',
  properties: {
    answerNoteId: { type: 'integer' },
    grantRounds: { type: 'integer', minimum: 1 },
  },
  required: ['answerNoteId'],
  additionalProperties: false,
};

function refuse(rule, reason, extra) {
  return Object.assign({ ok: false, rule, reason }, extra || {});
}

/** True when `entry` is a counted rework round (see this file's header). */
function isCountedRound(entry) {
  return Boolean(entry) && entry.kind === 'rework' && !VERIFIER_ROLES.includes(entry.role) && entry.mergeOnly !== true;
}

/** The loop a NEW counted round would join, given the entries already on the report. */
function loopOfNewRound(dispatches) {
  const list = Array.isArray(dispatches) ? dispatches : [];
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const role = list[i] && list[i].role;
    if (role === 'reviewer') return 'review';
    if (role === 'qa') return 'qa';
  }
  return 'pipeline';
}

/** The already-recorded counted rounds of `role` in `loop`, in order (the counter key is the pair). */
function countedRoundsOf(dispatches, loop, role) {
  const list = Array.isArray(dispatches) ? dispatches : [];
  const out = [];
  for (let i = 0; i < list.length; i += 1) {
    if (!isCountedRound(list[i]) || list[i].role !== role) continue;
    if (loopOfNewRound(list.slice(0, i)) === loop) out.push(list[i]);
  }
  return out;
}

/**
 * Pure decision. `dispatches` is the report's existing entries (the new one NOT yet appended), `entry` the
 * declared/appended one, `notes` the Task's comments (read only to validate an override), `taskIid` for the
 * messages. Returns `{ok:true, counted:false}` for a round the cap does not apply to, or
 * `{ok:true, counted:true, loop, role, count, cap, capFrom, capOverride?}` — `capOverride` present exactly when the
 * override let a beyond-cap round through, ready to be set on the persisted entry — or a refusal
 * `{ok:false, rule:'rework-cap'|'rework-cap-override-invalid'|'rework-cap-override-exhausted', reason, ...}`.
 */
function evaluate({ taskIid, dispatches, entry, overrideCap, notes, config }) {
  if (!isCountedRound(entry)) return { ok: true, rule: 'rework-cap', counted: false };

  const cfg = config || closeConfig.readCloseConfig();
  const loop = loopOfNewRound(dispatches);
  const capLoop = loop === 'qa' ? 'qa' : 'review';
  const { value: cap, from: capFrom } = closeConfig.resolveCap(capLoop, null, cfg);
  const role = entry.role;
  const count = countedRoundsOf(dispatches, loop, role).length;

  if (count < cap) return { ok: true, rule: 'rework-cap', counted: true, loop, role, count, cap, capFrom };

  const parkSteps =
    `Park the Task and ask the user: status_transition to status::awaiting-answer (parkedFrom the current stage), ` +
    `then park_ask. If the user allows more rounds, record the answer with park_answer, resume, and open the round ` +
    `with overrideCap {"answerNoteId": <the answer comment's id>}. A round that only merges the default branch ` +
    `into the Task branch is declared with "mergeOnly": true and does not count.`;
  const base = {
    iid: taskIid,
    loop,
    role,
    count,
    cap,
    capFrom,
  };

  if (overrideCap === undefined || overrideCap === null) {
    return refuse(
      'rework-cap',
      `Task #${taskIid}: rework cap exhausted for the "${loop}" loop, role "${role}" — ${count} rework round(s) already recorded ` +
        `for that role in that loop, cap ${cap} (${capFrom}); round ${count + 1} is refused. ${parkSteps}`,
      base,
    );
  }

  const id = overrideCap.answerNoteId;
  if (!Number.isInteger(id) || id <= 0) {
    return refuse('rework-cap-override-invalid', `Task #${taskIid}: overrideCap needs a positive integer "answerNoteId" — the id of the park answer comment`, base);
  }
  const grantRequested = overrideCap.grantRounds === undefined ? 1 : overrideCap.grantRounds;
  if (!Number.isInteger(grantRequested) || grantRequested < 1) {
    return refuse('rework-cap-override-invalid', `Task #${taskIid}: overrideCap.grantRounds must be a positive integer when given`, base);
  }
  const note = (Array.isArray(notes) ? notes : []).find((n) => n && n.id === id);
  const park = note ? extractPark(note.body) : null;
  if (!note) {
    return refuse(
      'rework-cap-override-invalid',
      `Task #${taskIid}: overrideCap names comment ${id}, which is not a comment of this Task — the override must reference the park answer comment`,
      base,
    );
  }
  if (!park || park.kind !== 'answer') {
    return refuse(
      'rework-cap-override-invalid',
      `Task #${taskIid}: comment ${id} is not a kekrop-task-park/1 answer (park_answer) — the cap can only be lifted by the user's recorded answer to a park question`,
      base,
    );
  }

  // One answer authorises a bounded number of rounds. The grant is whatever the FIRST use of this note recorded,
  // so a later call cannot talk the same answer into authorising more.
  const prior = (Array.isArray(dispatches) ? dispatches : []).filter(
    (d) => d && d.capOverride && d.capOverride.answerNoteId === id,
  );
  const grant = prior.length > 0 ? prior[0].capOverride.grantRounds : grantRequested;
  if (prior.length >= grant) {
    return refuse(
      'rework-cap-override-exhausted',
      `Task #${taskIid}: the answer in comment ${id} authorised ${grant} beyond-cap round(s) and ${prior.length} are already recorded ` +
        `(seq ${prior.map((d) => d.seq).join(', ')}). ${parkSteps}`,
      Object.assign({ answerNoteId: id, grantRounds: grant, used: prior.length }, base),
    );
  }

  return {
    ok: true,
    rule: 'rework-cap',
    counted: true,
    loop,
    role,
    count,
    cap,
    capFrom,
    capOverride: { answerNoteId: id, grantRounds: grant, loop, role, priorRounds: count, cap, at: nowIso() },
  };
}

module.exports = { VERIFIER_ROLES, OVERRIDE_CAP_SCHEMA, isCountedRound, loopOfNewRound, evaluate };
