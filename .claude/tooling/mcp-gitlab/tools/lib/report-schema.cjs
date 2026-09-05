// VENDORED from agent-core@v2.0.14 — do not edit here; open a task in agent-core
/*
 * tools/lib/report-schema.cjs — validation, rendering and parsing for the
 * `kekrop-task-report/1` execution report (#254), the schema
 * `core/task-close.md` documents and whose companion JSON Schema ships at
 * `tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json`. Never
 * auto-discovered as a tool (see gitlab-context.cjs's header for why a file
 * under tools/lib/ is invisible to server.cjs's scan).
 *
 * Every validator here returns the same refusal shape `policy.cjs` already
 * established — `{ok:false, rule, reason, ...}` — never a bare boolean, so a
 * tool handler can hand the reason straight to the calling agent.
 *
 * Data Principles this module enforces on WRITE (`core/task-close.md`):
 *   - a dispatch entry's token split (`input`/`output`/`cache_read`/
 *     `cache_write`/`cache_write_1h`/`tokens`) sits FLAT on the dispatch
 *     entry itself, exactly as `core/task-close.md`'s Schema Core and the
 *     shipped JSON Schema both show — never nested under a `tokens` sub-
 *     object — and is either ALL present (six numbers) or ALL `null` —
 *     never partial;
 *   - when present, `tokens` MUST equal the measured sum
 *     `input + output + cache_read + cache_write` (`cache_write` already
 *     includes `cache_write_1h`, never summed a second time);
 *   - when present, `cache_write_1h` never exceeds `cache_write`;
 *   - model family is the closed enum `policy.cjs` already owns
 *     (`sonnet`/`opus`/`haiku`/`fable`); the exact model id is a free,
 *     non-empty string carried separately so a new release never invalidates
 *     the enum;
 *   - the six MINED fields (`route`/`timing`/`review`/`qa`/`pipelines`/
 *     `code`, `report_finalize`'s own `fields` argument) are validated
 *     against the shapes `tooling/mcp-gitlab/schemas/kekrop-task-report-1.
 *     schema.json` declares — an object/array where the schema says object/
 *     array, never a prose string standing in for one (the failure mode
 *     that motivated this: six closed Tasks carried all six mined fields as
 *     prose). A mined NUMBER with nothing behind it is written as `0`,
 *     never `null` — `null` there is refused outright, naming the field
 *     path — this is deliberately narrower than the dispatch-entry token
 *     split above, whose all-or-`null` shape stays exactly as it was; the
 *     mined fields never had that carve-out to begin with;
 *   - #344: `fields` is REQUIRED at `report_finalize` — an omitted argument
 *     is refused outright (`refuseFieldsRequired`), never silently accepted
 *     as "nothing to mine". The one honest way to say there is genuinely
 *     nothing to mine is the literal string `"none"`; an empty object `{}`
 *     is refused too, for the same reason omission is (see
 *     `validateMinedFieldsShape`'s own decision record below);
 *   - #344: an ALREADY-FINALIZED report's mined fields are correctable via
 *     `report_correct_mined_fields`, a distinct tool from `report_finalize`
 *     — never a silent overwrite. Every correction appends one entry to the
 *     additive, optional `report.corrections[]` array, recording `at`
 *     (server-stamped), the caller's `reason`, and — for every field
 *     touched — both the superseded `from` value and the new `to` value.
 *     See `applyMinedFieldsCorrection`'s own decision record for why this
 *     is the deliberately different answer from #337's "started"/"ended"
 *     stay permanently uncorrectable.
 */

'use strict';

const { validateModel, ROLES } = require('../../policy.cjs');

const REPORT_SCHEMA = 'kekrop-task-report/1';
const DISPATCH_KINDS = ['initial', 'rework'];
const TOKEN_FIELDS = ['input', 'output', 'cache_read', 'cache_write', 'cache_write_1h', 'tokens'];

// Same fenced-block shape as policy.cjs's own DEPENDS_ON_FENCE_RE, but the
// schema tag lives INSIDE the JSON body here (`"schema": "..."`), not in the
// fence's own info string — the shape `core/task-close.md`'s own illustrative
// block already uses (```json ... "schema": "kekrop-task-report/1" ...```),
// reused rather than reinvented.
const JSON_FENCE_RE = /```json\n([\s\S]*?)\n```/g;

function ok(rule, extra) {
  return Object.assign({ ok: true, rule }, extra || {});
}

function refuse(rule, reason, extra) {
  return Object.assign({ ok: false, rule, reason }, extra || {});
}

/**
 * Extracts every ```json fenced block from `text` and returns the first one
 * that parses as JSON and carries `schema === REPORT_SCHEMA` — never the
 * first fenced block unconditionally, since a Task's note stream can (and,
 * for a park comment, does) carry other ```json fences with a different
 * schema tag.
 */
function extractReport(text) {
  if (typeof text !== 'string') return null;
  JSON_FENCE_RE.lastIndex = 0;
  let match;
  // eslint-disable-next-line no-cond-assign -- draining every fence in one pass is the point
  while ((match = JSON_FENCE_RE.exec(text)) !== null) {
    let parsed;
    try {
      parsed = JSON.parse(match[1]);
    } catch (_ignored) {
      continue;
    }
    if (parsed && parsed.schema === REPORT_SCHEMA) return parsed;
  }
  return null;
}

/**
 * Finds the report note among a Task's notes (as returned by
 * `tools/lib/notes.cjs`'s `listNotes`). Notes are searched newest-first so a
 * Task that somehow accumulated more than one report-shaped comment resolves
 * to the most recent one rather than a stale first match; there is exactly
 * one under this Task's own operations (`report_open` refuses to create a
 * second one — see `report-open.cjs`), so this ordering is defense in depth,
 * not the primary mechanism.
 */
function findReportNote(notes) {
  const list = Array.isArray(notes) ? notes.slice().reverse() : [];
  for (const note of list) {
    const report = extractReport(note.body);
    if (report) return { note, report };
  }
  return null;
}

/**
 * Validates the FLAT token-split fields carried directly on one dispatch
 * entry (`entry.input`/`entry.output`/`entry.cache_read`/`entry.cache_write`/
 * `entry.cache_write_1h`/`entry.tokens` — never a nested `entry.tokens`
 * object; `core/task-close.md`'s own Schema Core and the shipped JSON Schema
 * both put these six fields directly on the dispatch entry). All six absent
 * or explicitly `null` means "not measured yet" and is always accepted — the
 * report principle that an unmeasured split stays an honest `null`, never a
 * guess (`core/task-close.md`'s own Data Principles).
 */
function validateTokenSplit(entry) {
  const present = TOKEN_FIELDS.filter((f) => entry[f] !== null && entry[f] !== undefined);
  if (present.length === 0) {
    // Every field absent or explicitly null.
    return ok('token-split', {});
  }
  if (present.length !== TOKEN_FIELDS.length) {
    const missing = TOKEN_FIELDS.filter((f) => !present.includes(f));
    return refuse(
      'token-split-partial',
      `token split must be ALL present or ALL null, never partial — missing: ${JSON.stringify(missing)}`,
      { missing },
    );
  }
  for (const f of TOKEN_FIELDS) {
    if (typeof entry[f] !== 'number' || !Number.isFinite(entry[f]) || entry[f] < 0) {
      return refuse('token-split-type', `"${f}" must be a non-negative number, got ${JSON.stringify(entry[f])}`, {
        field: f,
        value: entry[f],
      });
    }
  }
  const measuredSum = entry.input + entry.output + entry.cache_read + entry.cache_write;
  if (entry.tokens !== measuredSum) {
    return refuse(
      'token-sum-mismatch',
      `tokens (${entry.tokens}) must equal input+output+cache_read+cache_write (${measuredSum})`,
      { expectedTokens: measuredSum },
    );
  }
  if (entry.cache_write_1h > entry.cache_write) {
    return refuse(
      'cache-write-1h-exceeds-cache-write',
      `cache_write_1h (${entry.cache_write_1h}) must never exceed cache_write (${entry.cache_write})`,
      {},
    );
  }
  return ok('token-split', {});
}

/**
 * The field set a `dispatches[]` entry's CALLER-SUPPLIED input may ever
 * carry — `role`/`kind`/`model` plus the six FLAT token-split fields.
 * `seq` is deliberately excluded: it is this module's own auto-assigned
 * invariant (`report-append-dispatch.cjs`), never a caller input.
 * `started`/`ended` are ALSO excluded here (#349): both are stamped by
 * `nowIso()` below, from this server's own clock, at the moment
 * `report_append_dispatch`/`report_patch_dispatch` is actually called —
 * never a value a caller composes and passes in. See `nowIso()`'s own
 * header for why the ability to pass either by hand was removed outright
 * rather than kept as an option.
 */
const DISPATCH_ENTRY_INPUT_FIELDS = ['role', 'kind', 'model'].concat(TOKEN_FIELDS);

