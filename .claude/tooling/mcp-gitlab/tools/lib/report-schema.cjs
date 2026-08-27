// VENDORED from agent-core@v2.0.2 — do not edit here; open a task in agent-core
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
 *     the enum.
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
 * The complete field set a `dispatches[]` entry may ever carry —
 * `role`/`kind`/`model`/`started`/`ended` plus the six FLAT token-split
 * fields. `seq` is deliberately excluded: it is this module's own
 * auto-assigned invariant (`report-append-dispatch.cjs`), never a caller
 * input, so a caller-supplied `seq` is exactly the kind of stray key
 * `validateDispatchEntry` below now refuses rather than silently drops.
 */
const DISPATCH_ENTRY_FIELDS = ['role', 'kind', 'model', 'started', 'ended'].concat(TOKEN_FIELDS);

/**
 * Validates one `dispatches[]` entry as `report_append_dispatch` receives
 * it: `role`/`kind`/`model`/`started` (required) plus `ended` and the six
 * FLAT token-split fields (`input`/`output`/`cache_read`/`cache_write`/
 * `cache_write_1h`/`tokens`, sitting directly on `entry` — never nested) —
 * the exact set `core/task-close.md` names as "recorded live" plus the token
 * fields it separately calls out as measured after the fact.
 *
 * `ended` is OPTIONAL here (absent or `null` reads as "window still open"),
 * on purpose (#302 gap 1): `core/task-close.md`'s own two-beat scheme
 * requires `role`/`kind`/`model`/`started` to be written the moment a
 * dispatch actually FIRES — before it returns, so the window has not closed
 * yet and `ended` genuinely is not known. Requiring `ended` up front (as
 * this function did before #302) made that live beat impossible to perform
 * honestly: the caller was forced to wait until the dispatch returned before
 * ever writing anything, which is exactly the "no longer live" failure
 * `core/task-close.md`'s two-beat scheme exists to prevent. Once appended
 * with an open `ended`, `report_patch_dispatch` closes it (and/or merges the
 * measured token split) into this SAME entry later — see report-patch-
 * dispatch.cjs. When `ended` IS given at append time (the caller already
 * knows the full window, e.g. a manual/backfilled entry), it is validated
 * exactly as before.
 *
 * Refuses an unknown/forbidden key on `entry` outright (#302 fold-in, MR
 * !331 round 2): `server.cjs` never validates a call's arguments against a
 * tool's `inputSchema` before invoking its handler, so
 * `additionalProperties: false` on `report_append_dispatch`'s own schema is
 * documentation, not enforcement — the exact gap thread 1 already closed on
 * `report_patch_dispatch`'s sibling `validateDispatchPatch`. Leaving THIS
 * path silently dropping a stray key while its sibling refuses one puts two
 * contradictory rules about the same fact in one module: a silent drop reads
 * as success to the caller, which is strictly worse than an error. Same
 * rule, same shape, same place a stray key is actually caught — mirrored
 * here rather than reinvented.
 */