/**
 * #349 — decision record for why `started`/`ended` are stamped by this
 * module itself and are no longer part of either tool's accepted input,
 * superseding #337's "cross-check the caller's own value against the
 * server's clock" compromise (that shape, and the reasoning for why it was
 * chosen over "always stamp `now`", used to live here — see git history on
 * this file for the retired text).
 *
 * #337 already established that a caller-supplied `started`/`ended` needs
 * a server-clock check because the caller's own guess cannot be trusted —
 * but #349 measured, on this project's own reports during the #342/#346/
 * #347 run, that #337's bound (only refusing a value impossible on its
 * face — in the future) was not enough: values that were merely WRONG but
 * still plausible passed silently and stayed that way, because
 * `report_patch_dispatch` never touches `started` once appended. Recorded
 * drift was 4-8 minutes off the tracker's own evidence for the same
 * events, one window 8 minutes into the future. A plausibility bound
 * cannot close a gap between "not impossible" and "correct" — only
 * removing the caller's ability to supply the value at all can, so #349's
 * decision (Architect + user) does exactly that: `report_append_dispatch`
 * stamps `started` itself, `report_patch_dispatch` stamps `ended` itself,
 * and passing either by hand is refused as an unrecognized/forbidden input
 * key (`validateDispatchEntry`/`validateDispatchPatch` below), the same
 * enforcement point every other stray key already went through.
 *
 * This also retires the #337 "manual/backfilled entry" case entirely (a
 * caller supplying `started` and `ended` together at append time, because
 * it already knew the full window) — there is no longer a way to supply
 * either, so that case cannot arise. Repairing a window already written
 * wrongly, for a report already finalized, was a one-off `scripts/` job
 * (#349 item 3) run once, directly against this project's own
 * already-existing reports, the same way this project's own mined-field
 * backfill was — never vendored to any consumer and never a standing MCP
 * tool capability. Both scripts were deleted by #434 once their one-off
 * run was done; there is no equivalent capability, here or for a
 * consumer, to reach for now — a window already written wrongly stays
 * wrong.
 */
function nowIso() {
  return new Date().toISOString();
}

/**
 * Refuses an `ended` earlier than its own entry's `started` — the exact
 * shape of the impossible window left standing on #322's report (seq 4).
 * Since #349, `report_patch_dispatch` is the ONLY caller of this function,
 * and it always compares the entry's own already-stamped `started` against
 * an `ended` this same module just stamped via `nowIso()` a moment earlier
 * in the SAME call — so this check is unreachable through the supported
 * path (a monotonically increasing server clock can never stamp an
 * `ended` before a `started` it already stamped earlier in the same
 * process's lifetime). It stays anyway, as a guard for a misbehaving
 * clock (e.g. the host's system clock is stepped backward by an operator
 * or NTP between the two calls) — #349's own scope item 2: after item 1
 * removes the caller-supplied path, this guard is defense in depth, not a
 * gap being left open on purpose to fix later.
 */
function validateEndedNotBeforeStarted(started, ended) {
  const startedMs = Date.parse(started);
  if (Number.isNaN(startedMs)) {
    return refuse('dispatch-window-unparseable', `"started" (${JSON.stringify(started)}) is not a parseable ISO8601 timestamp`, {
      started,
    });
  }
  const endedMs = Date.parse(ended);
  if (Number.isNaN(endedMs)) {
    return refuse('dispatch-window-unparseable', `"ended" (${JSON.stringify(ended)}) is not a parseable ISO8601 timestamp`, {
      ended,
    });
  }
  if (endedMs < startedMs) {
    return refuse(
      'dispatch-window-order',
      `"ended" (${ended}) is earlier than this entry's own "started" (${started}) — a dispatch cannot end before it starts. ` +
        "This server's own clock stamped both values; seeing this refusal fire means the host clock moved backward between " +
        'the two calls, not that a caller supplied a bad value (neither tool accepts one — #349).',
      { started, ended },
    );
  }
  return ok('dispatch-window-order', {});
}

/**
 * Validates one `dispatches[]` entry's CALLER-SUPPLIED input, as
 * `report_append_dispatch` receives it: `role`/`kind`/`model` (required)
 * plus the six FLAT token-split fields (`input`/`output`/`cache_read`/
 * `cache_write`/`cache_write_1h`/`tokens`, sitting directly on `entry` —
 * never nested). `started`/`ended` are NOT part of this input at all
 * (#349, see `nowIso()`'s own decision record above) — `seq` never was
 * either. A caller supplying either is refused the same way any other
 * stray key is, below.
 *
 * Refuses an unknown/forbidden key on `entry` outright (#302 fold-in, MR
 * !331 round 2, unchanged by #349 other than the shrunk allow-list):
 * `server.cjs` never validates a call's arguments against a tool's
 * `inputSchema` before invoking its handler, so `additionalProperties:
 * false` on `report_append_dispatch`'s own schema is documentation, not
 * enforcement — the exact gap thread 1 already closed on
 * `report_patch_dispatch`'s sibling `validateDispatchPatch`. A silent drop
 * would read as success to the caller, which is strictly worse than an
 * error.
 */
function validateDispatchEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return refuse('dispatch-entry', 'entry must be an object', { entry });
  }
  const unknown = Object.keys(entry).filter((k) => !DISPATCH_ENTRY_INPUT_FIELDS.includes(k));
  if (unknown.length > 0) {
    return refuse(
      'dispatch-entry-unknown-field',
      `entry carries unrecognized/forbidden key(s) ${JSON.stringify(unknown)} — an entry may only ever carry ${JSON.stringify(DISPATCH_ENTRY_INPUT_FIELDS)}. ` +
        '"started"/"ended" are never caller input (#349): this server stamps both itself, from its own clock.',
      { unknown, allowed: DISPATCH_ENTRY_INPUT_FIELDS },
    );
  }
  if (!ROLES.includes(entry.role)) {
    return refuse('dispatch-role', `"${entry.role}" is not a recognized role`, { role: entry.role, allowed: ROLES });
  }
  if (!DISPATCH_KINDS.includes(entry.kind)) {
    return refuse('dispatch-kind', `"${entry.kind}" is not a recognized dispatch kind`, {
      kind: entry.kind,
      allowed: DISPATCH_KINDS,
    });
  }
  const modelResult = validateModel(entry.model);
  if (!modelResult.ok) return modelResult;

  const tokenResult = validateTokenSplit(entry);
  if (!tokenResult.ok) return tokenResult;

  return ok('dispatch-entry', { entry });
}

/**
 * Validates a `report_patch_dispatch` PATCH payload — the second beat of
 * `core/task-close.md`'s two-beat scheme (#302 gap 1). Deliberately narrow,
 * per #302's own "do not widen the tool family" instruction: the only
 * things a patch may ever touch are `close` (a boolean REQUEST to close the
 * window — never the timestamp itself, #349) and the six FLAT token-split
 * fields (the measured split, merged in later) — never `role`/`kind`/
 * `model`/`started`/`ended`/`seq`, which stay exactly as
 * `report_append_dispatch` first recorded them live, or (for `ended`) are
 * stamped by `report-patch-dispatch.cjs`'s own handler via `nowIso()`, never
 * by this validator. A patch that would touch neither is refused outright —
 * there is nothing for it to do, and an accidental no-op call must not read
 * as a successful edit.
 */
const DISPATCH_PATCH_FIELDS = ['close'].concat(TOKEN_FIELDS);

function validateDispatchPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return refuse('dispatch-patch', 'patch must be an object', { patch });
  }
  // `inputSchema.additionalProperties: false` on the tool's own schema is
  // documentation only — server.cjs never validates a tool call's arguments
  // against inputSchema before invoking the handler (MR !331 review round
  // 1). A forbidden key (role/kind/model/started/ended/seq — "ended"
  // specifically since #349: this validator refuses it exactly like any
  // other stray key, since the ONLY way to close a window is now the
  // boolean "close" request, never a caller-supplied timestamp) must
  // therefore be refused HERE, at the one point that actually runs —
  // mirroring report-finalize.cjs's own `fields`/`MINED_FIELDS` unknown-key
  // check rather than inventing a second style. Silently dropping the extra
  // key would read as success to the caller, which is strictly worse than
  // an error.
  const unknown = Object.keys(patch).filter((k) => !DISPATCH_PATCH_FIELDS.includes(k));
  if (unknown.length > 0) {
    return refuse(
      'dispatch-patch-unknown-field',
      `patch carries unrecognized/forbidden key(s) ${JSON.stringify(unknown)} — a patch may only ever touch ${JSON.stringify(DISPATCH_PATCH_FIELDS)}. ` +
        '"ended" is never caller input (#349): pass "close: true" to request the window be closed — this server stamps ' +
        'the actual timestamp itself, from its own clock.',
      { unknown, allowed: DISPATCH_PATCH_FIELDS },
    );
  }
  const hasClose = patch.close === true;
  if (patch.close !== undefined && typeof patch.close !== 'boolean') {
    return refuse('dispatch-patch-close-type', '"close" must be a boolean when given', { patch });
  }

  const tokenResult = validateTokenSplit(patch);
  if (!tokenResult.ok) return tokenResult;

  const tokenFieldsPresent = TOKEN_FIELDS.some((f) => patch[f] !== null && patch[f] !== undefined);
  if (!hasClose && !tokenFieldsPresent) {
    return refuse(
      'dispatch-patch-empty',
      'patch must set "close: true" and/or a full token split — a patch touching neither is refused, there is nothing to apply',
      { patch },
    );
  }

  return ok('dispatch-patch', { patch });
}

/**
 * Applies an ALREADY-VALIDATED patch (see `validateDispatchPatch`) onto an
 * existing `dispatches[]` entry, IN PLACE OF that same entry — never
 * appending a new one (#302 gap 1's whole point: the live entry is
 * corrected, not duplicated). Only `ended` and the six token fields can
 * change; `seq`/`role`/`kind`/`model`/`started` are copied across from the
 * existing entry untouched, exactly like `buildDispatchEntry` copies only
 * its own known field set rather than spreading a raw object.
 *
 * `endedValue` (#349) is the ALREADY server-stamped, ALREADY order-checked
 * timestamp `report-patch-dispatch.cjs`'s own handler computed via
 * `nowIso()` and passed to `validateEndedNotBeforeStarted` before calling
 * here — this function only ever WRITES it when `patch.close === true`, it
 * never reads `patch.ended` (there is no such field any more) and never
 * computes the timestamp itself, so there is exactly one call site in the
 * whole module that ever reads the server clock for "ended".
 */
function applyDispatchPatch(entry, patch, endedValue) {
  const out = Object.assign({}, entry);
  if (patch.close === true) {
    out.ended = endedValue;
  }
  const tokenFieldsPresent = TOKEN_FIELDS.every((f) => patch[f] !== null && patch[f] !== undefined);
  if (tokenFieldsPresent) {
    for (const f of TOKEN_FIELDS) out[f] = patch[f];
  }
  return out;
}

/**
 * `report_correct_dispatch_entry` (agent-core Task #470) — the field set a
 * correction may ever touch on an already-appended `dispatches[]` entry:
 * `role`/`kind`/`model`, the SAME three fields `validateDispatchEntry` above
 * requires a caller to supply at append time, and the ONLY ones a human
 * types by hand at every dispatch (Task #470's own origin: a `model.family`
 * typo on #469's `seq1`, noticed a minute after being written and, until
 * this Task, permanently unfixable). Deliberately excludes `started`/`ended`
 * (server-stamped, permanently uncorrectable — see `nowIso()`'s own header;
 * unchanged by this Task), `seq` (this module's own auto-assigned
 * invariant, never a target of a correction any more than of an append),
 * and the six token-split fields (`report_patch_dispatch`'s own exclusive
 * domain, with all of its own cross-field validation — this correction tool
 * refuses them outright rather than offering a second, weaker path to the
 * same fields).
 */
const DISPATCH_ENTRY_CORRECTION_FIELDS = ['role', 'kind', 'model'];

/**
 * Validates `report_correct_dispatch_entry`'s own `fields` argument: an
 * object naming at least one of `role`/`kind`/`model` (never empty, never
 * `undefined` — a correction with nothing to correct is refused, the same
 * "nothing to do" discipline `validateDispatchPatch` already applies to an
 * empty patch), no key outside `DISPATCH_ENTRY_CORRECTION_FIELDS` (in
 * particular `started`/`ended`/`seq` and the six token-split fields are all
 * refused here, by name, as unrecognized/forbidden keys — the same
 * enforcement point `validateDispatchEntry`/`validateDispatchPatch` already
 * use for their own stray keys), and each PRESENT value checked against the
 * EXACT SAME rules `validateDispatchEntry` applies at append time: `role`
 * against `ROLES`, `kind` against `DISPATCH_KINDS`, `model` against
 * `validateModel` (`policy.cjs`) — never a looser, second copy of any of the
 * three.
 */
function validateDispatchEntryCorrectionFields(fields) {
  if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) {
    return refuse(
      'dispatch-entry-correction-fields',
      `fields is required and must be an object naming at least one of ${JSON.stringify(DISPATCH_ENTRY_CORRECTION_FIELDS)}, got ${JSON.stringify(fields)}`,
      { fields },
    );
  }
  const keys = Object.keys(fields);
  if (keys.length === 0) {
    return refuse(
      'dispatch-entry-correction-fields-empty',
      `fields is an empty object — name at least one of ${JSON.stringify(DISPATCH_ENTRY_CORRECTION_FIELDS)} actually being corrected`,
      { fields },
    );
  }
  const unknown = keys.filter((k) => !DISPATCH_ENTRY_CORRECTION_FIELDS.includes(k));
  if (unknown.length > 0) {
    return refuse(
      'dispatch-entry-correction-fields-unknown-key',
      `fields carries unrecognized/forbidden key(s) ${JSON.stringify(unknown)} — a correction may only ever touch ${JSON.stringify(DISPATCH_ENTRY_CORRECTION_FIELDS)}. ` +
        '"started"/"ended" stay permanently uncorrectable (server-stamped measurements), "seq" is this module\'s own ' +
        'auto-assigned invariant, and the six token-split fields move only through report_patch_dispatch, with all of ' +
        'its own validation — never through this tool.',
      { unknown, allowed: DISPATCH_ENTRY_CORRECTION_FIELDS },
    );
  }
  if (fields.role !== undefined && !ROLES.includes(fields.role)) {
    return refuse('dispatch-entry-correction-role', `"${fields.role}" is not a recognized role`, { role: fields.role, allowed: ROLES });
  }
  if (fields.kind !== undefined && !DISPATCH_KINDS.includes(fields.kind)) {
    return refuse('dispatch-entry-correction-kind', `"${fields.kind}" is not a recognized dispatch kind`, {
      kind: fields.kind,
      allowed: DISPATCH_KINDS,
    });
  }
  if (fields.model !== undefined) {
    const modelResult = validateModel(fields.model);
    if (!modelResult.ok) return modelResult;
  }
  return ok('dispatch-entry-correction-fields', { fields });
}

/**
 * Whether an ALREADY-VALIDATED `fields` correction would change nothing on
 * `entry` — every supplied value already equal to what is stored. A no-op
 * call is refused by the tool handler rather than silently accepted: "a
 * correction that corrects nothing should not pollute corrections[]" (Task
 * #470's own scope). `model` is compared by its two component values
 * (`family`/`id`), never by object identity.
 */
function dispatchEntryCorrectionIsNoop(entry, fields) {
  return Object.keys(fields).every((key) => {
    if (key === 'model') {
      const current = entry.model || {};
      return current.family === fields.model.family && current.id === fields.model.id;
    }
    return entry[key] === fields[key];
  });
}

/**
 * Applies an ALREADY-VALIDATED, ALREADY-KNOWN-NOT-A-NOOP `fields` correction
 * onto the `dispatches[]` entry at `index` (its own `seq` already confirmed
 * to equal `seq` by the caller) — never appending a new entry, never
 * touching any other entry. Builds the corrected copy first, exactly like
 * `applyDispatchPatch`/`applyMinedFieldsCorrection` never mutate the
 * existing report in place before the write succeeds.
 *
 * Each corrected key is recorded into the SAME `report.corrections[]` array
 * `applyMinedFieldsCorrection`/`applyAuthoredTextCorrection` already append
 * to — reused, never a second array — but under a field-path key scoped to
 * the entry it belongs to (`dispatches[<seq>].role`, not bare `role`): a
 * report can carry more than one `dispatches[]` entry, so an unscoped
 * `role` key would leave a later reader unable to tell WHICH entry's `role`
 * was corrected. The existing `corrections[].fields` schema shape
 * (`additionalProperties: {from, to}`, any string key) already accepts an
 * arbitrary key name — no schema change was needed for this.
 */
function applyDispatchEntryCorrection(report, seq, index, fields, reason) {
  const dispatches = Array.isArray(report.dispatches) ? report.dispatches : [];
  const entry = dispatches[index];
  const updatedEntry = Object.assign({}, entry);
  const changed = {};
  for (const key of Object.keys(fields)) {
    const fieldPath = `dispatches[${seq}].${key}`;
    if (key === 'model') {
      const currentModel = entry.model && typeof entry.model === 'object' ? { family: entry.model.family, id: entry.model.id } : null;
      changed[fieldPath] = { from: currentModel, to: { family: fields.model.family, id: fields.model.id } };
      updatedEntry.model = { family: fields.model.family, id: fields.model.id };
    } else {
      changed[fieldPath] = { from: Object.prototype.hasOwnProperty.call(entry, key) ? entry[key] : null, to: fields[key] };
      updatedEntry[key] = fields[key];
    }
  }

  const patchedDispatches = dispatches.slice();
  patchedDispatches[index] = updatedEntry;
  const out = Object.assign({}, report, { dispatches: patchedDispatches });

  const entryRecord = { at: nowIso(), reason, fields: changed };
  out.corrections = (Array.isArray(report.corrections) ? report.corrections : []).concat([entryRecord]);
  return { report: out, entry: entryRecord };
}