function validateDispatchEntry(entry) {
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    return refuse('dispatch-entry', 'entry must be an object', { entry });
  }
  const unknown = Object.keys(entry).filter((k) => !DISPATCH_ENTRY_FIELDS.includes(k));
  if (unknown.length > 0) {
    return refuse(
      'dispatch-entry-unknown-field',
      `entry carries unrecognized/forbidden key(s) ${JSON.stringify(unknown)} — an entry may only ever carry ${JSON.stringify(DISPATCH_ENTRY_FIELDS)}`,
      { unknown, allowed: DISPATCH_ENTRY_FIELDS },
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

  if (typeof entry.started !== 'string' || entry.started.trim() === '') {
    return refuse('dispatch-window', '"started" is required and must be a non-empty ISO8601 string', { entry });
  }
  if (entry.ended !== undefined && entry.ended !== null) {
    if (typeof entry.ended !== 'string' || entry.ended.trim() === '') {
      return refuse(
        'dispatch-window',
        '"ended" must be a non-empty ISO8601 string when given, or omitted/null for a window still open',
        { entry },
      );
    }
  }

  const tokenResult = validateTokenSplit(entry);
  if (!tokenResult.ok) return tokenResult;

  return ok('dispatch-entry', { entry });
}

/**
 * Validates a `report_patch_dispatch` PATCH payload — the second beat of
 * `core/task-close.md`'s two-beat scheme (#302 gap 1). Deliberately narrow,
 * per #302's own "do not widen the tool family" instruction: the only
 * fields a patch may ever touch are `ended` (closing a window left open at
 * append time) and the six FLAT token-split fields (the measured split,
 * merged in later) — never `role`/`kind`/`model`/`started`/`seq`, which stay
 * exactly as `report_append_dispatch` first recorded them live. A patch that
 * would touch neither is refused outright — there is nothing for it to do,
 * and an accidental no-op call must not read as a successful edit.
 */
const DISPATCH_PATCH_FIELDS = ['ended'].concat(TOKEN_FIELDS);

function validateDispatchPatch(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
    return refuse('dispatch-patch', 'patch must be an object', { patch });
  }
  // `inputSchema.additionalProperties: false` on the tool's own schema is
  // documentation only — server.cjs never validates a tool call's arguments
  // against inputSchema before invoking the handler (MR !331 review round
  // 1). A forbidden key (role/kind/model/started/seq — the caller's own
  // live-recorded facts, which THIS tool must never touch, per this
  // module's own header) must therefore be refused HERE, at the one point
  // that actually runs — mirroring report-finalize.cjs's own
  // `fields`/`MINED_FIELDS` unknown-key check rather than inventing a
  // second style. Silently dropping the extra key would read as success to
  // the caller, which is strictly worse than an error.
  const unknown = Object.keys(patch).filter((k) => !DISPATCH_PATCH_FIELDS.includes(k));
  if (unknown.length > 0) {
    return refuse(
      'dispatch-patch-unknown-field',
      `patch carries unrecognized/forbidden key(s) ${JSON.stringify(unknown)} — a patch may only ever touch ${JSON.stringify(DISPATCH_PATCH_FIELDS)}`,
      { unknown, allowed: DISPATCH_PATCH_FIELDS },
    );
  }
  const hasEnded = patch.ended !== undefined && patch.ended !== null;
  if (hasEnded && (typeof patch.ended !== 'string' || patch.ended.trim() === '')) {
    return refuse('dispatch-patch-window', '"ended" must be a non-empty ISO8601 string when given', { patch });
  }

  const tokenResult = validateTokenSplit(patch);
  if (!tokenResult.ok) return tokenResult;

  const tokenFieldsPresent = TOKEN_FIELDS.some((f) => patch[f] !== null && patch[f] !== undefined);
  if (!hasEnded && !tokenFieldsPresent) {
    return refuse(
      'dispatch-patch-empty',
      'patch must set "ended" and/or a full token split — a patch touching neither field is refused, there is nothing to apply',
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
 */
function applyDispatchPatch(entry, patch) {
  const out = Object.assign({}, entry);
  if (patch.ended !== undefined && patch.ended !== null) {
    out.ended = patch.ended;
  }
  const tokenFieldsPresent = TOKEN_FIELDS.every((f) => patch[f] !== null && patch[f] !== undefined);
  if (tokenFieldsPresent) {
    for (const f of TOKEN_FIELDS) out[f] = patch[f];
  }
  return out;
}

/**
 * Returns the `seq` of every `dispatches[]` entry whose window is still
 * open (`ended` absent or `null`) — the same "still open" test
 * `validateDispatchEntry`/`report-patch-dispatch.cjs` already use, read
 * here rather than re-derived. Used by `report-finalize.cjs` to refuse
 * finalizing a report while a live-capture window has never been closed
 * (MR !331 review round 1, #302): letting `report_patch_dispatch` remain
 * the only way to close it, and refusing it forever once `draft` flips to
 * `false`, would turn an unclosed window into a permanently uncloseable
 * one — the exact class of problem #302 exists to close, moved one step
 * along rather than fixed. Refusing at finalize instead keeps "finalized
 * report" meaning "complete", and turns it into an actionable error at the
 * one moment the operator can still act (`core/task-close.md`).
 */
function findOpenDispatchSeqs(report) {
  const dispatches = Array.isArray(report && report.dispatches) ? report.dispatches : [];
  return dispatches.filter((d) => d.ended === undefined || d.ended === null).map((d) => d.seq);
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
 * the known field set this schema defines — `role`/`kind`/`model`/`started`/
 * `ended` plus the six FLAT token fields — is copied across, each by its own
 * name; `core/task-close.md`'s Schema Core and the shipped JSON Schema both
 * put the token fields directly on the dispatch entry, never nested under a
 * `tokens` sub-object.
 */
function buildDispatchEntry(seq, entry) {
  const tokenFields = normalizeTokenFields(entry);
  return {
    seq,
    role: entry.role,
    kind: entry.kind,
    model: { family: entry.model.family, id: entry.model.id },
    started: entry.started,
    // Absent/null reads as "window still open" (#302 gap 1) — normalized to
    // an explicit `null`, never left `undefined`, so a round trip through
    // JSON.stringify/parse (renderReportComment/extractReport) never turns
    // this field into a key that silently vanishes from the persisted body.
    ended: entry.ended === undefined ? null : entry.ended,
    input: tokenFields.input,
    output: tokenFields.output,
    cache_read: tokenFields.cache_read,
    cache_write: tokenFields.cache_write,
    cache_write_1h: tokenFields.cache_write_1h,
    tokens: tokenFields.tokens,
  };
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

/**
 * Renders the full note body: the human summary table, an optional
 * adoption-entry / follow-ups block (both required at finalize time, never
 * present before — `core/task-close.md`'s own "outside the JSON fence,
 * because this is where the knowledge actually exists"), then the fenced
 * JSON — compact (single-line), same reasoning as `policy.cjs`'s own
 * `serializeDependsOn`: a round trip's exact text is then a plain string
 * comparison, not a JSON-aware diff.
 */
function renderReportComment(report, { adoptionEntryText, followUpsText } = {}) {
  const parts = [renderSummaryTable(report)];
  if (typeof adoptionEntryText === 'string' && adoptionEntryText.trim() !== '') {
    parts.push(`**Adoption entry:** ${adoptionEntryText}`);
  }
  if (typeof followUpsText === 'string' && followUpsText.trim() !== '') {
    parts.push(`**Follow-ups:** ${followUpsText}`);
  }
  parts.push('```json\n' + JSON.stringify(report) + '\n```');
  return parts.join('\n\n');
}

module.exports = {
  REPORT_SCHEMA,
  DISPATCH_KINDS,
  TOKEN_FIELDS,
  extractReport,
  findReportNote,
  validateTokenSplit,
  validateDispatchEntry,
  validateDispatchPatch,
  applyDispatchPatch,
  findOpenDispatchSeqs,
  buildDispatchEntry,
  validateNonEmptyString,
  renderSummaryTable,
  renderReportComment,
};