/**
 * Sweeps every `dispatches[]` entry whose window is still open (`ended`
 * absent or `null` — the same "still open" test
 * `validateDispatchEntry`/`report-patch-dispatch.cjs` already use, read
 * here rather than re-derived), closing each one honestly rather than
 * leaving it stuck (#352, superseding #302's own refuse-and-name-the-seqs
 * answer — `core/task-close.md`'s own decision record carries the full
 * reasoning). Once `draft` flips to `false`, `report_patch_dispatch`
 * refuses forever on an already-finalized report, so an entry left open
 * past that point could never be closed again; #352's answer is for
 * `report_finalize` to close it itself, right here, rather than refuse and
 * push the problem back onto an operator who may not be able to act on it
 * at all (a crashed session leaves nothing to re-dispatch and re-close).
 *
 * For each open entry, writes `ended = entry.started` — a zero-length
 * window, honest about there being nothing to measure, NEVER `nowIso()`
 * (which would credit the entry with elapsed wall-clock time nobody
 * actually worked, the exact lie this Task exists to stop telling) — and
 * adds `autoClosed: true`, the visible marker that this window was closed
 * by the sweep rather than a real `report_patch_dispatch` close. Returns a
 * NEW `{dispatches, zeroedSeqs}` pair; like `applyDispatchPatch`, this
 * function never mutates the caller's array/entries in place before the
 * write it feeds actually succeeds.
 *
 * Deliberately schema-agnostic about every OTHER field on the entry: only
 * `ended`/`started`/`seq` are read, and everything else is carried across
 * via `Object.assign` untouched — so a legacy-shaped entry (`model` as a
 * bare string rather than `{family,id}`, no token-split keys present at
 * all — the shape that predates the `dispatches[]` token fields, see this
 * file's own decision record above) sweeps cleanly without being
 * "upgraded" to the current shape as a side effect of merely closing it.
 */
function sweepOpenDispatchWindows(report) {
  const dispatches = Array.isArray(report && report.dispatches) ? report.dispatches : [];
  const zeroedSeqs = [];
  const swept = dispatches.map((d) => {
    if (d.ended !== undefined && d.ended !== null) return d;
    zeroedSeqs.push(d.seq);
    return Object.assign({}, d, { ended: d.started, autoClosed: true });
  });
  return { dispatches: swept, zeroedSeqs };
}

/**
 * Mirrors `validateTokenSplit`'s own "all-null reads as null" rule when
 * BUILDING the persisted value (as opposed to validating it): reads only
 * the six known token fields, by name, directly off the caller's
 * already-validated `entry` — never spreading the raw object itself — so a
 * stray extra key on `entry` cannot reach the persisted token fields either.
 * Called only after `validateTokenSplit` has already accepted `entry`, so
 * the six fields (when present at all) are already known to be non-negative
 * numbers whose sum/1h relationship checks out. Returns an object with all
 * six keys always present, each either the validated number or `null` — the
 * uniform shape `buildDispatchEntry` copies flat onto the persisted entry.
 */
function normalizeTokenFields(entry) {
  const present = TOKEN_FIELDS.filter((f) => entry[f] !== null && entry[f] !== undefined);
  const out = {};
  for (const f of TOKEN_FIELDS) out[f] = present.length === 0 ? null : entry[f];
  return out;
}

/**
 * Builds the persisted `dispatches[]` entry from a caller's ALREADY-VALIDATED
 * `entry` (see `validateDispatchEntry`) and the auto-assigned `seq`. This is
 * the ONLY place a dispatch entry is constructed for persistence, and it
 * deliberately never spreads or `Object.assign`s the raw caller object over
 * a default — `seq` is this module's own invariant, assigned by
 * `report-append-dispatch.cjs` from the report's own current length, and a
 * caller-supplied `entry.seq` (or any other stray top-level key) MUST NOT be
 * able to reach the persisted entry and collide with or override it. Only
 * the known field set this schema defines — `role`/`kind`/`model` plus the
 * six FLAT token fields — is ever read off the caller's `entry`;
 * `core/task-close.md`'s Schema Core and the shipped JSON Schema both put
 * the token fields directly on the dispatch entry, never nested under a
 * `tokens` sub-object.
 *
 * `started` (#349) is NEVER read off `entry` — there is no such input field
 * any more — it is stamped HERE, via `nowIso()`, at the moment this
 * function runs (the moment `report_append_dispatch`'s handler calls it,
 * itself the moment the MCP call was actually received). `ended` is always
 * persisted as `null` (window open): the #337 "manual/backfilled entry"
 * case that used to let a caller supply both together is retired by the
 * same decision — see `nowIso()`'s own header.
 */
function buildDispatchEntry(seq, entry) {
  const tokenFields = normalizeTokenFields(entry);
  return {
    seq,
    role: entry.role,
    kind: entry.kind,
    model: { family: entry.model.family, id: entry.model.id },
    started: nowIso(),
    // Always open at append time (#349) — closed later by
    // report_patch_dispatch's own server-stamped "close" request.
    ended: null,
    input: tokenFields.input,
    output: tokenFields.output,
    cache_read: tokenFields.cache_read,
    cache_write: tokenFields.cache_write,
    cache_write_1h: tokenFields.cache_write_1h,
    tokens: tokenFields.tokens,
  };
}

/**
 * The six mined fields `report_finalize`'s own `fields` argument may ever
 * carry — computed elsewhere (the Architect's own tracker reads,
 * `tooling/mine-dispatch-tokens.cjs`), never guessed by this module. Kept
 * here, not duplicated in `report-finalize.cjs`, so the tool's own
 * unknown-key check and this module's per-field validation read off one
 * list rather than two that can drift apart.
 */
const MINED_FIELDS = ['route', 'timing', 'review', 'qa', 'pipelines', 'code'];

const SEVERITY_KEYS = ['blocker', 'critical', 'major', 'minor'];

function refuseMined(path, reason, extra) {
  return refuse('mined-field-type', `"${path}" ${reason}`, Object.assign({ path }, extra || {}));
}

function refuseMinedUnknownKey(path, unknown, allowed) {
  return refuse(
    'mined-field-unknown-key',
    `"${path}" carries unrecognized key(s) ${JSON.stringify(unknown)} — allowed: ${JSON.stringify(allowed)}`,
    { path, unknown, allowed },
  );
}

function refuseMinedNull(path) {
  return refuse(
    'mined-field-null',
    `"${path}" is null — an unmeasured mined number is written as 0, never null (core/task-close.md, ` +
      'the four dispatches[]/issue/mr carve-outs do not extend to the mined fields)',
    { path },
  );
}

/** A non-negative integer — `null` is refused BY NAME (`refuseMinedNull`), never silently accepted. */
function checkMinedNonNegInt(value, path) {
  if (value === null) return refuseMinedNull(path);
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    return refuseMined(path, `must be a non-negative integer, got ${JSON.stringify(value)}`, { value });
  }
  return ok('mined-field-type', {});
}

function checkMinedNonEmptyString(value, path) {
  if (typeof value !== 'string' || value.trim() === '') {
    return refuseMined(path, `must be a non-empty string, got ${JSON.stringify(value)}`, { value });
  }
  return ok('mined-field-type', {});
}

/** Refuses a non-plain-object `value`, or one carrying a key outside `allowed`. */
function checkMinedObjectKeys(value, path, allowed) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return refuseMined(path, `must be an object, got ${JSON.stringify(value)}`, { value });
  }
  const unknown = Object.keys(value).filter((k) => !allowed.includes(k));
  if (unknown.length > 0) return refuseMinedUnknownKey(path, unknown, allowed);
  return ok('mined-field-type', {});
}

/**
 * `review.rounds[].by_severity` / `qa.rounds[].by_severity` — the same
 * shape both mined fields use (`core/task-close.md`'s Schema Core), read
 * here once rather than duplicated per field.
 */
function validateSeverityBucket(value, path) {
  const keyCheck = checkMinedObjectKeys(value, path, SEVERITY_KEYS);
  if (!keyCheck.ok) return keyCheck;
  for (const k of SEVERITY_KEYS) {
    if (value[k] === undefined) continue;
    const r = checkMinedNonNegInt(value[k], `${path}.${k}`);
    if (!r.ok) return r;
  }
  return ok('mined-field-type', {});
}

function validateRoute(value) {
  if (value === null) return ok('mined-field-type', {});
  if (!Array.isArray(value)) {
    return refuseMined('route', `must be an array of stage strings or null, got ${JSON.stringify(value)}`, { value });
  }
  for (let i = 0; i < value.length; i++) {
    const r = checkMinedNonEmptyString(value[i], `route[${i}]`);
    if (!r.ok) return r;
  }
  return ok('mined-field-type', {});
}

const TIMING_KEYS = ['created', 'closed', 'stage_seconds', 'awaiting_answer'];

function validateTiming(value) {
  if (value === null) return ok('mined-field-type', {});
  const keyCheck = checkMinedObjectKeys(value, 'timing', TIMING_KEYS);
  if (!keyCheck.ok) return keyCheck;
  if (value.created !== undefined) {
    const r = checkMinedNonEmptyString(value.created, 'timing.created');
    if (!r.ok) return r;
  }
  if (value.closed !== undefined) {
    const r = checkMinedNonEmptyString(value.closed, 'timing.closed');
    if (!r.ok) return r;
  }
  if (value.stage_seconds !== undefined) {
    if (value.stage_seconds === null || typeof value.stage_seconds !== 'object' || Array.isArray(value.stage_seconds)) {
      return refuseMined(
        'timing.stage_seconds',
        `must be an object mapping stage name to seconds, got ${JSON.stringify(value.stage_seconds)}`,
        { value: value.stage_seconds },
      );
    }
    for (const stage of Object.keys(value.stage_seconds)) {
      const r = checkMinedNonNegInt(value.stage_seconds[stage], `timing.stage_seconds.${stage}`);
      if (!r.ok) return r;
    }
  }
  if (value.awaiting_answer !== undefined) {
    const aaCheck = checkMinedObjectKeys(value.awaiting_answer, 'timing.awaiting_answer', ['parks', 'seconds']);
    if (!aaCheck.ok) return aaCheck;
    for (const k of ['parks', 'seconds']) {
      if (value.awaiting_answer[k] === undefined) continue;
      const r = checkMinedNonNegInt(value.awaiting_answer[k], `timing.awaiting_answer.${k}`);
      if (!r.ok) return r;
    }
  }
  return ok('mined-field-type', {});
}

function validateRoundEntry(round, path, keys, intKeys) {
  const keyCheck = checkMinedObjectKeys(round, path, keys);
  if (!keyCheck.ok) return keyCheck;
  for (const k of intKeys) {
    if (round[k] === undefined) continue;
    const r = checkMinedNonNegInt(round[k], `${path}.${k}`);
    if (!r.ok) return r;
  }
  if (round.by_severity !== undefined) {
    const r = validateSeverityBucket(round.by_severity, `${path}.by_severity`);
    if (!r.ok) return r;
  }
  return ok('mined-field-type', {});
}

function validateReview(value) {
  if (value === null) return ok('mined-field-type', {});
  const keyCheck = checkMinedObjectKeys(value, 'review', ['cap', 'rounds']);
  if (!keyCheck.ok) return keyCheck;
  if (value.cap !== undefined) {
    const r = checkMinedNonNegInt(value.cap, 'review.cap');
    if (!r.ok) return r;
  }
  if (value.rounds !== undefined) {
    if (!Array.isArray(value.rounds)) {
      return refuseMined('review.rounds', `must be an array, got ${JSON.stringify(value.rounds)}`, { value: value.rounds });
    }
    for (let i = 0; i < value.rounds.length; i++) {
      const r = validateRoundEntry(value.rounds[i], `review.rounds[${i}]`, ['round', 'threads', 'rejected', 'by_severity'], [
        'round',
        'threads',
        'rejected',
      ]);
      if (!r.ok) return r;
    }
  }
  return ok('mined-field-type', {});
}

function validateQa(value) {
  if (value === null) return ok('mined-field-type', {});
  const keyCheck = checkMinedObjectKeys(value, 'qa', ['cap', 'rounds']);
  if (!keyCheck.ok) return keyCheck;
  if (value.cap !== undefined) {
    const r = checkMinedNonNegInt(value.cap, 'qa.cap');
    if (!r.ok) return r;
  }
  if (value.rounds !== undefined) {
    if (!Array.isArray(value.rounds)) {
      return refuseMined('qa.rounds', `must be an array, got ${JSON.stringify(value.rounds)}`, { value: value.rounds });
    }
    for (let i = 0; i < value.rounds.length; i++) {
      const r = validateRoundEntry(
        value.rounds[i],
        `qa.rounds[${i}]`,
        ['round', 'bugs', 'red_tests', 'rejected', 'by_severity'],
        ['round', 'bugs', 'red_tests', 'rejected'],
      );
      if (!r.ok) return r;
    }
  }
  return ok('mined-field-type', {});
}

const PIPELINE_KEYS = ['id', 'kind', 'status', 'seconds'];
const PIPELINE_KINDS = ['branch', 'mr'];

function validatePipelineEntry(entry, path) {
  const keyCheck = checkMinedObjectKeys(entry, path, PIPELINE_KEYS);
  if (!keyCheck.ok) return keyCheck;
  if (entry.id !== undefined) {
    const r = checkMinedNonNegInt(entry.id, `${path}.id`);
    if (!r.ok) return r;
  }
  if (entry.kind !== undefined && !PIPELINE_KINDS.includes(entry.kind)) {
    return refuseMined(`${path}.kind`, `must be one of ${JSON.stringify(PIPELINE_KINDS)}, got ${JSON.stringify(entry.kind)}`, {
      value: entry.kind,
    });
  }
  if (entry.status !== undefined) {
    const r = checkMinedNonEmptyString(entry.status, `${path}.status`);
    if (!r.ok) return r;
  }
  if (entry.seconds !== undefined) {
    const r = checkMinedNonNegInt(entry.seconds, `${path}.seconds`);
    if (!r.ok) return r;
  }
  return ok('mined-field-type', {});
}

function validatePipelines(value) {
  if (value === null) return ok('mined-field-type', {});
  if (!Array.isArray(value)) {
    return refuseMined('pipelines', `must be an array or null, got ${JSON.stringify(value)}`, { value });
  }
  for (let i = 0; i < value.length; i++) {
    const r = validatePipelineEntry(value[i], `pipelines[${i}]`);
    if (!r.ok) return r;
  }
  return ok('mined-field-type', {});
}

const CODE_KEYS = ['commits', 'files_changed', 'loc_added', 'loc_removed', 'modules', 'tests_added'];
const CODE_INT_KEYS = ['commits', 'files_changed', 'loc_added', 'loc_removed', 'tests_added'];

function validateCode(value) {
  if (value === null) return ok('mined-field-type', {});
  const keyCheck = checkMinedObjectKeys(value, 'code', CODE_KEYS);
  if (!keyCheck.ok) return keyCheck;
  for (const k of CODE_INT_KEYS) {
    if (value[k] === undefined) continue;
    const r = checkMinedNonNegInt(value[k], `code.${k}`);
    if (!r.ok) return r;
  }
  if (value.modules !== undefined) {
    if (!Array.isArray(value.modules)) {
      return refuseMined('code.modules', `must be an array of strings, got ${JSON.stringify(value.modules)}`, { value: value.modules });
    }
    for (let i = 0; i < value.modules.length; i++) {
      if (typeof value.modules[i] !== 'string') {
        return refuseMined(`code.modules[${i}]`, `must be a string, got ${JSON.stringify(value.modules[i])}`, { value: value.modules[i] });
      }
    }
  }
  return ok('mined-field-type', {});
}

const MINED_FIELD_VALIDATORS = {
  route: validateRoute,
  timing: validateTiming,
  review: validateReview,
  qa: validateQa,
  pipelines: validatePipelines,
  code: validateCode,
};

/**
 * #344 — decision record for making "nothing to mine" distinguishable from
 * "fields were not supplied" (agent-core Task #333's own close: `fields`
 * being optional let a malformed tool call omit it entirely, and
 * `report_finalize` flipped `draft: false` anyway with every mined field
 * left `null` — a record indistinguishable from a Task that genuinely had
 * nothing to mine).
 *
 * Three shapes were on the table (this Task's own text): an affirmative
 * marker the caller must pass, a per-project applicability flag, or making
 * `fields` required outright. The last one ALONE is not enough — an empty
 * object `{}` is just as silent an "I forgot" as an absent argument, and
 * `core/task-close.md`'s own Data Principles already say every mined field
 * genuinely has SOMETHING to report once a report exists at all (a zero
 * count is written as `0`/`[]`, never `null` — see `checkMinedNonNegInt`'s
 * own `refuseMinedNull`). So the chosen shape is the first two combined:
 * `fields` is now REQUIRED (below), and the one value that means "there is
 * genuinely nothing to mine for this Task" is the explicit sentinel string
 * `"none"` — never an empty object, never an omitted argument. `"none"` is
 * this project's own affirmative marker, not a per-project applicability
 * flag on the tool itself, because "does mining apply" is a fact about ONE
 * Task (e.g. a pure tracker chore that was never dispatched to an execution
 * role and never grew a branch to diff), not a fact fixed for the whole
 * project — a flag pinned once, at the tool or project level, could not
 * express "usually yes, this one time no" at all.
 *
 * Why this closes the actual defect, not just narrows it: the ONLY way,
 * before this fix, to produce a finalized report with every mined field
 * `null` was silence — an omitted `fields` argument, indistinguishable from
 * a caller who forgot. After this fix, that path no longer exists at all
 * (`fields === undefined` is refused outright, `refuseFieldsRequired`
 * below) — the only way left to reach that same all-`null` shape is the
 * caller writing the literal string `"none"`, an action that is by
 * construction never accidental. A persisted report showing every mined
 * field `null` therefore now MEANS "the Architect declared nothing to
 * mine", full stop; it can no longer also mean "the call was malformed",
 * because a malformed call (fields omitted, or an empty object) is refused
 * before it can ever be persisted. This is why no new field is added to the
 * schema to record which of the two happened — the ambiguity is removed at
 * the API boundary, not papered over with a marker in the artifact.
 */
function refuseFieldsRequired() {
  return refuse(
    'mined-fields-required',
    'fields is required — pass the mined-field object (any subset of route/timing/review/qa/pipelines/code, ' +
      'computed elsewhere) or the literal string "none" when this Task genuinely has nothing to mine (e.g. a ' +
      'pure tracker chore with no dispatched execution role and no branch ever created). An omitted fields ' +
      'argument used to be silently accepted and produced a report indistinguishable from a deliberate "nothing ' +
      'to mine" (agent-core Task #344) — it is refused outright now, never guessed at.',
    {},
  );
}

/**
 * The shared shape-check both `validateMinedFields` (report_finalize) and
 * `validateMinedFieldsCorrection` (report_correct_mined_fields) apply to an
 * ACTUAL fields object — never called with `undefined` or the `"none"`
 * sentinel, which each caller below handles itself before ever reaching
 * here. Refuses a non-object, an EMPTY object (deliberately — see the
 * decision record above: `{}` is exactly as silent as an omitted argument,
 * so it is refused the same way rather than accepted as a no-op), any key
 * outside `MINED_FIELDS`, then validates each present field's VALUE against
 * the shape `tooling/mcp-gitlab/schemas/kekrop-task-report-1.schema.json`
 * declares for it (`MINED_FIELD_VALIDATORS` above).
 *
 * Refuses, never repairs (`core/task-close.md`): a wrong-shaped value is
 * rejected outright, by field path, with what was found and (where useful)
 * what was expected — never coerced, normalized, or guessed at.
 */
function validateMinedFieldsShape(fields) {
  if (fields === null || typeof fields !== 'object' || Array.isArray(fields)) {
    return refuse('mined-fields', `fields must be an object, got ${JSON.stringify(fields)}`, { fields });
  }
  const keys = Object.keys(fields);
  if (keys.length === 0) {
    return refuse(
      'mined-fields-empty',
      'fields is an empty object — that is exactly as silent as an omitted argument (#344); pass the literal ' +
        'string "none" instead when there is genuinely nothing to mine, or name at least one real field',
      { fields },
    );
  }
  const unknown = keys.filter((k) => !MINED_FIELDS.includes(k));
  if (unknown.length > 0) {
    return refuse(
      'mined-fields-unknown-key',
      `fields carries unrecognized key(s) ${JSON.stringify(unknown)} — allowed: ${JSON.stringify(MINED_FIELDS)}`,
      { unknown, allowed: MINED_FIELDS },
    );
  }
  for (const key of MINED_FIELDS) {
    if (fields[key] === undefined) continue;
    const r = MINED_FIELD_VALIDATORS[key](fields[key]);
    if (!r.ok) return r;
  }
  return ok('mined-fields', {});
}

/**
 * Validates `report_finalize`'s own `fields` argument as a WHOLE (#344:
 * `fields` is now REQUIRED — an omitted argument is refused, see
 * `refuseFieldsRequired` and the decision record above). Accepts the literal
 * string `"none"` as the one honest way to say "nothing to mine"; any other
 * value is validated by `validateMinedFieldsShape`.
 */
function validateMinedFields(fields) {
  if (fields === undefined) return refuseFieldsRequired();
  if (fields === 'none') return ok('mined-fields', {});
  return validateMinedFieldsShape(fields);
}

/**
 * Validates `report_correct_mined_fields`'s own `fields` argument (#344
 * scope item 2). Also required — a correction with nothing to correct is
 * refused, same as at finalize — but the `"none"` sentinel is NOT accepted
 * here: `"none"` means "nothing to mine" at close time, which is not a
 * meaningful thing to say when correcting an ALREADY-finalized report. A
 * correction call must name at least one field it is actually correcting.
 */
function validateMinedFieldsCorrection(fields) {
  if (fields === undefined) return refuseFieldsRequired();
  if (fields === 'none') {
    return refuse(
      'mined-fields-invalid',
      '"none" is only meaningful at report_finalize (declaring nothing to mine) — a correction must name at ' +
        'least one mined field actually being corrected',
      { fields },
    );
  }
  return validateMinedFieldsShape(fields);
}

/**
 * #344 scope item 2 — decision record for the correction path itself, read
 * together with `report-patch-dispatch.cjs`'s own header (which records why
 * "started"/"ended" stay permanently UNcorrectable once written, the
 * opposite answer for a structurally similar-looking gap — #337).
 *
 * WHY THE MINED HALF GETS A CORRECTION PATH THE LIVE DISPATCH WINDOW
 * DELIBERATELY DOES NOT. `started`/`ended` are EYEWITNESS facts: the
 * report's only record of an instant that happened once, observed only by
 * whichever process was running at that moment. Once that moment has
 * passed unobserved or wrongly observed, there is no way to go back and
 * remeasure it — a "correction" there would be a second guess dressed up
 * as data, exactly the risk #337 closed off by making both fields
 * permanently uncorrectable once written. The six MINED fields
 * (route/timing/review/qa/pipelines/code) are a different kind of fact
 * entirely: every one of them is COMPUTED, at any later time, from
 * already-existing, already-immutable tracker history — MR discussion
 * threads, the pipelines API, the Task's own `resource_label_events`, the
 * task branch's merged diff (`core/task-close.md`'s own "Mined at close"
 * bullet names the exact sources). Re-running that SAME computation a day,
 * a week, or a year later against the SAME historical records yields the
 * SAME answer, because the tracker's history does not change once a Task
 * is closed. A mined value botched by a bad tool call is therefore not a
 * lost measurement the way a mis-stamped `started` is — it is a
 * RECOMPUTABLE one. Opening a correction path here does not ask this tool
 * to trust a second guess about what once happened, the way a "fix
 * started" path would have; it lets an operator apply the identical
 * deterministic computation over data that is still sitting there,
 * unchanged, in the tracker. This is the asymmetry that makes "the dispatch
 * window stays uncorrectable, the mined fields do not" coherent as ONE
 * policy rather than two unrelated ones.
 *
 * NEVER A SILENT OVERWRITE (this Task's own scope item 2, stated as a
 * requirement). Every accepted correction is appended to
 * `report.corrections[]` — an ADDITIVE, OPTIONAL top-level field, absent
 * entirely on a report that predates this Task, exactly like the
 * `dispatches[]` token-split fields before it (no schema version bump: a
 * mining consumer that does not know this key already ignores it). One
 * entry per `report_correct_mined_fields` call, carrying:
 *   - `at` — server-stamped, NEVER caller-supplied: a correction is always
 *     applied live, at the moment it is actually performed, unlike a
 *     dispatch's `started`, which can legitimately be backfilled long after
 *     the fact. There is no "manual/backfilled correction" case to support.
 *   - `reason` — the caller's own non-empty explanation, required exactly
 *     like the adoption-entry/follow-ups answers at finalize time.
 *   - `fields` — for every mined field this call touched, BOTH the
 *     superseded `from` value and the new `to` value.
 *
 * THE SUPERSEDED VALUE IS RETAINED, DELIBERATELY — this Task's own text
 * asks the decision to be made explicitly, not left implicit. A correction
 * record that kept only the new value would still be a silent overwrite
 * wearing an audit-shaped label: it would tell a reader THAT something
 * changed but never WHAT it replaced, which is barely better than not
 * recording the event at all — and it is exactly the shape #333's own
 * comment-based correction record had to work around by hand (it names both
 * the wrong value that was persisted and the right one that should have
 * been). `corrections[]` only ever GROWS: a correction is never itself
 * corrected in place, and a mistaken correction is fixed by issuing ANOTHER
 * correction, which appends its own entry alongside the one it supersedes —
 * preserving the full chain rather than collapsing it, the same
 * append-only discipline `dispatches[]` itself already follows.
 *
 * `outcomeCorrection` (#347 rework r1, scope item 2) is a SEPARATE,
 * OPTIONAL third kind of change this same call may carry, alongside
 * `fields` — `outcome` is deliberately never folded into `MINED_FIELDS`
 * (it is not a mined value at all, see `validateOutcome`'s own header), so
 * it cannot travel through `fields` the way route/timing/review/qa/
 * pipelines/code do; it needs its own explicit slot instead, the same shape
 * `report_finalize` already gives it as a sibling of `fields`, not a member
 * of it. `fields` may legitimately be `undefined` on a call that corrects
 * ONLY `outcome` — the caller-facing tool refuses only when BOTH `fields`
 * and `outcome` are absent, never here. When present, `outcomeCorrection`
 * is `{ value }` where `value` is the already-validated new `outcome`
 * value (an object or `null` — the caller-facing tool validates it against
 * the SAME code.commits-is-0 guard `report_finalize` applies before this
 * function is ever reached). Recorded into the SAME `corrections[].fields`
 * map as every other corrected key, under the key `"outcome"` — the
 * `{from, to}` shape and the superseded-value-retained discipline are
 * identical either way; `outcome` is just one more name in that map, not a
 * structurally different kind of entry.
 */
/**
 * The one place a `corrections[]` entry is actually built and appended —
 * shared by `applyMinedFieldsCorrection` (route/timing/review/qa/pipelines/
 * code, plus `outcome`) and `applyAuthoredTextCorrection`
 * (`adoptionEntryText`/`followUpsText`, agent-core Task #447) below. Both
 * callers reach the same record: `report.corrections[]` grows by one entry
 * carrying `at` (server-stamped), the caller's `reason`, and — for every
 * `changes` key — the superseded `from` alongside the new `to`, never a
 * silent overwrite. `changes` is a flat `{key: newValue}` map; a caller
 * that means "no change" for a key simply omits it, exactly as before this
 * helper existed.
 *
 * Factoring this out rather than duplicating it is deliberate, not
 * incidental: `report_correct_mined_fields` and the authored-text tool
 * built alongside it are a DIFFERENT tool for a DIFFERENT reason (see
 * `applyAuthoredTextCorrection`'s own header — a mined value is a
 * recomputable fact, authored prose is a rewritable sentence, and the two
 * should never share one name), but the append-only MECHANISM — the
 * `{at, reason, fields: {from, to}}` shape and the "corrections[] only ever
 * grows" discipline — is the same audit machinery either way. Two tools,
 * one mechanism.
 */
function appendCorrectionEntry(report, changes, reason) {
  const changed = {};
  const out = Object.assign({}, report);
  for (const key of Object.keys(changes)) {
    changed[key] = {
      from: Object.prototype.hasOwnProperty.call(report, key) ? report[key] : null,
      to: changes[key],
    };
    out[key] = changes[key];
  }
  const entry = { at: new Date().toISOString(), reason, fields: changed };
  out.corrections = (Array.isArray(report.corrections) ? report.corrections : []).concat([entry]);
  return { report: out, entry };
}

function applyMinedFieldsCorrection(report, fields, reason, outcomeCorrection) {
  const changes = {};
  if (fields) {
    for (const key of Object.keys(fields)) changes[key] = fields[key];
  }
  if (outcomeCorrection) changes.outcome = outcomeCorrection.value;
  return appendCorrectionEntry(report, changes, reason);
}

/**
 * `adoptionEntryText`/`followUpsText` correction target — agent-core Task
 * #447, decision record in `docs/decisions/task-close.md`.
 * `report_correct_mined_fields` deliberately never touches either field
 * (see that tool's own header) — this is a DISTINCT tool built for a
 * DIFFERENT reason than the mined-fields correction path above, not an
 * extension of it.
 *
 * `core/task-close.md`'s Data Principles justify a mined field's
 * correction path on one specific ground: a mined value is a COMPUTATION
 * over already-immutable tracker history, so re-running the same
 * computation later yields the same answer — correcting one is not a
 * second guess, it is re-applying a deterministic procedure. That ground
 * does not reach `adoptionEntryText`/`followUpsText` at all: neither is
 * computed from tracker history, both are AUTHORED PROSE the Architect
 * writes at close time from knowledge that still exists afterwards (the
 * Coder's summary, the MR description, the Reviewer's threads). Correcting
 * one is not re-running a computation, it is rewriting a sentence — a
 * different act, resting on a different justification. The reasoning
 * behind keeping `dispatches[]`'s `started`/`ended` permanently
 * uncorrectable (an eyewitness fact about an instant that can never be
 * remeasured) does not reach these two fields either: an authored sentence
 * is not an eyewitness fact about an instant, so nothing in that argument
 * forbids fixing it.
 *
 * A single tool named after "mined fields" that also silently accepted
 * authored prose would blur exactly the mined/authored/eyewitness
 * distinction `core/task-close.md`'s Data Principles section spends its
 * own text establishing — the tool's own name would become false the
 * moment it did. Keeping the two apart costs nothing beyond one more small
 * module: the append-only MECHANISM itself — the
 * `{at, reason, fields: {from, to}}` shape, `corrections[]` only ever
 * growing — is shared via `appendCorrectionEntry` above, never duplicated.
 *
 * `fields` here is validated by `validateAuthoredTextCorrection` — an
 * object naming at least one of `adoptionEntryText`/`followUpsText`, each
 * present value a non-empty string (the identical shape `report_finalize`
 * already requires of both at close time). There is no `outcome`-shaped
 * second argument here: `outcome` is a mined-adjacent decision field
 * (`validateOutcome`'s own header), not authored prose, and stays exactly
 * where it already lives, in `applyMinedFieldsCorrection`.
 */
const AUTHORED_TEXT_FIELDS = ['adoptionEntryText', 'followUpsText'];

function validateAuthoredTextCorrection(fields) {
  if (fields === undefined || fields === null || typeof fields !== 'object' || Array.isArray(fields)) {
    return refuse(
      'authored-text-fields',
      `fields is required and must be an object naming at least one of ${JSON.stringify(AUTHORED_TEXT_FIELDS)}, got ${JSON.stringify(fields)}`,
      { fields },
    );
  }
  const keys = Object.keys(fields);
  if (keys.length === 0) {
    return refuse(
      'authored-text-fields-empty',
      `fields is an empty object — name at least one of ${JSON.stringify(AUTHORED_TEXT_FIELDS)} actually being corrected`,
      { fields },
    );
  }
  const unknown = keys.filter((k) => !AUTHORED_TEXT_FIELDS.includes(k));
  if (unknown.length > 0) {
    return refuse(
      'authored-text-fields-unknown-key',
      `fields carries unrecognized key(s) ${JSON.stringify(unknown)} — allowed: ${JSON.stringify(AUTHORED_TEXT_FIELDS)}`,
      { unknown, allowed: AUTHORED_TEXT_FIELDS },
    );
  }
  for (const key of AUTHORED_TEXT_FIELDS) {
    if (fields[key] === undefined) continue;
    const r = validateNonEmptyString('authored-text-value', fields[key], key);
    if (!r.ok) return r;
  }
  return ok('authored-text-fields', {});
}

function applyAuthoredTextCorrection(report, fields, reason) {
  return appendCorrectionEntry(report, fields, reason);
}

function validateNonEmptyString(rule, value, label) {
  if (typeof value !== 'string' || value.trim() === '') {
    return refuse(rule, `${label} is required and must be a non-empty string — an omitted answer reads as "not checked", never as "none" (core/task-close.md)`, {
      value,
    });
  }
  return ok(rule, { value });
}

/**
 * Renders the short human-readable summary table `core/task-close.md`
 * describes, for skimming — mining reads the JSON fence alone, never this
 * table (the schema's own "dashboard-first" principle).
 */
function renderSummaryTable(report) {
  const rows = [
    ['Task', `#${report.task}`],
    ['Issue', report.issue === null ? '`null`' : `#${report.issue}`],
    ['Branch', `\`${report.branch}\``],
    ['MR', report.mr === null || report.mr === undefined ? '`null`' : `!${report.mr}`],
    ['Draft', String(report.draft)],
  ];
  const header = '| Field | Value |\n|---|---|';
  const body = rows.map(([k, v]) => `| ${k} | ${v} |`).join('\n');
  return `${header}\n${body}`;
}

// Used by renderReportComment below to write the two optional, WRITE-ONLY
// human-readable paragraphs — #350: nothing reads these literals back out
// of the surrounding prose any more (see that function's own decision
// record below for why the read side that used to share these constants is
// gone outright, not merely narrowed further).
const PARAGRAPH_SEPARATOR = '\n\n';
const ADOPTION_ENTRY_LABEL = '**Adoption entry:**';
const FOLLOW_UPS_LABEL = '**Follow-ups:**';
const JSON_FENCE_OPEN = '```json\n';

// #350 rework r1 — the human-readable counterpart of the
// `legacyAnswersUnrecoverable` field (`report-get.cjs`'s own header carries
// the full account): written only when a report carries that marker, so a
// human skimming the comment sees the same explicit "unrecoverable" state a
// caller reading through `report_get` does, never just a quiet absence of
// the two prose paragraphs above.
const LEGACY_ANSWERS_UNRECOVERABLE_NOTE =
  '**Note:** this report was migrated from the pre-#350 prose format, but its adoption-entry/follow-ups ' +
  'answers could not be safely recovered — the note carried literally one of the two paragraph markers, ' +
  'never both, a shape a genuine report_finalize call can never produce. Recorded explicitly as ' +
  '`legacyAnswersUnrecoverable: true` in the JSON fence below, never left silently indistinguishable from ' +
  '"no answer was ever recorded".';

/**
 * Renders the full note body: the human summary table, an optional
 * adoption-entry / follow-ups paragraph pair for skimming (present once
 * `report_finalize` has recorded them — see below), then the fenced JSON —
 * compact (single-line), same reasoning as `policy.cjs`'s own
 * `serializeDependsOn`: a round trip's exact text is then a plain string
 * comparison, not a JSON-aware diff.
 *
 * `adoptionEntryText`/`followUpsText` (#350) are read straight off
 * `report.adoptionEntryText`/`report.followUpsText` — ordinary fields
 * INSIDE the JSON fence, exactly like every other report field, never a
 * second argument this function has to thread through and keep in sync with
 * the persisted object. The paragraphs rendered here are a WRITE-ONLY
 * human-readable convenience: nothing ever parses them back out of the
 * surrounding prose again (see the decision record below, where the old
 * read-side parser used to sit, for why that used to be a real, provably
 * unclosable gap rather than merely an inconvenience).
 *
 * `legacyAnswersUnrecoverable` (#350 rework r1) additionally renders
 * `LEGACY_ANSWERS_UNRECOVERABLE_NOTE` above — never parsed back either, the
 * same write-only discipline as the two answer paragraphs; a reader learns
 * this state through `report.legacyAnswersUnrecoverable` itself (or
 * `report_get`'s own normalized field), this paragraph is only for a human
 * skimming the raw comment.
 */
function renderReportComment(report) {
  const parts = [renderSummaryTable(report)];
  if (typeof report.adoptionEntryText === 'string' && report.adoptionEntryText.trim() !== '') {
    parts.push(`${ADOPTION_ENTRY_LABEL} ${report.adoptionEntryText}`);
  }
  if (typeof report.followUpsText === 'string' && report.followUpsText.trim() !== '') {
    parts.push(`${FOLLOW_UPS_LABEL} ${report.followUpsText}`);
  }
  if (report.legacyAnswersUnrecoverable === true) {
    parts.push(LEGACY_ANSWERS_UNRECOVERABLE_NOTE);
  }
  parts.push(JSON_FENCE_OPEN + JSON.stringify(report) + '\n```');
  return parts.join(PARAGRAPH_SEPARATOR);
}

/**
 * #350 — decision record: `adoptionEntryText`/`followUpsText` moved INSIDE
 * the JSON fence, and their old read-side parser (`extractAdoptionAndFollowUps`,
 * which used to live here) is deleted outright, not narrowed further.
 *
 * #346 anchored that parser on RENDER's own fixed structure (fence last, the
 * Follow-ups paragraph second-to-last, the Adoption-entry paragraph before
 * that) and closed the corruption it actually found — an unanchored
 * first-match read splicing a marker substring embedded inside one field's
 * own prose into the wrong field. That fix's own rework (MR !384 rework r2)
 * went on to PROVE, not merely suspect, that one further sub-shape can never
 * be closed by any amount of anchoring: a body carrying only ONE real
 * answer, whose own text happens to embed a full paragraph-break-plus-the-
 * other-marker sequence, is BYTE-IDENTICAL to a body genuinely carrying two
 * real answers — string concatenation is associative, so
 * `X + SEP + LABEL + ' ' + Y` cannot be told apart from a single field `X`
 * whose own value happens to equal `SEP + LABEL + ' ' + Y`. `report_finalize`'s
 * own "both answers required together" validation was the only thing
 * standing between that residual and an actual corrupted read reaching a
 * real report — a write-time promise papering over a read-time
 * impossibility, never a fix to the impossibility itself.
 *
 * The fix here is not a smarter anchor: it removes the read side's entire
 * reason to exist. `adoptionEntryText`/`followUpsText` are now written by
 * `report_finalize` as ordinary fields on the `report` object itself, INSIDE
 * the `JSON.stringify`d fence — `extractReport`'s existing `JSON.parse`
 * already returns them for free, exactly like `mr`/`draft`/every mined
 * field. Escaping is JSON's job now, not this module's: a value embedding a
 * literal `**Follow-ups:**` substring, a paragraph break, or a JSON-fence-
 * looking sequence is just a string with those characters in it — nothing
 * about `JSON.parse` cares what a string CONTAINS, only how it is escaped
 * going in and out, which `JSON.stringify`/`JSON.parse` already handle
 * correctly for arbitrary text, unconditionally. The prose paragraphs
 * `renderReportComment` still writes outside the fence stay exactly that: a
 * human-readable rendering for skimming, produced once, at write time, and
 * never parsed back — the only thing that changes here is that nothing ever
 * again claims to reconstruct structured data by re-parsing them.
 *
 * The narrowed, throwing contract the old parser used to enforce (refuse a
 * body carrying exactly one of the two markers, because that shape's OTHER
 * sub-case — the byte-identical one above — cannot be told apart from a
 * genuine two-field body) had nothing left to guard once there was no
 * read-side parse left to protect. Its two call sites (`report_get`, wired
 * to it directly since #346; `report_correct_mined_fields`, wired to it
 * since #347) are updated the same way — see those two files for what
 * replaced each one; a report already written the old way (both answers as
 * prose paragraphs, absent from the fence) was migrated once, by a one-off
 * script run directly against this project's own already-existing
 * reports, never read by a standing compatibility path here — that script
 * was deleted by #434 once its one-off run was done and is not a
 * capability a consumer ever had or needs (`core/task-close.md`'s own
 * `legacyAnswersUnrecoverable` section).
 *
 * #350 rework r1 — one more residual, closed the same day: the migration
 * script's own single-marker refusal above (a legacy note this module can
 * never safely recover) used to leave that note UNMIGRATED, which read back
 * through `report_get` as a plain `adoptionEntryText: null, followUpsText:
 * null` — silently indistinguishable from "this Task never recorded an
 * answer", permanently, on exactly the 25 reports this project's own first
 * live migration run found in that shape. A quieter version of the same
 * defect class this whole Task exists to remove is not a fix. The migration
 * script wrote those notes back explicitly instead of skipping them — both
 * fields `null` (there was genuinely nothing safe to recover) plus a new
 * marker field, `legacyAnswersUnrecoverable: true`, set by that script
 * alone, for exactly the notes it could not convert (that script's own
 * `buildUnrecoverableMarkerReport` logic — the script itself was deleted by
 * #434 once its one-off run was done; there is no equivalent capability to
 * reach for now). `report_get` surfaces the marker
 * unconditionally (`false` on every other report, including one that
 * predates `adoptionEntryText`/`followUpsText` entirely), and
 * `renderReportComment` above renders a matching human-readable note beside
 * the fence — the same "readable back through report_get, not only visible
 * in the raw note" and "explicit rather than silent" requirements this
 * whole Task was reopened to satisfy, applied one layer further down than
 * the original scope reached.
 */

/**
 * The two closed values `outcome.value` may ever carry (#347 — "a Task can
 * ship a decision instead of a diff", the concrete case: #339, a disproved
 * hypothesis, code.commits: 0, branch deleted, MR never merged).
 */
const OUTCOME_VALUES = ['no-change', 'absorbed'];
const OUTCOME_KEYS = ['value', 'absorbedBy'];

/**
 * Validates `report_finalize`'s own `outcome` argument (#347). `outcome`
 * itself is optional — `null`/`undefined` both mean "no outcome to record",
 * the ordinary case (`code.commits` above 0, the normal shipped-a-diff
 * path) — and pass unconditionally, `codeCommits` unchecked. When an actual
 * object is supplied:
 *   - it may carry only `value` (required, one of OUTCOME_VALUES) and
 *     `absorbedBy` (required exactly when `value` is "absorbed", a positive
 *     integer; forbidden — not merely optional — when `value` is
 *     "no-change", so a stray iid can never sit unexplained on a
 *     no-diff-but-not-absorbed record);
 *   - it is refused outright unless `codeCommits` (the code.commits value
 *     THIS SAME report_finalize call is about to persist — never a stale
 *     figure from an earlier call, since a report is only ever finalized
 *     once) is exactly `0` — core/task-close.md's own "populated only when
 *     code.commits == 0": an outcome is a justification for the ABSENCE of
 *     a diff, so it has nothing to justify once a diff exists, and letting
 *     it stand anyway would leave a false "no code was needed" record next
 *     to code that manifestly shipped.
 * Whether a named `absorbedBy` iid actually merged anywhere is deliberately
 * NOT this function's job — that is a release-time, cross-Task question
 * (`tooling/milestone-reconcile-outcome.cjs`'s own rule 4), not a fact this
 * Task's own report_finalize call could ever verify about ANOTHER Task at
 * close time.
 */
function validateOutcome(outcome, codeCommits) {
  if (outcome === null || outcome === undefined) {
    return ok('outcome-type', {});
  }
  if (typeof outcome !== 'object' || Array.isArray(outcome)) {
    return refuse('outcome-type', `outcome must be an object or null, got ${JSON.stringify(outcome)}`, { outcome });
  }
  const unknown = Object.keys(outcome).filter((k) => !OUTCOME_KEYS.includes(k));
  if (unknown.length > 0) {
    return refuse(
      'outcome-unknown-key',
      `outcome carries unrecognized key(s) ${JSON.stringify(unknown)} — allowed: ${JSON.stringify(OUTCOME_KEYS)}`,
      { unknown, allowed: OUTCOME_KEYS },
    );
  }
  if (!OUTCOME_VALUES.includes(outcome.value)) {
    return refuse(
      'outcome-value',
      `outcome.value must be one of ${JSON.stringify(OUTCOME_VALUES)}, got ${JSON.stringify(outcome.value)}`,
      { value: outcome.value },
    );
  }
  if (outcome.value === 'absorbed') {
    if (!Number.isInteger(outcome.absorbedBy) || outcome.absorbedBy <= 0) {
      return refuse(
        'outcome-absorbed-by',
        `outcome.absorbedBy must be a positive integer when outcome.value is "absorbed", got ${JSON.stringify(outcome.absorbedBy)}`,
        { absorbedBy: outcome.absorbedBy },
      );
    }
  } else if (outcome.absorbedBy !== undefined) {
    return refuse(
      'outcome-absorbed-by-stray',
      'outcome.absorbedBy must be absent when outcome.value is "no-change" — an absorbing iid only makes sense for "absorbed"',
      { absorbedBy: outcome.absorbedBy },
    );
  }
  if (codeCommits !== 0) {
    return refuse(
      'outcome-requires-zero-commits',
      `outcome may only be recorded when this call's code.commits is 0 (core/task-close.md: a decision recorded with ` +
        `no shipped diff) — this call's code.commits is ${JSON.stringify(codeCommits)}`,
      { codeCommits },
    );
  }
  return ok('outcome-type', {});
}

module.exports = {
  REPORT_SCHEMA,
  DISPATCH_KINDS,
  TOKEN_FIELDS,
  MINED_FIELDS,
  extractReport,
  findReportNote,
  validateTokenSplit,
  nowIso,
  validateEndedNotBeforeStarted,
  validateDispatchEntry,
  validateDispatchPatch,
  applyDispatchPatch,
  DISPATCH_ENTRY_CORRECTION_FIELDS,
  validateDispatchEntryCorrectionFields,
  dispatchEntryCorrectionIsNoop,
  applyDispatchEntryCorrection,
  sweepOpenDispatchWindows,
  buildDispatchEntry,
  validateMinedFields,
  validateMinedFieldsCorrection,
  applyMinedFieldsCorrection,
  AUTHORED_TEXT_FIELDS,
  validateAuthoredTextCorrection,
  applyAuthoredTextCorrection,
  validateOutcome,
  validateNonEmptyString,
  renderSummaryTable,
  renderReportComment,
};
